"use client";

import { useEffect, useRef } from "react";
import { expDecay } from "./motion-algorithms";

/**
 * Hardware-composited 3D pointer tilt hook:
 * - Caches element geometry via pointerenter + ResizeObserver (zero forced reflow during move)
 * - Smooths tilt angles & light coordinates with frame-rate-independent exponential decay
 */
export function useTilt<T extends HTMLElement>(max = 10) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const root = document.documentElement;
    if (root.dataset.perf === "low" || root.dataset.motion === "reduce") return;
    if (
      typeof window.matchMedia !== "function" ||
      !window.matchMedia("(hover: hover) and (pointer: fine)").matches
    ) {
      return;
    }

    let rectCache = el.getBoundingClientRect();
    let raf = 0;
    let lastMs = 0;
    let curRx = 0;
    let curRy = 0;
    let tgtRx = 0;
    let tgtRy = 0;
    let mxPct = 50;
    let myPct = 50;
    let active = false;

    const updateRect = () => {
      rectCache = el.getBoundingClientRect();
    };

    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(updateRect) : null;
    ro?.observe(el);

    const step = (now: number) => {
      const dt = lastMs ? (now - lastMs) / 1000 : 1 / 60;
      lastMs = now;

      const rate = active ? 24 : 16;
      curRx = expDecay(curRx, tgtRx, rate, dt);
      curRy = expDecay(curRy, tgtRy, rate, dt);

      const done = !active && Math.abs(curRx) < 0.04 && Math.abs(curRy) < 0.04;

      if (done) {
        raf = 0;
        lastMs = 0;
        el.style.transform = "";
        el.style.willChange = "";
        return;
      }

      el.style.transform =
        `perspective(900px) rotateX(${curRx.toFixed(2)}deg) ` +
        `rotateY(${curRy.toFixed(2)}deg) translateZ(0)`;
      el.style.setProperty("--mx", `${mxPct.toFixed(1)}%`);
      el.style.setProperty("--my", `${myPct.toFixed(1)}%`);
      raf = window.requestAnimationFrame(step);
    };

    const ensureLoop = () => {
      if (!raf) {
        el.style.willChange = "transform";
        raf = window.requestAnimationFrame(step);
      }
    };

    const onEnter = () => {
      updateRect();
      active = true;
    };

    let lastPointerMs = 0;

    const applyMoveCoords = (clientX: number, clientY: number) => {
      if (rectCache.width === 0 || rectCache.height === 0) {
        updateRect();
        if (rectCache.width === 0 || rectCache.height === 0) return;
      }
      const x = (clientX - rectCache.left) / rectCache.width - 0.5;
      const y = (clientY - rectCache.top) / rectCache.height - 0.5;
      active = true;
      tgtRx = -y * max;
      tgtRy = x * max;
      mxPct = Math.max(0, Math.min(100, (x + 0.5) * 100));
      myPct = Math.max(0, Math.min(100, (y + 0.5) * 100));
      ensureLoop();
    };

    const onPointerMove = (e: PointerEvent) => {
      lastPointerMs = performance.now();
      applyMoveCoords(e.clientX, e.clientY);
    };

    const onMouseMove = (e: MouseEvent) => {
      if (performance.now() - lastPointerMs < 80) return;
      applyMoveCoords(e.clientX, e.clientY);
    };

    const onLeave = () => {
      active = false;
      tgtRx = 0;
      tgtRy = 0;
      ensureLoop();
    };

    el.addEventListener("pointerenter", onEnter, { passive: true });
    el.addEventListener("mouseenter", onEnter, { passive: true });
    el.addEventListener("pointermove", onPointerMove, { passive: true });
    el.addEventListener("mousemove", onMouseMove, { passive: true });
    el.addEventListener("pointerleave", onLeave, { passive: true });
    el.addEventListener("mouseleave", onLeave, { passive: true });
    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      ro?.disconnect();
      el.style.transform = "";
      el.style.willChange = "";
      el.removeEventListener("pointerenter", onEnter);
      el.removeEventListener("mouseenter", onEnter);
      el.removeEventListener("pointermove", onPointerMove);
      el.removeEventListener("mousemove", onMouseMove);
      el.removeEventListener("pointerleave", onLeave);
      el.removeEventListener("mouseleave", onLeave);
    };
  }, [max]);
  return ref;
}
