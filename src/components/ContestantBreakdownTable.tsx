import React, { useEffect, useState } from "react";
import { getApiUrl } from "@/lib/api";
import { storedPhases } from "@/lib/phases";
import { useRealtimeData } from "@/lib/useRealtimeData";
import { GENDER_GROUP_LABELS, GENDER_ORDER, genderKey } from "@/lib/gender";
import { computeFinalScore } from "@/lib/finalScore";
import { awardsForPhase, contestantAwardBonus, type SpecialAwardRow } from "@/lib/specialAwards";

interface RawScore {
  contestantId: number;
  contestantName: string;
  judgeId: number;
  judgeNumber: number;
  judgeName: string;
  criteriaId: number;
  value: number;
}

interface Contestant {
  id: number;
  name: string;
  number?: number;
  sex?: string;
  grade?: string;
}

interface Criteria {
  id: number;
  name: string;
  parentId?: number | null;
  identifier?: string;
}

interface ContestantBreakdownTableProps {
  eventId?: number;
  phase?: string;
  eventSettings?: {
    separateGenders: boolean;
    finalistsCount: number;
    currentPhase: string;
    hasTwoPhases: boolean;
    /** The phases the admin wrote for this contest */
    phases?: unknown;
    tieBreakingStrategy?: string;
  } | null;
}

