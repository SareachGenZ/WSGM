import type { InputHTMLAttributes, ReactNode } from "react";
import { cn } from "./utils.js";

export const fieldClass = cn(
  "w-full rounded-xl border border-[var(--border-subtle,#e5e7eb)] bg-[var(--surface-muted,#f3f4f6)] text-sm text-[var(--foreground,#111827)] shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-colors",
  "placeholder:text-[var(--text-muted,#6b7280)]/75 hover:border-[#f472b6]/60",
  "focus-visible:border-[var(--wgms-primary,#be185d)] focus-visible:bg-[var(--surface,#ffffff)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring,#be185d)]",
  "disabled:cursor-not-allowed disabled:opacity-50",
);

export function fieldId(id: string | undefined, label: string | undefined): string | undefined {
  return id ?? label?.toLowerCase().trim().replace(/\s+/g, "-");
}

export interface FieldProps {
  readonly id?: string;
  readonly label?: string;
  readonly error?: string;
  readonly hint?: string;
  readonly className?: string;
  readonly children: ReactNode;
}

export function Field({ id, label, error, hint, className, children }: FieldProps) {
  return (
    <div className={cn("space-y-1.5", className)}>
      {label ? (
        <label
          htmlFor={id}
          className="block text-sm leading-none font-semibold text-[var(--foreground,#111827)]"
        >
          {label}
        </label>
      ) : null}
      {children}
      {error ? (
        <p
          id={id ? `${id}-error` : undefined}
          role="alert"
          className="text-xs text-[#dc2626] dark:text-[#f87171]"
        >
          {error}
        </p>
      ) : null}
      {hint && !error ? (
        <p id={id ? `${id}-hint` : undefined} className="text-xs text-[var(--text-muted,#6b7280)]">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  readonly label?: string;
  readonly error?: string;
  readonly hint?: string;
  readonly icon?: ReactNode;
  readonly containerClassName?: string;
}

export function Input({
  className,
  containerClassName,
  label,
  error,
  hint,
  id,
  icon,
  ...props
}: InputProps) {
  const inputId = fieldId(id, label);
  const describedBy =
    inputId && error ? `${inputId}-error` : inputId && hint ? `${inputId}-hint` : undefined;

  return (
    <Field id={inputId} label={label} error={error} hint={hint} className={containerClassName}>
      <div className="relative">
        {icon ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--text-muted,#6b7280)]"
          >
            {icon}
          </span>
        ) : null}
        <input
          id={inputId}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={cn(
            fieldClass,
            "flex h-10 px-3.5 py-2",
            Boolean(icon) && "pl-10",
            error && "border-[#dc2626] focus-visible:outline-[#dc2626]",
            className,
          )}
          {...props}
        />
      </div>
    </Field>
  );
}
