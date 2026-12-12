"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, Delete, Grip, X } from "lucide-react";

export type ScoreKeypadKey = string; // "0"-"9", ".", "backspace"

interface ScoreKeypadProps {
  subName: string;
  mainName: string;
  weight: number;
  min: number;
  value: string;
  onKey: (key: ScoreKeypadKey) => void;
  onNext: () => void;
  onClose: () => void;
}

const DIGIT_ROWS: string[][] = [
  ["1", "2", "3"],
  ["4", "5", "6"],
  ["7", "8", "9"],
];

const GAP = 8; // breathing room between the keypad and the focused box
const MARGIN = 8; // keep the keypad this far from the screen edges
const CLOSE_GUARD_MS = 800; // how long a close tap stays swallowed

/**
 * The × button sits over the sheet, so the tail of its tap (click / mouseup /
 * the focus change) can land on the score box underneath — on iOS the pad
 * unmounts on touch-down and that tail opens it again at once. While a close
 * is guarded, swallow any event whose point falls where the pad used to be.
 */
let closeGuard: { zone: DOMRect | null; until: number } | null = null;

export function startKeypadCloseGuard(zone: DOMRect | null) {
  closeGuard = { zone, until: Date.now() + CLOSE_GUARD_MS };
}

/** True when a tap at this point belongs to the tap that closed the keypad. */
export function hitsKeypadCloseGuard(x: number, y: number): boolean {
  if (!closeGuard) return false;
  if (Date.now() > closeGuard.until) {
    closeGuard = null;
    return false;
  }
  const zone = closeGuard.zone;
  if (!zone) return true; // no box known: swallow it wholesale
  const pad = 12; // a fingertip is never exactly on the pixel
  return x >= zone.left - pad && x <= zone.right + pad && y >= zone.top - pad && y <= zone.bottom + pad;
}

interface PadPos { left: number; top: number }

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));

// Where the judge last dragged the pad, kept on this device so closing and
// reopening the keypad puts it straight back in the same spot.
const SAVED_POS_KEY = "tabulation.scoreKeypadPos.v1";

function loadSavedPos(): PadPos | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(SAVED_POS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { left?: unknown; top?: unknown };
    if (typeof parsed.left !== "number" || typeof parsed.top !== "number") return null;
    if (!Number.isFinite(parsed.left) || !Number.isFinite(parsed.top)) return null;
    return { left: parsed.left, top: parsed.top };
  } catch {
    return null;
  }
}

function saveSavedPos(pos: PadPos) {
  try {
    window.localStorage.setItem(SAVED_POS_KEY, JSON.stringify(pos));
  } catch {
    // Storage unavailable (private mode, quota) — the pad still works,
    // it just will not remember its spot after a close.
  }
}

/**
 * Floating numeric keypad for judges on touch devices (phones/tablets).
 * Shown instead of the virtual keyboard when a score box is tapped, so the
 * judge can type the score and hop to the box on its right with the → key.
 * Keys use pointer-down (and keep the input focused) so tapping them never
 * blurs the score box being edited.
 *
 * Adaptive placement: the pad watches which score box has focus and parks
 * itself where it cannot cover that box — beside the box on wide screens,
 * above/below it on narrow ones (whichever side has more room). It re-checks
 * on scroll, resize and every focus change (including the → key). If no side
 * has room (very short screen), the focused box is scrolled clear and the
 * pad docks at the bottom.
 *
 * No auto-hide: the pad never closes itself or steals focus on scroll. The
 * judge can drag it out of the way by its header at any time, and that
 * dragged spot is remembered — the pad reopens exactly there next time
 * (saved on this device, clamped to the screen) and stays there while the
 * → key moves between boxes.
 */
