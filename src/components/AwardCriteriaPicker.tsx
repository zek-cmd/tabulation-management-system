"use client";

import { useEffect, useMemo, useState } from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { getApiUrl } from "@/lib/api";
import { awardPoints, type SpecialAwardRow } from "@/lib/specialAwards";
import { genderGroupLabel, genderGroupsFor, genderKey } from "@/lib/gender";
import { Trophy, Loader2 } from "lucide-react";

type CriteriaRow = { id: number; name: string; parentId?: number | null };
type ContestantRow = { id: number; number: number; name: string; sex?: string | null; grade?: string | null };
type ScoreRow = { contestantId: number; criteriaId: number; value: number };

interface AwardCriteriaPickerProps {
  eventId: number;
  phase: string;
  /** The contestants the admin ticked; the parent dialog owns this state. */
  selected: number[];
  onToggle: (contestantId: number) => void;
  onSelectMany: (contestantIds: number[]) => void;
  /** The award being edited, so its own criteria and bonus start filled in. */
  award?: SpecialAwardRow | null;
  criteriaId: string;
  subCriteriaId: string;
  onCriteriaChange: (value: string) => void;
  onSubCriteriaChange: (value: string) => void;
  separateGenders?: boolean;
  genderOrder?: string;
  genders?: unknown;
}

/** How many names each gender group offers as a suggestion */
const TOP_N = 5;

/**
 * The "judge it on a criteria" half of the Special Award dialog.
 *
 * Picking a main criteria, then one of its sub-criteria, lists who scored
 * highest inside it. The admin presses "Pick these" to tick them, so an award
 * like "Best in Sportswear" is filled from the real scores instead of guessed.
 * On a pageant with gender separation on, each gender group gets its own
 * suggestion, so the best in the mix, the females and the males are named apart.
 */
