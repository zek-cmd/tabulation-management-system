import { NextRequest, NextResponse } from "next/server";
import { PrismaClient } from "@prisma/client";
import { notifyJudgeViews, notifyListChanged } from "@/lib/realtimeNotify";

import { normalizeOvertimeRuleInput } from "@/lib/lateDeduction";
import { normalizeGenderOrder } from "@/lib/gender";

const prisma = new PrismaClient();

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!id) {
    return NextResponse.json({ error: "Missing id" }, { status: 400 });
  }
  const event = await prisma.event.findUnique({ where: { id: Number(id) } });
  if (!event) {
    return NextResponse.json({ error: "Event not found" }, { status: 404 });
  }
  return NextResponse.json(event);
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { name, date, status, institutionName, institutionAddress, venue, separateGenders, separateTalent, genderOrder, finalistsCount, hasTwoPhases, tieBreakingStrategy, minScorePercent, eventType, timeLimitSeconds, penaltyBlockSeconds, penaltyPointsPerBlock, penaltyRoundUp } = await req.json();
  const { id } = await params;
  if (!name || !date || !id) {
    return NextResponse.json({ error: "Missing fields" }, { status: 400 });
  }
  const event = await prisma.event.update({
    where: { id: Number(id) },
    data: {
      name,
      date: new Date(date),
      institutionName,
      institutionAddress,
      venue,
      ...(status && { status }),
      ...(eventType && { eventType }),
      ...(separateGenders !== undefined && { separateGenders }),
      ...(separateTalent !== undefined && { separateTalent }),
      ...(genderOrder !== undefined && { genderOrder: normalizeGenderOrder(genderOrder) }),
      ...(finalistsCount !== undefined && { finalistsCount }),
      ...(hasTwoPhases !== undefined && { hasTwoPhases }),
      ...(tieBreakingStrategy && { tieBreakingStrategy }),
      ...(minScorePercent !== undefined && {
        minScorePercent: Math.max(1, Math.min(100, Number(minScorePercent) || 70)),
      }),
      // Only touch the over-time rule when the form actually sent it, so the
      // quick status switch on the dashboard cannot reset it.
      ...(timeLimitSeconds !== undefined || penaltyBlockSeconds !== undefined || penaltyPointsPerBlock !== undefined || penaltyRoundUp !== undefined
        ? normalizeOvertimeRuleInput({ timeLimitSeconds, penaltyBlockSeconds, penaltyPointsPerBlock, penaltyRoundUp })
        : {})
    },
  });

  // A changed event setting (such as the minimum score percentage) must reach
  // the judges already sitting on their scoring screens.
  await notifyJudgeViews(req, event.id, "event");

  // A rename, or switching the event ACTIVE/INACTIVE, changes what the judge's
  // "Select Event" screen shows: an inactive event must disappear from it right
  // away, without the judge reloading the page.
  await notifyListChanged(req, "events", event.id);

  return NextResponse.json(event);
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { currentPhase } = await req.json();
  const { id } = await params;
  if (!id || !currentPhase) {
    return NextResponse.json({ error: "Missing fields" }, { status: 400 });
  }
  const event = await prisma.event.update({
    where: { id: Number(id) },
    data: { currentPhase },
  });

  // Emit phase change event to all judges in this event
  try {
    console.log(`Making HTTP request to emit phase change: /api/emit-phase-change/${id}/${currentPhase}`);
    // Call the server's phase change endpoint with base path
    const response = await fetch(`http://localhost:${process.env.PORT || 3000}/tabulation/api/emit-phase-change/${id}/${currentPhase}`, {
      method: 'POST'
    });
    console.log(`Phase change HTTP response:`, response.status);
  } catch (error) {
    console.error('Failed to emit phase change:', error);
  }

  return NextResponse.json(event);
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!id) {
    return NextResponse.json({ error: "Missing id" }, { status: 400 });
  }
  await prisma.event.delete({ where: { id: Number(id) } });

  // The event is gone: clear it from every judge's "Select Event" screen, and
  // tell the judges who were scoring inside it that the room no longer exists.
  await notifyJudgeViews(req, id, "event");
  await notifyListChanged(req, "events", null, id);

  return NextResponse.json({ success: true });
}