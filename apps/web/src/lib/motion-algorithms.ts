/**
 * Core motion-physics & UI-data-structure algorithms:
 * 1. Exact closed-form analytical Damped Harmonic Oscillator (Spring Solver).
 * 2. Frame-rate-independent Exponential Decay smoothing.
 * 3. Hyperbolic Rubber-Band boundary constraint.
 * 4. Continuous-time EWMA Pointer Velocity Estimator.
 * 5. O(1) Doubly-Linked-List / Map LRU + Singleflight Coalescing + Prefix-Invalidated SWR Cache.
 */

export interface SpringConfig {
  /** Spring stiffness coefficient (k). Higher = faster response. Default: 380 */
  readonly stiffness: number;
  /** Damping ratio (zeta): <1 underdamped bounce, =1 critical, >1 overdamped. Default: 0.84 */
  readonly dampingRatio: number;
  /** Effective mass (m). Default: 1 */
  readonly mass?: number;
  /** Position settle threshold in target units. Default: 0.05 */
  readonly restDelta?: number;
  /** Velocity settle threshold in units/sec. Default: 0.5 */
  readonly restSpeed?: number;
}

export interface SpringState {
  readonly position: number;
  readonly velocity: number;
  readonly settled: boolean;
}

export const DEFAULT_SPRING_CONFIG: Required<SpringConfig> = {
  stiffness: 380,
  dampingRatio: 0.84,
  mass: 1,
  restDelta: 0.05,
  restSpeed: 0.5,
};

/**
 * Exact closed-form analytical solution to:
 *   m * x''(t) + c * x'(t) + k * (x(t) - target) = 0
 * Eliminates numerical Euler integration instability and frame-rate dependence.
 */
export function solveSpringStep(
  current: number,
  target: number,
  velocity: number,
  dtSeconds: number,
  config: Partial<SpringConfig> = {},
): SpringState {
  const { stiffness, dampingRatio, mass, restDelta, restSpeed } = {
    ...DEFAULT_SPRING_CONFIG,
    ...config,
  };

  // Clamp dt safely so backgrounded tabs converge without overshoot spikes.
  const dt = Math.max(0, Math.min(dtSeconds, 0.064));
  const y0 = current - target;
  const v0 = velocity;

  if (dt === 0) {
    const settled = Math.abs(y0) <= restDelta && Math.abs(v0) <= restSpeed;
    return settled
      ? { position: target, velocity: 0, settled: true }
      : { position: current, velocity: v0, settled: false };
  }

  const m = Math.max(0.05, mass);
  const k = Math.max(1, stiffness);
  const zeta = Math.max(0.05, dampingRatio);
  const omega0 = Math.sqrt(k / m);

  let y: number;
  let v: number;

  if (zeta < 1 - 1e-4) {
    // Underdamped regime: smooth oscillatory decay
    const omegaD = omega0 * Math.sqrt(1 - zeta * zeta);
    const decay = Math.exp(-zeta * omega0 * dt);
    const A = y0;
    const B = (zeta * omega0 * y0 + v0) / omegaD;
    const cos = Math.cos(omegaD * dt);
    const sin = Math.sin(omegaD * dt);

    y = decay * (A * cos + B * sin);
    v = decay * ((B * omegaD - A * zeta * omega0) * cos - (A * omegaD + B * zeta * omega0) * sin);
  } else if (zeta <= 1 + 1e-4) {
    // Critically damped regime: fastest non-oscillatory return to target
    const decay = Math.exp(-omega0 * dt);
    const A = y0;
    const B = v0 + omega0 * y0;
    y = (A + B * dt) * decay;
    v = (B - omega0 * (A + B * dt)) * decay;
  } else {
    // Overdamped regime: hyperbolic real roots
    const rootTerm = omega0 * Math.sqrt(zeta * zeta - 1);
    const r1 = -zeta * omega0 + rootTerm;
    const r2 = -zeta * omega0 - rootTerm;
    const c2 = (v0 - r1 * y0) / (r2 - r1);
    const c1 = y0 - c2;
    const e1 = Math.exp(r1 * dt);
    const e2 = Math.exp(r2 * dt);

    y = c1 * e1 + c2 * e2;
    v = c1 * r1 * e1 + c2 * r2 * e2;
  }

  const nextPos = target + y;
  if (Math.abs(y) <= restDelta && Math.abs(v) <= restSpeed) {
    return { position: target, velocity: 0, settled: true };
  }

  return { position: nextPos, velocity: v, settled: false };
}

/**
 * Frame-rate-independent continuous exponential decay toward `target`.
 */
export function expDecay(
  current: number,
  target: number,
  decayRate: number,
  dtSeconds: number,
): number {
  const dt = Math.max(0, Math.min(dtSeconds, 0.1));
  if (dt === 0) return current;
  return target + (current - target) * Math.exp(-decayRate * dt);
}

/**
 * Hyperbolic asymptotic rubber-band resistance past [min, max].
 */
export function rubberBandClamp(
  value: number,
  min: number,
  max: number,
  maxOvershoot = 18,
  tension = 0.55,
): number {
  if (value >= min && value <= max) return value;
  const edge = value < min ? min : max;
  const dist = Math.abs(value - edge);
  const d = Math.max(1, maxOvershoot);
  const offset = (dist * tension * d) / (d + dist * tension);
  return value < min ? edge - offset : edge + offset;
}

export interface VelocityTracker {
  lastPos: number | null;
  lastTimeMs: number | null;
  ewmaVelocity: number;
  readonly tauMs: number;
}

