"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Unlock, CheckCircle2, RotateCcw, ChevronDown, ChevronRight } from "lucide-react";
import { getApiUrl } from "@/lib/api";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

type SubCriteria = { id: number; name: string };

type FinishedCriteria = {
  criteriaId: number;
  submittedAt: string;
  reopenedAt?: string | null;
  /** Which boxes this judge closed. A null list means the whole criteria. */
  submittedSubCriteriaIds?: number[] | null;
  criteria?: {
    id: number;
    name: string;
    identifier?: string | null;
    subCriterias?: SubCriteria[] | null;
  } | null;
};

interface FinishedCriteriaUnlockProps {
  judgeId: number;
  judgeName: string;
  eventId: number;
  phase: string;
  /** Grows whenever scores change elsewhere, so the list refreshes itself. */
  refreshKey?: number;
}

function criteriaLabel(row: FinishedCriteria) {
  return row.criteria?.name || `Criteria #${row.criteriaId}`;
}

function subsOf(row: FinishedCriteria): SubCriteria[] {
  const subs = row.criteria?.subCriterias;
  return Array.isArray(subs) ? subs : [];
}

/**
 * Only used on events set up to submit one criteria at a time: lists the
 * criteria this judge already finished, each with two actions.
 *  - Unlock: the judge edits that criteria again, their numbers are kept.
 *  - Clear: that criteria's scores are wiped and it opens again from scratch.
 *
 * Each row can also be opened to tick single sub-criteria. Ticking some means
 * the action touches only those boxes (an edge case: two or three boxes of a
 * criteria that are not between the same main criteria set); ticking none
 * means the whole criteria. Every action touches only that one criteria; the
 * rest of the sheet is safe.
 */
