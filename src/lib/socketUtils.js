// Socket utility for emitting events
let ioInstance = null;

// Same quiet rule as server.js: --quiet / -q / --silent on the command line,
// or QUIET=1 in the environment. Keeps the dev console readable.
const QUIET =
  process.argv.some((a) => a === '--quiet' || a === '-q' || a === '--silent') ||
  ['1', 'true', 'yes', 'on'].includes(String(process.env.QUIET || '').toLowerCase());

function log(...args) {
  if (!QUIET) console.log(...args);
}

function setIoInstance(io) {
  ioInstance = io;
  log('setIoInstance called with io:', !!io);
}

function emitPhaseChange(eventId, currentPhase) {
  log("Emitting phase change:", { eventId, currentPhase, ioInstance: !!ioInstance });
  if (ioInstance) {
    ioInstance.to(`event-${eventId}`).emit('phase-changed', { currentPhase });
    log("Phase change emitted to room:", `event-${eventId}`);
  } else {
    console.error("Cannot emit phase change: ioInstance not set");
  }
}

// ---------------------------------------------------------------------------
// Judge session registry (one active device per judge)
//
// A judge is allowed to score from ONE device at a time. The first device
// that claims a judge owns that judge's session; any other device claiming
// the same judge is refused, so two phones can never score as the same
// judge at once. The owner proves it with a session id it generated for
// itself (kept in its tab, so a reload of the same tab keeps the session,
// while another device or browser gets a different one).
//
// This registry lives here because both server.js (presence over sockets
// and HTTP heartbeats) and the Next API routes (score submissions) run in
// the same process and must agree on who owns a judge.
// ---------------------------------------------------------------------------

const JUDGE_SESSION_STALE_MS = 20000; // 4 missed 5s heartbeats = offline

// judgeKey -> { sessionId, socketId, lastSeen }
const judgeSessions = new Map();

function judgeKeyOf(id) {
  const text = String(id ?? '').trim();
  return /^\d+$/.test(text) ? Number(text) : text;
}

// Drop judges whose heartbeat went stale. Returns true if anyone was dropped.
function pruneStaleJudgeSessions(now = Date.now()) {
  let changed = false;
  for (const [judgeId, entry] of judgeSessions.entries()) {
    if (now - entry.lastSeen > JUDGE_SESSION_STALE_MS) {
      judgeSessions.delete(judgeId);
      changed = true;
    }
  }
  return changed;
}

function getJudgeSession(judgeId, now = Date.now()) {
  const entry = judgeSessions.get(judgeKeyOf(judgeId));
  if (!entry) return null;
  if (now - entry.lastSeen > JUDGE_SESSION_STALE_MS) {
    judgeSessions.delete(judgeKeyOf(judgeId));
    return null;
  }
  return entry;
}

function isJudgeSessionOwner(judgeId, sessionId) {
  const entry = getJudgeSession(judgeId);
  return !!entry && !!sessionId && entry.sessionId === String(sessionId);
}

// Claim a judge for this session. The first fresh claim wins; a different
// session is refused while the owner's heartbeat is still fresh.
// Returns { ok: true } or { ok: false, conflict: true }.
function claimJudgeSession(judgeId, sessionId, socketId) {
  const key = judgeKeyOf(judgeId);
  if (!key) return { ok: false, conflict: false };
  pruneStaleJudgeSessions();
  const existing = judgeSessions.get(key);
  if (sessionId) {
    const sid = String(sessionId);
    // A fresh entry owned by a DIFFERENT session keeps the judge.
    // An entry with no session id (older client before this lock existed)
    // or no entry at all is claimable.
    if (existing && existing.sessionId && existing.sessionId !== sid) {
      return { ok: false, conflict: true };
    }
    judgeSessions.set(key, {
      sessionId: sid,
      socketId: socketId || (existing && existing.socketId) || null,
      lastSeen: Date.now(),
    });
    return { ok: true };
  }
  // No session id offered (legacy client): presence only, never steals.
  judgeSessions.set(key, {
    sessionId: (existing && existing.sessionId) || null,
    socketId: socketId || (existing && existing.socketId) || null,
    lastSeen: Date.now(),
  });
  return { ok: true };
}

// Refresh an owner's heartbeat. A heartbeat from a different session is a
// conflict: that device must stop (it is the second device).
function touchJudgeSession(judgeId, sessionId, socketId) {
  const key = judgeKeyOf(judgeId);
  if (!key) return { ok: false, conflict: false };
  pruneStaleJudgeSessions();
  const existing = judgeSessions.get(key);
  if (sessionId && existing && existing.sessionId && existing.sessionId !== String(sessionId)) {
    return { ok: false, conflict: true };
  }
  return claimJudgeSession(key, sessionId, socketId);
}

// Release a judge, but only for the owning session: the second device
// closing its page must never free (or kick) the first device's session.
function releaseJudgeSession(judgeId, sessionId) {
  const key = judgeKeyOf(judgeId);
  const existing = judgeSessions.get(key);
  if (!existing) return false;
  if (sessionId && existing.sessionId && existing.sessionId !== String(sessionId)) {
    return false;
  }
  judgeSessions.delete(key);
  return true;
}

function activeJudgeIds() {
  pruneStaleJudgeSessions();
  return Array.from(judgeSessions.keys());
}

module.exports = {
  setIoInstance,
  emitPhaseChange,
  judgeSessions,
  JUDGE_SESSION_STALE_MS,
  judgeKeyOf,
  pruneStaleJudgeSessions,
  getJudgeSession,
  isJudgeSessionOwner,
  claimJudgeSession,
  touchJudgeSession,
  releaseJudgeSession,
  activeJudgeIds,
};
