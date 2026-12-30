"use client";

import { useEffect } from "react";
import { takeLoginCelebration } from "@/lib/login-celebration";

const colors = ["#ed3481", "#fbbf24", "#f472b6", "#ff8fab", "#fbcfe8", "#be185d", "#fde68a"];

function burst(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const width = window.innerWidth;
  const height = window.innerHeight;
  const scale = Math.min(window.devicePixelRatio, 2);
  canvas.width = width * scale;
  canvas.height = height * scale;
  ctx.scale(scale, scale);

  const heart = new Path2D("M0 6 C-15 -4 -4 -10 0 -4 C4 -10 15 -4 0 6Z");
  const pieces = Array.from({ length: width < 640 ? 78 : 150 }, (_, i) => ({
    side: i % 2 ? 1 : -1,
    delay: Math.random() * 0.1 + (i % 2) * 0.08,
    speed: width * (0.18 + Math.random() * 0.92),
    lift: height * (0.7 + Math.random() * 0.94),
    spin: Math.random() * 12 - 6,
    size: 0.65 + Math.random() * 0.65,
    color: colors[i % colors.length] ?? "#ed3481",
    heart: i % 9 === 0,
  }));
  const start = performance.now();
  let frame = 0;
  const draw = (now: number) => {
    const elapsed = (now - start) / 1000;
    if (elapsed >= 2.5) {
      canvas.remove();
      return;
    }
    ctx.clearRect(0, 0, width, height);
    for (const piece of pieces) {
      const t = elapsed - piece.delay;
      if (t < 0) continue;
      const drift = (piece.speed * (1 - Math.exp(-1.8 * t))) / 1.8;
      const x = (piece.side === 1 ? 0 : width) + piece.side * drift;
      const y = height * 0.72 - piece.lift * t + height * 0.82 * t * t;
      if (y > height + 20) continue;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(piece.spin * t);
      ctx.scale(piece.size, piece.size * (piece.heart ? 1 : Math.cos(t * 10 + piece.spin)));
      ctx.globalAlpha = Math.min(1, (2.5 - elapsed) * 2);
      ctx.fillStyle = piece.color;
      if (piece.heart) ctx.fill(heart);
      else ctx.fillRect(-3, -6, 6, 12);
      ctx.restore();
    }
    frame = requestAnimationFrame(draw);
  };
  document.body.append(canvas);
  frame = requestAnimationFrame(draw);
  return () => {
    cancelAnimationFrame(frame);
    canvas.remove();
  };
}

export function LoginConfetti() {
  useEffect(() => {
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let stop: (() => void) | undefined;
    // Consume only after mount so Strict Mode's effect replay cannot lose the burst.
    const frame = requestAnimationFrame(() => {
      if (!takeLoginCelebration() || reduced.matches) return;
      const canvas = document.createElement("canvas");
      canvas.setAttribute("aria-hidden", "true");
      canvas.className = "pointer-events-none fixed inset-0 z-50 h-full w-full";
      stop = burst(canvas);
    });
    const cancel = () => {
      cancelAnimationFrame(frame);
      stop?.();
    };
    reduced.addEventListener("change", cancel);
    return () => {
      reduced.removeEventListener("change", cancel);
      cancel();
    };
  }, []);
  return null;
}
