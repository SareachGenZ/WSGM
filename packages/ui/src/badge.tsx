import type { HTMLAttributes } from "react";
import { cn } from "./utils.js";

export type BadgeVariant =
  "default" | "secondary" | "success" | "warning" | "danger" | "destructive" | "info" | "outline";

const VARIANT_CLASSES: Readonly<Record<BadgeVariant, string>> = {
  default: "bg-[#ffe3f0] text-[#be185d] dark:bg-[#be185d]/25 dark:text-[#ff92c7]",
  secondary: "bg-[var(--surface-muted,#f3f4f6)] text-[var(--foreground,#111827)]",
  success: "bg-[#dcfce7] text-[#166534] dark:bg-[#10b981]/20 dark:text-[#34d399]",
  warning: "bg-[#fef3c7] text-[#92400e] dark:bg-[#f59e0b]/20 dark:text-[#fbbf24]",
  danger: "bg-[#fee2e2] text-[#991b1b] dark:bg-[#ef4444]/20 dark:text-[#f87171]",
  destructive: "bg-[#fee2e2] text-[#991b1b] dark:bg-[#ef4444]/20 dark:text-[#f87171]",
  info: "bg-[#dbeafe] text-[#1d4ed8] dark:bg-[#3b82f6]/20 dark:text-[#93c5fd]",
  outline: "border border-[var(--border-subtle,#e5e7eb)] text-[var(--foreground,#111827)]",
};

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  readonly variant?: BadgeVariant;
}

export function Badge({ className, variant = "default", ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold transition-colors",
        VARIANT_CLASSES[variant],
        className,
      )}
      {...props}
    />
  );
}
