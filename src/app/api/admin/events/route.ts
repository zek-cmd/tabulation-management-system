import { NextRequest, NextResponse } from "next/server";
import { PrismaClient } from "@prisma/client";
import { notifyListChanged } from "@/lib/realtimeNotify";

import { normalizeOvertimeRuleInput } from "@/lib/lateDeduction";
import { normalizeGenderOrder } from "@/lib/gender";
import { normalizePhasesInput, resolveCurrentPhase } from "@/lib/phases";

const prisma = new PrismaClient();

export async function POST(req: NextRequest) {
  const { name, date, institutionName, institutionAddress, venue, separateGenders, separateTalent, genderOrder, finalistsCount, hasTwoPhases, phases, tieBreakingStrategy, eventType, timeLimitSeconds, penaltyBlockSeconds, penaltyPointsPerBlock, penaltyRoundUp } = await req.json();
  if (!name || !date) {
    return NextResponse.json({ error: "Missing fields" }, { status: 400 });
  }
  // The admin writes the phases; the contest always points at one of them.
  const phaseList = normalizePhasesInput(phases);
  // Create new event (default to ACTIVE, or you can set to INACTIVE if needed)
  const rule = normalizeOvertimeRuleInput({ timeLimitSeconds, penaltyBlockSeconds, penaltyPointsPerBlock, penaltyRoundUp });
  const event = await prisma.event.create({
    data: {
      name,
      date: new Date(date),
      institutionName,
      institutionAddress,
      venue,
      hasTwoPhases: hasTwoPhases !== undefined ? hasTwoPhases : false,
      phases: phaseList,
      currentPhase: resolveCurrentPhase(phaseList),
      eventType: eventType || 'PAGEANT',
      separateGenders: separateGenders || false,
      separateTalent: separateTalent || false,
      genderOrder: normalizeGenderOrder(genderOrder),
      finalistsCount: finalistsCount ?? 0,
      tieBreakingStrategy: tieBreakingStrategy || 'INCLUDE_TIES',
      // The event's own over-time rule. Missing inputs keep the default rule.
      timeLimitSeconds: rule.timeLimitSeconds,
      penaltyBlockSeconds: rule.penaltyBlockSeconds,
      penaltyPointsPerBlock: rule.penaltyPointsPerBlock,
      penaltyRoundUp: rule.penaltyRoundUp,
      status: "ACTIVE"
    },
  });
  // The new event belongs on the judge's "Select Event" screen right away.
  await notifyListChanged(req, "events");
  return NextResponse.json(event);
}

export async function GET() {
  const events = await prisma.event.findMany({ orderBy: { date: "desc" } });
  return NextResponse.json(events);
}