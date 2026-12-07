// Single source of truth for the phases of an event.
//
// A phase used to be a fixed database value (PRELIMINARY or FINAL). The admin
// now writes the phases of each contest themselves, so a phase is just an id
// plus the name the admin typed:
//
//   { id: "PRELIMINARY", name: "Preliminary" }
//
// The id never changes once a phase is saved, because criteria, scores and
// judge locks are stored against it. The name is free text and only used as a
// label, so renaming a phase never touches the scores.

export type EventPhase = {
  id: string;
  name: string;
};

// What an event shows when it has no phase list of its own yet
export const DEFAULT_PHASES: EventPhase[] = [
  { id: "PRELIMINARY", name: "Preliminary" },
  { id: "FINAL", name: "Final" },
];

// The one phase a single-phase contest falls back to
export const SINGLE_PHASE: EventPhase = { id: "PRELIMINARY", name: "Final" };

// Turn whatever the database or a form sent into a clean phase list.
// Accepts an array, a JSON string, or nothing at all.
export function parsePhases(value: unknown): EventPhase[] {
  let raw = value;

  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return [];
    }
  }

  if (!Array.isArray(raw)) return [];

  const seen = new Set<string>();
  const phases: EventPhase[] = [];

  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as { id?: unknown; name?: unknown };
    const id = normalizePhaseId(typeof item.id === "string" ? item.id : "");
    if (!id || seen.has(id)) continue;
    const name = typeof item.name === "string" && item.name.trim() ? item.name.trim() : id;
    seen.add(id);
    phases.push({ id, name });
  }

  return phases;
}

// Ids are stored as plain upper case keys: "PRELIMINARY", "SEMI_FINALS".
// Anything unusable becomes an empty string, which callers skip.
export function normalizePhaseId(value: string): string {
  return value
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
}

// Build an id from the name the admin typed, kept unique inside the event
export function makePhaseId(name: string, taken: string[]): string {
  const base = normalizePhaseId(name) || "PHASE";
  if (!taken.includes(base)) return base;

  let counter = 2;
  while (taken.includes(`${base}_${counter}`)) counter += 1;
  return `${base}_${counter}`;
}

// The whole list of phases an event was set up with. This is what the admin
// edits; a contest with a single phase still keeps the others on file, so
// turning multi-phase back on brings them back.
export function storedPhases(event: { phases?: unknown } | null | undefined): EventPhase[] {
  const parsed = parsePhases(event?.phases);
  return parsed.length > 0 ? parsed : DEFAULT_PHASES;
}

// The phases a contest is actually run in right now.
// With multi-phase off only one phase is used, so every screen shows one.
export function phaseOptions(
  event: { phases?: unknown; hasTwoPhases?: boolean | null; currentPhase?: string | null } | null | undefined
): EventPhase[] {
  const stored = storedPhases(event);

  if (event?.hasTwoPhases === false) {
    const current =
      stored.find((phase) => phase.id === event?.currentPhase) ??
      stored[0] ??
      SINGLE_PHASE;
    return [current];
  }

  return stored;
}

// True when the contest runs in more than one phase
export function isMultiPhase(event: { hasTwoPhases?: boolean | null } | null | undefined): boolean {
  return event?.hasTwoPhases !== false;
}

// Name to show for a phase id, falling back to a readable version of the id
export function phaseLabel(phases: EventPhase[], id: string): string {
  const found = phases.find((phase) => phase.id === id);
  if (found) return found.name;

  return id
    .toLowerCase()
    .split("_")
    .map((word) => (word ? word.charAt(0).toUpperCase() + word.slice(1) : word))
    .join(" ");
}

// "Preliminary Round" style heading used on the judges' sheet
export function phaseRoundLabel(phases: EventPhase[], id: string): string {
  const name = phaseLabel(phases, id);
  return name.toLowerCase().endsWith("round") ? name : `${name} Round`;
}

// Keep the current phase usable after the admin adds or deletes phases:
// an event must always point at one of its own phases.
export function resolveCurrentPhase(
  phases: EventPhase[],
  currentPhase?: string | null
): string {
  if (currentPhase && phases.some((phase) => phase.id === currentPhase)) {
    return currentPhase;
  }
  return phases[0]?.id ?? SINGLE_PHASE.id;
}

// Clean list to save: ids unique, names filled in, and never empty
export function normalizePhasesInput(input: unknown): EventPhase[] {
  const parsed = parsePhases(input);
  if (parsed.length === 0) return DEFAULT_PHASES;

  const seen = new Set<string>();
  const cleaned: EventPhase[] = [];

  for (const phase of parsed) {
    const id = normalizePhaseId(phase.id) || makePhaseId(phase.name, [...seen]);
    if (seen.has(id)) continue;
    seen.add(id);
    cleaned.push({ id, name: phase.name.trim() || id });
  }

  return cleaned.length > 0 ? cleaned : DEFAULT_PHASES;
}
