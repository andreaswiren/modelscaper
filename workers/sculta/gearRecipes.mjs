/**
 * Sculta v0.5.1 Hard-Surface Gear, Armor & Prop Recipe Library (Sculta-Pipe DSL).
 *
 * Coordinate convention:
 *   Sculta-Pipe uses Z-up metres (`units("m")`).
 *   Sculta glTF 2.0 export maps `(x, y, z)_sculta -> (x, z, -y)_gltf` (Y-up metres).
 *   Therefore, to point FORWARD (`+Z` in glTF), geometry faces `-Y` in Sculta:
 *     - Boots: heel at `+Y`, toe at `-Y` -> toe points `+Z` forward in glTF!
 *     - Helms / Visors / Cuirass / Belt buckles / Shields: front faces `-Y` -> `+Z` glTF!
 *     - Backpacks / Jetpacks / Quivers: bulk extends `+Y` -> `-Z` behind back in glTF!
 *     - Main-hand weapons: grip at origin, blade/barrel extends `-Y` -> `+Z` forward in glTF!
 */

const DEFAULT_PRIMARY = '#2563eb';
const DEFAULT_ACCENT = '#d97706';
const DEFAULT_METAL = '#94a3b8';

/**
 * Parse `#RRGGBB` (or `#RGB`) into `[r, g, b]` floats in `0..1`.
 */
