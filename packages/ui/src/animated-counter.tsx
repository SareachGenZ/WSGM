"use client";

import { useEffect, useState } from "react";
import { cn } from "./utils.js";

export interface AnimatedCounterProps {
  readonly value: number;
  readonly durationMs?: number;
  readonly prefix?: string;
  readonly suffix?: string;
  readonly decimals?: number;
  readonly className?: string;
}

/**
 * Smooth numeric count-up display for non-monetary counts (respects `prefers-reduced-motion`).
 * Do NOT use for authoritative currency arithmetic — format decimal money strings with `MoneyDisplay`.
 */
export function AnimatedCounter({
  value,
  durationMs = 650,
  prefix = "",
  suffix = "",
  decimals = 0,
  className,
}: AnimatedCounterProps) {
  const [display, setDisplay] = useState(value);

  useEffect(() => {
    if (
      typeof window === "undefined" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      durationMs <= 0
    ) {
      setDisplay(value);
      return;
    }

    let rafId = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(value * eased);
      if (progress < 1) rafId = requestAnimationFrame(tick);
      else setDisplay(value);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [value, durationMs]);

  const formatted = display.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

  return (
    <span className={cn("tabular-nums", className)}>
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
}
