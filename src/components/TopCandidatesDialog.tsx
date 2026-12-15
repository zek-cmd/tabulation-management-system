"use client";

import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { getApiUrl } from "@/lib/api";
import { genderGroupLabel, genderGroupsFor, genderKey, OTHER_GENDER } from "@/lib/gender";
import { Trophy, Loader2 } from "lucide-react";

type CriteriaRow = { id: number; name: string; weight?: number | null; parentId?: number | null };
type ContestantRow = { id: number; number: number; name: string; sex?: string | null; grade?: string | null };
type ScoreRow = { contestantId: number; criteriaId: number; value: number };

type Props = {
  eventId: number;
  phase: string;
  /** Pageant events can split the top list by gender */
  separateGenders?: boolean;
  genderOrder?: string;
  genders?: unknown;
  /**
   * "button" (default) is the plain outlined button. "card" draws the same
   * entry as one of the Results cards, so it can sit beside the rank cards.
   */
  variant?: "button" | "card";
};

/** How many names are shown per group */
const TOP_N = 5;

/**
 * Shows the strongest candidates inside one criteria, picked with two dropdowns:
 * a main criteria first, then one of its sub-criteria. On a pageant with gender
 * separation on, each gender group gets its own top list, so the best in the
 * mix group, the females and the males can be read apart.
 *
 * The totals come from the same raw scores the print sheets use: every judge's
 * numbers for the picked criteria are added up per contestant.
 */