function parseHexRgb(hex, fallback = '#94a3b8') {
  const raw = String(hex || fallback).trim().replace(/^#/, '');
  let normalized = raw;
  if (/^[0-9a-fA-F]{3}$/.test(raw)) {
    normalized = raw[0] + raw[0] + raw[1] + raw[1] + raw[2] + raw[2];
  }
  if (!/^[0-9a-fA-F]{6}$/.test(normalized)) {
    normalized = fallback.replace(/^#/, '');
  }
  const n = parseInt(normalized, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function fmtTuple(r, g, b) {
  const clamp = (v) => Math.max(0, Math.min(1, v));
  return `(${clamp(r).toFixed(3)}, ${clamp(g).toFixed(3)}, ${clamp(b).toFixed(3)})`;
}

/**
 * Convert a CSS hex color `#RRGGBB` to a Sculta-Pipe `(r, g, b)` float tuple `0.000..1.000`.
 */
export function hexToRgbTuple(hex) {
  const [r, g, b] = parseHexRgb(hex);
  return fmtTuple(r, g, b);
}

function tintTuple(hex, factor, fallback = '#94a3b8') {
  const [r, g, b] = parseHexRgb(hex, fallback);
  return fmtTuple(r * factor, g * factor, b * factor);
}

function resolvePalette(opts = {}) {
  const primaryHex = opts.primary || DEFAULT_PRIMARY;
  const accentHex = opts.accent || DEFAULT_ACCENT;
  const metalHex = opts.metal || DEFAULT_METAL;
  const side = String(opts.side || 'r').toLowerCase() === 'l' ? 'l' : 'r';
  return {
    primary: hexToRgbTuple(primaryHex),
    primaryDark: tintTuple(primaryHex, 0.58, DEFAULT_PRIMARY),
    accent: hexToRgbTuple(accentHex),
    accentDark: tintTuple(accentHex, 0.62, DEFAULT_ACCENT),
    metal: hexToRgbTuple(metalHex),
    metalDark: tintTuple(metalHex, 0.52, DEFAULT_METAL),
    metalBright: tintTuple(metalHex, 1.18, DEFAULT_METAL),
    leather: '(0.420, 0.255, 0.145)',
    leatherDark: '(0.245, 0.140, 0.080)',
    soleDark: '(0.110, 0.105, 0.100)',
    slateDark: '(0.125, 0.165, 0.225)',
    slateMid: '(0.215, 0.265, 0.340)',
    furCream: '(0.875, 0.855, 0.815)',
    wood: '(0.435, 0.265, 0.130)',
    parchment: '(0.945, 0.905, 0.775)',
    side,
    s: side === 'l' ? -1 : 1
  };
}

// ============================================================================
// 1. GLOVES / GAUNTLETS (approx 0.16m tall along Z, ~0.045m wrist radius)
// ============================================================================

function recipeLeatherGloves(opts) {
  const p = resolvePalette(opts);
  const sx = p.s;
  return `units("m")
# Leather Gloves — flared forearm cuff, wrist strap buckle & sculpted knuckle guard
_vambrace = loft([
  (0.004, ellipse2d(0.044, 0.036, segs=22)),
  (0.045, ellipse2d(0.049, 0.041, segs=22)),
  (0.086, ellipse2d(0.056, 0.048, segs=22))
]) | mat("leather_main", color=${p.leather}, metallic=0.05, roughness=0.72)

_hand = loft([
  (-0.074, ellipse2d(0.041, 0.022, segs=22)),
  (-0.042, ellipse2d(0.048, 0.027, segs=22)),
  (0.008, ellipse2d(0.044, 0.034, segs=22))
]) | mat("leather_main", color=${p.leather}, metallic=0.05, roughness=0.72)

_cuff_rim = torus(0.053, 0.006, segs=22, rings=10) | move(0, 0, 0.084) | mat("leather_trim", color=${p.leatherDark}, metallic=0.06, roughness=0.78)
_strap = torus(0.044, 0.007, segs=22, rings=10) | move(0, 0, 0.008) | mat("leather_trim", color=${p.leatherDark}, metallic=0.06, roughness=0.78)
_buckle = box(0.022, 0.012, 0.018) | bevel("all", 0.0025, segs=2) | move(0, -0.045, 0.008) | mat("brass", color=${p.accent}, metallic=0.86, roughness=0.26)
_knuckle_pad = box(0.068, 0.016, 0.020) | bevel("all", 0.004, segs=2) | move(0, -0.025, -0.048) | mat("leather_trim", color=${p.leatherDark}, metallic=0.08, roughness=0.68)
_thumb = cyl(0.015, 0.044, segs=14) | rot(0, ${(sx * 28).toFixed(1)}, 0) | move(${(sx * 0.044).toFixed(4)}, -0.008, -0.032) | mat("leather_main", color=${p.leather}, metallic=0.05, roughness=0.72)
_rivets = [cyl(0.0035, 0.012, segs=10, axis=y) | move(x, -0.048, 0.068) | mat("brass", color=${p.accent}, metallic=0.86, roughness=0.26) for x in [-0.022, 0.022]]

gloves_leather = _vambrace | add(_hand) | add(_cuff_rim) | add(_strap) | add(_buckle) | add(_knuckle_pad) | add(_thumb) | add(_rivets) | smooth(angle=38)
`;
}

function recipeSteelGauntlets(opts) {
  const p = resolvePalette(opts);
  const sx = p.s;
  return `units("m")
# Steel Plate Gauntlets — contoured vambrace, articulated cuff & forged knuckle domes
_vambrace = loft([
  (0.005, ellipse2d(0.045, 0.038, segs=24)),
  (0.036, ellipse2d(0.051, 0.043, segs=24)),
  (0.072, ellipse2d(0.058, 0.049, segs=24)),
  (0.092, ellipse2d(0.062, 0.053, segs=24))
]) | mat("steel", color=${p.metal}, metallic=0.88, roughness=0.22)

_cuff_collar = torus(0.059, 0.0065, segs=24, rings=10) | move(0, 0, 0.090) | mat("brass_trim", color=${p.accent}, metallic=0.86, roughness=0.25)
_wrist_lame = torus(0.045, 0.008, segs=24, rings=10) | move(0, 0, 0.006) | mat("steel_dark", color=${p.metalDark}, metallic=0.84, roughness=0.30)

_metacarpal = loft([
  (-0.074, ellipse2d(0.043, 0.024, segs=24)),
  (-0.046, ellipse2d(0.050, 0.030, segs=24)),
  (-0.018, ellipse2d(0.048, 0.032, segs=24)),
  (0.008, ellipse2d(0.045, 0.036, segs=24))
]) | mat("steel", color=${p.metal}, metallic=0.88, roughness=0.22)

_dorsal_plate = box(0.074, 0.018, 0.048) | bevel("all", 0.005, segs=2) | move(0, -0.028, -0.036) | mat("steel", color=${p.metal}, metallic=0.88, roughness=0.22)
_knuckle_bar = box(0.078, 0.018, 0.018) | bevel("all", 0.004, segs=2) | move(0, -0.032, -0.056) | mat("brass_trim", color=${p.accent}, metallic=0.86, roughness=0.25)
_knuckles = [sphere(0.0085, segs=12, rings=8) | move(x, -0.038, -0.056) | mat("steel_bright", color=${p.metalBright}, metallic=0.92, roughness=0.18) for x in [-0.027, -0.009, 0.009, 0.027]]
_thumb_plate = box(0.024, 0.024, 0.042) | bevel("all", 0.005, segs=2) | rot(0, ${(sx * 24).toFixed(1)}, 0) | move(${(sx * 0.045).toFixed(4)}, -0.010, -0.034) | mat("steel_dark", color=${p.metalDark}, metallic=0.84, roughness=0.28)
_rivets = [sphere(0.0045, segs=10, rings=6) | move(x, -0.052, 0.074) | mat("brass_trim", color=${p.accent}, metallic=0.86, roughness=0.25) for x in [-0.028, 0.0, 0.028]]

gauntlet_steel = _vambrace | add(_cuff_collar) | add(_wrist_lame) | add(_metacarpal) | add(_dorsal_plate) | add(_knuckle_bar) | add(_knuckles) | add(_thumb_plate) | add(_rivets) | smooth(angle=36)
`;
}

function recipeCyberGloves(opts) {
  const p = resolvePalette(opts);
  const sx = p.s;
  return `units("m")
# Cyber Power Gloves — faceted composite vambrace, servo pods & glowing energy conduit
_vambrace = loft([
  (0.004, rect2d(0.088, 0.072) | fillet2d(0.016, segs=4)),
  (0.046, rect2d(0.098, 0.080) | fillet2d(0.018, segs=4)),
  (0.088, rect2d(0.110, 0.090) | fillet2d(0.020, segs=4))
]) | mat("composite", color=${p.slateDark}, metallic=0.68, roughness=0.30)

_hand = loft([
  (-0.074, rect2d(0.082, 0.044) | fillet2d(0.012, segs=4)),
  (-0.040, rect2d(0.096, 0.054) | fillet2d(0.014, segs=4)),
  (0.008, rect2d(0.086, 0.068) | fillet2d(0.016, segs=4))
]) | mat("composite", color=${p.slateDark}, metallic=0.68, roughness=0.30)

_wrist_ring = torus(0.047, 0.007, segs=20, rings=8) | move(0, 0, 0.006) | mat("titanium", color=${p.metal}, metallic=0.82, roughness=0.26)
_glow_band = box(0.072, 0.014, 0.014) | bevel("all", 0.0025, segs=2) | move(0, -0.028, -0.048) | mat("neon", color=${p.accent}, metallic=0.20, roughness=0.15, emissive=${p.accent})
_forearm_rail = box(0.022, 0.016, 0.062) | bevel("all", 0.003, segs=2) | move(0, -0.045, 0.048) | mat("titanium", color=${p.metal}, metallic=0.82, roughness=0.26)
_forearm_glow = box(0.010, 0.010, 0.048) | move(0, -0.052, 0.048) | mat("neon", color=${p.accent}, metallic=0.20, roughness=0.15, emissive=${p.accent})
_servo_pod = cyl(0.014, 0.026, segs=12, axis=x) | move(${(sx * 0.052).toFixed(4)}, -0.004, 0.042) | mat("titanium", color=${p.metal}, metallic=0.82, roughness=0.26)
_knuckle_bumper = box(0.082, 0.018, 0.018) | bevel("all", 0.004, segs=2) | move(0, -0.027, -0.060) | mat("slate_mid", color=${p.slateMid}, metallic=0.72, roughness=0.28)

gloves_cyber = _vambrace | add(_hand) | add(_wrist_ring) | add(_glow_band) | add(_forearm_rail) | add(_forearm_glow) | add(_servo_pod) | add(_knuckle_bumper)
`;
}

function recipeMageWraps(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Arcane Mage Wraps — layered cloth bindings, gilded cuff & glowing dorsal sigil
_sleeve = loft([
  (-0.070, ellipse2d(0.041, 0.022, segs=20)),
  (-0.032, ellipse2d(0.046, 0.028, segs=20)),
  (0.006, ellipse2d(0.043, 0.035, segs=20)),
  (0.048, ellipse2d(0.048, 0.040, segs=20)),
  (0.088, ellipse2d(0.054, 0.046, segs=20))
]) | mat("cloth", color=${p.primary}, metallic=0.04, roughness=0.82)

_wrap1 = torus(0.045, 0.007, segs=20, rings=8) | rot(8, 0, 0) | move(0, 0, 0.010) | mat("cloth_dark", color=${p.primaryDark}, metallic=0.04, roughness=0.85)
_wrap2 = torus(0.048, 0.007, segs=20, rings=8) | rot(-8, 0, 0) | move(0, 0, 0.038) | mat("cloth_dark", color=${p.primaryDark}, metallic=0.04, roughness=0.85)
_wrap3 = torus(0.052, 0.007, segs=20, rings=8) | rot(7, 0, 0) | move(0, 0, 0.066) | mat("cloth_dark", color=${p.primaryDark}, metallic=0.04, roughness=0.85)
_gold_cuff = torus(0.054, 0.006, segs=22, rings=10) | move(0, 0, 0.086) | mat("gold", color=${p.accent}, metallic=0.88, roughness=0.22)
_sigil_frame = box(0.030, 0.012, 0.030) | bevel("all", 0.003, segs=2) | rot(0, 45, 0) | move(0, -0.028, -0.034) | mat("gold", color=${p.accent}, metallic=0.88, roughness=0.22)
_sigil_gem = sphere(0.010, segs=12, rings=8) | scale(1.0, 0.55, 1.3) | move(0, -0.033, -0.034) | mat("arcane", color=${p.accent}, metallic=0.15, roughness=0.12, emissive=${p.accent})

gloves_mage = _sleeve | add(_wrap1) | add(_wrap2) | add(_wrap3) | add(_gold_cuff) | add(_sigil_frame) | add(_sigil_gem) | smooth(angle=40)
`;
}

// ============================================================================
// 2. FOOTWEAR (0.27m long along -Y -> +Z glTF, 0.11m wide, 0.24m tall)
// ============================================================================

function recipeBoots(opts) {
  const p = resolvePalette(opts);
  const sx = p.s;
  return `units("m")
# Adventurer Leather Boots — contoured tread sole, arched vamp, calf shaft & twin buckles
# Orientation: heel at +Y (+0.068), toe at -Y (-0.200) -> +Z forward in glTF!
_sole_prof = [
  (-0.042, 0.068), (0.042, 0.068),
  (0.048, 0.010), (0.044, -0.035),
  (0.054, -0.115), (0.048, -0.172),
  (0.024, -0.200), (-0.024, -0.200),
  (-0.048, -0.172), (-0.054, -0.115),
  (-0.044, -0.035), (-0.048, 0.010)
] | fillet2d(0.016, segs=4)

_sole = extrude2d(_sole_prof, -0.065, -0.044, plane="xy") | bevel("top_rim", 0.004, segs=2) | mat("sole", color=${p.soleDark}, metallic=0.05, roughness=0.88)
_heel_block = box(0.082, 0.072, 0.016) | bevel("all", 0.003, segs=2) | move(0, 0.032, -0.064) | mat("sole", color=${p.soleDark}, metallic=0.05, roughness=0.88)
_treads = [box(0.078, 0.014, 0.008) | move(0, y, -0.067) | mat("sole", color=${p.soleDark}, metallic=0.05, roughness=0.90) for y in [-0.075, -0.105, -0.135, -0.165]]

_upper = loft([
  (-0.046, ellipse2d(0.051, 0.128, at=(0, -0.064), segs=24)),
  (-0.024, ellipse2d(0.049, 0.120, at=(0, -0.058), segs=24)),
  (-0.002, ellipse2d(0.045, 0.095, at=(0, -0.036), segs=24)),
  (0.026, ellipse2d(0.044, 0.066, at=(0, -0.010), segs=24)),
  (0.062, ellipse2d(0.046, 0.054, at=(0, 0.004), segs=24)),
  (0.118, ellipse2d(0.051, 0.057, at=(0, 0.006), segs=24)),
  (0.172, ellipse2d(0.055, 0.061, at=(0, 0.007), segs=24))
]) | mat("leather", color=${p.leather}, metallic=0.06, roughness=0.72)

_collar = torus(0.056, 0.009, segs=24, rings=10) | scale(1.0, 1.08, 1.0) | move(0, 0.007, 0.169) | mat("leather_dark", color=${p.leatherDark}, metallic=0.06, roughness=0.76)
_strap1 = torus(0.050, 0.0065, segs=24, rings=8) | scale(1.0, 1.12, 1.0) | move(0, 0.002, 0.058) | mat("leather_dark", color=${p.leatherDark}, metallic=0.06, roughness=0.76)
_strap2 = torus(0.054, 0.0065, segs=24, rings=8) | scale(1.0, 1.10, 1.0) | move(0, 0.006, 0.126) | mat("leather_dark", color=${p.leatherDark}, metallic=0.06, roughness=0.76)
_buckle1 = box(0.014, 0.024, 0.020) | bevel("all", 0.0025, segs=2) | move(${(sx * 0.052).toFixed(4)}, -0.012, 0.058) | mat("brass", color=${p.accent}, metallic=0.86, roughness=0.25)
_buckle2 = box(0.014, 0.024, 0.020) | bevel("all", 0.0025, segs=2) | move(${(sx * 0.056).toFixed(4)}, -0.010, 0.126) | mat("brass", color=${p.accent}, metallic=0.86, roughness=0.25)

boot_leather = _sole | add(_heel_block) | add(_treads) | add(_upper) | add(_collar) | add(_strap1) | add(_strap2) | add(_buckle1) | add(_buckle2) | smooth(angle=40)
`;
}

function recipeSabatons(opts) {
  const p = resolvePalette(opts);
  const sx = p.s;
  return `units("m")
# Steel Armored Sabatons — articulated overlapping foot lames, greave shin & brass buckles
# Orientation: heel at +Y (+0.068), toe at -Y (-0.202) -> +Z forward in glTF!
_sole_prof = [
  (-0.042, 0.068), (0.042, 0.068),
  (0.048, 0.010), (0.046, -0.040),
  (0.054, -0.120), (0.045, -0.178),
  (0.018, -0.202), (-0.018, -0.202),
  (-0.045, -0.178), (-0.054, -0.120),
  (-0.046, -0.040), (-0.048, 0.010)
] | fillet2d(0.014, segs=4)

_sole = extrude2d(_sole_prof, -0.065, -0.045, plane="xy") | bevel("top_rim", 0.0035, segs=2) | mat("steel_dark", color=${p.metalDark}, metallic=0.82, roughness=0.34)
_heel = box(0.082, 0.070, 0.016) | bevel("all", 0.003, segs=2) | move(0, 0.032, -0.064) | mat("steel_dark", color=${p.metalDark}, metallic=0.82, roughness=0.34)

_core = loft([
  (-0.047, ellipse2d(0.052, 0.130, at=(0, -0.065), segs=24)),
  (-0.022, ellipse2d(0.049, 0.122, at=(0, -0.058), segs=24)),
  (0.004, ellipse2d(0.046, 0.094, at=(0, -0.034), segs=24)),
  (0.030, ellipse2d(0.045, 0.065, at=(0, -0.008), segs=24)),
  (0.068, ellipse2d(0.048, 0.055, at=(0, 0.005), segs=24)),
  (0.126, ellipse2d(0.054, 0.059, at=(0, 0.007), segs=24)),
  (0.175, ellipse2d(0.058, 0.063, at=(0, 0.008), segs=24))
]) | mat("steel", color=${p.metal}, metallic=0.88, roughness=0.22)

_lame1 = box(0.098, 0.034, 0.022) | bevel("all", 0.005, segs=2) | rot(-16, 0, 0) | move(0, -0.140, -0.014) | mat("steel_bright", color=${p.metalBright}, metallic=0.92, roughness=0.18)
_lame2 = box(0.096, 0.034, 0.024) | bevel("all", 0.005, segs=2) | rot(-24, 0, 0) | move(0, -0.104, 0.002) | mat("steel", color=${p.metal}, metallic=0.88, roughness=0.22)
_lame3 = box(0.092, 0.034, 0.024) | bevel("all", 0.005, segs=2) | rot(-34, 0, 0) | move(0, -0.068, 0.022) | mat("steel_bright", color=${p.metalBright}, metallic=0.92, roughness=0.18)

_shin_plate = box(0.080, 0.026, 0.118) | bevel("all", 0.007, segs=2) | move(0, -0.046, 0.112) | mat("steel_bright", color=${p.metalBright}, metallic=0.92, roughness=0.18)
_top_trim = torus(0.058, 0.007, segs=24, rings=10) | scale(1.0, 1.08, 1.0) | move(0, 0.008, 0.172) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_ankle_strap = torus(0.051, 0.006, segs=22, rings=8) | move(0, 0.004, 0.056) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_ankle_boss = sphere(0.014, segs=12, rings=8) | move(${(sx * 0.052).toFixed(4)}, 0.004, 0.056) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)

boot_sabaton = _sole | add(_heel) | add(_core) | add(_lame1) | add(_lame2) | add(_lame3) | add(_shin_plate) | add(_top_trim) | add(_ankle_strap) | add(_ankle_boss) | smooth(angle=36)
`;
}

function recipeCyberBoots(opts) {
  const p = resolvePalette(opts);
  const sx = p.s;
  return `units("m")
# Cyber Tactical Boots — heavy lugged sole, armored shin housing & neon energy collar
# Orientation: heel at +Y (+0.068), toe at -Y (-0.200) -> +Z forward in glTF!
_sole_prof = [
  (-0.045, 0.068), (0.045, 0.068),
  (0.052, 0.005), (0.048, -0.045),
  (0.056, -0.125), (0.048, -0.180),
  (0.026, -0.200), (-0.026, -0.200),
  (-0.048, -0.180), (-0.056, -0.125),
  (-0.048, -0.045), (-0.052, 0.005)
] | fillet2d(0.012, segs=3)

_sole = extrude2d(_sole_prof, -0.066, -0.040, plane="xy") | bevel("top_rim", 0.004, segs=2) | mat("sole", color=${p.soleDark}, metallic=0.20, roughness=0.72)
_heel_pod = box(0.088, 0.072, 0.022) | bevel("all", 0.004, segs=2) | move(0, 0.032, -0.060) | mat("slate_mid", color=${p.slateMid}, metallic=0.62, roughness=0.34)

_upper = loft([
  (-0.042, ellipse2d(0.052, 0.128, at=(0, -0.064), segs=20)),
  (-0.018, ellipse2d(0.050, 0.118, at=(0, -0.056), segs=20)),
  (0.008, ellipse2d(0.046, 0.090, at=(0, -0.030), segs=20)),
  (0.038, ellipse2d(0.046, 0.064, at=(0, -0.006), segs=20)),
  (0.086, ellipse2d(0.050, 0.056, at=(0, 0.004), segs=20)),
  (0.172, ellipse2d(0.056, 0.060, at=(0, 0.006), segs=20))
]) | mat("composite", color=${p.slateDark}, metallic=0.68, roughness=0.28)

_toe_cap = box(0.084, 0.058, 0.028) | bevel("all", 0.007, segs=2) | move(0, -0.164, -0.028) | mat("titanium", color=${p.metal}, metallic=0.80, roughness=0.26)
_shin_armor = box(0.084, 0.030, 0.126) | bevel("all", 0.006, segs=2) | move(0, -0.048, 0.108) | mat("slate_mid", color=${p.slateMid}, metallic=0.72, roughness=0.28)
_glow_collar = torus(0.057, 0.0075, segs=22, rings=8) | scale(1.0, 1.06, 1.0) | move(0, 0.006, 0.164) | mat("neon", color=${p.accent}, metallic=0.15, roughness=0.12, emissive=${p.accent})
_glow_side = box(0.010, 0.068, 0.012) | move(${(sx * 0.052).toFixed(4)}, -0.098, -0.030) | mat("neon", color=${p.accent}, metallic=0.15, roughness=0.12, emissive=${p.accent})
_clasp = box(0.018, 0.036, 0.022) | bevel("all", 0.003, segs=2) | move(${(sx * 0.054).toFixed(4)}, -0.006, 0.072) | mat("titanium", color=${p.metal}, metallic=0.84, roughness=0.24)

boot_cyber = _sole | add(_heel_pod) | add(_upper) | add(_toe_cap) | add(_shin_armor) | add(_glow_collar) | add(_glow_side) | add(_clasp)
`;
}

function recipeFurBoots(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Nordic Fur Boots — rugged leather boot with thick rolled fur collar & ankle bindings
# Orientation: heel at +Y (+0.068), toe at -Y (-0.198) -> +Z forward in glTF!
_sole_prof = [
  (-0.044, 0.068), (0.044, 0.068),
  (0.050, 0.008), (0.046, -0.038),
  (0.055, -0.118), (0.048, -0.172),
  (0.024, -0.198), (-0.024, -0.198),
  (-0.048, -0.172), (-0.055, -0.118),
  (-0.046, -0.038), (-0.050, 0.008)
] | fillet2d(0.016, segs=4)

_sole = extrude2d(_sole_prof, -0.065, -0.044, plane="xy") | bevel("top_rim", 0.004, segs=2) | mat("sole", color=${p.soleDark}, metallic=0.04, roughness=0.90)
_heel = box(0.084, 0.070, 0.015) | bevel("all", 0.003, segs=2) | move(0, 0.032, -0.064) | mat("sole", color=${p.soleDark}, metallic=0.04, roughness=0.90)

_upper = loft([
  (-0.046, ellipse2d(0.052, 0.128, at=(0, -0.064), segs=24)),
  (-0.024, ellipse2d(0.050, 0.120, at=(0, -0.058), segs=24)),
  (-0.002, ellipse2d(0.046, 0.095, at=(0, -0.035), segs=24)),
  (0.028, ellipse2d(0.045, 0.066, at=(0, -0.010), segs=24)),
  (0.066, ellipse2d(0.048, 0.055, at=(0, 0.004), segs=24)),
  (0.122, ellipse2d(0.052, 0.058, at=(0, 0.006), segs=24))
]) | mat("leather", color=${p.leather}, metallic=0.05, roughness=0.78)

_fur_lower = torus(0.056, 0.020, segs=22, rings=10) | scale(1.02, 1.08, 1.15) | move(0, 0.006, 0.130) | mat("fur", color=${p.furCream}, metallic=0.0, roughness=0.95)
_fur_upper = torus(0.058, 0.022, segs=22, rings=10) | scale(1.04, 1.08, 1.15) | move(0, 0.007, 0.160) | mat("fur", color=${p.furCream}, metallic=0.0, roughness=0.95)
_fur_cap = cyl(0.058, 0.046, segs=22) | move(0, 0.006, 0.148) | mat("fur", color=${p.furCream}, metallic=0.0, roughness=0.95)
_bind1 = torus(0.049, 0.0065, segs=20, rings=8) | rot(14, 0, 0) | move(0, 0.002, 0.056) | mat("leather_dark", color=${p.leatherDark}, metallic=0.05, roughness=0.80)
_bind2 = torus(0.051, 0.0065, segs=20, rings=8) | rot(-14, 0, 0) | move(0, 0.004, 0.088) | mat("leather_dark", color=${p.leatherDark}, metallic=0.05, roughness=0.80)
_clasp = box(0.026, 0.014, 0.024) | bevel("all", 0.003, segs=2) | move(0, -0.052, 0.072) | mat("bronze", color=${p.accent}, metallic=0.82, roughness=0.30)

boot_fur = _sole | add(_heel) | add(_upper) | add(_fur_cap) | add(_fur_lower) | add(_fur_upper) | add(_bind1) | add(_bind2) | add(_clasp) | smooth(angle=42)
`;
}

// ============================================================================
// 3. HEADGEAR (front faces -Y -> +Z glTF)
// ============================================================================

function recipeHelm(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Sallet / Knight Helm — revolved dome, beveled brow visor & dorsal crest
_dome = revolve([
  (0.118, -0.018), (0.148, -0.018),
  (0.144, 0.020), (0.146, 0.075),
  (0.138, 0.125), (0.112, 0.168),
  (0.068, 0.198), (0.001, 0.210),
  (0.001, 0.194), (0.060, 0.184),
  (0.102, 0.156), (0.125, 0.116),
  (0.132, 0.070), (0.126, 0.018),
  (0.118, -0.018)
], segs=32) | mat("steel", color=${p.metal}, metallic=0.88, roughness=0.22)

_brow_band = torus(0.144, 0.010, segs=32, rings=10) | move(0, 0, 0.036) | mat("brass", color=${p.accent}, metallic=0.86, roughness=0.24)
_visor = box(0.198, 0.088, 0.054) | bevel("all", 0.010, segs=2) | move(0, -0.108, 0.026) | mat("steel_dark", color=${p.metalDark}, metallic=0.84, roughness=0.28)
_visor_slit = box(0.160, 0.022, 0.014) | move(0, -0.148, 0.028) | mat("slate", color=${p.soleDark}, metallic=0.3, roughness=0.85)
_visor_trim = box(0.204, 0.022, 0.012) | bevel("all", 0.0025, segs=2) | move(0, -0.142, 0.048) | mat("brass", color=${p.accent}, metallic=0.86, roughness=0.24)

_crest_prof = [
  (-0.115, 0.108), (-0.072, 0.196),
  (0.0, 0.246), (0.082, 0.232),
  (0.132, 0.165), (0.138, 0.095),
  (0.112, 0.095), (0.060, 0.180),
  (0.0, 0.195), (-0.078, 0.168)
] | fillet2d(0.012, segs=4)
_crest = extrude2d(_crest_prof, -0.012, 0.012, plane="yz") | bevel("outer_rim", 0.003, segs=2) | mat("brass", color=${p.accent}, metallic=0.86, roughness=0.24)

helm_knight = _dome | add(_brow_band) | add(_visor) | add(_visor_slit) | add(_visor_trim) | add(_crest) | smooth(angle=40)
`;
}

function recipeHornedHelm(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Nordic Horned Helm — revolved steel dome, nasal guard & twin curved swept horns
_dome = revolve([
  (0.118, -0.006), (0.146, -0.006),
  (0.146, 0.068), (0.136, 0.122),
  (0.106, 0.166), (0.058, 0.194),
  (0.001, 0.205), (0.001, 0.190),
  (0.052, 0.180), (0.096, 0.154),
  (0.124, 0.114), (0.132, 0.064),
  (0.118, -0.006)
], segs=30) | mat("steel", color=${p.metal}, metallic=0.84, roughness=0.26)

_band = torus(0.146, 0.013, segs=30, rings=10) | move(0, 0, 0.018) | mat("brass", color=${p.accent}, metallic=0.85, roughness=0.26)
_crown_crest = box(0.022, 0.275, 0.024) | bevel("all", 0.005, segs=2) | move(0, 0, 0.204) | mat("brass", color=${p.accent}, metallic=0.85, roughness=0.26)
_nasal = box(0.026, 0.024, 0.088) | bevel("all", 0.005, segs=2) | move(0, -0.144, -0.012) | mat("steel_dark", color=${p.metalDark}, metallic=0.84, roughness=0.28)

_path_r = bezier([(0.118, 0.0, 0.074), (0.215, -0.018, 0.112), (0.262, -0.058, 0.205), (0.202, -0.088, 0.278)], segs=18)
_horn_r = sweep(circle2d(0.027, segs=14), _path_r, scale_end=0.0, cap="round_tip") | mat("bone", color=${p.furCream}, metallic=0.06, roughness=0.52)
_horn_l = _horn_r | mirror(x) | mat("bone", color=${p.furCream}, metallic=0.06, roughness=0.52)

_ferrule_r = cyl(0.034, 0.028, segs=16, axis=x) | rot(0, -24, 0) | move(0.138, -0.004, 0.080) | mat("brass", color=${p.accent}, metallic=0.86, roughness=0.24)
_ferrule_l = _ferrule_r | mirror(x) | mat("brass", color=${p.accent}, metallic=0.86, roughness=0.24)

helm_horned = _dome | add(_band) | add(_crown_crest) | add(_nasal) | add(_horn_r) | add(_horn_l) | add(_ferrule_r) | add(_ferrule_l) | smooth(angle=42)
`;
}

function recipeVisor(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Cyber Tactical Visor — wrap-around contoured frame, glowing panoramic lens & comms pods
_band_prof = [
  (-0.136, 0.055), (-0.142, -0.065),
  (-0.102, -0.132), (0.0, -0.156),
  (0.102, -0.132), (0.142, -0.065),
  (0.136, 0.055), (0.114, 0.055),
  (0.118, -0.055), (0.086, -0.110),
  (0.0, -0.130), (-0.086, -0.110),
  (-0.118, -0.055), (-0.114, 0.055)
] | fillet2d(0.010, segs=4)

_frame = extrude2d(_band_prof, -0.028, 0.036, plane="xy") | bevel("top_rim", 0.005, segs=2) | bevel("bottom_rim", 0.005, segs=2) | mat("composite", color=${p.slateDark}, metallic=0.72, roughness=0.25)

_lens_prof = [
  (-0.116, -0.082), (-0.082, -0.138),
  (0.0, -0.164), (0.082, -0.138),
  (0.116, -0.082), (0.100, -0.072),
  (0.070, -0.122), (0.0, -0.144),
  (-0.070, -0.122), (-0.100, -0.072)
] | fillet2d(0.006, segs=3)
_lens = extrude2d(_lens_prof, -0.016, 0.024, plane="xy") | mat("neon_lens", color=${p.accent}, metallic=0.15, roughness=0.10, emissive=${p.accent})

_ear_r = cyl(0.032, 0.028, segs=18, axis=x) | move(0.142, -0.006, 0.004) | mat("titanium", color=${p.metal}, metallic=0.84, roughness=0.24)
_ear_l = _ear_r | mirror(x) | mat("titanium", color=${p.metal}, metallic=0.84, roughness=0.24)
_antenna = cyl(0.0045, 0.095, segs=10) | rot(12, 0, 0) | move(0.152, 0.008, 0.064) | mat("titanium", color=${p.metal}, metallic=0.86, roughness=0.22)

visor_cyber = _frame | add(_lens) | add(_ear_r) | add(_ear_l) | add(_antenna) | smooth(angle=35)
`;
}

function recipeWizardHat(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Arcane Wizard Hat — wide contoured brim, belted gold band & curved swept spire
_brim = revolve([
  (0.108, 0.056), (0.258, 0.044),
  (0.262, 0.056), (0.165, 0.070),
  (0.122, 0.082), (0.108, 0.056)
], segs=32) | mat("cloth", color=${p.primary}, metallic=0.04, roughness=0.82)

_crown_base = revolve([
  (0.001, 0.070), (0.124, 0.070),
  (0.118, 0.110), (0.108, 0.130),
  (0.001, 0.130)
], segs=28) | mat("cloth", color=${p.primary}, metallic=0.04, roughness=0.82)

_spire_path = bezier([(0.0, 0.0, 0.105), (0.0, 0.015, 0.215), (0.0, 0.065, 0.315), (0.0, 0.135, 0.375)], segs=22)
_spire = sweep(circle2d(0.112, segs=24), _spire_path, scale_end=0.0, cap="round_tip") | mat("cloth", color=${p.primary}, metallic=0.04, roughness=0.82)

_hatband = torus(0.120, 0.014, segs=28, rings=10) | move(0, 0, 0.094) | mat("accent_band", color=${p.accent}, metallic=0.45, roughness=0.42)
_buckle = box(0.042, 0.022, 0.036) | bevel("all", 0.004, segs=2) | move(0, -0.126, 0.094) | mat("gold", color=${p.accent}, metallic=0.88, roughness=0.22)

hat_wizard = _brim | add(_crown_base) | add(_spire) | add(_hatband) | add(_buckle) | smooth(angle=42)
`;
}

function recipeCrown(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Royal Crown — beveled circlet, beaded moldings, 8 forged spires & front ruby bezel
_band = pipe(0.132, 0.114, 0.046, segs=32) | move(0, 0, 0.098) | mat("gold", color=${p.accent}, metallic=0.92, roughness=0.18)
_rim_bot = torus(0.124, 0.010, segs=32, rings=10) | move(0, 0, 0.076) | mat("gold", color=${p.accent}, metallic=0.92, roughness=0.18)
_rim_top = torus(0.124, 0.009, segs=32, rings=10) | move(0, 0, 0.120) | mat("gold", color=${p.accent}, metallic=0.92, roughness=0.18)

_spire = cone(0.019, 0.003, 0.068, segs=6) | move(0, 0, 0.150) | mat("gold", color=${p.accent}, metallic=0.92, roughness=0.18)
_orb = sphere(0.0085, segs=10, rings=8) | move(0, 0, 0.186) | mat("gold", color=${p.accent}, metallic=0.92, roughness=0.18)
_spires = (_spire | add(_orb)) | radial(8, r=0.123, axis=z)

_bezel = box(0.034, 0.018, 0.040) | bevel("all", 0.004, segs=2) | move(0, -0.134, 0.102) | mat("gold", color=${p.accent}, metallic=0.92, roughness=0.18)
_gem = sphere(0.013, segs=14, rings=10) | scale(0.95, 0.55, 1.25) | move(0, -0.142, 0.102) | mat("gem", color=${p.primary}, metallic=0.15, roughness=0.10, emissive=${p.primary})

crown_royal = _band | add(_rim_bot) | add(_rim_top) | add(_spires) | add(_bezel) | add(_gem) | smooth(angle=36)
`;
}

function recipeHood(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Ranger Hood — sculpted arched cowl & layered shoulder mantle
_cowl = loft([
  (-0.045, ellipse2d(0.152, 0.148, at=(0, 0.012), segs=26)),
  (0.020, ellipse2d(0.150, 0.162, at=(0, 0.018), segs=26)),
  (0.115, ellipse2d(0.142, 0.168, at=(0, 0.025), segs=26)),
  (0.185, ellipse2d(0.110, 0.142, at=(0, 0.038), segs=26)),
  (0.228, ellipse2d(0.045, 0.075, at=(0, 0.068), segs=26))
]) | mat("cloth", color=${p.primary}, metallic=0.04, roughness=0.84)

_face_cut = sphere(0.112, segs=20, rings=14) | move(0, -0.095, 0.048)
_trim = torus(0.148, 0.012, segs=26, rings=10) | move(0, 0.012, -0.042) | mat("cloth_dark", color=${p.primaryDark}, metallic=0.04, roughness=0.86)

hood_ranger = (_cowl | cut(_face_cut)) | add(_trim) | smooth(angle=45)
`;
}

// ============================================================================
// 4. SHOULDERS / PAULDRONS (side='l' -> +X, side='r' -> -X)
// ============================================================================

function recipeSteelPauldrons(opts) {
  const p = resolvePalette(opts);
  const s = p.side === 'l' ? 1 : -1;
  return `units("m")
# Layered Steel Pauldrons — 3 overlapping scalloped armor plates & brass rim trim
_cap = revolve([
  (0.088, 0.008), (0.106, 0.008),
  (0.104, 0.045), (0.084, 0.080),
  (0.046, 0.102), (0.001, 0.108),
  (0.001, 0.092), (0.042, 0.086),
  (0.074, 0.068), (0.090, 0.040),
  (0.088, 0.008)
], segs=26) | scale(1.08, 0.96, 0.92) | rot(0, ${(s * 24).toFixed(1)}, 0) | move(${(s * 0.022).toFixed(4)}, 0, 0.018) | mat("steel", color=${p.metal}, metallic=0.88, roughness=0.22)

_lame1 = torus(0.102, 0.014, segs=26, rings=10) | scale(1.06, 0.96, 0.72) | rot(0, ${(s * 28).toFixed(1)}, 0) | move(${(s * 0.032).toFixed(4)}, 0, -0.004) | mat("steel_dark", color=${p.metalDark}, metallic=0.86, roughness=0.26)
_lame2 = torus(0.096, 0.013, segs=26, rings=10) | scale(1.04, 0.94, 0.72) | rot(0, ${(s * 32).toFixed(1)}, 0) | move(${(s * 0.042).toFixed(4)}, 0, -0.030) | mat("steel", color=${p.metal}, metallic=0.88, roughness=0.22)
_rim = torus(0.104, 0.009, segs=26, rings=10) | scale(1.08, 0.96, 0.80) | rot(0, ${(s * 24).toFixed(1)}, 0) | move(${(s * 0.024).toFixed(4)}, 0, 0.014) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_crest = box(0.132, 0.018, 0.026) | bevel("all", 0.004, segs=2) | rot(0, ${(s * 24).toFixed(1)}, 0) | move(${(s * 0.032).toFixed(4)}, 0, 0.095) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)

pauldron_steel = _cap | add(_lame1) | add(_lame2) | add(_rim) | add(_crest) | smooth(angle=38)
`;
}

function recipeSpikedPauldrons(opts) {
  const p = resolvePalette(opts);
  const s = p.side === 'l' ? 1 : -1;
  return `units("m")
# Spiked War Pauldrons — scalloped steel lames, brass collar & 3 forged spikes
_cap = revolve([
  (0.090, 0.008), (0.108, 0.008),
  (0.106, 0.048), (0.086, 0.082),
  (0.048, 0.104), (0.001, 0.110),
  (0.001, 0.094), (0.042, 0.088),
  (0.076, 0.070), (0.092, 0.042),
  (0.090, 0.008)
], segs=26) | scale(1.10, 0.98, 0.94) | rot(0, ${(s * 24).toFixed(1)}, 0) | move(${(s * 0.024).toFixed(4)}, 0, 0.018) | mat("steel", color=${p.metal}, metallic=0.88, roughness=0.22)

_lame1 = torus(0.104, 0.014, segs=26, rings=10) | scale(1.06, 0.96, 0.72) | rot(0, ${(s * 28).toFixed(1)}, 0) | move(${(s * 0.034).toFixed(4)}, 0, -0.005) | mat("steel_dark", color=${p.metalDark}, metallic=0.86, roughness=0.26)
_rim = torus(0.106, 0.010, segs=26, rings=10) | scale(1.08, 0.96, 0.80) | rot(0, ${(s * 24).toFixed(1)}, 0) | move(${(s * 0.026).toFixed(4)}, 0, 0.014) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)

_main_spike = cone(0.024, 0.003, 0.115, segs=12) | rot(0, ${(s * 34).toFixed(1)}, 0) | move(${(s * 0.088).toFixed(4)}, 0, 0.128) | mat("steel_bright", color=${p.metalBright}, metallic=0.92, roughness=0.18)
_spike_base = cyl(0.030, 0.016, segs=12) | rot(0, ${(s * 34).toFixed(1)}, 0) | move(${(s * 0.058).toFixed(4)}, 0, 0.084) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_front_spike = cone(0.014, 0.002, 0.068, segs=10) | rot(-22, ${(s * 36).toFixed(1)}, 0) | move(${(s * 0.072).toFixed(4)}, -0.056, 0.095) | mat("steel_bright", color=${p.metalBright}, metallic=0.92, roughness=0.18)
_rear_spike = cone(0.014, 0.002, 0.068, segs=10) | rot(22, ${(s * 36).toFixed(1)}, 0) | move(${(s * 0.072).toFixed(4)}, 0.056, 0.095) | mat("steel_bright", color=${p.metalBright}, metallic=0.92, roughness=0.18)

pauldron_spiked = _cap | add(_lame1) | add(_rim) | add(_spike_base) | add(_main_spike) | add(_front_spike) | add(_rear_spike) | smooth(angle=36)
`;
}

function recipeLeatherMantle(opts) {
  const p = resolvePalette(opts);
  const s = p.side === 'l' ? 1 : -1;
  return `units("m")
# Leather Shoulder Mantle — layered sculpted hide cap, strap & bronze studs
_pad = loft([
  (-0.025, ellipse2d(0.108, 0.096, segs=22)),
  (0.022, ellipse2d(0.102, 0.090, segs=22)),
  (0.062, ellipse2d(0.078, 0.070, segs=22)),
  (0.084, ellipse2d(0.042, 0.038, segs=22))
]) | rot(0, ${(s * 22).toFixed(1)}, 0) | move(${(s * 0.020).toFixed(4)}, 0, 0.008) | mat("leather", color=${p.leather}, metallic=0.05, roughness=0.78)

_edge = torus(0.104, 0.010, segs=22, rings=8) | scale(1.0, 0.90, 0.75) | rot(0, ${(s * 22).toFixed(1)}, 0) | move(${(s * 0.026).toFixed(4)}, 0, -0.014) | mat("leather_dark", color=${p.leatherDark}, metallic=0.06, roughness=0.80)
_strap = box(0.140, 0.028, 0.014) | bevel("all", 0.003, segs=2) | rot(0, ${(s * 22).toFixed(1)}, 0) | move(${(s * 0.018).toFixed(4)}, 0, 0.074) | mat("leather_dark", color=${p.leatherDark}, metallic=0.06, roughness=0.80)
_studs = [sphere(0.008, segs=10, rings=6) | move(${(s * 0.096).toFixed(4)}, y, 0.012) | mat("bronze", color=${p.accent}, metallic=0.84, roughness=0.28) for y in [-0.042, 0.0, 0.042]]

mantle_leather = _pad | add(_edge) | add(_strap) | add(_studs) | smooth(angle=42)
`;
}

function recipeCyberPads(opts) {
  const p = resolvePalette(opts);
  const s = p.side === 'l' ? 1 : -1;
  return `units("m")
# Cyber Exo Shoulder Pads — beveled armor shell, intake cowling & emissive accent bar
_plate = box(0.155, 0.148, 0.076) | bevel("all", 0.014, segs=2) | rot(0, ${(s * 18).toFixed(1)}, 0) | move(${(s * 0.032).toFixed(4)}, 0, 0.036) | mat("composite", color=${p.slateDark}, metallic=0.72, roughness=0.28)
_upper_cowl = box(0.118, 0.112, 0.038) | bevel("all", 0.008, segs=2) | rot(0, ${(s * 18).toFixed(1)}, 0) | move(${(s * 0.024).toFixed(4)}, 0, 0.078) | mat("slate_mid", color=${p.slateMid}, metallic=0.76, roughness=0.26)
_lower_guard = box(0.132, 0.124, 0.034) | bevel("all", 0.008, segs=2) | rot(0, ${(s * 28).toFixed(1)}, 0) | move(${(s * 0.056).toFixed(4)}, 0, -0.012) | mat("titanium", color=${p.metal}, metallic=0.84, roughness=0.24)
_glow = box(0.024, 0.106, 0.018) | bevel("all", 0.003, segs=2) | rot(0, ${(s * 18).toFixed(1)}, 0) | move(${(s * 0.106).toFixed(4)}, 0, 0.038) | mat("neon", color=${p.accent}, metallic=0.15, roughness=0.12, emissive=${p.accent})

pauldron_cyber = _plate | add(_upper_cowl) | add(_lower_guard) | add(_glow)
`;
}

// ============================================================================
// 5. TORSO ARMOR & CLOTHING (front faces -Y -> +Z glTF)
// ============================================================================

function recipeCuirass(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Sculpted Plate Cuirass — contoured pectoral breastplate, gorget rim, crest & flared fauld
_body = loft([
  (-0.155, ellipse2d(0.146, 0.114, segs=28)),
  (-0.080, ellipse2d(0.140, 0.110, segs=28)),
  (0.010, ellipse2d(0.166, 0.132, at=(0, -0.008), segs=28)),
  (0.095, ellipse2d(0.172, 0.134, at=(0, -0.010), segs=28)),
  (0.160, ellipse2d(0.152, 0.114, segs=28))
]) | mat("steel", color=${p.metal}, metallic=0.88, roughness=0.22)

_gorget = torus(0.112, 0.018, segs=28, rings=10) | scale(1.18, 0.94, 0.85) | move(0, -0.004, 0.162) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_waist_rim = torus(0.144, 0.014, segs=28, rings=10) | scale(1.02, 0.82, 0.85) | move(0, 0, -0.145) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)

_fauld = loft([
  (-0.215, ellipse2d(0.164, 0.128, segs=26)),
  (-0.152, ellipse2d(0.148, 0.116, segs=26))
]) | mat("steel_dark", color=${p.metalDark}, metallic=0.86, roughness=0.26)

_pec_l = box(0.112, 0.036, 0.088) | bevel("all", 0.012, segs=2) | rot(0, 0, -10) | move(-0.068, -0.124, 0.062) | mat("steel_bright", color=${p.metalBright}, metallic=0.90, roughness=0.20)
_pec_r = _pec_l | mirror(x) | mat("steel_bright", color=${p.metalBright}, metallic=0.90, roughness=0.20)

_emblem = box(0.064, 0.022, 0.084) | bevel("all", 0.006, segs=2) | rot(0, 45, 0) | move(0, -0.138, 0.056) | mat("brass", color=${p.accent}, metallic=0.90, roughness=0.20)
_shoulder_r = box(0.048, 0.148, 0.022) | bevel("all", 0.005, segs=2) | move(0.128, 0, 0.162) | mat("brass", color=${p.accent}, metallic=0.86, roughness=0.25)
_shoulder_l = _shoulder_r | mirror(x) | mat("brass", color=${p.accent}, metallic=0.86, roughness=0.25)

torso_cuirass = _body | add(_gorget) | add(_waist_rim) | add(_fauld) | add(_pec_l) | add(_pec_r) | add(_emblem) | add(_shoulder_r) | add(_shoulder_l) | smooth(angle=38)
`;
}

function recipeExoVest(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Cyber Exo-Vest — faceted armored chest rig, shoulder harness & glowing reactor core
_chassis = loft([
  (-0.155, rect2d(0.285, 0.220) | fillet2d(0.045, segs=4)),
  (-0.020, rect2d(0.325, 0.255) | fillet2d(0.050, segs=4)),
  (0.110, rect2d(0.340, 0.260) | fillet2d(0.052, segs=4)),
  (0.162, rect2d(0.295, 0.220) | fillet2d(0.045, segs=4))
]) | mat("composite", color=${p.slateDark}, metallic=0.72, roughness=0.28)

_chest_plate = box(0.245, 0.042, 0.165) | bevel("all", 0.012, segs=2) | move(0, -0.124, 0.048) | mat("slate_mid", color=${p.slateMid}, metallic=0.76, roughness=0.26)
_ab_plate = box(0.195, 0.032, 0.105) | bevel("all", 0.008, segs=2) | move(0, -0.118, -0.088) | mat("titanium", color=${p.metal}, metallic=0.82, roughness=0.26)
_core_ring = cyl(0.052, 0.024, segs=24, axis=y) | move(0, -0.142, 0.052) | mat("titanium", color=${p.metal}, metallic=0.88, roughness=0.20)
_core_glow = cyl(0.036, 0.030, segs=20, axis=y) | move(0, -0.145, 0.052) | mat("neon", color=${p.accent}, metallic=0.10, roughness=0.10, emissive=${p.accent})
_collar = pipe(0.118, 0.095, 0.038, segs=24) | move(0, 0.006, 0.172) | mat("slate_mid", color=${p.slateMid}, metallic=0.74, roughness=0.28)
_strap_r = box(0.056, 0.185, 0.028) | bevel("all", 0.006, segs=2) | move(0.118, 0, 0.168) | mat("titanium", color=${p.metal}, metallic=0.82, roughness=0.26)
_strap_l = _strap_r | mirror(x) | mat("titanium", color=${p.metal}, metallic=0.82, roughness=0.26)

torso_exo = _chassis | add(_chest_plate) | add(_ab_plate) | add(_core_ring) | add(_core_glow) | add(_collar) | add(_strap_r) | add(_strap_l)
`;
}

function recipeChainmail(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Steel Chainmail Hauberk — contoured maille torso with horizontal link bands & belt harness
_hauberk = loft([
  (-0.205, ellipse2d(0.158, 0.126, segs=26)),
  (-0.085, ellipse2d(0.146, 0.118, segs=26)),
  (0.035, ellipse2d(0.164, 0.130, segs=26)),
  (0.155, ellipse2d(0.148, 0.116, segs=26))
]) | mat("maille", color=${p.metalDark}, metallic=0.78, roughness=0.44)

_bands = [torus(0.148, 0.011, segs=26, rings=8) | scale(1.06, 0.85, 0.72) | move(0, 0, z) | mat("maille_bright", color=${p.metal}, metallic=0.80, roughness=0.38) for z in [-0.175, -0.115, -0.055, 0.005, 0.065, 0.125]]
_collar = torus(0.112, 0.016, segs=24, rings=10) | scale(1.15, 0.92, 0.90) | move(0, 0, 0.160) | mat("leather", color=${p.leatherDark}, metallic=0.06, roughness=0.78)
_strap = box(0.044, 0.285, 0.360) | bevel("all", 0.006, segs=2) | rot(0, 32, 0) | move(0, 0, 0.010) | mat("leather", color=${p.leather}, metallic=0.06, roughness=0.76)

torso_chainmail = _hauberk | add(_bands) | add(_collar) | add(_strap) | smooth(angle=38)
`;
}

function recipeRangerCoat(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Ranger Leather Coat — flared leather vest, upturned collar, bandolier & brass clasp
_coat = loft([
  (-0.215, ellipse2d(0.176, 0.142, segs=26)),
  (-0.090, ellipse2d(0.150, 0.120, segs=26)),
  (0.035, ellipse2d(0.168, 0.132, segs=26)),
  (0.155, ellipse2d(0.150, 0.116, segs=26))
]) | mat("coat", color=${p.primary}, metallic=0.05, roughness=0.78)

_collar = pipe(0.126, 0.104, 0.062, segs=24) | scale(1.08, 0.96, 1.0) | move(0, 0.008, 0.176) | mat("leather", color=${p.leather}, metallic=0.05, roughness=0.78)
_lapel_r = box(0.048, 0.036, 0.220) | bevel("all", 0.006, segs=2) | rot(0, -10, 0) | move(0.046, -0.126, 0.032) | mat("leather_dark", color=${p.leatherDark}, metallic=0.06, roughness=0.80)
_lapel_l = _lapel_r | mirror(x) | mat("leather_dark", color=${p.leatherDark}, metallic=0.06, roughness=0.80)
_bandolier = box(0.046, 0.290, 0.355) | bevel("all", 0.006, segs=2) | rot(0, 34, 0) | move(0, 0, 0.012) | mat("leather", color=${p.leather}, metallic=0.06, roughness=0.78)
_buckle = box(0.048, 0.022, 0.048) | bevel("all", 0.004, segs=2) | move(-0.036, -0.142, 0.048) | mat("brass", color=${p.accent}, metallic=0.86, roughness=0.25)

torso_ranger = _coat | add(_collar) | add(_lapel_r) | add(_lapel_l) | add(_bandolier) | add(_buckle) | smooth(angle=40)
`;
}

function recipeTunic(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Adventurer Tunic — tailored cloth bodice, embroidered trim & waist sash
_tunic = loft([
  (-0.195, ellipse2d(0.168, 0.136, segs=26)),
  (-0.085, ellipse2d(0.146, 0.118, segs=26)),
  (0.040, ellipse2d(0.164, 0.130, segs=26)),
  (0.155, ellipse2d(0.148, 0.114, segs=26))
]) | mat("cloth", color=${p.primary}, metallic=0.03, roughness=0.84)

_neck_trim = torus(0.106, 0.014, segs=24, rings=8) | scale(1.16, 0.92, 0.85) | move(0, -0.004, 0.156) | mat("accent_trim", color=${p.accent}, metallic=0.12, roughness=0.60)
_sash = torus(0.148, 0.018, segs=26, rings=10) | scale(1.02, 0.84, 1.0) | move(0, 0, -0.095) | mat("cloth_dark", color=${p.primaryDark}, metallic=0.04, roughness=0.84)
_hem_trim = torus(0.165, 0.010, segs=26, rings=8) | scale(1.02, 0.82, 0.85) | move(0, 0, -0.190) | mat("accent_trim", color=${p.accent}, metallic=0.12, roughness=0.60)

torso_tunic = _tunic | add(_neck_trim) | add(_sash) | add(_hem_trim) | smooth(angle=42)
`;
}

function recipeMageRobe(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Arcane Mage Robe — flared velvet bodice, mystical high collar, embroidered stole & brooch
_robe = loft([
  (-0.260, ellipse2d(0.205, 0.165, segs=26)),
  (-0.100, ellipse2d(0.154, 0.124, segs=26)),
  (0.040, ellipse2d(0.166, 0.132, segs=26)),
  (0.158, ellipse2d(0.148, 0.116, segs=26))
]) | mat("robe", color=${p.primary}, metallic=0.04, roughness=0.82)

_stole = box(0.078, 0.315, 0.420) | bevel("all", 0.008, segs=2) | move(0, -0.012, -0.045) | mat("stole", color=${p.accent}, metallic=0.22, roughness=0.52)
_collar = pipe(0.124, 0.104, 0.078, segs=24) | move(0, 0.012, 0.186) | mat("robe_dark", color=${p.primaryDark}, metallic=0.04, roughness=0.82)
_brooch = sphere(0.022, segs=14, rings=10) | scale(1.0, 0.55, 1.25) | move(0, -0.148, 0.112) | mat("arcane", color=${p.accent}, metallic=0.25, roughness=0.14, emissive=${p.accent})

torso_robe = _robe | add(_stole) | add(_collar) | add(_brooch) | smooth(angle=42)
`;
}

// ============================================================================
// 6. BACK SLOT (extends behind character along +Y -> -Z in glTF)
// ============================================================================

function recipeBackpack(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Adventurer Field Backpack — molded pack body, twin side pouches, top bedroll & brass clasps
_pack = box(0.275, 0.155, 0.355) | bevel("all", 0.024, segs=2) | move(0, 0.095, -0.035) | mat("leather", color=${p.leather}, metallic=0.05, roughness=0.80)
_flap = box(0.288, 0.168, 0.088) | bevel("all", 0.018, segs=2) | move(0, 0.098, 0.128) | mat("leather_dark", color=${p.leatherDark}, metallic=0.05, roughness=0.82)
_rear_pouch = box(0.195, 0.068, 0.145) | bevel("all", 0.014, segs=2) | move(0, 0.184, -0.095) | mat("leather_dark", color=${p.leatherDark}, metallic=0.05, roughness=0.82)

_side_r = box(0.062, 0.105, 0.165) | bevel("all", 0.012, segs=2) | move(0.154, 0.095, -0.072) | mat("leather_dark", color=${p.leatherDark}, metallic=0.05, roughness=0.82)
_side_l = _side_r | mirror(x) | mat("leather_dark", color=${p.leatherDark}, metallic=0.05, roughness=0.82)

_strap_r = box(0.028, 0.020, 0.255) | bevel("all", 0.004, segs=2) | move(0.078, 0.172, 0.020) | mat("leather_dark", color=${p.leatherDark}, metallic=0.06, roughness=0.80)
_strap_l = _strap_r | mirror(x) | mat("leather_dark", color=${p.leatherDark}, metallic=0.06, roughness=0.80)
_clasp_r = box(0.036, 0.024, 0.038) | bevel("all", 0.004, segs=2) | move(0.078, 0.180, 0.062) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_clasp_l = _clasp_r | mirror(x) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)

_bedroll = cyl(0.052, 0.330, segs=20, axis=x) | move(0, 0.098, 0.205) | mat("bedroll", color=${p.primary}, metallic=0.03, roughness=0.88)
_tie_r = torus(0.054, 0.007, segs=18, rings=8) | rot(0, 90, 0) | move(0.095, 0.098, 0.205) | mat("leather_dark", color=${p.leatherDark}, metallic=0.05, roughness=0.80)
_tie_l = _tie_r | mirror(x) | mat("leather_dark", color=${p.leatherDark}, metallic=0.05, roughness=0.80)

back_backpack = _pack | add(_flap) | add(_rear_pouch) | add(_side_r) | add(_side_l) | add(_strap_r) | add(_strap_l) | add(_clasp_r) | add(_clasp_l) | add(_bedroll) | add(_tie_r) | add(_tie_l) | smooth(angle=38)
`;
}

function recipeBedrollPack(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Expedition Bedroll Pack — framed rucksack with twin canvas sleeping rolls & brass hardware
_pack = box(0.285, 0.165, 0.340) | bevel("all", 0.024, segs=2) | move(0, 0.100, -0.040) | mat("leather", color=${p.leather}, metallic=0.05, roughness=0.82)
_frame_r = cyl(0.010, 0.440, segs=10) | move(0.148, 0.032, 0.0) | mat("wood", color=${p.wood}, metallic=0.05, roughness=0.76)
_frame_l = _frame_r | mirror(x) | mat("wood", color=${p.wood}, metallic=0.05, roughness=0.76)
_frame_top = cyl(0.010, 0.310, segs=10, axis=x) | move(0, 0.032, 0.215) | mat("wood", color=${p.wood}, metallic=0.05, roughness=0.76)

_top_roll = cyl(0.068, 0.365, segs=22, axis=x) | move(0, 0.102, 0.195) | mat("canvas", color=${p.primary}, metallic=0.03, roughness=0.88)
_bot_roll = cyl(0.048, 0.310, segs=20, axis=x) | move(0, 0.106, -0.232) | mat("canvas_dark", color=${p.primaryDark}, metallic=0.03, roughness=0.88)
_pocket = box(0.210, 0.072, 0.155) | bevel("all", 0.014, segs=2) | move(0, 0.190, -0.065) | mat("leather_dark", color=${p.leatherDark}, metallic=0.05, roughness=0.82)
_clasp_r = box(0.036, 0.024, 0.038) | bevel("all", 0.004, segs=2) | move(0.082, 0.192, 0.068) | mat("brass", color=${p.accent}, metallic=0.86, roughness=0.24)
_clasp_l = _clasp_r | mirror(x) | mat("brass", color=${p.accent}, metallic=0.86, roughness=0.24)

back_bedroll = _pack | add(_frame_r) | add(_frame_l) | add(_frame_top) | add(_top_roll) | add(_bot_roll) | add(_pocket) | add(_clasp_r) | add(_clasp_l) | smooth(angle=38)
`;
}

function recipeQuiver(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Ranger Arrow Quiver — tapered leather tube, brass collar & 5 fletched arrows
_tube = revolve([
  (0.001, -0.220), (0.044, -0.220),
  (0.048, -0.190), (0.062, 0.165),
  (0.068, 0.215), (0.050, 0.215),
  (0.046, 0.145), (0.001, 0.145)
], segs=22) | mat("leather", color=${p.leather}, metallic=0.05, roughness=0.78)

_collar = torus(0.065, 0.010, segs=22, rings=8) | move(0, 0, 0.206) | mat("brass", color=${p.accent}, metallic=0.86, roughness=0.24)
_mid_band = torus(0.056, 0.008, segs=22, rings=8) | move(0, 0, 0.015) | mat("leather_dark", color=${p.leatherDark}, metallic=0.05, roughness=0.80)
_cap = cone(0.045, 0.022, 0.042, segs=18) | move(0, 0, -0.238) | mat("brass", color=${p.accent}, metallic=0.86, roughness=0.24)

def arrow(ax, ay, az) = (
  cyl(0.0055, 0.175, segs=8) | move(ax, ay, az) | mat("wood", color=${p.wood}, metallic=0.04, roughness=0.75)
  | add(cone(0.018, 0.004, 0.068, segs=4) | move(ax, ay, az + 0.072) | mat("fletch", color=${p.accent}, metallic=0.05, roughness=0.70))
)
_arrows = arrow(0.0, 0.0, 0.245) | add(arrow(0.024, 0.014, 0.235)) | add(arrow(-0.024, 0.012, 0.238)) | add(arrow(0.016, -0.022, 0.228)) | add(arrow(-0.018, -0.020, 0.232))

back_quiver = (_tube | add(_collar) | add(_mid_band) | add(_cap) | add(_arrows)) | rot(0, 20, 0) | move(0.065, 0.095, 0.015) | smooth(angle=38)
`;
}

function recipeJetpack(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Twin-Nozzle Thruster Jetpack — armored chassis, twin fuel tanks, flared bells & fins
_chassis = box(0.265, 0.130, 0.315) | bevel("all", 0.018, segs=2) | move(0, 0.088, 0.0) | mat("composite", color=${p.slateDark}, metallic=0.76, roughness=0.26)
_core_pack = box(0.115, 0.075, 0.195) | bevel("all", 0.012, segs=2) | move(0, 0.155, 0.020) | mat("slate_mid", color=${p.slateMid}, metallic=0.78, roughness=0.26)
_status = box(0.058, 0.018, 0.022) | move(0, 0.192, 0.072) | mat("neon", color=${p.accent}, metallic=0.15, roughness=0.12, emissive=${p.accent})

_tank_body = revolve([
  (0.001, -0.170), (0.052, -0.170),
  (0.056, -0.140), (0.056, 0.135),
  (0.044, 0.172), (0.001, 0.185)
], segs=22) | mat("titanium", color=${p.metal}, metallic=0.86, roughness=0.22)
_tank_band = torus(0.057, 0.007, segs=22, rings=8) | move(0, 0, 0.040) | mat("composite", color=${p.slateDark}, metallic=0.74, roughness=0.28)
_nozzle = revolve([
  (0.032, -0.165), (0.046, -0.195),
  (0.056, -0.258), (0.046, -0.258),
  (0.034, -0.195), (0.001, -0.175)
], segs=22) | mat("slate_mid", color=${p.slateMid}, metallic=0.84, roughness=0.26)
_plume = cone(0.034, 0.008, 0.072, segs=16) | move(0, 0, -0.258) | mat("thruster", color=${p.accent}, metallic=0.10, roughness=0.10, emissive=${p.accent})

_pod_r = (_tank_body | add(_tank_band) | add(_nozzle) | add(_plume)) | move(0.095, 0.128, -0.010)
_pod_l = _pod_r | mirror(x)

_fin_prof = [(0.0, 0.04), (0.088, 0.165), (0.075, 0.215), (0.0, 0.160)] | fillet2d(0.008, segs=3)
_fin_r = extrude2d(_fin_prof, -0.008, 0.008, plane="yz") | move(0.118, 0.120, 0.035) | mat("titanium", color=${p.metal}, metallic=0.84, roughness=0.24)
_fin_l = _fin_r | mirror(x) | mat("titanium", color=${p.metal}, metallic=0.84, roughness=0.24)

back_jetpack = _chassis | add(_core_pack) | add(_status) | add(_pod_r) | add(_pod_l) | add(_fin_r) | add(_fin_l) | smooth(angle=38)
`;
}

// ============================================================================
// 7. BELT / WAIST (front buckle at -Y -> +Z glTF)
// ============================================================================

function recipeUtilityBelt(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Adventurer Utility Belt — contoured hip ring, beveled brass buckle & 4 sculpted pouches
_ring = pipe(0.158, 0.136, 0.064, segs=30) | scale(1.04, 0.88, 1.0) | move(0, 0, 0.040) | mat("leather_dark", color=${p.leatherDark}, metallic=0.06, roughness=0.76)
_buckle_frame = box(0.082, 0.026, 0.076) | bevel("all", 0.006, segs=2) | move(0, -0.144, 0.040) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_buckle_core = box(0.052, 0.030, 0.046) | bevel("all", 0.003, segs=2) | move(0, -0.144, 0.040) | mat("leather", color=${p.leather}, metallic=0.05, roughness=0.78)
_buckle_pin = cyl(0.005, 0.056, segs=10, axis=x) | move(0, -0.158, 0.040) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)

def pouch(px, py, rotz) = (
  (
    box(0.058, 0.086, 0.098) | bevel("all", 0.010, segs=2) | mat("leather", color=${p.leather}, metallic=0.05, roughness=0.78)
    | add(box(0.064, 0.092, 0.032) | bevel("all", 0.007, segs=2) | move(0, 0, 0.038) | mat("leather_dark", color=${p.leatherDark}, metallic=0.06, roughness=0.80))
    | add(sphere(0.008, segs=10, rings=6) | move(0.032, 0, 0.022) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22))
  ) | rot(0, 0, rotz) | move(px, py, 0.024)
)

