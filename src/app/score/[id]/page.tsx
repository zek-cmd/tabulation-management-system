"use client";
import { getApiUrl } from "@/lib/api";
import { isPhaseLocked, withPhaseLock, type LockedPhaseMap } from "@/lib/judgeLocks";
import { criteriaInScope } from "@/lib/criteriaScope";
import { isMultiPhase, phaseRoundLabel, phaseOptions, storedPhases, type EventPhase } from "@/lib/phases";
import { minScoreFor, DEFAULT_MIN_SCORE_PERCENT } from "@/lib/scoreLimits";
import { canonicalGender, genderGroupLabel, genderGroupsFor, genderOrderList, genderKey, OTHER_GENDER, sexRowClass, sexSortOrderWith, sexTag } from "@/lib/gender";
import { compareByNumberThenName, compareContestantNames } from "@/lib/contestantSort";
import { compareByRepresentingThenNumber } from "@/lib/representing";

import "../score-shake.css";

import { Fragment, useEffect, useState, useCallback, useRef, type FocusEvent } from "react";
import { connectJudgeSocket, disconnectJudgeSocket, joinEventRoom, markJudgeOffline, reconnectJudgeSocket, claimJudgeSession, getJudgeSessionId, JUDGE_SESSION_CONFLICT_EVENT } from "@/lib/judgeSocket";
import { JudgeChatFab } from "@/components/ChatPanel";
import { ScoreKeypad, hitsKeypadCloseGuard, type ScoreKeypadKey } from "@/components/ScoreKeypad";
import { CriteriaSubmitDialog } from "@/components/CriteriaSubmitDialog";
import { Confetti } from "@/components/Confetti";
import { useParams } from "next/navigation";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import { ArrowDownAZ, ArrowUpDown, CheckCircle2, Moon, Sun } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

// How long the confetti burst lives after a submit
const CONFETTI_MS = 2200;

interface Contestant {
  id: number;
  number: number;
  name: string;
  sex?: string;
  grade?: string;
  absent?: boolean;
}

interface Criteria {
  id: number;
  name: string;
  weight?: number | null;
  subCriterias: SubCriteria[];
}

interface SubCriteria {
  id: number;
  name: string;
  weight: number;
  autoAssignToAllContestants: boolean;
}

interface Score {
  contestantId: number;
  value: number;
}

