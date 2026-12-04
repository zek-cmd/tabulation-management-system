import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { Phase } from "@prisma/client";
import { notifyJudgeViews } from "@/lib/realtimeNotify";

// Tells one judge's screen to empty a single contestant's boxes right away,
// without refreshing the page and without touching any other contestant.
async function notifyContestantReset(
  req: NextRequest,
  eventId: number,
  judgeId: number,
  contestantId: number,
  phase: string
) {
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host");
  const proto =
    req.headers.get("x-forwarded-proto") || (req.url.startsWith("https:") ? "https" : "http");
  const origin = host ? `${proto}://${host}` : `http://localhost:${process.env.PORT || 3000}`;
  const basePath = (process.env.NEXT_PUBLIC_BASE_PATH || "").replace(/\/+$/, "");
  const url = `${origin}${basePath}/api/emit-contestant-reset/${eventId}/${judgeId}/${contestantId}/${phase}`;
  try {
    await fetch(url);
  } catch (error) {
    // A failed notification must never undo the reset that already happened.
    console.error("Failed to notify contestant reset:", error);
  }
}

// POST: clear ONE contestant's scores for ONE judge in one phase, and reopen
// that row so the judge can fill it in again from scratch.
// Other contestants, other judges and other phases are left exactly as they are.
export async function POST(req: NextRequest) {
  let body: {
    judgeId?: number | string;
    eventId?: number | string;
    contestantId?: number | string;
    phase?: string;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const judgeId = Number(body.judgeId);
  const eventId = Number(body.eventId);
  const contestantId = Number(body.contestantId);
  const phase = (body.phase || "PRELIMINARY") as Phase;

  if (!judgeId || !eventId || !contestantId) {
    return NextResponse.json(
      { error: "Missing judgeId, eventId or contestantId" },
      { status: 400 }
    );
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      // Only this judge's numbers for this one contestant, in this phase.
      const cleared = await tx.score.deleteMany({
        where: { judgeId, eventId, contestantId, phase },
      });
      // The row is no longer submitted, so it opens again for the judge.
      await tx.scoreSubmission.deleteMany({
        where: { judgeId, eventId, contestantId, phase },
      });
      return cleared.count;
    });

    // Refresh the admin screens and empty that row on the judge's screen live.
    await notifyJudgeViews(req, eventId, "scores");
    await notifyContestantReset(req, eventId, judgeId, contestantId, phase);

    return NextResponse.json({ success: true, cleared: result });
  } catch (error) {
    console.error("Failed to reset contestant scores:", error);
    return NextResponse.json({ error: "Failed to reset scores" }, { status: 500 });
  }
}
