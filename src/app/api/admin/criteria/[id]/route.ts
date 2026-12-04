import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { notifyJudgeViews } from "@/lib/realtimeNotify";

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { name, identifier, weight } = await req.json();
  if (!name) {
    return NextResponse.json({ error: "Missing name" }, { status: 400 });
  }

  const criteria = await prisma.criteria.update({
    where: { id: Number(id) },
    data: {
      name,
      identifier: identifier || null,
      // The main criteria is a piece: its weight is its share of the final score.
      ...(weight !== undefined ? { weight: weight === "" || weight === null ? null : Number(weight) } : {}),
    },
  });
  await notifyJudgeViews(req, criteria.eventId, "criteria");
  return NextResponse.json(criteria);
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const existing = await prisma.criteria.findUnique({ where: { id: Number(id) } });
  await prisma.criteria.delete({
    where: { id: Number(id) },
  });
  if (existing) await notifyJudgeViews(req, existing.eventId, "criteria");
  return NextResponse.json({ success: true });
}