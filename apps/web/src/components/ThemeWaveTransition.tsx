"use client";

export interface ThemeWaveDetail {
  readonly theme: "dark" | "light";
  readonly x: number;
  readonly y: number;
}

/**
 * Triggers an ultra-fast, unmistakable directional swipe-in View Transition
 * (220ms) when switching between Dark Mode and Light Mode.
 * - Switching to Light Mode swipes cleanly in from left -> right.
 * - Switching to Dark Mode swipes cleanly in from right -> left.
 */
export function triggerThemeWaveTransition(
  nextTheme: "dark" | "light",
  _x: number,
  _y: number,
  onApply: () => void,
): void {
  if (typeof window === "undefined") {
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
        [
          { clipPath: fromClip },
          { clipPath: "inset(0 0 0 0)" },
        ] as Keyframe[],
        {
          duration: 220,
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
