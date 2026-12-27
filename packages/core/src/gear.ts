import * as THREE from 'three';
import type { GearSlots, StyleConfig } from '@modelscaper/schema';
import { attachOutlineIfNeeded, createStyledMaterial } from './styles';

export interface GearLoadoutPreset {
  id: string;
  name: string;
  description: string;
  gear: Partial<GearSlots>;
}

export const GEAR_LOADOUT_PRESETS: GearLoadoutPreset[] = [
  {
    id: 'parkour_runner',
    name: 'Stride Runner',
    description: 'Standard parkour test kit: lightweight tunic, runner backpack, leather gloves, cargo pants & cyber boots',
    gear: {
      head: 'none',
      shoulders: 'none',
      torso: 'tunic',
      back: 'backpack',
      gloves: 'leather_gloves',
      belt: 'utility_belt',
      legs: 'cargo_pants',
      footwear: 'cyber_boots',
      mainHand: 'none',
      offHand: 'none',
      cape: false,
      primaryColor: '#0284c7',
      accentColor: '#38bdf8',
      metalColor: '#94a3b8'
    }
  },
  {
    id: 'adventurer',
    name: 'Adventurer',
    description: 'Tunic, backpack, leather gloves, utility belt, boots, sword & torch',
    gear: {
      head: 'none',
      shoulders: 'leather_mantle',
      torso: 'tunic',
      back: 'backpack',
      gloves: 'leather_gloves',
      belt: 'utility_belt',
      legs: 'leather_leggings',
      footwear: 'boots',
      mainHand: 'sword',
      offHand: 'torch',
      cape: false,
      primaryColor: '#2563eb',
      accentColor: '#d97706',
      metalColor: '#cbd5e1'
    }
  },
  {
    id: 'knight_paladin',
    name: 'Knight Paladin',
    description: 'Steel helm, pauldrons, cuirass, gauntlets, greaves, sabatons, cape, greatsword & shield',
    gear: {
      head: 'helm',
      shoulders: 'steel_pauldrons',
      torso: 'cuirass',
      back: 'cape',
      gloves: 'steel_gauntlets',
      belt: 'knight_belt',
      legs: 'plate_greaves',
      footwear: 'sabatons',
      mainHand: 'sword',
      offHand: 'shield',
      cape: true,
      primaryColor: '#1d4ed8',
      accentColor: '#f59e0b',
      metalColor: '#cbd5e1'
    }
  },
  {
    id: 'forest_ranger',
    name: 'Forest Ranger',
    description: 'Hood, leather coat, quiver, leather gloves, fur boots & bow',
    gear: {
      head: 'hood',
      shoulders: 'leather_mantle',
      torso: 'ranger_coat',
      back: 'quiver',
      gloves: 'leather_gloves',
      belt: 'utility_belt',
      legs: 'leather_leggings',
      footwear: 'fur_boots',
      mainHand: 'bow',
      offHand: 'none',
      cape: false,
      primaryColor: '#15803d',
      accentColor: '#b45309',
      metalColor: '#94a3b8'
    }
  },
  {
    id: 'cyber_merc',
    name: 'Cyber Mercenary',
    description: 'Neon visor, cyber pads, exo-vest, jetpack, power gloves, cyber boots & rifle',
    gear: {
      head: 'visor',
      shoulders: 'cyber_pads',
      torso: 'exo_vest',
      back: 'jetpack',
      gloves: 'cyber_gloves',
      belt: 'ammo_belt',
      legs: 'cargo_pants',
      footwear: 'cyber_boots',
      mainHand: 'rifle',
      offHand: 'none',
      cape: false,
      primaryColor: '#0f172a',
      accentColor: '#06b6d4',
      metalColor: '#475569'
    }
  },
  {
    id: 'arcane_mage',
    name: 'Arcane Mage',
    description: 'Wizard hat, mage robe, mage wraps, bedroll pack, arcane staff & spellbook',
    gear: {
      head: 'wizard_hat',
      shoulders: 'none',
      torso: 'mage_robe',
      back: 'cape',
      gloves: 'mage_wraps',
      belt: 'utility_belt',
      legs: 'trousers',
      footwear: 'boots',
      mainHand: 'staff',
      offHand: 'spellbook',
      cape: true,
      primaryColor: '#581c87',
      accentColor: '#c084fc',
      metalColor: '#eab308'
    }
  },
  {
    id: 'viking_berserker',
    name: 'Nordic Raider',
    description: 'Horned helm, spiked pauldrons, chainmail, bedroll pack, battle axe & buckler',
    gear: {
      head: 'horned_helm',
      shoulders: 'spiked_pauldrons',
      torso: 'chainmail',
      back: 'bedroll_pack',
      gloves: 'leather_gloves',
      belt: 'knight_belt',
      legs: 'leather_leggings',
      footwear: 'fur_boots',
      mainHand: 'battle_axe',
      offHand: 'buckler',
      cape: false,
      primaryColor: '#7f1d1d',
      accentColor: '#d97706',
      metalColor: '#94a3b8'
    }
  },
  {
    id: 'unarmored',
    name: 'Unarmored Base',
    description: 'Clean base figure with no equipment or weapons',
    gear: {
      head: 'none',
      shoulders: 'none',
      torso: 'none',
      back: 'none',
      gloves: 'none',
      belt: 'none',
      legs: 'trousers',
      footwear: 'barefoot',
      mainHand: 'none',
      offHand: 'none',
      cape: false
    }
  }
];

