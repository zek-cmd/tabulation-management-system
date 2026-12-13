"use client";

import { useEffect, useState, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogTrigger, DialogContent, DialogHeader, DialogTitle, DialogClose } from "@/components/ui/dialog";
import { Select, SelectTrigger, SelectContent, SelectItem, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogCancel, AlertDialogAction } from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import { getApiUrl } from "@/lib/api";
import { isMultiPhase, phaseLabel, phaseOptions, type EventPhase } from "@/lib/phases";
import { isMinScoreEnabled } from "@/lib/scoreLimits";
import { ListChecks, Edit, Trash2, Plus, X } from "lucide-react";

type Event = {
  id: number;
  name: string;
  date: string;
  institutionName?: string;
  institutionAddress?: string;
  venue?: string;
  status: string;
  hasTwoPhases?: boolean;
  phases?: EventPhase[] | null;
  minScorePercent?: number;
};

type SubCriteria = {
  id: number;
  name: string;
  weight: number;
  autoAssignToAllContestants: boolean;
};

type MainCriteria = {
  id: number;
  name: string;
  identifier?: string;
  phase?: string;
  /** The piece's share of the final score, e.g. 30 for Christmas Piece. */
  weight?: number | null;
  subCriterias: SubCriteria[];
};

interface CriteriaTabProps {
  event: Event;
  currentPhase?: string;
}

