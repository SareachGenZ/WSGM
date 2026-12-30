import type { ReactNode } from "react";
import { cn } from "./utils.js";

export interface IconGridItem {
  readonly name: string;
  readonly icon: ReactNode;
}

export function IconGrid({
  items,
  className,
}: {
  readonly items: ReadonlyArray<IconGridItem>;
  readonly className?: string;
}) {
  return (
    <div
      className={cn(
        "grid grid-cols-2 gap-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8",
        className,
      )}
    >
      {items.map((item) => (
        <div
          key={item.name}
          className="flex flex-col items-center gap-2 rounded-xl border border-[var(--border-subtle,#e5e7eb)] bg-[var(--surface,#ffffff)] p-3 text-center transition-colors hover:border-[#f472b6]/70 hover:bg-[var(--surface-muted,#f3f4f6)]"
        >
          <span aria-hidden="true" className="text-[var(--wgms-primary,#be185d)]">
            {item.icon}
          </span>
          <span className="max-w-full truncate text-xs text-[var(--text-muted,#6b7280)]">
            {item.name}
          </span>
        </div>
      ))}
    </div>
  );
}
