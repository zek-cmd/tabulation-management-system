import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { notifyJudgeViews } from "@/lib/realtimeNotify";

// Tells the judges whose sheets were just cleared to empty their boxes right
// away, without a page refresh. One request carries every judge, so a bulk
// clear reaches all of them in a single signal.
async function notifyScoresCleared(
  req: NextRequest,
  eventId: number,
  judgeIds: number[],
  phase: string
) {
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host");
  const proto =
    req.headers.get("x-forwarded-proto") || (req.url.startsWith("https:") ? "https" : "http");
  const origin = host ? `${proto}://${host}` : `http://localhost:${process.env.PORT || 3000}`;
  const basePath = (process.env.NEXT_PUBLIC_BASE_PATH || "").replace(/\/+$/, "");
  const url = `${origin}${basePath}/api/emit-scores-cleared/${eventId}/${phase}/${judgeIds.join(",")}`;
  try {
    await fetch(url);
  } catch (error) {
    // A failed notification must never undo the clear that already happened.
    console.error("Failed to notify scores cleared:", error);
  }
}

// POST: clear the scores of every contestant for the judges in the request, in
// one phase of one event. The rows open again so the judges can score from
// scratch. Judges and phases not listed are left exactly as they are.
export async function POST(req: NextRequest) {
  let body: {
    eventId?: number | string;
    judgeIds?: (number | string)[];
    phase?: string;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const eventId = Number(body.eventId);
  const phase = body.phase || "PRELIMINARY";
  // De-duplicated, so the same judge listed twice is cleared only once.
  const judgeIds = Array.from(
    new Set((Array.isArray(body.judgeIds) ? body.judgeIds : []).map(Number).filter(Boolean))
  );

  if (!eventId || !judgeIds.length) {
    return NextResponse.json({ error: "Missing eventId or judgeIds" }, { status: 400 });
  }

  try {
    const cleared = await prisma.$transaction(async (tx) => {
      const scoreResult = await tx.score.deleteMany({
        where: { eventId, judgeId: { in: judgeIds }, phase },
      });
      // Their rows are no longer submitted, so every contestant opens again.
      await tx.scoreSubmission.deleteMany({
        where: { eventId, judgeId: { in: judgeIds }, phase },
      });
      // Criteria closed one-by-one open again too, so the judge starts from the
      // first criteria instead of being left with nothing to fill in.
      await tx.criteriaSubmission.deleteMany({
        where: { eventId, judgeId: { in: judgeIds }, phase },
      });
      return scoreResult.count;
    });

    // Refresh the admin screens and empty the boxes on the judges' screens live.
    await notifyJudgeViews(req, eventId, "scores");
    await notifyScoresCleared(req, eventId, judgeIds, phase);

    return NextResponse.json({ success: true, cleared, judges: judgeIds.length });
  } catch (error) {
    console.error("Failed to reset scores:", error);
    return NextResponse.json({ error: "Failed to reset scores" }, { status: 500 });
  }
}
