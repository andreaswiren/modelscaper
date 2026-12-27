import * as THREE from 'three';
import type { AssetCategory, StyleConfig } from '@modelscaper/schema';
import { attachOutlineIfNeeded, createStyledMaterial } from './styles';

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export interface ProceduralAssetHandle {
  root: THREE.Group;
  update?: (time: number, characterPos?: THREE.Vector3) => void;
  setWireframe: (enabled: boolean) => void;
}

export function buildProceduralAsset(
  category: AssetCategory,
  seed: number,
  style: StyleConfig
): ProceduralAssetHandle {
  const root = new THREE.Group();
  root.name = `asset_${category}_${seed}`;
  const rand = seededRandom(seed);
  const meshes: THREE.Mesh[] = [];

  const mk = (
    geo: THREE.BufferGeometry,
    hex: string,
    opts: { metalness?: number; roughness?: number; emissive?: string; emissiveIntensity?: number } = {}
  ) => {
    const m = new THREE.Mesh(geo, createStyledMaterial(hex, style, opts));
    m.castShadow = true;
    m.receiveShadow = true;
    attachOutlineIfNeeded(m, style);
    meshes.push(m);
    return m;
  };

  let update: ((time: number, characterPos?: THREE.Vector3) => void) | undefined;

  if (category === 'stone') {
    const geo = new THREE.IcosahedronGeometry(0.95, 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const n = 0.78 + 0.34 * Math.sin(vx * 3.1 + seed) * Math.cos(vy * 2.7 - seed) + (rand() - 0.5) * 0.08;
      pos.setXYZ(i, vx * n * 1.15, vy * n * 0.78, vz * n);
    }
    geo.computeVertexNormals();
    const rock = mk(geo, '#78716c', { roughness: 0.92 });
    rock.position.y = 0.65;
    root.add(rock);
  } else if (category === 'wall') {
    const base = mk(new THREE.BoxGeometry(3.0, 2.4, 0.4), '#64748b', { roughness: 0.88 });
    base.position.y = 1.2;
    root.add(base);
    // Modular stone blocks + battlement crenels
    for (let i = -1; i <= 1; i++) {
      const crenel = mk(new THREE.BoxGeometry(0.68, 0.45, 0.44), '#475569', { roughness: 0.85 });
      crenel.position.set(i * 1.05, 2.62, 0);
      root.add(crenel);
    }
  } else if (category === 'door') {
    const frameL = mk(new THREE.BoxGeometry(0.24, 2.35, 0.35), '#44403c');
    frameL.position.set(-0.78, 1.175, 0);
    const frameR = mk(new THREE.BoxGeometry(0.24, 2.35, 0.35), '#44403c');
    frameR.position.set(0.78, 1.175, 0);
    const frameTop = mk(new THREE.BoxGeometry(1.8, 0.25, 0.38), '#44403c');
    frameTop.position.set(0, 2.35, 0);
    const hinge = new THREE.Group();
    hinge.position.set(-0.64, 0, 0);
    const plank = mk(new THREE.BoxGeometry(1.28, 2.2, 0.14), '#78350f', { roughness: 0.78 });
    plank.position.set(0.64, 1.1, 0);
    const knob = mk(new THREE.SphereGeometry(0.065, 10, 10), '#eab308', { metalness: 0.85, roughness: 0.2 });
    knob.position.set(1.12, 1.05, 0.1);
    hinge.add(plank, knob);
    root.add(frameL, frameR, frameTop, hinge);
    update = (time: number) => {
      hinge.rotation.y = (Math.sin(time * 1.3) * 0.5 + 0.5) * -1.4;
    };
  } else if (category === 'house') {
    // Walkable interior house with open doorway and pitched roof
    const floor = mk(new THREE.BoxGeometry(4.2, 0.2, 3.8), '#a8a29e');
    floor.position.y = 0.1;
    const backWall = mk(new THREE.BoxGeometry(4.2, 2.6, 0.22), '#e7e5e4');
    backWall.position.set(0, 1.4, -1.8);
    const leftWall = mk(new THREE.BoxGeometry(0.22, 2.6, 3.8), '#e7e5e4');
    leftWall.position.set(-2.0, 1.4, 0);
    const rightWall = mk(new THREE.BoxGeometry(0.22, 2.6, 3.8), '#e7e5e4');
    rightWall.position.set(2.0, 1.4, 0);
    const frontL = mk(new THREE.BoxGeometry(1.4, 2.6, 0.22), '#e7e5e4');
    frontL.position.set(-1.3, 1.4, 1.8);
    const frontR = mk(new THREE.BoxGeometry(1.4, 2.6, 0.22), '#e7e5e4');
    frontR.position.set(1.3, 1.4, 1.8);
    const frontTop = mk(new THREE.BoxGeometry(1.4, 0.6, 0.22), '#e7e5e4');
    frontTop.position.set(0, 2.4, 1.8);
    const roof = mk(new THREE.ConeGeometry(3.4, 1.7, 4), '#991b1b', { roughness: 0.78 });
    roof.rotation.y = Math.PI / 4;
    roof.position.set(0, 3.55, 0);
    root.add(floor, backWall, leftWall, rightWall, frontL, frontR, frontTop, roof);
  } else if (category === 'weapon') {
    const pommel = mk(new THREE.OctahedronGeometry(0.06, 0), '#d97706', { metalness: 0.85, roughness: 0.2 });
    pommel.position.y = 0.2;
    const grip = mk(new THREE.CylinderGeometry(0.025, 0.028, 0.34, 10), '#451a03', { roughness: 0.85 });
    grip.position.y = 0.4;
    const guard = mk(new THREE.BoxGeometry(0.42, 0.06, 0.07), '#f59e0b', { metalness: 0.88, roughness: 0.22 });
    guard.position.y = 0.59;
    const blade = mk(new THREE.BoxGeometry(0.095, 1.15, 0.026), '#e2e8f0', { metalness: 0.92, roughness: 0.15 });
    blade.position.y = 1.2;
    const tip = mk(new THREE.ConeGeometry(0.052, 0.22, 4), '#f8fafc', { metalness: 0.92, roughness: 0.15 });
    tip.rotation.y = Math.PI / 4;
    tip.position.y = 1.88;
    root.add(pommel, grip, guard, blade, tip);
  } else if (category === 'cart') {
    const bed = mk(new THREE.BoxGeometry(1.4, 0.2, 2.1), '#92400e', { roughness: 0.82 });
    bed.position.y = 0.75;
    const sideL = mk(new THREE.BoxGeometry(0.1, 0.55, 2.1), '#78350f');
    sideL.position.set(-0.68, 1.08, 0);
    const sideR = mk(new THREE.BoxGeometry(0.1, 0.55, 2.1), '#78350f');
    sideR.position.set(0.68, 1.08, 0);
    root.add(bed, sideL, sideR);

    const wheels: THREE.Object3D[] = [];
    for (const [wx, wz] of [
      [-0.82, 0.62],
      [0.82, 0.62],
      [-0.82, -0.62],
      [0.82, -0.62]
    ]) {
      const wheel = new THREE.Group();
      wheel.position.set(wx, 0.45, wz);
      const rim = mk(new THREE.TorusGeometry(0.42, 0.055, 8, 18), '#451a03', { roughness: 0.8 });
      rim.rotation.y = Math.PI / 2;
      const spokeA = mk(new THREE.CylinderGeometry(0.025, 0.025, 0.82, 6), '#78350f');
      const spokeB = mk(new THREE.CylinderGeometry(0.025, 0.025, 0.82, 6), '#78350f');
      spokeB.rotation.x = Math.PI / 2;
      wheel.add(rim, spokeA, spokeB);
      root.add(wheel);
      wheels.push(wheel);
    }
    update = (time: number) => {
      const speed = 1.4;
      const z = Math.sin(time * 0.7) * 1.4;
      root.position.z = z;
      const rot = (z / 0.42) * speed;
      wheels.forEach((w) => (w.rotation.x = rot));
    };
  } else if (category === 'tree') {
    // Seeded TreeGen-inspired procedural tree with wind sway
    const trunkH = 1.9 + rand() * 0.9;
    const trunk = mk(new THREE.CylinderGeometry(0.12, 0.24, trunkH, 10), '#713f12', { roughness: 0.9 });
    trunk.position.y = trunkH * 0.5;
    root.add(trunk);

    const canopyGroup = new THREE.Group();
    canopyGroup.position.y = trunkH;
    const foliageHex = style.look === 'soft' ? '#86efac' : style.look === 'anime' ? '#22c55e' : '#15803d';
    const clusterCount = 5 + Math.floor(rand() * 4);
    for (let i = 0; i < clusterCount; i++) {
      const radius = 0.55 + rand() * 0.45;
      const cluster = mk(new THREE.IcosahedronGeometry(radius, 1), foliageHex, { roughness: 0.82 });
      const angle = (i / clusterCount) * Math.PI * 2;
      cluster.position.set(
        Math.cos(angle) * (0.45 + rand() * 0.4),
        0.2 + rand() * 0.8,
        Math.sin(angle) * (0.45 + rand() * 0.4)
      );
      canopyGroup.add(cluster);
    }
    root.add(canopyGroup);
    update = (time: number) => {
      canopyGroup.rotation.z = Math.sin(time * 1.6 + seed) * 0.045;
      canopyGroup.rotation.x = Math.cos(time * 1.1 + seed) * 0.03;
    };
  } else if (category === 'grass_field') {
    // Instanced reactive grass field that sways in wind and bends around characters
    const bladeCount = 650;
    const bladeGeo = new THREE.ConeGeometry(0.035, 0.48, 3);
    bladeGeo.translate(0, 0.24, 0);
    const grassHex = style.look === 'soft' ? '#86efac' : style.look === 'cel_shaded' ? '#4ade80' : '#16a34a';
    const bladeMat = createStyledMaterial(grassHex, style, { roughness: 0.78 });
    const instanced = new THREE.InstancedMesh(bladeGeo, bladeMat, bladeCount);
    instanced.receiveShadow = true;

    const coords: { x: number; z: number; s: number; phase: number }[] = [];
    const dummy = new THREE.Object3D();
    for (let i = 0; i < bladeCount; i++) {
      const x = (rand() - 0.5) * 7.5;
      const z = (rand() - 0.5) * 7.5;
      const s = 0.65 + rand() * 0.75;
      coords.push({ x, z, s, phase: rand() * Math.PI * 2 });
      dummy.position.set(x, 0, z);
      dummy.scale.set(1, s, 1);
      dummy.updateMatrix();
      instanced.setMatrixAt(i, dummy.matrix);
    }
    root.add(instanced);

    const ground = mk(new THREE.CircleGeometry(4.4, 24), '#3f6212', { roughness: 0.95 });
    ground.rotation.x = -Math.PI / 2;
    root.add(ground);

    update = (time: number, characterPos?: THREE.Vector3) => {
      for (let i = 0; i < bladeCount; i++) {
        const c = coords[i];
        let bendX = Math.sin(time * 2.3 + c.phase + c.x * 0.6) * 0.18;
        let bendZ = Math.cos(time * 1.7 + c.phase + c.z * 0.6) * 0.12;
        if (characterPos) {
          const dx = c.x - characterPos.x;
          const dz = c.z - characterPos.z;
          const dist = Math.hypot(dx, dz);
          if (dist < 1.15 && dist > 0.01) {
            const push = (1 - dist / 1.15) * 0.85;
            bendX += (dz / dist) * push;
            bendZ -= (dx / dist) * push;
          }
        }
        dummy.position.set(c.x, 0, c.z);
        dummy.rotation.set(bendX, c.phase, bendZ);
        dummy.scale.set(1, c.s, 1);
        dummy.updateMatrix();
        instanced.setMatrixAt(i, dummy.matrix);
      }
      instanced.instanceMatrix.needsUpdate = true;
    };
  }

  return {
    root,
    update,
    setWireframe(enabled: boolean) {
      for (const m of meshes) {
        const mat = m.material as THREE.MeshStandardMaterial;
        if ('wireframe' in mat) mat.wireframe = enabled;
      }
    }
  };
}
