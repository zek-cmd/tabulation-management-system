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

interface Judge {
  id: number;
  name: string;
  number: number;
}

interface Contestant {
  id: number;
  name: string;
  number?: number;
  sex?: string;
  grade?: string;
}

interface RankPerJudgeTableProps {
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

export const RankPerJudgeTable: React.FC<RankPerJudgeTableProps> = ({ eventId, phase = "PRELIMINARY", eventSettings }) => {
  const [loading, setLoading] = useState(true);
  const [scores, setScores] = useState<RawScore[]>([]);
  const [judges, setJudges] = useState<Judge[]>([]);
  const [contestants, setContestants] = useState<Contestant[]>([]);
  const [criteria, setCriteria] = useState<{ id: number; name: string; parentId?: number | null; weight?: number | null }[]>([]);
  // Special awards of this phase, added as points to the qualified contestants.
  const [awards, setAwards] = useState<SpecialAwardRow[]>([]);
  // The last contestants' ranks per judge are unaffected by awards, so the award
  // points are added where the contestant's own weighted score is shown.
  const phaseAwards = awardsForPhase(awards, phase);

  // Grows whenever a judge saves scores -> refetch below
  const realtimeVersion = useRealtimeData(eventId);

  useEffect(() => {
    if (!eventId) return;
    fetch(getApiUrl(`/api/admin/special-awards?eventId=${eventId}&phase=${phase}`))
      .then((res) => (res.ok ? res.json() : []))
      .then((data: SpecialAwardRow[]) => setAwards(Array.isArray(data) ? data : []))
      .catch(() => setAwards([]));
  }, [eventId, phase, realtimeVersion]);

  // Helper function to render ordinal rank
  const getOrdinalRank = (rank: number): string => {
    if (rank === 1) return "1st";
    if (rank === 2) return "2nd";
    if (rank === 3) return "3rd";
    return `${rank}th`;
  };

  useEffect(() => {
    const url = eventId ? `/api/raw-scores?eventId=${eventId}&phase=${phase}` : `/api/raw-scores?phase=${phase}`;
    fetch(getApiUrl(url))
      .then((res) => res.json())
      .then((data) => {
        setScores(data.scores);
        setJudges(
          data.judges
            .map((j: { id: number, name: string, number: number }) => ({ id: j.id, name: j.name, number: Number(j.number) }))
            .sort((a: Judge, b: Judge) => a.number - b.number)
        );
        setContestants(
          data.contestants
            .map((c: { id: number, name: string, number: number, sex?: string, grade?: string }) => ({ id: c.id, name: c.name, number: c.number, sex: c.sex, grade: c.grade }))
        );
        setCriteria(data.criteria);
        setLoading(false);
      });
  }, [eventId, phase, realtimeVersion]);

  if (loading) return <div className="py-8 text-center">Loading...</div>;

  // Function to calculate rankings for a group of contestants
  const calculateRankings = (contestantGroup: Contestant[], scoreGroup: RawScore[], judgeGroup: Judge[], criteriaGroup: { id: number; name: string; parentId?: number | null; weight?: number | null }[]) => {
    // Only use sub-criteria (criteria with parentId)
    const subCriteriaIds = criteriaGroup.filter((c) => c.parentId).map((c) => c.id);

    // For each judge and contestant, the judge's piece scores weighted the same way as the final score
    const judgeScores: Record<number, { contestantId: number; value: number }[]> = {};
    judgeGroup.forEach((judge) => {
      judgeScores[judge.id] = contestantGroup.map((c) => {
        const judgeScoresOnly = scoreGroup.filter((s) => s.judgeId === judge.id && s.contestantId === c.id);
        const weighted = computeFinalScore(c.id, criteriaGroup, judgeScoresOnly);
        // Fall back to the judge's raw points while no main criteria exist yet.
        const value = weighted
          ? weighted.finalScore
          : judgeScoresOnly.filter((s) => subCriteriaIds.includes(s.criteriaId)).reduce((sum, s) => sum + s.value, 0);
        return { contestantId: c.id, value };
      });
    });

    // For each judge, compute ranks (dense ranking)
    const judgeRanks: Record<number, Record<number, number>> = {};
    judgeGroup.forEach((judge) => {
      const arr = [...judgeScores[judge.id]];
      arr.sort((a, b) => b.value - a.value);
      let rank = 1;
      for (let i = 0; i < arr.length; ) {
        const tieValue = arr[i].value;
        let tieEnd = i;
        while (tieEnd + 1 < arr.length && arr[tieEnd + 1].value === tieValue) {
          tieEnd++;
        }
        for (let j = i; j <= tieEnd; j++) {
          if (!judgeRanks[judge.id]) judgeRanks[judge.id] = {};
          judgeRanks[judge.id][arr[j].contestantId] = rank;
        }
        rank += (tieEnd - i + 1);
        i = tieEnd + 1;
      }
    });

    return judgeRanks;
  };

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

  type RankRow = {
    id: number;
    name: string;
    number: number;
    grade?: string;
    ranks: (number | string)[];
    totalRank: number;
    /** What the judges gave, with no award mixed in. */
    weightedScore: number;
    /** Points from the special awards this contestant qualified for. */
    awardBonus: number;
    /** The awards that granted those points, so they can be named. */
    awardNames: string[];
    /** Weighted score plus the award points. */
    finalScore: number;
  };

  // For each contestant, sum their ranks across all judges
  let contestantRows: RankRow[] | null;
  let genderContestantRows: Map<string, RankRow[]> | null = null;
  
  if (eventSettings?.separateGenders) {
    // Separate by gender - calculate ranks within each gender group
    genderContestantRows = new Map();

    for (const key of GENDER_ORDER) {
      const groupContestants = eligibleContestants.filter(c => genderKey(c.sex) === key);
      if (groupContestants.length === 0) continue;

      const groupScores = filteredScores.filter(s => groupContestants.some(gc => gc.id === s.contestantId));
      const groupRankings = calculateRankings(groupContestants, groupScores, judges, criteria);

      genderContestantRows.set(key, groupContestants.map((c) => {
        const ranks = judges.map((j) => groupRankings[j.id]?.[c.id] ?? "");
        const totalRank = ranks.reduce((sum, r) => sum + (typeof r === "number" ? r : 0), 0);
        const bonus = contestantAwardBonus(c.id, phaseAwards);
        const weighted = computeFinalScore(c.id, criteria, groupScores, null, null, bonus.points);
        return {
          id: c.id,
          name: c.name,
          number: c.number ?? 0,
          grade: c.grade,
          ranks,
          totalRank,
          weightedScore: weighted ? weighted.baseScore : 0,
          awardBonus: bonus.points,
          awardNames: bonus.awards.map((award) => award.name),
          finalScore: weighted ? weighted.finalScore : 0,
        };
      }));
    }

    contestantRows = null;
  } else {
    // Unified - calculate ranks for all contestants together
    const rankings = calculateRankings(eligibleContestants, filteredScores, judges, criteria);
    
    contestantRows = eligibleContestants.map((c) => {
      const ranks = judges.map((j) => rankings[j.id]?.[c.id] ?? "");
      const totalRank = ranks.reduce((sum, r) => sum + (typeof r === "number" ? r : 0), 0);
      const bonus = contestantAwardBonus(c.id, phaseAwards);
      const weighted = computeFinalScore(c.id, criteria, filteredScores, null, null, bonus.points);
      return {
        id: c.id,
        name: c.name,
        number: c.number ?? 0,
        grade: c.grade,
        ranks,
        totalRank,
        weightedScore: weighted ? weighted.baseScore : 0,
        awardBonus: bonus.points,
        awardNames: bonus.awards.map((award) => award.name),
        finalScore: weighted ? weighted.finalScore : 0,
      };
    });
    genderContestantRows = null;
  }

  // Helper function to render a ranking table
  const renderRankingTable = (rows: typeof contestantRows, title?: string) => {
    if (!rows) return null;
    
    // Sort by total rank ascending (by rank, not contestant number)
    rows.sort((a, b) => a.totalRank - b.totalRank);

    // Calculate final rank for ALL contestants (handle ties)
    const sortedByRank = [...rows].sort((a, b) => a.totalRank - b.totalRank);
    const finalRankMap: Record<number, number> = {};
    let prevTotal = null;
    let prevRank = 1;
    for (let i = 0; i < sortedByRank.length; i++) {
      if (prevTotal !== null && sortedByRank[i].totalRank === prevTotal) {
        finalRankMap[sortedByRank[i].id] = prevRank;
      } else {
        finalRankMap[sortedByRank[i].id] = i + 1;
        prevRank = i + 1;
      }
      prevTotal = sortedByRank[i].totalRank;
    }

    // Find the 1st, 2nd, and 3rd place for highlighting
    const sortedRanks = Array.from(new Set(rows.map((row) => row.totalRank))).sort((a, b) => a - b);
    const first = sortedRanks[0];
    const second = sortedRanks[1];
    const third = sortedRanks[2];

    return (
      <div className="mb-6">
        {title && <h3 className="text-lg font-semibold mb-2">{title}</h3>}
        <div className="overflow-x-auto">
          <table className="min-w-full border text-sm">
            <thead className="bg-muted/60">
              <tr>
                <th className="border px-2 py-1">No.</th>
                <th className="border px-2 py-1 text-left">Name</th>
                {judges.map((judge) => (
                  <th key={judge.id} className="border px-2 py-1 text-center">
                    {judge.name && judge.name.trim() ? judge.name : `Judge ${judge.number}`}
                  </th>
                ))}
                <th className="border px-2 py-1 text-center">Weighted Score</th>
                <th className="border px-2 py-1 text-center">Special Award</th>
                <th className="border px-2 py-1 text-center">Final Score</th>
                <th className="border px-2 py-1 text-center">Total Rank</th>
                <th className="border px-2 py-1 text-center">Final Rank</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, idx) => {
                let rowClass = "";
                if (row.totalRank === first) {
                  rowClass = "bg-yellow-100 font-bold";
                } else if (row.totalRank === second) {
                  rowClass = "bg-gray-200 font-semibold";
                } else if (row.totalRank === third) {
                  rowClass = "bg-orange-100 font-semibold";
                }
                const finalRank = finalRankMap[row.id];
                return (
                  <tr key={row.id} className={rowClass}>
                    <td className="border px-2 py-1 text-center">{row.number || idx + 1}</td>
                    <td className="border px-2 py-1 text-sm leading-snug">
                      {row.name}
                      {row.grade && (
                        <div className="text-xs leading-snug text-gray-500 italic">{row.grade}</div>
                      )}
                    </td>
                    {row.ranks.map((r, i) => (
                      <td className="border px-2 py-1 text-center" key={i}>{typeof r === "number" ? r : ""}</td>
                    ))}
                    {/* Judges' weighted score, with no award included. */}
                    <td className="border px-2 py-1 text-center">{row.weightedScore.toFixed(2)}</td>
                    {/* The award points, with the award that granted them. */}
                    <td className="border px-2 py-1 text-center">
                      {row.awardBonus > 0 ? (
                        <div className="text-green-700 font-semibold">
                          +{row.awardBonus.toFixed(2)}
                          <div className="text-xs font-normal text-green-800/80 leading-snug">
                            {row.awardNames.join(", ")}
                          </div>
                        </div>
                      ) : (
                        <span className="text-gray-400">—</span>
                      )}
                    </td>
                    {/* Weighted score plus the award points. */}
                    <td className="border px-2 py-1 text-center font-bold">
                      {row.finalScore.toFixed(2)}
                      {row.awardBonus > 0 && (
                        <div className="text-xs font-normal text-muted-foreground leading-snug">
                          {row.weightedScore.toFixed(2)} + {row.awardBonus.toFixed(2)}
                        </div>
                      )}
                    </td>
                    <td className="border px-2 py-1 text-center font-bold">{row.totalRank}</td>
                    <td className="border px-2 py-1 text-center font-bold">{getOrdinalRank(finalRank)}</td>
                  </tr>
                );
              })}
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
            const rows = genderContestantRows?.get(key);
            if (!rows || rows.length === 0) return null;
            return <React.Fragment key={key}>{renderRankingTable(rows, GENDER_GROUP_LABELS[key])}</React.Fragment>;
          })}
        </>
      ) : (
        renderRankingTable(contestantRows)
      )}
    </div>
  );
};