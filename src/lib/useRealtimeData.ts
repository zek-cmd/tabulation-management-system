"use client";

import { useEffect, useState } from "react";
import { io, Socket } from "socket.io-client";

/**
 * One live connection shared by every screen that needs to know about changes.
 *
 * Before this, each caller opened its own socket, so one event page (page +
 * Results tab + four sheets) held several polling loops at once and felt slow.
 * One socket for the tab is enough: they all listen to the same events.
 */
let sharedSocket: Socket | null = null;

function getSharedSocket(): Socket {
  if (sharedSocket) return sharedSocket;
  const isProduction = window.location.protocol === "https:";
  sharedSocket = io({
    path: "/tabulation/ws",
    // WebSocket first: one open pipe instead of a long-poll that reconnects
    // every few seconds and refetches the whole screen each time it comes back.
    // Polling stays as the fallback for a locked-down network.
    transports: ["websocket", "polling"],
    upgrade: true,
    secure: isProduction,
    timeout: 20000,
    forceNew: false,
    reconnection: true,
    reconnectionDelay: 1500,
    reconnectionDelayMax: 5000,
  });
  return sharedSocket;
}

// Every screen that wants live updates registers here. One change can reach a
// screen twice (the live message plus a reconnect), and a busy event room can
// send several changes in the same instant. Instead of each of them pulling the
// data again, the pull waits a moment and everything announced in that window
// costs a single refetch.
//
// A change is told which event it belongs to, so a save in one event never makes
// a screen watching a different event refetch.
type Subscriber = { event: number | null; bump: () => void };
const subscribers = new Set<Subscriber>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let pendingEvents = new Set<number | null>();
const COALESCE_MS = 120;

function announce(event: number | null) {
  pendingEvents.add(event);
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    const touched = pendingEvents;
    pendingEvents = new Set<number | null>();
    subscribers.forEach((sub) => {
      // A screen watching one event hears only its own; a screen watching all
      // events hears every change.
      const wanted =
        touched.has(null) ||
        (sub.event === null ? touched.size > 0 : touched.has(sub.event));
      if (wanted) sub.bump();
    });
  }, COALESCE_MS);
}

/**
 * Admin-side live refresh.
 *
 * Returns a number that grows every time a judge saves scores, or an admin
 * changes contestants / judges / criteria, for this event. Put it in the
 * dependency list of a fetch effect and the data is pulled again without
 * a page refresh.
 *
 * When the live connection is down it falls back to asking the server every
 * 10 seconds, so the screen never freezes on old numbers.
 */
export function useRealtimeData(eventId?: number | string | null) {
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const targetEvent = eventId ? Number(eventId) : null;
    let cancelled = false;
    let socket: Socket | null = null;
    let pollTimer: NodeJS.Timeout | null = null;
    let hasConnected = false;

    const bump = () => {
      if (!cancelled) setVersion((v) => v + 1);
    };

    // Joining here means a burst anywhere on the page is folded into one pull.
    const subscriber: Subscriber = { event: targetEvent, bump };
    subscribers.add(subscriber);

    const startPolling = () => {
      if (!pollTimer) pollTimer = setInterval(() => announce(targetEvent), 10000);
    };

    const stopPolling = () => {
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    socket = getSharedSocket();

    const handleConnect = () => {
      stopPolling();
      // Admin screens need the judge's score updates, which are sent to the
      // event's room - so this socket joins the same room.
      if (targetEvent) socket?.emit("join-event", targetEvent);
      // The first connect must NOT count as a change: every screen fetches
      // once on mount, so announcing here made each sheet (and print page)
      // read everything twice on open. Only a reconnect, when data may have
      // changed while the socket was down, needs a refetch.
      if (hasConnected) announce(targetEvent);
      hasConnected = true;
    };

    const handleDataChanged = (data: { eventId: number; type: string }) => {
      if (!data) return;
      if (targetEvent === null || Number(data.eventId) === targetEvent) announce(targetEvent);
    };

    const handleDisconnect = () => startPolling();
    const handleConnectError = () => startPolling();

    // A judge's scores for one contestant were cleared: pull the numbers again
    // so the raw score sheet shows empty boxes instead of the old ones.
    const handleContestantReset = (data: { eventId: number }) => {
      if (!data) return;
      if (targetEvent === null || Number(data.eventId) === targetEvent) announce(targetEvent);
    };

    // The admin switched the event's phase. This message only reaches
    // sockets that joined this event's room, so hearing it is enough:
    // refetch, and screens that follow the current phase (print pages
    // opened without ?phase=) switch over with everything else.
    const handlePhaseChanged = () => announce(targetEvent);

    // All scores of the phase were cleared: same refetch as a reset.
    const handleScoresCleared = (data: { eventId: number }) => {
      if (!data) return;
      if (targetEvent === null || Number(data.eventId) === targetEvent) announce(targetEvent);
    };

    socket.on("connect", handleConnect);
    socket.on("data-changed", handleDataChanged);
    socket.on("contestant-reset", handleContestantReset);
    socket.on("phase-changed", handlePhaseChanged);
    socket.on("scores-cleared", handleScoresCleared);
    socket.on("disconnect", handleDisconnect);
    socket.on("connect_error", handleConnectError);

    if (socket.connected) handleConnect();
    else startPolling();

    return () => {
      cancelled = true;
      subscribers.delete(subscriber);
      stopPolling();
      socket?.off("connect", handleConnect);
      socket?.off("data-changed", handleDataChanged);
      socket?.off("contestant-reset", handleContestantReset);
      socket?.off("phase-changed", handlePhaseChanged);
      socket?.off("scores-cleared", handleScoresCleared);
      socket?.off("disconnect", handleDisconnect);
      socket?.off("connect_error", handleConnectError);
      // The socket itself stays open for the other screens on this page.
    };
  }, [eventId]);

  return version;
}
