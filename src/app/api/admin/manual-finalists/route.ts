import { NextRequest, NextResponse } from "next/server";
// One connection pool for the whole app, not one per route.
import { prisma } from "@/lib/prisma";
import { notifyJudgeViews } from "@/lib/realtimeNotify";
import { canonicalGender, parseGenderList } from "@/lib/gender";
import { storedPhases } from "@/lib/phases";

export async function POST(request: NextRequest) {
  try {
    const { eventId, contestantIds } = await request.json();

    if (!eventId || !Array.isArray(contestantIds)) {
      return NextResponse.json({ error: "Missing or invalid fields" }, { status: 400 });
    }

    // Verify the event exists and uses manual selection
    const event = await prisma.event.findUnique({
      where: { id: eventId },
      select: { 
        id: true, 
        tieBreakingStrategy: true, 
        finalistsCount: true,
        currentPhase: true,
        hasTwoPhases: true,
        phases: true,
        separateGenders: true,
        genders: true,
        genderOrder: true
      }
    });

    if (!event) {
      return NextResponse.json({ error: "Event not found" }, { status: 404 });
    }

    if (event.tieBreakingStrategy !== 'MANUAL_SELECTION') {
      return NextResponse.json({ error: "Event is not configured for manual selection" }, { status: 400 });
    }

    if (event.currentPhase !== storedPhases(event)[0]?.id) {
      return NextResponse.json({ error: "Manual selection only available during preliminary phase" }, { status: 400 });
    }

    // Verify all contestants exist and belong to this event
    const contestants = await prisma.contestant.findMany({
      where: {
        id: { in: contestantIds },
        eventId: eventId
      },
      select: {
        id: true,
        sex: true
      }
    });

    if (contestants.length !== contestantIds.length) {
      return NextResponse.json({ error: "One or more contestants not found" }, { status: 400 });
    }

    // Validate selection based on gender separation
    if (event.separateGenders) {
      // For gender-separated events, each gender group in the event's own
      // list needs exactly finalistsCount selections
      const eventGenders = parseGenderList(event.genders ?? event.genderOrder);
      const selectedIds = new Set(contestantIds);
      const expectedGroups = eventGenders.filter(gender =>
        contestants.some(c => canonicalGender(c.sex) === gender)
      );

      // Contestants without a gender in the event's list cannot be placed
      const ungrouped = contestants.filter(c => !expectedGroups.includes(canonicalGender(c.sex)));
      if (ungrouped.length > 0) {
        return NextResponse.json({
          error: `Assign a gender (${eventGenders.join(", ")}) to contestant(s): ${ungrouped.length} without one`
        }, { status: 400 });
      }

      for (const gender of expectedGroups) {
        const groupCount = contestants.filter(c => canonicalGender(c.sex) === gender && selectedIds.has(c.id)).length;
        if (groupCount !== event.finalistsCount) {
          return NextResponse.json({
            error: `Must select exactly ${event.finalistsCount} ${gender} finalists (received ${groupCount})`
          }, { status: 400 });
        }
      }

      // Total should be finalistsCount per gender group present
      if (contestantIds.length !== event.finalistsCount * expectedGroups.length) {
        return NextResponse.json({
          error: `Must select exactly ${event.finalistsCount * expectedGroups.length} finalists total for gender-separated events`
        }, { status: 400 });
      }
    } else {
      // For non-gender-separated events, total should be finalistsCount
      if (contestantIds.length !== event.finalistsCount) {
        return NextResponse.json({ 
          error: `Must select exactly ${event.finalistsCount} finalists` 
        }, { status: 400 });
      }
    }

    // Delete existing manual selections for this event
    await prisma.manualFinalistSelection.deleteMany({
      where: { eventId: eventId }
    });

    // Create new manual selections
    const selections = await prisma.manualFinalistSelection.createMany({
      data: contestantIds.map((contestantId: number) => ({
        eventId: eventId,
        contestantId: contestantId
      }))
    });

    // Open final-rank and print sheets redraw with the new finalist list.
    await notifyJudgeViews(request, eventId, "scores");

    return NextResponse.json({ 
      success: true, 
      message: `Successfully selected ${selections.count} finalists`,
      selections: selections.count
    });

  } catch (error) {
    console.error("Error saving manual finalist selection:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const eventId = searchParams.get('eventId');

    if (!eventId) {
      return NextResponse.json({ error: "Event ID is required" }, { status: 400 });
    }

    const selections = await prisma.manualFinalistSelection.findMany({
      where: { eventId: parseInt(eventId) },
      include: {
        contestant: {
          select: {
            id: true,
            name: true,
            number: true,
            sex: true
          }
        }
      }
    });

    return NextResponse.json({ selections });

  } catch (error) {
    console.error("Error fetching manual finalist selections:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}