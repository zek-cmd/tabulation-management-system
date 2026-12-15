import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { notifyJudgeViews } from "@/lib/realtimeNotify";
import { matchGenderLabel } from "@/lib/gender";

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { number, name, sex, grade, durationSeconds, absent } = await req.json();
  const { id } = await params;
  if (!number || !name || !id) {
    return NextResponse.json({ error: "Missing fields" }, { status: 400 });
  }
  const existing = await prisma.contestant.findUnique({ where: { id: Number(id) }, select: { eventId: true } });
  const event = existing
    ? await prisma.event.findUnique({ where: { id: existing.eventId }, select: { genders: true, genderOrder: true } })
    : null;
  const contestant = await prisma.contestant.update({
    where: { id: Number(id) },
    data: {
      number: Number(number),
      name,
      sex: matchGenderLabel(sex, event?.genders ?? event?.genderOrder),
      grade: grade || null,
      durationSeconds: durationSeconds ? Number(durationSeconds) : null,
      // Only touched when the admin's absent switch sends it, so an edit form
      // that knows nothing about it never clears the flag by accident.
      ...(typeof absent === "boolean" ? { absent } : {}),
    },
  });
  await notifyJudgeViews(req, contestant.eventId, "contestants");
  return NextResponse.json(contestant);
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!id) {
    return NextResponse.json({ error: "Missing id" }, { status: 400 });
  }
  const existing = await prisma.contestant.findUnique({ where: { id: Number(id) } });
  await prisma.contestant.delete({ where: { id: Number(id) } });
  if (existing) await notifyJudgeViews(req, existing.eventId, "contestants");
  return NextResponse.json({ success: true });
}