import { NextRequest, NextResponse } from "next/server";
// One connection pool for the whole app. Each extra client opened its own
// pool, which the server log showed as repeated "Starting a mysql pool" lines.
import { prisma } from "@/lib/prisma";
import { notifyListChanged } from "@/lib/realtimeNotify";

import { normalizeGenderOrder, normalizeGenders } from "@/lib/gender";
import { normalizePhasesInput, resolveCurrentPhase } from "@/lib/phases";
import { normalizeRepresentingOrder } from "@/lib/representing";
import { normalizeCriteriaScope } from "@/lib/criteriaScope";


export async function POST(req: NextRequest) {
  const { name, date, institutionName, institutionAddress, venue, separateGenders, separateTalent, genderOrder, genders, representingOrder, finalistsCount, hasTwoPhases, phases, tieBreakingStrategy, eventType, submitByCriteria, submitCriteriaIds } = await req.json();
  if (!name || !date) {
    return NextResponse.json({ error: "Missing fields" }, { status: 400 });
  }
  // The admin writes the phases; the contest always points at one of them.
  const phaseList = normalizePhasesInput(phases);
  // Create new event (default to ACTIVE, or you can set to INACTIVE if needed)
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
      genders: normalizeGenders(genders),
      genderOrder: normalizeGenderOrder(genderOrder, genders),
      // Left unset (null in the database) when the admin keeps A to Z order.
      representingOrder: normalizeRepresentingOrder(representingOrder) ?? undefined,
      // Off unless the admin turns it on: it changes how the judge's sheet works.
      submitByCriteria: submitByCriteria === true,
      submitCriteriaIds: normalizeCriteriaScope(submitCriteriaIds) ?? undefined,
      finalistsCount: finalistsCount ?? 0,
      tieBreakingStrategy: tieBreakingStrategy || 'INCLUDE_TIES',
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