"use client";

import { useEffect, useRef, useState } from "react";
import { expDecay } from "./motion-algorithms";

/**
 * Smooth frame-rate-independent numeric counter powered by exponential decay.
 * Snaps immediately to `target` when reduced motion is active.
 */
export function useCountUp(target: number, durationMs = 700): number {
  const [value, setValue] = useState<number>(target);
  const currentRef = useRef<number>(target);

  useEffect(() => {
    if (typeof document === "undefined") {
      currentRef.current = target;
      setValue(target);
      return;
    }
    const root = document.documentElement;
    if (root.dataset.motion === "reduce" || target <= 0) {
      currentRef.current = target;
      setValue(target);
      return;
    }

    let raf = 0;
    let lastMs = 0;
    // Calibrate decay rate from durationMs (~98% settled by durationMs)
    const decayRate = Math.max(4, (4.2 * 1000) / Math.max(150, durationMs));
    currentRef.current = Math.min(currentRef.current, target * 0.25);

    const tick = (now: number) => {
      const dt = lastMs ? (now - lastMs) / 1000 : 1 / 60;
      lastMs = now;
      const next = expDecay(currentRef.current, target, decayRate, dt);
      currentRef.current = next;

      if (Math.abs(target - next) < 0.4) {
        currentRef.current = target;
        setValue(target);
        return;
      }

      setValue(Math.round(next));
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, durationMs]);

  return value;
}
