import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  canWebGL,
  detectPerfTier,
  getPerfPreference,
  getPerfTier,
  getTierProfile,
  is3dEnabled,
  onTierChange,
  setPerfPreference,
  setPerfTier,
  setThemePreference,
} from "./perf-tier";
import { createSmartCampusQueryClient } from "./query-client";

function mockDeviceSpecs(specs: {
  deviceMemory?: number;
  hardwareConcurrency?: number;
  saveData?: boolean;
  reduceMotion?: boolean;
}) {
  Object.defineProperty(window.navigator, "deviceMemory", {
    configurable: true,
    value: specs.deviceMemory,
  });
  Object.defineProperty(window.navigator, "hardwareConcurrency", {
    configurable: true,
    value: specs.hardwareConcurrency,
  });
  Object.defineProperty(window.navigator, "connection", {
    configurable: true,
    value: specs.saveData === undefined ? undefined : { saveData: specs.saveData },
  });
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query.includes("prefers-reduced-motion") ? Boolean(specs.reduceMotion) : false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
}

describe("perf-tier", () => {
  beforeEach(() => {
    window.localStorage.clear();
    delete document.documentElement.dataset.perf;
    delete document.documentElement.dataset.theme;
    process.env.NEXT_PUBLIC_ENABLE_3D = "true";
    mockDeviceSpecs({ deviceMemory: 8, hardwareConcurrency: 8, saveData: false, reduceMotion: false });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("scales cleanly across 1GB to 90GB RAM devices and respects saveData/reduced-motion", () => {
    // 1GB & 1.5GB phones -> low
    mockDeviceSpecs({ deviceMemory: 1, hardwareConcurrency: 4 });
    expect(detectPerfTier()).toBe("low");
    mockDeviceSpecs({ deviceMemory: 1.5, hardwareConcurrency: 8 });
    expect(detectPerfTier()).toBe("low");
    // 2 cores -> low even with ample RAM
    mockDeviceSpecs({ deviceMemory: 8, hardwareConcurrency: 2 });
    expect(detectPerfTier()).toBe("low");
    // saveData / reduced motion -> low even on 90GB workstation
    mockDeviceSpecs({ deviceMemory: 90, hardwareConcurrency: 32, saveData: true });
    expect(detectPerfTier()).toBe("low");
    mockDeviceSpecs({ deviceMemory: 90, hardwareConcurrency: 32, reduceMotion: true });
    expect(detectPerfTier()).toBe("low");

    // 2GB–4GB RAM or <= 4 cores -> mid
    mockDeviceSpecs({ deviceMemory: 2, hardwareConcurrency: 4 });
    expect(detectPerfTier()).toBe("mid");
    mockDeviceSpecs({ deviceMemory: 4, hardwareConcurrency: 8 });
    expect(detectPerfTier()).toBe("mid");
    mockDeviceSpecs({ deviceMemory: 8, hardwareConcurrency: 4 });
    expect(detectPerfTier()).toBe("mid");

    // >= 6GB RAM and > 4 cores -> high
    mockDeviceSpecs({ deviceMemory: 6, hardwareConcurrency: 6 });
    expect(detectPerfTier()).toBe("high");
    mockDeviceSpecs({ deviceMemory: 16, hardwareConcurrency: 8 });
    expect(detectPerfTier()).toBe("high");
    mockDeviceSpecs({ deviceMemory: 90, hardwareConcurrency: 32 });
    expect(detectPerfTier()).toBe("high");
  });

  it("exposes bounded dot budgets and QueryClient cache times per tier", () => {
    const low = getTierProfile("low");
    const mid = getTierProfile("mid");
    const high = getTierProfile("high");

    expect(low.maxDots).toBe(0);
    expect(low.allowGlass).toBe(false);
    expect(low.allowWaves).toBe(false);

    expect(mid.maxDots).toBeGreaterThan(0);
    expect(mid.maxDots).toBeLessThanOrEqual(90);
    expect(mid.allowGlass).toBe(true);
    expect(mid.allowWaves).toBe(false);

    expect(high.maxDots).toBe(260);
    expect(high.allowGlass).toBe(true);
    expect(high.allowWaves).toBe(true);

    expect(low.queryGcTimeMs).toBeLessThan(mid.queryGcTimeMs);
    expect(mid.queryGcTimeMs).toBeLessThan(high.queryGcTimeMs);

    const lowClient = createSmartCampusQueryClient("low");
    const highClient = createSmartCampusQueryClient("high");
    expect(lowClient.getDefaultOptions().queries?.gcTime).toBe(low.queryGcTimeMs);
    expect(highClient.getDefaultOptions().queries?.gcTime).toBe(high.queryGcTimeMs);
    expect(lowClient.getDefaultOptions().queries?.refetchOnWindowFocus).toBe(false);
    expect(highClient.getDefaultOptions().queries?.refetchOnWindowFocus).toBe(false);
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
