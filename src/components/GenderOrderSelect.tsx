"use client";

import React, { useState } from "react";
import { GripVertical, Plus, X, ChevronUp, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cleanGenderLabel, parseGenderList } from "@/lib/gender";

// The event's gender labels, in display order. The admin drags a row by its
// handle to reorder the groups (that order becomes the event's genderOrder),
// adds their own labels, and removes labels they no longer want. Up/down
// buttons do the same job on touch screens where dragging is fiddly.
//
// Props: `genders` is the current list (array). `value`/`onChange` with a
// comma-separated string are still accepted for older callers: the string is
// parsed into the list, and onChange receives the new list joined, unless
// the caller expects an array (detected from the value's type).

interface GenderOrderSelectProps {
  id?: string;
  value: string | string[];
  onChange: (value: any) => void;
  disabled?: boolean;
}

export function GenderOrderSelect({ id, value, onChange, disabled }: GenderOrderSelectProps) {
  const list = parseGenderList(value);
  const emit = (next: string[]) => {
    onChange(Array.isArray(value) ? next : next.join(","));
  };

  const [draft, setDraft] = useState("");
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);

  const move = (from: number, to: number) => {
    if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return;
    const next = [...list];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    emit(next);
  };

  const addDraft = () => {
    const label = cleanGenderLabel(draft);
    if (!label) return;
    if (list.some((g) => g.toLowerCase() === label.toLowerCase())) {
      setDraft("");
      return;
    }
    emit([...list, label]);
    setDraft("");
  };

  const removeAt = (index: number) => {
    if (list.length <= 1) return;
    emit(list.filter((_, i) => i !== index));
  };

  return (
    <div id={id} className="space-y-2">
      <p className="text-xs text-muted-foreground">
        Drag to arrange the order judges see. Add your own gender labels below.
      </p>
      <ul className="space-y-1.5">
        {list.map((label, index) => (
          <li
            key={`${label}-${index}`}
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
            <span className="text-sm font-medium">{index + 1}. {label}</span>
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
                disabled={disabled || index === list.length - 1}
                onClick={() => move(index, index + 1)}
                aria-label={`Move ${label} down`}
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-6 w-6 text-destructive"
                disabled={disabled || list.length <= 1}
                onClick={() => removeAt(index)}
                aria-label={`Remove ${label}`}
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </span>
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <Input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addDraft();
            }
          }}
          placeholder="Add a gender, e.g. Non-binary"
          disabled={disabled}
          maxLength={40}
        />
        <Button type="button" variant="outline" size="sm" onClick={addDraft} disabled={disabled || !draft.trim()}>
          <Plus className="h-4 w-4 mr-1" /> Add
        </Button>
      </div>
    </div>
  );
}
