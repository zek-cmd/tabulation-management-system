"use client";

import React from 'react';
import { useRouter } from "next/navigation";
import { getApiUrl } from "@/lib/api";
import { useActiveJudges } from "@/lib/useActiveJudges";
import { claimJudgeSession } from "@/lib/judgeSocket";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { useEffect, useRef, useState } from "react";
import { io, Socket } from "socket.io-client";
import { toast } from "sonner";
import { Trophy } from "lucide-react";

interface Event {
  id: number;
  name: string;
  date: string;
  status?: string;
}

interface Judge {
  id: number;
  number: number;
  name: string;
}

export default function Home() {
	const [events, setEvents] = useState<Event[]>([]);
	const [selectedEventId, setSelectedEventId] = useState<string>("");
	const [judges, setJudges] = useState<Judge[]>([]);
	const [selectedJudge, setSelectedJudge] = useState<string>("");
	const activeJudges = useActiveJudges(5000, true).map(String);
	const router = useRouter();

	// What this screen has picked, readable from the socket callback without
	// rebuilding the connection every time the judge clicks a card.
	const selectedEventRef = useRef("");
	const selectedJudgeRef = useRef("");
	selectedEventRef.current = selectedEventId;
	selectedJudgeRef.current = selectedJudge;

	useEffect(() => {
		// A judge screen sent this device back here because the same judge
		// was already scoring on another device. Explain why, once.
		try {
			if (sessionStorage.getItem("judge-session-kicked") === "1") {
				sessionStorage.removeItem("judge-session-kicked");
				toast.error("This judge account is already active on another device. This device has been signed out.");
			}
		} catch { /* storage blocked: just show the menu */ }
	}, []);

	useEffect(() => {
		async function loadActiveEvents() {
			const res = await fetch(getApiUrl("/api/admin/events/active"));
			const eventsData = await res.json();
			setEvents(eventsData);
		}
		loadActiveEvents();
	}, []);

	// Keep the two lists on this screen live: when the admin adds, renames or
	// deletes an event or a judge, the cards here change without a page refresh.
	useEffect(() => {
		const isProduction = window.location.protocol === "https:";
		const socket: Socket = io({
			path: "/tabulation/ws",
			transports: ["polling"],
			secure: isProduction,
			forceNew: false,
			reconnection: true,
			upgrade: false,
		});

		const handleListChanged = async (data: {
			type: "events" | "judges";
			eventId?: number | null;
			removedId?: number | null;
		}) => {
			if (!data) return;

			const selectedEventId = selectedEventRef.current;
			const selectedJudge = selectedJudgeRef.current;

			if (data.type === "events") {
				try {
					const res = await fetch(getApiUrl("/api/admin/events/active"));
					const nextEvents: Event[] = await res.json();
					setEvents(nextEvents);

					// The event this screen was sitting on can leave the list two ways:
					// the admin deletes it, or switches it to inactive. Both mean it is no
					// longer in the active list, so the judge cards under it go away too.
					const stillListed = !selectedEventId || nextEvents.some(e => String(e.id) === selectedEventId);
					if (!stillListed) {
						setSelectedEventId("");
						setSelectedJudge("");
						setJudges([]);
						toast.info(
							data.removedId && String(data.removedId) === selectedEventId
								? "That event was removed by the admin."
								: "That event is no longer active."
						);
					}
				} catch {
					// A failed refresh just leaves the current cards in place.
				}
				return;
			}

			if (data.type === "judges") {
				if (!selectedEventId) return;
				// Only this event's judges are on screen right now.
				if (data.eventId && String(data.eventId) !== selectedEventId) return;

				try {
					const res = await fetch(getApiUrl(`/api/admin/judges?eventId=${selectedEventId}`));
					setJudges(await res.json());
				} catch {
					// Leave the current cards in place if the refresh failed.
				}

				if (data.removedId && selectedJudge === String(data.removedId)) {
					setSelectedJudge("");
				}
			}
		};

		socket.on("list-changed", handleListChanged);

		// Connected once for the life of the screen. Depending on the picks here
		// used to drop the connection on every click, which lost a change made in
		// that moment.
		return () => {
			socket.off("list-changed", handleListChanged);
			socket.disconnect();
		};
	}, []);

	const handleEventSelect = async (eventId: string) => {
		setSelectedEventId(eventId);
		setSelectedJudge(""); // Reset judge selection
		if (eventId) {
			const judgesRes = await fetch(getApiUrl(`/api/admin/judges?eventId=${eventId}`));
			const judgesData = await judgesRes.json();
			setJudges(judgesData);
		} else {
			setJudges([]);
		}
	};

	const handleJudgeSelect = async (value: string) => {
		setSelectedJudge(value);
		if (value) {
			if (activeJudges.includes(value)) {
				toast.error("This judge account is already active in another session.");
				return;
			}
			// The menu list can be a few seconds stale, so the real gate is
			// the server claim: the first device keeps the judge, and a
			// second device is refused here instead of opening the sheet.
			const owned = await claimJudgeSession(value);
			if (!owned) {
				setSelectedJudge("");
				toast.error("This judge account is already active on another device.");
				return;
			}
			router.push(`/score/${value}`);
		}
	};

	return (
		<div className="min-h-screen flex flex-col items-center justify-center bg-gradient-to-br from-primary/10 to-background p-4">
			<Card className="w-[90vw] max-w-[90vw] mx-auto p-4 sm:p-6 lg:p-8 flex flex-col items-center gap-8 shadow-xl">
				<h1 className="text-3xl sm:text-4xl font-bold text-center text-primary drop-shadow mb-2">
					Tabulation System
				</h1>
				<div className="w-full flex flex-col items-center gap-4">
					<div className="text-lg font-medium text-center mb-2">Select Event</div>
					{events.length === 0 ? (
						<div className="text-center text-muted-foreground py-8">No active events found.</div>
					) : (
						<div className="flex flex-wrap justify-center gap-4 w-full">
							{events.map((event) => (
								<Card
									key={event.id}
									className={`transition-all border shadow-sm p-4 cursor-pointer hover:shadow-md w-full sm:w-80
										${selectedEventId === event.id.toString() ? 'border-green-400 ring-2 ring-green-400/40' : 'bg-background'}
									`}
									onClick={() => handleEventSelect(event.id.toString())}
								>
									<CardHeader className="p-0 gap-0">
										<CardTitle className="flex items-center gap-2 text-lg font-semibold text-primary">
											<Trophy className="w-5 h-5" />
											<span>{event.name}</span>
										</CardTitle>
										<div className="mt-1 flex items-center gap-1.5">
											<span
												className={`inline-block w-2 h-2 rounded-full ${event.status === "ACTIVE" ? "bg-green-500" : "bg-gray-400"}`}
											/>
											<span
												className={`text-xs ${event.status === "ACTIVE" ? "text-green-700" : "text-muted-foreground"}`}
											>
												{event.status === "ACTIVE" ? "Active" : "Inactive"}
											</span>
										</div>
									</CardHeader>
								</Card>
							))}
						</div>
					)}
					{selectedEventId && (
						<>
							<div className="text-lg font-medium text-center mb-4">Select Judge</div>
							{judges.length === 0 ? (
								<div className="text-center text-muted-foreground py-8">No judges found for this event.</div>
							) : (
								<div className="flex flex-wrap justify-center gap-4 w-full">
									{judges.map((judge) => (
										<Card
											key={judge.id}
											className={`transition-all border shadow-sm p-4 cursor-pointer hover:shadow-md w-full sm:w-48
												${selectedJudge === judge.id.toString() ? 'border-green-400 ring-2 ring-green-400/40' : 'bg-background'}
											`}
											onClick={() => handleJudgeSelect(judge.id.toString())}
										>
											<CardHeader className="p-0 gap-0">
												<CardTitle className="text-base font-semibold text-primary text-center">
													{judge.name}
												</CardTitle>
												<div className="mt-1 flex items-center justify-center gap-1.5">
													<span
														className={`inline-block w-2 h-2 rounded-full ${activeJudges.includes(judge.id.toString()) ? "bg-green-500" : "bg-gray-400"}`}
													/>
													<span
														className={`text-xs ${activeJudges.includes(judge.id.toString()) ? "text-green-700" : "text-muted-foreground"}`}
													>
														{activeJudges.includes(judge.id.toString()) ? "Online" : "Offline"}
													</span>
												</div>
											</CardHeader>
										</Card>
									))}
								</div>
							)}
						</>
					)}
				</div>
			</Card>
		</div>
	);
}
