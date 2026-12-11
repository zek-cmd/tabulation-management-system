import { useEffect, useState } from "react";
import { getApiUrl } from "@/lib/api";
import { io, Socket } from "socket.io-client";

// One shared connection for judge presence, so the dashboard and the event
// page (which both show the online dot) do not each open their own socket.
let presenceSocket: Socket | null = null;

function getPresenceSocket(): Socket {
  if (presenceSocket) return presenceSocket;
  const isProduction = typeof window !== "undefined" && window.location.protocol === "https:";
  presenceSocket = io({
    path: "/tabulation/ws",
    transports: ["websocket", "polling"],
    upgrade: true,
    secure: isProduction,
    timeout: 20000,
    forceNew: false,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
  });
  return presenceSocket;
}

// Judge online/offline dots, kept fresh two ways at once:
//  1. the live socket pushes every change the moment it happens, and
//  2. an HTTP poll of /api/active-judges every `pollInterval` (default 5s)
//     backs it up, so the dots recover by themselves even if the admin's
//     socket drops -- and when a judge's heartbeat expires on the server.
// Either way the admin never has to refresh the page to see who is online.
export function useActiveJudges(pollInterval = 5000, realTime = true) {
  const [activeJudges, setActiveJudges] = useState<number[]>([]);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    let socket: Socket | null = null;
    let cleanupSocket: (() => void) | null = null;
    let cancelled = false;

    const fetchActive = async () => {
      if (cancelled) return;
      try {
        const res = await fetch(getApiUrl("/api/active-judges"));
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled) setActiveJudges(data.activeJudges || []);
      } catch {
        // Admin side lost the network for a moment: keep the last list
        // instead of flashing everyone offline; the next poll fixes it.
      }
    };

    // Initial fetch, then keep polling no matter what the socket does.
    fetchActive();
    timer = setInterval(fetchActive, pollInterval);

    // Reconnecting the admin's own socket, or coming back to this tab,
    // should refresh the dots immediately instead of waiting for a tick.
    const handleVisible = () => {
      if (!document.hidden) fetchActive();
    };
    const handleOnline = () => {
      fetchActive();
      if (socket && !socket.connected) socket.connect();
    };
    document.addEventListener("visibilitychange", handleVisible);
    window.addEventListener("online", handleOnline);

    if (realTime) {
      socket = getPresenceSocket();

      const handleStatus = (judgeIds: number[]) => {
        if (!cancelled) setActiveJudges(judgeIds || []);
      };
      const handleReconnect = () => fetchActive();

      socket.on("judges-status", handleStatus);
      socket.on("connect", handleReconnect);
      socket.on("reconnect", handleReconnect);

      // Cleanup removes only THIS hook's handlers (the socket is shared).
      cleanupSocket = () => {
        socket?.off("judges-status", handleStatus);
        socket?.off("connect", handleReconnect);
        socket?.off("reconnect", handleReconnect);
      };
    }

    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisible);
      window.removeEventListener("online", handleOnline);
      cleanupSocket?.();
      // The shared socket stays open for the other screens on this page.
    };
  }, [pollInterval, realTime]);

  return activeJudges;
}
