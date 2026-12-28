"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { shouldSkipMotion } from "../lib/flip";

const SPLASH_KEY = "campus_intro_seen";
const SKIP_SPLASH_PATHS = new Set(["/privacy", "/terms"]);

const SPARKLE_BURST = [
  { x: -205, y: -120, color: "#E85D2A", size: 8, delay: "1.30s", star: true },
  { x: 210, y: -115, color: "#1D56C4", size: 7, delay: "1.34s", star: false },
  { x: -220, y: 16, color: "#E6487E", size: 9, delay: "1.38s", star: false },
  { x: 224, y: 22, color: "#14804A", size: 8, delay: "1.32s", star: true },
  { x: -190, y: 145, color: "#EFA826", size: 8, delay: "1.40s", star: false },
  { x: 196, y: 140, color: "#E6487E", size: 9, delay: "1.36s", star: true },
  { x: -75, y: -205, color: "#1D56C4", size: 7, delay: "1.31s", star: false },
  { x: 82, y: -202, color: "#EFA826", size: 8, delay: "1.35s", star: true },
  { x: -72, y: 208, color: "#14804A", size: 7, delay: "1.39s", star: false },
  { x: 88, y: 204, color: "#E85D2A", size: 8, delay: "1.33s", star: false },
] as const;

/**
 * Full-screen 3.4-second silent entry splash animation for Campus,
 * natively rendered from the video reference (C -> A -> M -> P -> U -> S).
 */
export function SplashIntro() {
  const pathname = usePathname();
  const [visible, setVisible] = useState(false);
  const [fading, setFading] = useState(false);
  const fadeTimerRef = useRef<number | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const dismissTimerRef = useRef<number | null>(null);

  const clearTimers = useCallback(() => {
    if (fadeTimerRef.current !== null) {
      window.clearTimeout(fadeTimerRef.current);
      fadeTimerRef.current = null;
    }
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    if (dismissTimerRef.current !== null) {
      window.clearTimeout(dismissTimerRef.current);
      dismissTimerRef.current = null;
    }
  }, []);

  const dismiss = useCallback(() => {
    clearTimers();
    try {
      sessionStorage.setItem(SPLASH_KEY, "true");
    } catch {
      // Ignore storage access errors
    }
    setFading(true);
    dismissTimerRef.current = window.setTimeout(() => {
      dismissTimerRef.current = null;
      setVisible(false);
    }, 240);
  }, [clearTimers]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (pathname && SKIP_SPLASH_PATHS.has(pathname)) {
      return;
    }
    try {
      if (sessionStorage.getItem(SPLASH_KEY) === "true" || shouldSkipMotion()) {
        sessionStorage.setItem(SPLASH_KEY, "true");
        return;
      }
    } catch {
      // Ignore storage access errors
    }

    setVisible(true);

    fadeTimerRef.current = window.setTimeout(() => {
      fadeTimerRef.current = null;
      setFading(true);
    }, 1850);

    hideTimerRef.current = window.setTimeout(() => {
      hideTimerRef.current = null;
      try {
        sessionStorage.setItem(SPLASH_KEY, "true");
      } catch {
        // Ignore storage access errors
      }
      setVisible(false);
    }, 2200);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === " ") dismiss();
    };
    window.addEventListener("keydown", onKey);

    return () => {
      clearTimers();
      window.removeEventListener("keydown", onKey);
    };
  }, [clearTimers, dismiss, pathname]);

  if (!visible) return null;

  return (
    <div
      className={`sc-splash-overlay ${fading ? "is-fading" : ""}`}
      role="button"
      tabIndex={0}
      aria-label="Skip CampusArc intro animation"
      onClick={dismiss}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " " || e.key === "Escape") {
          e.preventDefault();
          dismiss();
        }
      }}
    >
      <div className="sc-splash-card-wrap">
        {SPARKLE_BURST.map((s, idx) => (
          <span
            key={idx}
            className={`sc-splash-sparkle ${s.star ? "sc-splash-sparkle--star" : ""}`}
            style={
              {
                "--sx": `${s.x}px`,
                "--sy": `${s.y}px`,
                "--sc": s.color,
                "--ss": `${s.size}px`,
                animationDelay: s.delay,
              } as React.CSSProperties
            }
          />
        ))}
        <div className="sc-splash-tile">
          <svg
            viewBox="0 0 240 240"
            className="sc-splash-svg"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            {/* 1. Outer emerald green "C" draws first */}
            <path
              className="sc-splash-c-arc"
              d="M 184 72 A 84 84 0 1 0 184 168"
              stroke="#14804A"
              strokeWidth="16"
              strokeLinecap="butt"
              pathLength={100}
            />
            <path
              className="sc-splash-c-serif"
              d="M 184 72 L 166 88 M 184 168 L 166 152"
              stroke="#14804A"
              strokeWidth="14"
              strokeLinecap="square"
            />

            {/* 2. "A" (Burnt Orange) */}
            <g className="sc-splash-letter sc-splash-letter--a">
              <path
                d="M 56 120 L 80 54 L 94 54 L 105 120 L 93 120 L 90 104 L 70 104 L 66 120 Z M 73 93 L 88 93 L 84 67 Z"
                fill="#E85D2A"
              />
            </g>

            {/* 3. "M" (Golden Yellow) */}
            <g className="sc-splash-letter sc-splash-letter--m">
              <path
                d="M 56 158 L 72 110 L 86 110 L 96 132 L 106 110 L 120 110 L 120 158 L 108 158 L 108 130 L 96 151 L 84 130 L 69 158 Z"
                fill="#EFA826"
              />
            </g>

            {/* 4. "P" (Warm Cream-Tan) */}
            <g className="sc-splash-letter sc-splash-letter--p">
              <path
                d="M 110 38 L 136 38 C 151 38 160 47 160 61 C 160 75 151 84 136 84 L 123 84 L 123 106 L 110 106 Z M 123 50 L 123 72 L 135 72 C 142 72 146 68 146 61 C 146 54 142 50 135 50 Z"
                fill="#E5D6B8"
              />
            </g>

            {/* 5. "U" (Cobalt Blue) */}
            <g className="sc-splash-letter sc-splash-letter--u">
              <path
                d="M 88 154 L 101 154 L 101 178 C 101 185 105 189 112 189 C 119 189 123 185 123 178 L 123 154 L 136 154 L 136 178 C 136 193 126 201 112 201 C 98 201 88 193 88 178 Z"
                fill="#1D56C4"
              />
            </g>

            {/* 6. "S" (Coral Pink) */}
            <g className="sc-splash-letter sc-splash-letter--s">
              <path
                d="M 142 152 C 142 143 150 137 161 137 C 169 137 175 140 179 145 L 169 153 C 167 150 164 149 160 149 C 156 149 154 150 154 152 C 154 154 157 155 163 156 C 173 158 181 162 181 171 C 181 180 172 186 160 186 C 150 186 143 182 139 176 L 149 168 C 152 172 156 174 161 174 C 165 174 168 172 168 170 C 168 168 165 167 158 166 C 149 164 142 160 142 152 Z"
                fill="#E6487E"
              />
            </g>
          </svg>
        </div>
      </div>
    </div>
  );
}
