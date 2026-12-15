"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogTrigger, DialogContent, DialogHeader, DialogTitle, DialogClose } from "@/components/ui/dialog";
import { Select, SelectTrigger, SelectContent, SelectItem, SelectValue } from "@/components/ui/select";
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogCancel, AlertDialogAction } from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import { getApiUrl } from "@/lib/api";
import { parseGenderList, sexSortOrderWith } from "@/lib/gender";
import { compareByNumberThenName, compareContestantNames } from "@/lib/contestantSort";
import { compareByRepresentingThenNumber } from "@/lib/representing";
import { Edit, Trash2, Plus, Users, X } from "lucide-react";
import { Switch } from "@/components/ui/switch";

type Contestant = {
  id: number;
  number: number;
  name: string;
  sex?: string;
  grade?: string;
  durationSeconds?: number | null;
  absent?: boolean;
};

type Event = {
  id: number;
  name: string;
  date: string;
  institutionName?: string;
  institutionAddress?: string;
  venue?: string;
  status: string;
  eventType?: string;
  genders?: unknown;
  genderOrder?: string;
  representingOrder?: unknown;
  separateGenders?: boolean;
};

interface ContestantsTabProps {
  event: Event;
}

// How the contestants list is ordered.
type SortMode = "NUMBER" | "NAME" | "GENDER" | "REPRESENTING";

// Representing names follow the admin's own order when the event has one.

