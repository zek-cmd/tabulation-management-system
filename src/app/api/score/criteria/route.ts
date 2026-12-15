import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { notifyJudgeViews } from "@/lib/realtimeNotify";
import { minScoreFor, DEFAULT_MIN_SCORE_PERCENT } from "@/lib/scoreLimits";
import { getJudgeSession } from "@/lib/socketUtils";

// Saving one main criteria at a time.
//
// A judge on an event set up with "Submit one criteria at a time" fills the same
// criteria for every contestant, then submits that criteria whole. Their scores
// for that criteria are saved and the criteria is remembered as finished, so the
// next criteria opens. Contestants are not locked one by one here: the criteria
// itself is what gets closed.
export async function POST(req: NextRequest) {
  const { judgeId, eventId, criteriaId, criteriaIds, scores, phase } = await req.json();
  const scorePhase = phase || "PRELIMINARY";

  // The judge picks which criteria and sub-criteria to submit, so the whole
  // criteria list comes from their pick. An older single criteria call still
  // works: it is treated as a one-entry list.
  const mainIds = Array.isArray(criteriaIds)
    ? criteriaIds.map((id: unknown) => Number(id)).filter((id: number) => Number.isFinite(id) && id > 0)
    : criteriaId
      ? [Number(criteriaId)]
      : [];

  if (!judgeId || !eventId || !mainIds.length || !Array.isArray(scores)) {
    return NextResponse.json({ error: "Missing or invalid data" }, { status: 400 });
  }

  // One device per judge, the same rule the row-by-row submit uses.
  const sessionOwner = getJudgeSession(Number(judgeId));
  if (sessionOwner?.sessionId && sessionOwner.sessionId !== req.headers.get("x-judge-session")) {
    return NextResponse.json(
      { error: "This judge is already being scored from another device. This device has been signed out." },
      { status: 409 }
    );
  }

  // Every sub-criteria of this main criteria must be covered for every
  // contestant, and every value must clear the event's minimum.
  const eventSettings = await prisma.event.findUnique({
    where: { id: Number(eventId) },
    select: { minScorePercent: true },
  });
  const minPercent = eventSettings?.minScorePercent ?? DEFAULT_MIN_SCORE_PERCENT;

  const criteriaRows = await prisma.criteria.findMany({
    where: { id: { in: (scores as { subCriteriaId: number }[]).map((s) => Number(s.subCriteriaId)) } },
    select: { id: true, name: true, weight: true, parentId: true },
  });
  const weightById = new Map(criteriaRows.map((c) => [c.id, c.weight]));
  const nameById = new Map(criteriaRows.map((c) => [c.id, c.name]));
  // Which main criteria each submitted box belongs to, so the boxes a judge
  // sent are recorded against the right main criteria.
  const mainOfBox = new Map<number, number>(
    criteriaRows.map((c) => [c.id, Number(c.parentId ?? c.id)])
  );

  const rejected: string[] = [];
  for (const s of scores as { subCriteriaId: number; value: number }[]) {
    const id = Number(s.subCriteriaId);
    const min = minScoreFor(weightById.get(id) ?? 0, minPercent);
    if (Number(s.value) < min) {
      rejected.push(`${nameById.get(id) ?? "Criteria"} needs at least ${min}`);
    }
  }
  if (rejected.length) {
    return NextResponse.json(
      { error: `Score below the ${minPercent}% minimum`, details: rejected },
      { status: 400 }
    );
  }

  // Once a criteria is submitted only the admin can reopen it. A criteria the
  // admin reopened for this judge is open again, so it may be submitted once
  // more - that clears the reopened mark.
  // A criteria submitted only in part is still open for its other boxes: the
  // judge sent a few of its sub-criteria and left the rest alone, so submitting
  // the rest must not be refused here.
  const sentByMain = new Map<number, number[]>();
  for (const s of scores as { subCriteriaId: number }[]) {
    const boxId = Number(s.subCriteriaId);
    const mainId = mainOfBox.get(boxId) ?? boxId;
    if (!mainIds.includes(mainId)) continue;
    const list = sentByMain.get(mainId) ?? [];
    if (!list.includes(boxId)) list.push(boxId);
    sentByMain.set(mainId, list);
  }

  const existingRows = await prisma.criteriaSubmission.findMany({
    where: {
      judgeId: Number(judgeId),
      criteriaId: { in: mainIds },
      phase: scorePhase,
    },
    select: { criteriaId: true, reopenedAt: true, submittedSubCriteriaIds: true },
  });
  const asIds = (value: unknown): number[] =>
    Array.isArray(value)
      ? (value as unknown[]).map((v) => Number(v)).filter((n) => Number.isFinite(n) && n > 0)
      : [];

  for (const row of existingRows) {
    if (row.reopenedAt) continue;
    const alreadyIds = asIds(row.submittedSubCriteriaIds);
    const nowIds = sentByMain.get(row.criteriaId) ?? [];
    // An older row with no box list closed the whole criteria. A row with a list
    // only closed what it names, so boxes outside it are still free to send.
    if (!Array.isArray(row.submittedSubCriteriaIds) || nowIds.every((id) => alreadyIds.includes(id))) {
      return NextResponse.json(
        { error: "This criteria is already submitted. Ask the admin to unlock it." },
        { status: 400 }
      );
    }
  }

  // Replace this judge's scores for these criteria only, so nothing else on
  // their sheet is touched.
  const touchedBoxIds = [...new Set((scores as { subCriteriaId: number }[]).map((s) => Number(s.subCriteriaId)))];
  await prisma.score.deleteMany({
    where: {
      judgeId: Number(judgeId),
      eventId: Number(eventId),
      phase: scorePhase,
      criteriaId: { in: touchedBoxIds },
    },
  });
  await prisma.score.createMany({
    data: (scores as { contestantId: number; subCriteriaId: number; value: number }[]).map((s) => ({
      value: Number(s.value),
      contestantId: Number(s.contestantId),
      judgeId: Number(judgeId),
      criteriaId: Number(s.subCriteriaId),
      eventId: Number(eventId),
      phase: scorePhase,
    })),
  });

  // Every ticked criteria is remembered as finished, so the admin's Finished
  // criteria panel can unlock or clear it later. Only those criteria are
  // touched: a sub-criteria only locks the main criteria it belongs to.
  for (const mainId of mainIds) {
    const sentNow = sentByMain.get(mainId) ?? [];
    const existing = existingRows.find((row) => row.criteriaId === mainId);
    // Boxes sent before stay closed too, so a criteria ticked in two passes
    // remembers both: the earlier boxes are not reopened by a later submit.
    const submitted = Array.from(
      new Set([...(existing ? asIds(existing.submittedSubCriteriaIds) : []), ...sentNow])
    );
    await prisma.criteriaSubmission.upsert({
      where: {
        judgeId_criteriaId_phase: {
          judgeId: Number(judgeId),
          criteriaId: mainId,
          phase: scorePhase,
        },
      },
      update: {
        submittedAt: new Date(),
        reopenedAt: null,
        reopenSubCriteriaIds: Prisma.DbNull,
        submittedSubCriteriaIds: submitted,
      },
      create: {
        judgeId: Number(judgeId),
        eventId: Number(eventId),
        criteriaId: mainId,
        phase: scorePhase,
        submittedSubCriteriaIds: submitted,
      },
    });
  }

  await notifyJudgeViews(req, eventId, "scores");

  return NextResponse.json({ success: true });
}