_p1 = pouch(0.168, -0.028, -12)
_p2 = _p1 | mirror(x)
_p3 = pouch(0.148, 0.078, 32)
_p4 = _p3 | mirror(x)

belt_utility = _ring | add(_buckle_frame) | add(_buckle_core) | add(_buckle_pin) | add(_p1) | add(_p2) | add(_p3) | add(_p4) | smooth(angle=38)
`;
}

function recipeKnightBelt(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Knight Tasset Belt — armored waist girdle, heraldic clasp & overlapping steel hip tassets
_ring = pipe(0.160, 0.138, 0.068, segs=30) | scale(1.04, 0.88, 1.0) | move(0, 0, 0.042) | mat("leather_dark", color=${p.leatherDark}, metallic=0.08, roughness=0.72)
_clasp = box(0.088, 0.030, 0.082) | bevel("all", 0.007, segs=2) | move(0, -0.146, 0.042) | mat("brass", color=${p.accent}, metallic=0.90, roughness=0.20)

_tasset_prof = [(-0.062, 0.075), (0.062, 0.075), (0.056, -0.035), (0.0, -0.095), (-0.056, -0.035)] | fillet2d(0.012, segs=4)
_tasset_r = (
  extrude2d(_tasset_prof, -0.014, 0.014, plane="xz") | bevel("outer_rim", 0.004, segs=2) | mat("steel", color=${p.metal}, metallic=0.88, roughness=0.22)
  | add(box(0.118, 0.032, 0.016) | bevel("all", 0.003, segs=2) | move(0, 0, 0.025) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22))
  | add(box(0.106, 0.032, 0.016) | bevel("all", 0.003, segs=2) | move(0, 0, -0.028) | mat("steel_dark", color=${p.metalDark}, metallic=0.84, roughness=0.28))
) | rot(8, 0, -24) | move(0.128, -0.105, -0.068)
_tasset_l = _tasset_r | mirror(x)

_side_r = extrude2d(_tasset_prof, -0.014, 0.014, plane="yz") | bevel("outer_rim", 0.004, segs=2) | rot(0, -10, 0) | move(0.165, 0.012, -0.062) | mat("steel", color=${p.metal}, metallic=0.88, roughness=0.22)
_side_l = _side_r | mirror(x)

belt_knight = _ring | add(_clasp) | add(_tasset_r) | add(_tasset_l) | add(_side_r) | add(_side_l) | smooth(angle=36)
`;
}