export function FinishedCriteriaUnlock({
  judgeId,
  judgeName,
  eventId,
  phase,
  refreshKey = 0,
}: FinishedCriteriaUnlockProps) {
  const [rows, setRows] = useState<FinishedCriteria[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [clearTarget, setClearTarget] = useState<FinishedCriteria | null>(null);
  // Which rows are opened out to show their sub-criteria ticks
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  // The ticked sub-criteria per finished criteria row
  const [ticked, setTicked] = useState<Record<number, number[]>>({});

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const res = await fetch(
          getApiUrl(
            `/api/admin/criteria-submissions?judgeId=${judgeId}&eventId=${eventId}&phase=${phase}`
          )
        );
        if (!res.ok) throw new Error("failed");
        const data = await res.json();
        if (!cancelled && Array.isArray(data)) setRows(data);
      } catch {
        if (!cancelled) setRows([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [judgeId, eventId, phase, refreshKey]);

  const toggleExpanded = (criteriaId: number) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(criteriaId)) next.delete(criteriaId);
      else next.add(criteriaId);
      return next;
    });

  const toggleSub = (criteriaId: number, subId: number) =>
    setTicked((prev) => {
      const current = prev[criteriaId] ?? [];
      const next = current.includes(subId)
        ? current.filter((id) => id !== subId)
        : [...current, subId];
      return { ...prev, [criteriaId]: next };
    });

  const clearTicks = (criteriaId: number) =>
    setTicked((prev) => ({ ...prev, [criteriaId]: [] }));

  /** Human label for what an action is about to touch. */
  const targetLabel = (row: FinishedCriteria) => {
    const chosen = ticked[row.criteriaId] ?? [];
    if (!chosen.length) return criteriaLabel(row);
    const names = subsOf(row)
      .filter((sub) => chosen.includes(sub.id))
      .map((sub) => sub.name);
    return `${criteriaLabel(row)} (${names.join(", ")})`;
  };

  const unlock = async (row: FinishedCriteria) => {
    const chosen = ticked[row.criteriaId] ?? [];
    setBusyId(row.criteriaId);
    try {
      const query = `/api/admin/criteria-submissions?judgeId=${judgeId}&eventId=${eventId}&criteriaId=${row.criteriaId}&phase=${phase}`;
      const res = await fetch(
        getApiUrl(
          chosen.length ? `${query}&subCriteriaIds=${chosen.join(",")}` : query
        ),
        { method: "DELETE" }
      );
      if (!res.ok) {
        // Say what the server actually refused with, instead of a dead-end
        // "could not unlock" that gives no clue what to do about it.
        let reason = "Could not unlock that criteria.";
        try {
          const body = await res.json();
          if (body?.error) reason = body.error;
        } catch {}
        toast.error(reason, { position: "bottom-center" });
        return;
      }
      // Unlocking part of a criteria opens the whole criteria again, so the
      // row leaves this list either way. The judge's own sheet puts it back on
      // screen for them without the admin changing the event's ticks.
      setRows((prev) => prev.filter((r) => r.criteriaId !== row.criteriaId));
      clearTicks(row.criteriaId);
      toast.success(
        `${targetLabel(row)} is open again for ${judgeName}. It is back on their sheet until they submit it.`,
        { position: "bottom-center" }
      );
    } finally {
      setBusyId(null);
    }
  };

  const clear = async (row: FinishedCriteria) => {
    const chosen = ticked[row.criteriaId] ?? [];
    setBusyId(row.criteriaId);
    try {
      const res = await fetch(getApiUrl("/api/admin/criteria-submissions"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          judgeId,
          eventId,
          criteriaId: row.criteriaId,
          subCriteriaIds: chosen,
          phase,
        }),
      });
      if (!res.ok) {
        let reason = "Could not clear that criteria's scores.";
        try {
          const body = await res.json();
          if (body?.error) reason = body.error;
        } catch {}
        toast.error(reason, { position: "bottom-center" });
        return;
      }
      const data = await res.json();
      setRows((prev) => prev.filter((r) => r.criteriaId !== row.criteriaId));
      clearTicks(row.criteriaId);
      toast.success(
        `${targetLabel(row)} cleared${typeof data?.cleared === "number" ? ` (${data.cleared} score${data.cleared === 1 ? "" : "s"} removed)` : ""} and open again for ${judgeName}.`,
        { position: "bottom-center" }
      );
    } finally {
      setBusyId(null);
      setClearTarget(null);
    }
  };

  if (loading) {
    return <div className="text-sm text-muted-foreground py-3">Checking finished criteria...</div>;
  }

  if (!rows.length) return null;

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">Finished criteria</p>
      <p className="text-xs text-muted-foreground">
        {judgeName} submitted these whole. Unlock one to let them edit it again, or clear one to
        wipe its scores and start that criteria over. Open a row to pick single sub-criteria. An
        unlocked criteria goes back on that judge&apos;s sheet by itself, even if the event does
        not tick it - the event&apos;s own settings are left alone.
      </p>
      <ul className="space-y-1">
        {rows.map((row) => {
          const subs = subsOf(row);
          const chosen = ticked[row.criteriaId] ?? [];
          const isOpen = expanded.has(row.criteriaId);
          const allTicked = subs.length > 0 && chosen.length === subs.length;
          // The boxes this judge already closed, so the admin sees at a glance
          // that a partly submitted criteria still has open boxes left.
          const closedSubs = Array.isArray(row.submittedSubCriteriaIds)
            ? row.submittedSubCriteriaIds
            : null;
          const closedCount = closedSubs ? closedSubs.length : subs.length;
          const partlyClosed = closedSubs !== null && subs.length > 0 && closedSubs.length < subs.length;
          return (
            <li key={row.criteriaId} className="rounded border p-2 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-sm min-w-0">
                  <CheckCircle2 className="w-4 h-4 text-green-600 shrink-0" />
                  <span className="truncate">{criteriaLabel(row)}</span>
                  {chosen.length > 0 && (
                    <span className="shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide">
                      {chosen.length} of {subs.length}
                    </span>
                  )}
                  {subs.length > 0 && (
                    <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                      {partlyClosed
                        ? `${closedCount} of ${subs.length} submitted`
                        : "all submitted"}
                    </span>
                  )}
                </span>
                <span className="flex items-center gap-1">
                  {subs.length > 0 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-xs"
                      aria-expanded={isOpen}
                      onClick={() => toggleExpanded(row.criteriaId)}
                      title="Pick single sub-criteria"
                    >
                      {isOpen ? (
                        <ChevronDown className="w-3.5 h-3.5 mr-1" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5 mr-1" />
                      )}
                      Sub-criteria
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 px-2 text-xs"
                    disabled={busyId === row.criteriaId}
                    onClick={() => void unlock(row)}
                  >
                    <Unlock className="w-3.5 h-3.5 mr-1" />
                    Unlock
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 px-2 text-xs text-destructive hover:text-destructive"
                    disabled={busyId === row.criteriaId}
                    onClick={() => setClearTarget(row)}
                  >
                    <RotateCcw className="w-3.5 h-3.5 mr-1" />
                    Clear
                  </Button>
                </span>
              </div>

              {isOpen && subs.length > 0 && (
                <div className="space-y-1.5 rounded bg-muted/40 p-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-muted-foreground">
                      {chosen.length === 0
                        ? "Nothing ticked - the action covers the whole criteria."
                        : "Only the ticked boxes are affected."}
                    </span>
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-6 px-1.5 text-[11px]"
                        onClick={() =>
                          setTicked((prev) => ({
                            ...prev,
                            [row.criteriaId]: allTicked ? [] : subs.map((s) => s.id),
                          }))
                        }
                      >
                        {allTicked ? "Untick all" : "Tick all"}
                      </Button>
                      {chosen.length > 0 && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-6 px-1.5 text-[11px]"
                          onClick={() => clearTicks(row.criteriaId)}
                        >
                          Whole criteria
                        </Button>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                    {subs.map((sub) => (
                      <label
                        key={sub.id}
                        className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-sm hover:bg-background"
                      >
                        <input
                          type="checkbox"
                          className="h-4 w-4 shrink-0 accent-primary"
                          checked={chosen.includes(sub.id)}
                          onChange={() => toggleSub(row.criteriaId, sub.id)}
                        />
                        <span className="min-w-0 truncate">{sub.name}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <AlertDialog
        open={clearTarget !== null}
        onOpenChange={(open) => {
          if (!open) setClearTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clear these scores?</AlertDialogTitle>
            <AlertDialogDescription>
              This deletes every score {judgeName} entered for{" "}
              {clearTarget ? targetLabel(clearTarget) : "this criteria"} in this round, and opens
              it again so it can be scored from scratch. Anything not named here is not affected.
              This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busyId !== null}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={busyId !== null}
              className="bg-destructive text-white hover:bg-destructive/90 dark:bg-destructive/80"
              onClick={(e) => {
                e.preventDefault();
                if (clearTarget) void clear(clearTarget);
              }}
            >
              {busyId !== null ? "Clearing..." : "Yes, clear these"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
