import { createManagedScene, type Disposable, type SceneHandle } from "../core";
import { createCosmicDotField, type CosmicDotFieldHandle } from "./particle-field";

/**
 * Home cosmic background scene: multi-color dot field drifting right-to-left,
 * growing progressively larger toward the left, floating in circles, and
 * responding smoothly to cursor movement.
 */
export function mountHomeScene(
  canvas: HTMLCanvasElement,
  callbacks: { readonly onDowngrade: () => void; readonly onContextLost: () => void },
): SceneHandle {
  let field: CosmicDotFieldHandle | null = null;

  return createManagedScene({
    canvas,
    onDowngrade: callbacks.onDowngrade,
    onContextLost: callbacks.onContextLost,
    cameraZ: 9.2,
    populate(scene, disposables: Disposable[], isDark: boolean) {
      field = createCosmicDotField(scene, disposables, isDark, {
        count: 1300,
        width: 22,
        height: 13,
        depth: 7,
        baseSize: 0.25,
        speed: 0.5,
      });

      return { hoverTargets: [] };
    },
    onFrame({ elapsedSec, pointerX, pointerY }, camera) {
      camera.position.x = pointerX * 0.65;
      camera.position.y = pointerY * 0.38;
      camera.lookAt(0, 0, 0);

      field?.update(elapsedSec, pointerX, pointerY);
    },
  });
}
