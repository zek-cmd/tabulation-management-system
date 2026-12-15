const fs = require('fs');
const nodePath = require('path');

// ---------------------------------------------------------------------------
// Build once, then serve that build (npm start)
// In development Next recompiles a page the moment you open it, which is why a
// first click feels slow. `npm run build` does all of that work up front, and
// `node server.js --prod` (what `npm start` runs) serves the finished result
// without recompiling anything. This has to be decided before the env file is
// picked below, so the flag is read first.
// ---------------------------------------------------------------------------
const ARGV = process.argv.slice(2);
if (
  (ARGV.includes('--prod') || ARGV.includes('--production')) &&
  !process.env.NODE_ENV
) {
  process.env.NODE_ENV = 'production';
}

// Each mode has its own env file. When that file is missing - a machine that
// only has .env - fall back to .env instead of starting with no settings.
const MODE_ENV = nodePath.join(
  __dirname,
  process.env.NODE_ENV === 'production' ? '.env.production' : '.env.development'
);
require('dotenv').config({
  path: fs.existsSync(MODE_ENV) ? MODE_ENV : nodePath.join(__dirname, '.env'),
  override: false,
});
const { createServer } = require('http');
const next = require('next');
const socketIo = require('socket.io');
const { setIoInstance, judgeSessions, pruneStaleJudgeSessions, getJudgeSession, claimJudgeSession, touchJudgeSession, releaseJudgeSession } = require(__dirname + '/src/lib/socketUtils');

// ---------------------------------------------------------------------------
// Quiet mode
// In development this server prints one line for every socket that connects,
// sends a heartbeat or leaves, which buries anything useful. Start it quietly:
//     npm run dev:quiet             (shortcut - no extra typing)
//     npm run dev -- --quiet        (npm needs the extra -- to pass the flag on)
//     node server.js --quiet
//     PowerShell:  $env:QUIET=1; npm run dev
// The startup lines (the addresses to open) are always printed.
// ---------------------------------------------------------------------------
const QUIET = resolveQuiet(process.argv, process.env);

function resolveQuiet(argv, env) {
  const args = argv || [];
  const flag = args.some((a) => a === '--quiet' || a === '-q' || a === '--silent');
  const fromEnv = ['1', 'true', 'yes', 'on'].includes(String(env.QUIET || '').toLowerCase());
  return flag || fromEnv;
}

// Chatter goes through here and vanishes in quiet mode.
function log(...args) {
  if (!QUIET) console.log(...args);
}

