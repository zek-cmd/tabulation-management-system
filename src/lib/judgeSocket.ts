import { io, Socket } from "socket.io-client";
import { getApiUrl } from "@/lib/api";

let socket: Socket | null = null;

let heartbeatInterval: ReturnType<typeof setInterval> | null = null;

// Remembered so a reconnect rejoins the event room by itself
let currentJudgeId: number | string | null = null;
let currentEventId: number | string | null = null;

// Listeners are attached once per socket, never again
let handlersBound = false;

// How often the judge says "still here". The server marks a judge offline
// after ~20s of silence, so 5s gives four chances per window even if a
// packet or two is lost on a shaky LAN/WLAN.
const HEARTBEAT_MS = 5000;

// The browser told us the network came back: reconnect the socket and
// prove we are alive right away instead of waiting for the next beat.
let onlineListenerBound = false;
function bindOnlineListener() {
  if (onlineListenerBound || typeof window === "undefined") return;
  onlineListenerBound = true;
  window.addEventListener("online", () => {
    console.log("Network back online - reconnecting judge socket");
    sendJudgePresenceHeartbeat();
    if (socket && !socket.connected) socket.connect();
  });
}

function rejoinEventRoom() {
  if (socket && currentEventId) {
    console.log("Rejoining event room:", currentEventId);
    socket.emit("join-event", currentEventId);
  }
}

// HTTP heartbeat: the backup poll. It keeps the judge "online" on the admin
// screen even while the socket itself is reconnecting, and it works when
// the socket transport is the slow polling one.
export function sendJudgePresenceHeartbeat(judgeId?: number | string) {
  const id = judgeId ?? currentJudgeId;
  if (id == null || typeof window === "undefined") return;
  fetch(getApiUrl(`/api/judge-presence/${id}/heartbeat`), {
    method: "POST",
    keepalive: true,
  }).catch(() => {
    // Offline right now: the socket reconnect + next beats will recover us.
  });
}

// "I am leaving" signal, built for a closing page: sendBeacon delivers even
// while the tab is going away, which a normal fetch often does not.
export function markJudgeOffline(judgeId?: number | string) {
  const id = judgeId ?? currentJudgeId;
  stopHeartbeat();
  if (socket && socket.connected) {
    socket.emit("judge-offline", id);
  }
  if (id == null || typeof window === "undefined") return;
  const url = getApiUrl(`/api/judge-presence/${id}/offline`);
  try {
    const sent = navigator.sendBeacon(
      url,
      new Blob([JSON.stringify({ judgeId: id })], { type: "application/json" })
    );
    if (sent) return;
  } catch {
    // Fall through to fetch below.
  }
  fetch(url, { method: "POST", keepalive: true }).catch(() => {});
}

// Come back to life (tab visible again, network back): reconnect if needed
// and heartbeat immediately so the admin dot turns green without a refresh.
export function reconnectJudgeSocket() {
  sendJudgePresenceHeartbeat();
  if (socket && !socket.connected) socket.connect();
}

function startHeartbeat() {
  stopHeartbeat(); // Clear any existing heartbeat

  // Beat once right away, then on the timer.
  if (socket && socket.connected && currentJudgeId != null) {
    socket.emit("judge-heartbeat", currentJudgeId);
  }
  sendJudgePresenceHeartbeat();

  heartbeatInterval = setInterval(() => {
    if (socket && socket.connected && currentJudgeId != null) {
      socket.emit("judge-heartbeat", currentJudgeId);
    }
    // HTTP poll runs even while the socket is down, so a reconnecting judge
    // is not shown offline during the gap.
    sendJudgePresenceHeartbeat();
  }, HEARTBEAT_MS);
}

function stopHeartbeat() {
  if (heartbeatInterval) {
    clearInterval(heartbeatInterval);
    heartbeatInterval = null;
  }
}

export function connectJudgeSocket(judgeId: number | string) {
  currentJudgeId = judgeId;
  bindOnlineListener();

  if (!socket) {
    const isProduction = window.location.protocol === 'https:';
    socket = io({
      path: "/tabulation/ws",
      transports: ["polling"],  // Use polling only to avoid WebSocket 400 errors
      secure: isProduction,
      timeout: 15000,          // Reduced timeout for faster detection
      forceNew: false,
      reconnection: true,
      reconnectionAttempts: Infinity, // Never give up: a long WLAN outage should recover by itself
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      randomizationFactor: 0.5,
      upgrade: false           // Disable WebSocket upgrades entirely
    });
    handlersBound = false;
  }

  const activeSocket = socket;

  // Say "online" over HTTP straight away too, so the admin sees this judge
  // even before the socket finishes connecting.
  sendJudgePresenceHeartbeat();

  // Attach the listeners only once: attaching them again on every call
  // left the page with dead handlers on the previous socket.
  if (handlersBound) return activeSocket;

  activeSocket.on("connect", () => {
    console.log("Judge socket connected:", currentJudgeId, "Transport:", activeSocket.io.engine.transport.name);
    activeSocket.emit("judge-online", currentJudgeId);
    // A reconnect creates a fresh connection on the server, so the room
    // membership is gone: join it again to keep receiving the admin's changes.
    rejoinEventRoom();
    startHeartbeat();
  });

  activeSocket.on("connect_error", (error) => {
    console.error("Judge socket connection error:", error);
    stopHeartbeat();
    // Still poll over HTTP: the connection may come back on its own.
    sendJudgePresenceHeartbeat();
  });

  activeSocket.on("disconnect", (reason) => {
    console.log("Judge socket disconnected:", reason);
    stopHeartbeat();
    if (reason === "transport close" || reason === "transport error") {
      console.log("Network-related disconnect, will attempt to reconnect...");
    } else if (reason === "io client disconnect") {
      console.log("Client-initiated disconnect, no reconnection needed");
    }
  });

  activeSocket.on("reconnect", (attemptNumber) => {
    console.log("Judge socket reconnected after", attemptNumber, "attempts");
    activeSocket.emit("judge-online", currentJudgeId);
    rejoinEventRoom();
    startHeartbeat();
  });

  activeSocket.on("reconnect_error", (error) => {
    console.error("Judge socket reconnection error:", error);
  });

  activeSocket.on("reconnect_failed", () => {
    console.error("Judge socket failed to reconnect after all attempts");
    stopHeartbeat();
  });

  handlersBound = true;

  return activeSocket;
}

export function joinEventRoom(eventId: number | string) {
  currentEventId = eventId;

  if (socket) {
    console.log("Joining event room:", eventId);
    socket.emit("join-event", eventId);
  } else {
    // The room is remembered and joined as soon as the socket connects
    console.log("Socket not ready yet, will join event room on connect:", eventId);
  }
}

export function disconnectJudgeSocket() {
  stopHeartbeat();
  if (socket) {
    socket.disconnect();
    socket = null;
  }
  handlersBound = false;
}
