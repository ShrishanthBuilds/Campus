"use client";

import { useEffect, useState } from "react";

const SPLASH_KEY = "campus_intro_seen";

/**
 * 2.5-second silent Campus brand overlay on site entry / sign-in.
 */
export function SplashIntro() {
  const [visible, setVisible] = useState(false);
  const [fading, setFading] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      if (sessionStorage.getItem(SPLASH_KEY) === "true") return;
    } catch {
      // Ignore storage access errors
    }

    setVisible(true);

    const fadeTimer = window.setTimeout(() => {
      setFading(true);
    }, 2200);

    const hideTimer = window.setTimeout(() => {
      try {
        sessionStorage.setItem(SPLASH_KEY, "true");
      } catch {
        // Ignore storage access errors
      }
      setVisible(false);
    }, 2600);

    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(hideTimer);
    };
  }, []);

  if (!visible) return null;

  return (
    <div className={`sc-splash-overlay ${fading ? "is-fading" : ""}`} aria-hidden="true">
      <div className="sc-splash-ambient" />
      <div className="sc-splash-lockup">
        <div className="sc-splash-emblem">
          <div className="sc-splash-orbit sc-splash-orbit--one" />
          <div className="sc-splash-logo-core">
            <img
              src="/images/logo-mark.png"
              alt="Campus"
              width={96}
              height={96}
              style={{ objectFit: "cover", borderRadius: "24px" }}
            />
          </div>
        </div>
        <div className="sc-splash-wordmark-wrap">
          <div className="sc-splash-wordmark">Campus</div>
          <div className="sc-splash-subtitle">AI-POWERED COLLABORATION</div>
        </div>
      </div>
    </div>
  );
}
