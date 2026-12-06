import * as THREE from "three";

export interface SceneHandle {
  stop(): void;
  pause(): void;
  resume(): void;
  setState?(state: "idle" | "thinking"): void;
}

export interface Disposable {
  dispose(): void;
}

export interface SceneRuntimeOptions {
  readonly canvas: HTMLCanvasElement;
  readonly onDowngrade: () => void;
  readonly onContextLost: () => void;
  readonly onFrame: (
    ctx: {
      elapsedSec: number;
      pointerX: number;
      pointerY: number;
      hoverTargets: THREE.Object3D[];
      raycaster: THREE.Raycaster | null;
      state: "idle" | "thinking";
    },
    camera: THREE.PerspectiveCamera,
    scene: THREE.Scene,
  ) => void;
  readonly populate: (
    scene: THREE.Scene,
    disposables: Disposable[],
    isDark: boolean,
  ) => { hoverTargets?: THREE.Object3D[] };
  readonly cameraZ?: number;
}

let activeContextCount = 0;

export function getActiveWebGLContextCount(): number {
  return activeContextCount;
}

export function createManagedScene(opts: SceneRuntimeOptions): SceneHandle {
  const touch =
    typeof window.matchMedia === "function"
      ? !window.matchMedia("(hover: hover) and (pointer: fine)").matches
      : false;
  const isDark = document.documentElement.dataset.theme === "dark";

  let renderer: THREE.WebGLRenderer;
  try {
    const contextAttrs: WebGLContextAttributes = {
      alpha: true,
      antialias: !touch,
      powerPreference: "high-performance",
    };
    const gl =
      (opts.canvas.getContext("webgl2", contextAttrs) as WebGL2RenderingContext | null) ??
      (opts.canvas.getContext("webgl", contextAttrs) as WebGLRenderingContext | null);
    if (!gl) {
      opts.onContextLost();
      return {
        stop() {},
        pause() {},
        resume() {},
        setState() {},
      };
    }
    renderer = new THREE.WebGLRenderer({
      canvas: opts.canvas,
      context: gl,
      antialias: !touch,
      alpha: true,
      powerPreference: "high-performance",
    });
  } catch {
    opts.onContextLost();
    return {
      stop() {},
      pause() {},
      resume() {},
      setState() {},
    };
  }
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, touch ? 1.5 : 2));
  activeContextCount += 1;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 60);
  camera.position.set(0, 0, opts.cameraZ ?? 9);

  scene.add(new THREE.HemisphereLight(0xffffff, isDark ? 0x0f172a : 0x0f766e, 0.95));
  const sun = new THREE.DirectionalLight(0xffffff, 1.0);
  sun.position.set(4, 6, 8);
  scene.add(sun);

  const disposables: Disposable[] = [];
  const { hoverTargets = [] } = opts.populate(scene, disposables, isDark);

  const raycaster = touch || hoverTargets.length === 0 ? null : new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2(0, 0);
  let targetPtrX = 0;
  let targetPtrY = 0;
  let pointerX = 0;
  let pointerY = 0;
  let lastRaycastAt = 0;
  let state: "idle" | "thinking" = "idle";

  const updateSize = () => {
    const parent = opts.canvas.parentElement;
    if (!parent) return;
    const w = Math.max(1, parent.clientWidth);
    const h = Math.max(1, parent.clientHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  };
  updateSize();

  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(updateSize) : null;
  if (opts.canvas.parentElement) ro?.observe(opts.canvas.parentElement);

  const onPointerMove = (e: PointerEvent) => {
    if (window.innerWidth <= 0 || window.innerHeight <= 0) return;
    const nx = (e.clientX / window.innerWidth) * 2 - 1;
    const ny = -(e.clientY / window.innerHeight) * 2 + 1;
    targetPtrX = nx;
    targetPtrY = ny;

    const now = performance.now();
    if (raycaster && now - lastRaycastAt >= 100) {
      lastRaycastAt = now;
      const rect = opts.canvas.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        pointerNdc.set(
          ((e.clientX - rect.left) / rect.width) * 2 - 1,
          -((e.clientY - rect.top) / rect.height) * 2 + 1,
        );
        raycaster.setFromCamera(pointerNdc, camera);
        const hits = new Set(raycaster.intersectObjects(hoverTargets, false).map((h) => h.object));
        for (const obj of hoverTargets) {
          const s = hits.has(obj) ? 1.08 : 1.0;
          obj.userData["targetScale"] = s;
        }
      }
    }
  };
  window.addEventListener("pointermove", onPointerMove, { passive: true });

  const minDt = touch ? 22 : 15;
  let raf = 0;
  let last = performance.now();
  let sum = 0;
  let n = 0;
  let bad = 0;
  let running = true;
  let paused = document.visibilityState !== "visible";
  let blurTimer: number | null = null;

  const pause = () => {
    paused = true;
  };
  const resume = () => {
    if (!running) return;
    paused = false;
    last = performance.now();
  };

  const onVisibility = () => {
    if (document.visibilityState === "visible") {
      if (blurTimer !== null) {
        window.clearTimeout(blurTimer);
        blurTimer = null;
      }
      resume();
    } else {
      pause();
    }
  };
  document.addEventListener("visibilitychange", onVisibility);

  const onBlur = () => {
    if (blurTimer === null) {
      blurTimer = window.setTimeout(() => {
        pause();
      }, 5000);
    }
  };
  const onFocus = () => {
    if (blurTimer !== null) {
      window.clearTimeout(blurTimer);
      blurTimer = null;
    }
    if (document.visibilityState === "visible") resume();
  };
  window.addEventListener("blur", onBlur);
  window.addEventListener("focus", onFocus);

  const io =
    typeof IntersectionObserver !== "undefined"
      ? new IntersectionObserver((entries) => {
          const visible = entries.some((entry) => entry.isIntersecting);
          if (visible && document.visibilityState === "visible") resume();
          else pause();
        })
      : null;
  io?.observe(opts.canvas);

  const onContextLostEvent = (e: Event) => {
    e.preventDefault();
    stop();
    opts.onContextLost();
  };
  opts.canvas.addEventListener("webglcontextlost", onContextLostEvent);

  const loop = (now: number) => {
    if (!running) return;
    raf = requestAnimationFrame(loop);
    if (paused) return;

    const dt = now - last;
    if (dt < minDt) return;
    last = now;
    sum += dt;
    n += 1;
    if (n === 90) {
      bad = sum / n > 24 ? bad + 1 : 0;
      sum = 0;
      n = 0;
      if (bad >= 2) {
        stop();
        opts.onDowngrade();
        return;
      }
    }

    pointerX += (targetPtrX - pointerX) * 0.06;
    pointerY += (targetPtrY - pointerY) * 0.06;

    for (const obj of hoverTargets) {
      const ts = typeof obj.userData["targetScale"] === "number" ? obj.userData["targetScale"] : 1;
      obj.scale.lerp(new THREE.Vector3(ts, ts, ts), 0.14);
    }

    opts.onFrame(
      { elapsedSec: now * 0.001, pointerX, pointerY, hoverTargets, raycaster, state },
      camera,
      scene,
    );
    renderer.render(scene, camera);
  };

  function stop() {
    if (!running) return;
    running = false;
    cancelAnimationFrame(raf);
    if (blurTimer !== null) window.clearTimeout(blurTimer);
    ro?.disconnect();
    io?.disconnect();
    window.removeEventListener("pointermove", onPointerMove);
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("blur", onBlur);
    window.removeEventListener("focus", onFocus);
    opts.canvas.removeEventListener("webglcontextlost", onContextLostEvent);

    for (const d of disposables) {
      d.dispose();
    }
    renderer.dispose();
    renderer.forceContextLoss();
    activeContextCount = Math.max(0, activeContextCount - 1);
  }

  raf = requestAnimationFrame(loop);

  return {
    stop,
    pause,
    resume,
    setState(next: "idle" | "thinking") {
      state = next;
    },
  };
}