// ---------------------------------------------------------------------------
// Quiet mode also has to hush lines this file does not print itself: Next's
// compile and request lines, Prisma's query log, and the dotenv banner. Those
// are written straight to stdout/stderr, so the streams are filtered here.
// Errors and warnings still come through.
// ---------------------------------------------------------------------------
const QUIET_LINE_PATTERNS = [
  /^[○◐◓◑◒✓✔✗×⚠▲▼◇◆●■]\s*(Compiling|Compiled|Finalizing)\b/i,
  /^(Compiling|Compiled|Finalizing)\b/i,
  /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+\S+\s+\d{3}\s+in\s+[\d.]+\s*m?s\b/,
  /Cross origin request detected/i,
  /^Read more: https:\/\/nextjs\.org\//i,
  /^prisma:(query|info)\b/i,
  /^\[dotenv@/i,
];

function stripAnsi(text) {
  return text.replace(/\u001b\[[0-9;]*[A-Za-z]/g, '');
}

function isChatterLine(line) {
  const plain = stripAnsi(line).trim();
  if (!plain) return false;
  return QUIET_LINE_PATTERNS.some((re) => re.test(plain));
}

// Drops the chatter lines of one write, keeping the rest (and the newlines).
function filterChunk(text) {
  const hadNewline = text.endsWith('\n');
  const lines = text.split('\n');
  if (hadNewline) lines.pop();
  const kept = lines.filter((line) => !isChatterLine(line));
  if (kept.length === 0) return '';
  return kept.join('\n') + (hadNewline ? '\n' : '');
}

function installQuietStreams() {
  for (const name of ['stdout', 'stderr']) {
    const stream = process[name];
    if (!stream || stream.__quietPatched) continue;
    const original = stream.write.bind(stream);
    // Lines can arrive in pieces, so the tail of a write is carried over to the
    // next one until its newline shows up.
    let pending = '';
    stream.write = function (chunk, encoding, callback) {
      let text;
      if (typeof chunk === 'string') text = chunk;
      else if (Buffer.isBuffer(chunk)) text = chunk.toString('utf8');
      else if (chunk instanceof Uint8Array) text = Buffer.from(chunk).toString('utf8');
      else text = String(chunk);

      const cb = typeof encoding === 'function' ? encoding : callback;
      const encoder = typeof encoding === 'string' ? encoding : 'utf8';

      pending += text;
      const lastBreak = pending.lastIndexOf('\n');
      if (lastBreak === -1) {
        // A whole line that is already recognisable as chatter goes now.
        if (isChatterLine(pending)) {
          pending = '';
          if (typeof cb === 'function') process.nextTick(cb);
          return true;
        }
        return true;
      }

      const ready = pending.slice(0, lastBreak + 1);
      pending = pending.slice(lastBreak + 1);
      const filtered = filterChunk(ready);
      if (!filtered) {
        if (typeof cb === 'function') process.nextTick(cb);
        return true;
      }
      return original(filtered, encoder, cb);
    };
    stream.__quietPatched = true;
  }
}

if (QUIET) {
  // Tell the rest of the app (Prisma's log setting, API routes) it is quiet.
  process.env.QUIET = '1';
  installQuietStreams();
}

// Startup lines stay, so you always know where the app is running.
function say(...args) {
  console.log(...args);
}

const dev = process.env.NODE_ENV !== 'production';

// Served without a build, production mode has nothing to hand out.
if (!dev && !fs.existsSync(nodePath.join(__dirname, '.next', 'BUILD_ID'))) {
  console.error('> No production build found.');
  console.error('> Run "npm run build" once, then "npm start".');
  process.exit(1);
}

const app = next({ dev });
const handle = app.getRequestHandler();

// Pick the port to listen on: --port <n> / --port=<n> argument first,
// then PORT from the environment, then 3000.
function resolvePort(argv, env) {
  const args = argv || [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--port' || arg === '-p') {
      if (args[i + 1]) return args[i + 1];
    }
    if (arg.startsWith('--port=')) {
      return arg.slice('--port='.length);
    }
  }
  return env.PORT || 3000;
}

// In-memory map to track active judges. This IS the shared judge-session
// registry (src/lib/socketUtils.js): server.js, the socket handlers and the
// Next API routes all read the same map, so they agree on which device owns
// a judge. Entry shape: { sessionId, socketId, lastSeen }.
const activeJudges = judgeSessions;

// Global reference to io instance for API routes
let ioInstance = null;

app.prepare().then(() => {
  const server = createServer((req, res) => {
    handle(req, res);
  });

  const io = socketIo(server, {
    path: '/tabulation/ws',
    cors: { 
      origin: '*',
      methods: ['GET', 'POST'],
      credentials: true
    },
    allowEIO3: true,
    transports: ['polling', 'websocket'],
    pingTimeout: 30000,      // Reduced from 60s to 30s for faster detection
    pingInterval: 10000,     // Reduced from 25s to 10s for more frequent checks
    upgradeTimeout: 30000,   // Timeout for transport upgrades
    maxHttpBufferSize: 1e6,  // Limit buffer size
    allowUpgrades: true,     // Allow transport upgrades
    cookie: false            // Don't use cookies for session persistence
  });

  // Store io instance globally for API routes
  ioInstance = io;

  // --- Judge presence -----------------------------------------------------
  // A judge is "online" only while their heartbeat is fresh. Judges poll
  // every few seconds (socket heartbeat, plus an HTTP heartbeat as backup),
  // so a judge who loses the LAN/WLAN, closes the scoring page, or whose
  // phone dies stops heartbeating and is swept out here automatically --
  // no page refresh anywhere, and no stale green dot on the admin screen.
  const JUDGE_STALE_MS = 20000; // 4 missed heartbeats (every 5s) = offline

  function judgeKeyOf(id) {
    const text = String(id ?? '').trim();
    return /^\d+$/.test(text) ? Number(text) : text;
  }

  function pruneStaleJudges() {
    return pruneStaleJudgeSessions();
  }

  function emitJudgesStatus() {
    pruneStaleJudges();
    io.emit('judges-status', Array.from(activeJudges.keys()));
  }

  // A judge payload is either the bare id (older clients) or
  // { judgeId, sessionId } from a client that takes part in the
  // one-device-per-judge lock.
  function parseJudgePayload(payload, fallbackKey) {
    if (payload && typeof payload === 'object') {
      return {
        judgeId: judgeKeyOf(payload.judgeId ?? payload.id ?? fallbackKey),
        sessionId: payload.sessionId ? String(payload.sessionId) : null,
      };
    }
    return { judgeId: judgeKeyOf(payload ?? fallbackKey), sessionId: null };
  }

  // The owning session id of an HTTP request, from ?sessionId= (sendBeacon
  // friendly) or the x-judge-session header.
  function sessionIdOf(req) {
    try {
      const fromQuery = new URL(req.url || '', 'http://localhost').searchParams.get('sessionId');
      if (fromQuery) return fromQuery;
    } catch { /* fall through to the header */ }
    const fromHeader = req.headers['x-judge-session'];
    return fromHeader ? String(fromHeader) : null;
  }

  // Record (or refresh) a judge as online. Emits only when the set changes,
  // so a heartbeat every few seconds does not spam every admin screen.
  // Returns { ok, conflict }: conflict means a DIFFERENT device already owns
  // this judge, so the caller (the second device) must stop.
  function touchJudge(judgeId, socketId, sessionId) {
    const key = judgeKeyOf(judgeId);
    if (!key) return { ok: false, conflict: false };
    const wasOnline = !!getJudgeSession(key);
    const result = touchJudgeSession(key, sessionId, socketId);
    if (result.ok && !wasOnline) emitJudgesStatus();
    return result;
  }

  // Go offline - but only for the owning session. The second device leaving
  // must never free the first device's session and mark that judge offline.
  function removeJudge(judgeId, sessionId) {
    const key = judgeKeyOf(judgeId);
    if (key && releaseJudgeSession(key, sessionId)) emitJudgesStatus();
  }

  // Set io instance in socket utils
  setIoInstance(io);
  log('Socket.IO instance set in socketUtils');

  io.on('connection', (socket) => {
    log('Socket connected:', socket.id, 'Transport:', socket.conn.transport.name);

    // Hand this screen the current list straight away, so the admin's chat
    // shows the right online dots even before any judge connects or leaves.
    emitJudgesStatus();
    
    // Expect judge to send their ID on connect
    // The client sends the id as text (it comes from the page URL), while the
    // admin screens hold numbers - store it as a number so every list matches.
    socket.on('judge-online', (judgeId) => {
      const parsed = parseJudgePayload(judgeId, null);
      const judgeKey = parsed.judgeId;
      if (!judgeKey) return;
      // One device per judge: if another device owns this judge, refuse
      // this socket and tell it to leave. The first device keeps scoring.
      const result = touchJudge(judgeKey, socket.id, parsed.sessionId);
      if (!result.ok && result.conflict) {
        log('Judge session conflict (second device refused):', judgeKey, 'Socket:', socket.id);
        socket.emit('session-conflict', { judgeId: judgeKey });
        socket.disconnect(true);
        return;
      }
      socket.data.judgeKey = judgeKey;
      socket.data.sessionId = parsed.sessionId;
      log('Judge online:', judgeKey, 'Socket:', socket.id);
      log('Active judges:', Array.from(activeJudges.keys()));
    });

    // Allow judges to join event-specific rooms for real-time updates
    socket.on('join-event', (eventId) => {
      log('Judge joining event room:', eventId);
      socket.join(`event-${eventId}`);
      log('Current rooms for socket:', Array.from(socket.rooms));
    });

    // Handle heartbeat/ping from judge clients: refresh last-seen, and bring
    // the judge back if they had already been swept offline (e.g. after a
    // network drop longer than the stale window).
    socket.on('judge-heartbeat', (judgeId) => {
      const parsed = parseJudgePayload(judgeId, socket.data.judgeKey);
      const judgeKey = parsed.judgeId;
      if (judgeKey) {
        const sessionId = parsed.sessionId || socket.data.sessionId;
        const result = touchJudge(judgeKey, socket.id, sessionId);
        if (!result.ok && result.conflict) {
          log('Judge heartbeat conflict (second device stopped):', judgeKey);
          socket.emit('session-conflict', { judgeId: judgeKey });
          socket.disconnect(true);
          return;
        }
        socket.data.judgeKey = judgeKey;
        if (sessionId) socket.data.sessionId = sessionId;
      }
    });

    // The judge says goodbye (page closing, leaving the scoring screen, or
    // pressing Logout): go offline right now instead of waiting for expiry.
    socket.on('judge-offline', (judgeId) => {
      const parsed = parseJudgePayload(judgeId, socket.data.judgeKey);
      log('Judge offline (client signal):', parsed.judgeId);
      removeJudge(parsed.judgeId, parsed.sessionId || socket.data.sessionId);
    });

    // Handle connection errors
    socket.on('connect_error', (error) => {
      log('Socket connection error:', socket.id, error);
    });

    socket.on('disconnect', (reason) => {
      log('Socket disconnected:', socket.id, 'Reason:', reason);
      // Only clear the entry if it still points at THIS socket: a judge who
      // reconnected already has a newer socket id and must stay online.
      const judgeKey = socket.data.judgeKey;
      if (judgeKey != null) {
        const entry = activeJudges.get(judgeKeyOf(judgeKey));
        if (entry && entry.socketId === socket.id) {
          activeJudges.delete(judgeKeyOf(judgeKey));
          emitJudgesStatus();
        }
      } else {
        for (const [judgeId, entry] of activeJudges.entries()) {
          if (entry.socketId === socket.id) {
            activeJudges.delete(judgeId);
            emitJudgesStatus();
            break;
          }
        }
      }
      log('Active judges after disconnect:', Array.from(activeJudges.keys()));
    });
  });

  // Sweep judges whose heartbeat went stale (network lost, page closed
  // without a goodbye, phone died). Runs often so the admin screen flips a
  // judge to offline within seconds, not on the next manual refresh.
  setInterval(() => {
    if (pruneStaleJudges()) {
      io.emit('judges-status', Array.from(activeJudges.keys()));
      log('Presence sweep, active judges:', Array.from(activeJudges.keys()));
    }
  }, 5000);

  // Expose endpoint for admin to get active judges
  server.on('request', (req, res) => {
    if (req.url === '/api/active-judges' || req.url === '/tabulation/api/active-judges') {
      // Expire stale judges first, so a plain poll never reports a ghost.
      pruneStaleJudges();
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({
        activeJudges: Array.from(activeJudges.keys()),
        judges: Array.from(activeJudges.entries()).map(([judgeId, entry]) => ({
          judgeId,
          online: true,
          lastSeen: entry.lastSeen,
        })),
        serverTime: Date.now(),
      }));
    }

    // Judge session claim: POST claim = "this device takes this judge",
    // POST release = "this device is done". The first fresh claim wins;
    // a claim from another device while the owner is heartbeating gets a
    // 409, which is how the second device learns to leave for the menu.
    // The session id rides in ?sessionId= or the x-judge-session header.
    const claimMatch = req.url?.split('?')[0].match(/^\/(?:tabulation\/)?api\/judge-session\/([^/]+)\/(claim|release)\/?$/);
    if (claimMatch && req.method === 'POST') {
      const judgeId = decodeURIComponent(claimMatch[1]);
      const sessionId = sessionIdOf(req);
      res.setHeader('Content-Type', 'application/json');
      if (claimMatch[2] === 'claim') {
        const result = claimJudgeSession(judgeId, sessionId, null);
        if (!result.ok && result.conflict) {
          res.statusCode = 409;
          log(`Session claim refused (judge ${judgeId} already active on another device)`);
          res.end(JSON.stringify({ success: false, error: 'session-conflict', active: true }));
        } else {
          emitJudgesStatus();
          res.end(JSON.stringify({ success: true, online: true, activeJudges: Array.from(activeJudges.keys()) }));
        }
      } else {
        removeJudge(judgeId, sessionId);
        res.end(JSON.stringify({ success: true, online: false }));
      }
    }

    // Judge presence poll: POST heartbeat = "still here", POST offline =
    // "page closed / left". This is the HTTP backup to the socket heartbeat,
    // and the page-close signal (sendBeacon) lands here when the socket is
    // already gone. Both work with or without the /tabulation prefix.
    // A heartbeat carrying a session id that is NOT the owner's gets a 409,
    // so a second device that is already on the scoring screen is stopped
    // within one heartbeat instead of scoring alongside the first device.
    const presenceMatch = req.url?.split('?')[0].match(/^\/(?:tabulation\/)?api\/judge-presence\/([^/]+)\/(heartbeat|offline)\/?$/);
    if (presenceMatch && req.method === 'POST') {
      const judgeId = decodeURIComponent(presenceMatch[1]);
      const sessionId = sessionIdOf(req);
      res.setHeader('Content-Type', 'application/json');
      if (presenceMatch[2] === 'heartbeat') {
        const result = touchJudge(judgeId, null, sessionId);
        pruneStaleJudges();
        if (!result.ok && result.conflict) {
          res.statusCode = 409;
          res.end(JSON.stringify({ success: false, error: 'session-conflict', online: false, activeJudges: Array.from(activeJudges.keys()) }));
        } else {
          res.end(JSON.stringify({
            success: true,
            online: true,
            activeJudges: Array.from(activeJudges.keys()),
          }));
        }
      } else {
        log(`Presence: judge ${judgeId} signalled offline (page closed/left)`);
        removeJudge(judgeId, sessionId);
        pruneStaleJudges();
        res.end(JSON.stringify({
          success: true,
          online: false,
          activeJudges: Array.from(activeJudges.keys()),
        }));
      }
    }

    // Handle phase change emissions from API routes
    if (req.url?.startsWith('/api/emit-phase-change/') || req.url?.startsWith('/tabulation/api/emit-phase-change/')) {
      const urlParts = req.url.split('/');
      // Adjust indices based on whether base path is present
      const isBasePath = req.url?.startsWith('/tabulation/');
      const eventId = urlParts[isBasePath ? 4 : 3];
      const currentPhase = urlParts[isBasePath ? 5 : 4];

      if (eventId && currentPhase) {
        log(`Emitting phase change from HTTP: eventId=${eventId}, phase=${currentPhase}`);
        const room = `event-${eventId}`;
        const socketsInRoom = io.sockets.adapter.rooms.get(room);
        log(`Sockets in room ${room}:`, socketsInRoom ? Array.from(socketsInRoom) : 'none');
        io.to(room).emit('phase-changed', { currentPhase });
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: true }));
      } else {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: 'Invalid parameters' }));
      }
    }

    // Handle judge lock change emissions from API routes
    if (req.url?.startsWith('/api/emit-judge-lock-change/') || req.url?.startsWith('/tabulation/api/emit-judge-lock-change/')) {
      const urlParts = req.url.split('/');
      // Adjust indices based on whether base path is present
      const isBasePath = req.url?.startsWith('/tabulation/');
      const eventId = urlParts[isBasePath ? 4 : 3];
      const judgeId = urlParts[isBasePath ? 5 : 4];
      const phase = urlParts[isBasePath ? 6 : 5];
      const locked = urlParts[isBasePath ? 7 : 6] === 'true';

      if (eventId && judgeId && phase) {
        log(`Emitting judge lock change from HTTP: eventId=${eventId}, judgeId=${judgeId}, phase=${phase}, locked=${locked}`);
        io.to(`event-${eventId}`).emit('judge-lock-changed', { judgeId: parseInt(judgeId), phase, locked });
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: true }));
      } else {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: 'Invalid parameters' }));
      }
    }

    // Handle a single contestant's scores being cleared by the admin.
    // The judge screen uses this to empty that row's fields right away, without
    // touching what is typed for any other contestant. It is checked before the
    // broader data-change route so the more specific URL wins.
    if (req.url?.startsWith('/api/emit-contestant-reset/') || req.url?.startsWith('/tabulation/api/emit-contestant-reset/')) {
      const cleanUrl = req.url.split('?')[0];
      const urlParts = cleanUrl.split('/');
      const isBasePath = cleanUrl.startsWith('/tabulation/');
      const eventId = urlParts[isBasePath ? 4 : 3];
      const judgeId = urlParts[isBasePath ? 5 : 4];
      const contestantId = urlParts[isBasePath ? 6 : 5];
      const phase = urlParts[isBasePath ? 7 : 6];

      if (eventId && judgeId && contestantId && phase) {
        log(`Emitting contestant reset from HTTP: eventId=${eventId}, judgeId=${judgeId}, contestantId=${contestantId}, phase=${phase}`);
        io.to(`event-${eventId}`).emit('contestant-reset', {
          eventId: parseInt(eventId),
          judgeId: parseInt(judgeId),
          contestantId: parseInt(contestantId),
          phase,
        });
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: true }));
      } else {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: 'Invalid parameters' }));
      }
    }

    // Handle a single contestant being reopened by the admin without clearing
    // its scores (Raw Scores > that contestant's Unlock button). The judge
    // screen uses this only to show a notice naming the contestant, since the
    // score change itself already arrives as a plain data change.
    if (req.url?.startsWith('/api/emit-contestant-unlock/') || req.url?.startsWith('/tabulation/api/emit-contestant-unlock/')) {
      const cleanUrl = req.url.split('?')[0];
      const urlParts = cleanUrl.split('/');
      const isBasePath = cleanUrl.startsWith('/tabulation/');
      const eventId = urlParts[isBasePath ? 4 : 3];
      const judgeId = urlParts[isBasePath ? 5 : 4];
      const contestantId = urlParts[isBasePath ? 6 : 5];

      if (eventId && judgeId && contestantId) {
        log(`Emitting contestant unlock from HTTP: eventId=${eventId}, judgeId=${judgeId}, contestantId=${contestantId}`);
        io.to(`event-${eventId}`).emit('contestant-unlocked', {
          eventId: parseInt(eventId),
          judgeId: parseInt(judgeId),
          contestantId: parseInt(contestantId),
        });
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: true }));
      } else {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: 'Invalid parameters' }));
      }
    }

    // Handle one judge's criteria being unlocked or cleared by the admin
    // (Raw Scores > Finished criteria). The judge's sheet uses this to put that
    // criteria back on screen straight away, with only the boxes the admin
    // opened - a plain data change was not enough for an open sheet.
    if (req.url?.startsWith('/api/emit-criteria-reopened/') || req.url?.startsWith('/tabulation/api/emit-criteria-reopened/')) {
      const cleanUrl = req.url.split('?')[0];
      const urlParts = cleanUrl.split('/');
      const isBasePath = cleanUrl.startsWith('/tabulation/');
      const eventId = urlParts[isBasePath ? 4 : 3];
      const judgeId = urlParts[isBasePath ? 5 : 4];
      const criteriaId = urlParts[isBasePath ? 6 : 5];
      const subsParam = new URLSearchParams(req.url.split('?')[1] || '').get('subs') || '';
      const subCriteriaIds = subsParam
        .split(',')
        .map((v) => parseInt(v, 10))
        .filter((n) => Number.isFinite(n) && n > 0);

      if (eventId && judgeId && criteriaId) {
        log(`Emitting criteria reopened from HTTP: eventId=${eventId}, judgeId=${judgeId}, criteriaId=${criteriaId}`);
        io.to(`event-${eventId}`).emit('criteria-reopened', {
          eventId: parseInt(eventId),
          judgeId: parseInt(judgeId),
          criteriaId: parseInt(criteriaId),
          subCriteriaIds,
        });
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: true }));
      } else {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: 'Invalid parameters' }));
      }
    }

    // Handle a bulk clear of scores by the admin for one or more judges.
    // The judge screens use this to empty every box at once, so a cleared sheet
    // never keeps showing old numbers. Checked before the broader data-change
    // route so the more specific URL wins.
    if (req.url?.startsWith('/api/emit-scores-cleared/') || req.url?.startsWith('/tabulation/api/emit-scores-cleared/')) {
      const cleanUrl = req.url.split('?')[0];
      const urlParts = cleanUrl.split('/');
      const isBasePath = cleanUrl.startsWith('/tabulation/');
      const eventId = urlParts[isBasePath ? 4 : 3];
      const phase = urlParts[isBasePath ? 5 : 4];
      const judgeIds = (urlParts[isBasePath ? 6 : 5] || '')
        .split(',')
        .map(id => parseInt(id))
        .filter(id => !isNaN(id));

      if (eventId && judgeIds.length) {
        log(`Emitting scores cleared from HTTP: eventId=${eventId}, phase=${phase}, judges=${judgeIds.join(',')}`);
        io.to(`event-${eventId}`).emit('scores-cleared', {
          eventId: parseInt(eventId),
          judgeIds,
          phase,
        });
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: true }));
      } else {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: 'Invalid parameters' }));
      }
    }

    // Handle data change emissions from API routes
    // (admin created / edited / deleted contestants, judges or criteria)
    if (req.url?.startsWith('/api/emit-data-change/') || req.url?.startsWith('/tabulation/api/emit-data-change/')) {
      const cleanUrl = req.url.split('?')[0];
      const urlParts = cleanUrl.split('/');
      const isBasePath = cleanUrl.startsWith('/tabulation/');
      const eventId = urlParts[isBasePath ? 4 : 3];
      const dataType = urlParts[isBasePath ? 5 : 4];

      if (eventId && dataType) {
        log(`Emitting data change from HTTP: eventId=${eventId}, type=${dataType}`);
        io.to(`event-${eventId}`).emit('data-changed', { eventId: parseInt(eventId), type: dataType });
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: true }));
      } else {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: 'Invalid parameters' }));
      }
    }

    // Handle a changed event or judge LIST (admin added, renamed or deleted one).
    // The judge's first screen shows these two lists and belongs to no event room,
    // so the change goes out to every connected screen.
    if (req.url?.startsWith('/api/emit-list-changed/') || req.url?.startsWith('/tabulation/api/emit-list-changed/')) {
      const cleanUrl = req.url.split('?')[0];
      const urlParts = cleanUrl.split('/');
      const isBasePath = cleanUrl.startsWith('/tabulation/');
      const dataType = urlParts[isBasePath ? 4 : 3];
      const query = req.url.split('?')[1] || '';
      const params = new URLSearchParams(query);
      const eventIdParam = params.get('eventId');
      const removedIdParam = params.get('removedId');

      if (dataType) {
        const eventId = eventIdParam ? parseInt(eventIdParam) : null;
        const removedId = removedIdParam ? parseInt(removedIdParam) : null;
        log(`Emitting list change from HTTP: type=${dataType}, eventId=${eventId}, removedId=${removedId}`);
        io.emit('list-changed', { type: dataType, eventId, removedId });
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: true }));
      } else {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: 'Invalid parameters' }));
      }
    }

    // A chat message was written: tell the open chat windows, so the badge and
    // the conversation fill in without a page refresh.
    if (req.url?.startsWith('/api/emit-chat/') || req.url?.startsWith('/tabulation/api/emit-chat/')) {
      const cleanUrl = req.url.split('?')[0];
      const urlParts = cleanUrl.split('/');
      const isBasePath = cleanUrl.startsWith('/tabulation/');
      const judgeId = urlParts[isBasePath ? 4 : 3];
      const query = req.url.split('?')[1] || '';
      const rawRole = new URLSearchParams(query).get('role');
      const role = rawRole === 'ADMIN' ? 'ADMIN' : 'JUDGE';
      // A deleted conversation empties both windows instead of growing a badge.
      const cleared = rawRole === 'CLEARED';
      // A delivered/seen update only refreshes the sender's ticks.
      const statusOnly = rawRole === 'STATUS';

      if (judgeId) {
        log(`${cleared ? 'Chat cleared' : statusOnly ? `Emitting chat status` : `Emitting ${role} chat message`} for judge ${judgeId}`);
        // Every admin screen hears it; the judge's phone hears it in the event room.
        io.emit(cleared ? 'chat-cleared' : statusOnly ? 'chat-status' : 'chat-message', { judgeId: Number(judgeId), role: statusOnly ? 'STATUS' : role });
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: true }));
      } else {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: 'Invalid parameters' }));
      }
    }

    // Handle judge logout from API routes
    if (req.url?.startsWith('/api/judge-logout/') || req.url?.startsWith('/tabulation/api/judge-logout/')) {
      if (req.method === 'POST') {
        const urlParts = req.url.split('/');
        // Adjust indices based on whether base path is present
        const isBasePath = req.url?.startsWith('/tabulation/');
        const judgeId = urlParts[isBasePath ? 4 : 3];

        if (judgeId) {
          log(`Force logout judge from HTTP: judgeId=${judgeId}`);
          
          // Find and disconnect the socket for this judge
          const entry = activeJudges.get(judgeKeyOf(judgeId));
          const socketId = entry && entry.socketId;
          if (socketId) {
            const socket = io.sockets.sockets.get(socketId);
            if (socket) {
              log(`Disconnecting socket for judge ${judgeId}: ${socketId}`);
              socket.disconnect(true);
            }
            // Remove from active judges map
            activeJudges.delete(judgeKeyOf(judgeId));
            // Emit updated judges status
            io.emit('judges-status', Array.from(activeJudges.keys()));
            log('Active judges after forced logout:', Array.from(activeJudges.keys()));
          }
          
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: true }));
        } else {
          res.statusCode = 400;
          res.end(JSON.stringify({ error: 'Invalid judge ID' }));
        }
      } else {
        res.statusCode = 405;
        res.end(JSON.stringify({ error: 'Method not allowed' }));
      }
    }
  });

  // Port priority: --port <n> argument > PORT env var > 3000.
  // Works in any shell:  node server.js --port 4000
  // PowerShell:         $env:PORT=4000; npm run dev
  const port = resolvePort(process.argv, process.env);
  // Bind to every network interface so other devices (judges' phones) can reach the app.
  // Override with HOST=127.0.0.1 to keep it on this machine only.
  const host = process.env.HOST || '0.0.0.0';

  server.listen(port, host, (err) => {
    if (err) throw err;
    say(`> Ready on http://localhost:${port}`);
    if (QUIET) say('> Quiet mode on - socket, request and database logging is hidden.');

    if (host === '0.0.0.0' || host === '::') {
      const os = require('os');
      const nets = os.networkInterfaces();
      const addresses = [];
      for (const name of Object.keys(nets)) {
        for (const net of nets[name] || []) {
          const family = typeof net.family === 'string' ? net.family : `IPv${net.family}`;
          if (family === 'IPv4' && !net.internal) {
            addresses.push(net.address);
          }
        }
      }
      if (addresses.length > 0) {
        say('> On your network (use this on judges\' phones):');
        for (const address of addresses) {
          say(`>   http://${address}:${port}`);
        }
      } else {
        say('> No network connection found - only localhost works.');
      }
    } else {
      say(`> Bound to ${host} only - other devices cannot connect.`);
    }
  });
});

// Export io instance for API routes
module.exports.io = ioInstance;