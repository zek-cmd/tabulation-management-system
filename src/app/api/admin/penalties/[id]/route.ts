import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { notifyJudgeViews } from "@/lib/realtimeNotify";

// PUT /api/admin/penalties/[id]
// Body: { name?, points?, contestantIds? }
// Renames a penalty, changes what it costs, or replaces the list of contestants
// it was given to. Sending contestantIds is how a tick is added or removed.
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const penaltyId = Number(id);
  if (!penaltyId || Number.isNaN(penaltyId)) {
    return NextResponse.json({ error: "Invalid penalty" }, { status: 400 });
  }

  const body = await req.json();
  const existing = await prisma.penalty.findUnique({ where: { id: penaltyId } });
  if (!existing) {
    return NextResponse.json({ error: "Penalty not found" }, { status: 404 });
  }

  const data: { name?: string; points?: number } = {};
  if (typeof body.name === "string" && body.name.trim()) data.name = body.name.trim();
  if (body.points !== undefined) {
    const value = Number(body.points);
    if (Number.isFinite(value)) data.points = Math.max(0, value);
  }

  if (Object.keys(data).length > 0) {
    await prisma.penalty.update({ where: { id: penaltyId }, data });
  }

  // The contestants this penalty was given to. The list sent is the whole truth:
  // anything missing from it is unticked, anything new is ticked.
  if (Array.isArray(body.contestantIds)) {
    const wanted: number[] = [...new Set<number>(body.contestantIds.map((c: unknown) => Number(c)))]
      .filter((c) => Number.isFinite(c) && c > 0);

    // Only contestants of this penalty's own event may be ticked.
    const allowed = await prisma.contestant.findMany({
      where: { eventId: existing.eventId, id: { in: wanted } },
      select: { id: true },
    });
    const allowedIds = allowed.map((c) => c.id);

    await prisma.$transaction([
      prisma.contestantPenalty.deleteMany({
        where: { penaltyId, contestantId: { notIn: allowedIds.length ? allowedIds : [-1] } },
      }),
      prisma.contestantPenalty.createMany({
        data: allowedIds.map((contestantId) => ({ penaltyId, contestantId })),
        skipDuplicates: true,
      }),
    ]);
  }

  await notifyJudgeViews(req, existing.eventId, "event");
  return NextResponse.json({ success: true });
}

// DELETE /api/admin/penalties/[id] - removes the penalty and every tick on it.
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const penaltyId = Number(id);
  if (!penaltyId || Number.isNaN(penaltyId)) {
    return NextResponse.json({ error: "Invalid penalty" }, { status: 400 });
  }

  const existing = await prisma.penalty.findUnique({ where: { id: penaltyId } });
  if (!existing) {
    return NextResponse.json({ error: "Penalty not found" }, { status: 404 });
  }

  await prisma.penalty.delete({ where: { id: penaltyId } });
  await notifyJudgeViews(req, existing.eventId, "event");
  return NextResponse.json({ success: true });
}
