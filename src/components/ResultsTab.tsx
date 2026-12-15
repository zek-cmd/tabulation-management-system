"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogTrigger, DialogContent, DialogTitle, DialogHeader, DialogFooter } from "@/components/ui/dialog";
import { Card } from "@/components/ui/card";
import { CategoryRankTable } from "@/components/CategoryRankTable";
import { FinalRankTable } from "@/components/FinalRankTable";
import { RankPerJudgeTable } from "@/components/RankPerJudgeTable";
import { ContestantBreakdownTable } from "@/components/ContestantBreakdownTable";
import { Select, SelectTrigger, SelectContent, SelectItem, SelectValue } from "@/components/ui/select";
import { getApiUrl } from "@/lib/api";
import { useRealtimeData } from "@/lib/useRealtimeData";
import { isMultiPhase, phaseLabel, phaseOptions, storedPhases, type EventPhase } from "@/lib/phases";
import { Medal, Eye, Printer, Star, Mic, UserCheck, Crown, User, Waves, Sparkles } from "lucide-react";

type Category = {
  id: number;
  name: string;
  identifier: string;
  phase: string;
};

interface CategoryData {
  event: {
    id: number;
    name: string;
    date: string;
    institutionName: string;
    institutionAddress: string;
    venue: string;
  };
  criteria: {
    id: number;
    name: string;
    identifier: string;
  };
  contestants: Array<{
    contestantId: number;
    contestantName: string;
    scores: Array<{
      judgeId: number;
      judgeName: string;
      value: number;
    }>;
  }>;
}

interface ResultsTabProps {
  categories: Category[];
  categoriesLoading: boolean;
  eventId: string | string[] | undefined;
  event: Event;
  /** The phases this contest runs in, in the admin's order */
  phaseNames?: EventPhase[];
}

interface Event {
  id: number;
  name: string;
  /** PAGEANT or GENERAL. The per-judge and final ranks belong to pageants only. */
  eventType?: string;
  separateGenders: boolean;
  finalistsCount: number;
  currentPhase: string;
  hasTwoPhases: boolean;
  phases?: EventPhase[] | null;
}

