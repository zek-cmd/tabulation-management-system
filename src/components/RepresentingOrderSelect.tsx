"use client";

import React, { useState } from "react";
import { GripVertical, ChevronUp, ChevronDown, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

// The admin's own order for an event's representing groups.
//
// Every group the contestants actually use is listed, in the order the judges'
// sheet should show them. Drag a row by its handle (or use the up/down buttons
// on a touch screen) to arrange them. Groups missing from the saved order wait
// at the end, A to Z, so a new group never disappears.
//
// Props: `labels` are the groups the contestants use right now, `value` is the
// saved order (may be shorter than `labels`), and `onChange` receives the new
// full order as a plain array.

interface RepresentingOrderSelectProps {
  id?: string;
  labels: string[];
  value: string[];
  onChange: (value: string[]) => void;
  disabled?: boolean;
}

export function RepresentingOrderSelect({ id, labels, value, onChange, disabled }: RepresentingOrderSelectProps) {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);

  // The order actually shown: the saved order first, then any group it missed.
  const shown = (() => {
    const used = new Set<string>();
    const ordered: string[] = [];
    for (const label of value) {
      const match = labels.find((entry) => entry.toLowerCase() === label.toLowerCase());
      if (match && !used.has(match)) {
        used.add(match);
        ordered.push(match);
      }
    }
    for (const label of labels) {
      if (!used.has(label)) {
        used.add(label);
        ordered.push(label);
      }
    }
    return ordered;
  })();

  const move = (from: number, to: number) => {
    if (from === to || from < 0 || to < 0 || from >= shown.length || to >= shown.length) return;
    const next = [...shown];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    onChange(next);
  };

  if (labels.length === 0) {
    return (
      <p id={id} className="text-xs text-muted-foreground">
        No contestant has a representing group yet. Add some in the Contestants tab,
        then come back to arrange the order.
      </p>
    );
  }

  return (
    <div id={id} className="space-y-2">
      <p className="text-xs text-muted-foreground">
        Drag to arrange the order judges see. Groups you do not move stay A to Z after these.
      </p>
      <ul className="space-y-1.5">
        {shown.map((label, index) => (
          <li
            key={label}
            draggable={!disabled}
            onDragStart={(e) => {
              setDragIndex(index);
              e.dataTransfer.effectAllowed = "move";
              e.dataTransfer.setData("text/plain", String(index));
            }}
            onDragEnd={() => {
              setDragIndex(null);
              setOverIndex(null);
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setOverIndex(index);
            }}
            onDrop={(e) => {
              e.preventDefault();
              const from = dragIndex ?? Number(e.dataTransfer.getData("text/plain"));
              if (!Number.isNaN(from)) move(from, index);
              setDragIndex(null);
              setOverIndex(null);
            }}
            className={[
              "flex items-center gap-1.5 rounded-md border bg-background px-2 py-1.5",
              dragIndex === index ? "opacity-40" : "",
              overIndex === index && dragIndex !== index ? "border-primary ring-1 ring-primary/40" : "",
            ].join(" ")}
          >
            <span
              className="cursor-grab active:cursor-grabbing text-muted-foreground touch-none"
              title="Drag to reorder"
              aria-hidden="true"
            >
              <GripVertical className="h-4 w-4" />
            </span>
            <span className="text-sm font-medium truncate">{index + 1}. {label}</span>
            <span className="ml-auto flex items-center gap-0.5">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-6 w-6"
                disabled={disabled || index === 0}
                onClick={() => move(index, index - 1)}
                aria-label={`Move ${label} up`}
              >
                <ChevronUp className="h-3.5 w-3.5" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-6 w-6"
                disabled={disabled || index === shown.length - 1}
                onClick={() => move(index, index + 1)}
                aria-label={`Move ${label} down`}
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </Button>
            </span>
          </li>
        ))}
      </ul>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled}
        onClick={() => onChange([])}
      >
        <RotateCcw className="h-4 w-4 mr-1" /> Use A to Z order
      </Button>
    </div>
  );
}
