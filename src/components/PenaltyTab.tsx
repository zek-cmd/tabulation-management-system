"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogClose, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import { getApiUrl } from "@/lib/api";
import { Edit, Plus, Trash2, Users, AlertTriangle, Check } from "lucide-react";

type Event = {
  id: number;
  name: string;
  /** A pageant has representing groups, so the picker can tick a whole group */
  eventType?: string;
};

type Penalty = {
  id: number;
  name: string;
  points: number;
  contestantIds: number[];
};

type Contestant = {
  id: number;
  number: number;
  name: string;
  grade?: string;
};

interface PenaltyTabProps {
  event: Event;
}

/**
 * The admin's own list of penalties for this event: a name and how many points it
 * takes off. Under each penalty the contestants who were given it are ticked, so
 * the points can be taken off their final score.
 */
export function PenaltyTab({ event }: PenaltyTabProps) {
  const eventId = event.id;
  const [penalties, setPenalties] = useState<Penalty[]>([]);
  const [contestants, setContestants] = useState<Contestant[]>([]);
  const [loading, setLoading] = useState(true);

  // Add penalty
  const [addOpen, setAddOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPoints, setNewPoints] = useState("");
  const [addError, setAddError] = useState("");

  // Edit penalty
  const [editing, setEditing] = useState<Penalty | null>(null);
  const [editName, setEditName] = useState("");
  const [editPoints, setEditPoints] = useState("");
  const [editError, setEditError] = useState("");

  // Delete penalty
  const [deleting, setDeleting] = useState<Penalty | null>(null);

  // Who was given one penalty
  const [assigning, setAssigning] = useState<Penalty | null>(null);

  const fetchPenalties = useCallback(() => {
    if (!eventId) {
      setPenalties([]);
      setLoading(false);
      return;
    }
    fetch(getApiUrl(`/api/admin/penalties?eventId=${eventId}`))
      .then((res) => (res.ok ? res.json() : { penalties: [] }))
      .then((data: { penalties?: Penalty[] }) => setPenalties(data.penalties ?? []))
      .catch(() => setPenalties([]))
      .finally(() => setLoading(false));
  }, [eventId]);

  useEffect(() => {
    setLoading(true);
    fetchPenalties();
  }, [fetchPenalties]);

  // Contestants of this event, for the tick list
  useEffect(() => {
    if (!eventId) {
      setContestants([]);
      return;
    }
    fetch(getApiUrl(`/api/admin/contestants?eventId=${eventId}`))
      .then((res) => (res.ok ? res.json() : []))
      .then((data: Contestant[]) =>
        setContestants([...data].sort((a, b) => (a.number ?? 0) - (b.number ?? 0)))
      )
      .catch(() => setContestants([]));
  }, [eventId]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddError("");
    if (!eventId) {
      setAddError("This event is not ready yet");
      return;
    }
    if (!newName.trim()) {
      setAddError("Penalty name is required");
      return;
    }

    const res = await fetch(getApiUrl("/api/admin/penalties"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        eventId: Number(eventId),
        name: newName,
        points: newPoints === "" ? 0 : Number(newPoints),
      }),
    });

    if (res.ok) {
      setAddOpen(false);
      setNewName("");
      setNewPoints("");
      setAddError("");
      fetchPenalties();
      toast.success("Penalty added");
    } else {
      const data = await res.json().catch(() => ({}));
      setAddError(data.error || "Failed to add penalty");
      toast.error(data.error || "Failed to add penalty");
    }
  };

  const handleEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setEditError("");

    const res = await fetch(getApiUrl(`/api/admin/penalties/${editing.id}`), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: editName,
        points: editPoints === "" ? 0 : Number(editPoints),
      }),
    });

    if (res.ok) {
      setEditing(null);
      setEditName("");
      setEditPoints("");
      setEditError("");
      fetchPenalties();
      toast.success("Penalty updated");
    } else {
      const data = await res.json().catch(() => ({}));
      setEditError(data.error || "Failed to update penalty");
      toast.error(data.error || "Failed to update penalty");
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    const res = await fetch(getApiUrl(`/api/admin/penalties/${deleting.id}`), { method: "DELETE" });
    if (res.ok) {
      setDeleting(null);
      fetchPenalties();
      toast.success("Penalty removed");
    } else {
      toast.error("Failed to remove penalty");
    }
  };

  // Ticking or unticking one contestant on a penalty saves straight away.
  // Saving the whole id list in one request is what the group buttons below use
  // too, so "everyone from this barangay" is one save, not one per contestant.
  const saveContestantIds = async (penalty: Penalty, nextIds: number[]) => {
    // Show the tick at once, then put it back if the save fails.
    setPenalties((current) =>
      current.map((p) => (p.id === penalty.id ? { ...p, contestantIds: nextIds } : p))
    );
    setAssigning((current) =>
      current && current.id === penalty.id ? { ...current, contestantIds: nextIds } : current
    );

    const res = await fetch(getApiUrl(`/api/admin/penalties/${penalty.id}`), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contestantIds: nextIds }),
    });

    if (!res.ok) {
      setPenalties((current) =>
        current.map((p) => (p.id === penalty.id ? { ...p, contestantIds: penalty.contestantIds } : p))
      );
      setAssigning((current) =>
        current && current.id === penalty.id
          ? { ...current, contestantIds: penalty.contestantIds }
          : current
      );
      toast.error("Failed to save the penalty list");
    }
  };

  const toggleContestant = async (penalty: Penalty, contestantId: number) => {
    const has = penalty.contestantIds.includes(contestantId);
    const nextIds = has
      ? penalty.contestantIds.filter((id) => id !== contestantId)
      : [...penalty.contestantIds, contestantId];
    await saveContestantIds(penalty, nextIds);
  };

  // One tap for a whole representing group: if anyone in it is still unticked,
  // everybody gets ticked; once everyone is ticked, the group is cleared.
  const toggleRepresentingGroup = async (penalty: Penalty, groupIds: number[]) => {
    const allTicked = groupIds.every((id) => penalty.contestantIds.includes(id));
    const nextIds = allTicked
      ? penalty.contestantIds.filter((id) => !groupIds.includes(id))
      : [...new Set([...penalty.contestantIds, ...groupIds])];
    await saveContestantIds(penalty, nextIds);
  };

  // The representing groups of this pageant, A to Z, with the contestants under each.
  const isPageant = (event.eventType ?? "PAGEANT") === "PAGEANT";
  const representingGroups = (() => {
    if (!isPageant) return [];
    const byGroup = new Map<string, number[]>();
    for (const c of contestants) {
      // A contestant with no representing typed in is left out: there is no
      // group label to offer, and they can still be ticked one by one.
      const label = (c.grade || "").trim();
      if (!label) continue;
      if (!byGroup.has(label)) byGroup.set(label, []);
      byGroup.get(label)!.push(c.id);
    }
    // One label alone is not a group to pick from, it is the whole list.
    if (byGroup.size < 2) return [];
    return [...byGroup.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([label, ids]) => ({ label, ids }));
  })();

  return (
    <div className="h-full min-h-0 flex flex-col">
      <div className="sticky top-0 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 z-30 border-b flex-shrink-0 py-2 px-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-semibold text-lg">
            <AlertTriangle className="w-5 h-5 hidden md:flex" />
            <span className="hidden md:inline">Penalties ({penalties.length})</span>
          </div>
          <div className="flex items-center gap-2">
            <Dialog
              open={addOpen}
              onOpenChange={(open) => {
                setAddOpen(open);
                if (!open) {
                  setNewName("");
                  setNewPoints("");
                  setAddError("");
                }
              }}
            >
              <DialogTrigger asChild>
                <Button size="sm" disabled={!eventId}>
                  <Plus className="w-4 h-4 mr-2" />
                  Add Penalty
                </Button>
              </DialogTrigger>
              <DialogContent className="sm:max-w-[425px]">
                <DialogHeader>
                  <DialogTitle className="flex items-center gap-2">
                    <Plus className="w-5 h-5" />
                    Add Penalty
                  </DialogTitle>
                </DialogHeader>
                <form onSubmit={handleAdd} className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium mb-1">Penalty name</label>
                    <Input
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder="e.g. Late in call time"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1">Points deduction</label>
                    <Input
                      type="number"
                      step="0.5"
                      min="0"
                      value={newPoints}
                      onChange={(e) => setNewPoints(e.target.value)}
                      placeholder="e.g. 2"
                    />
                    <p className="text-xs text-muted-foreground mt-1">
                      How many points come off the contestant&apos;s final score.
                    </p>
                  </div>
                  {addError && <p className="text-sm text-destructive">{addError}</p>}
                  <div className="flex gap-2 justify-end">
                    <DialogClose asChild>
                      <Button type="button" variant="outline">Cancel</Button>
                    </DialogClose>
                    <Button type="submit">Add Penalty</Button>
                  </div>
                </form>
              </DialogContent>
            </Dialog>
          </div>
        </div>
      </div>

      <div data-keep-scroll="admin-penalties" className="flex-1 overflow-y-auto pt-2">
        {loading ? (
          <div className="text-center py-8">Loading...</div>
        ) : penalties.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground">
            No penalties yet. Click <span className="font-medium">Add Penalty</span> to write one,
            for example &ldquo;Late in call time&rdquo; with 2 points.
          </div>
        ) : (
          <div className="space-y-2">
            {penalties.map((penalty) => (
              <div key={penalty.id} className="flex items-center justify-between gap-2 p-3 border rounded">
                <div className="min-w-0">
                  <div className="font-semibold truncate">{penalty.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {penalty.points} point{penalty.points === 1 ? "" : "s"} off •{" "}
                    {penalty.contestantIds.length} contestant
                    {penalty.contestantIds.length === 1 ? "" : "s"}
                  </div>
                </div>
                <div className="flex gap-1">
                  <Button variant="outline" size="sm" onClick={() => setAssigning(penalty)} title="Choose contestants">
                    <Users className="w-4 h-4" />
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setEditing(penalty);
                      setEditName(penalty.name);
                      setEditPoints(String(penalty.points));
                      setEditError("");
                    }}
                    title="Edit penalty"
                  >
                    <Edit className="w-4 h-4" />
                  </Button>
                  <Button variant="destructive" size="sm" onClick={() => setDeleting(penalty)} title="Remove penalty">
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Edit Penalty */}
      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Edit className="w-5 h-5" />
              Edit Penalty
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleEdit} className="space-y-4">
            <div>
              <label className="block text-sm font-medium mb-1">Penalty name</label>
              <Input value={editName} onChange={(e) => setEditName(e.target.value)} required />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Points deduction</label>
              <Input
                type="number"
                step="0.5"
                min="0"
                value={editPoints}
                onChange={(e) => setEditPoints(e.target.value)}
              />
            </div>
            {editError && <p className="text-sm text-destructive">{editError}</p>}
            <div className="flex gap-2 justify-end">
              <DialogClose asChild>
                <Button type="button" variant="outline">Cancel</Button>
              </DialogClose>
              <Button type="submit">Save Changes</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Who was given this penalty */}
      <Dialog open={!!assigning} onOpenChange={(open) => !open && setAssigning(null)}>
        <DialogContent className="sm:max-w-[480px] max-h-[80vh] flex flex-col">
          <DialogHeader className="flex-shrink-0">
            <DialogTitle className="flex items-center gap-2">
              <Users className="w-5 h-5" />
              {assigning?.name}
            </DialogTitle>
          </DialogHeader>
          <p className="text-xs text-muted-foreground flex-shrink-0">
            Tick the contestants who were given this penalty. A tick saves straight away.
          </p>
          {assigning && representingGroups.length > 0 && (
            <div className="flex-shrink-0 rounded border p-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold">Select all from a representing</span>
                <button
                  type="button"
                  className="rounded border px-2 py-0.5 text-xs hover:bg-muted"
                  onClick={() => {
                    const allIds = contestants.map((c) => c.id);
                    const allTicked = allIds.every((id) => assigning.contestantIds.includes(id));
                    void saveContestantIds(
                      assigning,
                      allTicked ? [] : [...new Set([...assigning.contestantIds, ...allIds])]
                    );
                  }}
                >
                  {contestants.every((c) => assigning.contestantIds.includes(c.id)) ? "Clear all" : "Select all contestants"}
                </button>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {representingGroups.map((group) => {
                  const allTicked = group.ids.every((id) => assigning.contestantIds.includes(id));
                  const someTicked = group.ids.some((id) => assigning.contestantIds.includes(id));
                  return (
                    <button
                      key={group.label}
                      type="button"
                      onClick={() => void toggleRepresentingGroup(assigning, group.ids)}
                      title={
                        allTicked
                          ? `Untick every contestant from ${group.label}`
                          : `Tick every contestant from ${group.label}`
                      }
                      className={`rounded-full border px-2.5 py-1 text-xs transition-colors ${
                        allTicked
                          ? "border-green-400 bg-green-50 text-green-800"
                          : someTicked
                          ? "border-green-300 bg-green-50/40"
                          : "hover:bg-muted/60"
                      }`}
                    >
                      {allTicked && <Check className="mr-1 inline h-3 w-3" />}
                      {group.label}
                      <span className="ml-1 text-muted-foreground">({group.ids.length})</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <div data-keep-scroll="admin-penalty-rows" className="flex-1 min-h-0 overflow-y-auto py-2 space-y-1">
            {contestants.length === 0 ? (
              <div className="text-center py-6 text-muted-foreground">
                This event has no contestants yet.
              </div>
            ) : (
              contestants.map((contestant) => {
                const ticked = assigning?.contestantIds.includes(contestant.id) ?? false;
                return (
                  <button
                    key={contestant.id}
                    type="button"
                    onClick={() => assigning && toggleContestant(assigning, contestant.id)}
                    className={`w-full flex items-center justify-between gap-2 p-2 rounded border text-left transition-colors ${
                      ticked ? "border-green-400 bg-green-50/60" : "hover:bg-muted/50"
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="font-medium">#{contestant.number} {contestant.name}</span>
                      {contestant.grade && (
                        <span className="text-xs text-muted-foreground italic ml-2">{contestant.grade}</span>
                      )}
                    </span>
                    {ticked && <Check className="w-4 h-4 text-green-600 flex-shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete Penalty */}
      <AlertDialog open={!!deleting} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent className="max-w-md w-full">
          <AlertDialogHeader>
            <AlertDialogTitle>Remove Penalty</AlertDialogTitle>
          </AlertDialogHeader>
          <div className="mb-2">
            Remove <span className="font-semibold">{deleting?.name}</span> from this event? The
            contestants ticked for it lose the deduction too.
          </div>
          <div className="flex gap-2 justify-end mt-2">
            <AlertDialogCancel asChild>
              <Button type="button" variant="outline" onClick={() => setDeleting(null)}>Cancel</Button>
            </AlertDialogCancel>
            <AlertDialogAction asChild>
              <Button type="button" variant="destructive" onClick={handleDelete}>Remove</Button>
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
