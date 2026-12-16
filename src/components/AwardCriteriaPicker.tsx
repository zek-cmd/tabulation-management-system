"use client";

import { useEffect, useMemo, useState } from "react";
import { getApiUrl } from "@/lib/api";
import { awardTickIds, type SpecialAwardRow } from "@/lib/specialAwards";
import { genderGroupLabel, genderGroupsFor, genderKey } from "@/lib/gender";
import { Trophy, Loader2, ChevronDown, ChevronRight } from "lucide-react";

type CriteriaRow = { id: number; name: string; parentId?: number | null };
type ContestantRow = { id: number; number: number; name: string; sex?: string | null; grade?: string | null };
type ScoreRow = { contestantId: number; judgeId: number; criteriaId: number; value: number };

interface AwardCriteriaPickerProps {
  eventId: number;
  phase: string;
  /** The contestants the admin ticked; the parent dialog owns this state. */
  selected: number[];
  onToggle: (contestantId: number) => void;
  onSelectMany: (contestantIds: number[]) => void;
  /** The award being edited, so its own boxes start ticked. */
  award?: SpecialAwardRow | null;
  /** The boxes this award is judged on, owned by the parent dialog. */
  ticks: string[];
  onTicksChange: (ticks: string[]) => void;
  separateGenders?: boolean;
  genderOrder?: string;
  genders?: unknown;
}

/** How many names each gender group offers as a suggestion */
const TOP_N = 5;

/** "12" ticks a whole criteria, "12:5" only one of its sub-criteria. */
const wholeTick = (criteriaId: number) => String(criteriaId);
const subTick = (criteriaId: number, subId: number) => `${criteriaId}:${subId}`;

/**
 * The "judge it on a criteria" half of the Special Award dialog.
 *
 * Every main criteria gets a tick box and an arrow. Open the arrow and each
 * sub-criteria has its own tick box too, so one award can be judged on several
 * criteria and sub-criteria at once: ticking Beauty of Face and Intelligence's
 * Q&A, for instance.
 *
 * The ticked boxes also drive the suggestion list: the strongest in what was
 * ticked is offered per gender group, so an award like "Best in Sportswear" is
 * filled from the real scores instead of guessed.
 */
