import type { TextareaHTMLAttributes } from "react";
import { Field, fieldClass, fieldId } from "./input.js";
import { cn } from "./utils.js";

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  readonly label?: string;
  readonly error?: string;
  readonly hint?: string;
  readonly containerClassName?: string;
}

export function Textarea({
  className,
  containerClassName,
  label,
  error,
  hint,
  id,
  ...props
}: TextareaProps) {
  const textareaId = fieldId(id, label);
  const describedBy =
    textareaId && error
      ? `${textareaId}-error`
      : textareaId && hint
        ? `${textareaId}-hint`
        : undefined;

  return (
    <Field id={textareaId} label={label} error={error} hint={hint} className={containerClassName}>
      <textarea
        id={textareaId}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={cn(
          fieldClass,
          "min-h-24 resize-y px-3.5 py-2.5",
          error && "border-[#dc2626] focus-visible:outline-[#dc2626]",
          className,
        )}
        {...props}
      />
    </Field>
  );
}
