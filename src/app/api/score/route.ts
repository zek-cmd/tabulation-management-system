import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { Phase } from "@prisma/client";
import { notifyJudgeViews } from "@/lib/realtimeNotify";
import { minScoreFor, DEFAULT_MIN_SCORE_PERCENT } from "@/lib/scoreLimits";

// GET: Get all scores for a judge and event
export async function GET(req: NextRequest) {
  const judgeId = req.nextUrl.searchParams.get("judgeId");
  const eventId = req.nextUrl.searchParams.get("eventId");
  const phase = req.nextUrl.searchParams.get("phase") || "PRELIMINARY";
  if (!judgeId || !eventId) {
    return NextResponse.json({ error: "Missing judgeId or eventId" }, { status: 400 });
  }
  const scores = await prisma.score.findMany({
    where: { 
      judgeId: Number(judgeId), 
      eventId: Number(eventId),
      phase: phase as Phase
    },
  });
  return NextResponse.json(scores);
}

// POST: Save judge scores for contestants and sub-criteria
export async function POST(req: NextRequest) {
  const { judgeId, eventId, scores, phase } = await req.json();
  const scorePhase = phase || "PRELIMINARY";
  if (!judgeId || !eventId || !Array.isArray(scores)) {
    return NextResponse.json({ error: "Missing or invalid data" }, { status: 400 });
  }
  // Every saved value must be at least the event's minimum share of its own criteria's weight.
  const eventSettings = await prisma.event.findUnique({
    where: { id: Number(eventId) },
    select: { minScorePercent: true },
  });
  const minPercent = eventSettings?.minScorePercent ?? DEFAULT_MIN_SCORE_PERCENT;
  const criteriaRows = await prisma.criteria.findMany({
    where: { id: { in: (scores as { subCriteriaId: number }[]).map(s => Number(s.subCriteriaId)) } },
    select: { id: true, name: true, weight: true },
  });
  const weightById = new Map(criteriaRows.map(c => [c.id, c.weight]));
  const nameById = new Map(criteriaRows.map(c => [c.id, c.name]));
  const rejected: string[] = [];
  for (const s of scores as { subCriteriaId: number; value: number }[]) {
    const criteriaId = Number(s.subCriteriaId);
    const min = minScoreFor(weightById.get(criteriaId) ?? 0, minPercent);
    if (Number(s.value) < min) {
      rejected.push(`${nameById.get(criteriaId) ?? "Criteria"} (${weightById.get(criteriaId) ?? 0}%) needs at least ${min}`);
    }
  }
  if (rejected.length) {
    return NextResponse.json(
      { error: `Score below the ${minPercent}% minimum`, details: rejected },
      { status: 400 }
    );
  }
  await prisma.score.deleteMany({
    where: {
      judgeId: Number(judgeId),
      eventId: Number(eventId),
      phase: scorePhase as Phase,
    },
  });
  // Create new scores
  const created = await prisma.score.createMany({
    data: (scores as { contestantId: number; subCriteriaId: number; value: number }[]).map(s => ({
      value: Number(s.value),
      contestantId: Number(s.contestantId),
      judgeId: Number(judgeId),
      criteriaId: Number(s.subCriteriaId),
      eventId: Number(eventId),
      phase: scorePhase as Phase,
    })),
  });
  // Tell the admin screens (and the other judges) that scores just changed.
  await notifyJudgeViews(req, eventId, "scores");

  return NextResponse.json({ success: true, count: created.count });
}