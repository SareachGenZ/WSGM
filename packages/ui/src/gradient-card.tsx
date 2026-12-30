import type { ReactNode } from "react";
import { cn } from "./utils.js";

export type GradientCardVariant =
  "rose" | "plum" | "primary" | "emerald" | "amber" | "info" | "violet";

const VARIANT_CLASSES: Readonly<Record<GradientCardVariant, string>> = {
  rose: "bg-gradient-to-br from-[#be185d] to-[#cc1967]",
  plum: "bg-gradient-to-br from-[#86184c] to-[#cc1967]",
  primary: "bg-gradient-to-br from-[#be185d] via-[#cc1967] to-[#d91e70]",
  emerald: "bg-gradient-to-br from-[#10b981] to-[#059669]",
  amber: "bg-gradient-to-br from-[#f59e0b] to-[#d97706]",
  info: "bg-gradient-to-br from-[#3b82f6] to-[#2563eb]",
  violet: "bg-gradient-to-br from-[#8b5cf6] to-[#7c3aed]",
};

export interface GradientCardProps {
  readonly title: string;
  readonly value: string | number;
  readonly note?: string;
  readonly icon?: ReactNode;
  readonly variant?: GradientCardVariant;
  readonly className?: string;
}

/**
 * DropX-inspired gradient KPI card adapted for WGMS's real, native-currency metrics.
 */
export function GradientCard({
  title,
  value,
  note,
  icon,
  variant = "rose",
  className,
}: GradientCardProps) {
  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-xl border border-white/25 p-5 text-white shadow-sm transition-transform duration-200 hover:-translate-y-0.5 motion-reduce:transform-none",
        VARIANT_CLASSES[variant],
        className,
      )}
    >
      <div
        aria-hidden="true"
        className="absolute -top-3 -right-3 h-20 w-20 rounded-full bg-white/12"
      />
      <div
        aria-hidden="true"
        className="absolute -right-4 -bottom-4 h-24 w-24 rounded-full bg-white/7"
      />
      <div className="relative">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold text-white/85">{title}</p>
          {icon ? (
            <span
              aria-hidden="true"
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/18 text-white"
            >
              {icon}
            </span>
          ) : null}
        </div>
        <p className="mt-2.5 text-2xl font-bold tracking-tight tabular-nums">{value}</p>
        {note ? <p className="mt-1.5 text-xs text-white/82">{note}</p> : null}
      </div>
    </div>
  );
}
