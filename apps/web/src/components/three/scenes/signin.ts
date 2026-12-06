import * as THREE from "three";
import { createManagedScene, type Disposable, type SceneHandle } from "../core";
import { createCosmicDotField, type CosmicDotFieldHandle } from "./particle-field";

/**
 * Sign-in background scene: multi-color cosmic dot field drifting right-to-left
 * with progressive sizing, circular float, and cursor responsiveness.
 */
export function mountSigninScene(
  canvas: HTMLCanvasElement,
  callbacks: { readonly onDowngrade: () => void; readonly onContextLost: () => void },
): SceneHandle {
  let orb: THREE.Mesh | null = null;
  let field: CosmicDotFieldHandle | null = null;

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
        emissiveIntensity: 0.3,
        wireframe: true,
        transparent: true,
        opacity: 0.35,
      });
      disposables.push(orbGeo, orbMat);
      orb = new THREE.Mesh(orbGeo, orbMat);
      orb.position.set(0, 0, -2.0);
      scene.add(orb);

      field = createCosmicDotField(scene, disposables, isDark, {
        count: 1600,
        width: 22,
        height: 13,
        depth: 8,
        baseSize: 0.26,
        speed: 0.52,
      });

      return { hoverTargets: [] };
    },
    onFrame({ elapsedSec, pointerX, pointerY }, camera) {
      camera.position.x = pointerX * 0.55;
      camera.position.y = pointerY * 0.35;
      camera.lookAt(0, 0, -1);

      if (orb) {
        orb.rotation.x = elapsedSec * 0.14 + pointerY * 0.25;
        orb.rotation.y = elapsedSec * 0.22 + pointerX * 0.25;
      }
      field?.update(elapsedSec, pointerX, pointerY);
    },
  });
}
