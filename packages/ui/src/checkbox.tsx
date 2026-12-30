import type { InputHTMLAttributes, ReactNode } from "react";
import { cn } from "./utils.js";

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  readonly label?: ReactNode;
}

export function Checkbox({ className, label, ...props }: CheckboxProps) {
  const box = (
    <input
      type="checkbox"
      className={cn(
        "h-4 w-4 shrink-0 cursor-pointer rounded border border-[var(--border-subtle,#e5e7eb)] accent-[#be185d] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring,#be185d)] disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );

  if (!label) return box;

  return (
    <label className="flex w-fit cursor-pointer items-center gap-2 text-sm text-[var(--foreground,#111827)]">
      {box}
      <span>{label}</span>
    </label>
  );
}
