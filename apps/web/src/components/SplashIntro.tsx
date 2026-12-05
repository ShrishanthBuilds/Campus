"use client";

import { useEffect, useState } from "react";
import { getPerfTier } from "../lib/perf-tier";

export function SplashIntro() {
  const [visible, setVisible] = useState(false);
  const [fading, setFading] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (sessionStorage.getItem("sc_splash_seen")) return;
    sessionStorage.setItem("sc_splash_seen", "1");
    if (getPerfTier() === "low") return;
    setVisible(true);
    const fadeTimer = window.setTimeout(() => setFading(true), 900);
    const hideTimer = window.setTimeout(() => setVisible(false), 1280);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(hideTimer);
    };
  }, []);

  if (!visible) return null;

  return (
    <div className={`sc-splash-overlay ${fading ? "is-fading" : ""}`} aria-hidden="true">
      <div className="sc-splash-stage">
        <div className="sc-splash-ring" />
        <div className="sc-splash-logo">
          <svg
            width="48"
            height="48"
            viewBox="0 0 64 64"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <path
              className="sc-splash-svg-path"
              d="M27 20C27 16.5 23.5 14 19 14C14 14 11 17 11 21C11 29 27 28 27 37C27 42 23 45 18 45C13 45 10 42 10 38M52 21C50 16.5 46 14 41 14C34.5 14 31 19.5 31 29.5C31 39.5 34.5 45 41 45C46 45 50 42.5 52 38"
              stroke="#ffffff"
              strokeWidth="4.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
      </div>
      <div className="sc-splash-title">SmartCampus AI</div>
    </div>
  );
}
