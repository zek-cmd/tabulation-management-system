import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { notifyJudgeViews, notifyCriteriaReopened } from "@/lib/realtimeNotify";

// On events set up with "Submit one criteria at a time", a judge closes a whole
// main criteria at once. Nothing on the admin side could reopen it, so one
// finished criteria stayed closed for good. These three routes fix that:
//
//   GET    - which main criteria this judge finished for this phase
//   DELETE - unlock one criteria: the judge edits it again, scores kept
//   POST   - clear one criteria: its scores are wiped and it opens again
//
// Every action touches only the one criteria of the one judge asked for. Other
// criteria, other judges and other phases are left exactly as they are.

// Reads the target from the query string AND the body, whichever carries it.
//
// Unlock sends a DELETE with its ids in the URL and no body at all, so reading
// the body alone came back empty and the request was refused with "Missing
// judgeId, eventId or criteriaId" - which the admin saw as "Could not unlock".
// Query first, body second, so both shapes work for every method.
async function readTarget(req: NextRequest) {
  // Sub-criteria can be named too, so the admin can reopen or clear just some
  // of a finished criteria's boxes instead of the whole thing.
  const parseSubs = (value: unknown): number[] => {
    const raw = Array.isArray(value) ? value : typeof value === "string" && value ? value.split(",") : [];
    return raw.map((v) => Number(v)).filter((n) => Number.isFinite(n) && n > 0);
  };

  const q = req.nextUrl.searchParams;
  let body: {
    judgeId?: number | string;
    eventId?: number | string;
    criteriaId?: number | string;
    subCriteriaIds?: (number | string)[] | string;
    phase?: string;
  } = {};
  try {
    body = (await req.json()) ?? {};
  } catch {
    // No body (or not JSON): the query string is the only source. Fine.
    body = {};
  }

  const pick = (key: "judgeId" | "eventId" | "criteriaId" | "phase") => {
    const fromQuery = q.get(key);
    if (fromQuery !== null && fromQuery !== "") return fromQuery;
    return body[key];
  };

  const subs = q.get("subCriteriaIds");

  return {
    judgeId: Number(pick("judgeId")),
    eventId: Number(pick("eventId")),
    criteriaId: Number(pick("criteriaId")),
    subCriteriaIds: parseSubs(subs !== null && subs !== "" ? subs : body.subCriteriaIds),
    phase: String(pick("phase") || "PRELIMINARY"),
  };
}

// GET: the finished criteria of this judge, with their names so the admin
// screen can name them instead of showing bare numbers. A criteria the admin
// reopened is not finished any more, so it is not listed here.
export async function GET(req: NextRequest) {
  const judgeId = Number(req.nextUrl.searchParams.get("judgeId"));
  const eventId = Number(req.nextUrl.searchParams.get("eventId"));
  const phase = req.nextUrl.searchParams.get("phase") || "PRELIMINARY";
  if (!judgeId || !eventId) {
    return NextResponse.json({ error: "Missing judgeId or eventId" }, { status: 400 });
  }
  const rows = await prisma.criteriaSubmission.findMany({
    where: { judgeId, eventId, phase, reopenedAt: null },
    orderBy: { submittedAt: "asc" },
    select: {
      criteriaId: true,
      submittedAt: true,
      // Which boxes this judge actually closed. A null list means the whole
      // criteria was submitted at once.
      submittedSubCriteriaIds: true,
      criteria: {
        select: {
          id: true,
          name: true,
          identifier: true,
          // The sub-criteria, so the admin can reopen just a few of them.
          subCriterias: { select: { id: true, name: true }, orderBy: { id: "asc" } },
        },
      },
    },
  });
  return NextResponse.json(
    rows.map((row) => {
      const saved = Array.isArray(row.submittedSubCriteriaIds)
        ? (row.submittedSubCriteriaIds as unknown[])
            .map((id) => Number(id))
            .filter((id) => Number.isFinite(id) && id > 0)
        : null;
      return { ...row, submittedSubCriteriaIds: saved };
    })
  );
}

