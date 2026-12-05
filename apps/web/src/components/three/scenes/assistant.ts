import * as THREE from "three";
import { createManagedScene, type Disposable, type SceneHandle } from "../core";

const ORB_VERTEX_SHADER = `
  uniform float uTime;
  uniform float uSpeed;
  varying vec3 vNormal;
  void main() {
    vNormal = normal;
    float wobble = sin(position.x * 3.0 + uTime * uSpeed)
                 * cos(position.y * 3.0 + uTime * uSpeed) * 0.12;
    vec3 displaced = position + normal * wobble;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(displaced, 1.0);
  }
`;

const ORB_FRAGMENT_SHADER = `
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  varying vec3 vNormal;
  void main() {
    float mixFactor = clamp(vNormal.y * 0.5 + 0.5, 0.0, 1.0);
    vec3 col = mix(uColorB, uColorA, mixFactor);
    gl_FragColor = vec4(col, 0.92);
  }
`;

/**
 * Assistant header "AI Orb" (160px): reacts cleanly to idle vs thinking state.
 */
export function mountAssistantScene(
  canvas: HTMLCanvasElement,
  callbacks: { readonly onDowngrade: () => void; readonly onContextLost: () => void },
): SceneHandle {
  let orb: THREE.Mesh | null = null;
  let shaderMat: THREE.ShaderMaterial | null = null;

  return createManagedScene({
    canvas,
    onDowngrade: callbacks.onDowngrade,
    onContextLost: callbacks.onContextLost,
    cameraZ: 4.5,
    populate(scene, disposables: Disposable[], isDark: boolean) {
      const geo = new THREE.IcosahedronGeometry(1.15, 2);
      shaderMat = new THREE.ShaderMaterial({
        transparent: true,
        uniforms: {
          uTime: { value: 0 },
          uSpeed: { value: 1.5 },
          uColorA: { value: new THREE.Color(isDark ? 0x2dd4bf : 0x14b8a6) },
          uColorB: { value: new THREE.Color(0x6366f1) },
        },
        vertexShader: ORB_VERTEX_SHADER,
        fragmentShader: ORB_FRAGMENT_SHADER,
      });
      disposables.push(geo, shaderMat);
      orb = new THREE.Mesh(geo, shaderMat);
      scene.add(orb);
      return { hoverTargets: [orb] };
    },
    onFrame({ elapsedSec, pointerX, pointerY, state }) {
      if (shaderMat) {
        shaderMat.uniforms["uTime"]!.value = elapsedSec;
        shaderMat.uniforms["uSpeed"]!.value = state === "thinking" ? 5.2 : 1.6;
      }
      if (orb) {
        orb.rotation.y = elapsedSec * (state === "thinking" ? 1.2 : 0.45) + pointerX * 0.4;
        orb.rotation.x = pointerY * 0.3;
      }
    },
  });
}
