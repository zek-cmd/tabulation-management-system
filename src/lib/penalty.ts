// Penalties the admin types in by hand.
//
// A penalty is a name plus how many points it takes off. The admin keeps one
// list per event, then ticks which contestants were given each penalty - the
// same way special awards work. A contestant's Penalty column is the sum of
// every penalty ticked for them, and that sum comes off the final score.

/** One penalty as the admin saved it. */
export interface PenaltyEntry {
  id: number;
  name: string;
  /** Points taken off a contestant's final score. */
  points: number;
}

/** Total points to take off one contestant. */
export function penaltyPointsFor(
  contestantId: number,
  penalties: PenaltyEntry[],
  assigned: Map<number, number[]>,
): number {
  const total = penalties.reduce((sum, penalty) => {
    const ids = assigned.get(penalty.id);
    if (!ids || !ids.includes(contestantId)) return sum;
    return sum + (Number(penalty.points) || 0);
  }, 0);
  // Half points are normal (0.5), so round off the tiny float noise.
  return Math.round(total * 100) / 100;
}

/** Groups "which contestants have which penalty" by penalty id, for quick lookups. */
export function assignmentsByPenalty(
  rows: Array<{ penaltyId: number; contestantId: number }>,
): Map<number, number[]> {
  const map = new Map<number, number[]>();
  for (const row of rows) {
    const list = map.get(row.penaltyId);
    if (list) list.push(row.contestantId);
    else map.set(row.penaltyId, [row.contestantId]);
  }
  return map;
}

/** "10:05" style label for a duration in seconds. */
export function formatDuration(durationSeconds: number | null | undefined): string {
  if (!durationSeconds || durationSeconds <= 0) return "—";
  const mins = Math.floor(durationSeconds / 60);
  const secs = durationSeconds % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

/** A plain sentence naming every penalty a contestant was given. */
export function describePenalties(
  contestantId: number,
  penalties: PenaltyEntry[],
  assigned: Map<number, number[]>,
): string {
  const names = penalties
    .filter((penalty) => assigned.get(penalty.id)?.includes(contestantId))
    .map((penalty) => `${penalty.name} (-${penalty.points})`);
  return names.length > 0 ? names.join(", ") : "No penalty";
}