// DELETE: reopen ONE criteria for this judge. The scores are kept, only the
// "finished" mark goes, so the judge can adjust their numbers.
//
// The row itself stays, marked with reopenedAt: that keeps the record that the
// judge did submit it once, and it lets their sheet show the criteria again
// without the admin having to change which criteria the event ticks.
export async function DELETE(req: NextRequest) {
  const { judgeId, eventId, criteriaId, subCriteriaIds, phase } = await readTarget(req);
  if (!judgeId || !eventId || !criteriaId) {
    return NextResponse.json(
      { error: "Missing judgeId, eventId or criteriaId" },
      { status: 400 }
    );
  }
  try {
    // Reopening a few sub-criteria also reopens the main criteria they belong
    // to, since that is the row the judge's sheet checks before locking them.
    const ids = [criteriaId, ...(subCriteriaIds.length ? subCriteriaIds : [])];
    await prisma.criteriaSubmission.updateMany({
      where: { judgeId, eventId, criteriaId: { in: [...new Set(ids)] }, phase },
      data: {
        reopenedAt: new Date(),
        reopenSubCriteriaIds: subCriteriaIds.length
          ? subCriteriaIds
          : Prisma.DbNull,
      },
    });
    await notifyJudgeViews(req, eventId, "scores");
    // And tell that judge's open sheet itself, so the criteria and its boxes
    // come back on screen without a reload.
    await notifyCriteriaReopened(req, eventId, judgeId, criteriaId, subCriteriaIds);
    return NextResponse.json({ success: true, reopened: [...new Set(ids)] });
  } catch {
    return NextResponse.json({ error: "Failed to unlock criteria" }, { status: 500 });
  }
}

// POST: wipe this judge's scores inside ONE main criteria and reopen it, so it
// can be scored from scratch. Only that criteria's own sub-criteria are
// deleted; every other column of the sheet stays as it is.
export async function POST(req: NextRequest) {
  const { judgeId, eventId, criteriaId, subCriteriaIds, phase } = await readTarget(req);
  if (!judgeId || !eventId || !criteriaId) {
    return NextResponse.json(
      { error: "Missing judgeId, eventId or criteriaId" },
      { status: 400 }
    );
  }
  try {
    const cleared = await prisma.$transaction(async (tx) => {
      // Scores are stored against the sub-criteria rows, so those are what must
      // be removed. With no sub-criteria named, every sub of the main criteria
      // is cleared; with some named, only those are.
      const subs = subCriteriaIds.length
        ? subCriteriaIds.map((id) => ({ id }))
        : await tx.criteria.findMany({
            where: { OR: [{ id: criteriaId }, { parentId: criteriaId }] },
            select: { id: true },
          });
      const deleted = await tx.score.deleteMany({
        where: {
          judgeId,
          eventId,
          phase,
          criteriaId: { in: subs.map((s) => s.id) },
        },
      });
      const ids = [criteriaId, ...(subCriteriaIds.length ? subCriteriaIds : [])];
      await tx.criteriaSubmission.updateMany({
        where: { judgeId, eventId, criteriaId: { in: [...new Set(ids)] }, phase },
        data: {
          reopenedAt: new Date(),
          reopenSubCriteriaIds: subCriteriaIds.length
            ? subCriteriaIds
            : Prisma.DbNull,
        },
      });
      return deleted.count;
    });

    await notifyJudgeViews(req, eventId, "scores");
    // The judge's open sheet is told as well, so a cleared criteria shows empty
    // boxes straight away instead of looking finished.
    await notifyCriteriaReopened(req, eventId, judgeId, criteriaId, subCriteriaIds);
    return NextResponse.json({ success: true, cleared });
  } catch {
    return NextResponse.json({ error: "Failed to clear criteria" }, { status: 500 });
  }
}
