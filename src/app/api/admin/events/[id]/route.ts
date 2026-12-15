import { NextRequest, NextResponse } from "next/server";
// One connection pool for the whole app, not one per route.
import { prisma } from "@/lib/prisma";
import { notifyJudgeViews, notifyListChanged } from "@/lib/realtimeNotify";

import { normalizeGenderOrder, normalizeGenders, parseGenderList } from "@/lib/gender";
import { normalizePhasesInput, resolveCurrentPhase, storedPhases } from "@/lib/phases";
import { normalizeRepresentingOrder } from "@/lib/representing";
import { criteriaInScope, normalizeCriteriaScope } from "@/lib/criteriaScope";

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
  const { name, date, status, institutionName, institutionAddress, venue, separateGenders, separateTalent, genderOrder, genders, representingOrder, finalistsCount, hasTwoPhases, phases, tieBreakingStrategy, minScorePercent, eventType, submitByCriteria, submitCriteriaIds } = await req.json();
  const { id } = await params;
  if (!name || !date || !id) {
    return NextResponse.json({ error: "Missing fields" }, { status: 400 });
  }

  // The admin may add, rename, reorder or delete phases here. The current phase
  // must keep pointing at one of the phases that still exist, otherwise the
  // judges would be left on a phase the contest no longer has.
  const phaseList = phases !== undefined ? normalizePhasesInput(phases) : null;
  const existing = await prisma.event.findUnique({ where: { id: Number(id) } });

  // A change to the ticked criteria list reopens the judges' work on it.
  // Without this, a criteria a judge already closed stayed closed after the
  // admin ticked it back in, so it never appeared on their sheet again.
  const nextScope = submitCriteriaIds !== undefined ? normalizeCriteriaScope(submitCriteriaIds) : undefined;
  const scopeChanged =
    nextScope !== undefined &&
    JSON.stringify(existing?.submitCriteriaIds ?? null) !== JSON.stringify(nextScope);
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
      ...(submitByCriteria !== undefined && { submitByCriteria: submitByCriteria === true }),
      // Which criteria the judge's sheet shows in one-at-a-time mode.
      ...(submitCriteriaIds !== undefined && {
        submitCriteriaIds: normalizeCriteriaScope(submitCriteriaIds),
      }),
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

  // The admin just changed which criteria the judges work on: lift the "already
  // submitted" mark from the criteria that are now ticked, so those sheets open
  // on them again. The scores the judges typed are kept - only the lock goes.
  if (scopeChanged) {
    const eventCriteria = await prisma.criteria.findMany({
      where: { eventId: Number(id), phase: event.currentPhase },
      select: { id: true, parentId: true },
    });
    const subIdsByMain = new Map<number, number[]>();
    eventCriteria.forEach(row => {
      if (row.parentId == null) return;
      const list = subIdsByMain.get(row.parentId) ?? [];
      list.push(row.id);
      subIdsByMain.set(row.parentId, list);
    });
    const reopenedMainIds = eventCriteria
      .filter(row => row.parentId == null)
      .filter(row => criteriaInScope(row.id, subIdsByMain.get(row.id) ?? [], nextScope))
      .map(row => row.id);
    if (reopenedMainIds.length) {
      await prisma.criteriaSubmission.deleteMany({
        where: {
          eventId: Number(id),
          phase: event.currentPhase,
          criteriaId: { in: reopenedMainIds },
        },
      });
    }
  }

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