// Late deduction (Article IV, Section 5).
// The clock runs from the first note to the last note, against a 10 minute total
// (Christmas 3, Freestyle 3, Showdown 4). Every STARTED 30 seconds over 10:00
// costs one point off the final score, so 10:01 already costs 1 point.

export const TIME_LIMIT_SECONDS = 10 * 60;
export const PENALTY_BLOCK_SECONDS = 30;

/** How many seconds a performance ran past the limit (0 when on time). */
export function overtimeSeconds(durationSeconds: number | null | undefined): number {
  if (!durationSeconds || durationSeconds <= 0) return 0;
  const over = durationSeconds - TIME_LIMIT_SECONDS;
  return over > 0 ? over : 0;
}

/**
 * Points to take off the final score: one point per started 30 second block
 * past the limit. On time or under means no deduction.
 */
export function lateDeductionPoints(durationSeconds: number | null | undefined): number {
  const over = overtimeSeconds(durationSeconds);
  if (over === 0) return 0;
  return Math.ceil(over / PENALTY_BLOCK_SECONDS);
}

/** "10:05" style label for a duration in seconds. */
export function formatDuration(durationSeconds: number | null | undefined): string {
  if (!durationSeconds || durationSeconds <= 0) return "—";
  const mins = Math.floor(durationSeconds / 60);
  const secs = durationSeconds % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}