export function AwardCriteriaPicker({
  eventId,
  phase,
  selected,
  onToggle,
  onSelectMany,
  award,
  criteriaId,
  subCriteriaId,
  onCriteriaChange,
  onSubCriteriaChange,
  separateGenders,
  genderOrder,
  genders,
}: AwardCriteriaPickerProps) {
  const [loading, setLoading] = useState(false);
  const [criteria, setCriteria] = useState<CriteriaRow[]>([]);
  const [contestants, setContestants] = useState<ContestantRow[]>([]);
  const [scores, setScores] = useState<ScoreRow[]>([]);
  const [loaded, setLoaded] = useState(false);

  // Pull the numbers the first time the picker is actually used, so opening the
  // dialog for a plain hand-picked award costs nothing.
  useEffect(() => {
    if (!eventId || loaded) return;
    let cancelled = false;
    setLoading(true);
    fetch(getApiUrl(`/api/raw-scores?eventId=${eventId}&phase=${phase}`))
      .then(res => (res.ok ? res.json() : null))
      .then(data => {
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

  // An edit of an award that already has a criteria keeps that criteria filled
  // in from the first look.
  useEffect(() => {
    if (!loaded || !award) return;
    if (award.criteriaId) onCriteriaChange(String(award.criteriaId));
    if (award.subCriteriaId) onSubCriteriaChange(String(award.subCriteriaId));
    // Only when the award being edited changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, award?.id]);

  const mainCriteria = criteria.filter(c => !c.parentId);
  const chosenMain = mainCriteria.find(c => String(c.id) === criteriaId);
  const subOptions = chosenMain ? criteria.filter(c => c.parentId === chosenMain.id) : [];

  // The boxes the totals come from: the picked sub-criteria, or the whole main
  // criteria when no sub is picked.
  const pickedIds = useMemo(() => {
    if (subCriteriaId && subCriteriaId !== "__all__") return [Number(subCriteriaId)];
    if (criteriaId) return subOptions.map(sub => sub.id);
    return [];
    // subOptions is derived from criteria, so criteriaId and subCriteriaId cover it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [criteriaId, subCriteriaId, criteria]);

  const ranked = useMemo(() => {
    if (!pickedIds.length) return [];
    const totals: Record<number, number> = {};
    for (const score of scores) {
      if (!pickedIds.includes(score.criteriaId)) continue;
      totals[score.contestantId] = (totals[score.contestantId] ?? 0) + score.value;
    }
    return contestants
      .filter(c => totals[c.id] !== undefined)
      .map(c => ({ ...c, total: totals[c.id] }))
      .sort((a, b) => b.total - a.total);
  }, [pickedIds, scores, contestants]);

  const groups = useMemo(() => {
    if (!ranked.length) return [];
    if (!separateGenders) return [{ key: "__all__", label: "", rows: ranked.slice(0, TOP_N) }];
    return genderGroupsFor(ranked.map(c => c.sex), genderOrder, genders)
      .map(key => ({
        key,
        label: genderGroupLabel(key),
        rows: ranked.filter(c => genderKey(c.sex) === key).slice(0, TOP_N),
      }))
      .filter(group => group.rows.length > 0);
  }, [ranked, separateGenders, genderOrder, genders]);

  const points = awardPoints(
    award?.percentage ?? Number.NaN,
    0
  );

  return (
    <div className="space-y-2 rounded border p-2">
      <div className="flex items-center gap-2 text-sm font-medium">
        <Trophy className="h-4 w-4 text-amber-500" />
        Judge this award on a criteria
        <span className="text-xs font-normal text-muted-foreground">(optional)</span>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <Select
          value={criteriaId || "__none__"}
          onValueChange={value => {
            onCriteriaChange(value === "__none__" ? "" : value);
            onSubCriteriaChange("");
          }}
        >
          <SelectTrigger className="w-full">
            <SelectValue placeholder="Main criteria" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__none__">No criteria, pick by hand</SelectItem>
            {mainCriteria.map(main => (
              <SelectItem key={main.id} value={String(main.id)}>
                {main.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={subCriteriaId || "__all__"}
          onValueChange={onSubCriteriaChange}
          disabled={!chosenMain || subOptions.length === 0}
        >
          <SelectTrigger className="w-full">
            <SelectValue placeholder="Sub-criteria" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__all__">All sub-criteria</SelectItem>
            {subOptions.map(sub => (
              <SelectItem key={sub.id} value={String(sub.id)}>
                {sub.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-3 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading scores...
        </div>
      ) : !criteriaId ? null : ranked.length === 0 ? (
        <p className="py-2 text-sm text-muted-foreground">
          No scores have been saved for this criteria yet.
        </p>
      ) : (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">
            The strongest in this criteria. Press a group to tick those candidates.
          </p>
          {groups.map(group => {
            const ids = group.rows.map(row => row.id);
            const allTicked = ids.every(id => selected.includes(id));
            return (
              <div key={group.key} className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold">
                    {group.label || `Top ${TOP_N}`}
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
                  {group.rows.map((row, index) => (
                    <li key={row.id}>
                      <label className="flex cursor-pointer items-center justify-between gap-2 rounded px-1 py-1 text-sm hover:bg-muted/60">
                        <span className="flex min-w-0 items-center gap-2">
                          <input
                            type="checkbox"
                            className="h-4 w-4 shrink-0 accent-primary"
                            checked={selected.includes(row.id)}
                            onChange={() => onToggle(row.id)}
                          />
                          <span className="text-xs font-semibold">{index + 1}.</span>
                          <span className="min-w-0 truncate font-medium">
                            #{row.number} {row.name}
                          </span>
                          {row.grade && (
                            <span className="truncate text-xs italic text-muted-foreground">
                              {row.grade}
                            </span>
                          )}
                        </span>
                        <span className="shrink-0 font-semibold tabular-nums text-primary">
                          {row.total.toFixed(2)}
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
      {points > 0 && <span className="hidden" aria-hidden="true" />}
    </div>
  );
}
