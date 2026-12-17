"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";
import { shouldSkipHeavyEffects } from "../lib/flip";

/**
 * Smooth GPU-composited route transition stage gated to high-tier devices (< 200ms).
 * Clears transforms after completion so fixed modals or sticky headers never get trapped.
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
    if (!el || shouldSkipHeavyEffects() || typeof el.animate !== "function") return;

    const anim = el.animate(
      [
        { opacity: 0.55, transform: "translate3d(0, 6px, 0)" },
        { opacity: 1, transform: "translate3d(0, 0, 0)" },
      ],
      {
        duration: 175,
        easing: "cubic-bezier(0.22, 1, 0.36, 1)",
        fill: "none",
      },
    );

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
