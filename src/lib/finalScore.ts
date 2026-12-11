// Final score maths, following the competition rules:
//   1. each judge scores the criteria inside a piece,
//   2. the judges' scores for that piece are averaged,
//   3. the average is weighted by the piece's percentage (Christmas 30, Freestyle 30, Showdown 40),
//   4. the weighted pieces are added up, then the penalty points come off.

export interface CriteriaNode {
  id: number;
  name: string;
  parentId?: number | null;
  weight?: number | null;
}

export interface ScoreEntry {
  contestantId: number;
  judgeId: number;
  criteriaId: number;
  value: number;
}

export interface PieceResult {
  criteriaId: number;
  name: string;
  /** The piece's share of the final score, in percent. */
  weight: number;
  /** Average of the judges' scores for this piece, on a 0-100 scale. */
  average: number;
  /** How many judges scored this piece. */
  judgeCount: number;
  /** The average after the piece's percentage is applied. */
  weighted: number;
}

export interface FinalScoreRow {
  pieces: PieceResult[];
  /** Raw points the judges handed out, all criteria and all judges added up. */
  rawTotal: number;
  /** Weighted total before the special awards and the penalty. */
  baseScore: number;
  /** Points added by the special awards this contestant qualified for. */
  awardBonus: number;
  /** Weighted total including the award bonus, before the penalty. */
  finalScore: number;
  /** Points taken off for this contestant's penalties. */
  deduction: number;
  /** finalScore minus the penalty. This is what the ranking uses. */
  netScore: number;
}

/**
 * The share a main criteria holds. Falls back to the sum of its sub-criteria,
 * so criteria made before a piece could carry its own percentage still work.
 */
export function pieceWeight(piece: CriteriaNode, subs: CriteriaNode[]): number {
  if (typeof piece.weight === "number" && piece.weight > 0) return piece.weight;
  return subs.reduce((sum, sub) => sum + (sub.weight || 0), 0);
}

/**
 * Works out the final score of one contestant.
 * awardPoints is the total of the special awards this contestant qualified for,
 * in points; it is added straight onto the weighted score (an award worth 5
 * adds 5.00 points). `penaltyPoints` is the total of the penalties the admin
 * gave this contestant, taken off after the awards are added.
 */
export function computeFinalScore(
  contestantId: number,
  criteria: CriteriaNode[],
  scores: ScoreEntry[],
  awardPoints?: number | null,
  penaltyPoints?: number | null,
): FinalScoreRow | null {
  const pieces = criteria.filter((c) => !c.parentId);
  if (pieces.length === 0) return null;

  const contestantScores = scores.filter((s) => s.contestantId === contestantId);
  const rawTotal = contestantScores.reduce((sum, s) => sum + s.value, 0);

  const pieceRows: Array<PieceResult & { judgeAverages: number[] }> = pieces.map((piece) => {
    const subs = criteria.filter((c) => c.parentId === piece.id);
    const subIds = new Set(subs.map((s) => s.id));

    // One total per judge for this piece, then the average across judges.
    const judgeTotals = new Map<number, number>();
    for (const score of contestantScores) {
      if (!subIds.has(score.criteriaId)) continue;
      judgeTotals.set(score.judgeId, (judgeTotals.get(score.judgeId) ?? 0) + score.value);
    }
    const values = [...judgeTotals.values()];
    const average = values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : 0;

    return {
      criteriaId: piece.id,
      name: piece.name,
      weight: pieceWeight(piece, subs),
      average,
      judgeCount: values.length,
      weighted: 0,
      judgeAverages: values,
    };
  });

  // The pieces must share 100% between them; if the weights do not add up
  // (for example 100 each), they are scaled so the final score stays out of 100.
  const totalWeight = pieceRows.reduce((sum, p) => sum + p.weight, 0);
  for (const row of pieceRows) {
    const share = totalWeight > 0 ? row.weight / totalWeight : 0;
    row.weighted = row.average * share;
  }

  const baseScore = pieceRows.reduce((sum, p) => sum + p.weighted, 0);
  const bonusValue = Number(awardPoints);
  const awardBonus = Number.isFinite(bonusValue) && bonusValue > 0 ? bonusValue : 0;
  const finalScore = baseScore + awardBonus;
  // Penalty points are typed in by the admin, so a missing value means none.
  const typed = Number(penaltyPoints);
  const deduction = Number.isFinite(typed) && typed > 0 ? Math.round(typed * 100) / 100 : 0;

  return {
    pieces: pieceRows.map((row) => ({
      criteriaId: row.criteriaId,
      name: row.name,
      weight: row.weight,
      average: row.average,
      judgeCount: row.judgeCount,
      weighted: row.weighted,
    })),
    rawTotal,
    baseScore,
    awardBonus,
    finalScore,
    deduction,
    netScore: finalScore - deduction,
  };
}

/**
 * Ranks rows by their score after the penalty, highest first.
 * Tied rows share a rank, the way most tabulations read.
 */
export function rankByNetScore<T extends { netScore: number; finalRank?: number }>(rows: T[]): T[] {
  rows.sort((a, b) => b.netScore - a.netScore);
  let prevScore: number | null = null;
  let prevRank = 0;
  rows.forEach((row, idx) => {
    if (prevScore !== null && row.netScore === prevScore) {
      row.finalRank = prevRank;
    } else {
      row.finalRank = idx + 1;
      prevRank = row.finalRank;
    }
    prevScore = row.netScore;
  });
  return rows;
}
