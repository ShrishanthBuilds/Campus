"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";
import { getPerfTier, isReducedMotion } from "../lib/perf-tier";

/**
 * Adaptive GPU-composited route transition stage:
 * - low / reduced-motion: zero animation overhead (instant switch)
 * - mid: lightweight opacity crossfade (140ms)
 * - high: silky opacity + translate3d glide (175ms)
 * Uses fill: "none" so fixed modals or sticky headers never get trapped in a containing block.
 */
export function RouteTransitionStage({ children }: { readonly children: ReactNode }) {
  const pathname = usePathname();
  const containerRef = useRef<HTMLDivElement>(null);
  const firstRenderRef = useRef(true);

  useEffect(() => {
    if (firstRenderRef.current) {
      firstRenderRef.current = false;
      return;
    }

    const el = containerRef.current;
    if (!el || isReducedMotion() || typeof el.animate !== "function") return;

    const tier = getPerfTier();
    if (tier === "low") return;

    const keyframes: Keyframe[] =
      tier === "mid"
        ? [{ opacity: 0.78 }, { opacity: 1 }]
        : [
            { opacity: 0.55, transform: "translate3d(0, 6px, 0)" },
            { opacity: 1, transform: "translate3d(0, 0, 0)" },
          ];

    const anim = el.animate(keyframes, {
      duration: tier === "mid" ? 140 : 175,
      easing: "cubic-bezier(0.22, 1, 0.36, 1)",
      fill: "none",
    });

    return () => {
      anim.cancel();
    };
  }, [pathname]);

  return (
    <div ref={containerRef} className="app-main__inner" style={{ paddingBottom: "5.25rem" }}>
      {children}
    </div>
  );
}
