import { cn } from "./utils.js";

export interface SkeletonProps {
  readonly className?: string;
  readonly variant?: "default" | "circular" | "text";
  readonly lines?: number;
}

export function Skeleton({ className, variant = "default", lines }: SkeletonProps) {
  if (variant === "text" && lines) {
    return (
      <div className="space-y-2" aria-busy="true">
        {Array.from({ length: lines }).map((_, i) => (
          <div
            key={i}
            className={cn(
              "h-4 animate-pulse rounded-lg bg-[var(--border-subtle,#e5e7eb)]/70 motion-reduce:animate-none",
              i === lines - 1 && "w-3/4",
            )}
          />
        ))}
      </div>
    );
  }

  return (
    <div
      aria-busy="true"
      className={cn(
        "animate-pulse bg-[var(--border-subtle,#e5e7eb)]/70 motion-reduce:animate-none",
        variant === "circular" ? "rounded-full" : "rounded-xl",
        className,
      )}
    />
  );
}

export function SkeletonCard() {
  return (
    <div className="rounded-[18px] border border-[var(--border-subtle,#e5e7eb)] bg-[var(--surface,#ffffff)] p-6">
      <div className="flex items-center gap-4">
        <Skeleton variant="circular" className="h-10 w-10" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-4 w-1/3" />
          <Skeleton className="h-3 w-1/2" />
        </div>
      </div>
      <div className="mt-6 space-y-3">
        <Skeleton className="h-3 w-full" />
        <Skeleton className="h-3 w-full" />
        <Skeleton className="h-3 w-2/3" />
      </div>
    </div>
  );
}

export function SkeletonTable({ rows = 5 }: { readonly rows?: number }) {
  return (
    <div className="overflow-hidden rounded-[18px] border border-[var(--border-subtle,#e5e7eb)] bg-[var(--surface,#ffffff)]">
      <div className="border-b border-[var(--border-subtle,#e5e7eb)] bg-[var(--surface-muted,#f3f4f6)] p-4">
        <div className="flex gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-4 flex-1" />
          ))}
        </div>
      </div>
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="flex gap-4 border-b border-[var(--border-subtle,#e5e7eb)] p-4 last:border-0"
        >
          {Array.from({ length: 4 }).map((_, j) => (
            <Skeleton key={j} className="h-4 flex-1" />
          ))}
        </div>
      ))}
    </div>
  );
}
