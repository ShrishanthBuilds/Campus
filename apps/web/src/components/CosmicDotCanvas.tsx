"use client";

import { useEffect, useRef, useState } from "react";
import { getPerfTier, onTierChange } from "../lib/perf-tier";

interface StreamDot {
  readonly baseX: number;
  readonly baseY: number;
  readonly depth: number;
  readonly phase: number;
  readonly orbitRadius: number;
  readonly speed: number;
  readonly alpha: number;
  readonly colorRgb: string;
}

const DOT_PALETTE = [
  "45, 212, 191", // Teal
  "56, 189, 248", // Sky Cyan
  "129, 140, 248", // Indigo
  "74, 222, 128", // Emerald
  "192, 132, 252", // Soft Violet
] as const;

/**
 * Persistent 2D-canvas colorful cosmic dot stream.
 * Dots drift from right to left (big on the right, small on the left)
 * with no cursor animation.
 */
export function CosmicDotCanvas({
  count = 260,
  className = "",
}: {
  readonly count?: number;
  readonly className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    const syncTier = () => setEnabled(getPerfTier() !== "low");
    syncTier();
    return onTierChange(syncTier);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let width = window.innerWidth || 1280;
    let height = window.innerHeight || 720;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth || 1280;
      height = window.innerHeight || 720;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    };
    resize();

    const dots: StreamDot[] = Array.from({ length: count }, (_, i) => {
      const depth = 0.35 + Math.random() * 0.65;
      return {
        baseX: Math.random(),
        baseY: Math.random(),
        depth,
        phase: Math.random() * Math.PI * 2,
        orbitRadius: 2.5 + Math.random() * 5.5,
        speed: (0.011 + Math.random() * 0.015) * depth,
        alpha: 0.32 + depth * 0.56,
        colorRgb: DOT_PALETTE[i % DOT_PALETTE.length]!,
      };
    });

    window.addEventListener("resize", resize);

    let rafId = 0;
    const start = performance.now();

    const render = (now: number) => {
      if (document.visibilityState !== "visible") {
        rafId = 0;
        return;
      }
      const elapsedSec = (now - start) * 0.001;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < dots.length; i += 1) {
        const d = dots[i]!;
        // Drift strictly from right to left
        const normX = (((d.baseX - elapsedSec * d.speed) % 1) + 1) % 1;
        const x = normX * width + Math.cos(elapsedSec * 0.85 + d.phase) * d.orbitRadius;
        const y = d.baseY * height + Math.sin(elapsedSec * 0.85 + d.phase) * d.orbitRadius;

        // Small dots on the left (normX -> 0), big dots on the right (normX -> 1)
        const radius = (0.75 + normX * 2.75) * (0.65 + d.depth * 0.5);

        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${d.colorRgb}, ${d.alpha.toFixed(2)})`;
        ctx.fill();
      }

      rafId = window.requestAnimationFrame(render);
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible" && rafId === 0) {
        rafId = window.requestAnimationFrame(render);
      } else if (document.visibilityState !== "visible" && rafId !== 0) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    if (document.visibilityState === "visible") {
      rafId = window.requestAnimationFrame(render);
    }

    return () => {
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [count, enabled]);

  if (!enabled) return null;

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
