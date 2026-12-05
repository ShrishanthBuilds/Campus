"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { canWebGL, getPerfTier, is3dEnabled, onTierChange, setPerfTier } from "../../lib/perf-tier";
import { Poster3D, type SceneName } from "./Poster3D";

const DynamicSceneHost = dynamic(() => import("./SceneHost"), { ssr: false });

let sessionDowngraded = false;

export function resetSessionDowngradeForTest(): void {
  sessionDowngraded = false;
}

export interface LazySceneHostProps {
  readonly scene: SceneName;
  readonly state?: "idle" | "thinking";
  readonly className?: string;
  readonly style?: CSSProperties;
  readonly compact?: boolean;
}

export function LazySceneHost({
  scene,
  state = "idle",
  className = "",
  style,
  compact = false,
}: LazySceneHostProps) {
  const [mountWebGL, setMountWebGL] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    let idleTimer: number | null = null;
    let cancelled = false;

    const evaluate = () => {
      if (cancelled) return;
      if (
        sessionDowngraded ||
        !is3dEnabled() ||
        getPerfTier() !== "high" ||
        document.visibilityState !== "visible" ||
        !canWebGL()
      ) {
        setMountWebGL(false);
        return;
      }

      const scheduleMount = () => {
        if (!cancelled) setMountWebGL(true);
      };

      const win = window as Window & {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
        cancelIdleCallback?: (id: number) => void;
      };
      if (typeof win.requestIdleCallback === "function") {
        const idleId = win.requestIdleCallback(scheduleMount, { timeout: 1500 });
        idleTimer = idleId;
      } else {
        idleTimer = window.setTimeout(scheduleMount, 150);
      }
    };

    evaluate();
    const unsub = onTierChange(() => {
      setMountWebGL(false);
      evaluate();
    });
    const onVisibility = () => {
      if (document.visibilityState === "visible" && !mountWebGL) {
        evaluate();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      cancelled = true;
      unsub();
      document.removeEventListener("visibilitychange", onVisibility);
      if (idleTimer !== null) {
        const win = window as Window & { cancelIdleCallback?: (id: number) => void };
        if (
          typeof win.requestIdleCallback === "function" &&
          typeof win.cancelIdleCallback === "function"
        ) {
          win.cancelIdleCallback(idleTimer);
        } else {
          window.clearTimeout(idleTimer);
        }
      }
    };
  }, [mountWebGL]);

  const handleDowngrade = useCallback(() => {
    sessionDowngraded = true;
    setMountWebGL(false);
    setPerfTier("mid");
    setToast(
      "Switched to Balanced visuals for smoother performance. You can change this in Settings.",
    );
  }, []);

  const handleContextLost = useCallback(() => {
    setMountWebGL(false);
  }, []);

  return (
    <div
      className={className}
      style={{
        position: "relative",
        overflow: "hidden",
        ...style,
      }}
    >
      {mountWebGL ? (
        <DynamicSceneHost
          scene={scene}
          state={state}
          onDowngrade={handleDowngrade}
          onContextLost={handleContextLost}
        />
      ) : (
        <Poster3D variant={scene} compact={compact} />
      )}
      {toast ? (
        <div
          role="status"
          className="alert sc-toast"
          style={{
            position: "fixed",
            bottom: "1rem",
            right: "1rem",
            zIndex: 1300,
            maxWidth: "22rem",
          }}
        >
          {toast}
        </div>
      ) : null}
    </div>
  );
}
