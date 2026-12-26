"use client";

import { useEffect, useRef, useState } from "react";
import { getPerfTier, getTierProfile, onTierChange, type PerfTier } from "../lib/perf-tier";

/**
 * Adaptive ambient dot canvas scaled across 1GB–90GB RAM tiers:
 * - low: renders null (0 CPU / RAM / GPU cost, zero listeners, zero rAF)
 * - mid: capped at <= 90 dots, <= 30fps, DPR <= 1.5
 * - high: up to 260 dots, 60fps, DPR <= 2
 * Automatically pauses on document.hidden and cleans up all listeners/rAF on unmount.
 */
export function CosmicDotCanvas({
  count = 260,
  className,
}: {
  readonly count?: number;
  readonly className?: string;
}) {
  // Always start "low" so SSR and initial client render emit null (zero hydration mismatch).
  const [tier, setTier] = useState<PerfTier>("low");
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    setTier(getPerfTier());
    return onTierChange((nextTier) => setTier(nextTier));
  }, []);

  useEffect(() => {
    if (tier === "low") return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext("2d", { alpha: true });
    } catch {
      return;
    }
    if (!ctx) return;

    const profile = getTierProfile(tier);
    const dotCount = Math.max(0, Math.min(count, profile.maxDots));
    if (dotCount === 0) return;

    const frameIntervalMs = profile.fpsCap > 0 ? 1000 / profile.fpsCap : 33.3;

    // Flat typed arrays avoid per-frame object allocations and GC churn on low/mid devices.
    const px = new Float32Array(dotCount);
    const py = new Float32Array(dotCount);
    const vx = new Float32Array(dotCount);
    const vy = new Float32Array(dotCount);
    const rad = new Float32Array(dotCount);
    const alpha = new Float32Array(dotCount);

    let width = 1;
    let height = 1;
    let rafId = 0;
    let resizeRafId = 0;
    let lastDrawMs = 0;
    let disposed = false;

    const seedDots = () => {
      for (let i = 0; i < dotCount; i++) {
        px[i] = Math.random() * width;
        py[i] = Math.random() * height;
        const speed = 4 + Math.random() * 10;
        const angle = Math.random() * Math.PI * 2;
        vx[i] = Math.cos(angle) * speed;
        vy[i] = Math.sin(angle) * speed;
        rad[i] = 0.75 + Math.random() * 1.45;
        alpha[i] = 0.1 + Math.random() * 0.22;
      }
    };

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const nextW = Math.max(1, Math.floor(rect.width || window.innerWidth));
      const nextH = Math.max(1, Math.floor(rect.height || window.innerHeight));
      const dpr = Math.min(window.devicePixelRatio || 1, profile.maxDpr);
      width = nextW;
      height = nextH;
      canvas.width = Math.max(1, Math.floor(nextW * dpr));
      canvas.height = Math.max(1, Math.floor(nextH * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      seedDots();
    };

    const scheduleResize = () => {
      if (resizeRafId) return;
      resizeRafId = window.requestAnimationFrame(() => {
        resizeRafId = 0;
        if (!disposed) resize();
      });
    };

    const stopLoop = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const isLightTheme = () => document.documentElement.dataset.theme === "light";

    const tick = (nowMs: number) => {
      if (disposed || document.hidden) {
        rafId = 0;
        return;
      }

      if (lastDrawMs === 0 || nowMs - lastDrawMs >= frameIntervalMs) {
        const dtSec = lastDrawMs === 0 ? 0.016 : Math.min((nowMs - lastDrawMs) / 1000, 0.064);
        lastDrawMs = nowMs;

        ctx.clearRect(0, 0, width, height);
        const rgb = isLightTheme() ? "26, 45, 66" : "94, 234, 212";

        for (let i = 0; i < dotCount; i++) {
          let x = px[i]! + vx[i]! * dtSec;
          let y = py[i]! + vy[i]! * dtSec;
          if (x < -4) x = width + 4;
          else if (x > width + 4) x = -4;
          if (y < -4) y = height + 4;
          else if (y > height + 4) y = -4;
          px[i] = x;
          py[i] = y;

          ctx.fillStyle = `rgba(${rgb}, ${alpha[i]!})`;
          ctx.beginPath();
          ctx.arc(x, y, rad[i]!, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (disposed || document.hidden || rafId) return;
      lastDrawMs = 0;
      rafId = window.requestAnimationFrame(tick);
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        stopLoop();
      } else {
        startLoop();
      }
    };

    resize();
    startLoop();

    window.addEventListener("resize", scheduleResize, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      disposed = true;
      stopLoop();
      if (resizeRafId) {
        window.cancelAnimationFrame(resizeRafId);
        resizeRafId = 0;
      }
      window.removeEventListener("resize", scheduleResize);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [count, tier]);

  if (tier === "low") {
    return null;
  }

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={className}
      style={{
        display: "block",
        width: "100%",
        height: "100%",
        pointerEvents: "none",
      }}
    />
  );
}