export function TopCandidatesDialog({
  eventId,
  phase,
  separateGenders,
  genderOrder,
  genders,
  variant = "button",
}: Props) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [criteria, setCriteria] = useState<CriteriaRow[]>([]);
  const [contestants, setContestants] = useState<ContestantRow[]>([]);
  const [scores, setScores] = useState<ScoreRow[]>([]);
  const [mainId, setMainId] = useState<string>("");
  const [subId, setSubId] = useState<string>("");

  // Pull fresh numbers each time the dialog opens, so it is never stale.
  useEffect(() => {
    if (!open || !eventId) return;
    let cancelled = false;
    setLoading(true);
    fetch(getApiUrl(`/api/raw-scores?eventId=${eventId}&phase=${phase}`))
      .then(res => (res.ok ? res.json() : null))
      .then(data => {
        if (cancelled || !data) return;
        setCriteria(data.criteria ?? []);
        setContestants(data.contestants ?? []);
        setScores(data.scores ?? []);
      })
      .catch(() => { })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [open, eventId, phase]);

  const mainCriteria = criteria.filter(c => !c.parentId);
  const subsOfMain = (id: number) => criteria.filter(c => c.parentId === id);
  const chosenMain = mainCriteria.find(c => String(c.id) === mainId);
  const chosenSubs = chosenMain ? subsOfMain(chosenMain.id) : [];

  // A new main criteria resets the sub criteria to "all of them".
  useEffect(() => {
    setSubId("");
  }, [mainId]);

  // Which criteria ids are being totalled: the picked sub-criteria, or every
  // sub-criteria of the picked main one when none is picked.
  const pickedIds = (() => {
    // "__all__" is the explicit "every sub-criteria" choice; an empty pick means the same.
    if (subId && subId !== "__all__") return [Number(subId)];
    if (mainId) return chosenSubs.map(s => s.id);
    return [];
  })();

  const ranked = (() => {
    if (!pickedIds.length) return [];
    const totalByContestant: Record<number, number> = {};
    for (const score of scores) {
      if (!pickedIds.includes(score.criteriaId)) continue;
      totalByContestant[score.contestantId] = (totalByContestant[score.contestantId] ?? 0) + score.value;
    }
    const rows = contestants
      .filter(c => totalByContestant[c.id] !== undefined)
      .map(c => ({ ...c, total: totalByContestant[c.id] }))
      .sort((a, b) => b.total - a.total);
    return rows;
  })();

  // A short "1st, 2nd, 3rd" style marker for the top of a group.
  const medal = (index: number) => {
    if (index === 0) return "🥇";
    if (index === 1) return "🥈";
    if (index === 2) return "🥉";
    return `${index + 1}.`;
  };

  // A contestant's gender label, shown beside the name unless the list is
  // already split into gender groups (where the heading says it once).
  const genderLabel = (sex?: string | null) => {
    const key = genderKey(sex);
    if (key === OTHER_GENDER) return "";
    return key;
  };

  const renderRow = (
    row: {
      id: number;
      number: number;
      name: string;
      sex?: string | null;
      grade?: string | null;
      total: number;
    },
    index: number
  ) => (
    <li key={row.id} className="flex items-center justify-between gap-2 rounded border px-2 py-1.5">
      <span className="min-w-0 flex flex-wrap items-baseline gap-x-2">
        <span className="text-xs font-semibold">{medal(index)}</span>
        <span className="ml-1.5 font-medium">#{row.number} {row.name}</span>
        {row.grade && <span className="text-xs text-muted-foreground italic">{row.grade}</span>}
        {/* Gender shown on every row, so a read-out list still names it */}
        {genderLabel(row.sex) && (
          <span className="rounded-full border px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
            {genderLabel(row.sex)}
          </span>
        )}
      </span>
      <span className="font-bold tabular-nums text-primary">{row.total.toFixed(2)}</span>
    </li>
  );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {variant === "card" ? (
          // Same shape as the rank cards, so it reads as one of them
          <Button
            variant="outline"
            size="icon"
            aria-label="Top Candidates"
            title="See the strongest candidates inside one criteria"
          >
            <Trophy />
          </Button>
        ) : (
          <Button variant="outline" size="sm" className="flex items-center gap-2" title="See the strongest candidates inside one criteria">
            <Trophy className="w-4 h-4" />
            Top Candidates
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="sm:max-w-[560px] max-h-[85vh] flex flex-col">
        <DialogHeader className="flex-shrink-0">
          <DialogTitle className="flex items-center gap-2">
            <Trophy className="w-5 h-5" />
            Top Candidates
          </DialogTitle>
        </DialogHeader>

        <div className="flex flex-col gap-2 flex-shrink-0">
          <Select value={mainId} onValueChange={setMainId}>
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Pick a main criteria" />
            </SelectTrigger>
            <SelectContent>
              {mainCriteria.length === 0 ? (
                <div className="px-3 py-2 text-sm text-muted-foreground">This round has no criteria yet.</div>
              ) : (
                mainCriteria.map(main => (
                  <SelectItem key={main.id} value={String(main.id)}>
                    {main.name}
                  </SelectItem>
                ))
              )}
            </SelectContent>
          </Select>

          {chosenSubs.length > 0 && (
            <Select value={subId} onValueChange={setSubId}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="All sub-criteria of this main criteria" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">All sub-criteria</SelectItem>
                {chosenSubs.map(sub => (
                  <SelectItem key={sub.id} value={String(sub.id)}>
                    {sub.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>

        <div data-keep-scroll="admin-top-candidates" className="flex-1 min-h-0 overflow-y-auto pt-2 space-y-3">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
              <Loader2 className="w-4 h-4 animate-spin" /> Loading scores...
            </div>
          ) : !mainId ? (
            <div className="py-8 text-center text-sm text-muted-foreground">
              Pick a main criteria to see who is on top.
            </div>
          ) : ranked.length === 0 ? (
            <div className="py-8 text-center text-sm text-muted-foreground">
              No scores have been saved for this criteria yet.
            </div>
          ) : separateGenders ? (
            genderGroupsFor(ranked.map(c => c.sex), genderOrder, genders).map(key => {
              const group = ranked.filter(c => genderKey(c.sex) === key);
              if (group.length === 0) return null;
              return (
                <div key={key} className="space-y-1">
                  <div className="text-sm font-semibold">{genderGroupLabel(key)}</div>
                  <ul className="space-y-1">
                    {group.slice(0, TOP_N).map((row, i) => renderRow(row, i))}
                  </ul>
                </div>
              );
            })
          ) : (
            <ul className="space-y-1">
              {ranked.slice(0, TOP_N).map((row, i) => renderRow(row, i))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
