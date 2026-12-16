import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { notifyJudgeViews } from "@/lib/realtimeNotify";

/**
 * The ticked boxes an award is judged on, cleaned from what the form sends.
 * A tick is "12" for the whole criteria 12, or "12:5" for its sub-criteria 5.
 * Anything malformed is dropped, so a stray value cannot break the save.
 */
function readTicks(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  for (const item of raw) {
    const tick = String(item).trim();
    if (/^(\d+)(:\d+)?$/.test(tick)) seen.add(tick);
  }
  return [...seen];
}

// Special awards of one event, each with the contestants who qualified for it.
// The row shape is the one src/lib/specialAwards.ts expects:
// { id, name, percentage, phase, contestantIds }
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const eventIdParam = searchParams.get("eventId");
  const phaseParam = searchParams.get("phase");

  const eventId = eventIdParam ? Number(eventIdParam) : NaN;
  if (!Number.isFinite(eventId) || eventId <= 0) {
    return NextResponse.json({ error: "A valid eventId is required" }, { status: 400 });
  }

  const awards = await prisma.specialAward.findMany({
    where: {
      eventId,
      ...(phaseParam ? { phase: phaseParam } : {}),
    },
    orderBy: { id: "asc" },
    include: {
      winners: { select: { contestantId: true } },
    },
  });

  return NextResponse.json(
    awards.map((award) => ({
      id: award.id,
      name: award.name,
      percentage: award.percentage,
      phase: award.phase,
      contestantIds: award.winners.map((winner) => winner.contestantId),
      bonusPoints: award.bonusPoints,
      criteriaId: award.criteriaId,
      subCriteriaId: award.subCriteriaId,
      criteriaTicks: award.criteriaTicks,
    })),
  );
}

// Adds an award. The name, the percentage and one or more qualifying
// contestants are all required, so an award the admin creates is usable at once.
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const eventId = Number(body?.eventId);
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const percentage = Number(body?.percentage);
  const phase = typeof body?.phase === "string" && body.phase ? body.phase : "PRELIMINARY";
  // Optional: extra points, and the criteria the award was judged on.
  const bonusRaw = Number(body?.bonusPoints);
  const bonusPoints = Number.isFinite(bonusRaw) && bonusRaw > 0 ? bonusRaw : 0;
  const criteriaId = Number.isFinite(Number(body?.criteriaId)) && Number(body?.criteriaId) > 0
    ? Number(body.criteriaId)
    : null;
  const subCriteriaId = Number.isFinite(Number(body?.subCriteriaId)) && Number(body?.subCriteriaId) > 0
    ? Number(body.subCriteriaId)
    : null;
  // The ticked boxes, as "criteria" or "criteria:sub" strings. Any number of
  // them, across any number of criteria.
  const criteriaTicks = readTicks(body?.criteriaTicks);
  const contestantIds = Array.isArray(body?.contestantIds)
    ? body.contestantIds.map((id: unknown) => Number(id)).filter((id: number) => Number.isFinite(id) && id > 0)
    : [];

  if (!Number.isFinite(eventId) || eventId <= 0) {
    return NextResponse.json({ error: "A valid eventId is required" }, { status: 400 });
  }
  if (!name) {
    return NextResponse.json({ error: "Give the award a name" }, { status: 400 });
  }
  if (!Number.isFinite(percentage) || percentage < 0 || percentage > 100) {
    return NextResponse.json({ error: "The percentage must be 0 or more and at most 100" }, { status: 400 });
  }
  if (contestantIds.length === 0) {
    return NextResponse.json({ error: "Select at least one candidate for the award" }, { status: 400 });
  }

  const event = await prisma.event.findUnique({ where: { id: eventId }, select: { id: true } });
  if (!event) {
    return NextResponse.json({ error: "Event not found" }, { status: 404 });
  }

  // Every ticked candidate must belong to this event.
  const owned = await prisma.contestant.findMany({
    where: { id: { in: contestantIds }, eventId },
    select: { id: true },
  });
  if (owned.length !== contestantIds.length) {
    return NextResponse.json({ error: "One or more contestants are not in this event" }, { status: 400 });
  }

  const award = await prisma.specialAward.create({
    data: {
      eventId,
      name,
      percentage,
      phase,
      bonusPoints,
      criteriaId,
      subCriteriaId,
      criteriaTicks,
      winners: {
        create: contestantIds.map((contestantId: number) => ({ contestantId, eventId })),
      },
    },
  });

  // Open result and print sheets redraw with the new award at once.
  await notifyJudgeViews(req, eventId, "event");

  return NextResponse.json({
    id: award.id,
    name: award.name,
    percentage: award.percentage,
    phase: award.phase,
    contestantIds,
    bonusPoints: award.bonusPoints,
    criteriaId: award.criteriaId,
    subCriteriaId: award.subCriteriaId,
    criteriaTicks: award.criteriaTicks,
  });
}

