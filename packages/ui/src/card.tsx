import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "./utils.js";

export function Card({
  className,
  children,
  ...rest
}: HTMLAttributes<HTMLDivElement> & { readonly children: ReactNode }) {
  return (
    <div
      className={cn(
        "rounded-xl border border-[var(--border-subtle)] bg-[var(--surface)] p-6 shadow-[var(--card-shadow)]",
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  );
}

export function CardHeader({
  className,
  children,
}: {
  readonly className?: string;
  readonly children: ReactNode;
}) {
  return <div className={cn("mb-3 flex flex-col gap-1", className)}>{children}</div>;
}

export function CardTitle({
  className,
  children,
}: {
  readonly className?: string;
  readonly children: ReactNode;
}) {
  return <h2 className={cn("text-lg font-semibold tracking-tight", className)}>{children}</h2>;
}

export function CardDescription({
  className,
  children,
}: {
  readonly className?: string;
  readonly children: ReactNode;
}) {
  return <p className={cn("text-xs text-[var(--text-muted,#6b7280)]", className)}>{children}</p>;
}

export function CardContent({
  className,
  children,
}: {
  readonly className?: string;
  readonly children: ReactNode;
}) {
  return <div className={cn("text-sm", className)}>{children}</div>;
}

export function CardFooter({
  className,
  children,
}: {
  readonly className?: string;
  readonly children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "mt-4 flex items-center gap-2 border-t border-[var(--border-subtle,#e5e7eb)] pt-4",
        className,
      )}
    >
      {children}
    </div>
  );
}
