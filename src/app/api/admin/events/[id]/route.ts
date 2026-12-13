import { NextRequest, NextResponse } from "next/server";
// One connection pool for the whole app, not one per route.
import { prisma } from "@/lib/prisma";
import { notifyJudgeViews, notifyListChanged } from "@/lib/realtimeNotify";

import { normalizeGenderOrder, normalizeGenders, parseGenderList } from "@/lib/gender";
import { normalizePhasesInput, resolveCurrentPhase, storedPhases } from "@/lib/phases";
import { normalizeRepresentingOrder } from "@/lib/representing";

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
  const { name, date, status, institutionName, institutionAddress, venue, separateGenders, separateTalent, genderOrder, genders, representingOrder, finalistsCount, hasTwoPhases, phases, tieBreakingStrategy, minScorePercent, eventType } = await req.json();
  const { id } = await params;
  if (!name || !date || !id) {
    return NextResponse.json({ error: "Missing fields" }, { status: 400 });
  }

  // The admin may add, rename, reorder or delete phases here. The current phase
  // must keep pointing at one of the phases that still exist, otherwise the
  // judges would be left on a phase the contest no longer has.
  const phaseList = phases !== undefined ? normalizePhasesInput(phases) : null;
  const existing = await prisma.event.findUnique({ where: { id: Number(id) } });
  const nextCurrentPhase = phaseList
    ? resolveCurrentPhase(phaseList, existing?.currentPhase)
    : undefined;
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
      ...(genders !== undefined && {
        genders: normalizeGenders(genders),
        genderOrder: normalizeGenderOrder(genderOrder ?? parseGenderList(genders).join(","), genders),
      }),
      ...(genders === undefined && genderOrder !== undefined && {
        genderOrder: normalizeGenderOrder(genderOrder, existing?.genders),
      }),
      // The admin's own order for the representing groups. An empty list is
      // saved as null, which means "A to Z".
      ...(representingOrder !== undefined && {
        representingOrder: normalizeRepresentingOrder(representingOrder),
      }),
      ...(finalistsCount !== undefined && { finalistsCount }),
      ...(hasTwoPhases !== undefined && { hasTwoPhases }),
      ...(phaseList && { phases: phaseList }),
      ...(nextCurrentPhase !== undefined && { currentPhase: nextCurrentPhase }),
      ...(tieBreakingStrategy && { tieBreakingStrategy }),
      // 0 is kept as-is: it is the admin's "no minimum score" switch.
      ...(minScorePercent !== undefined && {
        minScorePercent: Math.max(0, Math.min(100, Math.round(Number(minScorePercent) || 0))),
      }),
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

  // Only a phase this event actually has may be switched to
  const eventBefore = await prisma.event.findUnique({ where: { id: Number(id) } });
  if (!eventBefore) {
    return NextResponse.json({ error: "Event not found" }, { status: 404 });
  }
  const allowed = storedPhases(eventBefore).map((phase) => phase.id);
  if (!allowed.includes(currentPhase)) {
    return NextResponse.json(
      { error: "That phase is not part of this event" },
      { status: 400 }
    );
  }
  const event = await prisma.event.update({
    where: { id: Number(id) },
    data: { currentPhase },
  });

  // Every admin and print screen follows the phase switch at once (a print
  // page opened without ?phase= shows the event's current phase). The
  // phase-changed message below still tells the judges which phase it is.
  await notifyJudgeViews(req, id, "event");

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