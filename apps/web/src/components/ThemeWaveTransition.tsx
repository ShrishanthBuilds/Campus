"use client";

import { getTierProfile, isReducedMotion } from "../lib/perf-tier";

export interface ThemeWaveDetail {
  readonly theme: "dark" | "light";
  readonly x: number;
  readonly y: number;
}

let activeThemeAnim: Animation | null = null;

/**
 * Triggers an ultra-fast directional swipe-in View Transition (190ms)
 * on high-tier devices; switches theme instantaneously on low/mid tiers and
 * when reduced motion is enabled with zero lag.
 */
export function triggerThemeWaveTransition(
  nextTheme: "dark" | "light",
  _x: number,
  _y: number,
  onApply: () => void,
): void {
  if (typeof window === "undefined" || isReducedMotion() || !getTierProfile().allowWaves) {
    activeThemeAnim?.cancel();
    activeThemeAnim = null;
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

  activeThemeAnim?.cancel();
  activeThemeAnim = null;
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
          duration: 190,
          easing: "cubic-bezier(0.22, 1, 0.36, 1)",
          pseudoElement: "::view-transition-new(root)",
        },
      );
      activeThemeAnim = anim;

      const clear = () => {
        if (activeThemeAnim === anim) activeThemeAnim = null;
        delete root.dataset.themeTransition;
      };
      anim.onfinish = clear;
      anim.oncancel = clear;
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
