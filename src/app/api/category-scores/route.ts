import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

// GET: Get all scores for a category (sum of all sub-criterias) for the active event, grouped by contestant
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const identifier = searchParams.get("category");
  const eventIdParam = searchParams.get("eventId");
  const phaseParam = searchParams.get("phase") || "PRELIMINARY";
  if (!identifier) {
    return NextResponse.json({ error: "Missing category identifier" }, { status: 400 });
  }

  let event;
  if (eventIdParam) {
    event = await prisma.event.findUnique({
      where: { id: Number(eventIdParam) },
      select: {
        id: true,
        name: true,
        date: true,
        institutionName: true,
        institutionAddress: true,
        venue: true,
        logoUrl: true,
      },
    });
  } else {
    event = await prisma.event.findFirst({
      where: { status: "ACTIVE" },
      orderBy: { date: "desc" },
      select: {
        id: true,
        name: true,
        date: true,
        institutionName: true,
        institutionAddress: true,
        venue: true,
        logoUrl: true,
      },
    });
  }
  if (!event) return NextResponse.json({ error: "No event found" }, { status: 400 });

  // Find the category criteria for this event
  const categoryCriteria = await prisma.criteria.findFirst({
    where: { eventId: event.id, identifier, phase: phaseParam },
  });
  if (!categoryCriteria) return NextResponse.json({ error: "Category criteria not found" }, { status: 404 });

  // Find all sub-criterias of the category
  const subCriterias = await prisma.criteria.findMany({
    where: { parentId: categoryCriteria.id },
    select: { id: true },
  });
  const subCriteriaIds = subCriterias.map((c: { id: number }) => c.id);
  if (subCriteriaIds.length === 0) {
    return NextResponse.json({ event, criteria: categoryCriteria, contestants: [] });
  }

  // Get all scores for these sub-criterias
  // Only the columns the sheet prints are fetched. Including whole contestant
  // and judge rows repeated the same names on every single score.
  const scores = await prisma.score.findMany({
    where: { eventId: event.id, criteriaId: { in: subCriteriaIds }, phase: phaseParam },
    select: {
      contestantId: true,
      judgeId: true,
      value: true,
      contestant: { select: { name: true, number: true, sex: true, grade: true } },
      judge: { select: { name: true } },
    },
  });

  // Group and sum scores by contestant and judge
  const grouped: Record<number, { contestantId: number; contestantName: string; contestantNumber: number; contestantSex: string; contestantGrade: string; scores: { judgeId: number; judgeName: string; value: number }[] }> = {};
  const sumMap: Record<number, Record<number, number>> = {};
  const judgeNames: Record<number, string> = {};
  // Remember each contestant once while summing, instead of scanning the whole
  // score list again for every contestant at the end.
  const contestantById: Record<number, { name: string; number: number; sex: string; grade: string }> = {};
  for (const s of scores) {
    if (!sumMap[s.contestantId]) sumMap[s.contestantId] = {};
    if (!sumMap[s.contestantId][s.judgeId]) sumMap[s.contestantId][s.judgeId] = 0;
    sumMap[s.contestantId][s.judgeId] += s.value;
    judgeNames[s.judgeId] = s.judge.name;
    if (!contestantById[s.contestantId]) {
      contestantById[s.contestantId] = {
        name: s.contestant?.name || "",
        number: s.contestant?.number || 0,
        sex: s.contestant?.sex || "",
        grade: s.contestant?.grade || "",
      };
    }
  }
  for (const contestantId in sumMap) {
    const contestant = contestantById[Number(contestantId)];
    const contestantName = contestant?.name || "";
    const contestantNumber = contestant?.number || 0;
    const contestantSex = contestant?.sex || "";
    const contestantGrade = contestant?.grade || "";
    grouped[contestantId] = {
      contestantId: Number(contestantId),
      contestantName,
      contestantNumber,
      contestantSex,
      contestantGrade,
      scores: Object.entries(sumMap[contestantId]).map(([judgeId, value]) => ({
        judgeId: Number(judgeId),
        judgeName: judgeNames[Number(judgeId)],
        value,
      })),
    };
  }

  return NextResponse.json({
    event,
    criteria: { id: categoryCriteria.id, name: categoryCriteria.name, identifier: categoryCriteria.identifier },
    contestants: Object.values(grouped),
  });
}