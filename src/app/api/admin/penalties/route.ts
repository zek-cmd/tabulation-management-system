import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { notifyJudgeViews } from "@/lib/realtimeNotify";

// GET /api/admin/penalties?eventId=1
// The penalties the admin wrote for one event, newest last, plus who already has
// each of them so the screen can show the ticks straight away.
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const eventIdParam = searchParams.get("eventId");

  let eventId: number | null = null;
  if (eventIdParam) {
    eventId = Number(eventIdParam);
  } else {
    const active = await prisma.event.findFirst({
      where: { status: "ACTIVE" },
      orderBy: { date: "desc" },
      select: { id: true },
    });
    eventId = active?.id ?? null;
  }
  if (!eventId || Number.isNaN(eventId)) {
    return NextResponse.json({ penalties: [], assignments: [] });
  }

  const penalties = await prisma.penalty.findMany({
    where: { eventId },
    orderBy: { id: "asc" },
    include: { contestants: { select: { contestantId: true } } },
  });

  return NextResponse.json({
    penalties: penalties.map((p) => ({
      id: p.id,
      name: p.name,
      points: p.points,
      contestantIds: p.contestants.map((c) => c.contestantId),
    })),
  });
}

// POST /api/admin/penalties
// Body: { eventId, name, points } - adds one penalty to an event.
export async function POST(req: NextRequest) {
  const { eventId, name, points } = await req.json();
  const trimmed = typeof name === "string" ? name.trim() : "";

  if (!eventId || !trimmed) {
    return NextResponse.json({ error: "Penalty name is required" }, { status: 400 });
  }

  const value = Number(points);
  const event = await prisma.event.findUnique({ where: { id: Number(eventId) }, select: { id: true } });
  if (!event) {
    return NextResponse.json({ error: "Event not found" }, { status: 404 });
  }

  const penalty = await prisma.penalty.create({
    data: {
      name: trimmed,
      // A blank or unusable number is kept as 0, so the penalty still saves.
      points: Number.isFinite(value) ? Math.max(0, value) : 0,
      eventId: event.id,
    },
  });

  await notifyJudgeViews(req, event.id, "event");
  return NextResponse.json(penalty);
}
