"use client";

import { useMemo } from "react";

/**
 * A short, self-clearing burst of coloured paper. It draws itself from a fixed
 * list of pieces so no random values are worked out while rendering, which React
 * would re-run on every paint. It sits over the screen but never blocks a tap:
 * every piece and the wrapper are pointer-events-none.
 */
const CONFETTI_COLORS = ["#22c55e", "#3b82f6", "#f59e0b", "#ec4899", "#8b5cf6", "#eab308"];

export function Confetti({ pieces = 28 }: { pieces?: number }) {
  // Each piece gets its own place, delay, tilt and colour, spread across the top.
  const items = useMemo(
    () =>
      Array.from({ length: pieces }, (_, i) => ({
        left: `${(i / pieces) * 100 + (i % 3) * 2}%`,
        delay: `${(i % 7) * 70}ms`,
        duration: `${1100 + (i % 5) * 220}ms`,
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        drift: `${(i % 2 === 0 ? 1 : -1) * (18 + (i % 4) * 12)}px`,
        size: 6 + (i % 3) * 3,
      })),
    [pieces]
  );

  return (
    <div className="pointer-events-none fixed inset-0 z-[70] overflow-hidden" aria-hidden="true">
      <style jsx>{`
        @keyframes confetti-fall {
          0% { transform: translate3d(0, -12vh, 0) rotate(0deg); opacity: 1; }
          100% { transform: translate3d(var(--drift), 105vh, 0) rotate(720deg); opacity: 0; }
        }
      `}</style>
      {items.map((item, i) => (
        <span
          key={i}
          className="absolute top-0 block rounded-[2px]"
          style={{
            left: item.left,
            width: item.size,
            height: item.size * 1.6,
            background: item.color,
            animation: `confetti-fall ${item.duration} linear ${item.delay} forwards`,
            // Read by the keyframes above to push each piece sideways
            ["--drift" as string]: item.drift,
          }}
        />
      ))}
    </div>
  );
}
