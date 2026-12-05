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

export function detectHardwareTier(): PerfTier {
  if (typeof window === "undefined") return "mid";
  const nav = navigator as Navigator & {
    deviceMemory?: number;
    connection?: { saveData?: boolean };
  };
  const mem = nav.deviceMemory ?? 4;
  const cores = nav.hardwareConcurrency ?? 4;
  const saveData = Boolean(nav.connection?.saveData);
  const reduce = isReducedMotion();

  if (reduce || saveData || mem <= 1 || cores <= 2) return "low";
  if (mem <= 2 || cores === 3) return "mid";
  return "high";
}

export function getPerfTier(): PerfTier {
  if (typeof document === "undefined") return "mid";
  if (isReducedMotion()) return "low";
  const raw = document.documentElement.dataset.perf;
  if (raw === "low" || raw === "mid" || raw === "high") return raw;
  return detectHardwareTier();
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
  if (typeof window === "undefined") return "auto";
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    // Ignore storage access errors
  }
  return "auto";
}

export function resolveSystemTheme(): "light" | "dark" {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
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
