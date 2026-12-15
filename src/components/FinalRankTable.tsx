import React, { useEffect, useState } from "react";
import { getApiUrl } from "@/lib/api";
import { storedPhases } from "@/lib/phases";
import { useRealtimeData } from "@/lib/useRealtimeData";
import { genderGroupLabel, genderGroupsFor, genderKey } from "@/lib/gender";
import { assignmentsByPenalty, describePenalties, penaltyPointsFor, type PenaltyEntry } from "@/lib/penalty";
import { computeFinalScore, rankByNetScore } from "@/lib/finalScore";
import { awardsForPhase, contestantAwardBonus, type SpecialAwardRow } from "@/lib/specialAwards";

interface RawScore {
  contestantId: number;
  contestantName: string;
  judgeId: number;
  judgeNumber: number;
  judgeName: string;
  criteriaId: number;
  criteriaName: string;
  criteriaIdentifier: string | null;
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
  durationSeconds?: number | null;
}

interface FinalRankTableProps {
  eventId?: number;
  phase?: string;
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
  /**
   * "all" lists every contestant in order. "top" keeps only the strongest few
   * of each gender category, so the winners per category are easy to tell apart.
   */
  show?: "all" | "top";
  /** How many go through per category in "top" mode. Defaults to the finalists count. */
  topCount?: number;
}

