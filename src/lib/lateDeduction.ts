// Late deduction (Article IV, Section 5).
// The clock runs from the first note to the last note, against the time limit
// set on the event. Every block of over-time costs points off the final score,
// and the event decides three things: how long the limit is, how big each block
// is, how many points a block costs, and whether a started block counts or only
// completed ones.
//
//   Jingle Beats            10:00 limit, 1 point  per STARTED   30 seconds
//   Fitmas Zumba            15:00 limit, 0.5 point per COMPLETED 1 minute
//   Sleigh the Dance Floor   9:00 limit, 0.5 point per COMPLETED 1 minute
//
// An event saved before these fields existed falls back to the Jingle Beats
// rule, because that is what every contest was scored with before.

export const TIME_LIMIT_SECONDS = 10 * 60;
export const PENALTY_BLOCK_SECONDS = 30;

/** The over-time rule an event can carry. */
export interface OvertimeRule {
  /** Performance length allowed before any deduction, in seconds. */
  timeLimitSeconds?: number | null;
  /** Length of one block of over-time, in seconds. */
  penaltyBlockSeconds?: number | null;
  /** Points taken off per block. Half a point is 0.5. */
  penaltyPointsPerBlock?: number | null;
  /** true: a started block counts (10:01 costs). false: only completed blocks count. */
  penaltyRoundUp?: boolean | null;
}

/** The same rule with every setting filled in, so nothing is null. */
export interface ResolvedOvertimeRule {
  timeLimitSeconds: number;
  penaltyBlockSeconds: number;
  penaltyPointsPerBlock: number;
  penaltyRoundUp: boolean;
}

/** The rule to use for an event, filling any missing setting from the default. */
export function resolveOvertimeRule(rule?: OvertimeRule | null): ResolvedOvertimeRule {
  const limit = Number(rule?.timeLimitSeconds);
  const block = Number(rule?.penaltyBlockSeconds);
  const points = Number(rule?.penaltyPointsPerBlock);
  return {
    timeLimitSeconds: limit > 0 ? limit : TIME_LIMIT_SECONDS,
    penaltyBlockSeconds: block > 0 ? block : PENALTY_BLOCK_SECONDS,
    // 0 is a real choice here ("no deduction"), so only a missing value falls back.
    penaltyPointsPerBlock: Number.isFinite(points) && points >= 0 ? points : 1,
    penaltyRoundUp: rule?.penaltyRoundUp !== false,
  };
}

/** How many seconds a performance ran past the limit (0 when on time). */
export function overtimeSeconds(
  durationSeconds: number | null | undefined,
  rule?: OvertimeRule | null,
): number {
  if (!durationSeconds || durationSeconds <= 0) return 0;
  const over = durationSeconds - resolveOvertimeRule(rule).timeLimitSeconds;
  return over > 0 ? over : 0;
}

/**
 * Points to take off the final score for a performance length.
 * On time or under means no deduction.
 */
export function lateDeductionPoints(
  durationSeconds: number | null | undefined,
  rule?: OvertimeRule | null,
): number {
  const over = overtimeSeconds(durationSeconds, rule);
  if (over === 0) return 0;
  const { penaltyBlockSeconds, penaltyPointsPerBlock, penaltyRoundUp } = resolveOvertimeRule(rule);
  const blocks = penaltyRoundUp
    ? Math.ceil(over / penaltyBlockSeconds)
    : Math.floor(over / penaltyBlockSeconds);
  // A rate of 0, or a started block that has not finished under "completed
  // minutes only", is no deduction rather than a slice of one point.
  if (blocks === 0 || penaltyPointsPerBlock === 0) return 0;
  // Half points are normal here (0.5 per minute), so round off the tiny float
  // noise that 0.5 maths leaves behind.
  return Math.round(blocks * penaltyPointsPerBlock * 100) / 100;
}

/** "10:05" style label for a duration in seconds. */
export function formatDuration(durationSeconds: number | null | undefined): string {
  if (!durationSeconds || durationSeconds <= 0) return "—";
  const mins = Math.floor(durationSeconds / 60);
  const secs = durationSeconds % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

/** "10:00" style label for a limit held in seconds. */
export function formatLimit(seconds: number): string {
  return formatDuration(seconds) === "—" ? "0:00" : formatDuration(seconds);
}

/** A plain sentence describing an event's rule, for the admin screens. */
export function describeOvertimeRule(rule?: OvertimeRule | null): string {
  const r = resolveOvertimeRule(rule);
  if (r.penaltyPointsPerBlock === 0) {
    return `No over-time deduction (${formatLimit(r.timeLimitSeconds)} limit)`;
  }
  const points = String(r.penaltyPointsPerBlock);
  const pointsWord = r.penaltyPointsPerBlock === 1 ? "point" : "points";
  return `${points} ${pointsWord} every ${r.penaltyRoundUp ? "started" : "completed"} ${describeBlock(
    r.penaltyBlockSeconds,
  )} past ${formatLimit(r.timeLimitSeconds)}`;
}

/** "30 seconds" / "1 minute" / "90 seconds". */
export function describeBlock(seconds: number): string {
  if (seconds % 60 === 0 && seconds >= 60) {
    const mins = seconds / 60;
    return `${mins} minute${mins === 1 ? "" : "s"}`;
  }
  return `${seconds} second${seconds === 1 ? "" : "s"}`;
}

/**
 * Turns the four rule inputs an admin typed into values safe to store.
 * Unusable or missing values fall back to the default rule, so a bad typing
 * can never leave an event with a zero-length block or a negative limit.
 */
export function normalizeOvertimeRuleInput(input: OvertimeRule): ResolvedOvertimeRule {
  const limit = Number(input.timeLimitSeconds);
  const block = Number(input.penaltyBlockSeconds);
  const points = Number(input.penaltyPointsPerBlock);
  return {
    // At least one second, at most a full hour.
    timeLimitSeconds: Number.isFinite(limit) ? Math.max(1, Math.min(3600, Math.round(limit))) : TIME_LIMIT_SECONDS,
    penaltyBlockSeconds: Number.isFinite(block) ? Math.max(1, Math.min(3600, Math.round(block))) : PENALTY_BLOCK_SECONDS,
    // A rate of 0 means "no deduction" and is kept as typed, up to 100 points.
    penaltyPointsPerBlock: Number.isFinite(points) ? Math.max(0, Math.min(100, points)) : 1,
    penaltyRoundUp: input.penaltyRoundUp !== false,
  };
}