function gearMesh(
  geometry: THREE.BufferGeometry,
  hex: string,
  style: StyleConfig,
  opts: { metalness?: number; roughness?: number; emissive?: string; emissiveIntensity?: number } = {}
): THREE.Mesh {
  const mat = createStyledMaterial(hex, style, opts);
  const m = new THREE.Mesh(geometry, mat);
  m.castShadow = true;
  m.receiveShadow = true;
  m.userData.isGear = true;
  m.userData.originalMaterial = mat;
  attachOutlineIfNeeded(m, style);
  return m;
}

export interface GearAnchorSet {
  head?: THREE.Object3D;
  chest?: THREE.Object3D;
  back?: THREE.Object3D;
  hips?: THREE.Object3D;
  shoulderL?: THREE.Object3D;
  shoulderR?: THREE.Object3D;
  wristL?: THREE.Object3D;
  wristR?: THREE.Object3D;
  handL?: THREE.Object3D;
  handR?: THREE.Object3D;
  kneeL?: THREE.Object3D;
  kneeR?: THREE.Object3D;
  ankleL?: THREE.Object3D;
  ankleR?: THREE.Object3D;
}

export interface BuiltGearRefs {
  groups: THREE.Group[];
  hitTrailMesh?: THREE.Mesh;
  bowString?: THREE.Line;
  arrow?: THREE.Object3D;
}

/**
 * Builds and attaches all equipped armor, clothes, backpacks, gloves, belts, shoes,
 * and weapons onto either our procedural Humanoid rig OR an auto-fitted Tripo3D/GLB rig.
 */
