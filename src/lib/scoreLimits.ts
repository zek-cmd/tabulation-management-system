// A judge may never score lower than this share of a criterion's weight.
export const MIN_SCORE_RATIO = 0.7;

// Lowest allowed value for one criterion, worked out from its own weight.
// 30% weight -> 21.00, 20% weight -> 14.00.
export function minScoreFor(weight: number | null | undefined): number {
  const w = Number(weight) || 0;
  return Number((w * MIN_SCORE_RATIO).toFixed(2));
}