function recipeAmmoBelt(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Tactical Ammo Belt — heavy web belt, quick-release buckle, 6 mag cells & twin canisters
_ring = pipe(0.158, 0.136, 0.066, segs=28) | scale(1.04, 0.88, 1.0) | move(0, 0, 0.040) | mat("composite", color=${p.slateDark}, metallic=0.35, roughness=0.58)
_buckle = box(0.088, 0.028, 0.070) | bevel("all", 0.006, segs=2) | move(0, -0.145, 0.040) | mat("titanium", color=${p.metal}, metallic=0.84, roughness=0.24)
_glow_bar = box(0.044, 0.010, 0.014) | move(0, -0.158, 0.040) | mat("neon", color=${p.accent}, metallic=0.15, roughness=0.12, emissive=${p.accent})

def mag(mx, my, rotz) = (
  box(0.044, 0.056, 0.102) | bevel("all", 0.006, segs=2) | mat("slate_mid", color=${p.slateMid}, metallic=0.58, roughness=0.38)
  | add(box(0.048, 0.060, 0.022) | bevel("all", 0.004, segs=2) | move(0, 0, 0.044) | mat("titanium", color=${p.metal}, metallic=0.80, roughness=0.28))
) | rot(0, 0, rotz) | move(mx, my, 0.026)

_m1 = mag(0.125, -0.102, -38)
_m2 = mag(0.168, -0.028, -10)
_m3 = _m1 | mirror(x)
_m4 = _m2 | mirror(x)
_can_r = cyl(0.024, 0.095, segs=14) | move(0.145, 0.075, 0.028) | mat("titanium", color=${p.metal}, metallic=0.82, roughness=0.26)
_can_l = _can_r | mirror(x)

belt_ammo = _ring | add(_buckle) | add(_glow_bar) | add(_m1) | add(_m2) | add(_m3) | add(_m4) | add(_can_r) | add(_can_l)
`;
}

// ============================================================================
// 8. LEG ARMOR (bonus slot for Plate Greaves)
// ============================================================================

function recipePlateGreaves(opts) {
  const p = resolvePalette(opts);
  const s = p.side === 'l' ? 1 : -1;
  return `units("m")
# Steel Plate Greaves — contoured shin armor & domed articulated knee cop (poleyn)
_shin = loft([
  (-0.300, ellipse2d(0.052, 0.056, segs=24)),
  (-0.180, ellipse2d(0.062, 0.066, segs=24)),
  (-0.060, ellipse2d(0.068, 0.070, segs=24))
]) | mat("steel", color=${p.metal}, metallic=0.88, roughness=0.22)

_ridge = box(0.020, 0.028, 0.230) | bevel("all", 0.005, segs=2) | move(0, -0.062, -0.180) | mat("steel_bright", color=${p.metalBright}, metallic=0.92, roughness=0.18)
_knee_cop = sphere(0.068, segs=20, rings=14) | scale(1.05, 0.90, 1.12) | move(0, -0.032, 0.0) | mat("steel", color=${p.metal}, metallic=0.88, roughness=0.22)
_knee_wing = box(0.028, 0.066, 0.072) | bevel("all", 0.008, segs=2) | move(${(s * 0.068).toFixed(4)}, -0.014, 0.0) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_rim_top = torus(0.068, 0.008, segs=22, rings=8) | move(0, 0, -0.062) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)

