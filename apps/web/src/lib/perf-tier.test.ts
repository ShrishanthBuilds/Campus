import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  canWebGL,
  getPerfPreference,
  getPerfTier,
  is3dEnabled,
  onTierChange,
  setPerfPreference,
  setPerfTier,
  setThemePreference,
} from "./perf-tier";

describe("perf-tier", () => {
  beforeEach(() => {
    window.localStorage.clear();
    delete document.documentElement.dataset.perf;
    delete document.documentElement.dataset.theme;
    process.env.NEXT_PUBLIC_ENABLE_3D = "true";
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("reads and persists perf tier and notifies subscribers", () => {
    const seen: string[] = [];
    const unsub = onTierChange((t) => seen.push(t));

    setPerfTier("mid");
    expect(getPerfTier()).toBe("mid");
    expect(getPerfPreference()).toBe("mid");
    expect(window.localStorage.getItem("sc_perf")).toBe("mid");

    setPerfPreference("auto");
    expect(getPerfPreference()).toBe("auto");
    expect(window.localStorage.getItem("sc_perf")).toBeNull();
    expect(seen).toContain("mid");

    unsub();
  });

  it("honors NEXT_PUBLIC_ENABLE_3D kill switch and fails closed on WebGL", () => {
    setPerfTier("high");
    expect(is3dEnabled()).toBe(true);

    process.env.NEXT_PUBLIC_ENABLE_3D = "false";
    expect(is3dEnabled()).toBe(false);
    expect(canWebGL()).toBe(false);

    process.env.NEXT_PUBLIC_ENABLE_3D = "true";
    // jsdom has no WebGL context unless mocked
    expect(canWebGL()).toBe(false);
  });

  it("updates dataset.theme via setThemePreference", () => {
    setThemePreference("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(window.localStorage.getItem("sc_theme")).toBe("dark");

    setThemePreference("auto");
    expect(window.localStorage.getItem("sc_theme")).toBeNull();
  });
});
