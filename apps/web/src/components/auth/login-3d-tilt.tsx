"use client";

import { useRef, useState, type PointerEvent, type ReactNode } from "react";

export interface Login3DTiltProps {
  readonly children: ReactNode;
  readonly className?: string;
  readonly maxTilt?: number;
  readonly glare?: boolean;
}

/**
 * Lightweight pointer-reactive 3D perspective wrapper for the login experience.
 * Respects `prefers-reduced-motion` and never intercepts form or keyboard events.
 */
export function Login3DTilt({
  children,
  className = "",
  maxTilt = 6,
  glare = true,
}: Login3DTiltProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [transform, setTransform] = useState("rotateX(0deg) rotateY(0deg)");
  const [glarePos, setGlarePos] = useState({ x: 50, y: 50, visible: false });

  function prefersReducedMotion(): boolean {
    return (
      typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === "touch" || prefersReducedMotion()) return;
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const py = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
    const rotateY = (px - 0.5) * 2 * maxTilt;
    const rotateX = (0.5 - py) * 2 * maxTilt;
    setTransform(`rotateX(${rotateX.toFixed(2)}deg) rotateY(${rotateY.toFixed(2)}deg)`);
    if (glare) {
      setGlarePos({ x: px * 100, y: py * 100, visible: true });
    }
  }

  function handlePointerLeave() {
    setTransform("rotateX(0deg) rotateY(0deg)");
    if (glare) {
      setGlarePos((prev) => ({ ...prev, visible: false }));
    }
  }

  return (
    <div
      ref={containerRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={`[perspective:1200px] ${className}`}
    >
      <div
        className="relative h-full w-full transition-transform duration-200 ease-out [transform-style:preserve-3d] motion-reduce:transform-none motion-reduce:transition-none"
        style={{ transform }}
      >
        {children}
        {glare ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-[inherit] transition-opacity duration-200 motion-reduce:hidden"
            style={{
              opacity: glarePos.visible ? 1 : 0,
              background: `radial-gradient(circle at ${glarePos.x}% ${glarePos.y}%, rgba(255,255,255,0.28) 0%, rgba(255,255,255,0) 60%)`,
            }}
          />
        ) : null}
      </div>
    </div>
  );
}
