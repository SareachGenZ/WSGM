import type { ReactNode } from "react";
import { Button } from "./button.js";
import { cn } from "./utils.js";

export interface EmptyStateProps {
  readonly icon?: ReactNode;
  readonly title: string;
  readonly description?: string;
  readonly action?: {
    readonly label: string;
    readonly onClick: () => void;
  };
  readonly className?: string;
}

export function EmptyState({ icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-subtle,#e5e7eb)] bg-[var(--surface-muted,#f3f4f6)]/65 px-6 py-14 text-center",
        className,
      )}
    >
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--surface,#ffffff)] text-[var(--wgms-primary,#be185d)] shadow-[0_8px_20px_-10px_rgba(190,24,93,0.25)]">
        {icon ?? (
          <svg
            aria-hidden="true"
            className="h-7 w-7"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M22 12h-6l-2 3h-4l-2-3H2" />
            <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11Z" />
          </svg>
        )}
      </div>
      <h3 className="mt-4 text-base font-semibold text-[var(--foreground,#111827)]">{title}</h3>
      {description ? (
        <p className="mt-1.5 max-w-sm text-sm text-[var(--text-muted,#6b7280)]">{description}</p>
      ) : null}
      {action ? (
        <Button onClick={action.onClick} className="mt-5 rounded-xl">
          {action.label}
        </Button>
      ) : null}
    </div>
  );
}