// The criteria this judge has already submitted for this phase, split in two:
//  - done: finished, and locked
//  - reopened: the admin unlocked or cleared it, so the judge may edit it again
// The sheet uses the reopened list to put that criteria back on screen without
// the admin changing which criteria the event ticks.
export async function GET(req: NextRequest) {
  const judgeId = req.nextUrl.searchParams.get("judgeId");
  const eventId = req.nextUrl.searchParams.get("eventId");
  const phase = req.nextUrl.searchParams.get("phase") || "PRELIMINARY";
  if (!judgeId || !eventId) {
    return NextResponse.json({ error: "Missing judgeId or eventId" }, { status: 400 });
  }
  const rows = await prisma.criteriaSubmission.findMany({
    where: { judgeId: Number(judgeId), eventId: Number(eventId), phase },
    select: { criteriaId: true, reopenedAt: true, reopenSubCriteriaIds: true, submittedSubCriteriaIds: true },
  });
  // A reopened criteria carries which boxes the admin unlocked. An empty list
  // means the whole criteria; a list means only those boxes came back, so a
  // reloaded sheet shows exactly what the admin allowed - not the whole block.
  const reopened = rows
    .filter((r) => r.reopenedAt)
    .map((r) => ({
      criteriaId: r.criteriaId,
      subCriteriaIds: Array.isArray(r.reopenSubCriteriaIds)
        ? (r.reopenSubCriteriaIds as unknown[])
            .map((id) => Number(id))
            .filter((id) => Number.isFinite(id) && id > 0)
        : [],
    }));
  // Which boxes each finished criteria actually closed. A null list means the
  // whole criteria was submitted (an older row), so the sheet locks it all.
  const submitted: Record<number, number[] | null> = {};
  rows
    .filter((r) => !r.reopenedAt)
    .forEach((r) => {
      submitted[r.criteriaId] = Array.isArray(r.submittedSubCriteriaIds)
        ? (r.submittedSubCriteriaIds as unknown[])
            .map((id) => Number(id))
            .filter((id) => Number.isFinite(id) && id > 0)
        : null;
    });
  // Which boxes stay closed even though the criteria as a whole came back for
  // this judge. An unlock names the boxes it opened, so every other box of that
  // criteria was submitted and stays locked - otherwise unlocking one box would
  // open its neighbours too. No box named means the whole criteria came back.
  const reopenedLocked: Record<number, number[] | null> = {};
  rows
    .filter((r) => r.reopenedAt)
    .forEach((r) => {
      const opened = Array.isArray(r.reopenSubCriteriaIds)
        ? (r.reopenSubCriteriaIds as unknown[])
            .map((id) => Number(id))
            .filter((id) => Number.isFinite(id) && id > 0)
        : [];
      if (!opened.length) return;
      const closedBefore = Array.isArray(r.submittedSubCriteriaIds)
        ? (r.submittedSubCriteriaIds as unknown[])
            .map((id) => Number(id))
            .filter((id) => Number.isFinite(id) && id > 0)
        : [];
      reopenedLocked[r.criteriaId] = closedBefore.filter((id) => !opened.includes(id));
    });

  return NextResponse.json({
    doneIds: rows.filter((r) => !r.reopenedAt).map((r) => r.criteriaId),
    reopenedIds: rows.filter((r) => r.reopenedAt).map((r) => r.criteriaId),
    reopened,
    reopenedLocked,
    submitted,
  });
}
