// A judge may never score lower than this share of a criterion's weight.
// The admin sets the share per event; 70% is used when nothing is set.
export const DEFAULT_MIN_SCORE_PERCENT = 70;

// The admin can switch the floor off entirely. A stored 0 (or nothing usable)
// means "no minimum", so any score from 0 up is allowed.
export const MIN_SCORE_DISABLED = 0;

/** True when the event has a minimum score floor switched on. */
export function isMinScoreEnabled(minPercent: number | null | undefined): boolean {
  const p = Number(minPercent);
  // Nothing stored yet means the default 70% floor is on, same as before.
  if (!Number.isFinite(p)) return DEFAULT_MIN_SCORE_PERCENT > MIN_SCORE_DISABLED;
  return p > MIN_SCORE_DISABLED;
}

// Lowest allowed value for one criterion, worked out from its own weight
// and the event's minimum percentage.
// 30% weight with a 70% minimum -> 21.00, 30% weight with a 50% minimum -> 15.00.
// With the floor switched off the minimum is 0, so nothing is ever refused.
export function minScoreFor(
  weight: number | null | undefined,
  minPercent: number | null | undefined = DEFAULT_MIN_SCORE_PERCENT
): number {
  const w = Number(weight) || 0;
  const typed = Number(minPercent);
  // A stored 0 is the admin's "off" switch, not a missing value.
  const percent = Number.isFinite(typed) ? typed : DEFAULT_MIN_SCORE_PERCENT;
  if (percent <= MIN_SCORE_DISABLED) return 0;
  const ratio = Math.min(percent, 100) / 100;
  return Number((w * ratio).toFixed(2));
}
