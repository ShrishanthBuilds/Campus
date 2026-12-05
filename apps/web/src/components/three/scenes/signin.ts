import * as THREE from "three";
import { createManagedScene, type Disposable, type SceneHandle } from "../core";

/**
 * Sign-in background scene: <= 1,200 points particle field + 1 glowing icosahedron orb.
 */
export function mountSigninScene(
  canvas: HTMLCanvasElement,
  callbacks: { readonly onDowngrade: () => void; readonly onContextLost: () => void },
): SceneHandle {
  let orb: THREE.Mesh | null = null;
  let field: THREE.Points | null = null;

  return createManagedScene({
    canvas,
    onDowngrade: callbacks.onDowngrade,
    onContextLost: callbacks.onContextLost,
    cameraZ: 9.5,
    populate(scene, disposables: Disposable[], isDark: boolean) {
      const orbGeo = new THREE.IcosahedronGeometry(1.5, 1);
      const orbMat = new THREE.MeshLambertMaterial({
        color: isDark ? 0x14b8a6 : 0x0d9488,
        emissive: isDark ? 0x0f766e : 0x0d9488,
        emissiveIntensity: 0.35,
        wireframe: true,
      });
      disposables.push(orbGeo, orbMat);
      orb = new THREE.Mesh(orbGeo, orbMat);
      orb.position.set(0, 0, -1.5);
      scene.add(orb);

      const count = 1200;
      const positions = new Float32Array(count * 3);
      for (let i = 0; i < count; i += 1) {
        positions[i * 3] = (Math.random() - 0.5) * 18;
        positions[i * 3 + 1] = (Math.random() - 0.5) * 12;
        positions[i * 3 + 2] = (Math.random() - 0.5) * 8 - 2;
      }
      const pGeo = new THREE.BufferGeometry();
      pGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      const pMat = new THREE.PointsMaterial({
        color: isDark ? 0x6366f1 : 0x14b8a6,
        size: 0.055,
        sizeAttenuation: true,
        transparent: true,
        opacity: 0.52,
        depthWrite: false,
      });
      disposables.push(pGeo, pMat);
      field = new THREE.Points(pGeo, pMat);
      scene.add(field);

      return { hoverTargets: [] };
    },
    onFrame({ elapsedSec, pointerX, pointerY }, camera) {
      camera.position.x = pointerX * 0.45;
      camera.position.y = pointerY * 0.3;
      camera.lookAt(0, 0, -1);

      if (orb) {
        orb.rotation.x = elapsedSec * 0.14;
        orb.rotation.y = elapsedSec * 0.22;
      }
      if (field) {
        field.rotation.y = elapsedSec * 0.025;
      }
    },
  });
}
