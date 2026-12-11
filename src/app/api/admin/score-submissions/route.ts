import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { notifyContestantUnlocked, notifyJudgeViews } from "@/lib/realtimeNotify";

// GET: which contestants a judge already submitted for one phase of an event.
// The admin screen reads this to show which rows are locked.
export async function GET(req: NextRequest) {
  const judgeId = req.nextUrl.searchParams.get("judgeId");
  const eventId = req.nextUrl.searchParams.get("eventId");
  const phase = req.nextUrl.searchParams.get("phase") || "PRELIMINARY";
  if (!judgeId || !eventId) {
    return NextResponse.json({ error: "Missing judgeId or eventId" }, { status: 400 });
  }
  const submissions = await prisma.scoreSubmission.findMany({
    where: {
      judgeId: Number(judgeId),
      eventId: Number(eventId),
      phase: phase,
    },
    select: {
      contestantId: true,
      submittedAt: true,
      contestant: { select: { number: true, name: true } },
    },
  });
  return NextResponse.json(submissions);
}

// DELETE: reopen ONE contestant for this judge, so the judge can edit that row again.
// The scores themselves are kept - only the submitted (locked) mark is removed.
export async function DELETE(req: NextRequest) {
  const judgeId = req.nextUrl.searchParams.get("judgeId");
  const eventId = req.nextUrl.searchParams.get("eventId");
  const contestantId = req.nextUrl.searchParams.get("contestantId");
  const phase = req.nextUrl.searchParams.get("phase") || "PRELIMINARY";
  if (!judgeId || !eventId || !contestantId) {
    return NextResponse.json(
      { error: "Missing judgeId, eventId or contestantId" },
      { status: 400 }
    );
  }
  try {
    await prisma.scoreSubmission.deleteMany({
      where: {
        judgeId: Number(judgeId),
        eventId: Number(eventId),
        contestantId: Number(contestantId),
        phase: phase,
      },
    });
    // Tell the judge screen to reopen that row without a page refresh, and to
    // let the judge know which contestant is editable again.
    await notifyJudgeViews(req, Number(eventId), "scores");
    await notifyContestantUnlocked(req, Number(eventId), Number(judgeId), Number(contestantId));
    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: "Failed to unlock contestant" }, { status: 500 });
  }
}
