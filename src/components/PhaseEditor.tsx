"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ChevronDown, ChevronUp, GripVertical, Plus, Trash2 } from "lucide-react";
import {
  type EventPhase,
  DEFAULT_PHASES,
  makePhaseId,
  normalizePhaseId,
  normalizePhasesInput,
} from "@/lib/phases";

// The phase editor used when adding or editing a contest.
//
// The admin types the phases this contest runs in, one input each, can add or
// delete them, and can drag a row up or down to change the order (or use the
// small arrow buttons). The order of the rows is the order the phases are shown
// in everywhere else (criteria, judge sheet, results).
//
// Each row keeps a stable id behind the name. Reordering only moves the rows
// around, it never touches the ids, so the criteria and scores already stored
// for a phase stay attached to it. Saving under the same id also means a rename
// never detaches them.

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
  // The phase id being dragged, and the row it is currently hovering over
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);

  const phases = value.length > 0 ? value : DEFAULT_PHASES;

  const updateName = (index: number, name: string) => {
    const next = phases.map((phase, i) => (i === index ? { ...phase, name } : phase));
    onChange(next);
  };

  const removePhase = (index: number) => {
    if (phases.length <= 1) return;
    onChange(phases.filter((_, i) => i !== index));
  };

  // Move one phase to another position. Only the order changes: every phase
  // carries its own id along, so criteria and scores stay with it.
  const movePhase = (from: number, to: number) => {
    if (from === to || from < 0 || to < 0) return;
    if (from >= phases.length || to >= phases.length) return;
    const next = [...phases];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    onChange(next);
  };

  const moveById = (fromId: string, toId: string) => {
    if (fromId === toId) return;
    movePhase(
      phases.findIndex((phase) => phase.id === fromId),
      phases.findIndex((phase) => phase.id === toId)
    );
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
        Drag a phase by its handle (or use the arrows) to change the order. Moving a phase keeps
        its criteria and scores. A phase that already has scores cannot be deleted.
      </div>

      <ul className="space-y-2">
        {phases.map((phase, index) => {
          const locked = lockedPhaseIds.includes(phase.id);
          const isDragging = draggedId === phase.id;
          const isOver = overId === phase.id && draggedId !== null && draggedId !== phase.id;

          return (
            <li
              key={phase.id}
              className={`flex items-center gap-2 rounded-md p-1 transition-colors ${
                isDragging ? "opacity-50" : ""
              } ${isOver ? "bg-accent ring-2 ring-primary/40" : ""}`}
              onDragOver={(e) => {
                if (!draggedId) return;
                // Needed so the browser allows the drop and shows the target row
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                if (overId !== phase.id) setOverId(phase.id);
              }}
              onDragLeave={(e) => {
                // Ignore the flicker as the pointer crosses the row's own children
                if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
                setOverId((current) => (current === phase.id ? null : current));
              }}
              onDrop={(e) => {
                e.preventDefault();
                const fromId = draggedId || e.dataTransfer.getData("text/plain");
                if (fromId) moveById(fromId, phase.id);
                setDraggedId(null);
                setOverId(null);
              }}
            >
              <span
                role="button"
                tabIndex={-1}
                aria-label={`Drag to reorder phase ${phase.name || index + 1}`}
                title="Drag to change the order"
                draggable={phases.length > 1}
                className="cursor-grab active:cursor-grabbing touch-none text-muted-foreground hover:text-foreground"
                onDragStart={(e) => {
                  setDraggedId(phase.id);
                  setOverId(null);
                  e.dataTransfer.effectAllowed = "move";
                  // The id travels with the drag, so a drop lands on the right phase
                  e.dataTransfer.setData("text/plain", phase.id);
                }}
                onDragEnd={() => {
                  setDraggedId(null);
                  setOverId(null);
                }}
              >
                <GripVertical className="w-4 h-4" />
              </span>

              <span className="w-5 text-xs text-muted-foreground">{index + 1}.</span>

              <Input
                aria-label={`Phase ${index + 1} name`}
                placeholder="Phase name, e.g. Preliminary"
                value={phase.name}
                onChange={(e) => updateName(index, e.target.value)}
              />

              <div className="flex flex-col">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-5 w-6"
                  aria-label={`Move phase ${phase.name || index + 1} up`}
                  title="Move up"
                  disabled={index === 0}
                  onClick={() => movePhase(index, index - 1)}
                >
                  <ChevronUp className="w-4 h-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-5 w-6"
                  aria-label={`Move phase ${phase.name || index + 1} down`}
                  title="Move down"
                  disabled={index === phases.length - 1}
                  onClick={() => movePhase(index, index + 1)}
                >
                  <ChevronDown className="w-4 h-4" />
                </Button>
              </div>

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