// Changes an award: its name, its percentage or which candidates qualify.
// A field left out of the body is left as it is.
export async function PATCH(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const id = Number(body?.id);
  if (!Number.isFinite(id) || id <= 0) {
    return NextResponse.json({ error: "A valid award id is required" }, { status: 400 });
  }

  const existing = await prisma.specialAward.findUnique({ where: { id }, select: { id: true, eventId: true } });
  if (!existing) {
    return NextResponse.json({ error: "Award not found" }, { status: 404 });
  }

  const data: { name?: string; percentage?: number; phase?: string; bonusPoints?: number; criteriaId?: number | null; subCriteriaId?: number | null; criteriaTicks?: string[] } = {};

  if (body?.name !== undefined) {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name) return NextResponse.json({ error: "Give the award a name" }, { status: 400 });
    data.name = name;
  }

  if (body?.percentage !== undefined) {
    const percentage = Number(body.percentage);
    if (!Number.isFinite(percentage) || percentage < 0 || percentage > 100) {
      return NextResponse.json({ error: "The percentage must be 0 or more and at most 100" }, { status: 400 });
    }
    data.percentage = percentage;
  }

  if (body?.bonusPoints !== undefined) {
    const bonusRaw = Number(body.bonusPoints);
    data.bonusPoints = Number.isFinite(bonusRaw) && bonusRaw > 0 ? bonusRaw : 0;
  }

  // A criteria picked means the award was judged on it; sending 0/null clears it.
  if (body?.criteriaId !== undefined) {
    data.criteriaId = Number.isFinite(Number(body.criteriaId)) && Number(body.criteriaId) > 0
      ? Number(body.criteriaId)
      : null;
  }
  if (body?.subCriteriaId !== undefined) {
    data.subCriteriaId = Number.isFinite(Number(body.subCriteriaId)) && Number(body.subCriteriaId) > 0
      ? Number(body.subCriteriaId)
      : null;
  }
  if (body?.criteriaTicks !== undefined) {
    data.criteriaTicks = readTicks(body.criteriaTicks);
  }

  if (typeof body?.phase === "string" && body.phase) {
    data.phase = body.phase;
  }

  let contestantIds: number[] | null = null;
  if (body?.contestantIds !== undefined) {
    const picked: number[] = Array.isArray(body.contestantIds)
      ? body.contestantIds.map((value: unknown) => Number(value)).filter((value: number) => Number.isFinite(value) && value > 0)
      : [];
    if (picked.length === 0) {
      return NextResponse.json({ error: "Select at least one candidate for the award" }, { status: 400 });
    }
    const owned = await prisma.contestant.findMany({
      where: { id: { in: picked }, eventId: existing.eventId },
      select: { id: true },
    });
    if (owned.length !== picked.length) {
      return NextResponse.json({ error: "One or more contestants are not in this event" }, { status: 400 });
    }
    contestantIds = picked;
  }

  await prisma.specialAward.update({ where: { id }, data });

  if (contestantIds !== null) {
    // Replace the whole qualifying list with the one the admin just ticked.
    await prisma.specialAwardWinner.deleteMany({ where: { awardId: id } });
    await prisma.specialAwardWinner.createMany({
      data: contestantIds.map((contestantId) => ({
        awardId: id,
        contestantId,
        eventId: existing.eventId,
      })),
    });
  }

  const updated = await prisma.specialAward.findUnique({
    where: { id },
    include: { winners: { select: { contestantId: true } } },
  });

  // Open result and print sheets redraw with the edited award at once.
  await notifyJudgeViews(req, existing.eventId, "event");

  return NextResponse.json({
    id,
    name: updated?.name,
    percentage: updated?.percentage,
    phase: updated?.phase,
    contestantIds: updated?.winners.map((winner) => winner.contestantId) ?? [],
    bonusPoints: updated?.bonusPoints,
    criteriaId: updated?.criteriaId,
    subCriteriaId: updated?.subCriteriaId,
    criteriaTicks: updated?.criteriaTicks,
  });
}

// Removes an award. Its qualifying list goes with it.
export async function DELETE(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const id = Number(searchParams.get("id"));
  if (!Number.isFinite(id) || id <= 0) {
    return NextResponse.json({ error: "A valid award id is required" }, { status: 400 });
  }

  const existing = await prisma.specialAward.findUnique({ where: { id }, select: { id: true, eventId: true } });
  if (!existing) {
    return NextResponse.json({ error: "Award not found" }, { status: 404 });
  }

  await prisma.specialAward.delete({ where: { id } });

  // Open result and print sheets redraw without the removed award at once.
  await notifyJudgeViews(req, existing.eventId, "event");
  return NextResponse.json({ success: true });
}
