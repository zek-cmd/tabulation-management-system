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

module.exports = { setIoInstance, emitPhaseChange };