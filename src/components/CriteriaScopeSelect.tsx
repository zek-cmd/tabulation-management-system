"use client";

// Tick which criteria the judge's sheet shows when the event submits one
// criteria at a time.
//
// Nothing ticked means every criteria of this phase, one at a time - the
// setting as it has always worked. Ticking a main criteria brings in its whole
// block; opening the block lets the admin tick single sub-criteria instead,
// which is what a pageant needs while only a few boxes are being scored.
//
// The criteria listed are the ones this event (and phase) already has, so the
// admin must create the criteria first; a new event has none yet.

import { useEffect, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { getApiUrl } from "@/lib/api";
import { parseCriteriaScope } from "@/lib/criteriaScope";

type SubCriteria = { id: number; name: string; weight?: number | null };
type MainCriteria = { id: number; name: string; subCriterias?: SubCriteria[] };

interface CriteriaScopeSelectProps {
  eventId: number;
  phase?: string | null;
  value: number[];
  onChange: (ids: number[]) => void;
}

export default function CriteriaScopeSelect({ eventId, phase, value, onChange }: CriteriaScopeSelectProps) {
  const [criteria, setCriteria] = useState<MainCriteria[]>([]);
  const [loading, setLoading] = useState(true);
  // Which main blocks are opened to show their sub-criteria
  const [expanded, setExpanded] = useState<number[]>([]);
  const selected = parseCriteriaScope(value);

  useEffect(() => {
    let cancelled = false;
    const url = phase
      ? `/api/admin/criteria?eventId=${eventId}&phase=${encodeURIComponent(phase)}`
      : `/api/admin/criteria?eventId=${eventId}`;
    setLoading(true);
    fetch(getApiUrl(url))
      .then(r => (r.ok ? r.json() : []))
      .then((list: MainCriteria[]) => {
        if (cancelled) return;
        setCriteria(Array.isArray(list) ? list : []);
      })
      .catch(() => {
        if (!cancelled) setCriteria([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [eventId, phase]);

  // Ticking a main block clears its single sub-ticks, since the whole block is
  // in now. Unticking it clears the sub-ticks too.
  const toggleMain = (main: MainCriteria) => {
    const subIds = (main.subCriterias ?? []).map(s => s.id);
    if (selected.includes(main.id)) {
      onChange(selected.filter(x => x !== main.id && !subIds.includes(x)));
      return;
    }
    onChange([...selected.filter(x => !subIds.includes(x)), main.id]);
  };

  const toggleExpanded = (id: number) => {
    setExpanded(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  };

  // Ticking a sub-criteria means only those sub-criteria of that main block
  // show, so the main block itself stops being ticked.
  const toggleSub = (mainId: number, subId: number) => {
    if (selected.includes(subId)) {
      onChange(selected.filter(x => x !== subId));
      return;
    }
    onChange([...selected.filter(x => x !== mainId), subId]);
  };

  if (loading) {
    return <p className="text-xs text-muted-foreground">Loading the criteria...</p>;
  }

  if (!criteria.length) {
    return (
      <p className="text-xs text-muted-foreground">
        This event has no criteria yet. Add them in the Criteria tab, then come back here to pick.
      </p>
    );
  }

  return (
    <div className="space-y-2">
      <div className="rounded-md border divide-y max-h-64 overflow-auto">
        {criteria.map(main => {
          const subs = main.subCriterias ?? [];
          const open = expanded.includes(main.id);
          const wholeBlock = selected.includes(main.id);
          const tickedSubs = subs.filter(s => selected.includes(s.id));
          return (
            <div key={main.id}>
              <div className="flex items-start gap-2 px-2.5 py-2 hover:bg-muted/50">
                {subs.length > 0 ? (
                  <button
                    type="button"
                    className="mt-0.5 text-muted-foreground hover:text-foreground"
                    onClick={() => toggleExpanded(main.id)}
                    aria-label={open ? `Hide sub-criteria of ${main.name}` : `Show sub-criteria of ${main.name}`}
                  >
                    {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                  </button>
                ) : (
                  <span className="mt-0.5 h-4 w-4" />
                )}
                <label className="flex items-start gap-2 text-sm cursor-pointer min-w-0 flex-1">
                  <input
                    type="checkbox"
                    className="mt-0.5 h-4 w-4 accent-primary"
                    checked={wholeBlock}
                    onChange={() => toggleMain(main)}
                  />
                  <span className="min-w-0">
                    <span className="font-medium break-words">{main.name}</span>
                    <span className="block text-[11px] text-muted-foreground">
                      {subs.length === 0
                        ? "No sub-criteria"
                        : wholeBlock
                          ? `Whole block: ${subs.length} sub-criteria`
                          : tickedSubs.length > 0
                            ? `${tickedSubs.length} of ${subs.length} sub-criteria ticked`
                            : `${subs.length} sub-criteria`}
                    </span>
                  </span>
                </label>
              </div>
              {open && subs.length > 0 && (
                <div className="border-t bg-muted/20 pl-9 pr-2.5 py-1.5 space-y-0.5">
                  {subs.map(sub => (
                    <label key={sub.id} className="flex items-start gap-2 text-sm cursor-pointer py-1">
                      <input
                        type="checkbox"
                        className="mt-0.5 h-4 w-4 accent-primary"
                        checked={selected.includes(sub.id)}
                        onChange={() => toggleSub(main.id, sub.id)}
                      />
                      <span className="min-w-0 break-words">{sub.name}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {selected.length === 0
            ? "Nothing ticked: the judge goes through every criteria, one at a time."
            : `${selected.length} ticked: the judge sees only these, one at a time.`}
        </p>
        {selected.length > 0 && (
          <button
            type="button"
            className="text-xs font-medium text-primary hover:underline shrink-0"
            onClick={() => onChange([])}
          >
            Use all
          </button>
        )}
      </div>
    </div>
  );
}
