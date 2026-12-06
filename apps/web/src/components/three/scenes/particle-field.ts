import * as THREE from "three";
import type { Disposable } from "../core";

export interface CosmicDotFieldOptions {
  readonly count: number;
  readonly width?: number;
  readonly height?: number;
  readonly depth?: number;
  readonly baseSize?: number;
  readonly speed?: number;
}

export interface CosmicDotFieldHandle {
  readonly points: THREE.Points;
  update(elapsedSec: number, pointerX: number, pointerY: number): void;
}

const VERTEX_SHADER = `
  attribute float aSize;
  attribute vec3 aColor;
  varying vec3 vColor;
  uniform float uPixelRatio;

  void main() {
    vColor = aColor;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uPixelRatio * (185.0 / max(1.0, -mvPosition.z));
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const FRAGMENT_SHADER = `
  varying vec3 vColor;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;
    float alpha = smoothstep(0.5, 0.14, d) * 0.85;
    gl_FragColor = vec4(vColor, alpha);
  }
`;

/**
 * Single-color cosmic dot field (light mint/teal green matching the dark campus theme)
 * drifting left-to-right, growing progressively larger, floating in gentle circles,
 * and turning smoothly with the user's mouse cursor.
 */
export function createCosmicDotField(
  scene: THREE.Scene,
  disposables: Disposable[],
  isDark: boolean,
  opts: CosmicDotFieldOptions,
): CosmicDotFieldHandle {
  const count = opts.count;
  const width = opts.width ?? 22;
  const height = opts.height ?? 13;
  const depth = opts.depth ?? 8;
  const baseSize = opts.baseSize ?? 0.25;
  const speed = opts.speed ?? 0.52;
  const halfW = width * 0.5;

  const baseX = new Float32Array(count);
  const baseY = new Float32Array(count);
  const baseZ = new Float32Array(count);
  const phase = new Float32Array(count);
  const orbitRadius = new Float32Array(count);
  const driftRate = new Float32Array(count);

  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);

  // Single harmonious light-green / mint-teal color matching the background
  const dotColor = new THREE.Color(isDark ? 0x5eead4 : 0x0d9488);

  for (let i = 0; i < count; i += 1) {
    const x = (Math.random() - 0.5) * width;
    const y = (Math.random() - 0.5) * height;
    const z = (Math.random() - 0.5) * depth - 1.5;

    baseX[i] = x;
    baseY[i] = y;
    baseZ[i] = z;
    phase[i] = Math.random() * Math.PI * 2;
    orbitRadius[i] = 0.08 + Math.random() * 0.14;
    driftRate[i] = speed * (0.75 + Math.random() * 0.5);

    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;

    colors[i * 3] = dotColor.r;
    colors[i * 3 + 1] = dotColor.g;
    colors[i * 3 + 2] = dotColor.b;

    const progress = (x + halfW) / width; // 0 on left, 1 on right
    sizes[i] = baseSize * (0.45 + progress * 1.4);
  }

  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  const sizeAttr = new THREE.BufferAttribute(sizes, 1);
  geo.setAttribute("position", posAttr);
  geo.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
  geo.setAttribute("aSize", sizeAttr);

  const mat = new THREE.ShaderMaterial({
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    uniforms: {
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
    },
    transparent: true,
    depthWrite: false,
    blending: isDark ? THREE.AdditiveBlending : THREE.NormalBlending,
  });

  disposables.push(geo, mat);
  const points = new THREE.Points(geo, mat);
  scene.add(points);

  return {
    points,
    update(elapsedSec: number, pointerX: number, pointerY: number) {
      for (let i = 0; i < count; i += 1) {
        // Drift left (-halfW) -> right (+halfW) and wrap smoothly
        const rawX = baseX[i]! + elapsedSec * driftRate[i]!;
        const wrappedX = ((((rawX + halfW) % width) + width) % width) - halfW;
        const p = phase[i]!;
        const r = orbitRadius[i]!;

        const cx = wrappedX + Math.cos(elapsedSec * 0.9 + p) * r;
        const cy = baseY[i]! + Math.sin(elapsedSec * 0.9 + p) * r;

        positions[i * 3] = cx;
        positions[i * 3 + 1] = cy;
        positions[i * 3 + 2] = baseZ[i]!;

        // Progressive size: start small on the left, grow larger moving right
        const progress = Math.min(1, Math.max(0, (wrappedX + halfW) / width));
        sizes[i] = baseSize * (0.45 + progress * 1.4);
      }

      posAttr.needsUpdate = true;
      sizeAttr.needsUpdate = true;

      // Smoothly turn field according to mouse cursor
      points.rotation.y += (pointerX * 0.22 - points.rotation.y) * 0.06;
      points.rotation.x += (-pointerY * 0.14 - points.rotation.x) * 0.06;
    },
  };
}