export function ResultsTab({ categories, categoriesLoading, eventId, event, phaseNames }: ResultsTabProps) {
  // Results state
  const [categoryDialogs, setCategoryDialogs] = useState<Record<string, boolean>>({});
  const [categoryLoading, setCategoryLoading] = useState<Record<string, boolean>>({});
  const [categoryData, setCategoryData] = useState<Record<string, CategoryData | null>>({});
  const [categoryError, setCategoryError] = useState<Record<string, string>>({});
  const [rankPerJudgeDialog, setRankPerJudgeDialog] = useState(false);
  const [finalRankDialog, setFinalRankDialog] = useState(false);
  const [contestantRankDialog, setContestantRankDialog] = useState(false);
  // The admin picks what the printed final rank lists before it opens.
  const [printChoiceOpen, setPrintChoiceOpen] = useState(false);
  // Same question for the printed rank per judge.
  const [rankPerJudgePrintOpen, setRankPerJudgePrintOpen] = useState(false);
  // Per-judge and final ranks are pageant results; a general event shows only
  // its special categories and the contestant breakdown.
  const isPageant = (event?.eventType ?? "PAGEANT") === "PAGEANT";
  const [selectedViewPhase, setSelectedViewPhase] = useState<string>(event?.currentPhase || "PRELIMINARY");

  // Phase labels come from the admin's own list, so renames show up here too
  const phases = phaseNames ?? (event ? phaseOptions(event) : []);
  const multiPhase = event ? isMultiPhase(event) : false;
  const firstPhaseId = event ? storedPhases(event)[0]?.id : undefined;
  // With one phase the results are just "the" rank, with no phase wording
  const phaseName = phaseLabel(phases, selectedViewPhase);
  const rankTitle = multiPhase && phases.length > 1 ? `${phaseName} Rank` : "Final Rank";
  // Grows whenever a judge saves scores -> the open result dialogs refetch below
  const numericEventId = parseInt(Array.isArray(eventId) ? eventId[0] : (eventId || "0"));
  const realtimeVersion = useRealtimeData(numericEventId);

  // Map criteria identifier to icon component and color
  const getCategoryIcon = (identifier: string) => {
    const iconMap: Record<string, { icon: React.ElementType; color: string }> = {
      "best-in-talent": { icon: Star, color: "text-yellow-500" },
      "best-in-interview": { icon: Mic, color: "text-blue-500" },
      "best-in-sportswear": { icon: UserCheck, color: "text-green-500" },
      "best-in-gown": { icon: Sparkles, color: "text-purple-500" },
      "best-in-swimsuit": { icon: Waves, color: "text-cyan-500" },
    };
    return iconMap[identifier] || { icon: Crown, color: "text-purple-600" };
  };

  // Handle category dialog open/close and fetch data
  const handleCategoryDialogChange = (identifier: string, open: boolean) => {
    setCategoryDialogs(prev => ({ ...prev, [identifier]: open }));
    if (open && !categoryData[identifier] && !categoryLoading[identifier]) {
      setCategoryLoading(prev => ({ ...prev, [identifier]: true }));
      setCategoryError(prev => ({ ...prev, [identifier]: "" }));
      fetch(getApiUrl(`/api/category-scores?category=${encodeURIComponent(identifier)}&eventId=${Array.isArray(eventId) ? eventId[0] : eventId}&phase=${selectedViewPhase}`))
        .then(res => {
          if (!res.ok) {
            throw new Error(`HTTP ${res.status}: ${res.statusText}`);
          }
          return res.json();
        })
        .then((data) => {
          setCategoryData(prev => ({ ...prev, [identifier]: data }));
          setCategoryLoading(prev => ({ ...prev, [identifier]: false }));
        })
        .catch((error) => {
          console.error("Error fetching category scores:", error);
          setCategoryError(prev => ({ ...prev, [identifier]: error.message || "Failed to load category scores" }));
          setCategoryLoading(prev => ({ ...prev, [identifier]: false }));
        });
    }
    if (!open) {
      setCategoryData(prev => ({ ...prev, [identifier]: null }));
      setCategoryLoading(prev => ({ ...prev, [identifier]: false }));
      setCategoryError(prev => ({ ...prev, [identifier]: "" }));
    }
  };

  // Opens the printed final rank. The choice decides whether every contestant is
  // listed or only the strongest few per gender category.
  const openFinalRankPrint = (view: "all" | "top") => {
    const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";
    const id = Array.isArray(eventId) ? eventId[0] : eventId;
    const url = event?.hasTwoPhases
      ? `${basePath}/admin/events/${id}/results/print/final-rank?phase=${selectedViewPhase}&view=${view}`
      : `${basePath}/admin/events/${id}/results/print/final-rank?view=${view}`;
    window.open(url, "_blank");
  };

  // Opens the printed rank per judge, whole list or only the top of each gender group.
  const openRankPerJudgePrint = (view: "all" | "top") => {
    const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";
    const id = Array.isArray(eventId) ? eventId[0] : eventId;
    const url = event?.hasTwoPhases
      ? `${basePath}/admin/events/${id}/results/print/rank-per-judge?phase=${selectedViewPhase}&view=${view}`
      : `${basePath}/admin/events/${id}/results/print/rank-per-judge?view=${view}`;
    window.open(url, "_blank");
  };

  // Live refresh: when a judge saves scores, pull the numbers again for any
  // result dialog that is currently open, without closing it.
  useEffect(() => {
    if (realtimeVersion === 0) return;
    const openIdentifiers = Object.keys(categoryDialogs).filter(id => categoryDialogs[id]);
    if (openIdentifiers.length === 0 && !finalRankDialog && !contestantRankDialog && !rankPerJudgeDialog) return;

    openIdentifiers.forEach(identifier => {
      fetch(getApiUrl(`/api/category-scores?category=${encodeURIComponent(identifier)}&eventId=${numericEventId}&phase=${selectedViewPhase}`))
        .then(res => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`)))
        )
        .then(data => setCategoryData(prev => ({ ...prev, [identifier]: data })))
        .catch(error => console.error("Error refreshing category scores:", error));
    });
  }, [realtimeVersion, categoryDialogs, finalRankDialog, contestantRankDialog, rankPerJudgeDialog, numericEventId, selectedViewPhase]);

  return (
    <div className="h-full min-h-0 flex flex-col">
      <div className="sticky top-0 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 z-30 border-b flex-shrink-0 py-2 px-0">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 font-semibold text-lg">
            <Medal className="w-5 h-5 hidden md:flex" />
            <span className="hidden md:inline">Results Overview</span>
            {multiPhase && (
              <span className="text-sm text-muted-foreground hidden md:inline">
                 {phaseName} Round
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {multiPhase && phases.length > 1 && (
              <Select value={selectedViewPhase} onValueChange={setSelectedViewPhase}>
                <SelectTrigger className="w-40" size="sm">
                  <SelectValue placeholder="View phase" />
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
            {/* Who is on top inside one criteria, with its sub-criteria to pick from.
                It sits with the rank cards below, so it is not repeated here. */}
          </div>
        </div>
      </div>
      <div data-keep-scroll="admin-results" className="flex-1 overflow-y-auto pt-2">
        {categoriesLoading ? (
          <div className="text-center py-8">Loading categories...</div>
        ) : (
          <>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 w-full">
            {/* Special categories with identifiers */}
            {categories.filter(cat => cat.phase === selectedViewPhase).map(cat => {
              const iconInfo = getCategoryIcon(cat.identifier);
              const Icon = iconInfo.icon;
              return (
                <Card key={cat.id} className="w-full p-1 rounded shadow-none">
                  <div className="flex flex-row items-center justify-between gap-2 p-1">
                    <div className="flex flex-row items-center gap-1">
                      <Icon className={`w-5 h-5 ${iconInfo.color}`} />
                      <span className="text-base font-semibold">{cat.name}</span>
                    </div>
                    <div className="flex gap-1">
                      <Dialog open={categoryDialogs[cat.identifier]} onOpenChange={(open) => handleCategoryDialogChange(cat.identifier, open)}>
                        <DialogTrigger asChild>
                          <Button variant="outline" size="icon" aria-label="View" title={`View ${cat.name} Results`}>
                            <Eye />
                          </Button>
                        </DialogTrigger>
                        {!!categoryDialogs[cat.identifier] && (
                          <DialogContent className="w-[90vw] max-w-[90vw] flex flex-col" style={{ maxHeight: "92vh" }}>
                            <DialogHeader className="flex-shrink-0 sticky top-0 border-b pb-4">
                              <div className="flex items-center gap-2">
                                <Icon className={`w-5 h-5 ${iconInfo.color}`} />
                                <DialogTitle>{cat.name}</DialogTitle>
                              </div>
                            </DialogHeader>
                            <div className="sheet-surface flex-1 min-h-0 overflow-y-auto rounded-md border p-2">
                              {categoryLoading[cat.identifier] ? (
                                <div className="py-4 text-center text-muted-foreground">Loading...</div>
                              ) : categoryError[cat.identifier] ? (
                                <div className="py-4 text-center text-destructive">{categoryError[cat.identifier]}</div>
                              ) : categoryData[cat.identifier] && categoryData[cat.identifier]?.contestants?.length ? (
                                <CategoryRankTable contestants={categoryData[cat.identifier]!.contestants} eventSettings={event} />
                              ) : (
                                <div className="py-4 text-center text-muted-foreground">No scores found.</div>
                              )}
                            </div>
                            <DialogFooter>
                              <Button
                                onClick={() => {
                                  const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";
                                  const url = event?.hasTwoPhases 
                                    ? `${basePath}/admin/events/${Array.isArray(eventId) ? eventId[0] : eventId}/results/print/category/${cat.identifier}?phase=${selectedViewPhase}`
                                    : `${basePath}/admin/events/${Array.isArray(eventId) ? eventId[0] : eventId}/results/print/category/${cat.identifier}`;
                                  window.open(url, '_blank');
                                }}
                                aria-label="Print"
                                title={`Print ${cat.name} Results`}
                              >
                                <Printer className="mr-2" /> Print
                              </Button>
                            </DialogFooter>
                          </DialogContent>
                        )}
                      </Dialog>
                      <Button
                        variant="outline"
                        size="icon"
                        aria-label="Print"
                        title={`Print ${cat.name} Results`}
                        onClick={() => {
                          const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";
                          const url = event?.hasTwoPhases 
                            ? `${basePath}/admin/events/${Array.isArray(eventId) ? eventId[0] : eventId}/results/print/category/${cat.identifier}?phase=${selectedViewPhase}`
                            : `${basePath}/admin/events/${Array.isArray(eventId) ? eventId[0] : eventId}/results/print/category/${cat.identifier}`;
                          window.open(url, '_blank');
                        }}
                      >
                        <Printer />
                      </Button>
                    </div>
                  </div>
                </Card>
              );
            })}
            {/* Rank per Judge - pageants only */}
            {isPageant && (
            <Card className="w-full p-1 rounded shadow-none">
              <div className="flex flex-row items-center justify-between gap-2 p-1">
                <div className="flex flex-row items-center gap-1">
                  <UserCheck className="w-5 h-5 text-green-500" />
                  <span className="text-base font-semibold">Rank per Judge</span>
                </div>
                <div className="flex gap-1">
                  <Dialog open={rankPerJudgeDialog} onOpenChange={setRankPerJudgeDialog}>
                    <DialogTrigger asChild>
                      <Button variant="outline" size="icon" aria-label="View" title="View Rank per Judge">
                        <Eye />
                      </Button>
                    </DialogTrigger>
                    <DialogContent
                      className="w-full flex flex-col"
                      style={{ width: "90vw", maxWidth: "90vw", maxHeight: "92vh" }}
                    >
                      <DialogHeader className="flex-shrink-0 sticky top-0 border-b pb-4">
                        <div className="flex items-center gap-2">
                          <UserCheck className="w-5 h-5 text-green-500" />
                          <DialogTitle>Rank per Judge</DialogTitle>
                        </div>
                      </DialogHeader>
                      <div className="sheet-surface flex-1 min-h-0 overflow-y-auto rounded-md border p-2">
                        <RankPerJudgeTable eventId={parseInt(Array.isArray(eventId) ? eventId[0] : eventId!)} phase={selectedViewPhase} eventSettings={event} />
                      </div>
                      <DialogFooter>
                        <Button
                          onClick={() => {
                            setRankPerJudgeDialog(false);
                            setRankPerJudgePrintOpen(true);
                          }}
                          aria-label="Print"
                          title="Print Rank per Judge"
                        >
                          <Printer className="mr-2" /> Print
                        </Button>
                      </DialogFooter>
                    </DialogContent>
                  </Dialog>
                  <Dialog open={rankPerJudgePrintOpen} onOpenChange={setRankPerJudgePrintOpen}>
                    <DialogTrigger asChild>
                      <Button
                        variant="outline"
                        size="icon"
                        aria-label="Print"
                        title="Print Rank per Judge"
                      >
                        <Printer />
                      </Button>
                    </DialogTrigger>
                    <DialogContent className="w-full max-w-md">
                      <DialogHeader>
                        <DialogTitle>What should the printed rank per judge show?</DialogTitle>
                      </DialogHeader>
                      <div className="space-y-2 pt-1">
                        <Button
                          variant="outline"
                          className="w-full justify-start text-left h-auto py-2"
                          onClick={() => {
                            openRankPerJudgePrint("all");
                            setRankPerJudgePrintOpen(false);
                          }}
                        >
                          <span className="flex flex-col items-start gap-0.5">
                            <span className="text-sm font-medium">Every contestant</span>
                            <span className="text-xs font-normal text-muted-foreground">
                              The full list, in rank order.
                            </span>
                          </span>
                        </Button>
                        <Button
                          variant="outline"
                          className="w-full justify-start text-left h-auto py-2"
                          onClick={() => {
                            openRankPerJudgePrint("top");
                            setRankPerJudgePrintOpen(false);
                          }}
                        >
                          <span className="flex flex-col items-start gap-0.5">
                            <span className="text-sm font-medium">Top per gender category</span>
                            <span className="text-xs font-normal text-muted-foreground">
                              Only the top {event?.finalistsCount ?? 5} of each category, so the
                              winners are easy to tell apart.
                            </span>
                          </span>
                        </Button>
                      </div>
                    </DialogContent>
                  </Dialog>
                </div>
              </div>
            </Card>
            )}
            {/* Contestant Rank */}
            <Card className="w-full p-1 rounded shadow-none">
              <div className="flex flex-row items-center justify-between gap-2 p-1">
                <div className="flex flex-row items-center gap-1">
                  <User className="w-5 h-5 text-pink-500" />
                  <span className="text-base font-semibold">Contestant Rank</span>
                </div>
                <div className="flex gap-1">
                  <Dialog open={contestantRankDialog} onOpenChange={setContestantRankDialog}>
                    <DialogTrigger asChild>
                      <Button variant="outline" size="icon" aria-label="View" title="View Contestant Rank">
                        <Eye />
                      </Button>
                    </DialogTrigger>
                    <DialogContent
                      className="w-full flex flex-col"
                      style={{ width: "90vw", maxWidth: "90vw", maxHeight: "92vh" }}
                    >
                      <DialogHeader className="flex-shrink-0 sticky top-0 border-b pb-4">
                        <div className="flex items-center gap-2">
                          <User className="w-5 h-5 text-pink-500" />
                          <DialogTitle>Contestant Rank</DialogTitle>
                        </div>
                      </DialogHeader>
                      <div className="sheet-surface flex-1 min-h-0 overflow-y-auto rounded-md border p-2">
                        <ContestantBreakdownTable eventId={parseInt(Array.isArray(eventId) ? eventId[0] : eventId!)} phase={selectedViewPhase} eventSettings={event} />
                      </div>
                    </DialogContent>
                  </Dialog>
                </div>
              </div>
            </Card>
            {/* Overall Rank - pageants only */}
            {isPageant && (
            <Card className="w-full p-1 rounded shadow-none">
              <div className="flex flex-row items-center justify-between gap-2 p-1">
                <div className="flex flex-row items-center gap-1">
                  <Crown className={`w-5 h-5 ${selectedViewPhase === firstPhaseId ? "text-yellow-500" : "text-red-500"}`} />
                  <span className="text-base font-semibold">{rankTitle}</span>
                </div>
                <div className="flex gap-1">
                  <Dialog open={finalRankDialog} onOpenChange={setFinalRankDialog}>
                    <DialogTrigger asChild>
                      <Button variant="outline" size="icon" aria-label="View" title="View Final Rank">
                        <Eye />
                      </Button>
                    </DialogTrigger>
                    <DialogContent
                      className="w-full flex flex-col"
                      style={{ width: "90vw", maxWidth: "90vw", maxHeight: "92vh" }}
                    >
                      <DialogHeader className="flex-shrink-0 sticky top-0 border-b pb-4">
                        <div className="flex items-center gap-2">
                          <Crown className={`w-5 h-5 ${selectedViewPhase === firstPhaseId ? "text-yellow-500" : "text-red-500"}`} />
                          <DialogTitle>{rankTitle}</DialogTitle>
                        </div>
                      </DialogHeader>
                      <div className="sheet-surface flex-1 min-h-0 overflow-y-auto rounded-md border p-2">
                        <FinalRankTable eventId={parseInt(Array.isArray(eventId) ? eventId[0] : eventId!)} phase={selectedViewPhase} eventSettings={event} />
                      </div>
                      <DialogFooter>
                        <Button
                          onClick={() => {
                            setFinalRankDialog(false);
                            setPrintChoiceOpen(true);
                          }}
                          aria-label="Print"
                          title={`Print ${rankTitle}`}
                        >
                          <Printer className="mr-2" /> Print
                        </Button>
                      </DialogFooter>
                    </DialogContent>
                  </Dialog>
                  <Dialog open={printChoiceOpen} onOpenChange={setPrintChoiceOpen}>
                    <DialogTrigger asChild>
                      <Button
                        variant="outline"
                        size="icon"
                        aria-label="Print"
                        title={`Print ${event?.hasTwoPhases ? (selectedViewPhase === "PRELIMINARY" ? "Preliminary" : "Final") : "Final"} Rank`}
                      >
                        <Printer />
                      </Button>
                    </DialogTrigger>
                    <DialogContent className="w-full max-w-md">
                      <DialogHeader>
                        <DialogTitle>What should the printed rank show?</DialogTitle>
                      </DialogHeader>
                      <div className="space-y-2 pt-1">
                        <Button
                          variant="outline"
                          className="w-full justify-start text-left h-auto py-2"
                          onClick={() => {
                            openFinalRankPrint("all");
                            setPrintChoiceOpen(false);
                          }}
                        >
                          <span className="flex flex-col items-start gap-0.5">
                            <span className="text-sm font-medium">Every contestant</span>
                            <span className="text-xs font-normal text-muted-foreground">
                              The full list, in rank order.
                            </span>
                          </span>
                        </Button>
                        <Button
                          variant="outline"
                          className="w-full justify-start text-left h-auto py-2"
                          onClick={() => {
                            openFinalRankPrint("top");
                            setPrintChoiceOpen(false);
                          }}
                        >
                          <span className="flex flex-col items-start gap-0.5">
                            <span className="text-sm font-medium">Top per gender category</span>
                            <span className="text-xs font-normal text-muted-foreground">
                              Only the top {event?.finalistsCount ?? 5} of each category, so the
                              winners are easy to tell apart.
                            </span>
                          </span>
                        </Button>
                      </div>
                    </DialogContent>
                  </Dialog>
                </div>
              </div>
            </Card>
            )}
          </div>
          </>
        )}
      </div>
    </div>
  );
}
