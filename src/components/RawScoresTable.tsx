"use client"


import React, { useEffect, useState } from "react";
import { getApiUrl } from "@/lib/api";
import { useRealtimeData } from "@/lib/useRealtimeData";
import { genderGroupLabel, genderGroupsFor, genderKey } from "@/lib/gender";
import { sortByNumberThenName } from "@/lib/contestantSort";
import { computeFinalScore } from "@/lib/finalScore";
interface RawScore {
  contestantId: number;
  contestantName: string;
  judgeId: number;
  judgeNumber: number;
  judgeName: string;
  criteriaId: number;
  criteriaName: string;
  criteriaIdentifier?: string;
  value: number;
}

interface Criteria {
  id: number;
  name: string;
  identifier?: string;
  weight?: number;
  parentId?: number | null;
  phase?: string;
}

interface Contestant {
  id: number;
  number: number;
  name: string;
  sex?: string;
  grade?: string;
}

interface Event {
  id: number;
  name: string;
  separateGenders?: boolean;
  genderOrder?: string;
  genders?: unknown;
  hasTwoPhases?: boolean;
  currentPhase?: string;
  finalistsCount?: number;
}

export function RawScoresTable({ judgeId, eventId, tableClassName, phase, selectableCriteria = false }: { judgeId: number; eventId?: number; tableClassName?: string; phase?: string; selectableCriteria?: boolean }) {
  const [raw, setRaw] = useState<RawScore[]>([]);
  const [criteria, setCriteria] = useState<Criteria[]>([]);
  const [contestants, setContestants] = useState<Contestant[]>([]);
  const [event, setEvent] = useState<Event | null>(null);
  const [loading, setLoading] = useState(true);
  // Columns the admin chose to keep on the printout. Null means "everything";
  // the print page starts with every criteria ticked and lets the admin
  // untick what they do not want printed.
  const [tickedCriterionIds, setTickedCriterionIds] = useState<number[] | null>(null);
  // Grows whenever a judge saves scores for this event -> refetch below
  const realtimeVersion = useRealtimeData(eventId);
  // Destructure eventId from props to avoid ReferenceError
  useEffect(() => {
    setLoading(true);
    let cancelled = false;
    let apiUrl = getApiUrl("/api/raw-scores");
    let eid = undefined;
    if (typeof eventId !== "undefined") {
      eid = eventId;
    } else {
      const urlParams = new URLSearchParams(window.location.search);
      const urlEventId = urlParams.get("eventId");
      if (urlEventId) eid = Number(urlEventId);
    }
    if (eid) {
      // Ask for only this judge's scores (the sheet throws other judges'
      // rows away anyway, so downloading them was pure waste).
      apiUrl += `?eventId=${eid}&judgeId=${judgeId}`;
      if (phase) {
        apiUrl += `&phase=${phase}`;
      }
    }
    fetch(apiUrl)
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return;
        setRaw(data.scores.filter((s: RawScore) => s.judgeId === judgeId));
        setCriteria(data.criteria);
        setContestants(data.contestants);
        setEvent(data.event);
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [judgeId, eventId, phase, realtimeVersion]);
  if (loading) return <div className="text-center py-8">Loading raw scores...</div>;
  const allMainGroups = criteria
    .filter((c) => !c.parentId)
    .sort((a, b) => a.id - b.id)
    .map((main) => ({
      ...main,
      subCriterias: criteria
        .filter((sub) => sub.parentId === main.id)
        .sort((a, b) => a.id - b.id),
    }));
  // Only the criteria the admin kept ticked are laid out as columns.
  const mainGroups = tickedCriterionIds === null
    ? allMainGroups
    : allMainGroups.filter((main) => tickedCriterionIds.includes(main.id));
  const scoreMap: Record<string, number> = {};
  raw.forEach((s) => {
    scoreMap[`${s.contestantId}_${s.criteriaId}`] = s.value;
  });
  
  // Filter contestants based on phase
  // For FINAL phase with two phases, only show contestants who have scores (finalists)
  let eligibleContestants = contestants;
  if (event?.hasTwoPhases && phase === 'FINAL') {
    // Only include contestants who actually have final scores
    const contestantsWithScores = new Set(raw.map(s => s.contestantId));
    eligibleContestants = contestants.filter(c => contestantsWithScores.has(c.id));
  }
  
  // Number first; contestants sharing a number are ordered by name (A-Z).
  const sortedContestants = sortByNumberThenName(eligibleContestants);
  
  // The total shown is the weighted score, worked out the same way as the
  // results tables: each judge's piece average, weighted by the piece's share.
  const totals = sortedContestants.map((c) => {
    const weighted = computeFinalScore(
      c.id,
      criteria,
      raw.map((s) => ({
        contestantId: s.contestantId,
        judgeId: s.judgeId,
        criteriaId: s.criteriaId,
        value: s.value,
      }))
    );
    const total = weighted ? weighted.baseScore : 0;
    return { id: c.id, number: c.number, name: c.name, total, sex: c.sex, grade: c.grade };
  });
  
  // Function to calculate ranks for a group of contestants
  const calculateRanks = (contestantGroup: typeof totals) => {
    const sortedByTotal = [...contestantGroup].sort((a, b) => b.total - a.total);
    const rankMap = new Map<number, number>();
    sortedByTotal.forEach((c, i) => {
      if (i > 0 && c.total === sortedByTotal[i - 1].total) {
        rankMap.set(c.id, rankMap.get(sortedByTotal[i - 1].id)!);
      } else {
        rankMap.set(c.id, i + 1);
      }
    });
    return rankMap;
  };
  
  // Calculate ranks based on gender separation setting
  let totalsWithRank: Array<{ id: number; number: number; name: string; total: number; sex?: string; grade?: string; rank: number }>;
  
  if (event?.separateGenders) {
    // Separate rankings by gender (Male, Female, Mix, then unset/other)
    const groupRanks = new Map<string, Map<number, number>>();
    for (const key of genderGroupsFor(totals.map(c => c.sex), event?.genderOrder, event?.genders)) {
      groupRanks.set(key, calculateRanks(totals.filter(c => genderKey(c.sex) === key)));
    }

    totalsWithRank = totals.map((c) => ({
      ...c,
      rank: groupRanks.get(genderKey(c.sex))?.get(c.id) ?? 0
    }));
  } else {
    // Unified ranking
    const rankMap = calculateRanks(totals);
    totalsWithRank = totals.map((c) => ({ ...c, rank: rankMap.get(c.id) ?? 0 }));
  }
  const subCriteriaHeaders = mainGroups
    .map((main, mainIdx) =>
      main.subCriterias.map((sub, subIdx) => (
        <th
          key={`main${main.id}-sub${sub.id}`}
          className={[
            "border-b-2 border-muted p-2 text-center font-normal",
            mainIdx === 0 && subIdx === 0 ? "border-l-2 border-muted" : "",
            mainIdx === mainGroups.length - 1 && subIdx === main.subCriterias.length - 1
              ? "border-r-2 border-muted"
              : "",
            mainIdx !== 0 && subIdx === 0 ? "border-l-2 border-muted" : "",
          ].join(" ")}
        >
          {sub.name}
          <br />
          <span className="text-xs text-muted-foreground">
            {sub.weight ? `(${sub.weight}%)` : ""}
          </span>
        </th>
      ))
    )
    .flat();
  return (
    <div className="overflow-x-auto">
      {selectableCriteria && (() => {
        // Everything starts ticked; unticking drops just that column from the sheet.
        const ticked = tickedCriterionIds ?? allMainGroups.map((main) => main.id);
        const toggle = (id: number) => {
          const next = ticked.includes(id) ? ticked.filter((x) => x !== id) : [...ticked, id];
          setTickedCriterionIds(next);
        };
        return (
          <div className="no-print mb-3 rounded border border-neutral-300 p-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold">Which criteria to print</span>
              <button
                type="button"
                className="rounded border border-neutral-400 px-2 py-0.5 text-xs hover:bg-neutral-100"
                onClick={() => setTickedCriterionIds(ticked.length ? [] : allMainGroups.map((main) => main.id))}
              >
                {ticked.length ? "Clear all" : "Select all"}
              </button>
            </div>
            <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
              {allMainGroups.map((main) => (
                <li key={main.id} className="flex items-center gap-1.5 text-xs">
                  <input
                    type="checkbox"
                    checked={ticked.includes(main.id)}
                    onChange={() => toggle(main.id)}
                    className="h-3.5 w-3.5 accent-neutral-700"
                  />
                  <span>{main.name}</span>
                </li>
              ))}
            </ul>
            {ticked.length === 0 && (
              <p className="mt-1 text-xs text-neutral-600">
                Nothing ticked: tick at least one criteria so the sheet has columns.
              </p>
            )}
          </div>
        );
      })()}
      <table className={tableClassName ? tableClassName : "min-w-full border-separate text-xs"} style={{ borderSpacing: 0 }}>
        <thead>
          <tr>
            <th className="border-b-2 border-muted p-2 text-center align-bottom" rowSpan={2}>
              Contestant
            </th>
            {mainGroups.map((main, mainIdx) => (
              <th
                key={main.id}
                colSpan={main.subCriterias.length}
                className={[
                  "border-b-2 border-muted p-2 text-center align-bottom",
                  mainIdx === 0 ? "border-l-2 border-muted" : "",
                  mainIdx === mainGroups.length - 1 ? "border-r-2 border-muted" : "",
                  mainIdx !== 0 ? "border-l-2 border-muted" : "",
                ].join(" ")}
              >
                <div className="font-semibold">{main.name}</div>
                <div className="text-xs text-muted-foreground">
                  {main.weight ? `(${main.weight}%)` : ""}
                </div>
              </th>
            ))}
            <th className="border-b-2 border-l-2 border-muted p-2 text-center align-bottom" rowSpan={2}>
              Weighted Score
            </th>
            <th className="border-b-2 border-muted p-2 text-center align-bottom" rowSpan={2}>
              Rank
            </th>
          </tr>
          <tr>
            {subCriteriaHeaders}
          </tr>
        </thead>
        <tbody>
          {(() => {
            if (!event?.separateGenders) {
              // No gender separation - render all contestants
              return totalsWithRank.map((contestant) => (
                <tr key={contestant.id}>
                  <td className="border-b-2 border-muted p-1 text-xs text-center">
                    <div className="font-mono font-semibold">#{contestant.number}</div>
                    <div className="text-sm leading-snug text-muted-foreground whitespace-normal max-w-[11rem] mx-auto">
                      {contestant.name}
                    </div>
                    {contestant.grade && (
                      <div className="text-xs leading-snug text-muted-foreground/80 whitespace-normal max-w-[11rem] mx-auto italic">
                        {contestant.grade}
                      </div>
                    )}
                  </td>
                  {mainGroups.flatMap((main) =>
                    main.subCriterias.map((sub, subIdx) => (
                      <td
                        key={sub.id}
                        className={[
                          "border-b-2 border-muted p-1 text-center",
                          subIdx === 0 && "border-l-2 border-muted",
                          subIdx === main.subCriterias.length - 1 && "border-r-2 border-muted"
                        ].filter(Boolean).join(" ")}
                      >
                        {scoreMap[`${contestant.id}_${sub.id}`] ?? ""}
                      </td>
                    ))
                  )}
                  <td className="border-b-2 border-l-2 border-muted p-1 text-center font-bold text-xs">
                    {contestant.total.toFixed(2)}
                  </td>
                  <td className="border-b-2 border-muted p-1 text-center font-bold text-xs">
                    {contestant.rank}
                  </td>
                </tr>
              ));
            }
            
            // Gender separation enabled - group contestants by gender
            const renderGenderGroup = (contestants: typeof totalsWithRank, label: string) => {
              if (contestants.length === 0) return null;
              
              return [
                // Gender header row
                <tr key={`header-${label}`} className="bg-muted/50">
                  <td
                    colSpan={1 + mainGroups.reduce((sum, main) => sum + main.subCriterias.length, 0) + 2}
                    className="border-b-2 border-muted p-2 text-center font-bold text-sm"
                  >
                    {label}
                  </td>
                </tr>,
                // Contestant rows
                ...contestants.map((contestant) => (
                  <tr key={contestant.id}>
                    <td className="border-b-2 border-muted p-1 text-xs text-center">
                      <div className="font-mono font-semibold">#{contestant.number}</div>
                      <div className="text-sm leading-snug text-muted-foreground whitespace-normal max-w-[11rem] mx-auto">
                        {contestant.name}
                      </div>
                      {contestant.grade && (
                        <div className="text-xs leading-snug text-muted-foreground/80 whitespace-normal max-w-[11rem] mx-auto italic">
                          {contestant.grade}
                        </div>
                      )}
                    </td>
                    {mainGroups.flatMap((main) =>
                      main.subCriterias.map((sub, subIdx) => (
                        <td
                          key={sub.id}
                          className={[
                            "border-b-2 border-muted p-1 text-center",
                            subIdx === 0 && "border-l-2 border-muted",
                            subIdx === main.subCriterias.length - 1 && "border-r-2 border-muted"
                          ].filter(Boolean).join(" ")}
                        >
                          {scoreMap[`${contestant.id}_${sub.id}`] ?? ""}
                        </td>
                      ))
                    )}
                    <td className="border-b-2 border-l-2 border-muted p-1 text-center font-bold text-xs">
                      {contestant.total.toFixed(2)}
                    </td>
                    <td className="border-b-2 border-muted p-1 text-center font-bold text-xs">
                      {contestant.rank}
                    </td>
                  </tr>
                ))
              ];
            };
            
            return genderGroupsFor(totalsWithRank.map(c => c.sex), event?.genderOrder, event?.genders).flatMap(key =>
              renderGenderGroup(
                totalsWithRank.filter(c => genderKey(c.sex) === key),
                genderGroupLabel(key)
              ) || []
            );
          })()}
        </tbody>
      </table>
    </div>
  );
}