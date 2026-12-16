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
  /** Extra points on top of the percentage; zero means none. */
  bonusPoints?: number;
  /** The criteria this award is judged on, when it was picked from a criteria. */
  criteriaId?: number | null;
  subCriteriaId?: number | null;
  /**
   * Every ticked box of the award, written as "12" for a whole criteria or
   * "12:5" for one of its sub-criteria. An award may be judged on several
   * criteria and sub-criteria at once, so this replaces the single pick.
   */
  criteriaTicks?: unknown;
}

/** The ticked boxes of one award, as sub-criteria ids. */
export function awardTickIds(award: SpecialAwardRow): number[] {
  const raw = award.criteriaTicks;
  const ticks = Array.isArray(raw)
    ? raw.map((tick) => String(tick))
    : typeof raw === "string" && raw.trim()
      ? (() => {
          try {
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed.map((tick) => String(tick)) : [];
          } catch {
            return [];
          }
        })()
      : [];
  if (ticks.length > 0) {
    return ticks
      .map((tick) => {
        const subPart = tick.split(":")[1];
        return subPart ? Number(subPart) : NaN;
      })
      .filter((id) => Number.isFinite(id) && id > 0);
  }
  // An award saved before ticks existed keeps its single criteria working.
  const single = award.subCriteriaId ?? award.criteriaId;
  return single && Number.isFinite(Number(single)) ? [Number(single)] : [];
}

/**
 * Points an award percentage is worth. A 5% award adds 5 points, so the
 * percentage is used as it stands. The admin's extra bonus points are added on
 * top of it, so an award of 5% with 2 bonus points is worth 7.
 */
export function awardPoints(
  percentage: number | null | undefined,
  bonusPoints?: number | null,
): number {
  const value = Number(percentage);
  const bonus = Number(bonusPoints);
  const base = Number.isFinite(value) && value > 0 ? value : 0;
  const extra = Number.isFinite(bonus) && bonus > 0 ? bonus : 0;
  return base + extra;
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
  const points = won.reduce(
    (sum, award) => sum + awardPoints(award.percentage, award.bonusPoints),
    0,
  );
  return { points, awards: won };
}
