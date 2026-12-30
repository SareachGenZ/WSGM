import type { SelectHTMLAttributes } from "react";
import { Field, fieldClass, fieldId } from "./input.js";
import { cn } from "./utils.js";

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  readonly label?: string;
  readonly error?: string;
  readonly hint?: string;
  readonly containerClassName?: string;
}

export function Select({
  className,
  containerClassName,
  label,
  error,
  hint,
  id,
  children,
  ...props
}: SelectProps) {
  const selectId = fieldId(id, label);
  const describedBy =
    selectId && error ? `${selectId}-error` : selectId && hint ? `${selectId}-hint` : undefined;

  return (
    <Field id={selectId} label={label} error={error} hint={hint} className={containerClassName}>
      <div className="relative">
        <select
          id={selectId}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={cn(
            fieldClass,
            "h-10 cursor-pointer appearance-none bg-[var(--surface,#ffffff)] py-2 pr-9 pl-3.5",
            error && "border-[#dc2626] focus-visible:outline-[#dc2626]",
            className,
          )}
          {...props}
        >
          {children}
        </select>
        <svg
          aria-hidden="true"
          className="select-chevron pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-[var(--text-muted,#6b7280)]"
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
        >
          <path d="m5.5 7.5 4.5 4.5 4.5-4.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
    </Field>
  );
}