export function createVelocityTracker(tauMs = 48): VelocityTracker {
  return {
    lastPos: null,
    lastTimeMs: null,
    ewmaVelocity: 0,
    tauMs: Math.max(8, tauMs),
  };
}

export function pushVelocitySample(tracker: VelocityTracker, pos: number, timeMs: number): number {
  if (tracker.lastPos === null || tracker.lastTimeMs === null) {
    tracker.lastPos = pos;
    tracker.lastTimeMs = timeMs;
    tracker.ewmaVelocity = 0;
    return 0;
  }

  const dtMs = timeMs - tracker.lastTimeMs;
  if (dtMs <= 0.5) {
    return tracker.ewmaVelocity;
  }

  const instantVelocity = ((pos - tracker.lastPos) / dtMs) * 1000;
  // Continuous-time EWMA weight alpha = 1 - exp(-dt / tau)
  const alpha = 1 - Math.exp(-dtMs / tracker.tauMs);
  tracker.ewmaVelocity = tracker.ewmaVelocity + alpha * (instantVelocity - tracker.ewmaVelocity);
  tracker.lastPos = pos;
  tracker.lastTimeMs = timeMs;
  return tracker.ewmaVelocity;
}

export function resetVelocityTracker(tracker: VelocityTracker): void {
  tracker.lastPos = null;
  tracker.lastTimeMs = null;
  tracker.ewmaVelocity = 0;
}

interface CacheEntry<T> {
  readonly key: string;
  value: T;
  storedAt: number;
  freshTtlMs: number;
  staleTtlMs: number;
}

export interface CacheStats {
  readonly size: number;
  readonly inflightCount: number;
  readonly hits: number;
  readonly staleHits: number;
  readonly misses: number;
}

/**
 * O(1) LRU + Singleflight + Stale-While-Revalidate cache backed by ES Map insertion order
 * and prefix-based mutation invalidation.
 */
export class SwrLruCache<T = unknown> {
  private readonly store = new Map<string, CacheEntry<T>>();
  private readonly inflight = new Map<string, Promise<T>>();
  private hits = 0;
  private staleHits = 0;
  private misses = 0;

  constructor(private readonly maxEntries = 128) {}

  private touch(key: string, entry: CacheEntry<T>): void {
    this.store.delete(key);
    this.store.set(key, entry);
  }

  set(key: string, value: T, freshTtlMs = 8000, staleTtlMs = 45000): void {
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }

    this.store.set(key, {
      key,
      value,
      storedAt: Date.now(),
      freshTtlMs,
      staleTtlMs,
    });
  }

  /**
   * Resolves immediately on fresh cache hits, serves stale value while revalidating
   * silently in background inside stale window, and coalesces concurrent misses.
   */
  async resolve(
    key: string,
    fetcher: () => Promise<T>,
    opts: {
      readonly freshTtlMs?: number;
      readonly staleTtlMs?: number;
      readonly shouldCache?: (value: T) => boolean;
      readonly bypassCache?: boolean;
    } = {},
  ): Promise<T> {
    const freshTtlMs = opts.freshTtlMs ?? 8000;
    const staleTtlMs = opts.staleTtlMs ?? 45000;
    const shouldCache = opts.shouldCache ?? (() => true);
    const now = Date.now();

    if (!opts.bypassCache) {
      const entry = this.store.get(key);
      if (entry) {
        const age = now - entry.storedAt;
        if (age <= entry.freshTtlMs) {
          this.hits += 1;
          this.touch(key, entry);
          return entry.value;
        }
        if (age <= entry.staleTtlMs) {
          this.staleHits += 1;
          this.touch(key, entry);
          // Background revalidation coalesced through inflight map
          if (!this.inflight.has(key)) {
            void this.runSingleflight(key, fetcher, freshTtlMs, staleTtlMs, shouldCache).catch(
              () => undefined,
            );
          }
          return entry.value;
        }
        this.store.delete(key);
      }
    }

    this.misses += 1;
    return this.runSingleflight(key, fetcher, freshTtlMs, staleTtlMs, shouldCache);
  }

  private runSingleflight(
    key: string,
    fetcher: () => Promise<T>,
    freshTtlMs: number,
    staleTtlMs: number,
    shouldCache: (value: T) => boolean,
  ): Promise<T> {
    const existing = this.inflight.get(key);
    if (existing) {
      return existing;
    }

    const promise = fetcher()
      .then((value) => {
        if (shouldCache(value)) {
          this.set(key, value, freshTtlMs, staleTtlMs);
        }
        return value;
      })
      .finally(() => {
        this.inflight.delete(key);
      });

    this.inflight.set(key, promise);
    return promise;
  }

  invalidatePrefix(prefix: string): number {
    let removed = 0;
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) {
        this.store.delete(key);
        removed += 1;
      }
    }
    for (const key of this.inflight.keys()) {
      if (key.startsWith(prefix)) {
        this.inflight.delete(key);
      }
    }
    return removed;
  }

  pruneExpired(now = Date.now()): number {
    let removed = 0;
    for (const [key, entry] of this.store.entries()) {
      if (now - entry.storedAt > entry.staleTtlMs) {
        this.store.delete(key);
        removed += 1;
      }
    }
    return removed;
  }

  clear(): void {
    this.store.clear();
    this.inflight.clear();
  }

  getStats(): CacheStats {
    return {
      size: this.store.size,
      inflightCount: this.inflight.size,
      hits: this.hits,
      staleHits: this.staleHits,
      misses: this.misses,
    };
  }
}
