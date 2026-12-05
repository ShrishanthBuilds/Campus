"use client";

import { useEffect, useState } from "react";

/**
 * Animate numeric KPI counters over `durationMs` (default 700ms) using rAF.
 * Returns the final `target` immediately on LOW tier or reduced-motion.
 */
export function useCountUp(target: number, durationMs = 700): number {
  const [value, setValue] = useState<number>(target);

  useEffect(() => {
    if (typeof document === "undefined") {
      setValue(target);
      return;
    }
    const root = document.documentElement;
    if (root.dataset.perf === "low" || root.dataset.motion === "reduce" || target <= 0) {
      setValue(target);
      return;
    }

    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / durationMs);
      const eased = 1 - (1 - progress) ** 3;
      setValue(Math.round(target * eased));
      if (progress < 1) {
        raf = requestAnimationFrame(tick);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, durationMs]);

  return value;
}