greave_plate = _shin | add(_ridge) | add(_knee_cop) | add(_knee_wing) | add(_rim_top) | smooth(angle=38)
`;
}

// ============================================================================
// 9. MAIN-HAND WEAPONS (grip at origin, blade/barrel along -Y -> +Z glTF!)
// ============================================================================

function recipeSword(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Forged 1H Broadsword — beveled double-edged blade, swept crossguard, leather grip & pommel
# Orientation: grip at origin, blade extends along -Y (-0.11..-0.95) -> +Z forward in glTF!
_blade_loft = loft([
  (0.0, [(0.028, 0.0), (0.0, 0.011), (-0.028, 0.0), (0.0, -0.011)]),
  (0.64, [(0.024, 0.0), (0.0, 0.009), (-0.024, 0.0), (0.0, -0.009)]),
  (0.76, [(0.016, 0.0), (0.0, 0.006), (-0.016, 0.0), (0.0, -0.006)]),
  (0.84, [(0.002, 0.0), (0.0, 0.0015), (-0.002, 0.0), (0.0, -0.0015)])
]) | rot(90, 0, 0) | move(0, -0.105, 0) | mat("blade_steel", color=${p.metalBright}, metallic=0.94, roughness=0.15)

_fuller = box(0.012, 0.560, 0.020) | bevel("all", 0.003, segs=2) | move(0, -0.400, 0) | mat("steel_dark", color=${p.metalDark}, metallic=0.88, roughness=0.24)

_guard_prof = [
  (-0.108, -0.028), (-0.068, -0.010), (0.0, -0.016),
  (0.068, -0.010), (0.108, -0.028), (0.112, -0.012),
  (0.072, 0.014), (0.0, 0.018), (-0.072, 0.014), (-0.112, -0.012)
] | fillet2d(0.006, segs=3)
_guard = extrude2d(_guard_prof, -0.017, 0.017, plane="xy") | bevel("top_rim", 0.004, segs=2) | bevel("bottom_rim", 0.004, segs=2) | move(0, -0.102, 0) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)

_grip = revolve([
  (0.001, -0.095), (0.018, -0.095),
  (0.016, -0.050), (0.020, 0.0),
  (0.016, 0.050), (0.018, 0.095), (0.001, 0.095)
], segs=18) | rot(90, 0, 0) | mat("leather_grip", color=${p.leatherDark}, metallic=0.05, roughness=0.80)

_rings = [torus(0.0185, 0.004, segs=16, rings=6) | rot(90, 0, 0) | move(0, y, 0) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22) for y in [-0.055, 0.0, 0.055]]
_pommel = revolve([
  (0.001, 0.092), (0.024, 0.100),
  (0.032, 0.122), (0.024, 0.145),
  (0.001, 0.155)
], segs=12) | rot(-90, 0, 0) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)

weapon_sword = _blade_loft | add(_fuller) | add(_guard) | add(_grip) | add(_rings) | add(_pommel)
`;
}

