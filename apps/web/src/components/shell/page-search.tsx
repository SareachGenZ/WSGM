"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { ShellNavItem } from "./nav-config";

export function PageSearch({ items }: { items: readonly ShellNavItem[] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const results = items.filter((item) =>
    item.label.toLowerCase().includes(query.trim().toLowerCase()),
  );

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (
        (event.metaKey || event.ctrlKey) &&
        event.key.toLowerCase() === "k" &&
        !document.querySelector("dialog[open], [aria-modal=true]")
      ) {
        event.preventDefault();
        dialog.current?.showModal();
      }
    }
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, []);

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label="Search pages"
        onClick={() => dialog.current?.showModal()}
        className="hidden h-10 max-w-xl min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--background)] px-3 text-sm text-[var(--text-muted)] hover:border-[var(--wgms-primary)] md:flex"
      >
        <svg
          aria-hidden="true"
          className="size-4 shrink-0"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <circle cx="10" cy="10" r="7" />
          <path d="m15 15 6 6" />
        </svg>
        <span className="truncate">Search pages</span>
        <kbd className="ml-auto hidden rounded border border-[var(--border-subtle)] px-1.5 text-xs xl:inline">
          Ctrl K
        </kbd>
      </button>
      <dialog
        ref={dialog}
        aria-label="Search pages"
        onClose={() => setQuery("")}
        className="m-auto w-[min(32rem,92vw)] rounded-xl border border-[var(--border-subtle)] bg-[var(--surface)] text-[var(--foreground)] shadow-2xl backdrop:bg-[#2a0c1f]/45"
      >
        <div className="flex items-center gap-3 border-b border-[var(--border-subtle)] p-4">
          <input
            type="search"
            aria-label="Find a page"
            placeholder="Search pages"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing)
                dialog.current?.querySelector("a")?.click();
            }}
            className="min-w-0 flex-1 rounded-md p-1"
          />
          <button
            type="button"
            onClick={() => dialog.current?.close()}
            className="cursor-pointer text-sm text-[var(--text-muted)]"
          >
            Close
          </button>
        </div>
        <div className="p-2">
          {results.map((item) => (
            <Link
              key={item.id}
              href={item.href}
              onClick={() => dialog.current?.close()}
              className="flex items-center justify-between rounded-lg px-3 py-2.5 text-sm hover:bg-[var(--surface-muted)] first:bg-[var(--wgms-orchid-soft)] first:text-[var(--wgms-primary)]"
            >
              {item.label}
              <span aria-hidden="true">&rarr;</span>
            </Link>
          ))}
          {!results.length && (
            <p role="status" className="p-4 text-center text-sm">
              No matching pages
            </p>
          )}
        </div>
      </dialog>
    </>
  );
}
