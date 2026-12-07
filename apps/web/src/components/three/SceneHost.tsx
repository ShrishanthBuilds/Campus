"use client";

import { useEffect, useRef } from "react";
import type { SceneHandle } from "./core";
import type { SceneName } from "./Poster3D";
import { mountAssistantScene } from "./scenes/assistant";
import { mountHomeScene } from "./scenes/home";
import { mountSigninScene } from "./scenes/signin";

let currentHandle: SceneHandle | null = null;

export interface SceneHostProps {
  readonly scene: SceneName;
  readonly state?: "idle" | "thinking";
  readonly onDowngrade: () => void;
  readonly onContextLost: () => void;
}

export default function SceneHost({
  scene,
  state = "idle",
  onDowngrade,
  onContextLost,
}: SceneHostProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const handleRef = useRef<SceneHandle | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    // Ensure at most one WebGL context ever exists site-wide.
    if (currentHandle) {
      currentHandle.stop();
      currentHandle = null;
    }

    const mountFn =
      scene === "home"
        ? mountHomeScene
        : scene === "signin"
          ? mountSigninScene
          : mountAssistantScene;

    let handle: SceneHandle;
    try {
      handle = mountFn(canvas, { onDowngrade, onContextLost });
    } catch {
      onContextLost();
      return;
    }
    handleRef.current = handle;
    currentHandle = handle;

    return () => {
      handle.stop();
      if (handleRef.current === handle) {
        handleRef.current = null;
      }
      if (currentHandle === handle) {
        currentHandle = null;
      }
    };
  }, [scene, onDowngrade, onContextLost]);

  useEffect(() => {
    handleRef.current?.setState?.(state);
  }, [state]);

  return (
    <canvas
      ref={canvasRef}
      data-webgl-scene={scene}
      aria-hidden="true"
      style={{
        display: "block",
        width: "100%",
        height: "100%",
        pointerEvents: "none",
      }}
    />
  );
}
