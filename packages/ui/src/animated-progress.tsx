import { cn } from "./utils.js";

export type ProgressVariant = "rose" | "emerald" | "amber" | "info" | "violet";

const BAR_CLASSES: Readonly<Record<ProgressVariant, string>> = {
  rose: "bg-gradient-to-r from-[#be185d] to-[#cc1967]",
  emerald: "bg-[#10b981]",
  amber: "bg-[#f59e0b]",
  info: "bg-[#3b82f6]",
  violet: "bg-[#8b5cf6]",
};

const STROKE_COLORS: Readonly<Record<ProgressVariant, string>> = {
  rose: "#cc1967",
  emerald: "#10b981",
  amber: "#f59e0b",
  info: "#3b82f6",
  violet: "#8b5cf6",
};

export interface AnimatedProgressProps {
  readonly value: number;
  readonly max?: number;
  readonly label?: string;
  readonly showValue?: boolean;
  readonly variant?: ProgressVariant;
  readonly size?: "sm" | "md" | "lg";
  readonly className?: string;
}

export function AnimatedProgress({
  value,
  max = 100,
  label,
  showValue = false,
  variant = "rose",
  size = "md",
  className,
}: AnimatedProgressProps) {
  const safeMax = max > 0 ? max : 100;
  const pct = Math.min(100, Math.max(0, (value / safeMax) * 100));
  const heights = { sm: "h-1.5", md: "h-2.5", lg: "h-3.5" };

  return (
    <div className={cn("w-full", className)}>
      {label || showValue ? (
        <div className="mb-1.5 flex items-center justify-between text-xs">
          {label ? (
            <span className="font-medium text-[var(--foreground,#111827)]">{label}</span>
          ) : (
            <span />
          )}
          {showValue ? (
            <span className="font-semibold text-[var(--text-muted,#6b7280)] tabular-nums">
              {Math.round(pct)}%
            </span>
          ) : null}
        </div>
      ) : null}
      <div
        role="progressbar"
        aria-label={label ?? "Progress"}
        aria-valuemin={0}
        aria-valuemax={safeMax}
        aria-valuenow={Math.min(safeMax, Math.max(0, value))}
        className={cn(
          "w-full overflow-hidden rounded-full bg-[var(--surface-muted,#f3f4f6)]",
          heights[size],
        )}
      >
        <div
          className={cn(
            "h-full rounded-full transition-[width] duration-500 ease-out motion-reduce:transition-none",
            BAR_CLASSES[variant],
          )}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export interface CircularProgressProps {
  readonly value: number;
  readonly max?: number;
  readonly size?: number;
  readonly strokeWidth?: number;
  readonly variant?: ProgressVariant;
  readonly label?: string;
  readonly className?: string;
}

export function CircularProgress({
  value,
  max = 100,
  size = 80,
  strokeWidth = 8,
  variant = "rose",
  label,
  className,
}: CircularProgressProps) {
  const safeMax = max > 0 ? max : 100;
  const pct = Math.min(100, Math.max(0, (value / safeMax) * 100));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - pct / 100);

  return (
    <div
      role="progressbar"
      aria-label={label ?? "Progress"}
      aria-valuemin={0}
      aria-valuemax={safeMax}
      aria-valuenow={Math.min(safeMax, Math.max(0, value))}
      className={cn("relative inline-flex items-center justify-center", className)}
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--border-subtle, #e5e7eb)"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={STROKE_COLORS[variant]}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="transition-[stroke-dashoffset] duration-500 ease-out motion-reduce:transition-none"
        />
      </svg>
      <span className="absolute text-xs font-bold text-[var(--foreground,#111827)] tabular-nums">
        {Math.round(pct)}%
      </span>
    </div>
  );
}
