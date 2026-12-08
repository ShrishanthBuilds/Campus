"use client";

import { useEffect, useRef } from "react";

export interface ThemeWaveDetail {
  readonly theme: "dark" | "light";
  readonly x: number;
  readonly y: number;
}

/**
 * Triggers a smooth single-circle theme transition originating from (x, y)
 * with a live sinusoidal waveform border.
 */
export function triggerThemeWaveTransition(
  nextTheme: "dark" | "light",
  x: number,
  y: number,
  onApply: () => void,
): void {
  if (typeof window === "undefined") {
    onApply();
    return;
  }

  const dispatchWave = () => {
    window.dispatchEvent(
      new CustomEvent<ThemeWaveDetail>("sc-theme-wave", {
        detail: { theme: nextTheme, x, y },
      }),
    );
  };

  const doc = document as Document & {
    startViewTransition?: (cb: () => void) => {
      ready: Promise<void>;
    };
  };

  if (typeof doc.startViewTransition !== "function") {
    onApply();
    dispatchWave();
    return;
  }

  const maxRadius = Math.hypot(
    Math.max(x, window.innerWidth - x),
    Math.max(y, window.innerHeight - y),
  );

  const transition = doc.startViewTransition(() => {
    onApply();
  });

  transition.ready
    .then(() => {
      document.documentElement.animate(
        {
          clipPath: [
            `circle(0px at ${x}px ${y}px)`,
            `circle(${maxRadius}px at ${x}px ${y}px)`,
          ],
        },
        {
          duration: 1450,
          easing: "cubic-bezier(0.25, 1, 0.5, 1)",
          pseudoElement: "::view-transition-new(root)",
        },
      );
      dispatchWave();
    })
    .catch(() => {
      dispatchWave();
    });
}

/**
 * Full-screen pointer-events-none Top-Layer canvas that renders ONE single
 * expanding circle whose border oscillates as a continuous X/Y sound-wave
 * (waveform border) as the theme converts.
 */
export function ThemeWaveTransition() {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const host = hostRef.current as (HTMLDivElement & {
      showPopover?: () => void;
      hidePopover?: () => void;
    }) | null;
    const canvas = canvasRef.current;
    if (!host || !canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;

    const closePopover = () => {
      try {
        if (host.matches(":popover-open")) {
          host.hidePopover?.();
        }
      } catch {
        // Ignore if popover API is unsupported
      }
    };

    const handleWave = (event: Event) => {
      const detail = (event as CustomEvent<ThemeWaveDetail>).detail;
      if (!detail) return;

      closePopover();
      try {
        host.showPopover?.();
      } catch {
        // Ignore if popover API is unsupported
      }

      const width = window.innerWidth || 1280;
      const height = window.innerHeight || 720;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;

      const originX = detail.x;
      const originY = detail.y;
      const maxR = Math.hypot(
        Math.max(originX, width - originX),
        Math.max(originY, height - originY),
      );
      const isToLight = detail.theme === "light";

      const durationMs = 1450;
      const start = performance.now();

      if (rafId) {
        window.cancelAnimationFrame(rafId);
      }

      const render = (now: number) => {
        const elapsed = now - start;
        const t = Math.min(1, elapsed / durationMs);
        // Smooth quartic ease-out matching cubic-bezier(0.25, 1, 0.5, 1)
        const eased = 1 - Math.pow(1 - t, 4);
        const baseR = eased * maxR;

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, width, height);

        if (t < 1 && baseR > 1) {
          const phase = elapsed * 0.01;
          // Sound-wave amplitude scales smoothly with circle radius, tapering cleanly
          const ampEnvelope = Math.sin(t * Math.PI) * Math.min(16, 4 + baseR * 0.03);
          const segments = 360;

          ctx.save();
          ctx.lineJoin = "round";
          ctx.lineCap = "round";
          ctx.beginPath();
          for (let i = 0; i <= segments; i += 1) {
            const theta = (i / segments) * Math.PI * 2;
            const waveOffset =
              Math.sin(theta * 14 + phase) * ampEnvelope * 0.65 +
              Math.cos(theta * 23 - phase * 1.35) * ampEnvelope * 0.35;
            const r = Math.max(1, baseR + waveOffset);
            const px = originX + Math.cos(theta) * r;
            const py = originY + Math.sin(theta) * r;
            if (i === 0) {
              ctx.moveTo(px, py);
            } else {
              ctx.lineTo(px, py);
            }
          }
          ctx.closePath();

          // Soft ambient glow along the single waveform circle border
          ctx.shadowColor = isToLight
            ? "rgba(184, 132, 92, 0.65)"
            : "rgba(0, 229, 61, 0.75)";
          ctx.shadowBlur = 14;
          ctx.strokeStyle = isToLight
            ? `rgba(255, 250, 240, ${(0.95 * (1 - t * 0.25)).toFixed(3)})`
            : `rgba(0, 229, 61, ${(0.9 * (1 - t * 0.25)).toFixed(3)})`;
          ctx.lineWidth = 3;
          ctx.stroke();

          // Crisp inner highlight on the same single waveform border
          ctx.shadowBlur = 0;
          ctx.strokeStyle = isToLight
            ? `rgba(184, 132, 92, ${(0.75 * (1 - t * 0.25)).toFixed(3)})`
            : `rgba(234, 227, 210, ${(0.8 * (1 - t * 0.25)).toFixed(3)})`;
          ctx.lineWidth = 1.4;
          ctx.stroke();
          ctx.restore();

          rafId = window.requestAnimationFrame(render);
        } else {
          ctx.clearRect(0, 0, width, height);
          closePopover();
          rafId = 0;
        }
      };

      rafId = window.requestAnimationFrame(render);
    };

    window.addEventListener("sc-theme-wave", handleWave);
    return () => {
      window.removeEventListener("sc-theme-wave", handleWave);
      closePopover();
      if (rafId) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, []);

  return (
    <div
      ref={hostRef}
      popover="manual"
      aria-hidden="true"
      style={{
        position: "fixed",
        inset: 0,
        width: "100vw",
        height: "100vh",
        margin: 0,
        padding: 0,
        border: "none",
        background: "transparent",
        overflow: "hidden",
        pointerEvents: "none",
        zIndex: 9999,
      }}
    >
      <canvas
        ref={canvasRef}
        style={{
          display: "block",
          width: "100%",
          height: "100%",
          pointerEvents: "none",
        }}
      />
    </div>
  );
}
