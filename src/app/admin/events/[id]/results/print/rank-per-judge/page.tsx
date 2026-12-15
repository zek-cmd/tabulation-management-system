"use client";
import { getApiUrl } from "@/lib/api";
import React, { useEffect, useState, useMemo } from "react";
import { RankPerJudgeTable } from "@/components/RankPerJudgeTable";
import { PrintHeader } from "@/components/print-header";
import { useRealtimeData } from "@/lib/useRealtimeData";
import { useParams, useSearchParams } from "next/navigation";

export default function PrintRankPerJudgePage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const eventId = Array.isArray(params.id) ? params.id[0] : params.id;
  const [event, setEvent] = useState<{ id: number, name: string } | null>(null);
  const [judges, setJudges] = useState<{ id: number, name: string, number: number }[]>([]);
  const [eventSettings, setEventSettings] = useState<{separateGenders: boolean, genderOrder?: string, genders?: unknown, finalistsCount: number, currentPhase: string, hasTwoPhases: boolean, phases?: unknown} | null>(null);
  const [loading, setLoading] = useState(true);
  // Redraws the page whenever the admin edits anything for this event
  // (institution, venue, logo, judges, criteria, scores) so a printed copy is never stale.
  const realtimeVersion = useRealtimeData(eventId);

  // The admin chooses on the Results page whether the printed sheet lists every
  // contestant or only the strongest few of each gender category.
  const showTop = searchParams.get('view') === 'top';

  // Determine phase: use parameter if provided, otherwise use event's current phase
  const phase = useMemo(() => {
    const phaseParam = searchParams.get('phase');
    if (phaseParam) return phaseParam;
    // When no phase specified, use the event's current phase
    return eventSettings?.currentPhase || 'PRELIMINARY';
  }, [searchParams, eventSettings?.currentPhase]);

  useEffect(() => {
    if (!eventId) return;
    
    // Fetch both raw scores and event settings
    Promise.all([
      fetch(getApiUrl(`/api/raw-scores?eventId=${eventId}&phase=${phase}`)).then(res => res.json()),
      fetch(getApiUrl(`/api/admin/events/${eventId}`)).then(res => res.json())
    ]).then(([scoresData, eventData]) => {
      setEvent(scoresData.event || null);
      setJudges(scoresData.judges || []);
      setEventSettings({
        separateGenders: eventData.separateGenders || false,
    genderOrder: eventData.genderOrder || undefined,
    genders: eventData.genders || undefined,
        finalistsCount: eventData.finalistsCount || 5,
        currentPhase: eventData.currentPhase || 'PRELIMINARY',
        hasTwoPhases: eventData.hasTwoPhases || false,
        phases: eventData.phases || null
      });
      setLoading(false);
    });
  }, [eventId, phase, realtimeVersion]);

  if (loading) return <div className="p-8 text-center">Loading...</div>;

  function isEventType(event: unknown): event is { name: string; date: string; institutionName?: string; institutionAddress?: string; venue?: string; logoUrl?: string | null } {
    if (typeof event !== 'object' || event === null) return false;
    const e = event as { name?: unknown; date?: unknown };
    return typeof e.name === 'string' && typeof e.date === 'string';
  }

  return (
    <div className="print-sheet min-h-screen p-8 bg-white text-black [&_*]:border-neutral-300 flex flex-col items-center">
      <PrintHeader event={isEventType(event) ? event : null} />
      <div className="w-full max-w-5xl">
        <h1 className="text-2xl font-bold mb-4 text-center">Rank per Judge</h1>
        <RankPerJudgeTable
          eventId={parseInt(eventId!)}
          phase={phase}
          eventSettings={eventSettings}
          show={showTop ? "top" : "all"}
          topCount={(eventSettings?.finalistsCount ?? 0) > 0 ? eventSettings!.finalistsCount : 5}
        />
        {/* Judges Footer: 3 per row */}
        <div className="w-full mt-16 print:mt-12 flex flex-col items-center">
          {Array.from({ length: Math.ceil(judges.length / 3) }).map((_, rowIdx) => (
            <div key={rowIdx} className="flex flex-row justify-center gap-12 mb-8 w-full">
              {judges.slice(rowIdx * 3, rowIdx * 3 + 3).map((judge) => (
                <div key={judge.id} className="flex flex-col items-center w-72">
                  <div className="w-full border-t border-black mb-1" style={{ minWidth: 200 }} />
                  <div className="w-full text-center font-medium text-sm">{judge.name}</div>
                  <div className="w-full text-center text-xs text-muted-foreground mt-0.5">Judge {judge.number}</div>
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}