import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { notifyJudgeViews } from "@/lib/realtimeNotify";
import { minScoreFor, DEFAULT_MIN_SCORE_PERCENT } from "@/lib/scoreLimits";
import { getJudgeSession } from "@/lib/socketUtils";

// GET: Get all scores for a judge and event
export async function GET(req: NextRequest) {
  const judgeId = req.nextUrl.searchParams.get("judgeId");
  const eventId = req.nextUrl.searchParams.get("eventId");
  const phase = req.nextUrl.searchParams.get("phase") || "PRELIMINARY";
  if (!judgeId || !eventId) {
    return NextResponse.json({ error: "Missing judgeId or eventId" }, { status: 400 });
  }
  // The sheet only needs these three columns to fill its boxes. Sending whole
  // score rows made every reload and every live refresh carry needless data.
  const scores = await prisma.score.findMany({
    where: { 
      judgeId: Number(judgeId), 
      eventId: Number(eventId),
      phase: phase
    },
    select: { contestantId: true, criteriaId: true, value: true },
  });
  return NextResponse.json(scores);
}

// POST: Save judge scores. When a contestantId is sent, only that contestant's
// scores are replaced and that contestant is marked as submitted (locked).
export async function POST(req: NextRequest) {
  const { judgeId, eventId, contestantId, scores, phase } = await req.json();
  const scorePhase = phase || "PRELIMINARY";
  if (!judgeId || !eventId || !Array.isArray(scores)) {
    return NextResponse.json({ error: "Missing or invalid data" }, { status: 400 });
  }
  // One device per judge: while a judge's session is owned by a device
  // (it is heartbeating), submissions must carry that device's session
  // id. A second device that somehow kept scoring gets a 409 here, so
  // its scores never land. With no live owner (server restart, network
  // gap) the submission is allowed and the heartbeat re-claims the judge.
  const sessionOwner = getJudgeSession(Number(judgeId));
  if (sessionOwner?.sessionId && sessionOwner.sessionId !== req.headers.get("x-judge-session")) {
    return NextResponse.json(
      { error: "This judge is already being scored from another device. This device has been signed out." },
      { status: 409 }
    );
  }
  if (contestantId && scores.some((s: { contestantId: number }) => Number(s.contestantId) !== Number(contestantId))) {
    return NextResponse.json(
      { error: "All scores must belong to the contestant being submitted" },
      { status: 400 }
    );
  }
  // A contestant already submitted is locked: only the admin can reopen them.
  // Without this, a stale screen could overwrite a locked score.
  if (contestantId) {
    const alreadySubmitted = await prisma.scoreSubmission.findFirst({
      where: {
        judgeId: Number(judgeId),
        contestantId: Number(contestantId),
        phase: scorePhase,
      },
      select: { id: true },
    });
    if (alreadySubmitted) {
      return NextResponse.json(
        { error: "This contestant's scores are already submitted and locked. Ask the admin to unlock it." },
        { status: 400 }
      );
    }
  }
  // A criteria the judge already finished is closed as a whole: nothing inside
  // it may be rewritten through this route. Only the admin can reopen it, which
  // is what the "Finished criteria" panel on the Raw Scores page does.
  const doneCriteria = await prisma.criteriaSubmission.findMany({
    where: { judgeId: Number(judgeId), eventId: Number(eventId), phase: scorePhase, reopenedAt: null },
    select: { criteriaId: true, submittedSubCriteriaIds: true },
  });
  if (doneCriteria.length) {
    const doneByMain = new Map(doneCriteria.map(d => [d.criteriaId, d]));
    const touchedIds = [...new Set((scores as { subCriteriaId: number }[]).map(s => Number(s.subCriteriaId)))];
    const parents = await prisma.criteria.findMany({
      where: { id: { in: touchedIds } },
      select: { id: true, parentId: true },
    });
    const mainOf = new Map(parents.map(c => [c.id, c.parentId]));
    // A criteria submitted only in part closed just the boxes it named, so its
    // other boxes stay open and the row Submit can still fill them. A row with
    // no box list closed the whole criteria, which locks every box inside it.
    const blocked = touchedIds.filter(id => {
      // A sub-criteria belongs to its main criteria; a main criteria is its own.
      const main = mainOf.get(id) ?? id;
      const row = doneByMain.get(main) ?? doneByMain.get(id);
      if (!row) return false;
      if (!Array.isArray(row.submittedSubCriteriaIds)) return true;
      const closed = (row.submittedSubCriteriaIds as unknown[]).map(v => Number(v));
      return closed.includes(id);
    });
    if (blocked.length) {
      return NextResponse.json(
        { error: "That criteria is already submitted and locked. Ask the admin to unlock it." },
        { status: 400 }
      );
    }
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
  // Only the boxes being re-sent are replaced. The row Submit sends just the
  // boxes still open, so wiping the whole contestant would erase the scores of a
  // criteria they already submitted.
  const touchedBoxIds = [...new Set((scores as { subCriteriaId: number }[]).map(s => Number(s.subCriteriaId)))];
  await prisma.score.deleteMany({
    where: {
      judgeId: Number(judgeId),
      eventId: Number(eventId),
      phase: scorePhase,
      criteriaId: { in: touchedBoxIds },
      // Submitting one contestant must never wipe the others
      ...(contestantId ? { contestantId: Number(contestantId) } : {}),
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
      phase: scorePhase,
    })),
  });
  // Remember that this contestant is done, which is what locks their row on the judge screen.
  if (contestantId) {
    await prisma.scoreSubmission.upsert({
      where: {
        judgeId_contestantId_phase: {
          judgeId: Number(judgeId),
          contestantId: Number(contestantId),
          phase: scorePhase,
        },
      },
      update: { submittedAt: new Date() },
      create: {
        judgeId: Number(judgeId),
        contestantId: Number(contestantId),
        eventId: Number(eventId),
        phase: scorePhase,
      },
    });
  }

  // Tell the admin screens (and the other judges) that scores just changed.
  await notifyJudgeViews(req, eventId, "scores");

  return NextResponse.json({ success: true, count: created.count });
}