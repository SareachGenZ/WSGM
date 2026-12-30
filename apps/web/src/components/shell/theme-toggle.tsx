"use client";

import { useEffect, useState } from "react";
import { toggleThemePreference } from "@/lib/account/actions";

export type ThemeSetting = "light" | "dark" | "system";
const STORAGE_KEY = "wgms-ui-theme";

function applyDomTheme(mode: "light" | "dark") {
  const root = document.documentElement;
  root.dataset.theme = mode;
  root.style.colorScheme = mode;
  root.classList.toggle("dark", mode === "dark");
  document.querySelectorAll<HTMLElement>(".workspace").forEach((el) => {
    el.dataset.theme = mode;
    el.style.colorScheme = mode;
  });
}

function resolveMode(initialTheme: ThemeSetting): "light" | "dark" {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === "light" || stored === "dark") return stored;
  } catch {
    // Storage may be unavailable in restricted contexts.
  }
  if (initialTheme === "light" || initialTheme === "dark") return initialTheme;
  if (typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches) {
    return "dark";
  }
  return "light";
}

/**
 * One-click Light / Dark mode switcher in the workspace toolbar.
 * Switches immediately, persists locally for instant reload fidelity,
 * and saves to the user's profile in the background when available.
 */
export function ThemeToggle({
  initialTheme,
  className,
}: {
  readonly initialTheme: ThemeSetting;
  readonly className: string;
}) {
  const [mode, setMode] = useState<"light" | "dark">(initialTheme === "dark" ? "dark" : "light");
  const [saveNote, setSaveNote] = useState<string | null>(null);

  useEffect(() => {
    const resolved = resolveMode(initialTheme);
    setMode(resolved);
    applyDomTheme(resolved);
  }, [initialTheme]);

  function handleToggle() {
    const next: "light" | "dark" = mode === "dark" ? "light" : "dark";
    setMode(next);
    setSaveNote(null);
    applyDomTheme(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore storage failures and keep DOM theme active.
    }
    void toggleThemePreference(next)
      .then((result) => {
        if (!result.ok) setSaveNote("Saved for this browser only");
      })
      .catch(() => {
        setSaveNote("Saved for this browser only");
      });
  }

  const label = mode === "dark" ? "Switch to light mode" : "Switch to dark mode";

  return (
    <button
      type="button"
      onClick={handleToggle}
      aria-label={label}
      aria-pressed={mode === "dark"}
      title={saveNote ? `${label} (${saveNote})` : label}
      className={className}
    >
      {mode === "dark" ? (
        <svg
          aria-hidden="true"
          className="size-4"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l1.41 1.41" />
        </svg>
      ) : (
        <svg
          aria-hidden="true"
          className="size-4"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z" />
        </svg>
      )}
    </button>
  );
}
