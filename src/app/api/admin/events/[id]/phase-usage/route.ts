import { NextRequest, NextResponse } from "next/server";
// One connection pool for the whole app, not one per route.
import { prisma } from "@/lib/prisma";

// Which phases of this event already hold scores.
//
// The admin may rename and reorder phases freely, but deleting a phase that
// already has criteria or scores would orphan them, so the phase editor asks
// this first and refuses to delete the ones listed here.

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const eventId = Number(id);

  if (!eventId) {
    return NextResponse.json({ error: "Missing id" }, { status: 400 });
  }

  try {
    const [criteria, scores, submissions] = await Promise.all([
      prisma.criteria.findMany({
        where: { eventId },
        select: { phase: true },
        distinct: ["phase"],
      }),
      prisma.score.findMany({
        where: { eventId },
        select: { phase: true },
        distinct: ["phase"],
      }),
      prisma.scoreSubmission.findMany({
        where: { eventId },
        select: { phase: true },
        distinct: ["phase"],
      }),
    ]);

    const phases = new Set<string>();
    [...criteria, ...scores, ...submissions].forEach((row) => {
      if (row.phase) phases.add(String(row.phase));
    });

    return NextResponse.json({ phases: [...phases] });
  } catch {
    return NextResponse.json({ phases: [] });
  }
}
