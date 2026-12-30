import { cn } from "./utils.js";

export interface WgmsLogoMarkProps {
  readonly showWordmark?: boolean;
  readonly subtitle?: string;
  readonly className?: string;
}

/**
 * Shared WGMS romantic pink gradient wedding gift box logo mark.
 */
export function WgmsLogoMark({
  showWordmark = true,
  subtitle = "Wedding Gift Hub",
  className,
}: WgmsLogoMarkProps) {
  return (
    <span className={cn("inline-flex items-center gap-3", className)}>
      <span
        aria-hidden="true"
        className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#be185d] via-[#cc1967] to-[#d91e70] text-white shadow-[0_8px_18px_-5px_rgba(219,39,119,0.5)]"
      >
        <svg
          className="size-4.5"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="3" y="8" width="18" height="4" rx="1" />
          <path d="M12 8v13" />
          <path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7" />
          <path d="M7.5 8a2.5 2.5 0 0 1 0-5C10 3 12 8 12 8s2-5 4.5-5a2.5 2.5 0 0 1 0 5" />
        </svg>
      </span>
      {showWordmark ? (
        <span className="min-w-0 leading-tight">
          <span className="block truncate bg-gradient-to-r from-[#be185d] via-[#cc1967] to-[#d91e70] bg-clip-text text-base font-extrabold tracking-tight text-transparent dark:from-[#f472b6] dark:via-[#ff92c7] dark:to-[#fda4af]">
            WGMS
          </span>
          {subtitle ? (
            <span className="block truncate text-[length:var(--text-caption,0.8125rem)] font-medium text-[var(--text-muted,#6b7280)]">
              {subtitle}
            </span>
          ) : null}
        </span>
      ) : null}
    </span>
  );
}
