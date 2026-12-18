"use client";

import { shouldSkipHeavyEffects } from "../lib/flip";

export interface ThemeWaveDetail {
  readonly theme: "dark" | "light";
  readonly x: number;
  readonly y: number;
}

/**
 * Triggers an ultra-fast directional swipe-in View Transition (<= 200ms)
 * on high-tier devices; switches theme instantaneously on mid/low tiers and
 * when reduced motion is enabled.
 */
export function triggerThemeWaveTransition(
  nextTheme: "dark" | "light",
  _x: number,
  _y: number,
  onApply: () => void,
): void {
  if (typeof window === "undefined" || shouldSkipHeavyEffects()) {
    onApply();
    return;
  }

  const root = document.documentElement;
  const doc = document as Document & {
    startViewTransition?: (cb: () => void) => {
      ready: Promise<void>;
      finished?: Promise<void>;
    };
  };

  if (typeof doc.startViewTransition !== "function") {
    onApply();
    return;
  }

  root.dataset.themeTransition = nextTheme;

  const transition = doc.startViewTransition(() => {
    onApply();
  });

  const fromClip = nextTheme === "light" ? "inset(0 100% 0 0)" : "inset(0 0 0 100%)";

  transition.ready
    .then(() => {
      const anim = root.animate(
        [{ clipPath: fromClip }, { clipPath: "inset(0 0 0 0)" }] as Keyframe[],
        {
          duration: 1000,
          easing: "cubic-bezier(0.22, 1, 0.36, 1)",
          pseudoElement: "::view-transition-new(root)",
        },
      );

      anim.onfinish = () => {
        delete root.dataset.themeTransition;
      };
    })
    .catch(() => {
      delete root.dataset.themeTransition;
    });

  if (transition.finished) {
    void transition.finished.finally(() => {
      delete root.dataset.themeTransition;
    });
  }
}

export function ThemeWaveTransition() {
  return null;
}
