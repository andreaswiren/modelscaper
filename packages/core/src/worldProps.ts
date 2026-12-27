import * as THREE from 'three';
import type { StyleConfig } from '@modelscaper/schema';
import { attachOutlineIfNeeded, createStyledMaterial } from './styles';

export type UniversalPropKind =
  | 'bush'
  | 'cloud'
  | 'planet'
  | 'cave'
  | 'building'
  | 'vehicle'
  | 'furniture'
  | 'chest';

export interface WorldPropHandle {
  root: THREE.Group;
  update?: (timeSec: number) => void;
  setWireframe: (enabled: boolean) => void;
}

interface PropPartOpts {
  metalness?: number;
  roughness?: number;
  emissive?: string;
  emissiveIntensity?: number;
  outline?: boolean;
  doubleSided?: boolean;
  opacity?: number;
}

function seededRandom(seed: number): () => number {
  let s = Math.floor(Math.abs(seed)) % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function jitterGeometry(geo: THREE.BufferGeometry, amount: number, rand: () => number): THREE.BufferGeometry {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const scale = 1 + (rand() - 0.5) * 2 * amount;
    pos.setXYZ(i, vx * scale, vy * scale, vz * scale);
  }
  geo.computeVertexNormals();
  return geo;
}

export function buildUniversalWorldProp(
  kind: UniversalPropKind,
  seed: number,
  style: StyleConfig
): WorldPropHandle {
  const root = new THREE.Group();
  root.name = `world_prop_${kind}_${seed}`;
  const rand = seededRandom(seed + 13);
  const meshes: THREE.Mesh[] = [];
  const matCache = new Map<string, THREE.Material>();

  const getMat = (hex: string, opts: PropPartOpts = {}, forceUnique = false): THREE.Material => {
    const key = [
      hex,
      opts.metalness ?? '',
      opts.roughness ?? '',
      opts.emissive ?? '',
      opts.emissiveIntensity ?? '',
      opts.doubleSided ? '2s' : '1s',
      opts.opacity ?? 1
    ].join('|');
    if (!forceUnique) {
      const cached = matCache.get(key);
      if (cached) return cached;
    }

    const mat = createStyledMaterial(hex, style, {
      metalness: opts.metalness,
      roughness: opts.roughness,
      emissive: opts.emissive,
      emissiveIntensity: opts.emissiveIntensity
    });
    if (opts.doubleSided) mat.side = THREE.DoubleSide;
    if (opts.opacity !== undefined && opts.opacity < 1) {
      mat.transparent = true;
      mat.opacity = opts.opacity;
    }
    if (!forceUnique) matCache.set(key, mat);
    return mat;
  };

  const mk = (
    geo: THREE.BufferGeometry,
    hex: string,
    opts: PropPartOpts = {},
    forceUnique = false
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(geo, getMat(hex, opts, forceUnique));
    mesh.castShadow = opts.opacity === undefined || opts.opacity >= 0.7;
    mesh.receiveShadow = true;
    if (opts.outline !== false) {
      attachOutlineIfNeeded(mesh, style);
    }
    meshes.push(mesh);
    return mesh;
  };

  const stepTime = (timeSec: number): number =>
    style.steppedFps > 0 ? Math.floor(timeSec * style.steppedFps) / style.steppedFps : timeSec;

  let update: ((timeSec: number) => void) | undefined;

  if (kind === 'bush') {
    // 1. BUSH — Seeded leafy shrub with blossoms/berries & layered wind sway (grounded at Y=0)
    const woodyBase = mk(new THREE.CylinderGeometry(0.14, 0.22, 0.24, 7), '#573619', { roughness: 0.92 });
    woodyBase.position.y = 0.12;
    root.add(woodyBase);

    const swayGroup = new THREE.Group();
    swayGroup.position.y = 0.22;
    root.add(swayGroup);

    const greens =
      style.look === 'soft'
        ? ['#86efac', '#4ade80', '#6ee7b7']
        : ['#15803d', '#16a34a', '#166534', '#22c55e'];
    const blossomPalette = ['#f43f5e', '#fbbf24', '#c084fc', '#fb7185', '#f97316'];
    const blossomHex = blossomPalette[Math.floor(rand() * blossomPalette.length)];
    const hasFlowers = rand() > 0.35;

    const clusterCount = 7 + Math.floor(rand() * 4);
    const upperClusters: { mesh: THREE.Object3D; phase: number }[] = [];

    // Central crown cluster
    const crownGeo = jitterGeometry(new THREE.IcosahedronGeometry(0.46, 1), 0.14, rand);
    const crown = mk(crownGeo, greens[0], { roughness: 0.84 });
    crown.scale.set(1.12, 0.86, 1.08);
    crown.position.set(0, 0.36, 0);
    swayGroup.add(crown);
    upperClusters.push({ mesh: crown, phase: 0 });

    for (let i = 0; i < clusterCount; i++) {
      const angle = (i / clusterCount) * Math.PI * 2 + (rand() - 0.5) * 0.4;
      const dist = 0.28 + rand() * 0.26;
      const r = 0.26 + rand() * 0.16;
      const geo = jitterGeometry(new THREE.IcosahedronGeometry(r, 1), 0.15, rand);
      const hex = greens[Math.floor(rand() * greens.length)];
      const puff = mk(geo, hex, { roughness: 0.84 });
      const py = Math.max(r * 0.85, 0.2 + rand() * 0.34);
      puff.position.set(Math.cos(angle) * dist, py, Math.sin(angle) * dist);
      puff.scale.set(1.1, 0.85 + rand() * 0.2, 1.05);
      swayGroup.add(puff);
      upperClusters.push({ mesh: puff, phase: angle });

      // Nest blossoms or berries along outer crown
      const accentCount = 1 + Math.floor(rand() * 2);
      for (let b = 0; b < accentCount; b++) {
        const ba = angle + (rand() - 0.5) * 0.6;
        const br = r * 0.88;
        if (hasFlowers) {
          const flower = mk(new THREE.OctahedronGeometry(0.055, 0), blossomHex, {
            roughness: 0.5,
            emissive: blossomHex,
            emissiveIntensity: 0.12
          });
          flower.scale.set(1.1, 0.55, 1.1);
          flower.position.set(
            puff.position.x + Math.cos(ba) * br,
            puff.position.y + r * 0.55,
            puff.position.z + Math.sin(ba) * br
          );
          swayGroup.add(flower);
        } else {
          const berry = mk(new THREE.SphereGeometry(0.036, 6, 6), '#dc2626', { roughness: 0.28 });
          berry.position.set(
            puff.position.x + Math.cos(ba) * br,
            puff.position.y + r * 0.4,
            puff.position.z + Math.sin(ba) * br
          );
          swayGroup.add(berry);
        }
      }
    }

    update = (timeSec: number) => {
      const t = stepTime(timeSec);
      swayGroup.rotation.z = Math.sin(t * 1.9 + seed) * 0.055;
      swayGroup.rotation.x = Math.cos(t * 1.4 + seed) * 0.035;
      for (const c of upperClusters) {
        c.mesh.rotation.z = Math.sin(t * 2.8 + c.phase) * 0.04;
      }
    };
  } else if (kind === 'cloud') {
    // 2. CLOUD — Stylized multi-puff volumetric floating game cloud centered cleanly at Y=1.4
    const cloudGroup = new THREE.Group();
    cloudGroup.position.set(0, 1.4, 0);
    root.add(cloudGroup);

    const cloudWhite = '#f8fafc';
    const cloudUnder = '#dbeafe';

    // Flat-ish shadowed cumulus underside pillow
    const under = mk(new THREE.SphereGeometry(0.75, 14, 10), cloudUnder, { roughness: 0.92 });
    under.scale.set(1.85, 0.42, 0.95);
    under.position.set(0, -0.18, 0);
    cloudGroup.add(under);

    // Billowy overlapping cumulus crown puffs
    const puffSpecs: [number, number, number, number][] = [
      [0, 0.26, 0, 0.62],
      [-0.64, 0.08, 0.08, 0.52],
      [0.66, 0.1, -0.05, 0.5],
      [-1.12, -0.08, -0.04, 0.36],
      [1.14, -0.06, 0.06, 0.38],
      [-0.3, 0.16, 0.36, 0.42],
      [0.34, 0.14, -0.34, 0.4],
      [0.14, 0.38, -0.1, 0.38]
    ];

    const puffs: THREE.Mesh[] = [];
    for (const [px, py, pz, pr] of puffSpecs) {
      const jitterX = (rand() - 0.5) * 0.16;
      const jitterY = (rand() - 0.5) * 0.08;
      const radius = pr * (0.92 + rand() * 0.18);
      const puff = mk(new THREE.IcosahedronGeometry(radius, 2), cloudWhite, { roughness: 0.9 });
      puff.position.set(px + jitterX, py + jitterY, pz);
      puff.scale.set(1.06, 0.92, 0.96);
      cloudGroup.add(puff);
      puffs.push(puff);
    }

    // Small trailing floating wisp
    const wisp = mk(new THREE.IcosahedronGeometry(0.24, 1), cloudWhite, { roughness: 0.9 });
    wisp.scale.set(1.3, 0.78, 0.9);
    wisp.position.set(1.58, -0.18, 0.22);
    cloudGroup.add(wisp);

    update = (timeSec: number) => {
      const t = stepTime(timeSec);
      cloudGroup.position.x = Math.sin(t * 0.55 + seed) * 0.24;
      cloudGroup.position.y = 1.4 + Math.sin(t * 1.15 + seed) * 0.11;
      cloudGroup.position.z = Math.cos(t * 0.42 + seed) * 0.12;
      cloudGroup.rotation.y = Math.sin(t * 0.35) * 0.08;
      const breathe = 1 + Math.sin(t * 1.6) * 0.025;
      puffs[0].scale.set(1.06 * breathe, 0.92 * breathe, 0.96 * breathe);
      wisp.position.x = 1.58 + Math.sin(t * 1.4) * 0.08;
    };
  } else if (kind === 'planet') {
    // 3. PLANET — Rotating planet centered at Y=1.4 with axial tilt, orbital rings, glowing halo & orbiting moon
    const system = new THREE.Group();
    system.position.set(0, 1.4, 0);
    root.add(system);

    const themes = [
      { ocean: '#1d4ed8', land: '#16a34a', ice: '#f8fafc', ring: '#fcd34d', halo: '#38bdf8' },
      { ocean: '#9a3412', land: '#ea580c', ice: '#fed7aa', ring: '#fbbf24', halo: '#fb923c' },
      { ocean: '#4c1d95', land: '#0d9488', ice: '#e0f2fe', ring: '#c084fc', halo: '#a855f7' },
      { ocean: '#0f766e', land: '#84cc16', ice: '#f1f5f9', ring: '#67e8f9', halo: '#2dd4bf' }
    ];
    const theme = themes[Math.floor(rand() * themes.length)];

    // Axial tilt container (~23 degrees)
    const tiltAxis = new THREE.Group();
    tiltAxis.rotation.z = 0.38;
    tiltAxis.rotation.x = 0.16;
    system.add(tiltAxis);

    const spinGroup = new THREE.Group();
    tiltAxis.add(spinGroup);

    const planetR = 0.72;
    const globe = mk(new THREE.IcosahedronGeometry(planetR, 3), theme.ocean, {
      roughness: 0.58,
      metalness: 0.08
    });
    spinGroup.add(globe);

    // Sculpted raised continent patches around the globe
    const continentCount = 7 + Math.floor(rand() * 4);
    for (let i = 0; i < continentCount; i++) {
      const phi = Math.acos(2 * rand() - 1) * 0.72 + Math.PI * 0.14;
      const theta = rand() * Math.PI * 2;
      const patchR = 0.16 + rand() * 0.18;
      const patch = mk(new THREE.IcosahedronGeometry(patchR, 1), theme.land, {
        roughness: 0.82,
        outline: false
      });
      const nx = Math.sin(phi) * Math.cos(theta);
      const ny = Math.cos(phi);
      const nz = Math.sin(phi) * Math.sin(theta);
      patch.position.set(nx * (planetR - patchR * 0.65), ny * (planetR - patchR * 0.65), nz * (planetR - patchR * 0.65));
      patch.lookAt(nx * 3, ny * 3, nz * 3);
      patch.scale.set(1.25, 0.9, 0.45);
      spinGroup.add(patch);
    }

    // Polar ice caps
    for (const pole of [-1, 1]) {
      const cap = mk(new THREE.SphereGeometry(0.28, 12, 8), theme.ice, { roughness: 0.75, outline: false });
      cap.scale.set(1.1, 0.35, 1.1);
      cap.position.y = pole * (planetR - 0.05);
      spinGroup.add(cap);
    }

    // Glowing translucent atmosphere halo (no BackSide outline so planet stays visible!)
    const halo = mk(new THREE.SphereGeometry(planetR * 1.13, 20, 14), theme.halo, {
      emissive: theme.halo,
      emissiveIntensity: 0.65,
      opacity: 0.22,
      outline: false
    });
    tiltAxis.add(halo);

    // Multi-band tilted planetary orbital rings
    const ringOuter = mk(new THREE.RingGeometry(1.02, 1.48, 42), theme.ring, {
      roughness: 0.45,
      emissive: theme.ring,
      emissiveIntensity: 0.18,
      doubleSided: true,
      opacity: 0.72,
      outline: false
    });
    ringOuter.rotation.x = Math.PI / 2;
    tiltAxis.add(ringOuter);

    const ringInner = mk(new THREE.RingGeometry(0.86, 0.97, 36), theme.ice, {
      roughness: 0.4,
      doubleSided: true,
      opacity: 0.55,
      outline: false
    });
    ringInner.rotation.x = Math.PI / 2;
    tiltAxis.add(ringInner);

    // Orbiting cratered moon
    const moonOrbit = new THREE.Group();
    moonOrbit.rotation.z = -0.22;
    moonOrbit.rotation.x = 0.14;
    system.add(moonOrbit);

    const moonGeo = jitterGeometry(new THREE.IcosahedronGeometry(0.18, 2), 0.08, rand);
    const moon = mk(moonGeo, '#cbd5e1', { roughness: 0.88 });
    moon.position.set(1.62, 0.12, 0);
    moonOrbit.add(moon);

    update = (timeSec: number) => {
      const t = stepTime(timeSec);
      spinGroup.rotation.y = t * 0.45;
      moonOrbit.rotation.y = t * 0.75 + seed;
      moon.rotation.y = -t * 0.6;
      system.position.y = 1.4 + Math.sin(t * 1.1) * 0.06;
    };
  } else if (kind === 'cave') {
    // 4. CAVE — Rocky cavern archway with stalactites, glowing arcane crystals & dark rocky interior (grounded at Y=0)
    const rockDark = '#44403c';
    const rockMid = '#57534e';
    const rockLight = '#78716c';
    const crystalPalette = ['#38bdf8', '#a855f7', '#2dd4bf', '#f43f5e'];
    const crystalHex = crystalPalette[Math.floor(rand() * crystalPalette.length)];

    // Dark recessed cavern interior shell
    const interior = mk(new THREE.CylinderGeometry(1.18, 1.38, 2.2, 12, 1, false, 0, Math.PI), '#0c0a09', {
      roughness: 0.98,
      doubleSided: true,
      outline: false
    });
    interior.rotation.y = Math.PI / 2;
    interior.scale.set(1.1, 1.0, 1.25);
    interior.position.set(0, 1.1, -0.35);
    root.add(interior);

    // Dark cavern floor
    const floor = mk(new THREE.CircleGeometry(1.65, 16), '#1c1917', { roughness: 0.96, outline: false });
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0.015, -0.2);
    root.add(floor);

    // Archway rocky boulders forming left pillar, right pillar, and craggy overhang
    const archBoulders: [number, number, number, number, string][] = [
      [-1.35, 0.55, 0.25, 0.72, rockDark],
      [-1.28, 1.35, 0.12, 0.68, rockMid],
      [-0.95, 2.02, 0.08, 0.64, rockLight],
      [0.0, 2.32, 0.12, 0.78, rockMid],
      [0.95, 2.04, 0.08, 0.65, rockLight],
      [1.28, 1.32, 0.14, 0.68, rockMid],
      [1.35, 0.55, 0.25, 0.72, rockDark],
      // Rear mountain mass backing the arch
      [-1.05, 0.95, -0.95, 0.92, rockDark],
      [1.05, 0.95, -0.95, 0.92, rockDark],
      [0.0, 1.65, -1.25, 1.12, rockDark]
    ];

    for (const [bx, by, bz, br, hex] of archBoulders) {
      const geo = jitterGeometry(new THREE.DodecahedronGeometry(br, 1), 0.18, rand);
      const bake = new THREE.Matrix4().compose(
        new THREE.Vector3(bx + (rand() - 0.5) * 0.12, by, bz + (rand() - 0.5) * 0.12),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rand() * 0.5, rand() * Math.PI, rand() * 0.4)),
        new THREE.Vector3(1.1, 0.95, 1.15)
      );
      geo.applyMatrix4(bake);
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        if (pos.getY(i) < 0) pos.setY(i, 0);
      }
      geo.computeVertexNormals();
      geo.computeBoundingBox();
      const boulder = mk(geo, hex, { roughness: 0.92 });
      root.add(boulder);
    }

    // Hanging Stalactites along the brow
    for (let i = -2; i <= 2; i++) {
      const h = 0.34 + rand() * 0.36;
      const stal = mk(new THREE.ConeGeometry(0.08 + rand() * 0.05, h, 6), rockLight, { roughness: 0.88 });
      stal.rotation.x = Math.PI;
      stal.position.set(i * 0.34 + (rand() - 0.5) * 0.1, 1.98 - Math.abs(i) * 0.14 - h * 0.35, 0.22);
      root.add(stal);
    }

    // Glowing Arcane Crystal Clusters
    const crystalMats: THREE.Material[] = [];
    const clusterAnchors: [number, number, number, number][] = [
      [-0.95, 0.0, 0.48, 0.22],
      [0.98, 0.0, 0.42, -0.25],
      [-0.58, 0.0, -0.32, 0.14],
      [0.64, 0.0, -0.28, -0.18]
    ];
    for (const [cx, cy, cz, lean] of clusterAnchors) {
      for (let k = 0; k < 3; k++) {
        const ch = 0.28 + rand() * 0.36;
        const crystal = mk(
          new THREE.ConeGeometry(0.065 + rand() * 0.03, ch, 6),
          crystalHex,
          {
            roughness: 0.18,
            metalness: 0.15,
            emissive: crystalHex,
            emissiveIntensity: 0.95
          },
          true
        );
        crystal.position.set(cx + (k - 1) * 0.09, cy + ch * 0.45, cz + (rand() - 0.5) * 0.1);
        crystal.rotation.set((rand() - 0.5) * 0.35, rand() * Math.PI, lean + (k - 1) * 0.25);
        root.add(crystal);
        crystalMats.push(crystal.material as THREE.Material);
      }
    }

    update = (timeSec: number) => {
      const t = stepTime(timeSec);
      for (let i = 0; i < crystalMats.length; i++) {
        const mat = crystalMats[i] as THREE.MeshStandardMaterial | THREE.MeshToonMaterial;
        if ('emissiveIntensity' in mat) {
          mat.emissiveIntensity = 0.72 + Math.sin(t * 2.4 + i * 0.8) * 0.38;
        }
      }
    };
  } else if (kind === 'building') {
    // 5. BUILDING — Multi-story game building with lit windows, wrought-iron balcony, doors, cornice & rooftop details (Y=0)
    const wallPalettes = [
      { base: '#64748b', upper: '#e7e5e4', trim: '#334155', roof: '#991b1b' },
      { base: '#57534e', upper: '#fed7aa', trim: '#44403c', roof: '#1e3a8a' },
      { base: '#475569', upper: '#cbd5e1', trim: '#1e293b', roof: '#0f766e' }
    ];
    const pal = wallPalettes[Math.floor(rand() * wallPalettes.length)];
    const stories = 2 + Math.floor(rand() * 2); // 2 or 3 upper stories -> 3–4 total floors
    const width = 3.2;
    const depth = 2.6;
    const floorH = 1.25;
    const totalH = stories * floorH;

    // Ground-floor stone masonry base
    const groundBase = mk(new THREE.BoxGeometry(width + 0.12, floorH, depth + 0.12), pal.base, { roughness: 0.88 });
    groundBase.position.y = floorH * 0.5;
    root.add(groundBase);

    // Upper stories facade
    const upperH = (stories - 1) * floorH;
    if (upperH > 0) {
      const upperWall = mk(new THREE.BoxGeometry(width, upperH, depth), pal.upper, { roughness: 0.8 });
      upperWall.position.y = floorH + upperH * 0.5;
      root.add(upperWall);
    }

    // Horizontal stone cornice bands between stories & roofline
    for (let s = 1; s <= stories; s++) {
      const cornice = mk(new THREE.BoxGeometry(width + 0.24, 0.14, depth + 0.24), pal.trim, { roughness: 0.82 });
      cornice.position.y = s * floorH;
      root.add(cornice);
    }

    // Entrance stoop + framed wooden double doors + brass handles
    const stoop = mk(new THREE.BoxGeometry(1.24, 0.14, 0.56), pal.trim, { roughness: 0.9 });
    stoop.position.set(0, 0.07, depth * 0.5 + 0.24);
    root.add(stoop);

    const doorFrame = mk(new THREE.BoxGeometry(1.02, 1.06, 0.14), pal.trim, { roughness: 0.82 });
    doorFrame.position.set(0, 0.62, depth * 0.5 + 0.04);
    root.add(doorFrame);

    const doorPanel = mk(new THREE.BoxGeometry(0.84, 0.96, 0.16), '#78350f', { roughness: 0.78 });
    doorPanel.position.set(0, 0.58, depth * 0.5 + 0.06);
    root.add(doorPanel);

    for (const side of [-1, 1]) {
      const handle = mk(new THREE.SphereGeometry(0.032, 7, 7), '#eab308', { metalness: 0.85, roughness: 0.22 });
      handle.position.set(side * 0.08, 0.56, depth * 0.5 + 0.16);
      root.add(handle);
    }

    // Warm porch lantern
    const lanternMat = getMat(
      '#fde047',
      { emissive: '#f59e0b', emissiveIntensity: 1.25, roughness: 0.2 },
      true
    );
    const lantern = new THREE.Mesh(new THREE.OctahedronGeometry(0.075, 0), lanternMat);
    lantern.position.set(0.66, 0.98, depth * 0.5 + 0.16);
    meshes.push(lantern);
    root.add(lantern);

    // Lit windows on all upper floors (front + sides)
    const winMat = getMat('#fef08a', { emissive: '#f59e0b', emissiveIntensity: 0.95, roughness: 0.2 }, true);
    const addWindow = (wx: number, wy: number, wz: number, rotY = 0) => {
      const wg = new THREE.Group();
      wg.position.set(wx, wy, wz);
      wg.rotation.y = rotY;
      const frame = mk(new THREE.BoxGeometry(0.56, 0.68, 0.09), pal.trim, { roughness: 0.78 });
      const glass = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.56, 0.11), winMat);
      meshes.push(glass);
      const sill = mk(new THREE.BoxGeometry(0.64, 0.08, 0.18), pal.trim, { roughness: 0.85 });
      sill.position.y = -0.34;
      wg.add(frame, glass, sill);
      root.add(wg);
    };

    // Ground floor flanking windows
    addWindow(-1.05, 0.68, depth * 0.5 + 0.06);
    addWindow(1.05, 0.68, depth * 0.5 + 0.06);

    // Upper floor windows
    for (let s = 1; s < stories; s++) {
      const wy = s * floorH + 0.64;
      for (const wx of [-1.0, 0, 1.0]) {
        addWindow(wx, wy, depth * 0.5 + 0.01);
      }
      // Side windows
      for (const side of [-1, 1]) {
        addWindow(side * (width * 0.5 + 0.01), wy, -0.55, side * (Math.PI / 2));
        addWindow(side * (width * 0.5 + 0.01), wy, 0.55, side * (Math.PI / 2));
      }
    }

    // 2nd-story projecting Balcony with wrought-iron railings
    const balconyY = floorH + 0.08;
    const balcDeck = mk(new THREE.BoxGeometry(1.56, 0.12, 0.62), pal.trim, { roughness: 0.82 });
    balcDeck.position.set(0, balconyY, depth * 0.5 + 0.31);
    root.add(balcDeck);

    const railTop = mk(new THREE.BoxGeometry(1.56, 0.055, 0.055), '#1e293b', { metalness: 0.75, roughness: 0.35 });
    railTop.position.set(0, balconyY + 0.44, depth * 0.5 + 0.58);
    root.add(railTop);
    for (let p = -3; p <= 3; p++) {
      const post = mk(new THREE.CylinderGeometry(0.018, 0.018, 0.42, 6), '#1e293b', { metalness: 0.75, roughness: 0.35 });
      post.position.set(p * 0.24, balconyY + 0.23, depth * 0.5 + 0.58);
      root.add(post);
    }

    // Rooftop details: pitched hip roof or parapet + chimney + penthouse hatch
    const roofCap = mk(new THREE.ConeGeometry(2.35, 1.05, 4), pal.roof, { roughness: 0.76 });
    roofCap.rotation.y = Math.PI / 4;
    roofCap.scale.set(1.06, 1, 0.88);
    roofCap.position.y = totalH + 0.58;
    root.add(roofCap);

    const chimney = mk(new THREE.BoxGeometry(0.42, 0.95, 0.42), pal.base, { roughness: 0.9 });
    chimney.position.set(0.88, totalH + 0.7, -0.52);
    root.add(chimney);

    const chimneyCap = mk(new THREE.BoxGeometry(0.52, 0.1, 0.52), pal.trim, { roughness: 0.85 });
    chimneyCap.position.set(0.88, totalH + 1.2, -0.52);
    root.add(chimneyCap);

    update = (timeSec: number) => {
      const t = stepTime(timeSec);
      const glow = 0.85 + Math.sin(t * 2.1 + seed) * 0.12 + Math.sin(t * 5.7) * 0.04;
      if ('emissiveIntensity' in winMat) {
        (winMat as THREE.MeshStandardMaterial).emissiveIntensity = glow;
      }
      if ('emissiveIntensity' in lanternMat) {
        (lanternMat as THREE.MeshStandardMaterial).emissiveIntensity = glow * 1.25;
      }
    };
  } else if (kind === 'vehicle') {
    // 6. VEHICLE — Stylized off-road / sci-fi game rover with spinning wheels, glowing headlights & cockpit canopy (Y=0)
    const bodyColors = ['#d97706', '#dc2626', '#2563eb', '#4d7c0f', '#e2e8f0'];
    const paintHex = bodyColors[Math.floor(rand() * bodyColors.length)];
    const chassisDark = '#1e293b';
    const trimMetal = '#64748b';
    const wheelR = 0.38;

    const chassisGroup = new THREE.Group();
    chassisGroup.position.y = wheelR + 0.08;
    root.add(chassisGroup);

    // Lower rugged underbody & armored skidplate
    const underbody = mk(new THREE.BoxGeometry(1.48, 0.24, 2.74), chassisDark, { metalness: 0.62, roughness: 0.44 });
    underbody.position.y = 0.08;
    chassisGroup.add(underbody);

    // Sculpted rover hood & body shell
    const hull = mk(new THREE.BoxGeometry(1.56, 0.42, 2.52), paintHex, { metalness: 0.35, roughness: 0.38 });
    hull.position.set(0, 0.36, -0.04);
    chassisGroup.add(hull);

    const hood = mk(new THREE.BoxGeometry(1.38, 0.22, 0.88), paintHex, { metalness: 0.35, roughness: 0.38 });
    hood.rotation.x = 0.14;
    hood.position.set(0, 0.56, 0.86);
    chassisGroup.add(hood);

    // Front bullbar bumper
    const bullbar = mk(new THREE.BoxGeometry(1.44, 0.14, 0.18), trimMetal, { metalness: 0.78, roughness: 0.3 });
    bullbar.position.set(0, 0.16, 1.44);
    chassisGroup.add(bullbar);

    // Armored Cockpit Canopy (tinted translucent glass + roll cage roof)
    const canopy = mk(new THREE.BoxGeometry(1.28, 0.46, 1.12), '#38bdf8', {
      roughness: 0.14,
      metalness: 0.2,
      emissive: '#0284c7',
      emissiveIntensity: 0.22,
      opacity: 0.68,
      outline: false
    });
    canopy.position.set(0, 0.78, 0.08);
    chassisGroup.add(canopy);

    const roofRack = mk(new THREE.BoxGeometry(1.34, 0.09, 1.18), chassisDark, { metalness: 0.7, roughness: 0.36 });
    roofRack.position.set(0, 1.04, 0.06);
    chassisGroup.add(roofRack);

    // Roof LED lightbar
    const lightbar = mk(new THREE.BoxGeometry(0.96, 0.075, 0.09), '#fef08a', {
      emissive: '#facc15',
      emissiveIntensity: 1.35,
      roughness: 0.15
    });
    lightbar.position.set(0, 1.09, 0.64);
    chassisGroup.add(lightbar);

    // Rear cargo equipment canisters
    for (const side of [-1, 1]) {
      const tank = mk(new THREE.CylinderGeometry(0.14, 0.14, 0.68, 10), trimMetal, {
        metalness: 0.75,
        roughness: 0.32
      });
      tank.rotation.x = Math.PI / 2;
      tank.position.set(side * 0.42, 0.68, -0.88);
      chassisGroup.add(tank);
    }

    // Glowing Dual Headlights & Red Taillights
    for (const side of [-1, 1]) {
      const headlight = mk(new THREE.CylinderGeometry(0.1, 0.1, 0.08, 10), '#fef08a', {
        emissive: '#fde047',
        emissiveIntensity: 1.4,
        roughness: 0.1
      });
      headlight.rotation.x = Math.PI / 2;
      headlight.position.set(side * 0.52, 0.42, 1.28);
      chassisGroup.add(headlight);

      const taillight = mk(new THREE.BoxGeometry(0.24, 0.1, 0.06), '#ef4444', {
        emissive: '#ef4444',
        emissiveIntensity: 1.2,
        roughness: 0.2
      });
      taillight.position.set(side * 0.54, 0.42, -1.32);
      chassisGroup.add(taillight);
    }

    // Flexible whip comms antenna
    const antennaPivot = new THREE.Group();
    antennaPivot.position.set(-0.62, 0.6, -1.16);
    chassisGroup.add(antennaPivot);
    const whip = mk(new THREE.CylinderGeometry(0.01, 0.018, 0.92, 6), trimMetal, { metalness: 0.8, roughness: 0.3 });
    whip.position.y = 0.46;
    antennaPivot.add(whip);

    // 4 Chunky Off-Road Spinning Wheels resting cleanly at Y = 0
    const wheels: THREE.Group[] = [];
    const wheelCoords: [number, number][] = [
      [-0.88, 0.92],
      [0.88, 0.92],
      [-0.88, -0.88],
      [0.88, -0.88]
    ];
    for (const [wx, wz] of wheelCoords) {
      const wheel = new THREE.Group();
      wheel.position.set(wx, wheelR, wz);
      root.add(wheel);

      const tire = mk(new THREE.CylinderGeometry(wheelR, wheelR, 0.28, 16), '#0f172a', { roughness: 0.88 });
      tire.rotation.z = Math.PI / 2;
      wheel.add(tire);

      const hub = mk(new THREE.CylinderGeometry(wheelR * 0.55, wheelR * 0.55, 0.31, 10), trimMetal, {
        metalness: 0.82,
        roughness: 0.28
      });
      hub.rotation.z = Math.PI / 2;
      wheel.add(hub);

      // Cross lug spokes so wheel spin is unmistakably visible!
      const spoke = mk(new THREE.BoxGeometry(0.33, 0.08, wheelR * 1.15), paintHex, { roughness: 0.4 });
      wheel.add(spoke);

      wheels.push(wheel);
    }

    update = (timeSec: number) => {
      const t = stepTime(timeSec);
      const wheelRot = t * 3.6;
      for (const w of wheels) {
        w.rotation.x = wheelRot;
      }
      chassisGroup.position.y = wheelR + 0.08 + Math.sin(t * 7.2) * 0.022;
      chassisGroup.rotation.z = Math.sin(t * 3.6) * 0.018;
      antennaPivot.rotation.x = -0.18 + Math.sin(t * 8.5) * 0.12;
    };
  } else if (kind === 'furniture') {
    // 7. FURNITURE — Tavern trestle table + 2 carved chairs + glowing lantern/candle & frothy ale mug (Y=0)
    const oakDark = '#57280b';
    const oakMid = '#78350f';
    const oakLight = '#92400e';
    const ironDark = '#334155';
    const brassHex = '#eab308';

    // Sturdy Tavern Table (top surface at Y = 0.78)
    const tabletop = mk(new THREE.BoxGeometry(1.56, 0.1, 0.96), oakMid, { roughness: 0.76 });
    tabletop.position.set(0, 0.73, 0);
    root.add(tabletop);

    for (const side of [-1, 1]) {
      const leg = mk(new THREE.BoxGeometry(0.12, 0.68, 0.64), oakDark, { roughness: 0.82 });
      leg.position.set(side * 0.58, 0.34, 0);
      root.add(leg);

      const footBar = mk(new THREE.BoxGeometry(0.18, 0.08, 0.82), oakDark, { roughness: 0.84 });
      footBar.position.set(side * 0.58, 0.04, 0);
      root.add(footBar);

      const cornerBand = mk(new THREE.BoxGeometry(0.14, 0.12, 0.98), ironDark, { metalness: 0.72, roughness: 0.4 });
      cornerBand.position.set(side * 0.73, 0.73, 0);
      root.add(cornerBand);
    }

    const stretcher = mk(new THREE.BoxGeometry(1.16, 0.09, 0.12), oakDark, { roughness: 0.82 });
    stretcher.position.set(0, 0.24, 0);
    root.add(stretcher);

    // 2 Matching Tavern Chairs (grounded cleanly at Y = 0)
    const buildChair = (x: number, z: number, rotY: number) => {
      const chair = new THREE.Group();
      chair.position.set(x, 0, z);
      chair.rotation.y = rotY;
      root.add(chair);

      const seat = mk(new THREE.BoxGeometry(0.48, 0.07, 0.48), oakLight, { roughness: 0.75 });
      seat.position.y = 0.46;
      chair.add(seat);

      for (const [lx, lz] of [
        [-0.19, -0.19],
        [0.19, -0.19],
        [-0.19, 0.19],
        [0.19, 0.19]
      ]) {
        const cLeg = mk(new THREE.BoxGeometry(0.06, 0.46, 0.06), oakDark, { roughness: 0.82 });
        cLeg.position.set(lx, 0.23, lz);
        chair.add(cLeg);
      }

      // Backrest uprights + slats
      for (const side of [-1, 1]) {
        const upright = mk(new THREE.BoxGeometry(0.06, 0.54, 0.06), oakDark, { roughness: 0.82 });
        upright.position.set(side * 0.19, 0.73, -0.19);
        chair.add(upright);
      }
      const slatTop = mk(new THREE.BoxGeometry(0.44, 0.12, 0.045), oakMid, { roughness: 0.78 });
      slatTop.position.set(0, 0.9, -0.19);
      const slatMid = mk(new THREE.BoxGeometry(0.42, 0.08, 0.04), oakMid, { roughness: 0.78 });
      slatMid.position.set(0, 0.68, -0.19);
      chair.add(slatTop, slatMid);
    };

    buildChair(-0.36, -0.68, 0.12 + (rand() - 0.5) * 0.18);
    buildChair(0.36, 0.7, Math.PI - 0.18 + (rand() - 0.5) * 0.18);

    // Tabletop Props: Brass Tavern Lantern/Candle + Frothy Ale Mug + Wooden Plate
    const candleHolder = mk(new THREE.CylinderGeometry(0.08, 0.1, 0.04, 10), brassHex, {
      metalness: 0.82,
      roughness: 0.28
    });
    candleHolder.position.set(-0.22, 0.8, 0.05);
    root.add(candleHolder);

    const wax = mk(new THREE.CylinderGeometry(0.04, 0.046, 0.2, 8), '#fef3c7', { roughness: 0.65 });
    wax.position.set(-0.22, 0.91, 0.05);
    root.add(wax);

    const flame = mk(
      new THREE.ConeGeometry(0.036, 0.11, 7),
      '#fb923c',
      {
        emissive: '#f97316',
        emissiveIntensity: 1.5,
        roughness: 0.1,
        outline: false
      },
      true
    );
    flame.position.set(-0.22, 1.06, 0.05);
    root.add(flame);

    // Frothy Ale Tankard / Mug
    const mug = mk(new THREE.CylinderGeometry(0.068, 0.078, 0.19, 10), oakLight, { roughness: 0.72 });
    mug.position.set(0.28, 0.875, 0.14);
    root.add(mug);

    const mugBand = mk(new THREE.TorusGeometry(0.075, 0.012, 6, 12), ironDark, { metalness: 0.78, roughness: 0.35 });
    mugBand.rotation.x = Math.PI / 2;
    mugBand.position.set(0.28, 0.85, 0.14);
    root.add(mugBand);

    const mugHandle = mk(new THREE.TorusGeometry(0.055, 0.014, 6, 10, Math.PI), oakDark, { roughness: 0.8 });
    mugHandle.rotation.z = -Math.PI / 2;
    mugHandle.position.set(0.35, 0.875, 0.14);
    root.add(mugHandle);

    const foam = mk(new THREE.SphereGeometry(0.068, 8, 6), '#fefce8', { roughness: 0.85, outline: false });
    foam.scale.set(1, 0.45, 1);
    foam.position.set(0.28, 0.975, 0.14);
    root.add(foam);

    // Wooden plate + cheese wedge
    const plate = mk(new THREE.CylinderGeometry(0.16, 0.13, 0.03, 12), oakMid, { roughness: 0.78 });
    plate.position.set(0.18, 0.795, -0.18);
    root.add(plate);

    const cheese = mk(new THREE.ConeGeometry(0.09, 0.075, 3), '#facc15', { roughness: 0.65 });
    cheese.position.set(0.18, 0.84, -0.18);
    root.add(cheese);

    update = (timeSec: number) => {
      const t = stepTime(timeSec);
      const flicker = 0.9 + Math.sin(t * 11.0 + seed) * 0.14 + Math.cos(t * 7.3) * 0.08;
      flame.scale.set(1, flicker, 1);
      flame.rotation.z = Math.sin(t * 6.5) * 0.12;
      const mat = flame.material as THREE.MeshStandardMaterial | THREE.MeshToonMaterial;
      if ('emissiveIntensity' in mat) {
        mat.emissiveIntensity = 1.25 + flicker * 0.35;
      }
    };
  } else {
    // 8. CHEST — Animated treasure chest with iron bands, gold coins & gems inside, and opening lid (Y=0)
    const oakHex = '#78350f';
    const ironHex = '#334155';
    const brassHex = '#eab308';
    const goldHex = '#facc15';

    const w = 1.18;
    const h = 0.54;
    const d = 0.76;

    // Hollow-feeling lower chest walls + solid base
    const bottom = mk(new THREE.BoxGeometry(w, 0.1, d), oakHex, { roughness: 0.8 });
    bottom.position.y = 0.05;
    const frontWall = mk(new THREE.BoxGeometry(w, h, 0.08), oakHex, { roughness: 0.78 });
    frontWall.position.set(0, h * 0.5, d * 0.5 - 0.04);
    const backWall = mk(new THREE.BoxGeometry(w, h, 0.08), oakHex, { roughness: 0.78 });
    backWall.position.set(0, h * 0.5, -d * 0.5 + 0.04);
    const leftWall = mk(new THREE.BoxGeometry(0.08, h, d - 0.12), oakHex, { roughness: 0.78 });
    leftWall.position.set(-w * 0.5 + 0.04, h * 0.5, 0);
    const rightWall = mk(new THREE.BoxGeometry(0.08, h, d - 0.12), oakHex, { roughness: 0.78 });
    rightWall.position.set(w * 0.5 - 0.04, h * 0.5, 0);
    root.add(bottom, frontWall, backWall, leftWall, rightWall);

    // Forged Iron Straps & Corner Bands
    for (const bx of [-w * 0.45, 0, w * 0.45]) {
      const bandF = mk(new THREE.BoxGeometry(0.085, h + 0.02, 0.03), ironHex, { metalness: 0.78, roughness: 0.36 });
      bandF.position.set(bx, h * 0.5, d * 0.5 + 0.01);
      const bandB = mk(new THREE.BoxGeometry(0.085, h + 0.02, 0.03), ironHex, { metalness: 0.78, roughness: 0.36 });
      bandB.position.set(bx, h * 0.5, -d * 0.5 - 0.01);
      root.add(bandF, bandB);
    }

    // Side Iron Carry Rings
    for (const side of [-1, 1]) {
      const ring = mk(new THREE.TorusGeometry(0.085, 0.018, 6, 12), ironHex, { metalness: 0.8, roughness: 0.35 });
      ring.rotation.y = Math.PI / 2;
      ring.position.set(side * (w * 0.5 + 0.02), 0.3, 0);
      root.add(ring);
    }

    // Ornate Brass Lock Plate on front
    const lockPlate = mk(new THREE.BoxGeometry(0.18, 0.22, 0.05), brassHex, { metalness: 0.86, roughness: 0.22 });
    lockPlate.position.set(0, h - 0.04, d * 0.5 + 0.025);
    root.add(lockPlate);

    // Heaped Gold Coin Mound + Glittering Individual Coins & Gems inside!
    const coinMound = mk(new THREE.SphereGeometry(0.42, 14, 10), goldHex, {
      metalness: 0.88,
      roughness: 0.2,
      emissive: '#ca8a04',
      emissiveIntensity: 0.28,
      outline: false
    });
    coinMound.scale.set(1.22, 0.48, 0.72);
    coinMound.position.set(0, 0.42, 0);
    root.add(coinMound);

    for (let c = 0; c < 18; c++) {
      const coin = mk(new THREE.CylinderGeometry(0.055, 0.055, 0.016, 8), goldHex, {
        metalness: 0.9,
        roughness: 0.16,
        emissive: '#f59e0b',
        emissiveIntensity: 0.22,
        outline: false
      });
      coin.position.set((rand() - 0.5) * 0.86, 0.46 + rand() * 0.16, (rand() - 0.5) * 0.48);
      coin.rotation.set((rand() - 0.5) * 0.9, rand() * Math.PI, (rand() - 0.5) * 0.9);
      root.add(coin);
    }

    // Sparkling Ruby, Emerald & Sapphire Gems nestled on top of the gold
    const gemColors = ['#ef4444', '#10b981', '#38bdf8'];
    for (let g = 0; g < 3; g++) {
      const gem = mk(new THREE.OctahedronGeometry(0.075, 0), gemColors[g], {
        metalness: 0.2,
        roughness: 0.1,
        emissive: gemColors[g],
        emissiveIntensity: 0.85
      });
      gem.position.set((g - 1) * 0.26, 0.58 + (g === 1 ? 0.04 : 0), (rand() - 0.5) * 0.18);
      gem.rotation.set(0.4, g * 0.9, 0.25);
      root.add(gem);
    }

    // Articulated Hinged Vaulted Barrel Lid along rear top edge
    const lidHinge = new THREE.Group();
    lidHinge.name = 'chest_lid_hinge';
    lidHinge.position.set(0, h, -d * 0.5);
    root.add(lidHinge);

    const lidVault = mk(
      new THREE.CylinderGeometry(d * 0.5, d * 0.5, w, 12, 1, false, 0, Math.PI),
      oakHex,
      { roughness: 0.78 }
    );
    lidVault.rotation.z = Math.PI / 2;
    lidVault.rotation.x = Math.PI / 2;
    lidVault.position.set(0, 0, d * 0.5);
    lidHinge.add(lidVault);

    // Curved Iron Straps wrapping the vaulted lid
    for (const bx of [-w * 0.45, 0, w * 0.45]) {
      const strap = mk(new THREE.TorusGeometry(d * 0.505, 0.026, 6, 14, Math.PI), ironHex, {
        metalness: 0.78,
        roughness: 0.36
      });
      strap.rotation.y = Math.PI / 2;
      strap.position.set(bx, 0, d * 0.5);
      lidHinge.add(strap);
    }

    const lidClasp = mk(new THREE.BoxGeometry(0.12, 0.14, 0.05), brassHex, { metalness: 0.86, roughness: 0.22 });
    lidClasp.position.set(0, 0.02, d + 0.02);
    lidHinge.add(lidClasp);

    update = (timeSec: number) => {
      const t = stepTime(timeSec);
      // Smooth theatrical open/hold/close cycle (period ~5s)
      const cycle = (t % 5.0) / 5.0;
      let openFactor = 0;
      if (cycle < 0.15) {
        openFactor = 0;
      } else if (cycle < 0.35) {
        const u = (cycle - 0.15) / 0.2;
        openFactor = u * u * (3 - 2 * u);
      } else if (cycle < 0.75) {
        openFactor = 1 + Math.sin((cycle - 0.35) * Math.PI * 5) * 0.025;
      } else if (cycle < 0.92) {
        const u = 1 - (cycle - 0.75) / 0.17;
        openFactor = u * u * (3 - 2 * u);
      }
      lidHinge.rotation.x = -openFactor * 1.18;
    };
  }

  return {
    root,
    update,
    setWireframe(enabled: boolean) {
      for (const m of meshes) {
        const mat = m.material as THREE.MeshStandardMaterial | THREE.MeshToonMaterial;
        if ('wireframe' in mat) mat.wireframe = enabled;
        for (const child of m.children) {
          if (child.userData.isOutline) child.visible = !enabled;
        }
      }
    }
  };
}
