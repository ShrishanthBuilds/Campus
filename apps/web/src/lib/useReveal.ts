"use client";

import { useEffect, useRef } from "react";

let sharedObserver: IntersectionObserver | null = null;

function getSharedRevealObserver(): IntersectionObserver | null {
  if (typeof window === "undefined" || typeof IntersectionObserver === "undefined") {
    return null;
  }
  if (!sharedObserver) {
    sharedObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-in");
            sharedObserver?.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.12, rootMargin: "0px 0px -8% 0px" },
    );
  }
  return sharedObserver;
}

function shouldSkipReveal(): boolean {
  if (typeof document === "undefined") return true;
  const root = document.documentElement;
  return root.dataset.perf === "low" || root.dataset.motion === "reduce";
}

export function observeRevealElement(el: Element | null): void {
  if (!el) return;
  if (shouldSkipReveal()) {
    el.classList.add("is-in");
    return;
  }
  const obs = getSharedRevealObserver();
  if (!obs) {
    el.classList.add("is-in");
    return;
  }
  obs.observe(el);
}

/**
 * Attach to a `.sc-reveal` element to reveal once via the shared IntersectionObserver.
 */
export function useReveal<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    observeRevealElement(el);
    return () => {
      sharedObserver?.unobserve(el);
    };
  }, []);
  return ref;
}

/**
 * Observe all `.sc-reveal` descendants inside a page/container using one shared observer.
 */
export function useContainerReveal(depKey?: unknown) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const targets = root.querySelectorAll(".sc-reveal");
    targets.forEach((node) => observeRevealElement(node));
    return () => {
      targets.forEach((node) => sharedObserver?.unobserve(node));
    };
  }, [depKey]);
  return ref;
}
