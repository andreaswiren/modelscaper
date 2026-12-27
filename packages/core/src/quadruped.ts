import * as THREE from 'three';
import type { AssetSpec, StyleConfig } from '@modelscaper/schema';
import { attachOutlineIfNeeded, createStyledMaterial } from './styles';

export interface QuadrupedRigHandle {
  root: THREE.Group;
  bones: Record<string, THREE.Object3D>;
  meshes: THREE.Mesh[];
  setWireframe: (enabled: boolean) => void;
  setWeightView: (enabled: boolean) => void;
}

function quadPart(geo: THREE.BufferGeometry, hex: string, style: StyleConfig, weightColor: string): THREE.Mesh {
  const mat = createStyledMaterial(hex, style, { roughness: 0.72, metalness: 0.04 });
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  m.receiveShadow = true;
  m.userData.originalMaterial = mat;
  m.userData.weightGroupColor = weightColor;
  attachOutlineIfNeeded(m, style);
  return m;
}

export function buildQuadrupedWolf(spec: AssetSpec): QuadrupedRigHandle {
  const root = new THREE.Group();
  root.name = `quadruped_${spec.id}`;
  const bones: Record<string, THREE.Object3D> = {};
  const meshes: THREE.Mesh[] = [];
  const style = spec.style;
  const scale = (spec.measurements.heightM || 1.1) / 1.75 * 1.45;

  const furPrimary = '#64748b';
  const furBelly = '#cbd5e1';
  const furDark = '#334155';

  const addM = (m: THREE.Mesh) => {
    meshes.push(m);
    return m;
  };

  const pelvis = new THREE.Group();
  pelvis.name = 'pelvis';
  pelvis.position.set(0, 0.72 * scale, -0.22 * scale);
  root.add(pelvis);
  bones.pelvis = pelvis;

  const hindBody = addM(quadPart(new THREE.CapsuleGeometry(0.18 * scale, 0.36 * scale, 6, 12), furPrimary, style, '#f97316'));
  hindBody.rotation.x = Math.PI / 2;
  pelvis.add(hindBody);

  const spine = new THREE.Group();
  spine.name = 'spine';
  spine.position.set(0, 0.03 * scale, 0.3 * scale);
  pelvis.add(spine);
  bones.spine = spine;

  const chest = addM(quadPart(new THREE.CapsuleGeometry(0.21 * scale, 0.36 * scale, 6, 12), furPrimary, style, '#3b82f6'));
  chest.rotation.x = Math.PI / 2;
  chest.position.z = 0.2 * scale;
  spine.add(chest);

  const belly = addM(quadPart(new THREE.SphereGeometry(0.16 * scale, 10, 10), furBelly, style, '#22c55e'));
  belly.scale.set(0.95, 0.72, 1.8);
  belly.position.set(0, -0.07 * scale, 0.14 * scale);
  spine.add(belly);

  // Neck & Head & Ears & Jaw
  const neck = new THREE.Group();
  neck.name = 'neck';
  neck.position.set(0, 0.1 * scale, 0.42 * scale);
  spine.add(neck);
  bones.neck = neck;

  const neckMesh = addM(quadPart(new THREE.CapsuleGeometry(0.11 * scale, 0.2 * scale, 6, 10), furPrimary, style, '#a855f7'));
  neckMesh.rotation.x = Math.PI * 0.28;
  neckMesh.position.set(0, 0.09 * scale, 0.08 * scale);
  neck.add(neckMesh);

  const head = new THREE.Group();
  head.name = 'head';
  head.position.set(0, 0.2 * scale, 0.18 * scale);
  neck.add(head);
  bones.head = head;

  const skull = addM(quadPart(new THREE.SphereGeometry(0.14 * scale, 12, 12), furPrimary, style, '#ec4899'));
  skull.scale.set(0.95, 0.9, 1.15);
  head.add(skull);

  const snout = addM(quadPart(new THREE.BoxGeometry(0.11 * scale, 0.09 * scale, 0.22 * scale), furBelly, style, '#f43f5e'));
  snout.position.set(0, -0.02 * scale, 0.18 * scale);
  head.add(snout);

  const nose = addM(quadPart(new THREE.SphereGeometry(0.03 * scale, 8, 8), '#0f172a', style, '#0f172a'));
  nose.position.set(0, 0.01 * scale, 0.29 * scale);
  head.add(nose);

  const jaw = new THREE.Group();
  jaw.name = 'jaw';
  jaw.position.set(0, -0.06 * scale, 0.1 * scale);
  head.add(jaw);
  bones.jaw = jaw;
  const jawMesh = addM(quadPart(new THREE.BoxGeometry(0.09 * scale, 0.04 * scale, 0.18 * scale), furBelly, style, '#fb7185'));
  jawMesh.position.z = 0.08 * scale;
  jaw.add(jawMesh);

  // Ears & Eyes
  for (const side of [-1, 1]) {
    const ear = addM(quadPart(new THREE.ConeGeometry(0.055 * scale, 0.14 * scale, 6), furDark, style, '#c084fc'));
    ear.position.set(side * 0.085 * scale, 0.15 * scale, -0.02 * scale);
    ear.rotation.z = -side * 0.2;
    head.add(ear);

    const eye = addM(quadPart(new THREE.SphereGeometry(0.024 * scale, 8, 8), '#f59e0b', style, '#eab308'));
    eye.position.set(side * 0.078 * scale, 0.04 * scale, 0.11 * scale);
    head.add(eye);
  }

  // Tail (2 segments)
  const tail1 = new THREE.Group();
  tail1.name = 'tail_1';
  tail1.position.set(0, 0.04 * scale, -0.25 * scale);
  pelvis.add(tail1);
  bones.tail_1 = tail1;
  const tail1Mesh = addM(quadPart(new THREE.CapsuleGeometry(0.055 * scale, 0.26 * scale, 6, 8), furDark, style, '#f59e0b'));
  tail1Mesh.rotation.x = Math.PI * 0.68;
  tail1Mesh.position.set(0, -0.06 * scale, -0.15 * scale);
  tail1.add(tail1Mesh);

  const tail2 = new THREE.Group();
  tail2.name = 'tail_2';
  tail2.position.set(0, -0.12 * scale, -0.28 * scale);
  tail1.add(tail2);
  bones.tail_2 = tail2;
  const tail2Mesh = addM(quadPart(new THREE.ConeGeometry(0.06 * scale, 0.28 * scale, 8), furBelly, style, '#fbbf24'));
  tail2Mesh.rotation.x = -Math.PI * 0.6;
  tail2Mesh.position.set(0, -0.04 * scale, -0.12 * scale);
  tail2.add(tail2Mesh);

  // 4 Articulated Legs
  const buildQuadLeg = (key: string, parent: THREE.Object3D, x: number, z: number) => {
    const upper = new THREE.Group();
    upper.name = `${key}_upper`;
    upper.position.set(x * scale, -0.06 * scale, z * scale);
    parent.add(upper);
    bones[`${key}_upper`] = upper;

    const uMesh = addM(quadPart(new THREE.CapsuleGeometry(0.058 * scale, 0.26 * scale, 6, 10), furPrimary, style, '#06b6d4'));
    uMesh.position.y = -0.17 * scale;
    upper.add(uMesh);

    const lower = new THREE.Group();
    lower.name = `${key}_lower`;
    lower.position.set(0, -0.34 * scale, 0);
    upper.add(lower);
    bones[`${key}_lower`] = lower;

    const lMesh = addM(quadPart(new THREE.CapsuleGeometry(0.042 * scale, 0.24 * scale, 6, 10), furDark, style, '#6366f1'));
    lMesh.position.y = -0.15 * scale;
    lower.add(lMesh);

    const paw = addM(quadPart(new THREE.BoxGeometry(0.09 * scale, 0.055 * scale, 0.12 * scale), furBelly, style, '#ec4899'));
    paw.position.set(0, -0.31 * scale, 0.03 * scale);
    lower.add(paw);
  };

  buildQuadLeg('fl', spine, 0.14, 0.3);
  buildQuadLeg('fr', spine, -0.14, 0.3);
  buildQuadLeg('bl', pelvis, 0.14, -0.12);
  buildQuadLeg('br', pelvis, -0.14, -0.12);

  return {
    root,
    bones,
    meshes,
    setWireframe(enabled: boolean) {
      for (const m of meshes) {
        const mat = m.material as THREE.MeshStandardMaterial;
        if ('wireframe' in mat) mat.wireframe = enabled;
      }
    },
    setWeightView(enabled: boolean) {
      for (const m of meshes) {
        m.material = enabled
          ? new THREE.MeshBasicMaterial({ color: m.userData.weightGroupColor || '#38bdf8' })
          : m.userData.originalMaterial;
      }
    }
  };
}
