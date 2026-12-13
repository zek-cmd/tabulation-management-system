"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectTrigger, SelectContent, SelectItem, SelectValue } from "@/components/ui/select";
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogCancel, AlertDialogAction } from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import { getApiUrl } from "@/lib/api";
import { isMultiPhase, phaseLabel, phaseOptions, type EventPhase } from "@/lib/phases";
import { awardPoints, type SpecialAwardRow } from "@/lib/specialAwards";
import { Trophy, Edit, Trash2, Plus } from "lucide-react";

type Event = {
  id: number;
  name: string;
  hasTwoPhases?: boolean;
  phases?: EventPhase[] | null;
  currentPhase?: string;
};

type Contestant = {
  id: number;
  number: number;
  name: string;
  grade?: string | null;
};

interface SpecialAwardsTabProps {
  event: Event;
  currentPhase?: string;
}

export function SpecialAwardsTab({ event, currentPhase }: SpecialAwardsTabProps) {
  const phases = phaseOptions(event);
  const multiPhase = isMultiPhase(event);
  const [selectedPhase, setSelectedPhase] = useState<string>(currentPhase || phases[0]?.id || "PRELIMINARY");

  const [awards, setAwards] = useState<SpecialAwardRow[]>([]);
  const [contestants, setContestants] = useState<Contestant[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  // Name, percentage and ticked candidates of the award being written.
  const [addOpen, setAddOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPercentage, setNewPercentage] = useState("");
  const [newWinners, setNewWinners] = useState<number[]>([]);

  const [editOpen, setEditOpen] = useState(false);
  const [editing, setEditing] = useState<SpecialAwardRow | null>(null);
  const [editName, setEditName] = useState("");
  const [editPercentage, setEditPercentage] = useState("");
  const [editWinners, setEditWinners] = useState<number[]>([]);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState<SpecialAwardRow | null>(null);

  const fetchAwards = useCallback(() => {
    if (!event?.id) return;
    setLoading(true);
    fetch(getApiUrl(`/api/admin/special-awards?eventId=${event.id}&phase=${selectedPhase}`))
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((data: SpecialAwardRow[]) => {
        setAwards(Array.isArray(data) ? data : []);
        setLoading(false);
      })
      .catch(() => {
        setAwards([]);
        setLoading(false);
      });
  }, [event?.id, selectedPhase]);

  useEffect(() => {
    fetchAwards();
  }, [fetchAwards]);

  useEffect(() => {
    if (!event?.id) return;
    fetch(getApiUrl(`/api/admin/contestants?eventId=${event.id}`))
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((data: Contestant[]) => setContestants(Array.isArray(data) ? data : []))
      .catch(() => setContestants([]));
  }, [event?.id]);

  const sortedContestants = [...contestants].sort((a, b) => a.number - b.number);

  const toggleWinner = (list: number[], id: number) =>
    list.includes(id) ? list.filter((value) => value !== id) : [...list, id];

  const isValidPercentage = (value: string) => {
    const parsed = Number(value);
    return value.trim() !== "" && Number.isFinite(parsed) && parsed > 0 && parsed <= 100;
  };

  const handleAdd = async () => {
    if (!newName.trim()) {
      toast.error("Give the award a name");
      return;
    }
    if (!isValidPercentage(newPercentage)) {
      toast.error("Enter a percentage between 0.1 and 100");
      return;
    }
    if (newWinners.length === 0) {
      toast.error("Select at least one candidate");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch(getApiUrl("/api/admin/special-awards"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventId: event.id,
          name: newName.trim(),
          percentage: Number(newPercentage),
          phase: selectedPhase,
          contestantIds: newWinners,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data?.error || "Failed to add the award");
        return;
      }
      toast.success(`${newName.trim()} added - ${Number(newPercentage)} points to ${newWinners.length} candidate(s)`);
      setAddOpen(false);
      setNewName("");
      setNewPercentage("");
      setNewWinners([]);
      fetchAwards();
    } catch {
      toast.error("Failed to add the award");
    } finally {
      setSaving(false);
    }
  };

  const openEdit = (award: SpecialAwardRow) => {
    setEditing(award);
    setEditName(award.name);
    setEditPercentage(String(award.percentage));
    setEditWinners([...award.contestantIds]);
    setEditOpen(true);
  };

  const handleEdit = async () => {
    if (!editing) return;
    if (!editName.trim()) {
      toast.error("Give the award a name");
      return;
    }
    if (!isValidPercentage(editPercentage)) {
      toast.error("Enter a percentage between 0.1 and 100");
      return;
    }
    if (editWinners.length === 0) {
      toast.error("Select at least one candidate");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch(getApiUrl("/api/admin/special-awards"), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: editing.id,
          name: editName.trim(),
          percentage: Number(editPercentage),
          contestantIds: editWinners,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data?.error || "Failed to save the award");
        return;
      }
      toast.success("Award saved");
      setEditOpen(false);
      setEditing(null);
      fetchAwards();
    } catch {
      toast.error("Failed to save the award");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setSaving(true);
    try {
      const res = await fetch(getApiUrl(`/api/admin/special-awards?id=${deleting.id}`), { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data?.error || "Failed to delete the award");
        return;
      }
      toast.success("Award removed");
      setDeleteOpen(false);
      setDeleting(null);
      fetchAwards();
    } catch {
      toast.error("Failed to delete the award");
    } finally {
      setSaving(false);
    }
  };

  const nameOf = (contestantId: number) => {
    const found = contestants.find((c) => c.id === contestantId);
    return found ? `#${found.number} ${found.name}` : `Contestant ${contestantId}`;
  };

  // The list of candidates with a tick box, shared by the add and edit dialogs.
  const renderPicker = (selected: number[], onToggle: (id: number) => void) => (
    <div className="max-h-64 overflow-y-auto rounded border p-2 space-y-1">
      {sortedContestants.length === 0 ? (
        <p className="text-sm text-muted-foreground py-2">No contestants yet. Add them in the Contestants tab.</p>
      ) : (
        sortedContestants.map((contestant) => (
          <label
            key={contestant.id}
            className="flex items-center gap-2 rounded px-2 py-1 text-sm hover:bg-muted/60 cursor-pointer"
          >
            <input
              type="checkbox"
              className="h-4 w-4"
              checked={selected.includes(contestant.id)}
              onChange={() => onToggle(contestant.id)}
            />
            <span className="font-medium">#{contestant.number}</span>
            <span>{contestant.name}</span>
            {contestant.grade && <span className="text-xs italic text-muted-foreground">{contestant.grade}</span>}
          </label>
        ))
      )}
    </div>
  );

  return (
    <div className="h-full min-h-0 flex flex-col">
      <div className="sticky top-0 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 z-30 border-b flex-shrink-0 py-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-semibold text-lg">
            <Trophy className="w-5 h-5 text-amber-500" />
            <span>Special Awards</span>
          </div>
          <div className="flex items-center gap-2">
            {multiPhase && phases.length > 1 && (
              <Select value={selectedPhase} onValueChange={setSelectedPhase}>
                <SelectTrigger className="w-40" size="sm">
                  <SelectValue placeholder="Award phase" />
                </SelectTrigger>
                <SelectContent>
                  {phases.map((phase) => (
                    <SelectItem key={phase.id} value={phase.id}>
                      {phase.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            <Dialog
              open={addOpen}
              onOpenChange={(open) => {
                setAddOpen(open);
                if (!open) {
                  setNewName("");
                  setNewPercentage("");
                  setNewWinners([]);
                }
              }}
            >
              <Button onClick={() => setAddOpen(true)} size="sm">
                <Plus className="mr-1 h-4 w-4" /> Add Award
              </Button>
              <DialogContent className="w-full max-w-lg">
                <DialogHeader>
                  <DialogTitle>Add Special Award</DialogTitle>
                </DialogHeader>
                <div className="space-y-4 pt-2">
                  <div>
                    <label className="text-sm font-medium">Award name</label>
                    <Input
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder="Most Facebook Reaction"
                      autoFocus
                    />
                  </div>
                  <div>
                    <label className="text-sm font-medium">Percentage (added as points)</label>
                    <Input
                      type="number"
                      min="0.1"
                      max="100"
                      step="0.1"
                      value={newPercentage}
                      onChange={(e) => setNewPercentage(e.target.value)}
                      placeholder="5"
                    />
                    <p className="mt-1 text-xs text-muted-foreground">
                      An award worth {newPercentage || "5"} adds {awardPoints(Number(newPercentage) || 5).toFixed(2)} points
                      to the weighted score of each qualified candidate.
                    </p>
                  </div>
                  <div>
                    <div className="flex items-center justify-between">
                      <label className="text-sm font-medium">Qualified candidates</label>
                      <span className="text-xs text-muted-foreground">{newWinners.length} selected</span>
                    </div>
                    {renderPicker(newWinners, (id) => setNewWinners((prev) => toggleWinner(prev, id)))}
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button variant="outline" onClick={() => setAddOpen(false)} disabled={saving}>
                      Cancel
                    </Button>
                    <Button onClick={handleAdd} disabled={saving}>
                      {saving ? "Saving..." : "Add Award"}
                    </Button>
                  </div>
                </div>
              </DialogContent>
            </Dialog>
          </div>
        </div>
      </div>

      <div data-keep-scroll="admin-special-awards" className="flex-1 overflow-y-auto pt-2">
        {loading ? (
          <div className="text-center py-8">Loading awards...</div>
        ) : awards.length === 0 ? (
          <Card className="p-4 text-sm text-muted-foreground">
            No special awards yet. Click <span className="font-medium">Add Award</span> to create one, for example
            &quot;Most Facebook Reaction&quot; worth 5%.
          </Card>
        ) : (
          <div className="space-y-2">
            {awards.map((award) => (
              <Card key={award.id} className="p-2 rounded shadow-none">
                <div className="flex flex-wrap items-start justify-between gap-2 p-1">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Trophy className="w-4 h-4 text-amber-500" />
                      <span className="font-semibold">{award.name}</span>
                      <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
                        +{awardPoints(award.percentage).toFixed(2)} pts
                      </span>
                      {multiPhase && (
                        <span className="text-xs text-muted-foreground">{phaseLabel(phases, award.phase)}</span>
                      )}
                    </div>
                    <div className="mt-1 text-sm text-muted-foreground">
                      {award.contestantIds.length === 0 ? (
                        "No qualified candidates"
                      ) : (
                        award.contestantIds.map(nameOf).join(", ")
                      )}
                    </div>
                  </div>
                  <div className="flex gap-1">
                    <Button variant="outline" size="icon" title="Edit award" onClick={() => openEdit(award)}>
                      <Edit />
                    </Button>
                    <Button
                      variant="outline"
                      size="icon"
                      title="Delete award"
                      onClick={() => {
                        setDeleting(award);
                        setDeleteOpen(true);
                      }}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="w-full max-w-lg">
          <DialogHeader>
            <DialogTitle>Edit Special Award</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 pt-2">
            <div>
              <label className="text-sm font-medium">Award name</label>
              <Input value={editName} onChange={(e) => setEditName(e.target.value)} />
            </div>
            <div>
              <label className="text-sm font-medium">Percentage (added as points)</label>
              <Input
                type="number"
                min="0.1"
                max="100"
                step="0.1"
                value={editPercentage}
                onChange={(e) => setEditPercentage(e.target.value)}
              />
              <p className="mt-1 text-xs text-muted-foreground">
                Adds {awardPoints(Number(editPercentage) || 0).toFixed(2)} points to each qualified candidate.
              </p>
            </div>
            <div>
              <div className="flex items-center justify-between">
                <label className="text-sm font-medium">Qualified candidates</label>
                <span className="text-xs text-muted-foreground">{editWinners.length} selected</span>
              </div>
              {renderPicker(editWinners, (id) => setEditWinners((prev) => toggleWinner(prev, id)))}
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setEditOpen(false)} disabled={saving}>
                Cancel
              </Button>
              <Button onClick={handleEdit} disabled={saving}>
                {saving ? "Saving..." : "Save"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete &quot;{deleting?.name}&quot;?</AlertDialogTitle>
          </AlertDialogHeader>
          <p className="text-sm text-muted-foreground">
            The bonus points are removed from its qualified candidates&apos; scores. This cannot be undone.
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <AlertDialogCancel disabled={saving}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} disabled={saving}>
              {saving ? "Removing..." : "Delete"}
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
