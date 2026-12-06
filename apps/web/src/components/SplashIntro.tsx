"use client";

import { useEffect, useState } from "react";
import { getPerfTier } from "../lib/perf-tier";

export function SplashIntro() {
  const [visible, setVisible] = useState(false);
  const [fading, setFading] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!visible && sessionStorage.getItem("sc_splash_seen")) return;
    if (getPerfTier() === "low") return;
    setVisible(true);
    const fadeTimer = window.setTimeout(() => setFading(true), 900);
    const hideTimer = window.setTimeout(() => {
      sessionStorage.setItem("sc_splash_seen", "1");
      setVisible(false);
    }, 1280);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(hideTimer);
    };
  }, [visible]);

  if (!visible) return null;

  return (
    <div className={`sc-splash-overlay ${fading ? "is-fading" : ""}`} aria-hidden="true">
      <div className="sc-splash-stage">
        <div className="sc-splash-ring" />
        <div className="sc-splash-logo">
          <img
            src="/images/logo-mark.png"
            alt="SmartCampus AI logo"
            width={56}
            height={56}
            style={{ objectFit: "contain" }}
          />
        </div>
      </div>
      <div className="sc-splash-title">SmartCampus AI</div>
    </div>
  );
}
