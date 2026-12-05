import * as THREE from "three";
import { createManagedScene, type Disposable, type SceneHandle } from "../core";

/**
 * Home "Floating campus": low-poly campus objects (book stack, grad-cap prism,
 * calendar slab, chat torus, notebook, orbiting spheres) + <= 600 particle dust.
 */
export function mountHomeScene(
  canvas: HTMLCanvasElement,
  callbacks: { readonly onDowngrade: () => void; readonly onContextLost: () => void },
): SceneHandle {
  const hoverTargets: THREE.Object3D[] = [];
  const items: Array<{ mesh: THREE.Object3D; baseY: number; phase: number; speed: number }> = [];
  let dust: THREE.Points | null = null;

  return createManagedScene({
    canvas,
    onDowngrade: callbacks.onDowngrade,
    onContextLost: callbacks.onContextLost,
    cameraZ: 9.2,
    populate(scene, disposables: Disposable[], isDark: boolean) {
      const matTeal = new THREE.MeshLambertMaterial({ color: 0x14b8a6 });
      const matDeepTeal = new THREE.MeshLambertMaterial({ color: 0x0f766e });
      const matIndigo = new THREE.MeshLambertMaterial({ color: 0x6366f1 });
      const matAmber = new THREE.MeshLambertMaterial({ color: 0xf59e0b });
      const matLight = new THREE.MeshLambertMaterial({ color: isDark ? 0x334155 : 0xf8fafc });
      disposables.push(matTeal, matDeepTeal, matIndigo, matAmber, matLight);

      // Book stack (3 flat boxes)
      const bookGeo = new THREE.BoxGeometry(1.3, 0.24, 0.95);
      disposables.push(bookGeo);
      const bookColors = [matTeal, matIndigo, matAmber];
      for (let i = 0; i < 3; i += 1) {
        const b = new THREE.Mesh(bookGeo, bookColors[i]!);
        b.position.set(-2.4, -0.3 + i * 0.28, 0.2);
        b.rotation.set(0.1, 0.25 + i * 0.14, 0.05);
        scene.add(b);
        items.push({ mesh: b, baseY: b.position.y, phase: i * 0.9, speed: 0.9 });
        hoverTargets.push(b);
      }

      // Graduation-cap prism
      const capTopGeo = new THREE.BoxGeometry(1.35, 0.12, 1.35);
      const capConeGeo = new THREE.CylinderGeometry(0.45, 0.55, 0.42, 10);
      disposables.push(capTopGeo, capConeGeo);
      const capGroup = new THREE.Group();
      const capTop = new THREE.Mesh(capTopGeo, matDeepTeal);
      capTop.position.y = 0.24;
      const capBase = new THREE.Mesh(capConeGeo, matIndigo);
      capGroup.add(capTop, capBase);
      capGroup.position.set(0.2, 0.65, 0.4);
      capGroup.rotation.set(0.22, -0.4, 0.12);
      scene.add(capGroup);
      items.push({ mesh: capGroup, baseY: 0.65, phase: 1.4, speed: 0.7 });
      hoverTargets.push(capTop);

      // Calendar slab & notebook
      const calGeo = new THREE.BoxGeometry(1.15, 1.25, 0.22);
      const calMesh = new THREE.Mesh(calGeo, matLight);
      calMesh.position.set(2.5, 0.1, -0.2);
      calMesh.rotation.set(-0.15, -0.35, 0.08);
      disposables.push(calGeo);
      scene.add(calMesh);
      items.push({ mesh: calMesh, baseY: 0.1, phase: 2.2, speed: 0.85 });
      hoverTargets.push(calMesh);

      // Chat bubble torus
      const torusGeo = new THREE.TorusGeometry(0.58, 0.19, 12, 24);
      const torusMesh = new THREE.Mesh(torusGeo, matAmber);
      torusMesh.position.set(1.3, -1.1, 0.5);
      disposables.push(torusGeo);
      scene.add(torusMesh);
      items.push({ mesh: torusMesh, baseY: -1.1, phase: 3.1, speed: 1.05 });
      hoverTargets.push(torusMesh);

      // Accent orbiting spheres
      const sphereGeo = new THREE.SphereGeometry(0.28, 16, 12);
      disposables.push(sphereGeo);
      const orbCoords: Array<[number, number, number, THREE.Material]> = [
        [-0.9, 1.35, -0.8, matTeal],
        [3.1, 1.25, -1.1, matIndigo],
        [-3.2, 1.1, -1.2, matAmber],
        [0.1, -1.35, -0.6, matDeepTeal],
      ];
      orbCoords.forEach(([x, y, z, mat], idx) => {
        const s = new THREE.Mesh(sphereGeo, mat);
        s.position.set(x, y, z);
        scene.add(s);
        items.push({ mesh: s, baseY: y, phase: idx * 1.3, speed: 1.1 });
        hoverTargets.push(s);
      });

      // Particle dust (500 points <= 800 cap)
      const count = 500;
      const positions = new Float32Array(count * 3);
      for (let i = 0; i < count; i += 1) {
        positions[i * 3] = (Math.random() - 0.5) * 14;
        positions[i * 3 + 1] = (Math.random() - 0.5) * 7;
        positions[i * 3 + 2] = (Math.random() - 0.5) * 6 - 1;
      }
      const pGeo = new THREE.BufferGeometry();
      pGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      const pMat = new THREE.PointsMaterial({
        color: isDark ? 0x14b8a6 : 0x0d9488,
        size: 0.06,
        sizeAttenuation: true,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
      });
      disposables.push(pGeo, pMat);
      dust = new THREE.Points(pGeo, pMat);
      scene.add(dust);

      return { hoverTargets };
    },
    onFrame({ elapsedSec, pointerX, pointerY }, camera) {
      camera.position.x = pointerX * 0.6;
      camera.position.y = pointerY * 0.35;
      camera.lookAt(0, 0, 0);

      for (const item of items) {
        item.mesh.position.y = item.baseY + Math.sin(elapsedSec * item.speed + item.phase) * 0.18;
        item.mesh.rotation.y += 0.004 * item.speed;
      }
      if (dust) {
        dust.rotation.y = elapsedSec * 0.03;
      }
    },
  });
}