function recipeGreatsword(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Two-Handed Greatsword — long diamond blade, parrying lugs, sweeping quillons & faceted pommel
_blade = loft([
  (0.0, [(0.042, 0.0), (0.0, 0.015), (-0.042, 0.0), (0.0, -0.015)]),
  (0.95, [(0.036, 0.0), (0.0, 0.012), (-0.036, 0.0), (0.0, -0.012)]),
  (1.12, [(0.024, 0.0), (0.0, 0.008), (-0.024, 0.0), (0.0, -0.008)]),
  (1.24, [(0.003, 0.0), (0.0, 0.002), (-0.003, 0.0), (0.0, -0.002)])
]) | rot(90, 0, 0) | move(0, -0.145, 0) | mat("blade_steel", color=${p.metalBright}, metallic=0.94, roughness=0.14)

_lugs = box(0.115, 0.036, 0.020) | bevel("all", 0.005, segs=2) | move(0, -0.340, 0) | mat("steel", color=${p.metal}, metallic=0.90, roughness=0.20)

_guard_prof = [
  (-0.175, -0.042), (-0.095, -0.012), (0.0, -0.022),
  (0.095, -0.012), (0.175, -0.042), (0.180, -0.018),
  (0.098, 0.018), (0.0, 0.022), (-0.098, 0.018), (-0.180, -0.018)
] | fillet2d(0.008, segs=3)
_guard = extrude2d(_guard_prof, -0.022, 0.022, plane="xy") | bevel("top_rim", 0.005, segs=2) | bevel("bottom_rim", 0.005, segs=2) | move(0, -0.142, 0) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)

_grip = revolve([
  (0.001, -0.140), (0.021, -0.140),
  (0.018, -0.060), (0.023, 0.020),
  (0.018, 0.100), (0.021, 0.165), (0.001, 0.165)
], segs=18) | rot(90, 0, 0) | mat("leather_grip", color=${p.leatherDark}, metallic=0.05, roughness=0.80)

_pommel = revolve([
  (0.001, 0.160), (0.028, 0.172),
  (0.040, 0.202), (0.026, 0.232),
  (0.001, 0.246)
], segs=8) | rot(-90, 0, 0) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)

weapon_greatsword = _blade | add(_lugs) | add(_guard) | add(_grip) | add(_pommel)
`;
}

function recipeBattleAxe(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Bearded Double-Bit Battle Axe — turned wood haft, crescent-notched blades & top spear spike
_haft = cyl(0.021, 1.080, segs=16, axis=y) | move(0, -0.360, 0) | mat("wood", color=${p.wood}, metallic=0.04, roughness=0.78)
_grip_wrap = cyl(0.024, 0.240, segs=16, axis=y) | move(0, 0.020, 0) | mat("leather_dark", color=${p.leatherDark}, metallic=0.05, roughness=0.82)
_butt_cap = cone(0.025, 0.012, 0.055, segs=14) | rot(-90, 0, 0) | move(0, 0.200, 0) | mat("brass", color=${p.accent}, metallic=0.86, roughness=0.24)
_socket = box(0.068, 0.155, 0.062) | bevel("all", 0.010, segs=2) | move(0, -0.775, 0) | mat("steel_dark", color=${p.metalDark}, metallic=0.86, roughness=0.28)
_tip_spike = cone(0.024, 0.003, 0.135, segs=6) | rot(90, 0, 0) | move(0, -0.945, 0) | mat("steel_bright", color=${p.metalBright}, metallic=0.92, roughness=0.18)

_blade_prof = [
  (0.025, -0.045), (0.145, -0.095), (0.188, -0.145),
  (0.205, -0.065), (0.202, 0.045), (0.176, 0.128),
  (0.118, 0.088), (0.025, 0.042)
] | fillet2d(0.014, segs=4)
_blade_r = extrude2d(_blade_prof, -0.016, 0.016, plane="xy") | bevel("top_rim", 0.008, segs=2) | bevel("bottom_rim", 0.008, segs=2) | move(0, -0.775, 0) | mat("steel", color=${p.metal}, metallic=0.92, roughness=0.18)
_blade_l = _blade_r | mirror(x) | mat("steel", color=${p.metal}, metallic=0.92, roughness=0.18)

_collar = torus(0.026, 0.007, segs=16, rings=8) | rot(90, 0, 0) | move(0, -0.665, 0) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)

weapon_axe = _haft | add(_grip_wrap) | add(_butt_cap) | add(_socket) | add(_tip_spike) | add(_blade_r) | add(_blade_l) | add(_collar) | smooth(angle=34)
`;
}

function recipeWarHammer(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# War Hammer — iron-bound haft, beveled crushing face, armor-piercing fluke & top spike
_haft = cyl(0.022, 1.140, segs=16, axis=y) | move(0, -0.400, 0) | mat("wood", color=${p.wood}, metallic=0.04, roughness=0.78)
_wrap = cyl(0.025, 0.250, segs=16, axis=y) | move(0, 0.020, 0) | mat("leather_dark", color=${p.leatherDark}, metallic=0.05, roughness=0.82)
_pommel = sphere(0.028, segs=14, rings=10) | move(0, 0.180, 0) | mat("brass", color=${p.accent}, metallic=0.86, roughness=0.24)

_head_core = box(0.115, 0.128, 0.115) | bevel("all", 0.014, segs=2) | move(0, -0.860, 0) | mat("steel_dark", color=${p.metalDark}, metallic=0.86, roughness=0.28)
_hammer_face = cyl(0.068, 0.095, segs=8, axis=x) | move(0.098, -0.860, 0) | mat("steel", color=${p.metal}, metallic=0.90, roughness=0.20)
_face_rim = torus(0.064, 0.009, segs=16, rings=8) | rot(0, 90, 0) | move(0.132, -0.860, 0) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)

_beak = cone(0.042, 0.005, 0.145, segs=6) | rot(0, -90, 0) | move(-0.118, -0.860, 0) | mat("steel_bright", color=${p.metalBright}, metallic=0.92, roughness=0.18)
_top_spike = cone(0.026, 0.004, 0.130, segs=6) | rot(90, 0, 0) | move(0, -0.978, 0) | mat("steel_bright", color=${p.metalBright}, metallic=0.92, roughness=0.18)
_langet_f = box(0.016, 0.220, 0.056) | bevel("all", 0.003, segs=2) | move(0, -0.740, 0) | mat("brass", color=${p.accent}, metallic=0.86, roughness=0.24)

weapon_hammer = _haft | add(_wrap) | add(_pommel) | add(_head_core) | add(_hammer_face) | add(_face_rim) | add(_beak) | add(_top_spike) | add(_langet_f)
`;
}

function recipeRifle(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Tactical Sci-Fi Pulse Rifle — contoured receiver, shrouded barrel, optic & glowing energy rail
# Orientation: pistol grip near origin, barrel extends along -Y (-0.10..-0.86) -> +Z forward in glTF!
_receiver = box(0.062, 0.440, 0.105) | bevel("all", 0.010, segs=2) | move(0, -0.220, 0.045) | mat("composite", color=${p.slateDark}, metallic=0.68, roughness=0.30)
_shroud = box(0.056, 0.280, 0.088) | bevel("all", 0.010, segs=2) | move(0, -0.540, 0.048) | mat("slate_mid", color=${p.slateMid}, metallic=0.74, roughness=0.28)
_stock = box(0.048, 0.225, 0.102) | bevel("all", 0.010, segs=2) | move(0, 0.095, 0.026) | mat("composite", color=${p.slateDark}, metallic=0.58, roughness=0.38)
_barrel = cyl(0.016, 0.340, segs=16, axis=y) | move(0, -0.695, 0.056) | mat("titanium", color=${p.metal}, metallic=0.86, roughness=0.22)
_muzzle = cyl(0.022, 0.068, segs=12, axis=y) | move(0, -0.845, 0.056) | mat("slate_mid", color=${p.slateMid}, metallic=0.84, roughness=0.24)
_grip = box(0.038, 0.052, 0.125) | bevel("all", 0.008, segs=2) | rot(-16, 0, 0) | move(0, -0.025, -0.052) | mat("sole", color=${p.soleDark}, metallic=0.15, roughness=0.75)
_mag = box(0.038, 0.082, 0.168) | bevel("all", 0.007, segs=2) | rot(14, 0, 0) | move(0, -0.265, -0.072) | mat("slate_mid", color=${p.slateMid}, metallic=0.64, roughness=0.36)
_rail = box(0.032, 0.420, 0.018) | bevel("all", 0.003, segs=2) | move(0, -0.300, 0.104) | mat("titanium", color=${p.metal}, metallic=0.84, roughness=0.24)
_scope = cyl(0.024, 0.165, segs=16, axis=y) | move(0, -0.205, 0.136) | mat("composite", color=${p.slateDark}, metallic=0.76, roughness=0.26)
_lens = cyl(0.019, 0.016, segs=14, axis=y) | move(0, -0.285, 0.136) | mat("neon", color=${p.accent}, metallic=0.10, roughness=0.10, emissive=${p.accent})
_energy_strip = box(0.064, 0.185, 0.014) | move(0, -0.535, 0.068) | mat("neon", color=${p.accent}, metallic=0.10, roughness=0.10, emissive=${p.accent})

weapon_rifle = _receiver | add(_shroud) | add(_stock) | add(_barrel) | add(_muzzle) | add(_grip) | add(_mag) | add(_rail) | add(_scope) | add(_lens) | add(_energy_strip)
`;
}