export function ContestantsTab({ event }: ContestantsTabProps) {
  // A general event has no gender or representing.
  const isPageant = (event?.eventType ?? "PAGEANT") === "PAGEANT";
  // Grouping the list by gender only means something when the event judges
  // by gender. With that off, the list can be grouped by who the contestants
  // represent instead.
  const sortsByGender = isPageant && !!event?.separateGenders;
  // The genders this event offers: the admin's own list, in display order.
  const genderOptions = parseGenderList(event?.genders ?? event?.genderOrder);
  const [contestants, setContestants] = useState<Contestant[]>([]);
  // Any gender already used by a contestant stays selectable, even if the
  // admin later removed it from the event's list.
  const allGenderOptions = [
    ...genderOptions,
    ...Array.from(new Set(contestants.map(c => c.sex).filter((s): s is string => !!s && !genderOptions.includes(s)))),
  ];
  const [contestantsLoading, setContestantsLoading] = useState(false);
  // How the list is ordered. Number first by default; equal numbers fall back
  // to the contestants' names, A to Z.
  const [sortMode, setSortMode] = useState<SortMode>("NUMBER");
  // An option that does not apply to this event (gender sort with gender
  // separation off, representing on a general event) falls back to number.
  const activeSortMode: SortMode =
    (sortMode === "GENDER" && !sortsByGender) || (sortMode === "REPRESENTING" && !isPageant)
      ? "NUMBER"
      : sortMode;

  const sortedContestants = [...contestants].sort((a, b) => {
    if (activeSortMode === "NAME") {
      return compareContestantNames(a, b);
    }

    if (activeSortMode === "REPRESENTING") {
      // The admin's own order for the representing groups, A to Z for groups
      // they did not list, and contestants with no representing last.
      return compareByRepresentingThenNumber(event?.representingOrder)(a, b);
    }

    if (activeSortMode === "GENDER") {
      const aSex = sexSortOrderWith(a.sex, event?.genderOrder, genderOptions);
      const bSex = sexSortOrderWith(b.sex, event?.genderOrder, genderOptions);

      if (aSex !== bSex) {
        return aSex - bSex;
      }
    }

    return compareByNumberThenName(a, b);
  });

  // Refs for auto-focusing
  const contestantNameInputRef = useRef<HTMLInputElement>(null);
  // The scrolling list, so a refresh can put the judge back where they were.
  const listScrollRef = useRef<HTMLDivElement>(null);
  const savedScrollTopRef = useRef(0);

  const getNextContestantNumber = () => {
    if (contestants.length === 0) return 1;
    const maxNumber = Math.max(...contestants.map(c => c.number));
    return maxNumber + 1;
  };

  // Add Contestant Dialog
  const [addContestantOpen, setAddContestantOpen] = useState(false);
  const [newContestantNumber, setNewContestantNumber] = useState("");
  const [newContestantName, setNewContestantName] = useState("");
  const [newContestantSex, setNewContestantSex] = useState("");
  const [newContestantGrade, setNewContestantGrade] = useState("");
  const [addContestantError, setAddContestantError] = useState("");

  // Edit Contestant Dialog
  const [editContestantOpen, setEditContestantOpen] = useState(false);
  const [editingContestant, setEditingContestant] = useState<Contestant | null>(null);
  const [editContestantNumber, setEditContestantNumber] = useState("");
  const [editContestantName, setEditContestantName] = useState("");
  const [editContestantSex, setEditContestantSex] = useState("");
  const [editContestantGrade, setEditContestantGrade] = useState("");
  const [editContestantError, setEditContestantError] = useState("");

  // Delete Contestant Dialog
  const [deleteContestantOpen, setDeleteContestantOpen] = useState(false);
  const [deletingContestant, setDeletingContestant] = useState<Contestant | null>(null);

  // Put the list back where it was before an update, instead of the top.
  const restoreListScroll = () => {
    requestAnimationFrame(() => {
      const el = listScrollRef.current;
      if (el) el.scrollTop = savedScrollTopRef.current;
    });
  };

  const fetchContestants = useCallback(() => {
    if (!event?.id) return;
    // Remember the current spot before the list is replaced.
    if (listScrollRef.current) {
      savedScrollTopRef.current = listScrollRef.current.scrollTop;
    }
    setContestantsLoading(true);
    fetch(getApiUrl(`/api/admin/contestants?eventId=${event.id}`))
      .then(res => res.json())
      .then(data => {
        setContestants(data);
        setContestantsLoading(false);
        restoreListScroll();
      })
      .catch(() => {
        setContestants([]);
        setContestantsLoading(false);
        restoreListScroll();
      });
  }, [event?.id]);

  useEffect(() => {
    fetchContestants();
  }, [fetchContestants]);

  const handleAddContestant = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddContestantError("");
    if (!event?.id) return;

    const res = await fetch(getApiUrl(`/api/admin/contestants?eventId=${event.id}`), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        number: newContestantNumber,
        name: newContestantName,
        sex: isPageant ? newContestantSex : "",
        grade: isPageant ? newContestantGrade : "",
        eventId: event.id
      }),
    });

    if (res.ok) {
      const addedNumber = parseInt(newContestantNumber);
      setNewContestantNumber((addedNumber + 1).toString());
      setNewContestantName("");
      setNewContestantSex("");
      setNewContestantGrade("");
      setAddContestantError("");
      fetchContestants();
      toast.success("Contestant added successfully");
      // Focus the name input for the next contestant
      setTimeout(() => contestantNameInputRef.current?.focus(), 100);
    } else {
      setAddContestantError("Failed to add contestant");
      toast.error("Failed to add contestant");
    }
  };

  // The absent switch on a row. An absent contestant disappears from every
  // judge's sheet, so one tick is all the admin needs on the spot - no form.
  const handleToggleAbsent = async (contestant: Contestant, absent: boolean) => {
    // Show the new state at once, then put the old one back if the save fails.
    setContestants(prev => prev.map(c => (c.id === contestant.id ? { ...c, absent } : c)));
    const res = await fetch(getApiUrl(`/api/admin/contestants/${contestant.id}`), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        number: contestant.number,
        name: contestant.name,
        sex: contestant.sex || "",
        grade: contestant.grade || "",
        durationSeconds: contestant.durationSeconds ?? null,
        absent,
      }),
    });
    if (res.ok) {
      toast.success(absent ? `#${contestant.number} marked absent` : `#${contestant.number} marked present`);
      fetchContestants();
    } else {
      setContestants(prev => prev.map(c => (c.id === contestant.id ? { ...c, absent: !absent } : c)));
      toast.error("Could not update the contestant");
    }
  };

  const openEditContestant = (contestant: Contestant) => {
    setEditingContestant(contestant);
    setEditContestantNumber(contestant.number.toString());
    setEditContestantName(contestant.name);
    setEditContestantSex(contestant.sex || "");
    setEditContestantGrade(contestant.grade || "");
    setEditContestantOpen(true);
  };

  const handleEditContestant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingContestant) return;
    setEditContestantError("");

    const res = await fetch(getApiUrl(`/api/admin/contestants/${editingContestant.id}`), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        number: editContestantNumber,
        name: editContestantName,
        sex: isPageant ? editContestantSex : "",
        grade: isPageant ? editContestantGrade : ""
      }),
    });

    if (res.ok) {
      setEditContestantOpen(false);
      setEditingContestant(null);
      fetchContestants();
      toast.success("Contestant updated successfully");
    } else {
      setEditContestantError("Failed to update contestant");
      toast.error("Failed to update contestant");
    }
  };

  const handleDeleteContestant = async () => {
    if (!deletingContestant) return;

    const res = await fetch(getApiUrl(`/api/admin/contestants/${deletingContestant.id}`), {
      method: "DELETE",
    });

    if (res.ok) {
      setDeleteContestantOpen(false);
      setDeletingContestant(null);
      fetchContestants();
      toast.success("Contestant deleted successfully");
    } else {
      toast.error("Failed to delete contestant");
    }
  };

  return (
    <div className="h-full flex flex-col">
      <div className="sticky top-0 bg-muted/95 backdrop-blur supports-[backdrop-filter]:bg-muted/60 z-30 border-b flex-shrink-0 py-2 px-0">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 font-semibold text-lg">
            <Users className="w-5 h-5 hidden md:flex" />
            <span className="hidden md:inline">Contestants ({contestants.length})</span>
          </div>
          <div className="flex items-center gap-2">
            <Select value={activeSortMode} onValueChange={(value) => setSortMode(value as SortMode)}>
              <SelectTrigger className="w-[11.5rem]" size="sm">
                <SelectValue placeholder="Sort by" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="NUMBER">Number, then name</SelectItem>
                <SelectItem value="NAME">Name (A-Z)</SelectItem>
                {isPageant && (
                  <SelectItem value="REPRESENTING">Representing, then number</SelectItem>
                )}
                {sortsByGender && (
                  <SelectItem value="GENDER">Gender, then number</SelectItem>
                )}
              </SelectContent>
            </Select>
            <Dialog open={addContestantOpen} onOpenChange={(open) => {
            setAddContestantOpen(open);
            if (open) {
              setNewContestantNumber(getNextContestantNumber().toString());
              setNewContestantName("");
              setNewContestantSex("");
              setNewContestantGrade("");
              setAddContestantError("");
            } else {
              setNewContestantNumber("");
              setNewContestantName("");
              setNewContestantSex("");
              setNewContestantGrade("");
              setAddContestantError("");
            }
          }}>
            <DialogTrigger asChild>
              <Button size="sm">
                <Plus className="w-4 h-4 mr-2" />
                Add Contestant
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <Plus className="w-5 h-5" />
                  Add Contestant
                </DialogTitle>
              </DialogHeader>
              <form onSubmit={handleAddContestant} className="space-y-4">
                <div>
                  <Input
                    placeholder="Name"
                    value={newContestantName}
                    onChange={e => setNewContestantName(e.target.value)}
                    required
                    ref={contestantNameInputRef}
                  />
                </div>
                <div>
                  <Input
                    placeholder="Number"
                    type="number"
                    value={newContestantNumber}
                    onChange={e => setNewContestantNumber(e.target.value)}
                    required
                  />
                </div>
                {isPageant && (
                  <div>
                    <Select value={newContestantSex} onValueChange={setNewContestantSex}>
                      <SelectTrigger>
                        <SelectValue placeholder="Select gender" />
                      </SelectTrigger>
                      <SelectContent>
                        {allGenderOptions.map(option => (
                          <SelectItem key={option} value={option}>{option}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
                {isPageant && (
                  <div>
                    <Input
                      placeholder="Representing"
                      value={newContestantGrade}
                      onChange={e => setNewContestantGrade(e.target.value)}
                    />
                  </div>
                )}
                {addContestantError && (
                  <div className="text-destructive text-sm">{addContestantError}</div>
                )}
                <div className="flex gap-2 justify-end">
                  <DialogClose asChild>
                    <Button type="button" variant="outline">
                      <X className="w-4 h-4 mr-2" />
                      Cancel
                    </Button>
                  </DialogClose>
                  <Button type="submit">
                    <Plus className="w-4 h-4 mr-2" />
                    Add Contestant
                  </Button>
                </div>
              </form>
            </DialogContent>
          </Dialog>
          </div>
        </div>
      </div>
      <div data-keep-scroll="admin-contestants" ref={listScrollRef} className="flex-1 overflow-y-auto pt-2">
        {contestantsLoading && contestants.length === 0 ? (
          <div className="text-center py-8">Loading contestants...</div>
        ) : contestants.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground">No contestants found</div>
        ) : (
          <div className="space-y-2">
            {sortedContestants.map(contestant => (
              <div key={contestant.id} className={`flex items-center justify-between p-3 border rounded ${contestant.absent ? "opacity-60 bg-muted/40" : ""}`}>
                <div>
                  <span className="font-semibold">#{contestant.number} {contestant.name}</span>
                  {isPageant && contestant.sex && <span className="text-sm text-muted-foreground ml-2">({contestant.sex})</span>}
                  {isPageant && contestant.grade && <span className="text-sm text-muted-foreground ml-2">• {contestant.grade}</span>}
                  {contestant.absent && (
                    <span className="ml-2 inline-block rounded bg-destructive/10 px-1.5 py-0.5 text-[11px] font-semibold text-destructive align-middle">
                      Absent
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <label className="flex items-center gap-1.5 cursor-pointer select-none">
                    <Switch
                      checked={!!contestant.absent}
                      onCheckedChange={checked => { void handleToggleAbsent(contestant, checked); }}
                      aria-label={`Mark #${contestant.number} absent`}
                    />
                    <span className="text-xs text-muted-foreground">Absent</span>
                  </label>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => openEditContestant(contestant)}
                  >
                    <Edit className="w-4 h-4" />
                  </Button>
                  <Button
                    variant="destructive"
                    size="sm"
                    onClick={() => {
                      setDeletingContestant(contestant);
                      setDeleteContestantOpen(true);
                    }}
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Edit Contestant Dialog */}
      <Dialog open={editContestantOpen} onOpenChange={(open) => {
        setEditContestantOpen(open);
        if (!open) {
          setEditingContestant(null);
          setEditContestantNumber("");
          setEditContestantName("");
          setEditContestantSex("");
          setEditContestantGrade("");
          setEditContestantError("");
        }
      }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Edit className="w-5 h-5" />
              Edit Contestant
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleEditContestant} className="space-y-4">
            <div>
              <Input
                placeholder="Name"
                value={editContestantName}
                onChange={e => setEditContestantName(e.target.value)}
                required
              />
            </div>
            <div>
              <Input
                placeholder="Number"
                type="number"
                value={editContestantNumber}
                onChange={e => setEditContestantNumber(e.target.value)}
                required
              />
            </div>
            {isPageant && (
              <div>
                <Select value={editContestantSex} onValueChange={setEditContestantSex}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select gender" />
                  </SelectTrigger>
                  <SelectContent>
                    {allGenderOptions.map(option => (
                      <SelectItem key={option} value={option}>{option}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            {isPageant && (
              <div>
                <Input
                  placeholder="Representing"
                  value={editContestantGrade}
                  onChange={e => setEditContestantGrade(e.target.value)}
                />
              </div>
            )}
            {editContestantError && (
              <div className="text-destructive text-sm">{editContestantError}</div>
            )}
            <div className="flex gap-2 justify-end">
              <DialogClose asChild>
                <Button type="button" variant="outline">
                  <X className="w-4 h-4 mr-2" />
                  Cancel
                </Button>
              </DialogClose>
              <Button type="submit">
                <Edit className="w-4 h-4 mr-2" />
                Update Contestant
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Contestant Dialog */}
      <AlertDialog open={deleteContestantOpen} onOpenChange={setDeleteContestantOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <Trash2 className="w-5 h-5" />
              Delete Contestant
            </AlertDialogTitle>
          </AlertDialogHeader>
          <p>Are you sure you want to delete contestant &quot;{deletingContestant?.name}&quot;?</p>
          <p className="text-destructive font-semibold">This action cannot be undone.</p>
          <div className="flex gap-2 justify-end">
            <AlertDialogCancel>
              <X className="w-4 h-4 mr-2" />
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction onClick={handleDeleteContestant} className="bg-destructive text-white hover:bg-destructive/90">
              <Trash2 className="w-4 h-4 mr-2" />
              Delete
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}