"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Plus, Trash2 } from "lucide-react";
import {
  type EventPhase,
  DEFAULT_PHASES,
  makePhaseId,
  normalizePhaseId,
  normalizePhasesInput,
} from "@/lib/phases";

// The phase editor used when adding or editing a contest.
//
// The admin types the phases this contest runs in, one input each, and can add
// or delete them. The order of the rows is the order the phases are shown in
// everywhere else (criteria, judge sheet, results).
//
// Each row keeps a stable id behind the name. Saving under the same id means a
// rename never detaches the criteria and scores already stored for it.

type Props = {
  value: EventPhase[];
  onChange: (phases: EventPhase[]) => void;
  /** Phases that already hold scores cannot be deleted. */
  lockedPhaseIds?: string[];
  error?: string;
};

export function PhaseEditor({ value, onChange, lockedPhaseIds = [], error }: Props) {
  // Text being typed in the box at the bottom, before it becomes a phase
  const [draft, setDraft] = useState("");

  const phases = value.length > 0 ? value : DEFAULT_PHASES;

  const updateName = (index: number, name: string) => {
    const next = phases.map((phase, i) => (i === index ? { ...phase, name } : phase));
    onChange(next);
  };

  const removePhase = (index: number) => {
    if (phases.length <= 1) return;
    onChange(phases.filter((_, i) => i !== index));
  };

  const addPhase = () => {
    const name = draft.trim();
    if (!name) return;

    // Typing a name that is already there adds nothing twice
    const exists = phases.some(
      (phase) => phase.name.trim().toLowerCase() === name.toLowerCase()
    );
    if (exists) {
      setDraft("");
      return;
    }

    const id = makePhaseId(name, phases.map((phase) => phase.id));
    onChange([...phases, { id, name }]);
    setDraft("");
  };

  // A blank name would leave the phase unlabeled, so it is filled in from the id
  const tidy = () =>
    onChange(
      normalizePhasesInput(
        phases.map((phase) => ({
          id: normalizePhaseId(phase.id) || makePhaseId(phase.name, []),
          name: phase.name,
        }))
      )
    );

  return (
    <div className="space-y-2 rounded border p-3" onBlur={tidy}>
      <div className="text-sm font-medium">Phases of this contest</div>
      <div className="text-xs text-muted-foreground">
        Add the phases in the order you want them used, for example Preliminary then Final.
        A phase that already has scores cannot be deleted.
      </div>

      <ul className="space-y-2">
        {phases.map((phase, index) => {
          const locked = lockedPhaseIds.includes(phase.id);
          return (
            <li key={phase.id} className="flex items-center gap-2">
              <span className="w-5 text-xs text-muted-foreground">{index + 1}.</span>
              <Input
                aria-label={`Phase ${index + 1} name`}
                placeholder="Phase name, e.g. Preliminary"
                value={phase.name}
                onChange={(e) => updateName(index, e.target.value)}
              />
              <Button
                type="button"
                variant="destructive"
                size="icon"
                aria-label={`Delete phase ${phase.name || index + 1}`}
                title={
                  locked
                    ? "This phase already has scores, so it cannot be deleted."
                    : "Delete this phase"
                }
                disabled={phases.length <= 1 || locked}
                onClick={() => removePhase(index)}
              >
                <Trash2 className="w-4 h-4" />
              </Button>
            </li>
          );
        })}
      </ul>

      <div className="flex items-center gap-2">
        <Input
          aria-label="New phase name"
          placeholder="New phase name"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            // Enter adds the phase instead of submitting the whole event form
            if (e.key === "Enter") {
              e.preventDefault();
              addPhase();
            }
          }}
        />
        <Button type="button" size="sm" onClick={addPhase} disabled={!draft.trim()}>
          <Plus className="w-4 h-4 mr-2" />
          Add phase
        </Button>
      </div>

      {error && <div className="text-destructive text-sm">{error}</div>}
    </div>
  );
}
