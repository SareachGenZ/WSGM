import { useLayoutEffect, useRef } from "react";

// Interpolate integer minor units so even very large USD values retain both cents.
export function StatValue({ value }: { value: string | number }) {
  const overlay = useRef<HTMLSpanElement>(null);
  const exact = String(value);

  useLayoutEffect(() => {
    const node = overlay.current;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (!node || motion.matches || !/^\d+(\.\d{2})?$/.test(exact)) return;
    const cents = exact.includes(".");
    const target = BigInt(exact.replace(".", ""));
    if (target === 0n) return;

    const start = performance.now();
    let frame = 0;
    const finish = () => {
      cancelAnimationFrame(frame);
      node.textContent = "";
    };
    const tick = (now: number) => {
      const progress = Math.max(0, now - start) / 900;
      if (progress >= 1) {
        finish();
        return;
      }
      const fraction = BigInt(Math.floor((1 - (1 - progress) ** 3) * 1000000));
      const units = (target * fraction) / 1000000n;
      node.textContent = cents
        ? `${units / 100n}.${String(units % 100n).padStart(2, "0")}`
        : String(units);
      frame = requestAnimationFrame(tick);
    };
    tick(start);
    motion.addEventListener("change", finish);
    return () => {
      motion.removeEventListener("change", finish);
      finish();
    };
  }, [exact]);

  return (
    <dd>
      <span ref={overlay} aria-hidden="true" className="stat-animation" />
      <span>{exact}</span>
    </dd>
  );
}
