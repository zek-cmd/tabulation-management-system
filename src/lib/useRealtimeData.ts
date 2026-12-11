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
    transports: ["polling"],
    secure: isProduction,
    timeout: 20000,
    forceNew: false,
    reconnection: true,
    reconnectionDelay: 1500,
    reconnectionDelayMax: 5000,
    upgrade: false,
  });
  return sharedSocket;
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

    const bump = () => {
      if (!cancelled) setVersion((v) => v + 1);
    };

    const startPolling = () => {
      if (!pollTimer) pollTimer = setInterval(bump, 10000);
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
      bump();
    };

    const handleDataChanged = (data: { eventId: number; type: string }) => {
      if (!data) return;
      if (targetEvent === null || Number(data.eventId) === targetEvent) bump();
    };

    const handleDisconnect = () => startPolling();
    const handleConnectError = () => startPolling();

    // A judge's scores for one contestant were cleared: pull the numbers again
    // so the raw score sheet shows empty boxes instead of the old ones.
    const handleContestantReset = (data: { eventId: number }) => {
      if (!data) return;
      if (targetEvent === null || Number(data.eventId) === targetEvent) bump();
    };

    socket.on("connect", handleConnect);
    socket.on("data-changed", handleDataChanged);
    socket.on("contestant-reset", handleContestantReset);
    socket.on("disconnect", handleDisconnect);
    socket.on("connect_error", handleConnectError);

    if (socket.connected) handleConnect();
    else startPolling();

    return () => {
      cancelled = true;
      stopPolling();
      socket?.off("connect", handleConnect);
      socket?.off("data-changed", handleDataChanged);
      socket?.off("contestant-reset", handleContestantReset);
      socket?.off("disconnect", handleDisconnect);
      socket?.off("connect_error", handleConnectError);
      // The socket itself stays open for the other screens on this page.
    };
  }, [eventId]);

  return version;
}
