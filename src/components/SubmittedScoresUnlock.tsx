"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Unlock, CheckCircle2 } from "lucide-react";
import { getApiUrl } from "@/lib/api";
import { toast } from "sonner";

type Submission = {
  contestantId: number;
  submittedAt: string;
  contestant?: { number: number; name: string };
};

interface SubmittedScoresUnlockProps {
  judgeId: number;
  judgeName: string;
  eventId: number;
  phase: string;
  /** Grows whenever scores change elsewhere, so the list refreshes itself. */
  refreshKey?: number;
}

/**
 * Shows the contestants a judge already submitted for one phase, each with an
 * Unlock button. Unlocking reopens that one contestant for the judge; the scores
 * themselves are kept, so nothing is lost.
 */
export function SubmittedScoresUnlock({
  judgeId,
  judgeName,
  eventId,
  phase,
  refreshKey = 0,
}: SubmittedScoresUnlockProps) {
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [loading, setLoading] = useState(true);
  // True once a first load finished, so later refreshes stay silent and the
  // list keeps its place instead of flashing a "checking" line.
  const [loadedOnce, setLoadedOnce] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!loadedOnce) setLoading(true);
      try {
        const res = await fetch(
          getApiUrl(
            `/api/admin/score-submissions?judgeId=${judgeId}&eventId=${eventId}&phase=${phase}`
          )
        );
        if (!res.ok) throw new Error("failed");
        const data = await res.json();
        if (!cancelled && Array.isArray(data)) setSubmissions(data);
      } catch {
        if (!cancelled && !loadedOnce) setSubmissions([]);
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
    // loadedOnce is read only to pick the loading style, so it stays out of the deps.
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
      // Remove the row right away; the judge screen reopens by itself.
      setSubmissions(prev => prev.filter(s => s.contestantId !== submission.contestantId));
      const label = submission.contestant
        ? `#${submission.contestant.number} ${submission.contestant.name}`
        : "Contestant";
      toast.success(`${label} is open again for ${judgeName}.`, {
        position: "bottom-center",
      });
    } finally {
      setBusyId(null);
    }
  };

  if (loading) {
    return <div className="text-sm text-muted-foreground py-3">Checking submitted scores...</div>;
  }

  if (!submissions.length) {
    return (
      <div className="text-sm text-muted-foreground py-3">
        {judgeName} has not submitted any contestant yet for this round.
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground">
        Submitted scores are locked. Unlock one to let {judgeName} edit that contestant again.
      </p>
      <ul className="space-y-1">
        {submissions.map((submission) => (
          <li
            key={submission.contestantId}
            className="flex items-center justify-between gap-2 rounded border p-2"
          >
            <span className="flex items-center gap-2 text-sm">
              <CheckCircle2 className="w-4 h-4 text-green-600 shrink-0" />
              {submission.contestant
                ? `#${submission.contestant.number} ${submission.contestant.name}`
                : `Contestant #${submission.contestantId}`}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 px-2 text-xs"
              disabled={busyId === submission.contestantId}
              onClick={() => void unlock(submission)}
            >
              <Unlock className="w-3.5 h-3.5 mr-1" />
              {busyId === submission.contestantId ? "Unlocking..." : "Unlock"}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
