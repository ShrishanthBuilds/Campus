"use client";

/**
 * GPU-composited micro-interaction helpers:
 * 1. FLIP (First -> Last -> Invert -> Play) WAAPI layout glide
 * 2. Delegated WAAPI pointer wave without CSS layout thrashing
 */

export function shouldSkipMotion(): boolean {
  if (typeof document === "undefined") return true;
  const root = document.documentElement;
  if (root.dataset.motion === "reduce" || root.dataset.perf === "low") return true;
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * Heavy multi-layer effects (cosmic particle canvas, full-screen theme wave,
 * and route transition animations) are gated exclusively to the "high" tier so
 * mid- and low-tier devices feel snappy and glitch-free.
 */
export function shouldSkipHeavyEffects(): boolean {
  if (shouldSkipMotion()) return true;
  if (typeof document === "undefined") return true;
  return document.documentElement.dataset.perf !== "high";
}

/**
 * Captures bounding rects of children keyed cleanly via `data-flip-key` before state update.
 */
export function snapshotFlipRects(container: Element | null): Map<string, DOMRect> {
  const rects = new Map<string, DOMRect>();
  if (!container || shouldSkipMotion()) return rects;
  const nodes = container.querySelectorAll<HTMLElement>("[data-flip-key]");
  for (const node of nodes) {
    const key = node.dataset.flipKey;
    if (key) {
      rects.set(key, node.getBoundingClientRect());
    }
  }
  return rects;
}

/**
 * Plays FLIP transform interpolation via WAAPI on children matching `snapshotFlipRects`.
 */
export function playFlipTransitions(
  container: Element | null,
  previousRects: Map<string, DOMRect>,
  durationMs = 240,
): void {
  if (!container || previousRects.size === 0 || shouldSkipMotion()) return;
  const nodes = container.querySelectorAll<HTMLElement>("[data-flip-key]");
  for (const node of nodes) {
    const key = node.dataset.flipKey;
    if (!key) continue;
    const prev = previousRects.get(key);
    if (!prev) continue;
    const next = node.getBoundingClientRect();
    const dx = prev.left - next.left;
    const dy = prev.top - next.top;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;

    if (typeof node.animate === "function") {
      node.animate(
        [
          { transform: `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)` },
          { transform: "translate3d(0, 0, 0)" },
        ],
        {
          duration: durationMs,
          easing: "cubic-bezier(0.22, 1, 0.36, 1)",
          fill: "none",
        },
      );
    }
  }
}

/**
 * Spawns a compositor-only WAAPI ripple from the exact pointer origin on interactive controls.
 */
export function spawnCompositorWave(target: HTMLElement, clientX: number, clientY: number): void {
  if (shouldSkipMotion() || typeof target.animate !== "function") return;
  const rect = target.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;

  const size = Math.hypot(rect.width, rect.height) * 2;
  const x = clientX > 0 ? clientX - rect.left : rect.width * 0.5;
  const y = clientY > 0 ? clientY - rect.top : rect.height * 0.5;

  const wave = document.createElement("span");
  wave.className = "sc-btn-wave";
  wave.setAttribute("aria-hidden", "true");
  wave.style.position = "absolute";
  wave.style.pointerEvents = "none";
  wave.style.zIndex = "0";
  wave.style.width = `${size}px`;
  wave.style.height = `${size}px`;
  wave.style.left = `${x}px`;
  wave.style.top = `${y}px`;
  target.appendChild(wave);

  const fallbackTimer = window.setTimeout(() => wave.remove(), 600);
  const cleanup = () => {
    window.clearTimeout(fallbackTimer);
    wave.remove();
  };

  const anim = wave.animate(
    [
      { transform: "translate(-50%, -50%) scale(0)", opacity: 0.72 },
      { transform: "translate(-50%, -50%) scale(1)", opacity: 0 },
    ],
    {
      duration: 460,
      easing: "cubic-bezier(0.22, 1, 0.36, 1)",
      fill: "forwards",
    },
  );
  anim.onfinish = cleanup;
  anim.oncancel = cleanup;
}
