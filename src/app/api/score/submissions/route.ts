import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { Phase } from "@prisma/client";

// GET: which contestants this judge has already submitted for a phase.
// The judge screen locks exactly these rows and leaves the rest open.
export async function GET(req: NextRequest) {
  const judgeId = req.nextUrl.searchParams.get("judgeId");
  const eventId = req.nextUrl.searchParams.get("eventId");
  const phase = req.nextUrl.searchParams.get("phase") || "PRELIMINARY";
  if (!judgeId || !eventId) {
    return NextResponse.json({ error: "Missing judgeId or eventId" }, { status: 400 });
  }
  const submissions = await prisma.scoreSubmission.findMany({
    where: {
      judgeId: Number(judgeId),
      eventId: Number(eventId),
      phase: phase as Phase,
    },
    select: { contestantId: true, submittedAt: true },
  });
  return NextResponse.json(submissions);
}
