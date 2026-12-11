import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { notifyJudgeViews } from "@/lib/realtimeNotify";
import { matchGenderLabel } from "@/lib/gender";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const eventId = searchParams.get("eventId");
  const where = eventId ? { eventId: Number(eventId) } : {};
  const contestants = await prisma.contestant.findMany({
    where,
    orderBy: { number: "asc" },
  });
  return NextResponse.json(contestants);
}

export async function POST(req: NextRequest) {
  const { number, name, sex, grade, durationSeconds, eventId } = await req.json();
  if (!number || !name || !eventId) {
    return NextResponse.json({ error: "Missing fields" }, { status: 400 });
  }
  // The picked gender is matched against the event's own list, so hand-typed
  // casing ("male") saves as the label the admin defined ("Male").
  const event = await prisma.event.findUnique({ where: { id: Number(eventId) }, select: { genders: true, genderOrder: true } });
  const contestant = await prisma.contestant.create({
    data: {
      number: Number(number),
      name,
      sex: matchGenderLabel(sex, event?.genders ?? event?.genderOrder),
      grade: grade || null,
      durationSeconds: durationSeconds ? Number(durationSeconds) : null,
      eventId: Number(eventId),
    },
  });
  await notifyJudgeViews(req, contestant.eventId, "contestants");
  return NextResponse.json(contestant);
}