"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Unlock, CheckCircle2, RotateCcw, Circle } from "lucide-react";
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

type Submission = {
  contestantId: number;
  submittedAt: string;
  contestant?: { number: number; name: string };
};

type SubCriteriaRow = { id: number; name: string };

type CriteriaRow = {
  id: number;
  name: string;
  subCriterias?: SubCriteriaRow[] | null;
};

type CriteriaSubmissionRow = {
  criteriaId: number;
  submittedSubCriteriaIds?: number[] | null;
  criteria?: CriteriaRow | null;
};

interface SubmittedScoresUnlockProps {
  judgeId: number;
  judgeName: string;
  eventId: number;
  phase: string;
  /** Grows whenever scores change elsewhere, so the list refreshes itself. */
  refreshKey?: number;
}

function contestantLabel(submission: Submission) {
  return submission.contestant
    ? `#${submission.contestant.number} ${submission.contestant.name}`
    : `Contestant #${submission.contestantId}`;
}

/** The boxes a judge closed inside one criteria, and the ones still free. */
function boxProgress(row: CriteriaSubmissionRow) {
  const subs = Array.isArray(row.criteria?.subCriterias) ? row.criteria!.subCriterias! : [];
  const closedRaw = row.submittedSubCriteriaIds;
  // A null list is an older row: the whole criteria was closed at once.
  const closedIds = Array.isArray(closedRaw)
    ? closedRaw.map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0)
    : null;
  if (!subs.length) {
    return { subs: [] as SubCriteriaRow[], closed: new Set<number>(), open: [] as SubCriteriaRow[], whole: closedIds === null };
  }
  const closed = new Set(
    closedIds === null ? subs.map((s) => s.id) : closedIds.filter((id) => subs.some((s) => s.id === id))
  );
  return {
    subs,
    closed,
    open: subs.filter((s) => !closed.has(s.id)),
    whole: closedIds === null,
  };
}

/**
 * Two things in one place, because judges work in two ways:
 *
 *  - A judge who submits row by row closes contestants one at a time, so those
 *    are listed with Unlock and Reset.
 *  - A judge who uses "Submit Criteria" closes boxes instead: no contestant is
 *    ever marked submitted, so the old "has not submitted any contestant yet"
 *    line was simply wrong for them. Their closed boxes are listed per criteria
 *    with what is left, so the admin can see progress at a glance.
 */