export const ContestantBreakdownTable: React.FC<ContestantBreakdownTableProps> = ({ eventId, phase = "PRELIMINARY", eventSettings }) => {
  const [loading, setLoading] = useState(true);
  const [scores, setScores] = useState<RawScore[]>([]);
  const [contestants, setContestants] = useState<Contestant[]>([]);
  const [criteria, setCriteria] = useState<Criteria[]>([]);
  // Special awards of this phase, added as points to the qualified contestants.
  const [awards, setAwards] = useState<SpecialAwardRow[]>([]);
  // Grows whenever a judge saves scores -> refetch below
  const realtimeVersion = useRealtimeData(eventId);

  useEffect(() => {
    if (!eventId) return;
    fetch(getApiUrl(`/api/admin/special-awards?eventId=${eventId}&phase=${phase}`))
      .then((res) => (res.ok ? res.json() : []))
      .then((data: SpecialAwardRow[]) => setAwards(Array.isArray(data) ? data : []))
      .catch(() => setAwards([]));
  }, [eventId, phase, realtimeVersion]);

  useEffect(() => {
    fetch(getApiUrl(`/api/raw-scores?eventId=${eventId}&phase=${phase}`))
      .then((res) => res.json())
      .then((data) => {
        setScores(data.scores);
        setContestants(
          data.contestants
            .map((c: { id: number, name: string, number: number, sex?: string, grade?: string }) => ({ id: c.id, name: c.name, number: c.number, sex: c.sex, grade: c.grade }))
        );
        setCriteria(data.criteria);
        setLoading(false);
      });
  }, [eventId, phase, realtimeVersion]);

  if (loading) return <div className="py-8 text-center">Loading...</div>;

  // Function to get eligible contestants for the current phase
  const getEligibleContestants = (allContestants: Contestant[], targetPhase: string) => {
    // If contest has only one phase, all contestants are eligible
    if (!eventSettings?.hasTwoPhases) {
      return allContestants;
    }

    if (targetPhase === storedPhases(eventSettings)[0]?.id) {
      return allContestants;
    }

    // For FINAL phase, only include contestants who actually have final scores
    // This follows the "back to zero" scoring principle where only finalists are scored in final phase
    const contestantsWithFinalScores = new Set(scores.map(s => s.contestantId));
    return allContestants.filter(c => contestantsWithFinalScores.has(c.id));
  };

  // Get eligible contestants for this phase
  const eligibleContestants = getEligibleContestants(contestants, phase);
  const eligibleContestantIds = new Set(eligibleContestants.map(c => c.id));
  
  // Filter scores to only include eligible contestants
  const filteredScores = scores.filter(s => eligibleContestantIds.has(s.contestantId));

  // Get all main criteria (parent categories)
  const mainCriteria = criteria.filter((c) => !c.parentId);
  const subCriteria = criteria.filter((c) => c.parentId);

  // Helper function to create contestant data
  const createContestantData = (contestantList: typeof contestants) => {
    const phaseAwards = awardsForPhase(awards, phase);
    return contestantList.map((contestant) => {
      const contestantScores = filteredScores.filter((s) => s.contestantId === contestant.id);
      const bonus = contestantAwardBonus(contestant.id, phaseAwards);
      const weighted = computeFinalScore(contestant.id, criteria, contestantScores, null, null, bonus.points);
      return buildRow(contestant, contestantScores, weighted, bonus);
    });
  };

  const buildRow = (
    contestant: (typeof contestants)[number],
    contestantScores: typeof filteredScores,
    weighted: ReturnType<typeof computeFinalScore>,
    bonus: { points: number; awards: SpecialAwardRow[] },
  ) => {
    // Get scores for each main criteria (sum of sub-criteria)
      const rawScores = mainCriteria.map((criteria) => {
        const criteriaSubCriteria = subCriteria.filter((c) => c.parentId === criteria.id);
        const totalScore = contestantScores
          .filter((s) => criteriaSubCriteria.some((sub) => sub.id === s.criteriaId))
          .reduce((sum, s) => sum + s.value, 0);
        return {
          criteriaId: criteria.id,
          criteriaName: criteria.name,
          score: totalScore,
        };
      });

      // Each piece after its own percentage is applied, as the final score counts it
      const totalWeight = weighted?.pieces.reduce((sum, p) => sum + p.weight, 0) || 0;
      const pieceScores = mainCriteria.map((piece) => {
        const found = weighted?.pieces.find((p) => p.criteriaId === piece.id);
        return {
          criteriaId: piece.id,
          criteriaName: piece.name,
          average: found ? found.average : 0,
          weighted: found ? found.weighted : 0,
          sharePercent: found && totalWeight > 0 ? (found.weight / totalWeight) * 100 : 0,
        };
      });

      return {
        ...contestant,
        criteriaScores: rawScores,
        pieceScores,
        // What the judges gave, with no award mixed in.
        weightedScore: weighted ? weighted.baseScore : 0,
        awardBonus: bonus.points,
        awardNames: bonus.awards.map((award) => award.name),
        // Weighted score plus the award points.
        finalScore: weighted ? weighted.finalScore : 0,
      };
  };

  // Create contestant data
  let contestantData;
  const genderContestantData = new Map<string, ReturnType<typeof createContestantData>>();

  if (eventSettings?.separateGenders) {
    for (const key of GENDER_ORDER) {
      const group = eligibleContestants.filter(c => genderKey(c.sex) === key);
      if (group.length === 0) continue;
      genderContestantData.set(key, createContestantData(group));
    }
    contestantData = null;
  } else {
    contestantData = createContestantData(eligibleContestants);
  }

  // Helper function to render a breakdown table
  const renderBreakdownTable = (data: typeof contestantData, title?: string) => {
    if (!data) return null;

    // Sort by contestant number ascending (Contestant Rank should be sorted by number)
    data.sort((a, b) => (a.number ?? 0) - (b.number ?? 0));

    // Calculate ranks for each criteria, using the piece's weighted value
    const criteriaRanks: Record<number, Record<number, number>> = {};
    mainCriteria.forEach((criteria) => {
      const scores = data.map((contestant) => ({
        contestantId: contestant.id,
        score: contestant.pieceScores.find((ps) => ps.criteriaId === criteria.id)?.weighted ?? 0,
      }));

      // Sort by score descending for ranking
      scores.sort((a, b) => b.score - a.score);

      // Assign dense ranks (ties get same rank)
      criteriaRanks[criteria.id] = {};
      let currentRank = 1;
      for (let i = 0; i < scores.length; ) {
        const currentScore = scores[i].score;
        let tieCount = 0;
        while (i + tieCount < scores.length && scores[i + tieCount].score === currentScore) {
          criteriaRanks[criteria.id][scores[i + tieCount].contestantId] = currentRank;
          tieCount++;
        }
        currentRank += tieCount;
        i += tieCount;
      }
    });

    return (
      <div className="mb-6">
        {title && <h3 className="text-lg font-semibold mb-2">{title}</h3>}
        <div className="overflow-x-auto">
          <table className="min-w-full border text-sm">
            <thead className="bg-muted/60">
              <tr>
                <th className="border px-2 py-1" rowSpan={2}>Contestant</th>
                {mainCriteria.map((criteria) => {
                  const sharePercent = data[0]?.pieceScores.find((ps) => ps.criteriaId === criteria.id)?.sharePercent ?? 0;
                  return (
                    <th key={`header-${criteria.id}`} className="border px-2 py-1 text-center" colSpan={2}>
                      {criteria.name}
                      {sharePercent > 0 && (
                        <div className="text-xs font-normal text-gray-500">({sharePercent.toFixed(0)}%)</div>
                      )}
                    </th>
                  );
                })}
                <th className="border px-2 py-1 text-center" rowSpan={2}>Weighted Score</th>
                <th className="border px-2 py-1 text-center" rowSpan={2}>Special Award</th>
                <th className="border px-2 py-1 text-center" rowSpan={2}>Final Score</th>
              </tr>
              <tr>
                {mainCriteria.flatMap((criteria) => [
                  <th key={`score-header-${criteria.id}`} className="border px-2 py-1 text-center">
                    Weighted
                  </th>,
                  <th key={`rank-header-${criteria.id}`} className="border px-2 py-1 text-center">
                    Rank
                  </th>
                ])}
              </tr>
            </thead>
            <tbody>
              {data.map((contestant, idx) => (
                <tr key={contestant.id}>
                  <td className="border px-2 py-1 text-center">
                    <div className="font-mono text-xs">{contestant.number || idx + 1}</div>
                    <div className="text-sm leading-snug text-gray-600 whitespace-normal">{contestant.name}</div>
                    {contestant.grade && <div className="text-xs leading-snug text-gray-500 whitespace-normal italic">{contestant.grade}</div>}
                  </td>
                  {mainCriteria.map((criteria) => {
                    const piece = contestant.pieceScores.find((ps) => ps.criteriaId === criteria.id);
                    const score = piece ? piece.weighted : 0;
                    const rank = criteriaRanks[criteria.id][contestant.id] ?? '';
                    const averagedTitle = piece ? `Judges averaged: ${piece.average.toFixed(2)}` : undefined;
                    return (
                      <React.Fragment key={`cells-${criteria.id}-${contestant.id}`}>
                        <td className="border px-2 py-1 text-center" title={averagedTitle}>
                          {score.toFixed(2)}
                        </td>
                        <td className="border px-2 py-1 text-center">
                          {rank}
                        </td>
                      </React.Fragment>
                    );
                  })}
                  {/* Judges' weighted score, with no award included. */}
                  <td className="border px-2 py-1 text-center">{contestant.weightedScore.toFixed(2)}</td>
                  {/* The award points, with the award that granted them. */}
                  <td
                    className="border px-2 py-1 text-center"
                    title={contestant.awardNames.length > 0 ? contestant.awardNames.join(", ") : undefined}
                  >
                    {contestant.awardBonus > 0 ? (
                      <div className="font-semibold text-green-700">
                        +{contestant.awardBonus.toFixed(2)}
                        <div className="text-xs font-normal text-green-800/80 leading-snug">
                          {contestant.awardNames.join(", ")}
                        </div>
                      </div>
                    ) : (
                      <span className="text-gray-400">—</span>
                    )}
                  </td>
                  {/* Weighted score plus the award points. */}
                  <td className="border px-2 py-1 text-center font-bold">
                    {contestant.finalScore.toFixed(2)}
                    {contestant.awardBonus > 0 && (
                      <div className="text-xs font-normal text-muted-foreground leading-snug">
                        {contestant.weightedScore.toFixed(2)} + {contestant.awardBonus.toFixed(2)}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  return (
    <div>
      {eventSettings?.separateGenders ? (
        <>
          {GENDER_ORDER.map(key => {
            const data = genderContestantData.get(key);
            if (!data || data.length === 0) return null;
            return <React.Fragment key={key}>{renderBreakdownTable(data, GENDER_GROUP_LABELS[key])}</React.Fragment>;
          })}
        </>
      ) : (
        renderBreakdownTable(contestantData)
      )}
    </div>
  );
};