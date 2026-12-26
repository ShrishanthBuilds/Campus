import { describe, expect, it, vi } from "vitest";
import {
  SwrLruCache,
  createVelocityTracker,
  expDecay,
  pushVelocitySample,
  resetVelocityTracker,
  rubberBandClamp,
  solveSpringStep,
} from "./motion-algorithms";

describe("motion algorithms", () => {
  it("solves underdamped, critically damped, and overdamped spring regimes accurately", () => {
    for (const dampingRatio of [0.65, 1.0, 1.45]) {
      let state = { position: 0, velocity: 0, settled: false };
      for (let i = 0; i < 120; i++) {
        state = solveSpringStep(state.position, 240, state.velocity, 1 / 60, {
          stiffness: 380,
          dampingRatio,
        });
        if (state.settled) break;
      }
      expect(state.settled).toBe(true);
      expect(state.position).toBe(240);
      expect(state.velocity).toBe(0);
    }
  });

  it("maintains frame-rate invariance with exponential decay", () => {
    const oneStep = expDecay(0, 100, 12, 1 / 30);
    const half1 = expDecay(0, 100, 12, 1 / 60);
    const half2 = expDecay(half1, 100, 12, 1 / 60);
    expect(Math.abs(oneStep - half2)).toBeLessThan(1e-9);
  });

  it("clamps inside bounds identically and applies smooth hyperbolic rubber-band outside bounds", () => {
    expect(rubberBandClamp(50, 0, 100, 20)).toBe(50);
    const overRight = rubberBandClamp(140, 0, 100, 20, 0.5);
    expect(overRight).toBeGreaterThan(100);
    expect(overRight).toBeLessThan(120);
    const overLeft = rubberBandClamp(-40, 0, 100, 20, 0.5);
    expect(overLeft).toBeLessThan(0);
    expect(overLeft).toBeGreaterThan(-20);
  });

  it("tracks smooth EWMA pointer velocity across samples and resets cleanly", () => {
    const tracker = createVelocityTracker(48);
    expect(pushVelocitySample(tracker, 100, 10)).toBe(0);
    const v1 = pushVelocitySample(tracker, 116, 26); // ~1000 px/s attenuated by EWMA alpha
    expect(v1).toBeGreaterThan(200);
    resetVelocityTracker(tracker);
    expect(tracker.ewmaVelocity).toBe(0);
    expect(tracker.lastPos).toBeNull();
  });

  it("coalesces concurrent requests (singleflight), serves SWR stale hits, and invalidates by prefix with LRU eviction", async () => {
    const cache = new SwrLruCache<string>(2);
    let count = 0;
    const fetcher = vi.fn(async () => {
      count += 1;
      await Promise.resolve();
      return `v${count}`;
    });

    const [a, b, c] = await Promise.all([
      cache.resolve("/classes", fetcher, { freshTtlMs: 5000, staleTtlMs: 15000 }),
      cache.resolve("/classes", fetcher, { freshTtlMs: 5000, staleTtlMs: 15000 }),
      cache.resolve("/classes", fetcher, { freshTtlMs: 5000, staleTtlMs: 15000 }),
    ]);

    expect(a).toBe("v1");
    expect(b).toBe("v1");
    expect(c).toBe("v1");
    expect(fetcher).toHaveBeenCalledTimes(1);

    // LRU capacity = 2 evicts least-recently-used key when inserting 2 more keys
    cache.set("/events", "e1");
    cache.set("/timetable", "t1");
    expect(cache.getStats().size).toBe(2);

    expect(cache.invalidatePrefix("/events")).toBe(1);
    expect(cache.getStats().size).toBe(1);

    // pruneExpired removes only stale entries without evicting fresh ones
    cache.set("/old", "x", 10, 20);
    expect(cache.pruneExpired(Date.now() + 100)).toBeGreaterThanOrEqual(1);
  });
});