export function SubmittedScoresUnlock({
  judgeId,
  judgeName,
  eventId,
  phase,
  refreshKey = 0,
}: SubmittedScoresUnlockProps) {
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [criteria, setCriteria] = useState<CriteriaSubmissionRow[]>([]);
  const [loading, setLoading] = useState(true);
  // True once a first load finished, so later refreshes stay silent and the
  // list keeps its place instead of flashing a "checking" line.
  const [loadedOnce, setLoadedOnce] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  // The contestant waiting in the "clear these scores?" dialog.
  const [resetTarget, setResetTarget] = useState<Submission | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!loadedOnce) setLoading(true);
      try {
        const [subsRes, criteriaRes] = await Promise.all([
          fetch(
            getApiUrl(
              `/api/admin/score-submissions?judgeId=${judgeId}&eventId=${eventId}&phase=${phase}`
            )
          ),
          fetch(
            getApiUrl(
              `/api/admin/criteria-submissions?judgeId=${judgeId}&eventId=${eventId}&phase=${phase}`
            )
          ),
        ]);
        const subsData = subsRes.ok ? await subsRes.json() : [];
        const criteriaData = criteriaRes.ok ? await criteriaRes.json() : [];
        if (cancelled) return;
        setSubmissions(Array.isArray(subsData) ? subsData : []);
        setCriteria(Array.isArray(criteriaData) ? criteriaData : []);
      } catch {
        if (!cancelled && !loadedOnce) {
          setSubmissions([]);
          setCriteria([]);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
          setLoadedOnce(true);
        }
      }
    }
    load();
    return () => {
      cancelled = true;
    };
    // loadedOnce only picks the loading style, so it stays out of the deps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [judgeId, eventId, phase, refreshKey]);

  const unlock = async (submission: Submission) => {
    setBusyId(submission.contestantId);
    try {
      const res = await fetch(
        getApiUrl(
          `/api/admin/score-submissions?judgeId=${judgeId}&eventId=${eventId}&contestantId=${submission.contestantId}&phase=${phase}`
        ),
        { method: "DELETE" }
      );
      if (!res.ok) {
        toast.error("Could not unlock that contestant.", { position: "bottom-center" });
        return;
      }
      // Remove the row right away; the judge screen reopens by itself and tells
      // the judge which contestant it was, so no extra message is shown here.
      setSubmissions(prev => prev.filter(s => s.contestantId !== submission.contestantId));
    } finally {
      setBusyId(null);
    }
  };

  // Wipes that one contestant's numbers and reopens the row for the judge.
  const resetScores = async (submission: Submission) => {
    setBusyId(submission.contestantId);
    try {
      const res = await fetch(getApiUrl("/api/admin/reset-contestant-scores"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          judgeId,
          eventId,
          contestantId: submission.contestantId,
          phase,
        }),
      });
      if (!res.ok) {
        toast.error("Could not clear that contestant's scores.", {
          position: "bottom-center",
        });
        return;
      }
      setSubmissions(prev => prev.filter(s => s.contestantId !== submission.contestantId));
      toast.success(
        `Scores cleared and ${contestantLabel(submission)} is open again for ${judgeName}.`,
        { position: "bottom-center" }
      );
    } finally {
      setBusyId(null);
      setResetTarget(null);
    }
  };

  if (loading) {
    return <div className="text-sm text-muted-foreground py-3">Checking submitted scores...</div>;
  }

  // Nothing at all: no contestant closed and no box closed. Say that plainly
  // instead of blaming the judge for one particular way of submitting.
  if (!submissions.length && !criteria.length) {
    return (
      <div className="space-y-1 text-sm text-muted-foreground py-3">
        <p>Nothing submitted yet for this round.</p>
        <p className="text-xs">
          Every contestant row and every criteria box is still open for {judgeName}.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {criteria.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-medium">Sub-criteria submitted</p>
          <p className="text-xs text-muted-foreground">
            Boxes {judgeName} closed by submitting a criteria. Open boxes are still free to score.
            Use Finished criteria above to unlock or clear a whole criteria.
          </p>
          <ul className="space-y-1">
            {criteria.map((row) => {
              const progress = boxProgress(row);
              const name = row.criteria?.name || `Criteria #${row.criteriaId}`;
              const fullyClosed = progress.subs.length > 0 && progress.open.length === 0;
              return (
                <li key={row.criteriaId} className="rounded border p-2 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-2 text-sm">
                      <CheckCircle2
                        className={`w-4 h-4 shrink-0 ${fullyClosed ? "text-green-600" : "text-muted-foreground"}`}
                      />
                      <span className="truncate">{name}</span>
                    </span>
                    <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                      {progress.subs.length === 0
                        ? progress.whole
                          ? "whole criteria"
                          : "no boxes"
                        : fullyClosed
                          ? `${progress.subs.length} of ${progress.subs.length} submitted`
                          : `${progress.closed.size} of ${progress.subs.length} submitted`}
                    </span>
                  </div>
                  {progress.subs.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {progress.subs.map((sub) => {
                        const isClosed = progress.closed.has(sub.id);
                        return (
                          <span
                            key={sub.id}
                            className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] ${
                              isClosed
                                ? "bg-muted text-muted-foreground line-through"
                                : "border-dashed"
                            }`}
                            title={isClosed ? "Submitted and locked" : "Still open to score"}
                          >
                            {isClosed ? (
                              <CheckCircle2 className="w-3 h-3" />
                            ) : (
                              <Circle className="w-3 h-3" />
                            )}
                            {sub.name}
                          </span>
                        );
                      })}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {submissions.length > 0 && (
        <div className={criteria.length > 0 ? "space-y-2 border-t pt-3" : "space-y-2"}>
          <p className="text-sm text-muted-foreground">
            Submitted scores are locked. Unlock one to let {judgeName} edit that contestant again, or
            clear one to wipe their scores and start over.
          </p>
          <ul className="space-y-1">
            {submissions.map((submission) => (
              <li
                key={submission.contestantId}
                className="flex flex-wrap items-center justify-between gap-2 rounded border p-2"
              >
                <span className="flex items-center gap-2 text-sm">
                  <CheckCircle2 className="w-4 h-4 text-green-600 shrink-0" />
                  {contestantLabel(submission)}
                </span>
                <span className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 px-2 text-xs"
                    disabled={busyId === submission.contestantId}
                    onClick={() => void unlock(submission)}
                  >
                    <Unlock className="w-3.5 h-3.5 mr-1" />
                    {busyId === submission.contestantId ? "Working..." : "Unlock"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 px-2 text-xs text-destructive hover:text-destructive"
                    disabled={busyId === submission.contestantId}
                    onClick={() => setResetTarget(submission)}
                  >
                    <RotateCcw className="w-3.5 h-3.5 mr-1" />
                    Reset
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <AlertDialog
        open={resetTarget !== null}
        onOpenChange={(open) => {
          if (!open) setResetTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clear these scores?</AlertDialogTitle>
            <AlertDialogDescription>
              This deletes every score {judgeName} entered for{" "}
              {resetTarget ? contestantLabel(resetTarget) : "this contestant"} in this round, and
              reopens that row so it can be scored again. Other contestants are not affected.
              This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busyId !== null}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={busyId !== null}
              onClick={() => {
                if (resetTarget) void resetScores(resetTarget);
              }}
            >
              {busyId !== null ? "Clearing..." : "Yes, clear scores"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
