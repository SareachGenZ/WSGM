import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "./utils.js";

export type ButtonVariant = "primary" | "secondary" | "outline" | "danger";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly variant?: ButtonVariant;
  readonly loading?: boolean;
  readonly children: ReactNode;
}

const VARIANT_CLASSES: Readonly<Record<ButtonVariant, string>> = {
  primary:
    "bg-gradient-to-r from-[#be185d] via-[#db2777] to-[#f472b6] text-[#ffffff] shadow-[0_8px_22px_-6px_rgba(219,39,119,0.55)] hover:brightness-105 focus-visible:outline-[#be185d] dark:from-[#e11d48] dark:via-[#ec4899] dark:to-[#f472b6] dark:text-[#ffffff] dark:focus-visible:outline-[#f472b6]",
  secondary:
    "bg-pink-900 text-white shadow-xs hover:bg-pink-950 focus-visible:outline-pink-500 dark:bg-pink-800 dark:hover:bg-pink-700",
  outline:
    "border border-[var(--border-subtle)] bg-[var(--surface)] text-[var(--foreground)] hover:bg-[var(--surface-muted)] focus-visible:outline-[var(--focus-ring)]",
  danger:
    "bg-[#dc2626] text-[#ffffff] shadow-xs hover:bg-[#b91c1c] focus-visible:outline-[#dc2626]",
};

export function Button({
  variant = "primary",
  loading = false,
  disabled,
  className,
  children,
  type = "button",
  ...rest
}: ButtonProps) {
  const isDisabled = Boolean(disabled || loading);
  return (
    <button
      data-variant={variant}
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      className={cn(
        "inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-full px-5 py-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60",
        VARIANT_CLASSES[variant],
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}