function recipeStaff(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Arcane Quarterstaff — turned fluted pole, brass ferrules, crescent cradle & glowing crystal
_pole = cyl(0.019, 1.750, segs=16, axis=y) | move(0, -0.350, 0) | mat("wood", color=${p.wood}, metallic=0.05, roughness=0.74)
_ferrule_bot = cone(0.022, 0.010, 0.075, segs=14) | rot(-90, 0, 0) | move(0, 0.545, 0) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_ferrule_top = cyl(0.028, 0.075, segs=16, axis=y) | move(0, -1.210, 0) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_rings = [torus(0.023, 0.0055, segs=16, rings=8) | rot(90, 0, 0) | move(0, y, 0) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22) for y in [-0.15, 0.12, -1.05]]

_cradle_prof = [
  (-0.024, -1.205), (0.024, -1.205),
  (0.092, -1.265), (0.104, -1.365),
  (0.068, -1.462), (0.044, -1.452),
  (0.078, -1.362), (0.064, -1.280),
  (0.0, -1.258), (-0.064, -1.280),
  (-0.078, -1.362), (-0.044, -1.452),
  (-0.068, -1.462), (-0.104, -1.365),
  (-0.092, -1.265)
] | fillet2d(0.008, segs=3)
_cradle = extrude2d(_cradle_prof, -0.015, 0.015, plane="xy") | bevel("top_rim", 0.005, segs=2) | bevel("bottom_rim", 0.005, segs=2) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)

_seat = cyl(0.014, 0.085, segs=12, axis=y) | move(0, -1.275, 0) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_crystal = icosphere(0.056, subdiv=1) | scale(0.84, 1.32, 0.84) | move(0, -1.365, 0) | mat("arcane_orb", color=${p.accent}, metallic=0.15, roughness=0.10, emissive=${p.accent})

weapon_staff = _pole | add(_ferrule_bot) | add(_ferrule_top) | add(_rings) | add(_cradle) | add(_seat) | add(_crystal) | smooth(angle=36)
`;
}

function recipeDagger(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Forged Stiletto Dagger — beveled diamond blade, curved guard, wrapped grip & teardrop pommel
_blade = loft([
  (0.0, [(0.020, 0.0), (0.0, 0.008), (-0.020, 0.0), (0.0, -0.008)]),
  (0.24, [(0.015, 0.0), (0.0, 0.006), (-0.015, 0.0), (0.0, -0.006)]),
  (0.35, [(0.002, 0.0), (0.0, 0.0015), (-0.002, 0.0), (0.0, -0.0015)])
]) | rot(90, 0, 0) | move(0, -0.085, 0) | mat("blade_steel", color=${p.metalBright}, metallic=0.94, roughness=0.14)

_guard = box(0.112, 0.022, 0.026) | bevel("all", 0.005, segs=2) | move(0, -0.080, 0) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_grip = revolve([
  (0.001, -0.074), (0.015, -0.074),
  (0.013, -0.020), (0.016, 0.025),
  (0.014, 0.072), (0.001, 0.072)
], segs=16) | rot(90, 0, 0) | mat("leather_dark", color=${p.leatherDark}, metallic=0.05, roughness=0.80)
_pommel = sphere(0.022, segs=14, rings=10) | scale(0.95, 1.25, 0.95) | move(0, 0.090, 0) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)

weapon_dagger = _blade | add(_guard) | add(_grip) | add(_pommel)
`;
}

// ============================================================================
// 10. OFF-HAND (shields face -Y -> +Z glTF!)
// ============================================================================

function recipeShield(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Heraldic Heater Shield — beveled body, raised metallic rim, central umbo boss & rear grip
_prof = [
  (-0.225, 0.285), (0.225, 0.285),
  (0.232, 0.045), (0.168, -0.145),
  (0.0, -0.310), (-0.168, -0.145),
  (-0.232, 0.045)
] | fillet2d(0.024, segs=4)

_body = extrude2d(_prof, -0.020, 0.016, plane="xz") | bevel("outer_rim", 0.006, segs=2) | mat("shield_face", color=${p.primary}, metallic=0.25, roughness=0.46)

_rim_outer = _prof | offset2d(0.016, join="round", segs=4)
_rim_inner = _prof | offset2d(-0.016, join="round", segs=4)
_rim = extrude2d(_rim_outer, -0.028, 0.022, holes=[_rim_inner], plane="xz") | bevel("outer_rim", 0.005, segs=2) | mat("steel", color=${p.metal}, metallic=0.88, roughness=0.22)

_cross_v = box(0.042, 0.016, 0.545) | bevel("all", 0.004, segs=2) | move(0, -0.024, -0.010) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_cross_h = box(0.415, 0.016, 0.042) | bevel("all", 0.004, segs=2) | move(0, -0.024, 0.085) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)

_boss = revolve([
  (0.001, 0.0), (0.072, 0.0),
  (0.068, 0.014), (0.052, 0.036),
  (0.024, 0.052), (0.001, 0.056)
], segs=24) | rot(90, 0, 0) | move(0, -0.024, 0.085) | mat("steel_bright", color=${p.metalBright}, metallic=0.92, roughness=0.18)

_grip_bar = cyl(0.014, 0.145, segs=12) | move(0, 0.052, 0.040) | mat("leather_dark", color=${p.leatherDark}, metallic=0.05, roughness=0.82)
_grip_top = box(0.026, 0.044, 0.022) | move(0, 0.032, 0.105) | mat("steel_dark", color=${p.metalDark}, metallic=0.80, roughness=0.30)
_grip_bot = box(0.026, 0.044, 0.022) | move(0, 0.032, -0.025) | mat("steel_dark", color=${p.metalDark}, metallic=0.80, roughness=0.30)

offhand_shield = _body | add(_rim) | add(_cross_v) | add(_cross_h) | add(_boss) | add(_grip_bar) | add(_grip_top) | add(_grip_bot) | smooth(angle=36)
`;
}

function recipeBuckler(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Parrying Round Buckler — revolved domed plate, stepped steel rim, central boss & rivets
_plate = revolve([
  (0.001, 0.022), (0.145, 0.014),
  (0.205, -0.004), (0.215, 0.010),
  (0.205, 0.026), (0.140, 0.038),
  (0.001, 0.046)
], segs=32) | rot(90, 0, 0) | mat("steel", color=${p.metal}, metallic=0.88, roughness=0.22)

_rim = torus(0.206, 0.015, segs=32, rings=10) | rot(90, 0, 0) | move(0, -0.008, 0) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_inner_ring = torus(0.135, 0.008, segs=28, rings=8) | rot(90, 0, 0) | move(0, -0.032, 0) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_boss = revolve([
  (0.001, 0.0), (0.062, 0.0),
  (0.056, 0.018), (0.032, 0.046),
  (0.001, 0.062)
], segs=24) | rot(90, 0, 0) | move(0, -0.038, 0) | mat("steel_bright", color=${p.metalBright}, metallic=0.92, roughness=0.18)

_rivet = sphere(0.008, segs=10, rings=6) | move(0, -0.022, 0) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_rivets = _rivet | radial(8, r=0.175, axis=y)
_handle = cyl(0.014, 0.135, segs=12) | move(0, 0.046, 0) | mat("leather_dark", color=${p.leatherDark}, metallic=0.05, roughness=0.80)

offhand_buckler = _plate | add(_rim) | add(_inner_ring) | add(_boss) | add(_rivets) | add(_handle) | smooth(angle=38)
`;
}

function recipeSpellbook(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Arcane Spellbook Grimoire — beveled leather cover, parchment block, brass clasps & glowing sigil
_cover = box(0.215, 0.275, 0.056) | bevel("all", 0.008, segs=2) | mat("leather_cover", color=${p.primary}, metallic=0.08, roughness=0.68)
_pages = box(0.192, 0.252, 0.040) | bevel("all", 0.003, segs=2) | move(0.014, 0, 0) | mat("parchment", color=${p.parchment}, metallic=0.0, roughness=0.90)
_spine = cyl(0.030, 0.272, segs=16, axis=y) | move(-0.100, 0, 0) | mat("leather_dark", color=${p.primaryDark}, metallic=0.08, roughness=0.72)
_ribs = [torus(0.032, 0.006, segs=14, rings=6) | rot(90, 0, 0) | move(-0.100, y, 0) | mat("gold", color=${p.accent}, metallic=0.88, roughness=0.22) for y in [-0.092, -0.030, 0.030, 0.092]]

_clasp1 = box(0.024, 0.028, 0.060) | bevel("all", 0.004, segs=2) | move(0.104, -0.068, 0) | mat("gold", color=${p.accent}, metallic=0.88, roughness=0.22)
_clasp2 = box(0.024, 0.028, 0.060) | bevel("all", 0.004, segs=2) | move(0.104, 0.068, 0) | mat("gold", color=${p.accent}, metallic=0.88, roughness=0.22)

_sigil_ring = torus(0.058, 0.007, segs=24, rings=8) | move(0.008, 0, 0.030) | mat("gold", color=${p.accent}, metallic=0.90, roughness=0.20)
_sigil_gem = box(0.044, 0.044, 0.016) | bevel("all", 0.004, segs=2) | rot(0, 0, 45) | move(0.008, 0, 0.032) | mat("arcane", color=${p.accent}, metallic=0.15, roughness=0.12, emissive=${p.accent})

offhand_spellbook = _cover | add(_pages) | add(_spine) | add(_ribs) | add(_clasp1) | add(_clasp2) | add(_sigil_ring) | add(_sigil_gem)
`;
}

function recipeOffDagger(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Off-Hand Parrying Dagger (Main-Gauche) — slender blade & curved knuckle bow
_blade = loft([
  (0.0, [(0.018, 0.0), (0.0, 0.007), (-0.018, 0.0), (0.0, -0.007)]),
  (0.22, [(0.014, 0.0), (0.0, 0.005), (-0.014, 0.0), (0.0, -0.005)]),
  (0.34, [(0.002, 0.0), (0.0, 0.0015), (-0.002, 0.0), (0.0, -0.0015)])
]) | rot(90, 0, 0) | move(0, -0.075, 0) | mat("blade_steel", color=${p.metalBright}, metallic=0.94, roughness=0.14)

_guard = box(0.132, 0.022, 0.022) | bevel("all", 0.005, segs=2) | move(0, -0.072, 0) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_bow_path = bezier([(0.056, -0.068, 0.0), (0.078, -0.015, 0.0), (0.066, 0.055, 0.0), (0.014, 0.088, 0.0)], segs=14)
_bow = sweep(circle2d(0.007, segs=10), _bow_path, cap="round") | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_grip = cyl(0.014, 0.145, segs=14, axis=y) | mat("leather_dark", color=${p.leatherDark}, metallic=0.05, roughness=0.80)
_pommel = sphere(0.020, segs=12, rings=8) | move(0, 0.085, 0) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)

offhand_dagger = _blade | add(_guard) | add(_bow) | add(_grip) | add(_pommel)
`;
}