export function attachFullGearLoadout(
  anchors: GearAnchorSet,
  gear: GearSlots,
  style: StyleConfig,
  scale = 1.0,
  isExternalGlb = false
): BuiltGearRefs {
  const groups: THREE.Group[] = [];
  const refs: BuiltGearRefs = { groups };

  const primary = gear.primaryColor || '#2563eb';
  const accent = gear.accentColor || '#d97706';
  const metal = gear.metalColor || '#94a3b8';
  const leather = '#6b4226';
  const darkLeather = '#3f2414';

  const register = (parent: THREE.Object3D | undefined, g: THREE.Group) => {
    if (!parent) return;
    g.userData.isGearGroup = true;
    parent.add(g);
    groups.push(g);
  };

  // 1. HEADGEAR (helm, hood, visor, wizard_hat, horned_helm, crown)
  if (gear.head !== 'none' && anchors.head) {
    const g = new THREE.Group();
    g.name = 'gear_head';
    const r = 0.125 * scale;
    const yOff = isExternalGlb ? 0.02 * scale : r * 0.96;

    if (gear.head === 'helm') {
      const dome = gearMesh(new THREE.SphereGeometry(r * 1.18, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.62), metal, style, { metalness: 0.85, roughness: 0.22 });
      dome.position.y = yOff + r * 0.08;
      const visor = gearMesh(new THREE.BoxGeometry(r * 1.6, r * 0.42, r * 0.65), '#334155', style, { metalness: 0.8, roughness: 0.3 });
      visor.position.set(0, yOff + r * 0.04, r * 0.72);
      const crest = gearMesh(new THREE.BoxGeometry(r * 0.22, r * 0.55, r * 1.5), accent, style, { roughness: 0.55 });
      crest.position.set(0, yOff + r * 1.15, -r * 0.05);
      g.add(dome, visor, crest);
    } else if (gear.head === 'horned_helm') {
      const dome = gearMesh(new THREE.SphereGeometry(r * 1.16, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), metal, style, { metalness: 0.82, roughness: 0.28 });
      dome.position.y = yOff + r * 0.08;
      const band = gearMesh(new THREE.TorusGeometry(r * 1.14, r * 0.1, 6, 16), accent, style, { metalness: 0.7 });
      band.rotation.x = Math.PI / 2;
      band.position.y = yOff + r * 0.1;
      for (const s of [-1, 1]) {
        const horn = gearMesh(new THREE.ConeGeometry(r * 0.22, r * 1.15, 7), '#e7e5e4', style, { roughness: 0.6 });
        horn.position.set(s * r * 1.25, yOff + r * 0.65, 0);
        horn.rotation.z = -s * 0.75;
        g.add(horn);
      }
      g.add(dome, band);
    } else if (gear.head === 'wizard_hat') {
      const brim = gearMesh(new THREE.CylinderGeometry(r * 1.95, r * 2.05, r * 0.14, 16), primary, style, { roughness: 0.8 });
      brim.position.y = yOff + r * 0.68;
      const band = gearMesh(new THREE.CylinderGeometry(r * 1.05, r * 1.12, r * 0.24, 14), accent, style, { roughness: 0.5 });
      band.position.y = yOff + r * 0.82;
      const cone = gearMesh(new THREE.ConeGeometry(r * 1.05, r * 2.5, 14), primary, style, { roughness: 0.8 });
      cone.position.set(0, yOff + r * 2.0, -r * 0.14);
      cone.rotation.x = -0.18;
      g.add(brim, band, cone);
    } else if (gear.head === 'hood') {
      const cowl = gearMesh(new THREE.ConeGeometry(r * 1.45, r * 2.15, 12), primary, style, { roughness: 0.85 });
      cowl.position.set(0, yOff + r * 0.28, -r * 0.18);
      cowl.rotation.x = -0.24;
      g.add(cowl);
    } else if (gear.head === 'visor') {
      const frame = gearMesh(new THREE.BoxGeometry(r * 1.72, r * 0.48, r * 0.72), '#0f172a', style, { metalness: 0.7, roughness: 0.25 });
      frame.position.set(0, yOff + r * 0.08, r * 0.65);
      const lens = gearMesh(new THREE.BoxGeometry(r * 1.62, r * 0.34, r * 0.24), accent, style, {
        emissive: accent,
        emissiveIntensity: 0.9,
        roughness: 0.1
      });
      lens.position.set(0, yOff + r * 0.08, r * 0.95);
      g.add(frame, lens);
    } else if (gear.head === 'crown') {
      const ring = gearMesh(new THREE.TorusGeometry(r * 0.92, r * 0.1, 6, 16), '#f59e0b', style, { metalness: 0.9, roughness: 0.18 });
      ring.rotation.x = Math.PI / 2;
      ring.position.y = yOff + r * 0.85;
      g.add(ring);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const tip = gearMesh(new THREE.ConeGeometry(r * 0.14, r * 0.42, 4), '#fbbf24', style, { metalness: 0.9, roughness: 0.18 });
        tip.position.set(Math.cos(a) * r * 0.92, yOff + r * 1.1, Math.sin(a) * r * 0.92);
        g.add(tip);
      }
    }
    register(anchors.head, g);
  }

  // 2. SHOULDERS / PAULDRONS
  if (gear.shoulders !== 'none') {
    for (const [side, anchor] of [
      [1, anchors.shoulderL],
      [-1, anchors.shoulderR]
    ] as const) {
      if (!anchor) continue;
      const g = new THREE.Group();
      g.name = side > 0 ? 'gear_shoulder_l' : 'gear_shoulder_r';

      if (gear.shoulders === 'steel_pauldrons' || gear.shoulders === 'spiked_pauldrons') {
        const shell = gearMesh(
          new THREE.SphereGeometry(0.098 * scale, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58),
          metal,
          style,
          { metalness: 0.84, roughness: 0.24 }
        );
        shell.position.set(side * 0.02 * scale, 0.03 * scale, 0);
        shell.rotation.z = -side * 0.35;
        const rim = gearMesh(new THREE.TorusGeometry(0.095 * scale, 0.012 * scale, 6, 14), accent, style, { metalness: 0.75 });
        rim.rotation.x = Math.PI / 2;
        rim.rotation.y = side * 0.35;
        rim.position.set(side * 0.02 * scale, 0.015 * scale, 0);
        g.add(shell, rim);

        if (gear.shoulders === 'spiked_pauldrons') {
          const spike = gearMesh(new THREE.ConeGeometry(0.022 * scale, 0.11 * scale, 6), metal, style, { metalness: 0.88, roughness: 0.2 });
          spike.position.set(side * 0.07 * scale, 0.12 * scale, 0);
          spike.rotation.z = -side * 0.45;
          g.add(spike);
        }
      } else if (gear.shoulders === 'leather_mantle') {
        const pad = gearMesh(new THREE.CylinderGeometry(0.085 * scale, 0.105 * scale, 0.08 * scale, 10), leather, style, { roughness: 0.8 });
        pad.position.set(side * 0.015 * scale, 0.015 * scale, 0);
        pad.rotation.z = -side * 0.3;
        g.add(pad);
      } else if (gear.shoulders === 'cyber_pads') {
        const plate = gearMesh(new THREE.BoxGeometry(0.14 * scale, 0.08 * scale, 0.14 * scale), '#1e293b', style, { metalness: 0.7, roughness: 0.3 });
        plate.position.set(side * 0.03 * scale, 0.04 * scale, 0);
        plate.rotation.z = -side * 0.22;
        const glow = gearMesh(new THREE.BoxGeometry(0.145 * scale, 0.02 * scale, 0.09 * scale), accent, style, { emissive: accent, emissiveIntensity: 1.0 });
        glow.position.set(side * 0.03 * scale, 0.055 * scale, 0.02 * scale);
        g.add(plate, glow);
      }
      register(anchor, g);
    }
  }

  // 3. TORSO ARMOR & CLOTHING OVERLAY
  if (gear.torso !== 'none' && anchors.chest) {
    const g = new THREE.Group();
    g.name = 'gear_torso';
    const yBase = isExternalGlb ? 0 : 0.15 * scale;
    const expand = isExternalGlb ? 1.18 : 1.05;

    if (gear.torso === 'cuirass') {
      const breastplate = gearMesh(
        new THREE.CylinderGeometry(0.16 * scale * expand, 0.132 * scale * expand, 0.32 * scale, 12),
        metal,
        style,
        { metalness: 0.85, roughness: 0.22 }
      );
      breastplate.position.y = yBase;
      const emblem = gearMesh(new THREE.OctahedronGeometry(0.052 * scale, 0), accent, style, { metalness: 0.85, roughness: 0.2 });
      emblem.position.set(0, yBase + 0.05 * scale, 0.16 * scale * expand);
      emblem.scale.set(1, 1.35, 0.35);
      g.add(breastplate, emblem);
    } else if (gear.torso === 'ranger_coat') {
      const coat = gearMesh(
        new THREE.CylinderGeometry(0.158 * scale * expand, 0.165 * scale * expand, 0.36 * scale, 12),
        primary,
        style,
        { roughness: 0.82 }
      );
      coat.position.y = yBase - 0.02 * scale;
      const collar = gearMesh(new THREE.TorusGeometry(0.125 * scale, 0.028 * scale, 6, 12), leather, style, { roughness: 0.85 });
      collar.rotation.x = Math.PI / 2;
      collar.position.y = yBase + 0.15 * scale;
      const strap = gearMesh(new THREE.BoxGeometry(0.04 * scale, 0.38 * scale, 0.32 * scale * expand), darkLeather, style, { roughness: 0.8 });
      strap.position.y = yBase;
      strap.rotation.z = 0.42;
      g.add(coat, collar, strap);
    } else if (gear.torso === 'mage_robe') {
      const robe = gearMesh(
        new THREE.CylinderGeometry(0.155 * scale * expand, 0.21 * scale * expand, 0.48 * scale, 12),
        primary,
        style,
        { roughness: 0.78 }
      );
      robe.position.y = yBase - 0.08 * scale;
      const stole = gearMesh(new THREE.BoxGeometry(0.085 * scale, 0.48 * scale, 0.34 * scale * expand), accent, style, { roughness: 0.55 });
      stole.position.y = yBase - 0.08 * scale;
      g.add(robe, stole);
    } else if (gear.torso === 'chainmail') {
      const hauberk = gearMesh(
        new THREE.CylinderGeometry(0.156 * scale * expand, 0.145 * scale * expand, 0.38 * scale, 10),
        '#64748b',
        style,
        { metalness: 0.72, roughness: 0.48 }
      );
      hauberk.position.y = yBase - 0.02 * scale;
      g.add(hauberk);
    } else if (gear.torso === 'exo_vest') {
      const vest = gearMesh(new THREE.BoxGeometry(0.32 * scale * expand, 0.32 * scale, 0.26 * scale * expand), '#1e293b', style, { metalness: 0.65, roughness: 0.35 });
      vest.position.y = yBase;
      const core = gearMesh(new THREE.CylinderGeometry(0.045 * scale, 0.045 * scale, 0.03 * scale, 12), accent, style, {
        emissive: accent,
        emissiveIntensity: 1.2
      });
      core.rotation.x = Math.PI / 2;
      core.position.set(0, yBase + 0.03 * scale, 0.135 * scale * expand);
      g.add(vest, core);
    }
    // Note: when gear.torso === 'tunic' on an external Tripo3D GLB, preserve the model's native PBR clothing cleanly.
    if (g.children.length > 0) {
      register(anchors.chest, g);
    }
  }

  // 4. BACK SLOT (backpack, cape, quiver, jetpack, bedroll_pack)
  const effectiveBack = gear.back !== 'none' ? gear.back : gear.cape ? 'cape' : 'none';
  if (effectiveBack !== 'none' && anchors.back) {
    const g = new THREE.Group();
    g.name = 'gear_back';
    const zFlush = isExternalGlb ? -0.055 * scale : -0.1 * scale;
    if (effectiveBack === 'backpack' || effectiveBack === 'bedroll_pack') {
      const body = gearMesh(new THREE.BoxGeometry(0.28 * scale, 0.36 * scale, 0.16 * scale), leather, style, { roughness: 0.85 });
      body.position.set(0, -0.06 * scale, zFlush);
      const flap = gearMesh(new THREE.BoxGeometry(0.29 * scale, 0.09 * scale, 0.17 * scale), darkLeather, style, { roughness: 0.82 });
      flap.position.set(0, 0.11 * scale, zFlush);
      const pocket = gearMesh(new THREE.BoxGeometry(0.19 * scale, 0.15 * scale, 0.065 * scale), darkLeather, style, { roughness: 0.85 });
      pocket.position.set(0, -0.11 * scale, zFlush - 0.095 * scale);
      const buckleL = gearMesh(new THREE.BoxGeometry(0.032 * scale, 0.042 * scale, 0.02 * scale), accent, style, { metalness: 0.85, roughness: 0.25 });
      buckleL.position.set(-0.075 * scale, 0.04 * scale, zFlush - 0.095 * scale);
      const buckleR = buckleL.clone();
      buckleR.position.x = 0.075 * scale;
      g.add(body, flap, pocket, buckleL, buckleR);

      // Rolled sleeping mat on top
      const bedroll = gearMesh(new THREE.CylinderGeometry(0.056 * scale, 0.056 * scale, 0.34 * scale, 10), primary, style, { roughness: 0.88 });
      bedroll.rotation.z = Math.PI / 2;
      bedroll.position.set(0, 0.19 * scale, zFlush);
      g.add(bedroll);
    } else if (effectiveBack === 'quiver') {
      const tube = gearMesh(new THREE.CylinderGeometry(0.058 * scale, 0.042 * scale, 0.44 * scale, 10), leather, style, { roughness: 0.82 });
      tube.position.set(0.08 * scale, 0.02 * scale, zFlush);
      tube.rotation.z = -0.32;
      g.add(tube);
      for (let i = -1; i <= 1; i++) {
        const fletch = gearMesh(new THREE.ConeGeometry(0.022 * scale, 0.09 * scale, 4), accent, style);
        fletch.position.set((0.14 + i * 0.025) * scale, 0.25 * scale, zFlush + i * 0.015 * scale);
        fletch.rotation.z = -0.32;
        g.add(fletch);
      }
    } else if (effectiveBack === 'jetpack') {
      const chassis = gearMesh(new THREE.BoxGeometry(0.28 * scale, 0.34 * scale, 0.14 * scale), '#334155', style, { metalness: 0.78, roughness: 0.25 });
      chassis.position.set(0, -0.02 * scale, zFlush);
      g.add(chassis);
      for (const sx of [-0.085, 0.085]) {
        const tank = gearMesh(new THREE.CylinderGeometry(0.052 * scale, 0.048 * scale, 0.36 * scale, 10), metal, style, { metalness: 0.82, roughness: 0.2 });
        tank.position.set(sx * scale, -0.03 * scale, zFlush - 0.04 * scale);
        const nozzle = gearMesh(new THREE.ConeGeometry(0.045 * scale, 0.11 * scale, 8), accent, style, {
          emissive: accent,
          emissiveIntensity: 1.3
        });
        nozzle.rotation.x = Math.PI;
        nozzle.position.set(sx * scale, -0.26 * scale, zFlush - 0.04 * scale);
        g.add(tank, nozzle);
      }
    } else if (effectiveBack === 'cape') {
      const capeMesh = gearMesh(new THREE.BoxGeometry(0.42 * scale, 0.92 * scale, 0.024 * scale), primary, style, { roughness: 0.85 });
      capeMesh.position.set(0, -0.38 * scale, zFlush + 0.02 * scale);
      capeMesh.rotation.x = 0.15;
      const clasp = gearMesh(new THREE.BoxGeometry(0.38 * scale, 0.04 * scale, 0.04 * scale), accent, style, { metalness: 0.8 });
      clasp.position.set(0, 0.06 * scale, zFlush + 0.04 * scale);
      g.add(capeMesh, clasp);
    }
    register(anchors.back, g);
  }

  // 5. BELT / WAIST
  if (gear.belt !== 'none' && anchors.hips) {
    const g = new THREE.Group();
    g.name = 'gear_belt';
    const beltBand = gearMesh(new THREE.CylinderGeometry(0.142 * scale, 0.145 * scale, 0.065 * scale, 14), darkLeather, style, { roughness: 0.75 });
    beltBand.position.y = 0.06 * scale;
    const buckle = gearMesh(new THREE.BoxGeometry(0.075 * scale, 0.075 * scale, 0.04 * scale), accent, style, { metalness: 0.85, roughness: 0.22 });
    buckle.position.set(0, 0.06 * scale, 0.14 * scale);
    g.add(beltBand, buckle);

    if (gear.belt === 'utility_belt' || gear.belt === 'ammo_belt') {
      for (const sx of [-0.145, 0.145]) {
        const pouch = gearMesh(
          new THREE.BoxGeometry(0.055 * scale, 0.095 * scale, 0.085 * scale),
          gear.belt === 'ammo_belt' ? '#334155' : leather,
          style,
          { roughness: 0.8 }
        );
        pouch.position.set(sx * scale, 0.045 * scale, 0.03 * scale);
        g.add(pouch);
      }
    } else if (gear.belt === 'knight_belt') {
      for (const sx of [-0.12, 0.12]) {
        const tasset = gearMesh(new THREE.BoxGeometry(0.11 * scale, 0.19 * scale, 0.04 * scale), metal, style, { metalness: 0.84, roughness: 0.24 });
        tasset.position.set(sx * scale, -0.06 * scale, 0.11 * scale);
        g.add(tasset);
      }
    }
    register(anchors.hips, g);
  }

  // 6. GLOVES / GAUNTLETS
  if (gear.gloves !== 'none') {
    for (const [side, anchor] of [
      ['l', anchors.wristL],
      ['r', anchors.wristR]
    ] as const) {
      if (!anchor) continue;
      const g = new THREE.Group();
      g.name = `gear_gloves_${side}`;
      const isSteel = gear.gloves === 'steel_gauntlets';
      const isCyber = gear.gloves === 'cyber_gloves';
      const col = isSteel ? metal : isCyber ? '#1e293b' : gear.gloves === 'mage_wraps' ? primary : leather;

      const cuff = gearMesh(new THREE.CylinderGeometry(0.052 * scale, 0.046 * scale, 0.11 * scale, 10), col, style, {
        metalness: isSteel ? 0.85 : isCyber ? 0.65 : 0.1,
        roughness: isSteel ? 0.24 : 0.72
      });
      cuff.position.y = 0.045 * scale;
      const mitt = gearMesh(new THREE.BoxGeometry(0.086 * scale, 0.092 * scale, 0.048 * scale), col, style, {
        metalness: isSteel ? 0.85 : 0.15,
        roughness: isSteel ? 0.24 : 0.7
      });
      mitt.position.y = -0.042 * scale;
      g.add(cuff, mitt);

      if (isCyber || gear.gloves === 'mage_wraps') {
        const strip = gearMesh(new THREE.BoxGeometry(0.09 * scale, 0.022 * scale, 0.052 * scale), accent, style, {
          emissive: accent,
          emissiveIntensity: 0.9
        });
        strip.position.y = -0.03 * scale;
        g.add(strip);
      }
      register(anchor, g);
    }
  }

  // 7. LEG ARMOR (plate_greaves)
  if (gear.legs === 'plate_greaves') {
    for (const [side, anchor] of [
      ['l', anchors.kneeL],
      ['r', anchors.kneeR]
    ] as const) {
      if (!anchor) continue;
      const g = new THREE.Group();
      g.name = `gear_legs_${side}`;
      const kneeCop = gearMesh(new THREE.SphereGeometry(0.068 * scale, 8, 8), metal, style, { metalness: 0.85, roughness: 0.22 });
      kneeCop.position.set(0, 0, 0.035 * scale);
      const shinGuard = gearMesh(new THREE.CylinderGeometry(0.066 * scale, 0.056 * scale, 0.28 * scale, 10), metal, style, {
        metalness: 0.84,
        roughness: 0.24
      });
      shinGuard.position.y = -0.17 * scale;
      g.add(kneeCop, shinGuard);
      register(anchor, g);
    }
  }

  // 8. SHOES / FOOTWEAR OVERLAY (boots, sabatons, cyber_boots, fur_boots)
  if (gear.footwear !== 'barefoot') {
    for (const [side, anchor] of [
      ['l', anchors.ankleL],
      ['r', anchors.ankleR]
    ] as const) {
      if (!anchor) continue;
      const g = new THREE.Group();
      g.name = `gear_shoe_${side}`;
      const isSteel = gear.footwear === 'sabatons';
      const isCyber = gear.footwear === 'cyber_boots';
      const isFur = gear.footwear === 'fur_boots';
      const shoeCol = isSteel ? metal : isCyber ? '#0f172a' : leather;

      const bootUpper = gearMesh(new THREE.BoxGeometry(0.102 * scale, 0.075 * scale, 0.215 * scale), shoeCol, style, {
        metalness: isSteel ? 0.85 : isCyber ? 0.55 : 0.08,
        roughness: isSteel ? 0.24 : 0.72
      });
      bootUpper.position.set(0, -0.025 * scale, 0.052 * scale);

      const cuffCol = isFur ? '#e7e5e4' : isCyber ? accent : darkLeather;
      const cuff = gearMesh(new THREE.CylinderGeometry(0.066 * scale, 0.062 * scale, 0.085 * scale, 10), cuffCol, style, {
        roughness: isFur ? 0.95 : 0.6,
        emissive: isCyber ? accent : undefined,
        emissiveIntensity: isCyber ? 0.65 : 0
      });
      cuff.position.set(0, 0.055 * scale, 0);
      g.add(bootUpper, cuff);
      register(anchor, g);
    }
  }

  // 9. MAIN HAND WEAPONS
  if (gear.mainHand !== 'none' && anchors.handR) {
    const g = new THREE.Group();
    g.name = 'gear_main_hand';

    if (gear.mainHand === 'sword' || gear.mainHand === 'greatsword' || gear.mainHand === 'dagger') {
      const isGreat = gear.mainHand === 'greatsword';
      const isDag = gear.mainHand === 'dagger';
      const bladeLen = (isGreat ? 1.25 : isDag ? 0.36 : 0.85) * scale;
      const handle = gearMesh(new THREE.CylinderGeometry(0.016 * scale, 0.016 * scale, (isGreat ? 0.3 : 0.2) * scale, 8), darkLeather, style, { roughness: 0.8 });
      handle.rotation.x = Math.PI / 2;
      const guard = gearMesh(new THREE.BoxGeometry((isGreat ? 0.28 : isDag ? 0.11 : 0.18) * scale, 0.035 * scale, 0.035 * scale), accent, style, { metalness: 0.82, roughness: 0.25 });
      guard.position.z = (isGreat ? 0.15 : 0.1) * scale;
      const blade = gearMesh(new THREE.BoxGeometry((isGreat ? 0.085 : isDag ? 0.036 : 0.055) * scale, 0.016 * scale, bladeLen), '#e2e8f0', style, { metalness: 0.9, roughness: 0.16 });
      blade.position.z = (isGreat ? 0.15 : 0.1) * scale + bladeLen * 0.5;
      const trailMat = new THREE.MeshBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.0, side: THREE.DoubleSide });
      const trail = new THREE.Mesh(new THREE.PlaneGeometry(0.32 * scale, bladeLen), trailMat);
      trail.position.set(0, 0.08 * scale, blade.position.z);
      trail.rotation.x = Math.PI / 2;
      g.add(handle, guard, blade, trail);
      refs.hitTrailMesh = trail;
    } else if (gear.mainHand === 'battle_axe') {
      const haft = gearMesh(new THREE.CylinderGeometry(0.02 * scale, 0.022 * scale, 1.05 * scale, 8), leather, style, { roughness: 0.82 });
      haft.rotation.x = Math.PI / 2;
      haft.position.z = 0.38 * scale;
      const head = gearMesh(new THREE.BoxGeometry(0.34 * scale, 0.03 * scale, 0.22 * scale), metal, style, { metalness: 0.88, roughness: 0.2 });
      head.position.z = 0.78 * scale;
      g.add(haft, head);
    } else if (gear.mainHand === 'war_hammer') {
      const haft = gearMesh(new THREE.CylinderGeometry(0.022 * scale, 0.024 * scale, 1.15 * scale, 8), leather, style, { roughness: 0.82 });
      haft.rotation.x = Math.PI / 2;
      haft.position.z = 0.42 * scale;
      const block = gearMesh(new THREE.BoxGeometry(0.28 * scale, 0.16 * scale, 0.18 * scale), metal, style, { metalness: 0.86, roughness: 0.24 });
      block.position.z = 0.88 * scale;
      g.add(haft, block);
    } else if (gear.mainHand === 'bow') {
      const bowGroup = new THREE.Group();
      const bowArc = gearMesh(new THREE.TorusGeometry(0.58 * scale, 0.02 * scale, 8, 20, Math.PI * 1.1), '#92400e', style, { roughness: 0.65 });
      bowArc.rotation.z = -Math.PI * 0.55;
      bowArc.rotation.y = Math.PI / 2;
      const stringPts = [new THREE.Vector3(0, 0.56 * scale, 0), new THREE.Vector3(0, 0, -0.08 * scale), new THREE.Vector3(0, -0.56 * scale, 0)];
      const bowString = new THREE.Line(new THREE.BufferGeometry().setFromPoints(stringPts), new THREE.LineBasicMaterial({ color: '#f8fafc' }));
      const arrow = gearMesh(new THREE.CylinderGeometry(0.006 * scale, 0.006 * scale, 0.72 * scale, 6), '#cbd5e1', style, { metalness: 0.5 });
      arrow.rotation.x = Math.PI / 2;
      arrow.position.z = 0.25 * scale;
      bowGroup.add(bowArc, bowString, arrow);
      refs.bowString = bowString;
      refs.arrow = arrow;
      register(anchors.handL ?? anchors.handR, bowGroup);
    } else if (gear.mainHand === 'rifle') {
      const body = gearMesh(new THREE.BoxGeometry(0.055 * scale, 0.095 * scale, 0.58 * scale), '#334155', style, { metalness: 0.6, roughness: 0.35 });
      body.position.z = 0.22 * scale;
      const barrel = gearMesh(new THREE.CylinderGeometry(0.015 * scale, 0.015 * scale, 0.42 * scale, 8), '#0f172a', style, { metalness: 0.85, roughness: 0.25 });
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, 0.02 * scale, 0.64 * scale);
      const mag = gearMesh(new THREE.BoxGeometry(0.036 * scale, 0.16 * scale, 0.075 * scale), '#1e293b', style, { metalness: 0.5 });
      mag.position.set(0, -0.1 * scale, 0.28 * scale);
      mag.rotation.x = 0.2;
      g.add(body, barrel, mag);
    } else if (gear.mainHand === 'staff') {
      const pole = gearMesh(new THREE.CylinderGeometry(0.018 * scale, 0.022 * scale, 1.85 * scale, 8), '#78350f', style, { roughness: 0.75 });
      pole.rotation.x = Math.PI / 2;
      pole.position.z = 0.35 * scale;
      const orb = gearMesh(new THREE.IcosahedronGeometry(0.085 * scale, 1), accent, style, { emissive: accent, emissiveIntensity: 1.0, roughness: 0.1 });
      orb.position.z = 1.32 * scale;
      g.add(pole, orb);
    }

    if (gear.mainHand !== 'bow') {
      register(anchors.handR, g);
    }
  }

  // 10. OFF HAND (shield, buckler, torch, off_dagger, spellbook)
  if (gear.offHand !== 'none' && anchors.handL) {
    const g = new THREE.Group();
    g.name = 'gear_off_hand';
    if (gear.offHand === 'shield' || gear.offHand === 'buckler') {
      const rad = gear.offHand === 'buckler' ? 0.2 * scale : 0.34 * scale;
      const sh = gearMesh(new THREE.CylinderGeometry(rad, rad * 0.88, 0.045 * scale, 12), primary, style, { metalness: 0.68, roughness: 0.28 });
      sh.rotation.x = Math.PI / 2;
      sh.position.set(0.04 * scale, 0, 0.06 * scale);
      const boss = gearMesh(new THREE.SphereGeometry(rad * 0.28, 8, 8), accent, style, { metalness: 0.85, roughness: 0.2 });
      boss.position.set(0.04 * scale, 0, 0.085 * scale);
      g.add(sh, boss);
    } else if (gear.offHand === 'torch') {
      const stick = gearMesh(new THREE.CylinderGeometry(0.018 * scale, 0.014 * scale, 0.42 * scale, 8), '#78350f', style);
      const flame = gearMesh(new THREE.ConeGeometry(0.055 * scale, 0.14 * scale, 8), '#fb923c', style, { emissive: '#f97316', emissiveIntensity: 1.4 });
      flame.position.y = 0.25 * scale;
      g.add(stick, flame);
    } else if (gear.offHand === 'off_dagger') {
      const blade = gearMesh(new THREE.BoxGeometry(0.036 * scale, 0.014 * scale, 0.34 * scale), '#e2e8f0', style, { metalness: 0.9, roughness: 0.15 });
      blade.position.z = 0.22 * scale;
      const hilt = gearMesh(new THREE.BoxGeometry(0.11 * scale, 0.03 * scale, 0.03 * scale), accent, style, { metalness: 0.8 });
      hilt.position.z = 0.06 * scale;
      g.add(blade, hilt);
    } else if (gear.offHand === 'spellbook') {
      const cover = gearMesh(new THREE.BoxGeometry(0.2 * scale, 0.05 * scale, 0.26 * scale), primary, style, { roughness: 0.7 });
      const pages = gearMesh(new THREE.BoxGeometry(0.18 * scale, 0.038 * scale, 0.24 * scale), '#fef3c7', style, { roughness: 0.9 });
      pages.position.x = 0.012 * scale;
      const rune = gearMesh(new THREE.OctahedronGeometry(0.035 * scale, 0), accent, style, { emissive: accent, emissiveIntensity: 1.1 });
      rune.position.y = 0.04 * scale;
      g.add(cover, pages, rune);
    }
    register(anchors.handL, g);
  }

  return refs;
}
