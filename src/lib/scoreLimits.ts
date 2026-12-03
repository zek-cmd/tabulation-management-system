// A judge may never score lower than this share of a criterion's weight.
// The admin sets the share per event; 70% is used when nothing is set.
export const DEFAULT_MIN_SCORE_PERCENT = 70;

// Lowest allowed value for one criterion, worked out from its own weight
// and the event's minimum percentage.
// 30% weight with a 70% minimum -> 21.00, 30% weight with a 50% minimum -> 15.00.
export function minScoreFor(
  weight: number | null | undefined,
  minPercent: number | null | undefined = DEFAULT_MIN_SCORE_PERCENT
): number {
  const w = Number(weight) || 0;
  const p = Number(minPercent);
  const ratio = (Number.isFinite(p) && p > 0 ? Math.min(p, 100) : DEFAULT_MIN_SCORE_PERCENT) / 100;
  return Number((w * ratio).toFixed(2));
}