export function ScoreKeypad({ subName, weight, min, value, onKey, onNext, onClose }: ScoreKeypadProps) {
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const repeatTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const padRef = useRef<HTMLDivElement | null>(null);
  const lastInputRef = useRef<HTMLInputElement | null>(null);
  const manualPosRef = useRef<PadPos | null>(loadSavedPos()); // dragged spot, restored on reopen
  const rafRef = useRef<number | null>(null);
  const padRectRef = useRef<DOMRect | null>(null); // where the pad sat, for the close guard
  const [pos, setPos] = useState<PadPos | null>(null);
  const [dragging, setDragging] = useState(false);

  const stopHoldRepeat = () => {
    if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    if (repeatTimerRef.current) clearInterval(repeatTimerRef.current);
    holdTimerRef.current = null;
    repeatTimerRef.current = null;
  };

  useEffect(() => stopHoldRepeat, []);

  // iOS Safari quirk: it ignores preventDefault() on pointerdown/mousedown
  // for focus purposes, so tapping a keypad button still blurs the score box
  // (and the page then hides the pad a beat later — "one digit, then it
  // closes"). Cancelling the native touchstart is the signal iOS honours:
  // it stops the synthesized mouse events and the focus change entirely.
  // The listener must be non-passive, which React's synthetic touch events
  // are not guaranteed to be, so attach it by hand. Pointer events (keys,
  // dragging) have already fired by the time touchstart arrives and are
  // unaffected by cancelling it.
  useEffect(() => {
    const pad = padRef.current;
    if (!pad) return;
    // Keys only \u2014 touches on the drag header are left alone so dragging
    // the pad by hand keeps working on iOS too.
    const block = (e: TouchEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.("button")) e.preventDefault();
    };
    pad.addEventListener("touchstart", block, { passive: false });
    return () => pad.removeEventListener("touchstart", block);
  }, []);

  // Put focus straight back on the score box being edited. Runs after every
  // key press (and again on the click that follows, when iOS makes its
  // delayed focus change) so the box never actually loses focus for good.
  // For the \u2192 key, lastInputRef has already been updated to the next box by
  // then, so this just re-affirms the new box instead of jumping back.
  const keepFocus = useCallback(() => {
    if (!padRef.current) return; // pad was closed/unmounted \u2014 never resurrect focus
    const el = lastInputRef.current;
    if (el && document.contains(el) && document.activeElement !== el) {
      el.focus({ preventScroll: true });
    }
  }, []);

  // --- Adaptive placement -------------------------------------------------
  // Work out where the pad belongs so the focused box stays fully visible.
  const place = useCallback(() => {
    const pad = padRef.current;
    if (!pad) return;
    const vv = window.visualViewport;
    const vw = vv?.width ?? window.innerWidth;
    const vh = vv?.height ?? window.innerHeight;
    const padW = pad.offsetWidth || 256;
    const padH = pad.offsetHeight || 240;
    if (manualPosRef.current) {
      // Dragged (or restored) spot — kept, just clamped back on screen in
      // case the device rotated or the window shrank since it was saved.
      const kept: PadPos = {
        left: clamp(manualPosRef.current.left, MARGIN, vw - padW - MARGIN),
        top: clamp(manualPosRef.current.top, MARGIN, vh - padH - MARGIN),
      };
      manualPosRef.current = kept;
      setPos(kept);
      return;
    }

    const input = lastInputRef.current;
    const rect = input && document.contains(input) ? input.getBoundingClientRect() : null;

    const dockBottom: PadPos = {
      left: clamp((vw - padW) / 2, MARGIN, vw - padW - MARGIN),
      top: vh - padH - MARGIN,
    };

    if (!rect) {
      setPos(dockBottom);
      return;
    }

    const fitsRight = rect.right + GAP + padW <= vw - MARGIN;
    const fitsLeft = rect.left - GAP - padW >= MARGIN;
    const fitsBelow = rect.bottom + GAP + padH <= vh - MARGIN;
    const fitsAbove = rect.top - GAP - padH >= MARGIN;

    const besideRight: PadPos = {
      left: rect.right + GAP,
      top: clamp(rect.top + rect.height / 2 - padH / 2, MARGIN, vh - padH - MARGIN),
    };
    const besideLeft: PadPos = {
      left: rect.left - GAP - padW,
      top: besideRight.top,
    };
    const below: PadPos = {
      left: clamp(rect.left + rect.width / 2 - padW / 2, MARGIN, vw - padW - MARGIN),
      top: rect.bottom + GAP,
    };
    const above: PadPos = { left: below.left, top: rect.top - GAP - padH };

    // Wide screen (tablet / landscape phone): park beside the box, so the
    // rows above and below stay readable. Narrow screen: above or below,
    // whichever side currently has more room.
    const candidates: PadPos[] = vw >= 600
      ? [
          ...(fitsRight ? [besideRight] : []),
          ...(fitsLeft ? [besideLeft] : []),
          ...(fitsBelow ? [below] : []),
          ...(fitsAbove ? [above] : []),
        ]
      : [
          ...((rect.top > vh - rect.bottom ? fitsAbove : fitsBelow)
            ? [rect.top > vh - rect.bottom ? above : below]
            : []),
          ...(fitsRight ? [besideRight] : []),
          ...(fitsLeft ? [besideLeft] : []),
          ...(fitsBelow ? [below] : []),
          ...(fitsAbove ? [above] : []),
        ];

    if (candidates.length > 0) {
      setPos(candidates[0]);
      return;
    }

    // No side has room (very short screen): scroll the box into the clear
    // upper area, then re-place on the scroll events that produces. The
    // guard keeps us from scrolling on every scroll tick — only re-center
    // when the box is genuinely hidden behind where the pad will dock.
    const dockTop = vh - padH - MARGIN;
    if (rect.bottom > dockTop - GAP || rect.top < MARGIN) {
      input?.scrollIntoView({ block: "center", behavior: "smooth" });
    }
    setPos(prev => (rect.bottom > dockTop - GAP ? prev : dockBottom));
    if (rect.bottom <= dockTop - GAP && rect.top >= MARGIN) setPos(dockBottom);
  }, []);

  // Remember the pad's current spot so a closing tap can be matched to it.
  useEffect(() => {
    if (padRef.current) padRectRef.current = padRef.current.getBoundingClientRect();
  }, [pos]);

  const schedulePlace = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      place();
    });
  }, [place]);

  // Follow the focused score box: on first show, on → moves, on scroll/resize.
  useLayoutEffect(() => {
    const active = document.activeElement;
    if (active instanceof HTMLInputElement && active.dataset.scoreInput !== undefined) {
      lastInputRef.current = active;
    }
    place();
    // Second pass once the browser has settled (focus scroll, → smooth scroll).
    const t1 = setTimeout(place, 120);
    const t2 = setTimeout(place, 380);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [place]);

  useEffect(() => {
    const onFocusIn = (e: FocusEvent) => {
      const target = e.target;
      if (!(target instanceof HTMLInputElement) || target.dataset.scoreInput === undefined) return;
      if (lastInputRef.current !== target) {
        // New box (including the → key): keep any dragged spot exactly as
        // the judge left it, and make sure the box itself is on screen.
        lastInputRef.current = target;
        const r = target.getBoundingClientRect();
        const vh = window.visualViewport?.height ?? window.innerHeight;
        if (r.top < MARGIN || r.bottom > vh - MARGIN) {
          target.scrollIntoView({ block: "center", behavior: "smooth" });
        }
      }
      schedulePlace();
      setTimeout(place, 150);
      setTimeout(place, 400);
    };
    const onScrollOrResize = () => schedulePlace();
    window.addEventListener("focusin", onFocusIn);
    window.addEventListener("scroll", onScrollOrResize, { capture: true, passive: true });
    window.addEventListener("resize", onScrollOrResize);
    window.visualViewport?.addEventListener("resize", onScrollOrResize);
    window.visualViewport?.addEventListener("scroll", onScrollOrResize);
    return () => {
      window.removeEventListener("focusin", onFocusIn);
      window.removeEventListener("scroll", onScrollOrResize, { capture: true });
      window.removeEventListener("resize", onScrollOrResize);
      window.visualViewport?.removeEventListener("resize", onScrollOrResize);
      window.visualViewport?.removeEventListener("scroll", onScrollOrResize);
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [place, schedulePlace]);

  // Dragging the header moves the pad by hand (escape hatch if it still
  // covers something the judge needs to see). Cleared on the next focus change.
  const onHeaderPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest("button")) return;
    const pad = padRef.current;
    if (!pad || !pos) return;
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const startLeft = pos.left;
    const startTop = pos.top;
    setDragging(true);
    const move = (ev: PointerEvent) => {
      const vw = window.visualViewport?.width ?? window.innerWidth;
      const vh = window.visualViewport?.height ?? window.innerHeight;
      const next: PadPos = {
        left: clamp(startLeft + ev.clientX - startX, MARGIN, vw - pad.offsetWidth - MARGIN),
        top: clamp(startTop + ev.clientY - startY, MARGIN, vh - pad.offsetHeight - MARGIN),
      };
      manualPosRef.current = next;
      setPos(next);
    };
    const up = () => {
      setDragging(false);
      // Remember this spot: reopening the keypad (and → moves) stay here.
      if (manualPosRef.current) saveSavedPos(manualPosRef.current);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };

  // Pressing a key must not blur the score input (that would hide this pad).
  // preventDefault stops it on Android/desktop; keepFocus mops up on iOS,
  // where the focus change fires later despite the preventDefault.
  const press = (action: () => void, keep = true) => (e: React.PointerEvent) => {
    e.preventDefault();
    action();
    if (!keep) return;
    // \u2192 key: focus may already be on the next box (lastInputRef updated by
    // the focusin listener) \u2014 re-focus that box, not the old one. The rAF
    // runs after iOS's delayed focus change, and keepFocus bails out if the
    // pad closed because there was no next box.
    keepFocus();
    requestAnimationFrame(keepFocus);
  };

  // Hold ⌫ to keep deleting, like a real keyboard.
  const backspaceDown = (e: React.PointerEvent) => {
    e.preventDefault();
    onKey("backspace");
    keepFocus();
    stopHoldRepeat();
    holdTimerRef.current = setTimeout(() => {
      repeatTimerRef.current = setInterval(() => onKey("backspace"), 90);
    }, 450);
  };

  const keyClass =
    "flex h-11 items-center justify-center rounded-lg border border-border bg-card text-lg font-semibold tabular-nums leading-none text-card-foreground shadow-sm transition-transform active:scale-95 active:bg-accent select-none touch-manipulation";

  const keyWith = (content: React.ReactNode, label: string, className: string, onDown: (e: React.PointerEvent) => void) => (
    <button
      key={label}
      type="button"
      tabIndex={-1}
      aria-label={label}
      className={className}
      style={{ WebkitTouchCallout: "none" } as React.CSSProperties}
      onPointerDown={onDown}
      onPointerUp={stopHoldRepeat}
      onPointerLeave={stopHoldRepeat}
      onPointerCancel={stopHoldRepeat}
      onContextMenu={e => e.preventDefault()}
    >
      {content}
    </button>
  );

  const closePad = () => {
    startKeypadCloseGuard(padRectRef.current ?? padRef.current?.getBoundingClientRect() ?? null);
    onClose();
  };

  return createPortal(
    <div
      ref={padRef}
      className="fixed z-[95] w-[min(16rem,calc(100vw-1rem))] rounded-xl border border-border bg-popover p-2 shadow-2xl select-none"
      style={{
        left: pos ? pos.left : undefined,
        top: pos ? pos.top : undefined,
        right: pos ? undefined : "50%",
        bottom: pos ? undefined : "max(0.5rem, env(safe-area-inset-bottom))",
        transform: pos ? undefined : "translateX(50%)",
        transition: dragging ? "none" : "left 160ms ease, top 160ms ease",
        touchAction: "none",
      }}
      role="group"
      aria-label="Numeric keypad"
      // Belt and braces against focus theft (see the touchstart note above):
      // never let a press land as a focus change, and after the click that
      // follows each press, put focus back on the score box. The \u00d7 close
      // button is exempt \u2014 it is meant to end editing.
      onMouseDown={e => e.preventDefault()}
      onClick={e => {
        if ((e.target as HTMLElement).closest('[aria-label="Close keypad"]')) return;
        keepFocus();
      }}
    >
      {/* Header: what is being scored, the limits, and the value so far.
          Draggable, so the judge can move the pad out of the way by hand. */}
      <div
        className="mb-1.5 flex cursor-grab touch-none items-start justify-between gap-1.5 px-0.5 active:cursor-grabbing"
        onPointerDown={onHeaderPointerDown}
        title="Drag to move keypad"
      >
        <div className="flex min-w-0 items-start gap-1">
          <Grip className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground/60" />
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-popover-foreground">{subName}</div>
            <div className="text-[10px] leading-tight text-muted-foreground">
              Enter <span className="font-semibold text-foreground tabular-nums">0 – {weight}</span>
              {min > 0 && <> · min <span className="font-semibold text-foreground tabular-nums">{min.toFixed(2)}</span></>}
            </div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <div className="min-w-12 rounded-md bg-muted px-1.5 py-0.5 text-center text-base font-bold leading-tight tabular-nums text-foreground">
            {value || "0"}
          </div>
          {keyWith(<X className="h-4 w-4" />, "Close keypad", "flex h-8 w-8 items-center justify-center rounded-md border border-border bg-card text-muted-foreground active:bg-accent",
            press(closePad, false))}
        </div>
      </div>

      {/* Digits: 1-2-3 / 4-5-6 / 7-8-9, then decimal, zero and delete */}
      <div className="grid grid-cols-3 gap-1.5">
        {DIGIT_ROWS.flat().map(digit => keyWith(digit, digit, keyClass, press(() => onKey(digit))))}
        {keyWith(".", "Decimal point", keyClass, press(() => onKey(".")))}
        {keyWith("0", "0", keyClass, press(() => onKey("0")))}
        {keyWith(<Delete className="h-5 w-5" />, "Delete", keyClass, backspaceDown)}
      </div>

      {/* Move focus to the score box on the right */}
      {keyWith(
        <span className="flex items-center gap-1.5">Next <ArrowRight className="h-5 w-5" /></span>,
        "Move to next score box",
        "mt-1.5 flex h-10 w-full items-center justify-center rounded-lg bg-primary text-sm font-bold text-primary-foreground shadow-sm transition-transform active:scale-[0.98] select-none touch-manipulation",
        press(onNext),
      )}
    </div>,
    document.body,
  );
}
