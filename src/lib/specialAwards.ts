// Special awards ("Most Facebook Reaction", "Best in Costume", ...).
//
// The admin gives each award a percentage and ticks the candidates who qualify.
// That percentage is added to the candidate's weighted score as points: an
// award worth 5 adds 5.00 points. A candidate who qualifies for two awards gets
// both, added together.

export interface SpecialAwardRow {
  id: number;
  name: string;
  percentage: number;
  /** The phase the bonus is added in. */
  phase: string;
  /** The contestants the admin ticked as qualified. */
  contestantIds: number[];
}

/**
 * Points an award percentage is worth. A 5% award adds 5 points, so the
 * percentage is used as it stands.
 */
export function awardPoints(percentage: number | null | undefined): number {
  const value = Number(percentage);
  if (!Number.isFinite(value) || value <= 0) return 0;
  return value;
}

/** The awards of one phase, so a preliminary award never counts in the final. */
export function awardsForPhase(awards: SpecialAwardRow[], phase?: string | null): SpecialAwardRow[] {
  if (!phase) return awards;
  return awards.filter((award) => award.phase === phase);
}

/**
 * The bonus one contestant earned, all qualifying awards added together.
 * Returns the points and the awards that granted them, so the tables can name
 * the award beside the number.
 */
export function contestantAwardBonus(
  contestantId: number,
  awards: SpecialAwardRow[],
): { points: number; awards: SpecialAwardRow[] } {
  const won = awards.filter((award) => award.contestantIds.includes(contestantId));
  const points = won.reduce((sum, award) => sum + awardPoints(award.percentage), 0);
  return { points, awards: won };
}
