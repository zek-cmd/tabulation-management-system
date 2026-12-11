"use client";

import { useEffect, useState } from "react";

export type Theme = "light" | "dark";

// Kept apart from the judge sheet's own key so an admin's choice does not
// change a judge's sheet on the same machine.
const STORAGE_KEY = "admin-theme";

// One shared value for the whole page, so every toggle on screen stays in step.
let currentTheme: Theme = "light";
const listeners = new Set<(theme: Theme) => void>();

function announce(theme: Theme) {
  currentTheme = theme;
  document.documentElement.classList.toggle("dark", theme === "dark");
  listeners.forEach((listener) => listener(theme));
}

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(currentTheme);

  useEffect(() => {
    const listener = (next: Theme) => setTheme(next);
    listeners.add(listener);

    // Read the saved choice once the browser is available. A first-time admin
    // follows the machine's own light/dark setting.
    if (listeners.size === 1) {
      const saved = localStorage.getItem(STORAGE_KEY) as Theme | null;
      const initial =
        saved || (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
      announce(initial);
    }

    // Restore the class for anyone joining a page that was already set up.
    document.documentElement.classList.toggle("dark", currentTheme === "dark");
    setTheme(currentTheme);

    return () => {
      listeners.delete(listener);
    };
  }, []);

  const toggle = () => {
    const next: Theme = currentTheme === "light" ? "dark" : "light";
    localStorage.setItem(STORAGE_KEY, next);
    announce(next);
  };

  return { theme, toggle };
}