export function CriteriaTab({ event, currentPhase = "PRELIMINARY" }: CriteriaTabProps) {
  // Criteria state
  const [criterias, setCriterias] = useState<MainCriteria[]>([]);
  const [criteriaLoading, setCriteriaLoading] = useState(false);
  const [selectedViewPhase, setSelectedViewPhase] = useState<string>(currentPhase);

  // The phases the admin wrote for this contest, used for every label and option
  const phases = phaseOptions(event);
  const multiPhase = isMultiPhase(event);
  const multiPhaseWithChoices = multiPhase && phases.length > 1;

  // Minimum score a judge may give, as a share of each criteria's weight (per event).
  // A stored 0 is the switch being off, so the field comes back at 70 when it is turned on again.
  const [minScorePercent, setMinScorePercent] = useState<string>(
    String(event?.minScorePercent || 70)
  );
  const [savingMinScore, setSavingMinScore] = useState(false);
  // Held here as well as in the event row, so the switch flips the moment it is
  // pressed even before the dashboard fetches the event again.
  const [minScoreOn, setMinScoreOn] = useState<boolean>(isMinScoreEnabled(event?.minScorePercent));

  // Puts the number and Save button back at 70 the moment the floor is switched on.
  useEffect(() => {
    setMinScorePercent(String(event?.minScorePercent || 70));
    setMinScoreOn(isMinScoreEnabled(event?.minScorePercent));
  }, [event?.minScorePercent, event?.id]);

  /**
   * The on/off switch beside the minimum score. Switching it off saves 0, which
   * is the stored "no floor" value; switching it on saves the percentage shown.
   */
  const handleToggleMinScore = async (enabled: boolean) => {
    const value = enabled ? Number(minScorePercent) || 70 : 0;
    const previous = minScoreOn;
    setMinScoreOn(enabled);
    setSavingMinScore(true);
    try {
      const res = await fetch(getApiUrl(`/api/admin/events/${event.id}`), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: event.name,
          date: event.date,
          status: event.status,
          institutionName: event.institutionName,
          institutionAddress: event.institutionAddress,
          venue: event.venue,
          hasTwoPhases: event.hasTwoPhases,
          minScorePercent: value,
        }),
      });
      if (res.ok) {
        setMinScorePercent(String(value || 70));
        toast.success(
          enabled
            ? `Minimum score switched on at ${value}% of each criteria's weight`
            : "Minimum score switched off - judges may give any score"
        );
      } else {
        setMinScoreOn(previous);
        toast.error("Failed to change the minimum score setting");
      }
    } catch {
      setMinScoreOn(previous);
      toast.error("Failed to change the minimum score setting");
    } finally {
      setSavingMinScore(false);
    }
  };

  const handleSaveMinScorePercent = async () => {
    const value = Number(minScorePercent);
    if (!Number.isFinite(value) || value < 1 || value > 100) {
      toast.error("Enter a percentage between 1 and 100");
      return;
    }
    setSavingMinScore(true);
    try {
      const res = await fetch(getApiUrl(`/api/admin/events/${event.id}`), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: event.name,
          date: event.date,
          status: event.status,
          institutionName: event.institutionName,
          institutionAddress: event.institutionAddress,
          venue: event.venue,
          hasTwoPhases: event.hasTwoPhases,
          minScorePercent: value,
        }),
      });
      if (res.ok) {
        toast.success(`Minimum score set to ${value}% of each criteria's weight`);
      } else {
        toast.error("Failed to save the minimum score");
      }
    } catch {
      toast.error("Failed to save the minimum score");
    } finally {
      setSavingMinScore(false);
    }
  };

  // Add Main Criteria Dialog
  const [addMainCriteriaOpen, setAddMainCriteriaOpen] = useState(false);
  const [newMainCriteriaName, setNewMainCriteriaName] = useState("");
  const [newMainCriteriaWeight, setNewMainCriteriaWeight] = useState("");
  const [newMainCriteriaPhase, setNewMainCriteriaPhase] = useState("PRELIMINARY");
  const [addMainCriteriaError, setAddMainCriteriaError] = useState("");

  // Add Sub Criteria Dialog
  const [addSubCriteriaOpen, setAddSubCriteriaOpen] = useState<number | null>(null);
  const [newSubCriteriaName, setNewSubCriteriaName] = useState("");
  const [newSubCriteriaWeight, setNewSubCriteriaWeight] = useState("");
  const [newSubCriteriaAuto, setNewSubCriteriaAuto] = useState(false);
  const [addSubCriteriaError, setAddSubCriteriaError] = useState("");

  // Edit Main Criteria Dialog
  const [editMainCriteriaOpen, setEditMainCriteriaOpen] = useState(false);
  const [editingMainCriteria, setEditingMainCriteria] = useState<MainCriteria | null>(null);
  const [editMainCriteriaName, setEditMainCriteriaName] = useState("");
  const [editMainCriteriaWeight, setEditMainCriteriaWeight] = useState("");
  const [editMainCriteriaError, setEditMainCriteriaError] = useState("");

  // Edit Sub Criteria Dialog
  const [editSubCriteriaOpen, setEditSubCriteriaOpen] = useState(false);
  const [editingSubCriteria, setEditingSubCriteria] = useState<SubCriteria | null>(null);
  const [editSubCriteriaName, setEditSubCriteriaName] = useState("");
  const [editSubCriteriaWeight, setEditSubCriteriaWeight] = useState("");
  const [editSubCriteriaAuto, setEditSubCriteriaAuto] = useState(false);
  const [editSubCriteriaError, setEditSubCriteriaError] = useState("");

  // Delete Criteria Dialog
  const [deleteCriteriaOpen, setDeleteCriteriaOpen] = useState(false);
  const [deletingCriteria, setDeletingCriteria] = useState<MainCriteria | null>(null);

  // Delete Sub Criteria Dialog
  const [deleteSubCriteriaOpen, setDeleteSubCriteriaOpen] = useState(false);
  const [deletingSubCriteria, setDeletingSubCriteria] = useState<SubCriteria | null>(null);

  // Fetch all criteria (not filtered by phase)
  const fetchCriteria = useCallback(() => {
    if (!event?.id) return;
    setCriteriaLoading(true);
    fetch(getApiUrl(`/api/admin/criteria?eventId=${event.id}`))
      .then(res => res.json())
      .then(data => {
        setCriterias(Array.isArray(data) ? data : []);
        setCriteriaLoading(false);
      })
      .catch(() => {
        setCriterias([]);
        setCriteriaLoading(false);
      });
  }, [event?.id]);

  // Load criteria when component mounts or event changes
  useEffect(() => {
    fetchCriteria();
  }, [fetchCriteria]);

  // Calculate total weight for a specific phase
  // The main criteria are the pieces, so their own percentages are what count here.
  const getTotalWeightForPhase = (phase: string) => {
    return criterias
      .filter(criteria => criteria.phase === phase)
      .reduce((sum, criteria) => sum + (pieceWeight(criteria)), 0);
  };

  // How much of this criteria's 100% its sub-criteria already use up.
  const getSubCriteriaTotal = (criteria: MainCriteria) =>
    criteria.subCriterias?.reduce((sum, sub) => sum + (sub.weight || 0), 0) || 0;

  // A piece's share: the percentage typed on it, or the sum of its criteria if none was typed.
  function pieceWeight(criteria: MainCriteria): number {
    if (typeof criteria.weight === "number" && criteria.weight > 0) return criteria.weight;
    return criteria.subCriterias?.reduce((sum, sub) => sum + (sub.weight || 0), 0) || 0;
  }

  const openEditMainCriteria = (criteria: MainCriteria) => {
    setEditingMainCriteria(criteria);
    setEditMainCriteriaName(criteria.name);
    setEditMainCriteriaWeight(
      criteria.weight === null || criteria.weight === undefined ? "" : String(criteria.weight)
    );
    setEditMainCriteriaOpen(true);
  };

  const openEditSubCriteria = (sub: SubCriteria) => {
    setEditingSubCriteria(sub);
    setEditSubCriteriaName(sub.name);
    setEditSubCriteriaWeight(sub.weight.toString());
    setEditSubCriteriaAuto(sub.autoAssignToAllContestants);
    setEditSubCriteriaOpen(true);
  };

  const handleEditMainCriteria = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMainCriteria) return;
    setEditMainCriteriaError("");

    const res = await fetch(getApiUrl(`/api/admin/criteria/${editingMainCriteria.id}`), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: editMainCriteriaName,
        weight: editMainCriteriaWeight === "" ? null : parseFloat(editMainCriteriaWeight)
      }),
    });

    if (res.ok) {
      setEditMainCriteriaOpen(false);
      setEditingMainCriteria(null);
      fetchCriteria();
      toast.success("Main criteria updated successfully");
    } else {
      setEditMainCriteriaError("Failed to update main criteria");
      toast.error("Failed to update main criteria");
    }
  };

  const handleEditSubCriteria = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSubCriteria) return;
    setEditSubCriteriaError("");

    const res = await fetch(getApiUrl(`/api/admin/criteria/sub/${editingSubCriteria.id}`), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: editSubCriteriaName,
        weight: parseFloat(editSubCriteriaWeight),
        autoAssignToAllContestants: editSubCriteriaAuto
      }),
    });

    if (res.ok) {
      setEditSubCriteriaOpen(false);
      setEditingSubCriteria(null);
      fetchCriteria();
      toast.success("Sub-criteria updated successfully");
    } else {
      setEditSubCriteriaError("Failed to update sub-criteria");
      toast.error("Failed to update sub-criteria");
    }
  };

  const handleDeleteCriteria = async () => {
    if (!deletingCriteria) return;

    const res = await fetch(getApiUrl(`/api/admin/criteria/${deletingCriteria.id}`), {
      method: "DELETE",
    });

    if (res.ok) {
      setDeleteCriteriaOpen(false);
      setDeletingCriteria(null);
      fetchCriteria();
      toast.success("Criteria deleted successfully");
    } else {
      toast.error("Failed to delete criteria");
    }
  };

  const handleDeleteSubCriteria = async () => {
    if (!deletingSubCriteria) return;

    const res = await fetch(getApiUrl(`/api/admin/criteria/sub/${deletingSubCriteria.id}`), {
      method: "DELETE",
    });

    if (res.ok) {
      setDeleteSubCriteriaOpen(false);
      setDeletingSubCriteria(null);
      fetchCriteria();
      toast.success("Sub-criteria deleted successfully");
    } else {
      toast.error("Failed to delete sub-criteria");
    }
  };

  // Criteria handlers
  const handleAddMainCriteria = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddMainCriteriaError("");
    if (!event?.id) return;

    const res = await fetch(getApiUrl("/api/admin/criteria"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: newMainCriteriaName,
        weight: newMainCriteriaWeight === "" ? null : parseFloat(newMainCriteriaWeight),
        eventId: event.id,
        phase: newMainCriteriaPhase
      }),
    });

    if (res.ok) {
      setAddMainCriteriaOpen(false);
      setNewMainCriteriaName("");
      setNewMainCriteriaWeight("");
      fetchCriteria();
      toast.success("Main criteria added successfully");
    } else {
      setAddMainCriteriaError("Failed to add main criteria");
      toast.error("Failed to add main criteria");
    }
  };

  const handleAddSubCriteria = async (e: React.FormEvent, mainCriteriaId: number) => {
    e.preventDefault();
    setAddSubCriteriaError("");

    const res = await fetch(getApiUrl("/api/admin/criteria/sub"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: newSubCriteriaName,
        weight: parseFloat(newSubCriteriaWeight),
        autoAssignToAllContestants: newSubCriteriaAuto,
        parentId: mainCriteriaId
      }),
    });

    if (res.ok) {
      setAddSubCriteriaOpen(null);
      setNewSubCriteriaName("");
      setNewSubCriteriaWeight("");
      setNewSubCriteriaAuto(false);
      fetchCriteria();
      toast.success("Sub-criteria added successfully");
    } else {
      setAddSubCriteriaError("Failed to add sub-criteria");
      toast.error("Failed to add sub-criteria");
    }
  };

  return (
    <div className="h-full flex flex-col">
      {/* Judges may never score below this share of a criteria's weight */}
      <div className="flex flex-wrap items-end gap-3 border-b pb-3 mb-3 flex-shrink-0">
        <div>
          <div className="text-sm font-medium">Minimum score a judge may give</div>
          <div className="text-xs text-muted-foreground">
            {minScoreOn
              ? "A share of each criteria's weight."
              : "Off - judges may type any score, down to 0."}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Switch
            checked={minScoreOn}
            disabled={savingMinScore}
            onCheckedChange={(checked) => handleToggleMinScore(checked)}
            aria-label="Turn the minimum score on or off"
          />
          <span className="text-sm text-muted-foreground">
            {minScoreOn ? "On" : "Off"}
          </span>
          {/* The number and Save only exist while the floor is switched on */}
          {minScoreOn && (
            <>
              <Input
                type="number"
                min={1}
                max={100}
                step={1}
                value={minScorePercent}
                onChange={(e) => setMinScorePercent(e.target.value)}
                className="w-24"
              />
              <span className="text-sm text-muted-foreground">%</span>
              <Button size="sm" onClick={handleSaveMinScorePercent} disabled={savingMinScore}>
                {savingMinScore ? "Saving..." : "Save"}
              </Button>
            </>
          )}
        </div>
      </div>
      <div className="sticky top-0 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 z-30 border-b flex-shrink-0 py-2 px-0">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 font-semibold text-lg">
            <ListChecks className="w-5 h-5 hidden md:flex" />
            <span className="hidden md:inline">Criteria</span>
            {multiPhase && (
              <span className="text-sm text-muted-foreground hidden md:inline">
                 {selectedViewPhase === "ALL" ? "All Phases" : phaseLabel(phases, selectedViewPhase)}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {multiPhaseWithChoices && (
              <Select value={selectedViewPhase} onValueChange={setSelectedViewPhase}>
                <SelectTrigger className="w-40" size="sm">
                  <SelectValue placeholder="View phase" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Phases</SelectItem>
                  {phases.map((phase) => (
                    <SelectItem key={phase.id} value={phase.id}>
                      {phase.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            <Dialog open={addMainCriteriaOpen} onOpenChange={(open) => {
              setAddMainCriteriaOpen(open);
              if (!open) {
                setNewMainCriteriaName("");
                setNewMainCriteriaWeight("");
                setNewMainCriteriaPhase(phases[0]?.id ?? "PRELIMINARY");
                setAddMainCriteriaError("");
              } else {
                // When opening, default to the currently selected view phase
                setNewMainCriteriaPhase(selectedViewPhase === "ALL" ? (phases[0]?.id ?? "PRELIMINARY") : selectedViewPhase);
              }
            }}>
              <DialogTrigger asChild>
                <Button size="sm" disabled={selectedViewPhase !== "ALL" && getTotalWeightForPhase(selectedViewPhase) >= 100}>
                  <Plus className="w-4 h-4 mr-2" />
                  Add Main Criteria
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle className="flex items-center gap-2">
                    <Plus className="w-5 h-5" />
                    Add Main Criteria
                  </DialogTitle>
                </DialogHeader>
                <form onSubmit={handleAddMainCriteria} className="space-y-4">
                  <div>
                    <Input
                      placeholder="Criteria Name"
                      value={newMainCriteriaName}
                      onChange={e => setNewMainCriteriaName(e.target.value)}
                      required
                    />
                  </div>
                  <div>
                    <div className="text-xs text-muted-foreground mb-1">
                      Share of the final score (%). Leave blank to use the total of its criteria.
                    </div>
                    <Input
                      type="number"
                      min={0}
                      max={100}
                      step={1}
                      placeholder="Weight (%)"
                      value={newMainCriteriaWeight}
                      onChange={e => setNewMainCriteriaWeight(e.target.value)}
                    />
                  </div>
                  <div>
                    <Select value={newMainCriteriaPhase} onValueChange={setNewMainCriteriaPhase}>
                      <SelectTrigger>
                        <SelectValue placeholder="Select phase" />
                      </SelectTrigger>
                      <SelectContent>
                        {phases.map((phase) => (
                          <SelectItem key={phase.id} value={phase.id}>
                            {phase.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  {addMainCriteriaError && (
                    <div className="text-destructive text-sm">{addMainCriteriaError}</div>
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
                      Add Criteria
                    </Button>
                  </div>
                </form>
              </DialogContent>
            </Dialog>
          </div>
        </div>
      </div>
      <div data-keep-scroll="admin-criteria" className="flex-1 overflow-y-auto pt-2">
        {criteriaLoading ? (
          <div className="text-center py-8">Loading criteria...</div>
        ) : criterias.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground">No criteria found</div>
        ) : (
          <div className="space-y-6">
            {(() => {
              // Group criteria by phase
              const criteriaByPhase = criterias.reduce((acc, criteria) => {
                const phase = criteria.phase || "PRELIMINARY";
                if (!acc[phase]) acc[phase] = [];
                acc[phase].push(criteria);
                return acc;
              }, {} as Record<string, MainCriteria[]>);

              const phasesToShow = selectedViewPhase === "ALL" 
                ? phases.map((phase) => phase.id)
                : [selectedViewPhase];

              return phasesToShow.map(phase => {
                const phaseCriteria = criteriaByPhase[phase] || [];
                if (phaseCriteria.length === 0) return null;

                const totalPercentage = phaseCriteria.reduce((sum, criteria) => sum + pieceWeight(criteria), 0);
                
                return (
                  <div key={phase} className="space-y-2">
                    {multiPhase ? (
                      <h3 className="text-lg font-semibold text-center border-b pb-2">
                        {phaseLabel(phases, phase)} Criteria ({totalPercentage}%)
                      </h3>
                    ) : (
                      <h3 className="text-sm font-semibold text-center border-b pb-2">
                        Pieces total {totalPercentage}% of the final score
                      </h3>
                    )}
                    <ul className="space-y-2">
                      {phaseCriteria.map(criteria => {
                        return (
                          <li key={criteria.id} className="bg-background rounded border p-4">
                            <div className="font-semibold flex items-center justify-between">
                                <span>{criteria.name} {pieceWeight(criteria) > 0 && <span className="text-xs text-muted-foreground">({pieceWeight(criteria)}%)</span>}</span>
                              <div className="flex gap-2">
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => openEditMainCriteria(criteria)}
                                >
                                  <Edit className="w-4 h-4" />
                                </Button>
                                <Button
                                  variant="destructive"
                                  size="sm"
                                  onClick={() => {
                                    setDeletingCriteria(criteria);
                                    setDeleteCriteriaOpen(true);
                                  }}
                                >
                                  <Trash2 className="w-4 h-4" />
                                </Button>
                              </div>
                            </div>
                            {criteria.subCriterias && criteria.subCriterias.length > 0 && (
                              <ul className="ml-4 mt-2 space-y-1">
                                {criteria.subCriterias.map(sub => (
                                  <li key={sub.id} className="flex items-center justify-between">
                                    <span>{sub.name} <span className="text-xs text-muted-foreground">({sub.weight}%)</span> {sub.autoAssignToAllContestants && <span className="text-xs text-primary">(Auto)</span>}</span>
                                    <div className="flex gap-2">
                                      <Button
                                        variant="outline"
                                        size="sm"
                                        onClick={() => openEditSubCriteria(sub)}
                                      >
                                        <Edit className="w-4 h-4" />
                                      </Button>
                                      <Button
                                        variant="destructive"
                                        size="sm"
                                        onClick={() => {
                                          setDeletingSubCriteria(sub);
                                          setDeleteSubCriteriaOpen(true);
                                        }}
                                      >
                                        <Trash2 className="w-4 h-4" />
                                      </Button>
                                    </div>
                                  </li>
                                ))}
                              </ul>
                            )}
                            <Dialog open={addSubCriteriaOpen === criteria.id} onOpenChange={(open) => {
                              setAddSubCriteriaOpen(open ? criteria.id : null);
                              if (!open) {
                                setNewSubCriteriaName("");
                                setNewSubCriteriaWeight("");
                                setNewSubCriteriaAuto(false);
                                setAddSubCriteriaError("");
                              }
                            }}>
                              <DialogTrigger asChild>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="mt-2"
                                  disabled={getSubCriteriaTotal(criteria) >= 100}
                                  title={
                                    getSubCriteriaTotal(criteria) >= 100
                                      ? "Sub-criteria already add up to 100%"
                                      : undefined
                                  }
                                >
                                  <Plus className="w-4 h-4 mr-2" />
                                  Add Sub-Criteria
                                </Button>
                              </DialogTrigger>
                              <DialogContent>
                                <DialogHeader>
                                  <DialogTitle className="flex items-center gap-2">
                                    <Plus className="w-5 h-5" />
                                    Add Sub-Criteria
                                  </DialogTitle>
                                </DialogHeader>
                                <form onSubmit={(e) => handleAddSubCriteria(e, criteria.id)} className="space-y-4">
                                  <div>
                                    <Input
                                      placeholder="Sub-criteria Name"
                                      value={newSubCriteriaName}
                                      onChange={e => setNewSubCriteriaName(e.target.value)}
                                      required
                                    />
                                  </div>
                                  <div>
                                    <Input
                                      type="number"
                                      placeholder="Weight (%)"
                                      value={newSubCriteriaWeight}
                                      onChange={e => setNewSubCriteriaWeight(e.target.value)}
                                      required
                                      min="0"
                                      max="100"
                                      step="0.1"
                                    />
                                  </div>
                                  <div className="flex items-center space-x-2">
                                    <input
                                      type="checkbox"
                                      id={`auto-${criteria.id}`}
                                      checked={newSubCriteriaAuto}
                                      onChange={e => setNewSubCriteriaAuto(e.target.checked)}
                                    />
                                    <label htmlFor={`auto-${criteria.id}`} className="text-sm">
                                      Auto-assign to all contestants
                                    </label>
                                  </div>
                                  {addSubCriteriaError && (
                                    <div className="text-destructive text-sm">{addSubCriteriaError}</div>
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
                                      Add Sub-Criteria
                                    </Button>
                                  </div>
                                </form>
                              </DialogContent>
                            </Dialog>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              });
            })()}
          </div>
        )}
      </div>

      {/* Edit Main Criteria Dialog */}
      <Dialog open={editMainCriteriaOpen} onOpenChange={setEditMainCriteriaOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Edit className="w-5 h-5" />
              Edit Main Criteria
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleEditMainCriteria} className="space-y-4">
            <div>
              <Input
                placeholder="Criteria Name"
                value={editMainCriteriaName}
                onChange={e => setEditMainCriteriaName(e.target.value)}
                required
              />
            </div>
            <div>
              <div className="text-xs text-muted-foreground mb-1">
                Share of the final score (%). Leave blank to use the total of its criteria.
              </div>
              <Input
                type="number"
                min={0}
                max={100}
                step={1}
                placeholder="Weight (%)"
                value={editMainCriteriaWeight}
                onChange={e => setEditMainCriteriaWeight(e.target.value)}
              />
            </div>
            {editMainCriteriaError && (
              <div className="text-destructive text-sm">{editMainCriteriaError}</div>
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
                Update Criteria
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Sub Criteria Dialog */}
      <Dialog open={editSubCriteriaOpen} onOpenChange={setEditSubCriteriaOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Edit className="w-5 h-5" />
              Edit Sub-Criteria
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleEditSubCriteria} className="space-y-4">
            <div>
              <Input
                placeholder="Sub-criteria Name"
                value={editSubCriteriaName}
                onChange={e => setEditSubCriteriaName(e.target.value)}
                required
              />
            </div>
            <div>
              <Input
                type="number"
                placeholder="Weight (%)"
                value={editSubCriteriaWeight}
                onChange={e => setEditSubCriteriaWeight(e.target.value)}
                required
                min="0"
                max="100"
                step="0.1"
              />
            </div>
            <div className="flex items-center space-x-2">
              <input
                type="checkbox"
                id="edit-auto"
                checked={editSubCriteriaAuto}
                onChange={e => setEditSubCriteriaAuto(e.target.checked)}
              />
              <label htmlFor="edit-auto" className="text-sm">
                Auto-assign to all contestants
              </label>
            </div>
            {editSubCriteriaError && (
              <div className="text-destructive text-sm">{editSubCriteriaError}</div>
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
                Update Sub-Criteria
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Main Criteria Dialog */}
      <AlertDialog open={deleteCriteriaOpen} onOpenChange={setDeleteCriteriaOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <Trash2 className="w-5 h-5" />
              Delete Main Criteria
            </AlertDialogTitle>
          </AlertDialogHeader>
          <div className="space-y-4">
            <p>Are you sure you want to delete &quot;{deletingCriteria?.name}&quot;?</p>
            <p className="text-destructive font-semibold">This action cannot be undone.</p>
          </div>
          <div className="flex gap-2 justify-end">
            <AlertDialogCancel>
              <X className="w-4 h-4 mr-2" />
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction onClick={handleDeleteCriteria} className="bg-destructive text-white hover:bg-destructive/90">
              <Trash2 className="w-4 h-4 mr-2" />
              Delete
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete Sub Criteria Dialog */}
      <AlertDialog open={deleteSubCriteriaOpen} onOpenChange={setDeleteSubCriteriaOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <Trash2 className="w-5 h-5" />
              Delete Sub-Criteria
            </AlertDialogTitle>
          </AlertDialogHeader>
          <div className="space-y-4">
            <p>Are you sure you want to delete &quot;{deletingSubCriteria?.name}&quot;?</p>
            <p className="text-destructive font-semibold">This action cannot be undone.</p>
          </div>
          <div className="flex gap-2 justify-end">
            <AlertDialogCancel>
              <X className="w-4 h-4 mr-2" />
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction onClick={handleDeleteSubCriteria} className="bg-destructive text-white hover:bg-destructive/90">
              <Trash2 className="w-4 h-4 mr-2" />
              Delete
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
