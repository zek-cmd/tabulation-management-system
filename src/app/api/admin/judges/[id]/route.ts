import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { notifyJudgeViews, notifyListChanged } from "@/lib/realtimeNotify";
import { withPhaseLock } from "@/lib/judgeLocks";

type RouteParams = Promise<{ id: string }>;

// GET judge by ID
export async function GET(req: NextRequest, { params }: { params: RouteParams }) {
  const { id } = await params;
  const judgeId = Number(id);
  try {
    const judge = await prisma.judge.findUnique({ where: { id: judgeId } });
    if (!judge) {
      return NextResponse.json({ error: "Judge not found" }, { status: 404 });
    }
    return NextResponse.json(judge);
  } catch {
    return NextResponse.json({ error: "Failed to fetch judge" }, { status: 500 });
  }
}

// Update judge by ID
export async function PUT(req: NextRequest, { params }: { params: RouteParams }) {
  const { id } = await params;
  const judgeId = Number(id);
  const { number, name } = await req.json();
  if (!number || !name) {
    return NextResponse.json({ error: "Missing fields" }, { status: 400 });
  }
  try {
    const judge = await prisma.judge.update({
      where: { id: judgeId },
      data: { number: Number(number), name },
    });
    // Emit real-time update for name/number changes so judges see the new label
    await notifyJudgeViews(req, judge.eventId, "judges");
    await notifyListChanged(req, "judges", judge.eventId);

    return NextResponse.json(judge);
  } catch {
    return NextResponse.json({ error: "Failed to update judge" }, { status: 500 });
  }
}

// DELETE judge by ID
export async function DELETE(req: NextRequest, { params }: { params: RouteParams }) {
  const { id } = await params;
  const judgeId = Number(id);
  try {
    const judge = await prisma.judge.findUnique({ where: { id: judgeId } });
    await prisma.judge.delete({ where: { id: judgeId } });
    if (judge) {
      await notifyJudgeViews(req, judge.eventId, "judges");
      // Drop the deleted judge from every "Select Judge" screen right away.
      await notifyListChanged(req, "judges", judge.eventId, judgeId);
    }
    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: "Failed to delete judge" }, { status: 500 });
  }
}

// PATCH judge by ID (for partial updates like locking)
export async function PATCH(req: NextRequest, { params }: { params: RouteParams }) {
  const { id } = await params;
  const judgeId = Number(id);
  const updates = await req.json();

  // Closing or opening one phase is sent as { phase, locked } and stored in the
  // judge's per-phase record, so the phases the admin wrote all work the same.
  const targetPhase: string | undefined = updates.phase;
  const targetLocked: boolean | undefined = updates.locked;

  if (targetPhase !== undefined && targetLocked !== undefined) {
    try {
      const before = await prisma.judge.findUnique({ where: { id: judgeId } });
      if (!before) {
        return NextResponse.json({ error: "Judge not found" }, { status: 404 });
      }

      const map = withPhaseLock(before, targetPhase, targetLocked);
      const judge = await prisma.judge.update({
        where: { id: judgeId },
        data: { lockedPhases: map },
      });

      if (targetLocked === false) {
        await notifyJudgeViews(req, judge.eventId, "scores");
      }

      console.log(`Making HTTP request to emit judge lock change: /api/emit-judge-lock-change/${judge.eventId}/${judgeId}/${targetPhase}/${targetLocked}`);
      fetch(`http://localhost:${process.env.PORT || 3000}/tabulation/api/emit-judge-lock-change/${judge.eventId}/${judgeId}/${targetPhase}/${targetLocked}`)
        .catch(err => console.error('Failed to emit judge lock change:', err));

      return NextResponse.json(judge);
    } catch {
      return NextResponse.json({ error: "Failed to update judge" }, { status: 500 });
    }
  }

  try {
    const judge = await prisma.judge.update({
      where: { id: judgeId },
      data: updates,
    });

    // Changing this judge's lock only opens or closes their sheet. Contestants they
    // already submitted stay locked, one by one: reopening a single row is done from
    // Raw Scores with that contestant's own Unlock button, so no other contestant
    // is touched. Deleting every submission here used to reopen the whole phase.
    if (updates.lockedPreliminary === false || updates.lockedFinal === false) {
      await notifyJudgeViews(req, judge.eventId, "scores");
    }

    // Emit real-time update for lock changes
    if (updates.lockedPreliminary !== undefined || updates.lockedFinal !== undefined) {
      // Get the judge with event info
      const judgeWithEvent = await prisma.judge.findUnique({
        where: { id: judgeId },
        include: { event: true }
      });

      if (judgeWithEvent?.event) {
        const eventId = judgeWithEvent.event.id;
        const phase = updates.lockedPreliminary !== undefined ? 'PRELIMINARY' : 'FINAL';
        const locked = updates.lockedPreliminary !== undefined ? updates.lockedPreliminary : updates.lockedFinal;

        // Emit the lock change to all judges in the event
        console.log(`Making HTTP request to emit judge lock change: /api/emit-judge-lock-change/${eventId}/${judgeId}/${phase}/${locked}`);
        fetch(`http://localhost:${process.env.PORT || 3000}/tabulation/api/emit-judge-lock-change/${eventId}/${judgeId}/${phase}/${locked}`)
          .catch(err => console.error('Failed to emit judge lock change:', err));
      }
    }

    return NextResponse.json(judge);
  } catch {
    return NextResponse.json({ error: "Failed to update judge" }, { status: 500 });
  }
}