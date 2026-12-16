"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";
import { shouldSkipMotion } from "../lib/flip";

/**
 * Smooth GPU-composited route transition stage.
 * Uses WAAPI with transform+opacity only and clears transforms after completion
 * so fixed modals or sticky headers never get trapped in a temporary stacking context.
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
    if (!el || shouldSkipMotion() || typeof el.animate !== "function") return;

    const anim = el.animate(
      [
        { opacity: 0.42, transform: "translate3d(0, 8px, 0) scale(0.996)" },
        { opacity: 1, transform: "translate3d(0, 0, 0) scale(1)" },
      ],
      {
        duration: 210,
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
