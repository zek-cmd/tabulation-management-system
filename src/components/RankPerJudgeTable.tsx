import React, { useEffect, useState } from "react";
import { getApiUrl } from "@/lib/api";
import { storedPhases } from "@/lib/phases";
import { useRealtimeData } from "@/lib/useRealtimeData";
import { genderGroupLabel, genderGroupsFor, genderKey } from "@/lib/gender";
import { computeFinalScore, rankByNetScore } from "@/lib/finalScore";
import { awardsForPhase, contestantAwardBonus, type SpecialAwardRow } from "@/lib/specialAwards";
import { assignmentsByPenalty, penaltyPointsFor, type PenaltyEntry } from "@/lib/penalty";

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
  /** "top" keeps only the strongest few of each gender group, for printing. */
  show?: "all" | "top";
  /** How many per gender group when show is "top". */
  topCount?: number;
  eventSettings?: {
    separateGenders: boolean;
    genderOrder?: string;
    genders?: unknown;
    finalistsCount: number;
    currentPhase: string;
    hasTwoPhases: boolean;
    /** The phases the admin wrote for this contest */
    phases?: unknown;
    tieBreakingStrategy?: string;
  } | null;
}

export const RankPerJudgeTable: React.FC<RankPerJudgeTableProps> = ({ eventId, phase = "PRELIMINARY", eventSettings, show = "all", topCount }) => {
  const [loading, setLoading] = useState(true);
  const [scores, setScores] = useState<RawScore[]>([]);
  const [judges, setJudges] = useState<Judge[]>([]);
  const [contestants, setContestants] = useState<Contestant[]>([]);
  const [criteria, setCriteria] = useState<{ id: number; name: string; parentId?: number | null; weight?: number | null }[]>([]);
  // Special awards of this phase, added as points to the qualified contestants.
  const [awards, setAwards] = useState<SpecialAwardRow[]>([]);
  // The penalties the admin typed in for this event, and who was given each one.
  const [penalties, setPenalties] = useState<PenaltyEntry[]>([]);
  const [penaltyOwners, setPenaltyOwners] = useState<Map<number, number[]>>(new Map());
  // The judges' own ranks are just their placing, so the awards and penalties
  // are added where the contestant's weighted score and final score are shown.
  // A one-phase contest keeps every award; a two-phase one uses this phase only.
  const phaseAwards = eventSettings?.hasTwoPhases
    ? awardsForPhase(awards, phase)
    : awards;

  // Grows whenever a judge saves scores -> refetch below
  const realtimeVersion = useRealtimeData(eventId);

  useEffect(() => {
    if (!eventId) return;
    // A one-phase contest has no prelim/final split, so its awards are fetched
    // whole: filtering them by a phase name would hide an award saved under one.
    const phaseQuery = eventSettings?.hasTwoPhases ? `&phase=${phase}` : "";
    fetch(getApiUrl(`/api/admin/special-awards?eventId=${eventId}${phaseQuery}`))
      .then((res) => (res.ok ? res.json() : []))
      .then((data: SpecialAwardRow[]) => setAwards(Array.isArray(data) ? data : []))
      .catch(() => setAwards([]));
  }, [eventId, phase, realtimeVersion, eventSettings?.hasTwoPhases]);

  // Penalties come from the admin's own list, so a change there shows up here.
  useEffect(() => {
    const id = eventId ?? 0;
    if (!id) return;
    fetch(getApiUrl(`/api/admin/penalties?eventId=${id}`))
      .then((res) => (res.ok ? res.json() : { penalties: [] }))
      .then((data: { penalties?: Array<PenaltyEntry & { contestantIds: number[] }> }) => {
        const list = data.penalties ?? [];
        setPenalties(list.map((p) => ({ id: p.id, name: p.name, points: p.points })));
        setPenaltyOwners(
          assignmentsByPenalty(
            list.flatMap((p) => p.contestantIds.map((contestantId) => ({ penaltyId: p.id, contestantId })))
          )
        );
      })
      .catch(() => {
        setPenalties([]);
        setPenaltyOwners(new Map());
      });
  }, [eventId, realtimeVersion]);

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

  // Function to calculate each judge's own placing (rank) for a group of contestants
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

    // Reads "the judge's own placing" and "the score that placing came from" -
    // the weighted score worked out from that judge's raw score sheet alone.
    return { judgeRanks, judgeWeights: judgeScores };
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
    /** Each judge's own placing for this contestant. */
    ranks: (number | string)[];
    /** Each judge's own weighted score, taken from that judge's raw score sheet. */
    judgeScores: (number | string)[];
    /** What the judges gave, with no award or penalty mixed in. */
    weightedScore: number;
    /** Points from the special awards this contestant qualified for. */
    awardBonus: number;
    /** Points the admin's penalties took off this contestant. */
    deduction: number;
    /** Weighted score plus award points, minus penalty points. The rank uses this. */
    netScore: number;
    /** 1 for the highest final score, ties sharing a rank. */
    finalRank?: number;
  };

  // Builds one row per contestant, then ranks them by their final score.
  const buildRows = (
    groupContestants: Contestant[],
    groupScores: RawScore[],
    rankings: Record<number, Record<number, number>>,
    judgeWeights: Record<number, { contestantId: number; value: number }[]>,
  ): RankRow[] => {
    const rows: RankRow[] = groupContestants.map((c) => {
      const ranks = judges.map((j) => rankings[j.id]?.[c.id] ?? "");
      const judgeScores = judges.map((j) => {
        const entry = judgeWeights[j.id]?.find((e) => e.contestantId === c.id);
        return entry ? entry.value : "";
      });
      const won = contestantAwardBonus(c.id, phaseAwards);
      const penaltyPoints = penaltyPointsFor(c.id, penalties, penaltyOwners);
      const weighted = computeFinalScore(c.id, criteria, groupScores, won.points, penaltyPoints);
      return {
        id: c.id,
        name: c.name,
        number: c.number ?? 0,
        grade: c.grade,
        ranks,
        judgeScores,
        weightedScore: weighted ? weighted.baseScore : 0,
        awardBonus: weighted ? weighted.awardBonus : 0,
        deduction: weighted ? weighted.deduction : 0,
        netScore: weighted ? weighted.netScore : 0,
      };
    });

    // Same ranking as the Final Rank sheet: highest final score takes 1st place.
    rankByNetScore(rows);
    return rows;
  };

  let contestantRows: RankRow[] | null;
  let genderContestantRows: Map<string, RankRow[]> | null = null;

  // "Top per category" groups by gender even when the event does not separate
  // judging, so each category is ranked and trimmed on its own.
  const groupByGender = Boolean(eventSettings?.separateGenders) || show === "top";

  if (groupByGender) {
    // Separate by gender - each group is ranked on its own
    genderContestantRows = new Map();

    for (const key of genderGroupsFor(eligibleContestants.map(c => c.sex), eventSettings?.genderOrder, eventSettings?.genders)) {
      const groupContestants = eligibleContestants.filter(c => genderKey(c.sex) === key);
      if (groupContestants.length === 0) continue;

      const groupScores = filteredScores.filter(s => groupContestants.some(gc => gc.id === s.contestantId));
      const { judgeRanks, judgeWeights } = calculateRankings(groupContestants, groupScores, judges, criteria);

      genderContestantRows.set(key, buildRows(groupContestants, groupScores, judgeRanks, judgeWeights));
    }

    contestantRows = null;
  } else {
    // Unified - calculate ranks for all contestants together
    const { judgeRanks, judgeWeights } = calculateRankings(eligibleContestants, filteredScores, judges, criteria);
    contestantRows = buildRows(eligibleContestants, filteredScores, judgeRanks, judgeWeights);
    genderContestantRows = null;
  }

  // Helper function to render a ranking table
  const renderRankingTable = (rowsIn: RankRow[] | undefined | null, title?: string) => {
    if (!rowsIn) return null;
    // "Top per category" trims each gender group to its strongest few, so a
    // printed pageant sheet reads winners apart from the full list of names.
    // A finalists count of 0 (never filled in) must not trim the list away.
    const configuredTop = eventSettings?.finalistsCount ?? 0;
    const limit = topCount && topCount > 0 ? topCount : (configuredTop > 0 ? configuredTop : 5);
    const rows = show === "top" ? rowsIn.slice(0, limit) : rowsIn;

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
                <th className="border px-2 py-1 text-center">Final Score</th>
                <th className="border px-2 py-1 text-center">Final Rank</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, idx) => {
                let rowClass = "";
                let medalClass = "";
                if (row.finalRank === 1) {
                  rowClass = "font-bold";
                  medalClass = "rank-medal-1 rank-medal-text-1";
                } else if (row.finalRank === 2) {
                  rowClass = "font-semibold";
                  medalClass = "rank-medal-2 rank-medal-text-2";
                } else if (row.finalRank === 3) {
                  rowClass = "font-semibold";
                  medalClass = "rank-medal-3 rank-medal-text-3";
                }
                return (
                  <tr key={row.id} className={rowClass}>
                    <td className="border px-2 py-1 text-center">{row.number || idx + 1}</td>
                    <td className="border px-2 py-1 text-sm leading-snug">
                      {row.name}
                      {row.grade && (
                        <div className="text-xs leading-snug text-gray-500 italic">{row.grade}</div>
                      )}
                    </td>
                    {row.judgeScores.map((score, i) => {
                      const rank = row.ranks[i];
                      return (
                        <td className="border px-2 py-1 text-center" key={i}>
                          {typeof score === "number" ? (
                            <span className="font-semibold">{score.toFixed(2)}</span>
                          ) : (
                            ""
                          )}
                          {typeof rank === "number" && (
                            <div className="text-[11px] leading-tight text-muted-foreground">{getOrdinalRank(rank)}</div>
                          )}
                        </td>
                      );
                    })}
                    {/* Weighted + award - penalty, the number the ranking uses. */}
                    <td className="border px-2 py-1 text-center font-bold">
                      {row.netScore.toFixed(2)}
                    </td>
                    <td className={`border px-2 py-1 text-center font-bold ${medalClass}`}>{getOrdinalRank(row.finalRank ?? 0)}</td>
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
      {groupByGender ? (
        <>
          {genderGroupsFor(eligibleContestants.map(c => c.sex), eventSettings?.genderOrder, eventSettings?.genders).map(key => {
            const rows = genderContestantRows?.get(key);
            if (!rows || rows.length === 0) return null;
            return <React.Fragment key={key}>{renderRankingTable(rows, genderGroupLabel(key))}</React.Fragment>;
          })}
        </>
      ) : (
        renderRankingTable(contestantRows)
      )}
    </div>
  );
};