function recipeTorch(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Dungeon Brazier Torch — turned oak handle, iron cage basket & sculpted glowing flame
_handle = cone(0.014, 0.022, 0.360, segs=14) | move(0, 0, 0.020) | mat("wood", color=${p.wood}, metallic=0.04, roughness=0.80)
_collar = torus(0.025, 0.007, segs=16, rings=8) | move(0, 0, 0.195) | mat("iron", color=${p.slateDark}, metallic=0.82, roughness=0.36)
_basket = revolve([
  (0.024, 0.195), (0.048, 0.255),
  (0.056, 0.295), (0.046, 0.295),
  (0.038, 0.255), (0.018, 0.205),
  (0.024, 0.195)
], segs=16) | mat("iron", color=${p.slateDark}, metallic=0.82, roughness=0.36)

_flame = loft([
  (0.265, ellipse2d(0.042, 0.042, segs=16)),
  (0.320, ellipse2d(0.048, 0.044, at=(0.004, -0.004), segs=16)),
  (0.385, ellipse2d(0.024, 0.024, at=(-0.005, 0.005), segs=16)),
  (0.435, ellipse2d(0.004, 0.004, at=(0.003, -0.003), segs=16))
]) | mat("flame", color=(1.000, 0.560, 0.140), metallic=0.0, roughness=0.15, emissive=(1.000, 0.420, 0.050))

offhand_torch = _handle | add(_collar) | add(_basket) | add(_flame) | smooth(angle=42)
`;
}

// ============================================================================
// RECIPE MAP
// ============================================================================

export const SCULTA_GEAR_RECIPES = {
  // Gloves
  'gloves:leather_gloves': recipeLeatherGloves,
  'gloves:steel_gauntlets': recipeSteelGauntlets,
  'gloves:cyber_gloves': recipeCyberGloves,
  'gloves:mage_wraps': recipeMageWraps,

  // Footwear
  'footwear:boots': recipeBoots,
  'footwear:sabatons': recipeSabatons,
  'footwear:cyber_boots': recipeCyberBoots,
  'footwear:fur_boots': recipeFurBoots,

  // Headgear
  'head:helm': recipeHelm,
  'head:horned_helm': recipeHornedHelm,
  'head:visor': recipeVisor,
  'head:wizard_hat': recipeWizardHat,
  'head:crown': recipeCrown,
  'head:hood': recipeHood,

  // Shoulders
  'shoulders:steel_pauldrons': recipeSteelPauldrons,
  'shoulders:spiked_pauldrons': recipeSpikedPauldrons,
  'shoulders:leather_mantle': recipeLeatherMantle,
  'shoulders:cyber_pads': recipeCyberPads,

  // Torso
  'torso:cuirass': recipeCuirass,
  'torso:exo_vest': recipeExoVest,
  'torso:chainmail': recipeChainmail,
  'torso:ranger_coat': recipeRangerCoat,
  'torso:tunic': recipeTunic,
  'torso:mage_robe': recipeMageRobe,

  // Back
  'back:backpack': recipeBackpack,
  'back:quiver': recipeQuiver,
  'back:jetpack': recipeJetpack,
  'back:bedroll_pack': recipeBedrollPack,

  // Belt
  'belt:utility_belt': recipeUtilityBelt,
  'belt:knight_belt': recipeKnightBelt,
  'belt:ammo_belt': recipeAmmoBelt,

  // Legs
  'legs:plate_greaves': recipePlateGreaves,

  // Main-Hand Weapons
  'mainHand:sword': recipeSword,
  'mainHand:greatsword': recipeGreatsword,
  'mainHand:battle_axe': recipeBattleAxe,
  'mainHand:war_hammer': recipeWarHammer,
  'mainHand:rifle': recipeRifle,
  'mainHand:staff': recipeStaff,
  'mainHand:dagger': recipeDagger,

  // Off-Hand
  'offHand:shield': recipeShield,
  'offHand:buckler': recipeBuckler,
  'offHand:spellbook': recipeSpellbook,
  'offHand:off_dagger': recipeOffDagger,
  'offHand:torch': recipeTorch
};

/**
 * Build a Sculta-Pipe script for a given gear slot and item.
 * Returns `{ code, key }` or `null` if no recipe exists for `<slot>:<item>`.
 */
export function buildScultaGearScript(slot, item, opts = {}) {
  const key = `${String(slot || '').trim()}:${String(item || '').trim()}`;
  const fn = SCULTA_GEAR_RECIPES[key];
  if (!fn) return null;
  return {
    key,
    code: fn({
      primary: opts.primary || DEFAULT_PRIMARY,
      accent: opts.accent || DEFAULT_ACCENT,
      metal: opts.metal || DEFAULT_METAL,
      side: opts.side || 'r'
    })
  };
}

// ============================================================================
// STUDIO SHOWCASE PRESETS ("Forge with Sculta" card)
// ============================================================================

export const SCULTA_SHOWCASE_PRESETS = [
  {
    id: 'knight_gauntlet',
    name: 'Knight Plate Gauntlet',
    category: 'Armor',
    description: 'Watertight sculpted vambrace, articulated wrist lame, gilded rim & forged knuckle domes.',
    code: `${recipeSteelGauntlets({ primary: '#1d4ed8', accent: '#d97706', metal: '#cbd5e1', side: 'r' }).trim()}
showcase_gauntlet = gauntlet_steel | align_z0(0)
`
  },
  {
    id: 'armored_sabaton',
    name: 'Armored Sabaton Boot',
    category: 'Armor',
    description: 'Anatomically contoured medieval steel boot with overlapping vamp lames, tread sole & brass buckles.',
    code: `${recipeSabatons({ primary: '#1d4ed8', accent: '#d97706', metal: '#cbd5e1', side: 'r' }).trim()}
showcase_sabaton = boot_sabaton | align_z0(0)
`
  },
  {
    id: 'sallet_helm',
    name: 'Sallet Knight Helm',
    category: 'Armor',
    description: 'Revolved gothic sallet dome with beveled visor slit, gilded brow band & swept dorsal comb crest.',
    code: `${recipeHelm({ primary: '#1d4ed8', accent: '#d97706', metal: '#cbd5e1' }).trim()}
showcase_helm = helm_knight | align_z0(0)
`
  },
  {
    id: 'broadsword',
    name: 'Forged Broadsword',
    category: 'Weapons',
    description: 'Standing exhibition broadsword with fullered diamond blade, swept quillons & faceted pommel.',
    code: `units("m")
# Exhibition Broadsword — upright presentation orientation (grounded at z=0)
_blade = loft([
  (0.28, [(0.032, 0.0), (0.0, 0.012), (-0.032, 0.0), (0.0, -0.012)]),
  (0.96, [(0.026, 0.0), (0.0, 0.009), (-0.026, 0.0), (0.0, -0.009)]),
  (1.08, [(0.016, 0.0), (0.0, 0.006), (-0.016, 0.0), (0.0, -0.006)]),
  (1.16, [(0.002, 0.0), (0.0, 0.0015), (-0.002, 0.0), (0.0, -0.0015)])
]) | mat("blade_steel", color=(0.860, 0.890, 0.940), metallic=0.95, roughness=0.14)

_fuller = box(0.014, 0.022, 0.580) | bevel("all", 0.003, segs=2) | move(0, 0, 0.590) | mat("steel_dark", color=(0.450, 0.490, 0.560), metallic=0.88, roughness=0.24)

_guard_prof = [
  (-0.120, 0.028), (-0.072, 0.010), (0.0, 0.018),
  (0.072, 0.010), (0.120, 0.028), (0.124, 0.008),
  (0.076, -0.016), (0.0, -0.020), (-0.076, -0.016), (-0.124, 0.008)
] | fillet2d(0.007, segs=3)
_guard = extrude2d(_guard_prof, -0.018, 0.018, plane="xz") | bevel("outer_rim", 0.004, segs=2) | move(0, 0, 0.275) | mat("brass", color=(0.851, 0.565, 0.110), metallic=0.90, roughness=0.20)

_grip = revolve([
  (0.001, 0.065), (0.019, 0.065),
  (0.016, 0.125), (0.021, 0.175),
  (0.016, 0.225), (0.019, 0.268), (0.001, 0.268)
], segs=20) | mat("leather", color=(0.245, 0.140, 0.080), metallic=0.05, roughness=0.80)

_rings = [torus(0.0195, 0.004, segs=18, rings=6) | move(0, 0, z) | mat("brass", color=(0.851, 0.565, 0.110), metallic=0.88, roughness=0.22) for z in [0.115, 0.175, 0.225]]
_pommel = revolve([
  (0.001, 0.000), (0.024, 0.014),
  (0.034, 0.038), (0.024, 0.060),
  (0.001, 0.068)
], segs=10) | mat("brass", color=(0.851, 0.565, 0.110), metallic=0.90, roughness=0.20)

showcase_broadsword = _blade | add(_fuller) | add(_guard) | add(_grip) | add(_rings) | add(_pommel) | align_z0(0)
`
  },
  {
    id: 'heater_shield',
    name: 'Heraldic Heater Shield',
    category: 'Armor',
    description: 'Beveled medieval heater shield with raised steel rim, golden cross & domed umbo boss.',
    code: `${recipeShield({ primary: '#1d4ed8', accent: '#d97706', metal: '#cbd5e1' }).trim()}
showcase_shield = offhand_shield | align_z0(0)
`
  },
  {
    id: 'fortress_door',
    name: 'Fortress Arched Gate',
    category: 'Architecture',
    description: 'Arched cut-stone castle doorway with recessed iron-bound oak gate, hinge straps & ring knocker.',
    code: `units("m")
# Fortress Arched Gate — stone arch surround, paneled oak door, iron hinge bands & ring knocker
_arch_outer = [
  (-0.78, 0.0), (0.78, 0.0),
  (0.78, 1.52), (0.68, 1.88),
  (0.42, 2.16), (0.0, 2.28),
  (-0.42, 2.16), (-0.68, 1.88),
  (-0.78, 1.52)
] | fillet2d(0.04, segs=4)

_arch_inner = [
  (-0.56, 0.06), (0.56, 0.06),
  (0.56, 1.48), (0.48, 1.76),
  (0.28, 1.96), (0.0, 2.04),
  (-0.28, 1.96), (-0.48, 1.76),
  (-0.56, 1.48)
] | fillet2d(0.03, segs=4)

_frame = extrude2d(_arch_outer, -0.18, 0.18, holes=[_arch_inner], plane="xz") | bevel("outer_rim", 0.025, segs=2) | mat("stone", color=(0.460, 0.455, 0.440), metallic=0.05, roughness=0.86)
_threshold = box(1.66, 0.42, 0.08) | bevel("top_rim", 0.015, segs=2) | move(0, 0, 0.04) | mat("stone_dark", color=(0.360, 0.355, 0.345), metallic=0.05, roughness=0.88)

_door = extrude2d(_arch_inner, -0.06, 0.06, plane="xz") | mat("oak", color=(0.345, 0.205, 0.110), metallic=0.04, roughness=0.78)
_planks = [box(0.018, 0.135, 1.72) | move(x, 0, 0.96) | mat("oak_seam", color=(0.210, 0.120, 0.065), metallic=0.04, roughness=0.86) for x in [-0.36, -0.18, 0.0, 0.18, 0.36]]

_hinge_b = box(0.96, 0.028, 0.095) | bevel("all", 0.008, segs=2) | move(-0.08, -0.068, 0.48) | mat("wrought_iron", color=(0.145, 0.160, 0.185), metallic=0.84, roughness=0.38)
_hinge_t = box(0.96, 0.028, 0.095) | bevel("all", 0.008, segs=2) | move(-0.08, -0.068, 1.42) | mat("wrought_iron", color=(0.145, 0.160, 0.185), metallic=0.84, roughness=0.38)
_studs = [sphere(0.018, segs=10, rings=6) | move(x, -0.082, z) | mat("iron_stud", color=(0.240, 0.260, 0.300), metallic=0.86, roughness=0.32) for x in [-0.42, -0.18, 0.08, 0.32] for z in [0.48, 1.42]]

_knocker_plate = cyl(0.072, 0.026, segs=18, axis=y) | move(0.32, -0.068, 0.98) | mat("brass", color=(0.820, 0.560, 0.160), metallic=0.88, roughness=0.24)
_knocker_ring = torus(0.068, 0.014, segs=20, rings=8) | rot(90, 0, 0) | move(0.32, -0.092, 0.91) | mat("brass", color=(0.820, 0.560, 0.160), metallic=0.88, roughness=0.24)

showcase_fortress_door = _frame | add(_threshold) | add(_door) | add(_planks) | add(_hinge_b) | add(_hinge_t) | add(_studs) | add(_knocker_plate) | add(_knocker_ring) | align_z0(0)
`
  },
  {
    id: 'scifi_crate',
    name: 'Sci-Fi Supply Crate',
    category: 'Props',
    description: 'Beveled tactical cargo container with corner bumpers, reinforced lid, latch clasps & glowing beacon.',
    code: `units("m")
# Sci-Fi Tactical Supply Crate — chamfered hull, armor bumpers, ribbed panels & status beacon
_hull = box(0.86, 0.56, 0.48) | bevel("all", 0.045, segs=2) | move(0, 0, 0.25) | mat("hull", color=(0.180, 0.220, 0.285), metallic=0.62, roughness=0.36)
_lid = box(0.88, 0.58, 0.095) | bevel("all", 0.024, segs=2) | move(0, 0, 0.495) | mat("lid", color=(0.245, 0.295, 0.370), metallic=0.70, roughness=0.30)

_rib_f = [box(0.055, 0.028, 0.26) | bevel("all", 0.008, segs=2) | move(x, -0.282, 0.24) | mat("armor", color=(0.310, 0.365, 0.440), metallic=0.78, roughness=0.26) for x in [-0.24, -0.08, 0.08, 0.24]]
_rib_b = [box(0.055, 0.028, 0.26) | bevel("all", 0.008, segs=2) | move(x, 0.282, 0.24) | mat("armor", color=(0.310, 0.365, 0.440), metallic=0.78, roughness=0.26) for x in [-0.24, -0.08, 0.08, 0.24]]

_bumper = box(0.14, 0.14, 0.52) | bevel("all", 0.024, segs=2) | mat("bumper", color=(0.115, 0.135, 0.175), metallic=0.45, roughness=0.52)
_bumpers = [_bumper | move(sx * 0.39, sy * 0.24, 0.26) for sx in [-1, 1] for sy in [-1, 1]]

_latch = box(0.075, 0.036, 0.115) | bevel("all", 0.008, segs=2) | mat("accent", color=(0.880, 0.560, 0.080), metallic=0.84, roughness=0.25)
_latches = [_latch | move(x, -0.294, 0.44) for x in [-0.22, 0.22]]

_handle_r = torus(0.068, 0.014, segs=18, rings=8) | scale(0.75, 1.0, 0.65) | rot(0, 90, 0) | move(0.448, 0, 0.26) | mat("armor", color=(0.380, 0.435, 0.510), metallic=0.85, roughness=0.24)
_handle_l = _handle_r | mirror(x) | mat("armor", color=(0.380, 0.435, 0.510), metallic=0.85, roughness=0.24)

_beacon_ring = cyl(0.058, 0.028, segs=20) | move(0, 0, 0.548) | mat("bumper", color=(0.115, 0.135, 0.175), metallic=0.72, roughness=0.30)
_beacon = cyl(0.038, 0.034, segs=18) | move(0, 0, 0.554) | mat("neon", color=(0.140, 0.820, 0.960), metallic=0.10, roughness=0.10, emissive=(0.140, 0.820, 0.960))
_strip = box(0.32, 0.018, 0.024) | move(0, -0.292, 0.495) | mat("neon", color=(0.140, 0.820, 0.960), metallic=0.10, roughness=0.10, emissive=(0.140, 0.820, 0.960))

showcase_scifi_crate = _hull | add(_lid) | add(_rib_f) | add(_rib_b) | add(_bumpers) | add(_latches) | add(_handle_r) | add(_handle_l) | add(_beacon_ring) | add(_beacon) | add(_strip) | align_z0(0)
`
  }
];
