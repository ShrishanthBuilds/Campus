"use client";

import { useEffect, useState } from "react";
import { getPerfTier, onTierChange, type PerfTier } from "../lib/perf-tier";

/**
 * Background canvas host gated to the "high" performance tier so mid/low devices
 * stay completely lag-free while rendering the user's studio wallpaper images cleanly.
 */
export function CosmicDotCanvas({
  className,
}: {
  readonly count?: number;
  readonly className?: string;
}) {
  const [tier, setTier] = useState<PerfTier>("low");

  useEffect(() => {
    setTier(getPerfTier());
    return onTierChange((nextTier) => setTier(nextTier));
  }, []);

  if (tier !== "high") {
    return null;
  }

  return (
    <div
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
