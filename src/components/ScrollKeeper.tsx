"use client";

import { useEffect } from "react";

/**
 * Remembers where each admin list was scrolled to, so a refresh, add or edit
 * puts the user back there instead of jumping to the top.
 *
 * Mark any scrolling box with `data-keep-scroll="a-unique-name"` and this
 * component (mounted once per admin page) does the rest. The position is kept
 * in memory for as long as the page is open; a full browser reload starts
 * fresh, which is what people expect.
 */
const positions = new Map<string, number>();
const ATTR = "data-keep-scroll";

export function ScrollKeeper() {
  useEffect(() => {
    let frame = 0;

    const restoreOne = (el: HTMLElement) => {
      const key = el.getAttribute(ATTR);
      if (!key) return;
      const saved = positions.get(key);
      if (saved && saved > 0 && Math.abs(el.scrollTop - saved) > 1) {
        el.scrollTop = saved;
      }
    };

    const restoreAll = () => {
      document.querySelectorAll<HTMLElement>(`[${ATTR}]`).forEach(restoreOne);
    };

    // Rows usually arrive after the data does, so wait for the next draw.
    const scheduleRestore = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        restoreAll();
      });
    };

    const onScroll = (event: Event) => {
      const el = event.target as HTMLElement | null;
      if (el && typeof el.hasAttribute === "function" && el.hasAttribute(ATTR)) {
        const key = el.getAttribute(ATTR);
        if (key) positions.set(key, el.scrollTop);
      }
    };

    document.addEventListener("scroll", onScroll, true);

    // A list that swaps to "Loading..." collapses and loses its spot, then
    // grows back - put it where it was whenever rows change.
    const observer = new MutationObserver(scheduleRestore);
    observer.observe(document.body, { childList: true, subtree: true });

    scheduleRestore();

    return () => {
      document.removeEventListener("scroll", onScroll, true);
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  return null;
}
