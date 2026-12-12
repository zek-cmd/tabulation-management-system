import { io, Socket } from "socket.io-client";
import { getApiUrl } from "@/lib/api";

let socket: Socket | null = null;

let heartbeatInterval: ReturnType<typeof setInterval> | null = null;

// Remembered so a reconnect rejoins the event room by itself
let currentJudgeId: number | string | null = null;
let currentEventId: number | string | null = null;

// ---------------------------------------------------------------------------
// One device per judge (session lock)
//
// Every judge screen makes up its own session id and keeps it in this tab's
// session storage, so reloading this tab keeps the same session while
// another device, browser or tab gets a different one. The first device to
// claim a judge owns it; when the server says "another device owns this
// judge" (a refused claim, a refused heartbeat, or a 'session-conflict'
// socket message), this module fires JUDGE_SESSION_CONFLICT_EVENT on the
// window and the scoring screen turns that into a sign-out to the menu.
// ---------------------------------------------------------------------------
export const JUDGE_SESSION_CONFLICT_EVENT = "judge-session-conflict";

let currentSessionId: string | null = null;
let conflictNotified = false;

export function getJudgeSessionId(judgeId?: number | string): string | null {
  const id = judgeId ?? currentJudgeId;
  if (id == null || typeof window === "undefined") return currentSessionId;
  const key = `judge-session:${id}`;
  try {
    const existing = window.sessionStorage.getItem(key);
    if (existing) {
      currentSessionId = existing;
      return existing;
    }
    const created =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
    window.sessionStorage.setItem(key, created);
    currentSessionId = created;
    return created;
  } catch {
    // Storage blocked (private mode): fall back to an in-memory id, which
    // still identifies this tab for as long as it stays open.
    if (!currentSessionId) currentSessionId = `tab-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    return currentSessionId;
  }
}

function judgePayload(judgeId?: number | string | null) {
  const id = judgeId ?? currentJudgeId;
  return { judgeId: id, sessionId: id == null ? null : getJudgeSessionId(id) };
}

function notifySessionConflict() {
  stopHeartbeat();
  if (socket) {
    socket.disconnect();
    socket = null;
    handlersBound = false;
  }
  if (conflictNotified || typeof window === "undefined") return;
  conflictNotified = true;
  window.dispatchEvent(new CustomEvent(JUDGE_SESSION_CONFLICT_EVENT));
}

// Ask the server to give this device the judge's one session.
// true  = this device owns the judge now (or the server could not be
//         reached, in which case the heartbeat checks below still enforce
//         the lock once the connection is back)
// false = another device owns this judge: the caller must leave for the menu
// The conflict event is fired as well, so a screen that only listens for
// that event signs out the same way.
export async function claimJudgeSession(judgeId: number | string): Promise<boolean> {
  const sessionId = getJudgeSessionId(judgeId);
  if (sessionId == null || typeof window === "undefined") return true;
  try {
    const res = await fetch(
      getApiUrl(`/api/judge-session/${judgeId}/claim?sessionId=${encodeURIComponent(sessionId)}`),
      { method: "POST", headers: { "x-judge-session": sessionId } }
    );
    if (res.status === 409) {
      notifySessionConflict();
      return false;
    }
    if (res.ok) conflictNotified = false;
    return res.ok;
  } catch {
    return true;
  }
}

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
  const sessionId = getJudgeSessionId(id);
  fetch(getApiUrl(`/api/judge-presence/${id}/heartbeat?sessionId=${encodeURIComponent(sessionId ?? "")}`), {
    method: "POST",
    headers: sessionId ? { "x-judge-session": sessionId } : undefined,
    keepalive: true,
  })
    .then((res) => {
      // 409 = another device owns this judge. Stop everything here; the
      // scoring screen listens for the event and returns to the menu.
      if (res.status === 409) notifySessionConflict();
    })
    .catch(() => {
      // Offline right now: the socket reconnect + next beats will recover us.
    });
}

// "I am leaving" signal, built for a closing page: sendBeacon delivers even
// while the tab is going away, which a normal fetch often does not.
export function markJudgeOffline(judgeId?: number | string) {
  const id = judgeId ?? currentJudgeId;
  const sessionId = id == null ? null : getJudgeSessionId(id);
  stopHeartbeat();
  if (socket && socket.connected) {
    socket.emit("judge-offline", judgePayload(id));
  }
  if (id == null || typeof window === "undefined") return;
  // The session id in the URL tells the server this goodbye is from the
  // owning device, so a second device closing its page cannot free (or
  // kick) the first device's session.
  const query = sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : "";
  const url = getApiUrl(`/api/judge-presence/${id}/offline${query}`);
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
    socket.emit("judge-heartbeat", judgePayload());
  }
  sendJudgePresenceHeartbeat();

  heartbeatInterval = setInterval(() => {
    if (socket && socket.connected && currentJudgeId != null) {
      socket.emit("judge-heartbeat", judgePayload());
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
    activeSocket.emit("judge-online", judgePayload());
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

  // The server refused this device because another device owns this judge
  // (it signed in first). Stop here and let the screen leave for the menu.
  activeSocket.on("session-conflict", () => {
    console.log("Judge session conflict: another device owns this judge session");
    notifySessionConflict();
  });

  activeSocket.on("reconnect", (attemptNumber) => {
    console.log("Judge socket reconnected after", attemptNumber, "attempts");
    activeSocket.emit("judge-online", judgePayload());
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
