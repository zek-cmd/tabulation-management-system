// Reading and writing a judge's closed sheets, one per phase.
//
// A judge's sheet can be closed for a single phase. That used to be two fixed
// columns (lockedPreliminary, lockedFinal); now that the admin writes the
// phases themselves, it is a JSON object keyed by phase id:
//
//   { "PRELIMINARY": false, "FINALS": true }
//
// Sheets closed before this change are still read from the two old columns, so
// no judge is left unexpectedly open.

export type LockedPhaseMap = Record<string, boolean>;

type JudgeLike = {
  lockedPhases?: unknown;
  lockedPreliminary?: boolean | null;
  lockedFinal?: boolean | null;
};

function asObject(value: unknown): LockedPhaseMap | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const map: LockedPhaseMap = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    map[key] = entry === true;
  }
  return map;
}

// Every closed sheet of this judge, old columns included
export function lockedPhaseMap(judge: JudgeLike | null | undefined): LockedPhaseMap {
  if (!judge) return {};

  const stored = asObject(judge.lockedPhases);
  const map: LockedPhaseMap = { ...(stored ?? {}) };

  // Older rows: the two fixed columns still mean something until they are used
  if (stored === null) {
    map.PRELIMINARY = judge.lockedPreliminary === true;
    map.FINAL = judge.lockedFinal === true;
  }

  return map;
}

// Is this phase closed for this judge?
export function isPhaseLocked(
  judge: JudgeLike | null | undefined,
  phaseId: string | null | undefined
): boolean {
  if (!phaseId) return false;
  return lockedPhaseMap(judge)[phaseId] === true;
}

// The value to save when one phase is opened or closed
export function withPhaseLock(
  judge: JudgeLike | null | undefined,
  phaseId: string,
  locked: boolean
): LockedPhaseMap {
  return { ...lockedPhaseMap(judge), [phaseId]: locked };
}
