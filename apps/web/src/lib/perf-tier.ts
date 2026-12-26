export type PerfTier = "low" | "mid" | "high";
export type PerfPreference = "auto" | PerfTier;
export type ThemePreference = "auto" | "light" | "dark";

const PERF_STORAGE_KEY = "sc_perf";
const THEME_STORAGE_KEY = "sc_theme";
const PERF_CHANGE_EVENT = "sc-perf-change";
const THEME_CHANGE_EVENT = "sc-theme-change";

export function is3dEnabled(): boolean {
  return process.env.NEXT_PUBLIC_ENABLE_3D !== "false";
}

export function isReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export interface PerfTierProfile {
  readonly tier: PerfTier;
  readonly maxDots: number;
  readonly maxDpr: number;
  readonly fpsCap: number;
  readonly allowGlass: boolean;
  readonly allowWaves: boolean;
  readonly allowHeavyEffects: boolean;
  readonly queryStaleTimeMs: number;
  readonly queryGcTimeMs: number;
  readonly refetchOnWindowFocus: boolean;
}

const TIER_PROFILES: Record<PerfTier, PerfTierProfile> = {
  low: {
    tier: "low",
    maxDots: 0,
    maxDpr: 1,
    fpsCap: 0,
    allowGlass: false,
    allowWaves: false,
    allowHeavyEffects: false,
    queryStaleTimeMs: 10_000,
    queryGcTimeMs: 60_000,
    refetchOnWindowFocus: false,
  },
  mid: {
    tier: "mid",
    maxDots: 90,
    maxDpr: 1.5,
    fpsCap: 30,
    allowGlass: true,
    allowWaves: false,
    allowHeavyEffects: false,
    queryStaleTimeMs: 30_000,
    queryGcTimeMs: 3 * 60_000,
    refetchOnWindowFocus: false,
  },
  high: {
    tier: "high",
    maxDots: 260,
    maxDpr: 2,
    fpsCap: 60,
    allowGlass: true,
    allowWaves: true,
    allowHeavyEffects: true,
    queryStaleTimeMs: 60_000,
    queryGcTimeMs: 10 * 60_000,
    refetchOnWindowFocus: false,
  },
};

export function detectHardwareTier(): PerfTier {
  if (typeof window === "undefined") return "mid";
  const nav = navigator as Navigator & {
    deviceMemory?: number;
    connection?: { saveData?: boolean };
  };
  const mem =
    typeof nav.deviceMemory === "number" && Number.isFinite(nav.deviceMemory) && nav.deviceMemory > 0
      ? nav.deviceMemory
      : 4;
  const cores =
    typeof nav.hardwareConcurrency === "number" &&
    Number.isFinite(nav.hardwareConcurrency) &&
    nav.hardwareConcurrency > 0
      ? nav.hardwareConcurrency
      : 4;
  const saveData = Boolean(nav.connection?.saveData);
  const reduce = isReducedMotion();

  if (reduce || saveData || mem <= 1.5 || cores <= 2) return "low";
  if (mem <= 4 || cores <= 4) return "mid";
  if (mem >= 6 && cores > 4) return "high";
  return "mid";
}

export const detectPerfTier = detectHardwareTier;

export function getTierProfile(tier: PerfTier = getPerfTier()): PerfTierProfile {
  return TIER_PROFILES[tier];
}

export function getPerfTier(): PerfTier {
  if (typeof document === "undefined") return "mid";
  if (isReducedMotion()) return "low";
  const raw = document.documentElement.dataset.perf;
  if (raw === "low" || raw === "mid" || raw === "high") return raw;
  return detectPerfTier();
}

export function getPerfPreference(): PerfPreference {
  if (typeof window === "undefined") return "auto";
  try {
    const saved = window.localStorage.getItem(PERF_STORAGE_KEY);
    if (saved === "low" || saved === "mid" || saved === "high") return saved;
  } catch {
    // Ignore storage access errors
  }
  return "auto";
}

export function setPerfTier(t: PerfTier): void {
  if (typeof document === "undefined") return;
  const effective: PerfTier = isReducedMotion() ? "low" : t;
  document.documentElement.dataset.perf = effective;
  document.documentElement.dataset.motion = isReducedMotion() ? "reduce" : "full";
  try {
    window.localStorage.setItem(PERF_STORAGE_KEY, t);
  } catch {
    // Ignore storage access errors
  }
  window.dispatchEvent(new CustomEvent<PerfTier>(PERF_CHANGE_EVENT, { detail: effective }));
}

export function setPerfPreference(pref: PerfPreference): void {
  if (typeof document === "undefined") return;
  if (pref === "auto") {
    try {
      window.localStorage.removeItem(PERF_STORAGE_KEY);
    } catch {
      // Ignore storage access errors
    }
    const effective = detectHardwareTier();
    document.documentElement.dataset.perf = effective;
    document.documentElement.dataset.motion = isReducedMotion() ? "reduce" : "full";
    window.dispatchEvent(new CustomEvent<PerfTier>(PERF_CHANGE_EVENT, { detail: effective }));
    return;
  }
  setPerfTier(pref);
}

export function onTierChange(cb: (tier: PerfTier) => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const onEvent = () => cb(getPerfTier());
  window.addEventListener(PERF_CHANGE_EVENT, onEvent);
  const mql =
    typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)")
      : null;
  mql?.addEventListener?.("change", onEvent);
  return () => {
    window.removeEventListener(PERF_CHANGE_EVENT, onEvent);
    mql?.removeEventListener?.("change", onEvent);
  };
}

export function canWebGL(): boolean {
  if (typeof document === "undefined") return false;
  if (!is3dEnabled()) return false;
  if (getPerfTier() !== "high") return false;

  try {
    const canvas = document.createElement("canvas");
    const opts = { failIfMajorPerformanceCaveat: true };
    const gl =
      (canvas.getContext("webgl2", opts) as WebGLRenderingContext | null) ??
      (canvas.getContext("webgl", opts) as WebGLRenderingContext | null);
    if (!gl) return false;
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return true;
  } catch {
    return false;
  }
}

export function getThemePreference(): ThemePreference {
  return "dark";
}

export function resolveSystemTheme(): "light" | "dark" {
  return "dark";
}

export function setThemePreference(pref: ThemePreference): void {
  if (typeof document === "undefined") return;
  try {
    if (pref === "auto") {
      window.localStorage.removeItem(THEME_STORAGE_KEY);
    } else {
      window.localStorage.setItem(THEME_STORAGE_KEY, pref);
    }
  } catch {
    // Ignore storage access errors
  }
  const resolved = pref === "auto" ? resolveSystemTheme() : pref;
  document.documentElement.dataset.theme = resolved;
  window.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT, { detail: resolved }));
}