export default function JudgeScorePage() {
  const params = useParams();
  const judgeId = params?.id;
  const [event, setEvent] = useState<{ id: number; name: string; currentPhase: string; separateGenders: boolean; genderOrder?: string; genders?: unknown; representingOrder?: unknown; eventType?: string; separateTalent: boolean; hasTwoPhases: boolean; phases?: EventPhase[] | null; finalistsCount: number | null; tieBreakingStrategy?: string; minScorePercent?: number; submitByCriteria?: boolean; submitCriteriaIds?: unknown } | null>(null);
  const [judge, setJudge] = useState<{ id: number; name: string; number: number; lockedPreliminary: boolean; lockedFinal: boolean; lockedPhases?: LockedPhaseMap | null } | null>(null);
  const [contestants, setContestants] = useState<Contestant[]>([]);
  const [filteredContestants, setFilteredContestants] = useState<Contestant[]>([]);
  // How the judge's sheet is ordered. Number first by default; contestants
  // sharing a number fall back to their names, A to Z. "REPRESENTING" groups
  // the rows the way the admin arranged them in the event settings.
  const [sortMode, setSortMode] = useState<"NUMBER" | "NAME" | "NUMBER_DESC" | "REPRESENTING">("NUMBER");
  // A pageant has representing groups to sort by; a general event does not.
  const isPageantEvent = (event?.eventType ?? "PAGEANT") === "PAGEANT";
  // An order that no longer applies (representing on a general event) falls
  // back to number order instead of leaving the sheet unsorted.
  const activeSortMode: "NUMBER" | "NAME" | "NUMBER_DESC" | "REPRESENTING" =
    sortMode === "REPRESENTING" && !isPageantEvent ? "NUMBER" : sortMode;
  const [criteria, setCriteria] = useState<Criteria[]>([]);
  const [scores, setScores] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [connectionStatus, setConnectionStatus] = useState<'connected' | 'connecting' | 'disconnected'>('connecting');
  const [adminEncodedTalentCriteria, setAdminEncodedTalentCriteria] = useState<Set<number>>(new Set());
  // Bumped whenever the admin changes contestants, judges or criteria
  const [dataVersion, setDataVersion] = useState(0);
  // On touch devices (phones/tablets) a tapped score box opens the floating
  // numeric keypad instead of the virtual keyboard. keypadTarget is the box
  // being edited; its header carries the weight guide. On desktop/laptop
  // there is no tooltip — focusing a box just tracks it for the keypad logic.
  const [isTouchDevice, setIsTouchDevice] = useState(false);
  const [keypadTarget, setKeypadTarget] = useState<{ contestantId: number; subCriteriaId: number; weight: number; subName: string; mainName: string; min: number } | null>(null);
  const activeScoreInputRef = useRef<HTMLInputElement | null>(null);
  // Just after the pad closes, a ghost of the closing tap can land on the box
  // under the × and focus it (iOS) — ignore focus for this long so it cannot
  // bring the pad straight back. A real tap after that works as usual.
  const keypadSuppressUntilRef = useRef(0);
  const keypadHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const mq = window.matchMedia("(pointer: coarse)");
    const update = () => setIsTouchDevice(mq.matches || "ontouchstart" in window);
    update();
    mq.addEventListener?.("change", update);
    return () => mq.removeEventListener?.("change", update);
  }, []);
  useEffect(() => {
    const swallow = (ev: Event) => {
      const e = ev as TouchEvent & MouseEvent;
      const touch = e.changedTouches?.[0] ?? e.touches?.[0];
      const x = touch?.clientX ?? e.clientX;
      const y = touch?.clientY ?? e.clientY;
      if (typeof x !== "number" || typeof y !== "number") return;
      if (hitsKeypadCloseGuard(x, y)) {
        ev.preventDefault();
        ev.stopPropagation();
      }
    };
    const opts: AddEventListenerOptions = { capture: true, passive: false };
    const types = ["pointerdown", "touchstart", "touchend", "mousedown", "mouseup", "click"] as const;
    types.forEach(type => window.addEventListener(type, swallow, opts));
    return () => types.forEach(type => window.removeEventListener(type, swallow, opts));
  }, []);
  const cancelKeypadHide = useCallback(() => {
    if (keypadHideTimerRef.current) clearTimeout(keypadHideTimerRef.current);
    keypadHideTimerRef.current = null;
  }, []);
  // Hiding waits a beat: moving to the next box blurs this one first, and the
  // next box's focus cancels the hide so the pad stays up for the new box.
  const scheduleKeypadHide = useCallback(() => {
    cancelKeypadHide();
    keypadHideTimerRef.current = setTimeout(() => {
      const active = document.activeElement as HTMLElement | null;
      if (active && active.dataset?.scoreInput !== undefined) return;
      setKeypadTarget(null);
      activeScoreInputRef.current = null;
    }, 200);
  }, [cancelKeypadHide]);
  // True while the confetti burst is on screen after a submit
  const [showConfetti, setShowConfetti] = useState(false);
  // True while the "Are you sure?" dialog is open, waiting for the judge to press Yes
  const [showSubmitConfirm, setShowSubmitConfirm] = useState(false);
  // Criteria-at-a-time mode: the main criteria this judge already submitted for
  // this phase, and the confirm that closes the criteria being filled now.
  const [criteriaDoneIds, setCriteriaDoneIds] = useState<Set<number>>(new Set());
  // Criteria the admin reopened for THIS judge. They are shown again even when
  // the event's ticked list leaves them out, which is how a specific judge gets
  // temporary access without the admin editing the event.
  const [reopenedCriteriaIds, setReopenedCriteriaIds] = useState<Set<number>>(new Set());
  // Which boxes the admin opened inside a reopened criteria. An empty list for a
  // criteria means the whole thing came back; a list means only those boxes did.
  const [reopenedSubCriteria, setReopenedSubCriteria] = useState<Record<number, number[]>>({});
  // Boxes that stay locked inside a partly unlocked criteria: the admin opened
  // only some of its boxes, so the ones they did not name remain submitted.
  const [reopenedLocked, setReopenedLocked] = useState<Record<number, number[] | null>>({});
  // The boxes each finished criteria actually closed. A null entry means the
  // whole criteria was submitted (an older row).
  const [submittedSubCriteria, setSubmittedSubCriteria] = useState<Record<number, number[] | null>>({});
  const [showSubmitAllConfirm, setShowSubmitAllConfirm] = useState(false);
  // The picker where the judge ticks which criteria / sub-criteria to submit.
  const [showCriteriaSubmit, setShowCriteriaSubmit] = useState(false);
  const pendingAllRef = useRef<{ criteriaIds: number[]; scores: { contestantId: number; subCriteriaId: number; value: number }[] } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // The contestant being submitted, shown in the confirmation dialog
  const [pendingContestant, setPendingContestant] = useState<Contestant | null>(null);
  // The scores waiting for confirmation, kept here so Yes can send them
  const pendingPayloadRef = useRef<{ contestantId: number; subCriteriaId: number; value: number }[]>([]);
  // Contestants this judge has already submitted for this phase; only their fields lock
  const [submittedIds, setSubmittedIds] = useState<Set<number>>(new Set());
  // Contestants the admin cleared while this screen was open. Their boxes stay
  // empty even if an older autosave still holds their old numbers.
  const [resetIds, setResetIds] = useState<Set<number>>(new Set());
  // The scores the server last had, per contestant. When they disappear from the
  // server the admin cleared that row - noticed even without the live message.
  const savedKeysRef = useRef<Record<number, Set<string>>>({});
  // Which contestants were locked when the sheet last read the server. A lock that
  // disappears means the admin unlocked that row - noticed from the data itself,
  // so the notice still appears if the live message arrives while this screen is
  // reconnecting.
  const lockedAgoRef = useRef<Set<number> | null>(null);
  // The criteria this judge had finished on the previous load, so a criteria the
  // admin reopens (unlock or clear) can be announced on this screen.
  const doneCriteriaAgoRef = useRef<Set<number> | null>(null);
  // The reload effect runs when a live change arrives, so it must never re-run
  // just because a new list object was set. These refs keep the latest values.
  const resetIdsRef = useRef<Set<number>>(new Set());
  resetIdsRef.current = resetIds;
  const contestantsRef = useRef(contestants);
  const criteriaRef = useRef(criteria);
  criteriaRef.current = criteria;
  contestantsRef.current = contestants;
  // True once the judge has submitted every visible contestant, which locks the whole screen
  const [allSubmitted, setAllSubmitted] = useState(false);
  // The confetti hides itself after a couple of seconds.
  useEffect(() => {
    if (!showConfetti) return;
    const timer = setTimeout(() => setShowConfetti(false), CONFETTI_MS);
    return () => clearTimeout(timer);
  }, [showConfetti]);

  // Theme toggle function
  const toggleTheme = () => {
    const newTheme = theme === 'light' ? 'dark' : 'light';
    setTheme(newTheme);
    localStorage.setItem('judge-theme', newTheme);
    document.documentElement.classList.toggle('dark', newTheme === 'dark');
  };

  // Load theme from localStorage on mount
  useEffect(() => {
    const savedTheme = localStorage.getItem('judge-theme') as 'light' | 'dark' | null;
    const initialTheme = savedTheme || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    setTheme(initialTheme);
    document.documentElement.classList.toggle('dark', initialTheme === 'dark');
  }, []);

  // Function to determine finalists based on preliminary scores
  const determineFinalists = useCallback(async (eventId: number, finalistsCount: number, separateGenders: boolean, allContestants: Contestant[], tieBreakingStrategy?: string) => {
    try {
      // Fetch preliminary scores
      const prelimScoresRes = await fetch(getApiUrl(`/api/raw-scores?eventId=${eventId}&phase=PRELIMINARY`));
      const prelimData = await prelimScoresRes.json();

      if (!prelimData.scores || prelimData.scores.length === 0) {
        // No preliminary scores, show all contestants
        return allContestants;
      }

      // Calculate average and total scores per contestant
      const contestantScores: Record<number, { total: number; count: number; average: number; contestant: Contestant }> = {};

      prelimData.scores.forEach((score: Score) => {
        if (!contestantScores[score.contestantId]) {
          const contestant = allContestants.find((c: Contestant) => c.id === score.contestantId);
          if (contestant) {
            contestantScores[score.contestantId] = { total: 0, count: 0, average: 0, contestant };
          }
        }
        if (contestantScores[score.contestantId]) {
          contestantScores[score.contestantId].total += score.value;
          contestantScores[score.contestantId].count += 1;
        }
      });

      // Calculate averages
      Object.values(contestantScores).forEach(data => {
        data.average = data.total / data.count;
      });

      const averages = Object.entries(contestantScores).map(([id, data]) => ({
        id: parseInt(id),
        average: data.average,
        totalScore: data.total,
        contestant: data.contestant
      }));

      // Helper function to get finalists with configurable tie handling
      const getFinalistsWithStrategy = async (contestants: typeof averages, count: number, strategy: string = 'INCLUDE_TIES') => {
        const sorted = contestants.sort((a, b) => b.average - a.average);
        
        if (sorted.length <= count) {
          return sorted.map(avg => avg.contestant);
        }

        // Get the main qualifiers (definitely advance)
        const definitelyQualified = sorted.slice(0, count);
        const cutoffScore = definitelyQualified[count - 1].average;
        
        // Find contestants tied with the last qualifier
        const tiedContestants = sorted.filter(c => c.average === cutoffScore);
        
        // If no ties, return the exact count
        if (tiedContestants.length === 1) {
          return definitelyQualified.map(avg => avg.contestant);
        }

        // Handle ties based on strategy
        switch (strategy) {
          case 'INCLUDE_TIES':
            // Include all contestants who meet or exceed the cutoff score
            return sorted.filter(avg => avg.average >= cutoffScore).map(avg => avg.contestant);

          case 'TOTAL_SCORE':
            // Use total preliminary score as tiebreaker
            const tiesSorted = tiedContestants.sort((a, b) => b.totalScore - a.totalScore);
            const nonTiedQualified = sorted.filter(c => c.average > cutoffScore);
            const slotsRemaining = count - nonTiedQualified.length;
            return [...nonTiedQualified, ...tiesSorted.slice(0, slotsRemaining)].map(avg => avg.contestant);

          case 'CONTESTANT_NUMBER':
            // Use contestant number as tiebreaker (lower number wins)
            const numberSorted = tiedContestants.sort((a, b) => (a.contestant.number || 999) - (b.contestant.number || 999));
            const nonTiedQualified2 = sorted.filter(c => c.average > cutoffScore);
            const slotsRemaining2 = count - nonTiedQualified2.length;
            return [...nonTiedQualified2, ...numberSorted.slice(0, slotsRemaining2)].map(avg => avg.contestant);

          case 'MANUAL_SELECTION':
            // Check if manual selections exist for this event
            try {
              const manualRes = await fetch(getApiUrl(`/api/admin/manual-finalists?eventId=${eventId}`));
              const manualData = await manualRes.json();
              
              if (manualRes.ok && manualData.selections && manualData.selections.length > 0) {
                // Use manual selections
                const manualIds = manualData.selections.map((s: { contestant: { id: number } }) => s.contestant.id);
                return averages
                  .filter(avg => manualIds.includes(avg.contestant.id))
                  .map(avg => avg.contestant);
              } else {
                // No manual selections yet, include all tied contestants for admin selection
                console.warn('Manual tie-breaking required - including all tied contestants for admin selection');
                return sorted.filter(avg => avg.average >= cutoffScore).map(avg => avg.contestant);
              }
            } catch (error) {
              console.error('Error fetching manual selections:', error);
              // Fallback to including all tied contestants
              return sorted.filter(avg => avg.average >= cutoffScore).map(avg => avg.contestant);
            }

          default:
            // Fallback to including ties
            return sorted.filter(avg => avg.average >= cutoffScore).map(avg => avg.contestant);
        }
      };

      if (separateGenders) {
        // Separate by gender: every gender group present is judged on its own
        const genderFinalists: Contestant[] = [];

        for (const gender of genderGroupsFor(allContestants.map(c => c.sex))) {
          const group = averages.filter(avg => canonicalGender(avg.contestant.sex) === gender);
          if (group.length === 0) continue;
          // Get finalists for each gender using the specified strategy
          genderFinalists.push(...await getFinalistsWithStrategy(group, finalistsCount, tieBreakingStrategy));
        }

        return genderFinalists;
      } else {
        // Overall top finalists with strategy-based tie handling
        return await getFinalistsWithStrategy(averages, finalistsCount, tieBreakingStrategy);
      }
    } catch (error) {
      console.error('Error determining finalists:', error);
      return allContestants; // Fallback to all contestants
    }
  }, []);

  // Socket connection handlers
  const handleConnect = useCallback(() => {
    console.log("Socket connected successfully");
    setConnectionStatus(prev => {
      // Show success toast if we were previously disconnected
      if (prev === 'disconnected') {
        toast.success("Connection restored!", { position: "bottom-center" });
      }
      return 'connected';
    });
  }, []);

  const handleDisconnect = useCallback(() => {
    console.log("Socket disconnected");
    setConnectionStatus('disconnected');
    toast.error("Connection lost. Trying to reconnect...", { position: "bottom-center" });
  }, []);

  const handleConnecting = useCallback(() => {
    console.log("Socket connecting");
    setConnectionStatus('connecting');
  }, []);

  useEffect(() => {
    async function fetchData() {
      // First fetch the judge to get eventId (and pick up any admin edit)
      // Only this judge's own record is needed. Fetching the whole judge list
      // every time loaded every judge of every event just to find one.
      const judgeRes = await fetch(getApiUrl(`/api/admin/judges/${judgeId}`));
      const foundJudge = judgeRes.ok ? await judgeRes.json() : null;
      if (!foundJudge) return;
      setJudge(foundJudge);

      // The event and the contestant list both need only the event id, so they
      // are asked for at the same time instead of one after the other. Each
      // round trip on a phone costs a noticeable wait.
      const [eventRes, contestantsRes] = await Promise.all([
        fetch(getApiUrl(`/api/admin/events/active?eventId=${foundJudge.eventId}`)),
        fetch(getApiUrl(`/api/admin/contestants?eventId=${foundJudge.eventId}`)),
      ]);
      const eventData = await eventRes.json();
      if (!eventData.length) return;
      setEvent(eventData[0]);

      const allContestants = await contestantsRes.json();
      setContestants(allContestants);
      // An absent contestant is left off the sheet. Their saved scores stay in
      // the database, so marking them present again brings the row back as it was.
      const presentContestants = Array.isArray(allContestants)
        ? allContestants.filter((c: Contestant) => !c.absent)
        : allContestants;

      // Apply finalist filtering if in final phase and conditions are met
      if (eventData[0].currentPhase === storedPhases(eventData[0]).at(-1)?.id && eventData[0].hasTwoPhases && eventData[0].finalistsCount) {
        const finalists = await determineFinalists(foundJudge.eventId, eventData[0].finalistsCount, eventData[0].separateGenders, presentContestants, eventData[0].tieBreakingStrategy);
        setFilteredContestants(finalists);
      } else {
        setFilteredContestants(presentContestants);
      }

      const criteriaRes = await fetch(getApiUrl(`/api/admin/criteria?eventId=${foundJudge.eventId}&phase=${eventData[0]?.currentPhase || 'PRELIMINARY'}`));
      setCriteria(await criteriaRes.json());
      setLoading(false);
    }
    if (judgeId) {
      fetchData();
    }
    // The socket is connected and cleaned up by the listener effect below,
    // so a data refresh here never knocks the judge out of the event room.
  }, [judgeId, determineFinalists, dataVersion]);

  // One device per judge: claim this judge's single session for this tab.
  // The first device to claim keeps scoring; a second device that claims
  // the same judge (from the menu, by typing the address, or while this
  // screen is already open) is refused by the server and signed out to
  // the Tabulation System menu. The same refusal can also arrive later,
  // mid-scoring, through the conflict event (heartbeat or socket).
  useEffect(() => {
    if (!judgeId) return;
    const id = Array.isArray(judgeId) ? judgeId[0] : judgeId;
    let cancelled = false;
    let redirected = false;
    const goHome = () => {
      if (redirected) return;
      redirected = true;
      // The menu shows the explanation, because this page is about to go away.
      try { sessionStorage.setItem("judge-session-kicked", "1"); } catch { /* storage blocked: the menu just opens quietly */ }
      toast.error("This judge account is already active on another device. This device has been signed out.", { position: "bottom-center" });
      const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";
      window.location.href = basePath + "/";
    };
    const handleConflict = () => goHome();
    window.addEventListener(JUDGE_SESSION_CONFLICT_EVENT, handleConflict);
    (async () => {
      const owned = await claimJudgeSession(id);
      if (!cancelled && !owned) goHome();
    })();
    return () => {
      cancelled = true;
      window.removeEventListener(JUDGE_SESSION_CONFLICT_EVENT, handleConflict);
    };
  }, [judgeId]);

  // Join event room and listen for phase changes when event is loaded
  useEffect(() => {
    if (!event?.id || !judgeId) return;

    const socket = connectJudgeSocket(Array.isArray(judgeId) ? judgeId[0] : judgeId);
    // Join now if ready; judgeSocket joins again after every reconnect.
    joinEventRoom(event.id);

    const handlePhaseChanged = (data: { currentPhase: string }) => {
      setEvent(prev => prev ? { ...prev, currentPhase: data.currentPhase } : null);
    };

    const handleJudgeLockChanged = (data: { judgeId: number; phase: string; locked: boolean }) => {
      console.log("Judge lock changed event received:", data);
      // Only update if this event is for the current judge
      if (judgeId && parseInt(judgeId.toString()) === data.judgeId) {
        setJudge(prev => prev ? { ...prev, lockedPhases: withPhaseLock(prev, data.phase, data.locked) } : null);
      }
    };

    const handleDataChanged = (data: { eventId: number; type: string }) => {
      console.log("Admin data change received:", data);
      // Pull fresh contestants, judges and criteria without a page refresh
      setDataVersion(v => v + 1);
    };

    // The admin unlocked or cleared one of this judge's finished criteria.
    // A plain data change refreshed the numbers but did not put the criteria
    // back on screen, so this has its own message: the criteria is taken off
    // the "done" list and its opened boxes are remembered, then the sheet
    // reloads so the boxes appear straight away - no page refresh needed.
    const handleCriteriaReopened = (data: {
      eventId: number;
      judgeId: number;
      criteriaId: number;
      subCriteriaIds?: number[];
    }) => {
      if (!data) return;
      if (judgeId && Number(judgeId) !== Number(data.judgeId)) return;
      if (event?.id && Number(data.eventId) !== Number(event.id)) return;

      const criteriaId = Number(data.criteriaId);
      const openedSubs = Array.isArray(data.subCriteriaIds)
        ? data.subCriteriaIds.map(v => Number(v)).filter(n => Number.isFinite(n) && n > 0)
        : [];

      setCriteriaDoneIds(prev => {
        if (!prev.has(criteriaId)) return prev;
        const next = new Set(prev);
        next.delete(criteriaId);
        return next;
      });
      setReopenedCriteriaIds(prev => new Set(prev).add(criteriaId));
      setReopenedSubCriteria(prev => ({ ...prev, [criteriaId]: openedSubs }));
      // The notice was just shown here, so the reload that follows must stay
      // quiet about it: one message per reopen, never two.
      if (doneCriteriaAgoRef.current) {
        const next = new Set(doneCriteriaAgoRef.current);
        next.delete(criteriaId);
        doneCriteriaAgoRef.current = next;
      }
      toast.info("The admin reopened a criteria for you to edit again.", {
        position: "bottom-center",
      });
      // The sheet reloads itself, so the reopened criteria and its boxes show
      // up immediately instead of waiting for the next poll.
      setDataVersion(v => v + 1);
    };

    // The admin cleared ONE contestant's scores: empty just that row here, so the
    // judge can score it again from scratch without touching any other contestant.
    const handleContestantReset = (data: {
      eventId: number;
      judgeId: number;
      contestantId: number;
      phase: string;
    }) => {
      if (!data) return;
      // This event carries the reset, so pull fresh scores and submissions too.
      setDataVersion(v => v + 1);
      // Other judges' resets are none of this screen's business.
      if (judgeId && Number(judgeId) !== Number(data.judgeId)) return;
      if (event?.id && Number(data.eventId) !== Number(event.id)) return;

      const clearedId = Number(data.contestantId);

      // Empty that contestant's boxes and free the row from the lock.
      setScores(prev => {
        const next = { ...prev };
        Object.keys(next).forEach(key => {
          if (key.startsWith(`${clearedId}_`)) delete next[key];
        });
        return next;
      });
      setSubmittedIds(prev => {
        if (!prev.has(clearedId)) return prev;
        const next = new Set(prev);
        next.delete(clearedId);
        return next;
      });
      // Known before any autosave is read back, so the old numbers cannot return.
      setResetIds(prev => {
        if (prev.has(clearedId)) return prev;
        const next = new Set(prev);
        next.add(clearedId);
        return next;
      });

      const name = contestants.find(c => c.id === clearedId)?.name;
      toast.info(
        name
          ? `The admin cleared the scores for ${name}. You can score this contestant again.`
          : "The admin cleared the scores for a contestant. You can score them again.",
        { position: "bottom-center" }
      );
    };

    // The admin reopened ONE already-submitted contestant without clearing its
    // scores, so that row is editable again. The judge is told which contestant
    // it was, by number, so they know exactly what to revisit.
    const handleContestantUnlocked = (data: {
      eventId: number;
      judgeId: number;
      contestantId: number;
    }) => {
      if (!data) return;
      if (judgeId && Number(judgeId) !== Number(data.judgeId)) return;
      if (event?.id && Number(data.eventId) !== Number(event.id)) return;

      // The judge is told right here, and this row is forgotten as locked so the
      // reload that follows stays quiet: one message, never two.
      if (lockedAgoRef.current) {
        const next = new Set(lockedAgoRef.current);
        next.delete(Number(data.contestantId));
        lockedAgoRef.current = next;
      }

      // Named by number, then name, so the judge knows exactly which row is
      // editable again. This row was just forgotten as locked, so the reload
      // below stays quiet and the message is never shown twice.
      const unlocked = contestantsRef.current.find(c => c.id === Number(data.contestantId));
      const unlockedLabel = unlocked?.number
        ? `#${unlocked.number}${unlocked.name ? ` ${unlocked.name}` : ""}`
        : "a contestant";
      toast.info(`The admin unlocked contestant ${unlockedLabel} for editing.`, {
        position: "bottom-center",
      });

      setDataVersion(v => v + 1);
    };

    // The admin cleared every score for this judge in this phase: empty all boxes,
    // free every row and start the sheet over. Judges not named are left alone.
    const handleScoresCleared = (data: {
      eventId: number;
      judgeIds: number[];
      phase: string;
    }) => {
      if (!data) return;
      setDataVersion(v => v + 1);
      if (judgeId && !(data.judgeIds || []).map(Number).includes(Number(judgeId))) return;
      if (event?.id && Number(data.eventId) !== Number(event.id)) return;

      setScores({});
      setSubmittedIds(new Set());
      // Every contestant is remembered as reset, so no autosaved draft returns.
      setResetIds(new Set(contestants.map(c => c.id)));

      toast.info(
        "The admin cleared all the scores on your sheet for this round. You can score again.",
        { position: "bottom-center" }
      );
    };

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on('connecting', handleConnecting);
    socket.on('phase-changed', handlePhaseChanged);
    socket.on('judge-lock-changed', handleJudgeLockChanged);
    socket.on('data-changed', handleDataChanged);
    socket.on('criteria-reopened', handleCriteriaReopened);
    socket.on('contestant-reset', handleContestantReset);
    socket.on('scores-cleared', handleScoresCleared);
    socket.on('contestant-unlocked', handleContestantUnlocked);

    // Check if socket is already connected when we set up listeners
    if (socket.connected) {
      console.log("Socket was already connected");
      setConnectionStatus('connected');
    }

    return () => {
      console.log("Cleaning up socket listeners");
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('connecting', handleConnecting);
      socket.off('phase-changed', handlePhaseChanged);
      socket.off('judge-lock-changed', handleJudgeLockChanged);
      socket.off('data-changed', handleDataChanged);
      socket.off('criteria-reopened', handleCriteriaReopened);
      socket.off('contestant-reset', handleContestantReset);
      socket.off('scores-cleared', handleScoresCleared);
      socket.off('contestant-unlocked', handleContestantUnlocked);
    };
  }, [event?.id, judgeId, handleConnect, handleDisconnect, handleConnecting, contestants]);

  // Safety net: if the live connection drops, still pick up admin changes
  // by asking the server again every few seconds until it is back.
  useEffect(() => {
    if (!event?.id) return;
    if (connectionStatus === 'connected') return;

    const timer = setInterval(() => {
      setDataVersion(v => v + 1);
    }, 8000);

    return () => clearInterval(timer);
  }, [connectionStatus, event?.id]);

  // Refetch criteria when phase changes
  useEffect(() => {
    async function fetchCriteria() {
      if (!event?.id) return;
      const criteriaRes = await fetch(getApiUrl(`/api/admin/criteria?eventId=${event.id}&phase=${event.currentPhase}`));
      setCriteria(await criteriaRes.json());
    }
    fetchCriteria();
  }, [event?.currentPhase, event?.id, dataVersion]);

  // Update filtered contestants when event changes
  useEffect(() => {
    if (!event || !contestants.length) return;
    // Absent contestants never reach a judge's sheet.
    const present = contestants.filter(c => !c.absent);
    if (!present.length) {
      setFilteredContestants([]);
      return;
    }

    if (event.currentPhase === storedPhases(event).at(-1)?.id && event.hasTwoPhases && event.finalistsCount) {
      determineFinalists(event.id, event.finalistsCount, event.separateGenders, present, event.tieBreakingStrategy)
        .then(finalists => setFilteredContestants(finalists));
    } else {
      setFilteredContestants(present);
    }
  }, [event, contestants, determineFinalists]);

  // Presence: tell the server "offline" the moment this page closes or is
  // left, and "online again" the moment the judge comes back or the network
  // returns. Switching tabs/apps no longer logs the judge out (that used to
  // strand them offline); the heartbeat pauses while hidden, expires on the
  // server if the page stays away, and resumes on return -- all without a
  // manual refresh.
  useEffect(() => {
    if (!judgeId) return;
    const id = Array.isArray(judgeId) ? judgeId[0] : judgeId;

    // Page closing or being left: beacon the server NOW (the socket may
    // already be gone), so the admin sees this judge offline immediately.
    const handleLeave = () => {
      markJudgeOffline(id);
      disconnectJudgeSocket();
    };
    // Back to the tab (or restored from the browser cache): come alive again.
    const handleComeBack = () => reconnectJudgeSocket();
    const handleVisibilityChange = () => {
      if (!document.hidden) reconnectJudgeSocket();
    };
    const handleOffline = () => setConnectionStatus('disconnected');
    const handleOnline = () => {
      setConnectionStatus('connecting');
      reconnectJudgeSocket();
    };

    window.addEventListener('beforeunload', handleLeave);
    window.addEventListener('pagehide', handleLeave);
    window.addEventListener('pageshow', handleComeBack);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.removeEventListener('beforeunload', handleLeave);
      window.removeEventListener('pagehide', handleLeave);
      window.removeEventListener('pageshow', handleComeBack);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [judgeId]);

  // Fetch and prefill existing scores for this judge/event
  useEffect(() => {
    async function fetchScores() {
      if (!judgeId || !event?.id) return;

      // Which contestants were already submitted: their fields open locked.
      // Read first, so a row the admin just cleared is not mistaken for a save.
      const subsRes = await fetch(getApiUrl(`/api/score/submissions?judgeId=${judgeId}&eventId=${event.id}&phase=${event.currentPhase}`));
      const submittedOnServer = new Set<number>();
      if (subsRes.ok) {
        const subs = await subsRes.json();
        if (Array.isArray(subs)) {
          subs.forEach((s: { contestantId: number }) => submittedOnServer.add(Number(s.contestantId)));
          setSubmittedIds(new Set(submittedOnServer));
        }
      }

      // On a one-criteria-at-a-time event, which main criteria are already
      // finished. That is what decides which criteria the sheet shows.
      const doneCriteriaRes = await fetch(getApiUrl(`/api/score/criteria?judgeId=${judgeId}&eventId=${event.id}&phase=${event.currentPhase}`));
      if (doneCriteriaRes.ok) {
        const donePayload = await doneCriteriaRes.json();
        // Older builds answered with a bare list of ids; accept both shapes.
        const doneList: number[] = Array.isArray(donePayload)
          ? donePayload
          : Array.isArray(donePayload?.doneIds)
            ? donePayload.doneIds
            : [];
        const reopenedList: number[] = Array.isArray(donePayload?.reopenedIds)
          ? donePayload.reopenedIds
          : [];
        // The boxes the admin opened inside each reopened criteria, so a
        // reloaded sheet shows exactly those and not the whole block.
        const reopenedSubMap: Record<number, number[]> = {};
        if (Array.isArray(donePayload?.reopened)) {
          (donePayload.reopened as { criteriaId: number; subCriteriaIds?: unknown }[]).forEach(row => {
            const id = Number(row?.criteriaId);
            if (!Number.isFinite(id)) return;
            reopenedSubMap[id] = Array.isArray(row?.subCriteriaIds)
              ? (row.subCriteriaIds as unknown[]).map(v => Number(v)).filter(n => Number.isFinite(n) && n > 0)
              : [];
          });
        }
        setReopenedSubCriteria(reopenedSubMap);
        // The boxes still closed inside each partly unlocked criteria.
        const reopenedLockedMap: Record<number, number[] | null> = {};
        if (donePayload?.reopenedLocked && typeof donePayload.reopenedLocked === "object") {
          Object.entries(donePayload.reopenedLocked as Record<string, unknown>).forEach(([key, value]) => {
            const id = Number(key);
            if (!Number.isFinite(id)) return;
            reopenedLockedMap[id] = Array.isArray(value)
              ? (value as unknown[]).map(v => Number(v)).filter(n => Number.isFinite(n) && n > 0)
              : null;
          });
        }
        setReopenedLocked(reopenedLockedMap);
        // The boxes each finished criteria actually closed, so only those lock
        // and the rest of that criteria stays open for the judge.
        const submittedMap: Record<number, number[] | null> = {};
        if (donePayload?.submitted && typeof donePayload.submitted === "object") {
          Object.entries(donePayload.submitted as Record<string, unknown>).forEach(([key, value]) => {
            const id = Number(key);
            if (!Number.isFinite(id)) return;
            submittedMap[id] = Array.isArray(value)
              ? (value as unknown[]).map(v => Number(v)).filter(n => Number.isFinite(n) && n > 0)
              : null;
          });
        }
        setSubmittedSubCriteria(submittedMap);
        if (Array.isArray(donePayload) || Array.isArray(donePayload?.doneIds)) {
          const doneNow = new Set(doneList.map((id: number) => Number(id)));
          setCriteriaDoneIds(doneNow);
          // A criteria the admin unlocked or cleared for this judge. It stays on
          // their sheet even when the event's ticked list does not include it,
          // so the admin never has to change what the event shows.
          setReopenedCriteriaIds(new Set(reopenedList.map((id: number) => Number(id))));
          // A criteria that was finished a moment ago and is open now was
          // unlocked or cleared by the admin, so the judge is told which one.
          const doneAgo = doneCriteriaAgoRef.current;
          if (doneAgo) {
            const reopenedCriteria = Array.from(doneAgo).filter(id => !doneNow.has(id));
            if (reopenedCriteria.length) {
              const names = reopenedCriteria
                .map(id => criteriaRef.current.find(c => c.id === id)?.name)
                .filter((name): name is string => typeof name === "string" && name !== "");
              toast.info(
                names.length === reopenedCriteria.length
                  ? `Admin has reopened ${names.join(", ")} for editing`
                  : "Admin has reopened a criteria for editing",
                { position: "bottom-center" }
              );
            }
          }
          doneCriteriaAgoRef.current = doneNow;
        }
      }

      // A row that was locked a moment ago and is open now was unlocked by the
      // admin. Contestants the admin clearly reset are skipped, since those rows
      // come with their own "scores cleared" notice.
      const lockedAgo = lockedAgoRef.current;
      if (lockedAgo) {
        const reopened = Array.from(lockedAgo).filter(
          id => !submittedOnServer.has(id) && !resetIdsRef.current.has(id)
        );
        if (reopened.length) {
          const numbers = reopened.map(
            id => contestantsRef.current.find(c => c.id === id)?.number
          );
          const labels = numbers
            .filter((n): n is number => typeof n === "number")
            .map(n => `#${n}`);
          if (labels.length === reopened.length) {
            toast.info(`Admin has unlocked contestant ${labels.join(', ')} for editing`, {
              position: "bottom-center",
            });
          } else {
            toast.info("Admin has unlocked a contestant for editing", {
              position: "bottom-center",
            });
          }
        }
      }
      lockedAgoRef.current = submittedOnServer;

      const res = await fetch(getApiUrl(`/api/score?judgeId=${judgeId}&eventId=${event.id}&phase=${event.currentPhase}`));
      if (!res.ok) return;
      const data = await res.json();
      if (!Array.isArray(data)) return;

      const prefill: Record<string, string> = {};
      const fromServer: Record<number, Set<string>> = {};
      data.forEach((s: { contestantId: number; criteriaId: number; value: number }) => {
        const key = `${s.contestantId}_${s.criteriaId}`;
        prefill[key] = s.value.toString();
        if (!fromServer[s.contestantId]) fromServer[s.contestantId] = new Set();
        fromServer[s.contestantId].add(key);
      });

      // A contestant whose saved scores were here a moment ago and are gone now
      // was cleared by the admin. Noticing it here keeps the boxes in step even
      // when the live "cleared" message never arrived (dropped connection, reload).
      const vanished = new Set<number>();
      Object.keys(savedKeysRef.current).forEach(id => {
        const contestantId = Number(id);
        // Still submitted on the server means it is being saved, not cleared.
        if (fromServer[contestantId] || submittedOnServer.has(contestantId)) return;
        vanished.add(contestantId);
      });
      savedKeysRef.current = fromServer;

      if (vanished.size) {
        setResetIds(prev => {
          let changed = false;
          const next = new Set(prev);
          vanished.forEach(contestantId => {
            if (!next.has(contestantId)) {
              next.add(contestantId);
              changed = true;
            }
          });
          return changed ? next : prev;
        });
      }

      // Merge instead of replace: unsaved typing on other contestants survives an admin change.
      // A contestant the admin cleared keeps no numbers at all, not even from the server.
      setScores(prev => {
        const next = { ...prev, ...prefill };
        const empty = (contestantId: number) => {
          Object.keys(next).forEach(key => {
            if (key.startsWith(`${contestantId}_`)) delete next[key];
          });
        };
        resetIds.forEach(empty);
        vanished.forEach(empty);
        return next;
      });
    }
    fetchScores();
    // Only run when judgeId, event, or phase changes
  }, [judgeId, event?.id, event?.currentPhase, dataVersion, resetIds]);

  // Check for admin-encoded talent scores when event has separateTalent enabled
  useEffect(() => {
    if (!judgeId || !event?.id || !event?.separateTalent) {
      setAdminEncodedTalentCriteria(new Set());
      return;
    }
    
    async function checkAdminTalentScores() {
      if (!event) return;
      try {
        const res = await fetch(
          getApiUrl(`/api/admin/talent-scores?judgeId=${judgeId}&eventId=${event.id}&phase=${event.currentPhase}`)
        );
        
        if (res.ok) {
          const data = await res.json();
          
          if (data.scores && data.scores.length > 0) {
            // Admin has encoded talent scores for this judge
            // Get all sub-criteria IDs from talent criteria
            const talentSubCriteriaIds = new Set<number>();
            
            if (data.criteria && data.criteria.length > 0) {
              data.criteria.forEach((criterion: { subCriterias: Array<{ id: number }> }) => {
                criterion.subCriterias.forEach((sub) => {
                  talentSubCriteriaIds.add(sub.id);
                });
              });
            }
            
            setAdminEncodedTalentCriteria(talentSubCriteriaIds);
          } else {
            setAdminEncodedTalentCriteria(new Set());
          }
        }
      } catch (error) {
        console.error("Error checking admin talent scores:", error);
        setAdminEncodedTalentCriteria(new Set());
      }
    }
    
    checkAdminTalentScores();
  }, [judgeId, event]);

  // Auto set value for auto sub-criteria
  useEffect(() => {
    // Only run after contestants and criteria are loaded
    if (contestants.length && criteria.length) {
      const autoScores: Record<string, string> = {};
      criteria.forEach(main => {
        main.subCriterias.forEach(sub => {
          if (sub.autoAssignToAllContestants) {
            contestants.forEach(contestant => {
              // For now, set to sub.weight as a default (can be changed as needed)
              autoScores[`${contestant.id}_${sub.id}`] = sub.weight.toString();
            });
          }
        });
      });
      setScores(prev => ({ ...autoScores, ...prev }));
    }
  }, [contestants, criteria]);

  // Local storage key for autosave
  const localStorageKey = event && judge ? `score-autosave-event-${event.id}-judge-${judge.id}` : null;

  // Cleared contestants are remembered per event, judge and round on this device,
  // so a reload cannot refill their boxes from the saved draft.
  const clearedKey = event && judge && event.currentPhase
    ? `score-cleared-event-${event.id}-judge-${judge.id}-${event.currentPhase}`
    : null;
  // True right after a round's cleared list was read, so it is not saved back over itself.
  const clearedJustLoadedRef = useRef(false);

  useEffect(() => {
    if (!clearedKey) return;
    let ids: number[] = [];
    try {
      const saved = localStorage.getItem(clearedKey);
      const parsed = saved ? JSON.parse(saved) : [];
      if (Array.isArray(parsed)) ids = parsed.map(Number).filter(n => !isNaN(n));
    } catch { }
    clearedJustLoadedRef.current = true;
    setResetIds(new Set(ids));
  }, [clearedKey]);

  useEffect(() => {
    if (!clearedKey) return;
    if (clearedJustLoadedRef.current) {
      clearedJustLoadedRef.current = false;
      return;
    }
    try {
      localStorage.setItem(clearedKey, JSON.stringify(Array.from(resetIds)));
    } catch { }
  }, [clearedKey, resetIds]);

  // Load autosaved scores from localStorage on mount or when event/judge changes
  useEffect(() => {
    if (!localStorageKey) return;
    const saved = localStorage.getItem(localStorageKey);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === "object") {
          setScores(prev => ({ ...prev, ...parsed }));
        }
      } catch { }
    }
  }, [localStorageKey]);

  // Autosave scores to localStorage whenever they change.
  // A contestant the admin cleared never reaches the draft, so a page reload
  // cannot bring their old numbers back either.
  useEffect(() => {
    if (!localStorageKey) return;
    if (!resetIds.size) {
      localStorage.setItem(localStorageKey, JSON.stringify(scores));
      return;
    }
    const kept: Record<string, string> = {};
    Object.entries(scores).forEach(([key, value]) => {
      if (!resetIds.has(Number(key.split("_")[0]))) kept[key] = value;
    });
    localStorage.setItem(localStorageKey, JSON.stringify(kept));
  }, [scores, localStorageKey, resetIds]);

  // Clear autosave on successful submit
  // Builds the score list for ONE contestant and opens the confirmation dialog.
  // The judge is never asked to fill the whole sheet before submitting.
  const handleSubmit = (contestant: Contestant) => {
    if (isContestantLocked(contestant.id) || isJudgeLocked() || allSubmitted) return;
    const payload: { contestantId: number; subCriteriaId: number; value: number }[] = [];
    const missing: string[] = [];
    const tooLow: string[] = [];
    mainGroups.forEach(main => {
      main.subCriterias.forEach(sub => {
        // Fields the judge does not fill in are not required: auto ones are set for them,
        // and one the admin already encoded is not theirs to type.
        if (sub.autoAssignToAllContestants || adminEncodedTalentCriteria.has(sub.id)) return;
        // A box closed by an earlier Submit Score is not theirs to send again; the
        // row Submit sends only the boxes still open, so a partly submitted
        // criteria never blocks the rest of that contestant.
        if (isSubLocked(main.id, sub.id)) return;
        const val = scores[`${contestant.id}_${sub.id}`];
        if (val === undefined || val === "") {
          missing.push(sub.name);
          return;
        }
        const num = parseFloat(val);
        if (isNaN(num)) {
          missing.push(sub.name);
          return;
        }
        // A score below the event's minimum share of this criteria's weight is refused here as well,
        // so a stale screen or a slow typist cannot slip under the floor.
        if (num < minScoreFor(sub.weight, event?.minScorePercent)) {
          tooLow.push(`${sub.name} (min ${minScoreFor(sub.weight, event?.minScorePercent).toFixed(2)})`);
          return;
        }
        payload.push({
          contestantId: contestant.id,
          subCriteriaId: sub.id,
          value: num,
        });
      });
    });
    if (missing.length) {
      toast.error(`Fill in every score for ${contestant.name} first: ${missing.join(", ")}`, { position: "bottom-center" });
      return;
    }
    if (tooLow.length) {
      toast.error(`Cannot submit, below the minimum of ${event?.minScorePercent ?? DEFAULT_MIN_SCORE_PERCENT}%: ${tooLow.join(", ")}`, { position: "bottom-center" });
      return;
    }
    if (!payload.length) {
      toast.error(`There is nothing to submit for ${contestant.name}.`, { position: "bottom-center" });
      return;
    }
    // Nothing is sent yet: the judge must confirm in the dialog, because that contestant locks after.
    pendingPayloadRef.current = payload;
    setPendingContestant(contestant);
    setShowSubmitConfirm(true);
  };

  // Runs when the judge presses Yes: saves this one contestant's scores and locks that row.
  // Submitted scores cannot be changed again - only the admin can reopen that one
  // contestant (Raw Scores > that contestant's Unlock button). Other contestants
  // are never affected and stay editable.
  const submitScores = async () => {
    const payload = pendingPayloadRef.current;
    const contestant = pendingContestant;
    if (!contestant || !payload.length) return;
    setSubmitting(true);
    try {
      // Prove this device owns this judge's session. The server refuses
      // (409) submissions from a second device claiming the same judge,
      // so a kicked-out device cannot keep submitting scores.
      const sessionId = getJudgeSessionId(Array.isArray(judgeId) ? judgeId[0] : judgeId);
      const res = await fetch(getApiUrl("/api/score"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(sessionId ? { "x-judge-session": sessionId } : {}),
        },
        body: JSON.stringify({
          judgeId,
          eventId: event?.id,
          contestantId: contestant.id,
          scores: payload,
          phase: event?.currentPhase,
        }),
      });
      if (!res.ok) {
        let reason = "Failed to submit scores";
        try {
          const body = await res.json();
          if (body?.error) {
            reason = body.details?.length ? `${body.error}: ${body.details.join(", ")}` : body.error;
          }
        } catch { }
        toast.error(reason, { position: "bottom-center" });
        return;
      }

      // Only this contestant's scores left the local draft
      setSubmittedIds(prev => new Set(prev).add(contestant.id));
      // Once the contestant is scored and submitted again, they are no longer "cleared".
      setResetIds(prev => {
        if (!prev.has(contestant.id)) return prev;
        const next = new Set(prev);
        next.delete(contestant.id);
        return next;
      });
      if (localStorageKey) {
        try {
          const raw = localStorage.getItem(localStorageKey);
          const draft = raw ? JSON.parse(raw) : {};
          Object.keys(draft).forEach(key => {
            if (key.startsWith(`${contestant.id}_`)) delete draft[key];
          });
          localStorage.setItem(localStorageKey, JSON.stringify(draft));
        } catch { }
      }
      setPendingContestant(null);
      pendingPayloadRef.current = [];

      // A toast at the bottom, plus a burst of confetti. Nothing blocks the
      // screen: the judge can keep working on the next contestant.
      toast.success("Score Submitted", { position: "bottom-center" });
      setShowConfetti(true);
    } finally {
      setSubmitting(false);
    }
  };

  // When every visible contestant has been submitted the sheet is closed for good.
  // This must stay above the early returns below: a hook may never sit after a
  // conditional return, or React sees a different hook order on each render.
  useEffect(() => {
    if (!filteredContestants.length) {
      setAllSubmitted(false);
      return;
    }
    setAllSubmitted(filteredContestants.every(c => submittedIds.has(c.id)));
  }, [filteredContestants, submittedIds]);

  // Remove unused allSubCriterias and fix variable scoping
  // mainGroups and contestants are defined in the render scope
  // Move mainGroups definition inside the render function

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center">Loading...</div>;
  }
  if (!event || !judge || !criteria.length || !contestants.length) {
    return <div className="min-h-screen flex items-center justify-center">Loading...</div>;
  }

  // Group sub-criteria by main criteria for table columns
  // A main criteria's percentage is the one the admin typed on it; only when
  // none was set does it fall back to the sum of its own sub-criteria.
  const mainWeightOf = (main: Criteria): number => {
    if (typeof main.weight === "number" && main.weight > 0) return main.weight;
    return main.subCriterias.reduce((sum, s) => sum + (s.weight || 0), 0);
  };

  const mainGroups = criteria.map(main => ({
    id: main.id,
    name: main.name,
    totalWeight: mainWeightOf(main),
    subCriterias: main.subCriterias,
  }));

  // Weighted score, worked out the same way the results page does it: the points the
  // judge gives inside one main criteria are multiplied by that criteria's share of
  // the 100%. A criteria worth 40% can therefore add at most 40 to the final score,
  // however many sub-criteria sit inside it.
  const totalMainWeight = mainGroups.reduce((sum, main) => sum + main.totalWeight, 0);
  const shareOfMain = (main: { totalWeight: number }) =>
    totalMainWeight > 0 ? main.totalWeight / totalMainWeight : 0;
  // The points this judge typed inside one main criteria (its sub-criteria added up)
  const pointsInMain = (contestantId: number, main: { subCriterias: SubCriteria[] }) =>
    main.subCriterias.reduce((sum, sub) => {
      const val = parseFloat(scores[`${contestantId}_${sub.id}`] || "0");
      return sum + (isNaN(val) ? 0 : val);
    }, 0);
  // What one main criteria adds to the weighted score
  const weightedInMain = (contestantId: number, main: { totalWeight: number; subCriterias: SubCriteria[] }) =>
    pointsInMain(contestantId, main) * shareOfMain(main);
  // The contestant's weighted score from this judge, out of 100 when the weights add up to 100
  const weightedTotal = (contestantId: number) =>
    mainGroups.reduce((sum, main) => sum + weightedInMain(contestantId, main), 0);

  // Every criteria is always shown now; the judge decides what to submit with
  // the Submit Criteria picker, and a criteria they finished is locked.
  const visibleMainGroups = mainGroups;

  // The admin can change which criteria the sheet shows while a judge is on it.
  // When the ticked criteria do not belong to this round there is nothing to
  // type, and an empty table would look like the sheet broke.
  const scopedMainGroups = mainGroups.filter(main =>
    criteriaInScope(main.id, main.subCriterias.map(sub => sub.id), event?.submitCriteriaIds)
  );
  const nothingToScore = scopedMainGroups.length === 0;
  const sheetHasNoCriteria = true;

  // Gathers the numbers for the boxes these criteria own, from the judge's
  // picker, then asks for one confirmation. Nothing is saved until they say yes.
  const handleSubmitCriteria = (
    payload: { contestantId: number; subCriteriaId: number; value: number }[],
    mainIds: number[]
  ) => {
    if (submitting || allSubmitted || isJudgeLocked()) return;
    if (!payload.length || !mainIds.length) return;
    pendingAllRef.current = { criteriaIds: mainIds, scores: payload };
    setShowSubmitAllConfirm(true);
  };

  // Saves the ticked criteria in one request. Only these criteria / boxes are
  // replaced, and only they are marked as submitted for unlocking and clearing.
  const submitAllScores = async () => {
    const pending = pendingAllRef.current;
    if (!pending || !event?.id) return;
    setSubmitting(true);
    try {
      const sessionId = getJudgeSessionId(Array.isArray(judgeId) ? judgeId[0] : judgeId);
      const res = await fetch(getApiUrl("/api/score/criteria"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(sessionId ? { "x-judge-session": sessionId } : {}),
        },
        body: JSON.stringify({
          judgeId,
          eventId: event.id,
          criteriaIds: pending.criteriaIds,
          scores: pending.scores,
          phase: event.currentPhase,
        }),
      });
      if (!res.ok) {
        let reason = "Failed to submit the criteria";
        try {
          const body = await res.json();
          if (body?.error) {
            reason = body.details?.length ? `${body.error}: ${body.details.join(", ")}` : body.error;
          }
        } catch { }
        toast.error(reason, { position: "bottom-center" });
        return;
      }
      setCriteriaDoneIds(prev => {
        const next = new Set(prev);
        pending.criteriaIds.forEach(id => next.add(id));
        return next;
      });
      // Remember which boxes were just sent, so only those lock right away:
      // the rest of the same criteria stays open until the judge submits it too.
      const subToMain = new Map<number, number>();
      mainGroups.forEach(main =>
        main.subCriterias.forEach(sub => subToMain.set(sub.id, main.id))
      );
      const sentByMain: Record<number, number[]> = {};
      pending.scores.forEach(entry => {
        const mainId = subToMain.get(entry.subCriteriaId);
        if (mainId === undefined) return;
        const list = sentByMain[mainId] ?? [];
        if (!list.includes(entry.subCriteriaId)) list.push(entry.subCriteriaId);
        sentByMain[mainId] = list;
      });
      setSubmittedSubCriteria(prev => {
        const next = { ...prev };
        Object.entries(sentByMain).forEach(([key, ids]) => {
          const mainId = Number(key);
          const before = Array.isArray(prev[mainId]) ? prev[mainId] : [];
          next[mainId] = Array.from(new Set([...before, ...ids]));
        });
        return next;
      });
      setReopenedCriteriaIds(prev => {
        let changed = false;
        const next = new Set(prev);
        pending.criteriaIds.forEach(id => {
          if (next.delete(id)) changed = true;
        });
        return changed ? next : prev;
      });
      // The criteria are closed again, so the boxes the admin had opened are
      // forgotten: a later reopen starts from a clean list.
      setReopenedSubCriteria(prev => {
        const next = { ...prev };
        let changed = false;
        pending.criteriaIds.forEach(id => {
          if (id in next) {
            delete next[id];
            changed = true;
          }
        });
        return changed ? next : prev;
      });
      setShowSubmitAllConfirm(false);
      setShowCriteriaSubmit(false);
      pendingAllRef.current = null;
      toast.success("Score Submitted", { position: "bottom-center" });
      setShowConfetti(true);
    } finally {
      setSubmitting(false);
    }
  };

  // A main criteria counts as closed in the picker only when everything in it
  // has been submitted. One submitted sub-criteria leaves the rest open, so the
  // judge can still pick them.
  const closedMainIds = new Set<number>(
    mainGroups
      .filter(main => {
        if (!criteriaDoneIds.has(main.id)) return false;
        const boxes = submittedSubCriteria[main.id];
        // No list on record: the whole criteria was submitted at once.
        if (!Array.isArray(boxes)) return true;
        return main.subCriterias.every(sub => boxes.includes(sub.id));
      })
      .map(main => main.id)
  );

  // Add back handleScoreChange for input fields
  const handleScoreChange = (contestantId: number, subCriteriaId: number, value: string) => {
    // Typing a new number for a contestant the admin cleared makes the row the
    // judge's own work again, so their typing is kept in the saved draft.
    if (value !== "") {
      setResetIds(prev => {
        if (!prev.has(contestantId)) return prev;
        const next = new Set(prev);
        next.delete(contestantId);
        return next;
      });
    }
    setScores(prev => ({ ...prev, [`${contestantId}_${subCriteriaId}`]: value }));
  };

  // A score under the event's minimum share of its criteria's weight is shown in red while it is typed,
  // then cleared when the judge leaves the field.
  const isUnderMin = (raw: string | undefined, weight: number | null | undefined) => {
    if (raw === undefined || raw === "") return false;
    const val = parseFloat(raw);
    return !isNaN(val) && val < minScoreFor(weight, event?.minScorePercent);
  };

  const handleScoreBlur = (contestantId: number, subCriteriaId: number, weight: number | null | undefined) => {
    scheduleKeypadHide();
    const raw = scores[`${contestantId}_${subCriteriaId}`];
    if (isUnderMin(raw, weight)) {
      handleScoreChange(contestantId, subCriteriaId, "");
      toast.error(`Minimum for this criteria is ${minScoreFor(weight, event?.minScorePercent).toFixed(2)} (${event?.minScorePercent ?? DEFAULT_MIN_SCORE_PERCENT}% of ${weight}%)`, { position: "bottom-center" });
    }
  };

  // A score box was tapped/clicked into. Remember it as the active box and,
  // on touch devices, open the floating keypad for it. On desktop/laptop no
  // tooltip is shown — the box simply takes normal keyboard focus.
  const handleScoreFocus = (e: FocusEvent<HTMLInputElement>, main: { name: string; totalWeight: number }, sub: SubCriteria, contestantId?: number) => {
    if (Date.now() < keypadSuppressUntilRef.current && isTouchDevice) {
      e.currentTarget.blur();
      return;
    }
    activeScoreInputRef.current = e.currentTarget;
    cancelKeypadHide();
    if (isTouchDevice && contestantId !== undefined) {
      // The floating keypad carries the weight guide in its header.
      setKeypadTarget({ contestantId, subCriteriaId: sub.id, weight: sub.weight, subName: sub.name, mainName: main.name, min: minScoreFor(sub.weight, event?.minScorePercent) });
    }
  };

  // Keys pressed on the floating keypad edit the focused box's score. A key
  // that would pass the criteria weight (or a second decimal point) is
  // refused with a shake instead of clearing what was already typed.
  const applyKeypadKey = (key: ScoreKeypadKey) => {
    if (!keypadTarget) return;
    const { contestantId, subCriteriaId, weight } = keypadTarget;
    const current = scores[`${contestantId}_${subCriteriaId}`] || "";
    let next: string;
    if (key === "backspace") {
      next = current.slice(0, -1);
    } else if (key === ".") {
      if (current.includes(".")) return;
      next = current === "" ? "0." : `${current}.`;
    } else {
      if (current === "0") next = key;
      else if (current.includes(".") && current.split(".")[1].length >= 2) return;
      else next = current + key;
    }
    if (next !== "" && next !== "0." && !Number.isNaN(parseFloat(next)) && parseFloat(next) > weight) {
      const el = activeScoreInputRef.current;
      el?.classList.add("animate-shake");
      navigator.vibrate?.(40);
      setTimeout(() => el?.classList.remove("animate-shake"), 600);
      return;
    }
    handleScoreChange(contestantId, subCriteriaId, next);
  };

  const closeKeypad = () => {
    cancelKeypadHide();
    keypadSuppressUntilRef.current = Date.now() + 800;
    setKeypadTarget(null);
    const el = activeScoreInputRef.current;
    activeScoreInputRef.current = null;
    el?.blur();
  };

  // The keypad's → key: focus the next enabled score box to the right (the
  // next one in sheet order), scrolling it into view. Past the last box the
  // pad closes, which also runs the usual leaving-the-box checks.
  const focusNextScoreInput = () => {
    const current = activeScoreInputRef.current;
    if (!current) return;
    const inputs = Array.from(document.querySelectorAll<HTMLInputElement>("[data-score-input]:not(:disabled)"));
    const next = inputs[inputs.indexOf(current) + 1];
    if (!next) {
      closeKeypad();
      return;
    }
    cancelKeypadHide();
    next.focus({ preventScroll: true });
    next.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  };

  // Helper function to get current lock status
  const isJudgeLocked = () => {
    if (!judge || !event) return false;
    return isPhaseLocked(judge, event.currentPhase);
  };

  // A contestant's fields are locked once this judge submitted them.
  // That is the only thing they lock, so the rest of the list stays open.
  const isContestantLocked = (contestantId: number) =>
    submittedIds.has(contestantId);

  // A box is locked once the criteria it belongs to was submitted, so a judge
  // cannot rewrite a closed criteria from a stale screen. The admin unlocking a
  // criteria for this judge reopens it - and only the boxes they opened.
  // A box is locked in two cases: the whole criteria was submitted, or that
  // exact box was submitted. A criteria submitted only in part leaves its other
  // boxes open, so one ticked sub-criteria never freezes the whole block.
  // The admin unlocking a criteria for this judge reopens it - and only the
  // boxes they opened.
  const isSubLocked = (mainId: number, subId: number) => {
    const reopened = reopenedCriteriaIds.has(mainId);
    if (reopened) {
      const opened = reopenedSubCriteria[mainId] ?? [];
      // No boxes named means the whole criteria came back.
      if (opened.length === 0) return false;
      // A criteria unlocked down to some boxes: only those are free. The boxes
      // the admin did not name stay closed, so unlocking one box never opens
      // its neighbours.
      if (opened.includes(subId)) return false;
      const stillClosed = reopenedLocked[mainId];
      // An older record with no closed list: treat the unnamed boxes as free.
      if (!Array.isArray(stillClosed)) return false;
      return stillClosed.includes(subId);
    }
    // A criteria that was finished but is no longer marked reopened may have
    // had only some boxes submitted: those stay locked, the rest stays open.
    const submittedBoxes = submittedSubCriteria[mainId];
    if (Array.isArray(submittedBoxes)) return submittedBoxes.includes(subId);
    if (!criteriaDoneIds.has(mainId)) return false;
    // No list on record means the whole criteria was submitted at once.
    return true;
  };

  // True once EVERY box this judge could type is already submitted through
  // Submit Score. Only then is the row's own Submit pointless: it would send
  // nothing new. A criteria submitted in part leaves the rest of the boxes open,
  // so the row Submit keeps working for whatever is left. Boxes the judge never
  // types are skipped.
  const rowFullySubmitted = () => {
    for (const main of mainGroups) {
      for (const sub of main.subCriterias) {
        if (sub.autoAssignToAllContestants || adminEncodedTalentCriteria.has(sub.id)) continue;
        if (!isSubLocked(main.id, sub.id)) return false;
      }
    }
    return true;
  };

  // Logout handler
  const handleLogout = async () => {
    if (judgeId) {
      // Tell the server right away (beacon + socket), then leave.
      markJudgeOffline(Array.isArray(judgeId) ? judgeId[0] : judgeId);
      disconnectJudgeSocket();
      const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";
      window.location.href = basePath + "/";
    }
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-gradient-to-br from-primary/10 to-background p-2">
      {showConfetti && <Confetti />}
      <AlertDialog open={showSubmitConfirm} onOpenChange={setShowSubmitConfirm}>
        <AlertDialogContent className="z-[60] max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>Submit score for {pendingContestant?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingContestant ? `#${pendingContestant.number} - ${pendingContestant.name}` : ""}
              <br />
              Their scores will be saved and locked after you press <span className="font-semibold">Yes</span>.{" "}
              Changes are not allowed after.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={submitting}>No, go back</AlertDialogCancel>
            <AlertDialogAction
              disabled={submitting}
              onClick={() => { void submitScores(); }}
            >
              {submitting ? "Submitting..." : "Yes"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={showSubmitAllConfirm} onOpenChange={setShowSubmitAllConfirm}>
        <AlertDialogContent className="z-[60] max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>Submit these scores?</AlertDialogTitle>
            <AlertDialogDescription>
              The ticked criteria will be saved and locked for this round. Press{" "}
              <span className="font-semibold">Yes</span> to submit. Only what you ticked is
              affected; the rest of the sheet stays open. Changes are not allowed after.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col gap-2 sm:flex-row">
            <AlertDialogCancel disabled={submitting} className="m-0 w-full sm:w-auto">No, go back</AlertDialogCancel>
            <AlertDialogAction disabled={submitting} className="w-full sm:w-auto" onClick={() => { void submitAllScores(); }}>
              {submitting ? "Submitting..." : "Yes, submit"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <CriteriaSubmitDialog
        open={showCriteriaSubmit}
        onOpenChange={setShowCriteriaSubmit}
        mainGroups={mainGroups.map(main => ({
          id: main.id,
          name: main.name,
          subCriterias: main.subCriterias.map(sub => ({
            id: sub.id,
            name: sub.name,
            weight: sub.weight,
            autoAssignToAllContestants: sub.autoAssignToAllContestants,
          })),
        }))}
        doneIds={closedMainIds}
        contestants={filteredContestants}
        scores={scores}
        minScorePercent={event?.minScorePercent}
        skipSubIds={adminEncodedTalentCriteria}
        busy={submitting}
        onSubmit={handleSubmitCriteria}
      />
      <Card className="app-dense w-[96vw] sm:w-[90vw] max-w-[96vw] sm:max-w-[90vw] mx-auto p-1.5 sm:p-3 flex flex-col gap-1 shadow-xl overflow-x-auto h-[100dvh] sm:h-[95vh] text-[13px]">
        <div className="flex flex-col gap-1.5 w-full lg:flex-row lg:items-start lg:justify-between">
          <div className="order-1 w-full min-w-0 flex flex-col items-center text-center lg:flex-1 lg:items-start lg:text-left">
            <h1 className="text-base sm:text-xl lg:text-2xl font-bold text-primary mb-0.5 leading-tight break-words">
              {event.name}
            </h1>
            {isMultiPhase(event) && (
              <div className="text-[11px] sm:text-xs text-muted-foreground">
                Current Phase: {phaseRoundLabel(phaseOptions(event), event.currentPhase)}
              </div>
            )}
            <div className="text-xs sm:text-sm text-muted-foreground font-medium break-words">
              Judge: <span className="text-primary font-semibold">{judge?.name}</span>
            </div>
          </div>
          <div className="order-2 flex w-full items-center justify-center gap-2 lg:w-auto lg:flex-1 lg:justify-end">
            {/* Connection Status Indicator */}
            <div className="flex items-center gap-1 text-xs">
              <div 
                className={`w-2 h-2 rounded-full ${
                  connectionStatus === 'connected' ? 'bg-green-500 animate-pulse' : 
                  connectionStatus === 'connecting' ? 'bg-yellow-500 animate-pulse' : 
                  'bg-red-500'
                }`}
                title={
                  connectionStatus === 'connected' ? 'Connected' :
                  connectionStatus === 'connecting' ? 'Connecting...' :
                  'Disconnected'
                }
              />
              <span className={`hidden sm:inline ${
                connectionStatus === 'connected' ? 'text-green-600' : 
                connectionStatus === 'connecting' ? 'text-yellow-600' : 
                'text-red-600'
              }`}>
                {connectionStatus === 'connected' ? 'Online' : 
                 connectionStatus === 'connecting' ? 'Connecting' : 
                 'Offline'}
              </span>
            </div>
            <Button variant="outline" size="icon" className="h-8 w-8 shrink-0" onClick={toggleTheme}>
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </Button>
            {judgeId && event?.id && (
              <JudgeChatFab judgeId={Array.isArray(judgeId) ? judgeId[0] : judgeId} judgeName={judge?.name} eventId={event.id} />
            )}
            <Button variant="outline" size="sm" className="h-8 px-2 text-xs sm:h-9 sm:px-4 sm:text-sm" onClick={handleLogout}>Logout</Button>
          </div>
        </div>
        {allSubmitted && (
          <div className="text-center text-destructive font-semibold text-lg">All contestants have been submitted. Your scores are locked and cannot be modified.</div>
        )}
        <form
          onSubmit={(e) => e.preventDefault()}
          className="flex flex-col gap-2 flex-1 min-h-0"
        >
          <div className="flex-1 min-h-0 overflow-auto border rounded-md">
            {nothingToScore ? (
              <div className="flex h-full min-h-[12rem] flex-col items-center justify-center gap-2 p-6 text-center">
                {sheetHasNoCriteria ? (
                  <>
                    <p className="text-sm font-semibold">There is nothing on your sheet for this round yet.</p>
                    <p className="max-w-md text-xs text-muted-foreground">
                      The admin sets which criteria are scored in this round. This page updates by itself
                      once they do - no need to reload.
                    </p>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-8 w-8 text-green-600" />
                    <p className="text-sm font-semibold">Every criteria on your sheet is submitted.</p>
                    <p className="max-w-md text-xs text-muted-foreground">
                      Your scores are locked. If the admin adds another criteria, it appears here by
                      itself without reloading this page.
                    </p>
                  </>
                )}
              </div>
            ) : (
            <table className="min-w-full border-separate text-xs" style={{ borderSpacing: 0 }}>
              <thead className="sticky top-0 bg-background z-10">
                <tr>
                  <th className="sticky left-0 z-20 bg-background shadow-[1px_0_0_0_var(--border)] border-b-2 border-muted px-1.5 py-1 sm:p-1.5 text-center align-bottom min-w-[7.5rem] sm:min-w-[10rem]" rowSpan={2}>
                    <div className="flex flex-col items-center gap-1">
                      <span>Contestant</span>
                      {/* Order of the rows. Number first, then name for equal numbers. */}
                      <Select value={activeSortMode} onValueChange={(value) => setSortMode(value as "NUMBER" | "NAME" | "NUMBER_DESC" | "REPRESENTING")}>
                        <SelectTrigger className="w-32 h-7 text-[11px] font-normal" title="Sort the contestants">
                          <SelectValue placeholder="Sort by" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="NUMBER">
                            <span className="inline-flex items-center gap-1">
                              <ArrowUpDown className="w-3 h-3" /> Number, then name
                            </span>
                          </SelectItem>
                          <SelectItem value="NUMBER_DESC">
                            <span className="inline-flex items-center gap-1">
                              <ArrowUpDown className="w-3 h-3" /> Number (descending)
                            </span>
                          </SelectItem>
                          <SelectItem value="NAME">
                            <span className="inline-flex items-center gap-1">
                              <ArrowDownAZ className="w-3 h-3" /> Name (A-Z)
                            </span>
                          </SelectItem>
                          {isPageantEvent && (
                            <SelectItem value="REPRESENTING">
                              <span className="inline-flex items-center gap-1">
                                <ArrowUpDown className="w-3 h-3" /> Representing
                              </span>
                            </SelectItem>
                          )}
                        </SelectContent>
                      </Select>
                    </div>
                  </th>
                  {visibleMainGroups.map((main, mainIdx) => (
                    <th
                      key={main.id}
                      colSpan={main.subCriterias.length}
                      className={["border-b-2 border-muted px-1.5 py-1 sm:p-1.5 text-center align-bottom", mainIdx === 0 ? "border-l-2 border-muted" : "", mainIdx === mainGroups.length - 1 ? "border-r-2 border-muted" : "", mainIdx !== 0 ? "border-l-2 border-muted" : ""].join(" ")}
                    >
                      <div className="font-semibold">{main.name}</div>
                      <div className="text-xs text-muted-foreground">({main.totalWeight}%)</div>
                    </th>
                  ))}
                  <th className="border-b-2 border-muted px-1.5 py-1 sm:p-1.5 text-center align-bottom" rowSpan={2}>Total Score</th>
                  <th className="border-b-2 border-muted px-1.5 py-1 sm:p-1.5 text-center align-bottom" rowSpan={2}>Weighted Score</th>
                  <th className="border-b-2 border-muted px-1.5 py-1 sm:p-1.5 text-center align-bottom" rowSpan={2}>Submit</th>
                </tr>
                <tr>
                  {visibleMainGroups.map((main, mainIdx) => (
                    <Fragment key={main.id}>
                      {main.subCriterias.map((sub, subIdx) => (
                        <th
                          key={sub.id}
                          className={["border-b-2 border-muted px-1.5 py-1 sm:p-1.5 text-center font-normal leading-tight", (mainIdx === 0 && subIdx === 0) ? "border-l-2 border-muted" : "", mainIdx !== 0 && subIdx === 0 ? "border-l-2 border-muted" : ""].join(" ")}
                        >
                          {sub.name}<br />
                          <span className="text-xs text-muted-foreground">({sub.weight}%)</span>
                          {sub.autoAssignToAllContestants && <span className="text-xs text-primary"> (Auto)</span>}
                        </th>
                      ))}
                    </Fragment>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(() => {
                  // The order the judge picked on the Contestant column.
                  // Number, then name for contestants sharing a number.
                  const orderByMode = (a: Contestant, b: Contestant) => {
                    if (activeSortMode === "NAME") return compareContestantNames(a, b);
                    if (activeSortMode === "NUMBER_DESC") return compareByNumberThenName(b, a);
                    if (activeSortMode === "REPRESENTING") {
                      return compareByRepresentingThenNumber(event?.representingOrder)(a, b);
                    }
                    return compareByNumberThenName(a, b);
                  };

                  const sortedContestants = [...filteredContestants].sort((a, b) => {
                    // With gender separation on, males open the sheet first, then
                    // females, then the rest; the picked order rules inside a group.
                    if (event?.separateGenders) {
                      const aSex = sexSortOrderWith(a.sex, event?.genderOrder, event?.genders);
                      const bSex = sexSortOrderWith(b.sex, event?.genderOrder, event?.genders);

                      if (aSex !== bSex) {
                        return aSex - bSex;
                      }
                    }

                    return orderByMode(a, b);
                  });

                  if (!event?.separateGenders) {
                    // Render without gender grouping
                    return sortedContestants.map(contestant => {
                      // Calculate total score for this contestant (simple sum)
                      let total = 0;
                      visibleMainGroups.forEach(main => {
                        main.subCriterias.forEach(sub => {
                          const val = parseFloat(scores[`${contestant.id}_${sub.id}`] || "0");
                          total += isNaN(val) ? 0 : val;
                        });
                      });

                      // Determine row background based on gender
                      const rowClass = sexRowClass(contestant.sex);

                      return (
                        <tr key={contestant.id} className={rowClass}>
                          <td className="sticky left-0 z-[5] bg-background shadow-[1px_0_0_0_var(--border)] border-b border-muted px-1.5 py-1 font-mono whitespace-nowrap text-xs text-center min-w-[7.5rem] sm:min-w-[10rem] max-w-[10rem] sm:max-w-[13rem]">
                            <div className="font-semibold">{event?.separateGenders && contestant.sex ? `${sexTag(contestant.sex)}-` : ''}#{contestant.number}</div>
                            <div className="text-[13px] leading-tight font-medium text-foreground whitespace-normal">{contestant.name}</div>
                            <div className="text-[11px] leading-tight text-muted-foreground/80 whitespace-normal italic">
                              {[contestant.grade, event?.separateGenders ? "" : canonicalGender(contestant.sex) === OTHER_GENDER ? "" : canonicalGender(contestant.sex)].filter(Boolean).join(" • ")}
                            </div>
                          </td>
                          {visibleMainGroups.map((main, mainIdx) => (
                            <Fragment key={main.id}>
                            {main.subCriterias.map((sub, subIdx) => (
                              <td
                                key={sub.id}
                                className={["border-b-2 border-muted p-1 text-center", (mainIdx === 0 && subIdx === 0) ? "border-l-2 border-muted" : "", (mainIdx === mainGroups.length - 1 && subIdx === main.subCriterias.length - 1) ? "border-r-2 border-muted" : "", mainIdx !== 0 && subIdx === 0 ? "border-l-2 border-muted" : ""].join(" ")}
                              >
                                <Input
                                  type={isTouchDevice ? "text" : "number"}
                                  min={0}
                                  max={sub.weight}
                                  step={0.01}
                                  inputMode={isTouchDevice ? "none" : "decimal"}
                                  readOnly={isTouchDevice || isSubLocked(main.id, sub.id)}
                                  autoComplete="off"
                                  data-score-input=""
                                  className={`min-w-[3.25rem] sm:min-w-[4rem] w-full h-9 sm:h-8 px-1 py-0 text-xs text-center tabular-nums ${isUnderMin(scores[`${contestant.id}_${sub.id}`], sub.weight) ? "border-destructive bg-destructive/10 text-destructive" : ""}`}
                                  value={scores[`${contestant.id}_${sub.id}`] || ""}
                                  onFocus={e => handleScoreFocus(e, main, sub, contestant.id)} onBlur={() => handleScoreBlur(contestant.id, sub.id, sub.weight)}
                                  onChange={e => {
                                    const v = e.target.value;
                                    if (v && parseFloat(v) > sub.weight) {
                                      handleScoreChange(contestant.id, sub.id, "");
                                      e.target.classList.add("animate-shake");
                                      setTimeout(() => {
                                        e.target.classList.remove("animate-shake");
                                      }, 1200);
                                      return;
                                    }
                                    handleScoreChange(contestant.id, sub.id, v);
                                  }}
                                  required={!sub.autoAssignToAllContestants}
                                  disabled={sub.autoAssignToAllContestants || isJudgeLocked() || allSubmitted || isContestantLocked(contestant.id) || isSubLocked(main.id, sub.id) || adminEncodedTalentCriteria.has(sub.id)}
                                />
                              </td>
                            ))}
                            </Fragment>
                          ))}
                          <td className="border-b border-muted px-1.5 py-1 text-center font-bold text-xs tabular-nums">{total.toFixed(2)}</td>
                          <td className="border-b border-muted px-1.5 py-1 text-center font-bold text-xs text-primary tabular-nums">{weightedTotal(contestant.id).toFixed(2)}</td>
                          <td className="border-b border-muted px-1.5 py-1 text-center whitespace-nowrap">
                            {submittedIds.has(contestant.id) ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-green-600">
                                <CheckCircle2 className="w-3.5 h-3.5" /> Submitted
                              </span>
                            ) : (
                              <Button
                                type="button"
                                size="sm"
                                className="h-7 px-2 text-[11px]"
                                onClick={() => handleSubmit(contestant)}
                                disabled={submitting || allSubmitted || isJudgeLocked() || rowFullySubmitted()}
                                title={rowFullySubmitted() ? "Every box is already submitted - the admin must unlock one to score it again" : undefined}
                              >
                                Submit
                              </Button>
                            )}
                          </td>
                        </tr>
                      );
                    });
                  }

                  // Group by gender and render with headers
                  const genderGroups = sortedContestants.reduce((groups, contestant) => {
                    const gender = genderKey(contestant.sex);
                    if (!groups[gender]) groups[gender] = [];
                    groups[gender].push(contestant);
                    return groups;
                  }, {} as Record<string, typeof sortedContestants>);

                  const genderOrder = genderOrderList(event?.genderOrder, event?.genders);
                  const genderLabels = (key: string) => genderGroupLabel(key);

                  return genderOrder.flatMap(gender => {
                    const contestants = genderGroups[gender] || [];
                    if (contestants.length === 0) return [];

                    const rows = [];

                    // Add gender header row
                    rows.push(
                      <tr key={`header-${gender}`} className="bg-muted/50">
                        <td
                          colSpan={1 + visibleMainGroups.reduce((sum, main) => sum + main.subCriterias.length, 0) + 3}
                          className="border-b border-muted px-1.5 py-1 text-center font-bold text-sm"
                        >
                          {genderLabels(gender)}
                        </td>
                      </tr>
                    );

                    // Add contestant rows
                    contestants.forEach(contestant => {
                      // Calculate total score for this contestant (simple sum)
                      let total = 0;
                      visibleMainGroups.forEach(main => {
                        main.subCriterias.forEach(sub => {
                          const val = parseFloat(scores[`${contestant.id}_${sub.id}`] || "0");
                          total += isNaN(val) ? 0 : val;
                        });
                      });

                      // Determine row background based on gender
                      const rowClass = sexRowClass(contestant.sex);

                      rows.push(
                        <tr key={contestant.id} className={rowClass}>
                          <td className="sticky left-0 z-[5] bg-background shadow-[1px_0_0_0_var(--border)] border-b border-muted px-1.5 py-1 font-mono whitespace-nowrap text-xs text-center min-w-[7.5rem] sm:min-w-[10rem] max-w-[10rem] sm:max-w-[13rem]">
                            <div className="font-semibold">{event?.separateGenders && contestant.sex ? `${sexTag(contestant.sex)}-` : ''}#{contestant.number}</div>
                            <div className="text-[13px] leading-tight font-medium text-foreground whitespace-normal">{contestant.name}</div>
                            <div className="text-[11px] leading-tight text-muted-foreground/80 whitespace-normal italic">
                              {[contestant.grade, event?.separateGenders ? "" : canonicalGender(contestant.sex) === OTHER_GENDER ? "" : canonicalGender(contestant.sex)].filter(Boolean).join(" • ")}
                            </div>
                          </td>
                          {visibleMainGroups.map((main, mainIdx) => (
                            <Fragment key={main.id}>
                            {main.subCriterias.map((sub, subIdx) => (
                              <td
                                key={sub.id}
                                className={["border-b-2 border-muted p-1 text-center", (mainIdx === 0 && subIdx === 0) ? "border-l-2 border-muted" : "", (mainIdx === mainGroups.length - 1 && subIdx === main.subCriterias.length - 1) ? "border-r-2 border-muted" : "", mainIdx !== 0 && subIdx === 0 ? "border-l-2 border-muted" : ""].join(" ")}
                              >
                                <Input
                                  type={isTouchDevice ? "text" : "number"}
                                  min={0}
                                  max={sub.weight}
                                  step={0.01}
                                  inputMode={isTouchDevice ? "none" : "decimal"}
                                  readOnly={isTouchDevice || isSubLocked(main.id, sub.id)}
                                  autoComplete="off"
                                  data-score-input=""
                                  className={`min-w-[3.25rem] sm:min-w-[4rem] w-full h-9 sm:h-8 px-1 py-0 text-xs text-center tabular-nums ${isUnderMin(scores[`${contestant.id}_${sub.id}`], sub.weight) ? "border-destructive bg-destructive/10 text-destructive" : ""}`}
                                  value={scores[`${contestant.id}_${sub.id}`] || ""}
                                  onFocus={e => handleScoreFocus(e, main, sub, contestant.id)} onBlur={() => handleScoreBlur(contestant.id, sub.id, sub.weight)}
                                  onChange={e => {
                                    const v = e.target.value;
                                    if (v && parseFloat(v) > sub.weight) {
                                      handleScoreChange(contestant.id, sub.id, "");
                                      e.target.classList.add("animate-shake");
                                      setTimeout(() => {
                                        e.target.classList.remove("animate-shake");
                                      }, 1200);
                                      return;
                                    }
                                    handleScoreChange(contestant.id, sub.id, v);
                                  }}
                                  required={!sub.autoAssignToAllContestants}
                                  disabled={sub.autoAssignToAllContestants || isJudgeLocked() || allSubmitted || isContestantLocked(contestant.id) || isSubLocked(main.id, sub.id) || adminEncodedTalentCriteria.has(sub.id)}
                                />
                              </td>
                            ))}
                            </Fragment>
                          ))}
                          <td className="border-b border-muted px-1.5 py-1 text-center font-bold text-xs tabular-nums">{total.toFixed(2)}</td>
                          <td className="border-b border-muted px-1.5 py-1 text-center font-bold text-xs text-primary tabular-nums">{weightedTotal(contestant.id).toFixed(2)}</td>
                          <td className="border-b border-muted px-1.5 py-1 text-center whitespace-nowrap">
                            {submittedIds.has(contestant.id) ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-green-600">
                                <CheckCircle2 className="w-3.5 h-3.5" /> Submitted
                              </span>
                            ) : (
                              <Button
                                type="button"
                                size="sm"
                                className="h-7 px-2 text-[11px]"
                                onClick={() => handleSubmit(contestant)}
                                disabled={submitting || allSubmitted || isJudgeLocked() || rowFullySubmitted()}
                                title={rowFullySubmitted() ? "Every box is already submitted - the admin must unlock one to score it again" : undefined}
                              >
                                Submit
                              </Button>
                            )}
                          </td>
                        </tr>
                      );
                    });

                    return rows;
                  });
                })()}
              </tbody>
            </table>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">
              Scores are submitted one contestant at a time with the{" "}
              <span className="font-semibold">Submit</span> button on their row, or several
              criteria at once with <span className="font-semibold">Submit Score</span>.
            </p>
            <Button
              type="button"
              className="h-10 w-full px-4 text-sm leading-tight sm:h-9 sm:w-auto"
              onClick={() => setShowCriteriaSubmit(true)}
              disabled={submitting || allSubmitted || isJudgeLocked()}
              title="Pick which criteria and sub-criteria to submit"
            >
              <span className="truncate">Submit Score</span>
            </Button>
          </div>
        </form>
      </Card>
      {isTouchDevice && keypadTarget && (
        <ScoreKeypad
          subName={keypadTarget.subName}
          mainName={keypadTarget.mainName}
          weight={keypadTarget.weight}
          min={keypadTarget.min}
          value={scores[`${keypadTarget.contestantId}_${keypadTarget.subCriteriaId}`] || ""}
          onKey={applyKeypadKey}
          onNext={focusNextScoreInput}
          onClose={closeKeypad}
        />
      )}
    </div>
  );
}