"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { CheckCircle2, ChevronDown, ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { minScoreFor } from "@/lib/scoreLimits";

type Sub = {
  id: number;
  name: string;
  weight: number;
  autoAssignToAllContestants?: boolean;
};

export type SubmitMain = {
  id: number;
  name: string;
  subCriterias: Sub[];
};

type Contestant = { id: number; number: number; name: string };

type Payload = { contestantId: number; subCriteriaId: number; value: number }[];

interface CriteriaSubmitDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mainGroups: SubmitMain[];
  /** Criteria this judge already closed; they are listed but not selectable. */
  doneIds: Set<number>;
  contestants: Contestant[];
  scores: Record<string, string>;
  minScorePercent?: number;
  /** Boxes the judge is not asked to fill (auto ones, admin-encoded ones). */
  skipSubIds: Set<number>;
  busy: boolean;
  onSubmit: (payload: Payload, mainIds: number[]) => void;
}

/**
 * Lets a judge submit any criteria they want, including only a few of its
 * sub-criteria - the edge case in a pageant where two or three boxes of one
 * criteria are scored together.
 *
 * Nothing is saved until the judge presses Submit. Only the ticked boxes are
 * sent, so submitting one sub-criteria never touches the rest of that criteria.
 */
export function CriteriaSubmitDialog({
  open,
  onOpenChange,
  mainGroups,
  doneIds,
  contestants,
  scores,
  minScorePercent,
  skipSubIds,
  busy,
  onSubmit,
}: CriteriaSubmitDialogProps) {
  const [ticked, setTicked] = useState<number[]>([]);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());

  // A criteria is open to submit only while something in it can still be filled.
  const openMains = useMemo(
    () =>
      mainGroups
        .filter(main => !doneIds.has(main.id))
        .map(main => ({
          ...main,
          subCriterias: main.subCriterias.filter(
            sub => !sub.autoAssignToAllContestants && !skipSubIds.has(sub.id)
          ),
        }))
        .filter(main => main.subCriterias.length > 0),
    [mainGroups, doneIds, skipSubIds]
  );

  const toggleSub = (subId: number) =>
    setTicked(prev => (prev.includes(subId) ? prev.filter(id => id !== subId) : [...prev, subId]));

  const toggleExpanded = (mainId: number) =>
    setExpanded(prev => {
      const next = new Set(prev);
      if (next.has(mainId)) next.delete(mainId);
      else next.add(mainId);
      return next;
    });

  const tickWholeMain = (main: SubmitMain) => {
    const ids = main.subCriterias.map(sub => sub.id);
    const allTicked = ids.every(id => ticked.includes(id));
    setTicked(prev =>
      allTicked
        ? prev.filter(id => !ids.includes(id))
        : [...new Set([...prev, ...ids])]
    );
  };

  const collect = (): Payload | null => {
    if (!ticked.length) {
      toast.error("Tick at least one sub-criteria to submit.", { position: "bottom-center" });
      return null;
    }
    if (!contestants.length) {
      toast.error("There are no contestants on your sheet.", { position: "bottom-center" });
      return null;
    }
    // The weight of each ticked box, so the minimum can be checked here too.
    const subById = new Map<number, Sub>();
    openMains.forEach(main => main.subCriterias.forEach(sub => subById.set(sub.id, sub)));

    const payload: Payload = [];
    const missing: string[] = [];
    const tooLow: string[] = [];
    contestants.forEach(contestant => {
      ticked.forEach(subId => {
        const sub = subById.get(subId);
        if (!sub) return;
        const raw = scores[`${contestant.id}_${subId}`];
        const num = raw === undefined || raw === "" ? NaN : parseFloat(raw);
        if (isNaN(num)) {
          missing.push(`#${contestant.number} ${sub.name}`);
          return;
        }
        const min = minScoreFor(sub.weight, minScorePercent);
        if (num < min) {
          tooLow.push(`#${contestant.number} ${sub.name} (min ${min.toFixed(2)})`);
          return;
        }
        payload.push({ contestantId: contestant.id, subCriteriaId: subId, value: num });
      });
    });
    if (missing.length) {
      toast.error(
        `Fill in every score first: ${missing.slice(0, 4).join(", ")}${
          missing.length > 4 ? ` and ${missing.length - 4} more` : ""
        }`,
        { position: "bottom-center" }
      );
      return null;
    }
    if (tooLow.length) {
      toast.error(`Below the minimum: ${tooLow.slice(0, 4).join(", ")}`, { position: "bottom-center" });
      return null;
    }
    if (!payload.length) {
      toast.error("There is nothing to submit.", { position: "bottom-center" });
      return null;
    }
    return payload;
  };

  const handleSubmit = () => {
    const payload = collect();
    if (!payload) return;
    // The main criteria the ticked boxes belong to. The server locks those.
    const mainIds = openMains
      .filter(main => main.subCriterias.some(sub => ticked.includes(sub.id)))
      .map(main => main.id);
    onSubmit(payload, mainIds);
  };

  const subName = (subId: number) => {
    for (const main of openMains) {
      const found = main.subCriterias.find(sub => sub.id === subId);
      if (found) return `${main.name} - ${found.name}`;
    }
    return "";
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-full max-w-lg max-h-[85vh] flex flex-col">
        <DialogHeader className="flex-shrink-0">
          <DialogTitle>Submit Score</DialogTitle>
          <DialogDescription>
            Tick the criteria or sub-criteria to submit. Only what you tick is saved and locked;
            everything else stays open.
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 min-h-0 overflow-y-auto space-y-2 pt-1">
          {openMains.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              Every criteria on your sheet is already submitted. Ask the admin to unlock one to
              score it again, or chat the admin from the message box.
            </p>
          ) : (
            openMains.map(main => {
              const ids = main.subCriterias.map(sub => sub.id);
              const allTicked = ids.length > 0 && ids.every(id => ticked.includes(id));
              const isOpen = expanded.has(main.id) || allTicked;
              return (
                <div key={main.id} className="rounded border p-2 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      className="flex items-center gap-1 text-sm font-medium min-w-0"
                      onClick={() => toggleExpanded(main.id)}
                    >
                      {isOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                      <span className="truncate">{main.name}</span>
                    </button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-6 px-1.5 text-[11px]"
                      onClick={() => tickWholeMain(main)}
                    >
                      {allTicked ? "Untick all" : "Tick whole criteria"}
                    </Button>
                  </div>
                  {isOpen && (
                    <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                      {main.subCriterias.map(sub => (
                        <label
                          key={sub.id}
                          className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-sm hover:bg-muted/60"
                        >
                          <input
                            type="checkbox"
                            className="h-4 w-4 shrink-0 accent-primary"
                            checked={ticked.includes(sub.id)}
                            onChange={() => toggleSub(sub.id)}
                          />
                          <span className="min-w-0 truncate">{sub.name}</span>
                          <span className="text-[11px] text-muted-foreground">({sub.weight}%)</span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {ticked.length > 0 && (
          <p className="flex-shrink-0 text-xs text-muted-foreground">
            <CheckCircle2 className="mr-1 inline h-3.5 w-3.5 text-green-600" />
            {ticked.length} box{ticked.length === 1 ? "" : "es"} ticked:{" "}
            {ticked.map(subName).join(", ")}
          </p>
        )}

        <div className="flex flex-shrink-0 flex-col gap-2 pt-1 sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy} className="w-full sm:w-auto">
            Cancel
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={busy || ticked.length === 0}
            className="w-full sm:w-auto"
          >
            {busy ? "Submitting..." : "Submit ticked"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
