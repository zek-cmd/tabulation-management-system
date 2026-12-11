import React from "react";
import { genderGroupLabel, genderGroupsFor, genderKey } from "@/lib/gender";

interface Contestant {
  contestantId: number;
  contestantName: string;
  contestantNumber?: number;
  contestantSex?: string;
  contestantGrade?: string;
  scores: Array<{ judgeId: number; judgeName: string; value: number }>;
}

interface CategoryRankTableProps {
  contestants: Contestant[];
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

export function CategoryRankTable({ contestants, eventSettings }: CategoryRankTableProps) {
  // Helper function to render ordinal rank
  const getOrdinalRank = (rank: number): string => {
    if (rank === 1) return "1st";
    if (rank === 2) return "2nd";
    if (rank === 3) return "3rd";
    return `${rank}th`;
  };

  // Helper function to render ranking table for a group of contestants
  const renderRankingTable = (contestantGroup: typeof contestants, title?: string) => {
    if (contestantGroup.length === 0) return null;

    // Prepare data for ranking per judge
    const processed = contestantGroup.map(c => ({
      ...c,
      total: c.scores.reduce((sum, s) => sum + s.value, 0),
      number: c.contestantNumber || 0
    }));

    // Get all judgeIds in order of appearance (up to 5)
    const judgeIds: number[] = [];
    for (const c of processed) {
      for (const s of c.scores) {
        if (!judgeIds.includes(s.judgeId)) judgeIds.push(s.judgeId);
        if (judgeIds.length === 5) break;
      }
      if (judgeIds.length === 5) break;
    }

    // Build a map: judgeId -> array of {contestantId, value}
    const judgeScores: Record<number, {contestantId: number, value: number}[]> = {};
    for (const judgeId of judgeIds) {
      judgeScores[judgeId] = processed.map(c => {
        const found = c.scores.find(s => s.judgeId === judgeId);
        return { contestantId: c.contestantId, value: found ? found.value : 0 };
      });
    }

    // For each judge, compute dense ranking (ties share the same rank, next rank increments by 1)
    const judgeRanks: Record<number, Record<number, number>> = {};
    for (const judgeId of judgeIds) {
      const arr = [...judgeScores[judgeId]];
      arr.sort((a, b) => b.value - a.value);
      judgeRanks[judgeId] = {};
      let rank = 1;
      for (let i = 0; i < arr.length; ) {
        const tieValue = arr[i].value;
        let tieEnd = i;
        while (tieEnd + 1 < arr.length && arr[tieEnd + 1].value === tieValue) {
          tieEnd++;
        }
        for (let j = i; j <= tieEnd; j++) {
          judgeRanks[judgeId][arr[j].contestantId] = rank;
        }
        rank += (tieEnd - i + 1);
        i = tieEnd + 1;
      }
    }

    // For each contestant, compute total rank (sum of judge ranks)
    const totalRanks = processed.map(c => {
      let total = 0;
      for (let i = 0; i < judgeIds.length; i++) {
        total += judgeRanks[judgeIds[i]][c.contestantId] || 0;
      }
      return { contestantId: c.contestantId, total };
    });

    // Compute final rank (lowest total rank is 1, ties share rank)
    const sortedTotalRanks = [...totalRanks].sort((a, b) => a.total - b.total);
    const finalRankMap: Record<number, number> = {};
    let prevTotal = null;
    let prevRank = 1;
    for (let i = 0; i < sortedTotalRanks.length; i++) {
      if (prevTotal !== null && sortedTotalRanks[i].total === prevTotal) {
        finalRankMap[sortedTotalRanks[i].contestantId] = prevRank;
      } else {
        finalRankMap[sortedTotalRanks[i].contestantId] = i + 1;
        prevRank = i + 1;
      }
      prevTotal = sortedTotalRanks[i].total;
    }

    // Sort processed by final rank (ascending)
    processed.sort((a, b) => finalRankMap[a.contestantId] - finalRankMap[b.contestantId]);

    return (
      <div className="mb-4">
        {title && <h4 className="text-md font-semibold mb-2">{title}</h4>}
        <div className="overflow-x-auto">
          <table className="min-w-full border text-sm">
            <thead>
              <tr>
                <th className="border px-2 py-1" rowSpan={2}>Contestant</th>
                {Array.from({ length: 5 }).map((_, i) => (
                  <th className="border px-2 py-1 text-center" colSpan={2} key={`judge-header-${i}`}>{`Judge ${i + 1}`}</th>
                ))}
                <th className="border px-2 py-1" rowSpan={2}>Total Rank</th>
                <th className="border px-2 py-1" rowSpan={2}>Final Rank</th>
              </tr>
              <tr>
                {Array.from({ length: 5 }).flatMap((_, i) => [
                  <th className="border px-2 py-1 text-center" key={`score-header-${i}`}>Score</th>,
                  <th className="border px-2 py-1 text-center" key={`rank-header-${i}`}>Rank</th>
                ])}
              </tr>
            </thead>
            <tbody>
              {processed.map((c) => {
                let rowClass = "";
                let medalClass = "";
                const rank = finalRankMap[c.contestantId];
                // A coloured edge plus coloured rank text marks the top 3 without
                // painting the whole row, so it reads on light and dark sheets.
                if (rank === 1) {
                  rowClass = "font-bold";
                  medalClass = "rank-medal-1 rank-medal-text-1";
                } else if (rank === 2) {
                  rowClass = "font-semibold";
                  medalClass = "rank-medal-2 rank-medal-text-2";
                } else if (rank === 3) {
                  rowClass = "font-semibold";
                  medalClass = "rank-medal-3 rank-medal-text-3";
                }
                return (
                  <tr key={c.contestantId} className={rowClass}>
                    <td className="border px-2 py-1 text-center">
                      <div className="font-mono text-xs">{c.number}</div>
                      <div className="text-sm leading-snug text-gray-600 whitespace-normal">{c.contestantName}</div>
                      {c.contestantGrade && <div className="text-xs leading-snug text-gray-500 whitespace-normal italic">{c.contestantGrade}</div>}
                    </td>
                  {judgeIds.map((judgeId, jIdx) => (
                    <React.Fragment key={`judge-${jIdx}`}>
                      <td className="border px-2 py-1 text-center">{(c.scores.find(s => s.judgeId === judgeId)?.value ?? 0)}</td>
                      <td className="border px-2 py-1 text-center">{judgeRanks[judgeId][c.contestantId] ?? ''}</td>
                    </React.Fragment>
                  ))}
                  {/* Fill empty judges if less than 5 */}
                  {Array.from({ length: 5 - judgeIds.length }).map((_, i) => (
                    <React.Fragment key={`empty-${i}`}>
                      <td className="border px-2 py-1 text-center"></td>
                      <td className="border px-2 py-1 text-center"></td>
                    </React.Fragment>
                  ))}
                  <td className="border px-2 py-1 text-center font-semibold">{totalRanks.find(t => t.contestantId === c.contestantId)?.total}</td>
                  <td className={`border px-2 py-1 text-center font-bold ${medalClass}`}>{getOrdinalRank(finalRankMap[c.contestantId])}</td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  if (eventSettings?.separateGenders) {
    return (
      <div>
        {genderGroupsFor(contestants.map(c => c.contestantSex), eventSettings?.genderOrder, eventSettings?.genders).map(key => {
          const group = contestants.filter(c => genderKey(c.contestantSex) === key);
          if (group.length === 0) return null;
          return <React.Fragment key={key}>{renderRankingTable(group, genderGroupLabel(key))}</React.Fragment>;
        })}
      </div>
    );
  } else {
    return renderRankingTable(contestants);
  }
}