export const FinalRankTable: React.FC<FinalRankTableProps> = ({ eventId, phase = "PRELIMINARY", eventSettings, show = "all", topCount }) => {
  const [loading, setLoading] = useState(true);
  const [scores, setScores] = useState<RawScore[]>([]);
  const [judges, setJudges] = useState<Judge[]>([]);
  const [contestants, setContestants] = useState<Contestant[]>([]);
  const [criteria, setCriteria] = useState<{ id: number; name: string; parentId?: number | null; weight?: number | null }[]>([]);
  // Special awards of this phase, and the bonus points they hand out.
  const [awards, setAwards] = useState<SpecialAwardRow[]>([]);
  // The penalties the admin typed in for this event, and who was given each one
  const [penalties, setPenalties] = useState<PenaltyEntry[]>([]);
  const [penaltyOwners, setPenaltyOwners] = useState<Map<number, number[]>>(new Map());
  // Grows whenever a judge saves scores -> refetch below
  const realtimeVersion = useRealtimeData(eventId);

  useEffect(() => {
    if (!eventId) return;
    // A one-phase contest has no prelim/final split, so its awards are fetched
    // whole: filtering them by a phase name would hide an award that was saved
    // under a different one.
    const phaseQuery = eventSettings?.hasTwoPhases ? `&phase=${phase}` : "";
    fetch(getApiUrl(`/api/admin/special-awards?eventId=${eventId}${phaseQuery}`))
      .then((res) => (res.ok ? res.json() : []))
      .then((data: SpecialAwardRow[]) => setAwards(Array.isArray(data) ? data : []))
      .catch(() => setAwards([]));
  }, [eventId, phase, realtimeVersion, eventSettings?.hasTwoPhases]);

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
            .map((c: { id: number, name: string, number: number, sex: string, grade?: string, durationSeconds?: number | null }) => ({ id: c.id, name: c.name, number: c.number, sex: c.sex, grade: c.grade, durationSeconds: c.durationSeconds }))
        );
        setCriteria(data.criteria);
        setLoading(false);
      });
  }, [eventId, phase, realtimeVersion]);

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

  if (loading) return <div className="py-8 text-center">Loading...</div>;

  // Function to calculate rankings for a group of contestants
  const calculateRankings = (contestantGroup: Contestant[], scoreGroup: RawScore[], judgeGroup: Judge[], criteriaGroup: { id: number; name: string; parentId?: number | null; weight?: number | null }[]) => {
    // The main criteria are the pieces; the rows under them are the criteria judges score.
    const subCriteriaIds = criteriaGroup.filter((c) => c.parentId).map((c) => c.id);

    // Each contestant's final score: judges averaged per piece, then each piece weighted,
    // then the points of any special awards they qualified for,
    // then the points of every penalty the admin gave that contestant come off.
    // A one-phase contest keeps every award; a two-phase one uses this phase only.
    const phaseAwards = eventSettings?.hasTwoPhases
      ? awardsForPhase(awards, phase)
      : awards;
    const finals = new Map<number, NonNullable<ReturnType<typeof computeFinalScore>>>();
    contestantGroup.forEach((c) => {
      const bonus = contestantAwardBonus(c.id, phaseAwards).points;
      const penaltyPoints = penaltyPointsFor(c.id, penalties, penaltyOwners);
      const row = computeFinalScore(c.id, criteriaGroup, scoreGroup, bonus, penaltyPoints);
      if (row) finals.set(c.id, row);
    });

    // For each judge and contestant, sum all sub-criteria scores
    const judgeScores: Record<number, { contestantId: number; value: number }[]> = {};
    judgeGroup.forEach((judge) => {
      judgeScores[judge.id] = contestantGroup.map((c) => {
        const total = scoreGroup
          .filter((s) => s.judgeId === judge.id && s.contestantId === c.id && subCriteriaIds.includes(s.criteriaId))
          .reduce((sum, s) => sum + s.value, 0);
        return { contestantId: c.id, value: total };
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

    // For each contestant, sum their ranks and total scores across all judges
    type RankingRow = {
      contestant: Contestant;
      ranks: number[];
      totalRank: number;
      totalScore: number;
      /** The judges' weighted score, before any special award is added. */
      weightedScore: number;
      /** The special awards this contestant qualified for in this phase. */
      qualifiedAwards: SpecialAwardRow[];
      awardBonus: number;
      deduction: number;
      netScore: number;
      finalRank?: number;
    };
    const contestantRows: RankingRow[] = contestantGroup.map((c) => {
      const ranks = judgeGroup.map((j) => judgeRanks[j.id]?.[c.id] ?? "");
      const totalRank = ranks.reduce((sum, r) => sum + (typeof r === "number" ? r : 0), 0);
      const final = finals.get(c.id);
      // Raw points the judges gave, used only as a reference figure.
      const totalScore = scoreGroup
        .filter((s) => s.contestantId === c.id && subCriteriaIds.includes(s.criteriaId))
        .reduce((sum, s) => sum + s.value, 0);
      const won = contestantAwardBonus(c.id, phaseAwards);
      return {
        contestant: c,
        ranks,
        totalRank,
        totalScore,
        weightedScore: final?.baseScore ?? totalScore,
        qualifiedAwards: won.awards,
        awardBonus: final?.awardBonus ?? 0,
        deduction: final?.deduction ?? 0,
        netScore: final?.netScore ?? totalScore,
      };
    });

    // Ranked by the final weighted score after the penalty, highest wins.
    rankByNetScore(contestantRows);

    return contestantRows;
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

  // Calculate rankings
  let rankings;
  let genderRankings: Map<string, ReturnType<typeof calculateRankings>> | null = null;

  // A "top per category" print groups by gender even when the event does not
  // separate judging: the admin asked to see the best of each category apart,
  // so each group is ranked and trimmed on its own.
  const groupByGender = Boolean(eventSettings?.separateGenders) || show === "top";

  if (groupByGender) {
    // Separate rankings by gender (Male, Female, Mix, then unset/other)
    genderRankings = new Map();
    for (const key of genderGroupsFor(eligibleContestants.map(c => c.sex), eventSettings?.genderOrder, eventSettings?.genders)) {
      const groupContestants = eligibleContestants.filter(c => genderKey(c.sex) === key);
      const groupScores = filteredScores.filter(s => groupContestants.some(gc => gc.id === s.contestantId));
      genderRankings.set(key, calculateRankings(groupContestants, groupScores, judges, criteria));
    }
    rankings = null; // We'll render separate tables
  } else {
    // Unified rankings
    rankings = calculateRankings(eligibleContestants, filteredScores, judges, criteria);
    genderRankings = null;
  }

  // How many go through per category when the admin asked for the top of each.
  // A finalists count of 0 (never filled in) must not trim the list to nothing,
  // so it falls back to 5.
  const configuredTop = eventSettings?.finalistsCount ?? 0;
  const topN = topCount && topCount > 0 ? topCount : (configuredTop > 0 ? configuredTop : 5);
  // Helper function to render ordinal rank
  const getOrdinalRank = (rank: number): string => {
    if (rank === 1) return "1st";
    if (rank === 2) return "2nd";
    if (rank === 3) return "3rd";
    return `${rank}th`;
  };

  // Helper function to render a ranking table
  const renderRankingTable = (rankingData: typeof rankings, title?: string) => {
    // "Top per category" keeps only the strongest few, so a pageant's winners in
    // each gender category can be read apart from the full list of names.
    const rows = rankingData
      ? show === "top"
        ? rankingData.slice(0, topN)
        : rankingData
      : rankingData;
    return (
    <div className="mb-6">
      {title && <h3 className="text-lg font-semibold mb-2">{title}</h3>}
      <div className="overflow-x-auto">
        <table className="min-w-full border text-sm">
          <thead className="bg-muted/60">
            <tr>
              <th className="border px-2 py-1">No.</th>
              <th className="border px-2 py-1 text-left">Name</th>
              <th className="border px-2 py-1">Weighted Score</th>
              <th className="border px-2 py-1">Special Award</th>
              <th className="border px-2 py-1">Penalty</th>
              <th className="border px-2 py-1">Final Score</th>
              <th className="border px-2 py-1">Rank</th>
            </tr>
          </thead>
          <tbody>
            {rows!.map((row, idx) => {
              let rowClass = "";
              let medalClass = "";
              // Highlight top 3 with a coloured edge and rank colour, which stays
              // readable when the sheet is shown on a dark dashboard.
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
                <tr key={row.contestant.id} className={rowClass}>
                  <td className="border px-2 py-1 text-center">{row.contestant.number || idx + 1}</td>
                  <td className="border px-2 py-1 text-sm leading-snug">
                    {row.contestant.name}
                    {row.contestant.grade && (
                      <div className="text-xs leading-snug text-gray-500 italic">{row.contestant.grade}</div>
                    )}
                  </td>
                  {/* Judges' weighted score, with no award included. */}
                  <td className="border px-2 py-1 text-center">{row.weightedScore.toFixed(2)}</td>
                  {/* The award points, with the award that granted them. An award
                      worth 0 points shows its title alone, with no "0.00" figuring
                      in front of it. */}
                  <td className="border px-2 py-1 text-center">
                    {row.qualifiedAwards.length > 0 ? (
                      <div className="text-green-700 font-semibold">
                        {row.awardBonus > 0 ? (
                          <div>{`+${row.awardBonus.toFixed(2)}`}</div>
                        ) : null}
                        <div
                          className={`text-xs leading-snug text-green-800/80 ${
                            row.awardBonus > 0 ? "font-normal" : "font-semibold"
                          }`}
                        >
                          {row.qualifiedAwards.map((award) => award.name).join(", ")}
                        </div>
                      </div>
                    ) : (
                      <span className="text-gray-400">—</span>
                    )}
                  </td>
                  {/* The penalty points, with the penalties that took them off. */}
                  <td className="border px-2 py-1 text-center">
                    {row.deduction > 0 ? (
                      <span
                        className="text-red-600 font-semibold"
                        title={describePenalties(row.contestant.id, penalties, penaltyOwners)}
                      >
                        -{row.deduction.toFixed(2)}
                        <div className="text-xs font-normal text-gray-500">
                          {describePenalties(row.contestant.id, penalties, penaltyOwners)}
                        </div>
                      </span>
                    ) : (
                      <span className="text-gray-400">—</span>
                    )}
                  </td>
                  {/* Weighted + award - penalty, the number the ranking uses.
                      The small working shows only the parts that actually count,
                      so a 0-point award adds nothing to this line. */}
                  <td className="border px-2 py-1 text-center font-bold">
                    {row.netScore.toFixed(2)}
                    {(row.awardBonus > 0 || row.deduction > 0) && (
                      <div className="text-xs font-normal text-muted-foreground leading-snug">
                        {row.weightedScore.toFixed(2)}
                        {row.awardBonus > 0 ? ` + ${row.awardBonus.toFixed(2)}` : ""}
                        {row.deduction > 0 ? ` − ${row.deduction.toFixed(2)}` : ""}
                      </div>
                    )}
                  </td>
                  <td className={`border px-2 py-1 text-center font-bold ${medalClass}`}>{getOrdinalRank(row.finalRank!)}</td>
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
            const rows = genderRankings?.get(key);
            if (!rows || rows.length === 0) return null;
            return <React.Fragment key={key}>{renderRankingTable(rows, genderGroupLabel(key))}</React.Fragment>;
          })}
        </>
      ) : (
        renderRankingTable(rankings)
      )}
    </div>
  );
};
