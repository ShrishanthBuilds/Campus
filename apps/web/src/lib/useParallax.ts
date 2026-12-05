"use client";

import { useEffect, useRef } from "react";

/**
 * Sets `--sy` on the referenced element via one passive rAF-throttled scroll listener.
 * Automatically disabled on LOW tier, reduced motion, or hidden tabs.
 */
export function useParallax<T extends HTMLElement>() {
  const ref = useRef<T>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof window === "undefined") return;
    const root = document.documentElement;
    if (root.dataset.perf === "low" || root.dataset.motion === "reduce") return;

    let raf = 0;
    const update = () => {
      raf = 0;
      if (document.visibilityState !== "visible") return;
      el.style.setProperty("--sy", String(Math.min(window.scrollY, 320)));
    };
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(update);
    };

    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  return ref;
}