export function AwardCriteriaPicker({
  eventId,
  phase,
  selected,
  onToggle,
  onSelectMany,
  award,
  ticks,
  onTicksChange,
  separateGenders,
  genderOrder,
  genders,
}: AwardCriteriaPickerProps) {
  const [loading, setLoading] = useState(false);
  const [criteria, setCriteria] = useState<CriteriaRow[]>([]);
  const [contestants, setContestants] = useState<ContestantRow[]>([]);
  const [scores, setScores] = useState<ScoreRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  // Which main criteria have their sub-criteria opened.
  const [openMain, setOpenMain] = useState<number[]>([]);

  // Pull the numbers the first time the picker is actually used, so opening the
  // dialog for a plain hand-picked award costs nothing.
  useEffect(() => {
    if (!eventId || loaded) return;
    let cancelled = false;
    setLoading(true);
    fetch(getApiUrl(`/api/raw-scores?eventId=${eventId}&phase=${phase}`))
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        setCriteria(data.criteria ?? []);
        setContestants(data.contestants ?? []);
        setScores(data.scores ?? []);
        setLoaded(true);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [eventId, phase, loaded]);

  // Editing an award fills its own ticked boxes in from the first look, so the
  // admin sees what it was judged on and can change it.
  useEffect(() => {
    if (!loaded || !award) return;
    const saved = awardTickIds(award);
    if (saved.length === 0) return;
    const asTicks = saved.map((subId) => {
      const parent = criteria.find((c) => c.id === subId && c.parentId);
      if (parent?.parentId) return subTick(parent.parentId, subId);
      return wholeTick(subId);
    });
    onTicksChange(asTicks);
    // Only when the award being edited changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, award?.id]);

  const mainCriteria = criteria.filter((c) => !c.parentId);
  const subsOf = (mainId: number) => criteria.filter((c) => c.parentId === mainId);

  const subIdsOfMain = useMemo(() => {
    const map = new Map<number, number[]>();
    for (const main of mainCriteria) {
      map.set(main.id, subsOf(main.id).map((sub) => sub.id));
    }
    return map;
    // Rebuilt only when the criteria list itself changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [criteria]);

  const toggleTick = (tick: string) => {
    onTicksChange(ticks.includes(tick) ? ticks.filter((t) => t !== tick) : [...ticks, tick]);
  };

  const toggleMain = (mainId: number) => {
    const whole = wholeTick(mainId);
    const subs = (subIdsOfMain.get(mainId) ?? []).map((subId) => subTick(mainId, subId));
    const allOn = ticks.includes(whole) || (subs.length > 0 && subs.every((tick) => ticks.includes(tick)));
    if (allOn) {
      // Unticking the main criteria takes its sub-criteria with it.
      onTicksChange(ticks.filter((tick) => tick !== whole && !subs.includes(tick)));
    } else {
      onTicksChange([...new Set([...ticks.filter((tick) => !subs.includes(tick)), whole])]);
    }
  };

  // The boxes the totals come from: every sub-criteria under the ticked ones.
  const pickedIds = useMemo(() => {
    const ids = new Set<number>();
    for (const tick of ticks) {
      const [mainPart, subPart] = tick.split(":");
      const mainId = Number(mainPart);
      if (subPart) {
        const subId = Number(subPart);
        if (Number.isFinite(subId) && subId > 0) ids.add(subId);
        continue;
      }
      for (const subId of subIdsOfMain.get(mainId) ?? []) ids.add(subId);
    }
    return [...ids];
  }, [ticks, subIdsOfMain]);

  const tickedMainCount = ticks.filter((tick) => !tick.includes(":")).length;

  // How many judges in total, so a score backed by only some of them is shown
  // as such instead of passing for a complete one.
  const judgeTotal = useMemo(() => new Set(scores.map((s) => s.judgeId)).size, [scores]);

  const ranked = useMemo(() => {
    if (!pickedIds.length) return [];
    const picked = new Set(pickedIds);
    // One total per judge first, then the average across the judges who scored
    // any of the ticked boxes. That is exactly the sum-then-average rule the
    // final rank uses (see computeFinalScore), so the suggestion list can never
    // disagree with the rank sheet: three judges scoring a 30-point box average
    // to their mid-20s, not to a 70-point sum.
    const judgeTotalsByContestant = new Map<number, Map<number, number>>();
    for (const score of scores) {
      if (!picked.has(score.criteriaId)) continue;
      let perJudge = judgeTotalsByContestant.get(score.contestantId);
      if (!perJudge) {
        perJudge = new Map<number, number>();
        judgeTotalsByContestant.set(score.contestantId, perJudge);
      }
      perJudge.set(score.judgeId, (perJudge.get(score.judgeId) ?? 0) + score.value);
    }

    const hundredths = (value: number) => Math.round(value * 100);

    type RankedRow = ContestantRow & {
      total: number;
      judgeCount: number;
      /** Every judge's marks added: the tiebreak when two averages are level. */
      rawTotal: number;
      /** The place tied contestants share, e.g. 3 for two rows on 86.50. */
      place: number;
      /** The numbers of the contestants this row is level with. */
      tiedWith: number[];
    };

    const rows: RankedRow[] = contestants
      .filter((c) => judgeTotalsByContestant.has(c.id))
      .map((c) => {
        const perJudge = judgeTotalsByContestant.get(c.id) as Map<number, number>;
        const judgeTotals = [...perJudge.values()];
        const rawTotal = judgeTotals.reduce((sum, v) => sum + v, 0);
        return {
          ...c,
          total: rawTotal / judgeTotals.length,
          judgeCount: judgeTotals.length,
          rawTotal,
          place: 0,
          tiedWith: [] as number[],
        };
      });

    // Level averages share one place. The raw total of every judge's marks, then
    // the contestant number, only decide who is listed first among them, so a
    // tie is settled without hiding that it was a tie.
    rows.sort(
      (a, b) => hundredths(b.total) - hundredths(a.total) || b.rawTotal - a.rawTotal || a.number - b.number
    );

    const byPlace = new Map<number, RankedRow[]>();
    rows.forEach((row, index) => {
      const previous = index > 0 ? rows[index - 1] : null;
      const same = previous ? hundredths(previous.total) === hundredths(row.total) : false;
      row.place = same && previous ? previous.place : index + 1;
      const group = byPlace.get(row.place) ?? [];
      group.push(row);
      byPlace.set(row.place, group);
    });
    for (const group of byPlace.values()) {
      if (group.length < 2) continue;
      for (const row of group) {
        row.tiedWith = group.filter((other) => other.id !== row.id).map((other) => other.number);
      }
    }

    return rows;
  }, [pickedIds, scores, contestants]);

  const groups = useMemo(() => {
    if (!ranked.length) return [];
    if (!separateGenders) return [{ key: "__all__", label: "", rows: ranked.slice(0, TOP_N * 3) }];
    return genderGroupsFor(ranked.map((c) => c.sex), genderOrder, genders)
      .map((key) => ({
        key,
        label: genderGroupLabel(key),
        rows: ranked.filter((c) => genderKey(c.sex) === key).slice(0, TOP_N),
      }))
      .filter((group) => group.rows.length > 0);
  }, [ranked, separateGenders, genderOrder, genders]);

  return (
    <div className="space-y-2 rounded border p-2">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium">
        <Trophy className="h-4 w-4 text-amber-500" />
        <span>Judge this award on criteria</span>
        <span className="text-xs font-normal text-muted-foreground">(optional)</span>
        {ticks.length > 0 && (
          <span className="ml-auto rounded bg-muted px-1.5 py-0.5 text-xs font-semibold text-muted-foreground">
            {ticks.length} box{ticks.length === 1 ? "" : "es"} ticked
          </span>
        )}
      </div>

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-3 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading criteria...
        </div>
      ) : mainCriteria.length === 0 ? (
        <p className="py-2 text-sm text-muted-foreground">
          No criteria have been added to this event yet.
        </p>
      ) : (
        <div className="space-y-1">
          {mainCriteria.map((main) => {
            const subs = subsOf(main.id);
            const whole = wholeTick(main.id);
            const subsTickes = subs.map((sub) => subTick(main.id, sub.id));
            const wholeTicked = ticks.includes(whole);
            const someSubs = subsTickes.some((tick) => ticks.includes(tick));
            const allSubs = subs.length > 0 && subsTickes.every((tick) => ticks.includes(tick));
            const checked = wholeTicked || allSubs;
            const open = openMain.includes(main.id);
            return (
              <div key={main.id} className="rounded border">
                <div className="flex items-center gap-1 px-1 py-1">
                  {subs.length > 0 ? (
                    <button
                      type="button"
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted"
                      aria-label={open ? "Hide sub-criteria" : "Show sub-criteria"}
                      onClick={() =>
                        setOpenMain((prev) =>
                          prev.includes(main.id) ? prev.filter((id) => id !== main.id) : [...prev, main.id]
                        )
                      }
                    >
                      {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                    </button>
                  ) : (
                    <span className="w-6 shrink-0" />
                  )}
                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 py-0.5">
                    <input
                      type="checkbox"
                      className="h-4 w-4 shrink-0 accent-primary"
                      checked={checked}
                      ref={(el) => {
                        // A partly ticked main criteria reads as a half tick.
                        if (el) el.indeterminate = !checked && someSubs;
                      }}
                      onChange={() => toggleMain(main.id)}
                    />
                    <span className="min-w-0 truncate text-sm font-medium">{main.name}</span>
                    {someSubs && !allSubs && (
                      <span className="shrink-0 text-[11px] font-medium text-primary">
                        {subsTickes.filter((tick) => ticks.includes(tick)).length}/{subs.length}
                      </span>
                    )}
                  </label>
                </div>
                {open && subs.length > 0 && (
                  <ul className="border-t bg-muted/30 py-1 pl-8 pr-1">
                    {subs.map((sub) => {
                      const tick = subTick(main.id, sub.id);
                      return (
                        <li key={sub.id}>
                          <label className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-sm hover:bg-muted">
                            <input
                              type="checkbox"
                              className="h-4 w-4 shrink-0 accent-primary"
                              checked={ticks.includes(tick) || wholeTicked}
                              onChange={() => toggleTick(tick)}
                            />
                            <span className="min-w-0 truncate">{sub.name}</span>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      )}

      {ticks.length > 0 && (
        <button
          type="button"
          className="text-xs font-medium text-primary underline-offset-2 hover:underline"
          onClick={() => onTicksChange([])}
        >
          Untick all
        </button>
      )}

      {/* The strongest in what was ticked, offered group by group. */}
      {ticks.length === 0 ? null : loading ? null : ranked.length === 0 ? (
        <p className="py-2 text-sm text-muted-foreground">
          No scores have been saved for the ticked boxes yet.
        </p>
      ) : (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">
            The strongest in the ticked boxes
            {tickedMainCount > 0 && ticks.length > tickedMainCount ? " (whole criteria plus chosen boxes)" : ""}.
            Press a group to tick those candidates.
          </p>
          <p className="text-xs text-muted-foreground">
            Level scores share a place. A tie is settled by the higher raw total of every judge&apos;s marks,
            then by the lower contestant number.
          </p>
          {groups.map((group) => {
            const ids = group.rows.map((row) => row.id);
            const allTicked = ids.every((id) => selected.includes(id));
            return (
              <div key={group.key} className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold">
                    {group.label || `Top ${ids.length}`}
                  </span>
                  <button
                    type="button"
                    className="text-xs font-medium text-primary underline-offset-2 hover:underline"
                    onClick={() => onSelectMany(ids)}
                  >
                    {allTicked ? "Untick these" : "Pick these"}
                  </button>
                </div>
                <ul className="space-y-1">
                  {group.rows.map((row) => (
                    <li key={row.id}>
                      <label className="flex cursor-pointer items-center justify-between gap-2 rounded px-1 py-1 text-sm hover:bg-muted/60">
                        <span className="flex min-w-0 items-center gap-2">
                          <input
                            type="checkbox"
                            className="h-4 w-4 shrink-0 accent-primary"
                            checked={selected.includes(row.id)}
                            onChange={() => onToggle(row.id)}
                          />
                          <span className="text-xs font-semibold">{row.place}.</span>
                          <span className="min-w-0 truncate font-medium">
                            #{row.number} {row.name}
                          </span>
                          {row.grade && (
                            <span className="truncate text-xs italic text-muted-foreground">
                              {row.grade}
                            </span>
                          )}
                          {row.tiedWith.length > 0 && (
                            <span
                              className="shrink-0 rounded bg-amber-100 px-1 py-0.5 text-[10px] font-semibold text-amber-800"
                              title={`Same score as ${row.tiedWith.map((n) => `#${n}`).join(", ")}`}
                            >
                              Tied
                            </span>
                          )}
                        </span>
                        <span className="shrink-0 text-right">
                          <span className="block font-semibold tabular-nums text-primary">
                            {row.total.toFixed(2)}
                          </span>
                          {row.tiedWith.length > 0 && (
                            <span className="block max-w-[9rem] truncate text-[10px] text-amber-700">
                              Tied with {row.tiedWith.map((n) => `#${n}`).join(", ")}
                            </span>
                          )}
                          {row.judgeCount < judgeTotal && (
                            <span className="block text-[10px] text-muted-foreground">
                              {row.judgeCount} of {judgeTotal} judges
                            </span>
                          )}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
