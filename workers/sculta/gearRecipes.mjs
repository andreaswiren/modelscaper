/**
 * Sculta v0.5.1 Hard-Surface Gear, Armor & Prop Recipe Library (Sculta-Pipe DSL).
 *
 * Coordinate convention:
 *   Sculta-Pipe uses Z-up metres (`units("m")`).
 *   Sculta glTF 2.0 export maps `(x, y, z)_sculta -> (x, z, -y)_gltf` (Y-up metres).
 *   Therefore, to point FORWARD (`+Z` in glTF), geometry faces `-Y` in Sculta:
 *     - Boots: flat sole at z=0.0, ankle at (0, 0, 0.085), heel at +Y (+0.068),
 *              full enclosed toe at -Y (-0.205), width 0.118m -> toe points +Z forward in glTF!
 *     - Helms / Visors / Cuirass / Belt buckles / Shields: front faces -Y -> +Z glTF!
 *     - Backpacks / Capes / Jetpacks / Quivers: bulk extends +Y -> -Z behind back in glTF!
 *     - Main-hand weapons: grip at origin, blade/barrel extends -Y -> +Z forward in glTF!
 *
 * Quality pipeline:
 *   Every exported piece finishes with:
 *     `| smooth(angle=...) | unwrap(angle=45, margin=0.01) | vcolor(ao=0.52, ambient=0.46)`
 *   emitting watertight meshes with real LSCM `TEXCOORD_0`, MikkTSpace `TANGENT`,
 *   smooth `NORMAL`, and baked per-vertex Ambient Occlusion in `COLOR_0`.
 */

const DEFAULT_PRIMARY = '#2563eb';
const DEFAULT_ACCENT = '#d97706';
const DEFAULT_METAL = '#94a3b8';

const FINISH_UV_AO = 'unwrap(angle=45, margin=0.01) | vcolor(ao=0.52, ambient=0.46)';

/**
 * Sculta v8 AAA finish pipeline: Link-Condition QEM decimation with a generous
 * high-definition floor (min 1400 faces — zero crushed rivets, bosses, or plates!),
 * silk-smooth normals (min 58 deg), LSCM UV unwrap + MikkTSpace tangents, and
 * baked per-vertex Ambient Occlusion.
 */
function finishGear(smoothAngle, maxFaces) {
  const effAngle = Math.max(smoothAngle, 58);
  const effFaces = Math.max(maxFaces, 1150);
  return `decimate(faces=${effFaces}) | smooth(angle=${effAngle}) | ${FINISH_UV_AO}`;
}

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
    primaryDark: tintTuple(primaryHex, 0.56, DEFAULT_PRIMARY),
    accent: hexToRgbTuple(accentHex),
    accentDark: tintTuple(accentHex, 0.60, DEFAULT_ACCENT),
    metal: hexToRgbTuple(metalHex),
    metalDark: tintTuple(metalHex, 0.50, DEFAULT_METAL),
    metalBright: tintTuple(metalHex, 1.18, DEFAULT_METAL),
    leather: '(0.420, 0.255, 0.145)',
    leatherDark: '(0.235, 0.135, 0.075)',
    soleDark: '(0.105, 0.100, 0.098)',
    visorDark: '(0.055, 0.062, 0.078)',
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
// PROCEDURAL 2D/3D SCULTA-PIPE PROFILE GENERATORS (AAA Hard-Surface Silhouettes)
// ============================================================================

function poly2d(pts) {
  return `[${pts.map(([x, y]) => `(${x.toFixed(4)}, ${y.toFixed(4)})`).join(', ')}]`;
}

function path3d(pts) {
  return `[${pts.map(([x, y, z]) => `(${x.toFixed(4)}, ${y.toFixed(4)}, ${z.toFixed(4)})`).join(', ')}]`;
}

/**
 * 360-degree Gothic / anatomical torso cross-section with a crisp medial front
 * V-ridge sternum keel (at -Y) and sculpted dorsal spine contour (at +Y).
 */
function torsoSlice(rx, ryF, ryB, keel = 0.022, spineIn = 0.008, yOff = 0, segs = 22) {
  const pts = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const cx = Math.cos(a);
    const sy = Math.sin(a);
    const x = rx * cx;
    let y;
    if (sy < 0) {
      const peak = Math.pow(-sy, 3.0);
      y = sy * ryF - keel * peak + yOff;
    } else {
      const backDip = Math.pow(sy, 6.0);
      y = sy * ryB - spineIn * backDip + yOff;
    }
    pts.push([x, y]);
  }
  return poly2d(pts);
}

/**
 * Contoured cloth/skirt cross-section with soft radial drapery pleats for flowing
 * mage robes and flared ranger coat tails.
 */
function pleatedSkirtSlice(rx, ryF, ryB, amp = 0.010, pleats = 10, yOff = 0, segs = 28) {
  const pts = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const cx = Math.cos(a);
    const sy = Math.sin(a);
    const ripple = 1.0 + (amp / Math.max(rx, 0.08)) * Math.cos(a * pleats);
    const x = rx * cx * ripple;
    const y = (sy < 0 ? sy * ryF : sy * ryB) * ripple + yOff;
    pts.push([x, y]);
  }
  return poly2d(pts);
}

/**
 * Faceted hexagonal-ovoid exo-armor torso cross-section (sci-fi ballistic rig).
 */
function exoTorsoSlice(rx, ryF, ryB, bevelF = 0.56, yOff = 0) {
  return poly2d([
    [rx, yOff],
    [rx * 0.78, ryB * 0.74 + yOff],
    [rx * 0.36, ryB + yOff],
    [-rx * 0.36, ryB + yOff],
    [-rx * 0.78, ryB * 0.74 + yOff],
    [-rx, yOff],
    [-rx * 0.84, -ryF * 0.64 + yOff],
    [-rx * bevelF, -ryF + yOff],
    [0, -ryF * 1.06 + yOff],
    [rx * bevelF, -ryF + yOff],
    [rx * 0.84, -ryF * 0.64 + yOff]
  ]);
}

/**
 * Anatomical limb cross-section with crisp anterior keel ridge at -Y (shin, thigh, vambrace).
 */
function crestedOval(rx, ryF, ryB, keel = 0.012, yOff = 0, segs = 18) {
  const pts = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const cx = Math.cos(a);
    const sy = Math.sin(a);
    const x = rx * cx;
    const y = sy < 0
      ? sy * ryF - keel * Math.pow(-sy, 3.2) + yOff
      : sy * ryB + yOff;
    pts.push([x, y]);
  }
  return poly2d(pts);
}

/**
 * Full-enclosure anatomical boot cross-section (heel at +Y, enclosed toe at -Y).
 * Keeps forefoot width generous (rx up to 0.059m -> 0.118m total) so zero toes poke out.
 */
function bootFootSlice(halfW, yBack, yFront, keel = 0.004, segs = 20) {
  const yMid = (yBack + yFront) * 0.5;
  const ry = (yBack - yFront) * 0.5;
  const pts = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const cx = Math.cos(a);
    const sy = Math.sin(a);
    // Slight anatomical taper at heel (+Y) and fullness across forefoot (-Y)
    const widthMod = sy < 0
      ? 1.0 - 0.14 * Math.pow(-sy, 2.6)
      : 0.86 + 0.14 * (1 - sy);
    const x = halfW * widthMod * cx;
    const y = yMid + ry * sy - (sy < 0 ? keel * Math.pow(-sy, 4.0) : 0);
    pts.push([x, y]);
  }
  return poly2d(pts);
}

/**
 * Curved C-arch ribbon in XY for sabaton overlapping vamp lames & pauldrons.
 * Arch bows toward -Y (front/dorsal) or +Z depending on orientation.
 */
function archRibbonXY(halfW, yBase, archDepth, thick, n = 8) {
  const outer = [];
  const inner = [];
  for (let i = 0; i <= n; i++) {
    const t = -1 + (2 * i) / n; // -1..+1
    const x = halfW * t;
    const arch = Math.cos((t * Math.PI) * 0.5);
    const y = yBase - archDepth * arch;
    outer.push([x, y]);
    inner.unshift([x * 0.90, y + thick]);
  }
  return poly2d([...outer, ...inner]);
}

/**
 * Pointed angular sparrow-beak / bellows visor chevron arc in XY (front at -Y).
 */
function visorChevron(halfW, yBack, yTip, thick) {
  const outer = [
    [-halfW, yBack],
    [-halfW * 0.86, yBack - (yBack - yTip) * 0.44],
    [-halfW * 0.42, yBack - (yBack - yTip) * 0.82],
    [0, yTip],
    [halfW * 0.42, yBack - (yBack - yTip) * 0.82],
    [halfW * 0.86, yBack - (yBack - yTip) * 0.44],
    [halfW, yBack]
  ];
  const inner = outer.slice().reverse().map(([x, y]) => [x * 0.87, y + thick]);
  return poly2d([...outer, ...inner]);
}

/**
 * Curved concave arc ribbon in XY for medieval heater shield & hip tassets.
 * Front face is at yOff (bowing forward at x=0, curving back toward +Y at edges).
 */
function curvedPlateArc(halfW, curve, yFront, thick, n = 8) {
  const front = [];
  const back = [];
  for (let i = 0; i <= n; i++) {
    const t = -1 + (2 * i) / n;
    const x = halfW * t;
    const y = yFront + curve * (t * t);
    front.push([x, y]);
    back.unshift([x, y + thick]);
  }
  return poly2d([...front, ...back]);
}

/**
 * Curved deltoid-cupping pauldron arc in XY (cups tightly inward toward -s*X).
 * s = +1 (left shoulder, outer at +X, inner toward -X), s = -1 (right shoulder).
 */
function pauldronCupSlice(s, xOuter, yHalf, wrapIn, thick, n = 8) {
  const outer = [];
  const inner = [];
  for (let i = 0; i <= n; i++) {
    const t = -1 + (2 * i) / n; // -1 (front -Y) to +1 (back +Y)
    const y = yHalf * t;
    // Outer apex at t=0 (lateral deltoid), curving inward toward -s*X at front & back
    const x = s * (xOuter - wrapIn * (t * t));
    outer.push([x, y]);
    inner.unshift([x - s * thick, y * 0.90]);
  }
  // Ensure CCW winding regardless of side s
  const pts = s > 0 ? [...outer, ...inner] : [...outer.reverse(), ...inner.reverse()];
  return poly2d(pts);
}

/**
 * Pleated heraldic cape slice in XY with 5 vertical drapery folds.
 * Guaranteed y >= yFront everywhere so zero torso clipping!
 */
function capeSlice(halfW, yFront, thick, amp, folds = 5, n = 24) {
  const front = [];
  const back = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = -halfW + 2 * halfW * t;
    const shoulderWrap = 0.022 * Math.pow(2 * t - 1, 2);
    // Shift cosine so wave >= 0 (never goes in front of yFront)
    const wave = amp * 0.5 * (1 - Math.cos(t * Math.PI * 2 * folds));
    const y = yFront + shoulderWrap + wave;
    front.push([x, y]);
    back.unshift([x, y + thick]);
  }
  return poly2d([...front, ...back]);
}

/**
 * Hollow-beveled diamond sword blade slice with recessed central fuller groove
 * on BOTH faces (14-point CCW polygon, smoothly morphing to sharp diamond point).
 */
function fulleredBladeSlice(halfW, halfT, fullerW, fullerDepth) {
  const shoulderY = halfT * 0.82;
  const fY = halfT - fullerDepth;
  return poly2d([
    [halfW, 0],
    [fullerW * 1.48, shoulderY],
    [fullerW, halfT],
    [fullerW * 0.52, fY],
    [-fullerW * 0.52, fY],
    [-fullerW, halfT],
    [-fullerW * 1.48, shoulderY],
    [-halfW, 0],
    [-fullerW * 1.48, -shoulderY],
    [-fullerW, -halfT],
    [-fullerW * 0.52, -fY],
    [fullerW * 0.52, -fY],
    [fullerW, -halfT],
    [fullerW * 1.48, -shoulderY]
  ]);
}

/**
 * Anatomical closed-fist hand cross-section in (x_prof, y_prof) for lofting along Z
 * then rotating `rot(0, 90, 0)` so z_loft -> Sculta +X (wrist -> knuckles),
 * +x_prof -> Sculta -Z (dorsal back-of-hand), -x_prof -> Sculta +Z (palm side),
 * and y_prof -> Sculta +Y (-Y index, +Y pinky).
 */
function handShellSlice(dorsalZ, palmZ, yHalf, keel = 0, segs = 20) {
  const xMid = (dorsalZ - palmZ) * 0.5;
  const rx = Math.max(0.003, (dorsalZ + palmZ) * 0.5);
  const pts = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const cx = Math.cos(a);
    const sy = Math.sin(a);
    const x = xMid + rx * cx + (cx > 0 ? keel * Math.pow(cx, 3.0) : 0);
    const y = yHalf * sy;
    pts.push([x, y]);
  }
  return poly2d(pts);
}

/**
 * Curved dorsal metacarpal armor cap arc in (x_prof, y_prof) for `loft(...) | rot(0, 90, 0)`.
 * Outer dorsal face sits at +x_prof (becomes Sculta -Z after rot(0, 90, 0)).
 */
function dorsalHandArc(zOuter, yHalf, wrapDrop, thick, keel = 0, n = 10) {
  const outer = [];
  const inner = [];
  for (let i = 0; i <= n; i++) {
    const t = -1 + (2 * i) / n;
    const y = yHalf * t;
    const ridge = keel * Math.pow(Math.max(0, 1 - Math.abs(t)), 2.0);
    const x = zOuter - wrapDrop * (t * t) + ridge;
    outer.push([x, y]);
    inner.unshift([x - thick, y * 0.92]);
  }
  return poly2d([...outer, ...inner]);
}

/**
 * Curved outer finger armor shell cross-section in (u, v) for `sweep(..., up=(0, 1, 0))`
 * along a finger curl in the XZ plane (-u points OUTWARD away from grip, v is Y width).
 */
function fingerArmorCap(uOuter, halfW, wrapBack, thick, n = 6) {
  const inner = [];
  const outer = [];
  for (let i = 0; i <= n; i++) {
    const t = -1 + (2 * i) / n;
    const v = halfW * t;
    const uOut = -uOuter + wrapBack * (t * t);
    inner.push([uOut + thick, v * 0.92]);
    outer.unshift([uOut, v]);
  }
  return poly2d([...inner, ...outer]);
}

// ============================================================================
// 1. GLOVES / VAMBRACES (wrist centered at (0,0,0), sleek hollow forearm cuffs
//    terminating cleanly at wrist z=-0.015 — ZERO clashing solid hand-blocks!)
// ============================================================================

function recipeLeatherGloves(opts) {
  const p = resolvePalette(opts);
  const sx = p.s;
  return `units("m")
# Ranger Leather Vambrace & Wrist Guard — high-res hollow forearm bracer (z=-0.015..+0.184, wall ~9mm, zero finger clash!)
_vambrace = loft([
  (-0.015, ${crestedOval(0.043, 0.036, 0.035, 0.003, 0, 28)}),
  (0.035,  ${crestedOval(0.047, 0.040, 0.038, 0.004, 0, 28)}),
  (0.105,  ${crestedOval(0.056, 0.048, 0.045, 0.005, 0, 28)}),
  (0.182,  ${crestedOval(0.065, 0.056, 0.053, 0.005, 0, 28)})
]) | mat("leather_main", color=${p.leather}, metallic=0.05, roughness=0.72)

# Flared leather upper cuff collar & crisp wrist trim terminating cleanly at z=-0.015
_cuff_top = loft([
  (0.166, ellipse2d(0.066, 0.057, segs=28)),
  (0.184, ellipse2d(0.068, 0.059, segs=28))
]) | mat("leather_trim", color=${p.leatherDark}, metallic=0.06, roughness=0.78)

_wrist_rim = loft([
  (-0.016, ellipse2d(0.045, 0.038, segs=28)),
  (-0.002, ellipse2d(0.045, 0.038, segs=28))
]) | mat("leather_trim", color=${p.leatherDark}, metallic=0.06, roughness=0.78)

# 2 snug buckled forearm retaining straps + sleek dorsal archery wrist-guard reinforcement
_strap1 = loft([
  (0.022, ellipse2d(0.049, 0.042, segs=24)),
  (0.036, ellipse2d(0.049, 0.042, segs=24))
]) | mat("leather_trim", color=${p.leatherDark}, metallic=0.06, roughness=0.78)
_strap2 = loft([
  (0.112, ellipse2d(0.059, 0.051, segs=24)),
  (0.126, ellipse2d(0.059, 0.051, segs=24))
]) | mat("leather_trim", color=${p.leatherDark}, metallic=0.06, roughness=0.78)

_dorsal_guard = loft([
  (-0.010, ${archRibbonXY(0.038, -0.024, 0.016, 0.008, 10)}),
  (0.075,  ${archRibbonXY(0.044, -0.032, 0.018, 0.008, 10)}),
  (0.155,  ${archRibbonXY(0.048, -0.040, 0.018, 0.008, 10)})
]) | mat("leather_trim", color=${p.leatherDark}, metallic=0.08, roughness=0.68)

_buckle1 = box(0.018, 0.012, 0.016) | bevel("all", 0.003, segs=2) | move(${(sx * 0.046).toFixed(4)}, -0.012, 0.029) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_buckle2 = box(0.018, 0.012, 0.016) | bevel("all", 0.003, segs=2) | move(${(sx * 0.056).toFixed(4)}, -0.012, 0.119) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)

# Full-length hollow forearm cavity (open at both wrist z=-0.015 & elbow z=+0.184, wall ~9mm)
_forearm_cavity = loft([
  (-0.045, ellipse2d(0.034, 0.027, segs=24)),
  (0.035,  ellipse2d(0.038, 0.031, segs=24)),
  (0.105,  ellipse2d(0.047, 0.039, segs=24)),
  (0.215,  ellipse2d(0.056, 0.047, segs=24))
])

gloves_leather = ((_vambrace | add(_cuff_top) | add(_wrist_rim) | add(_strap1) | add(_strap2)) | cut(_forearm_cavity)) | add(_dorsal_guard) | add(_buckle1) | add(_buckle2) | ${finishGear(58, 1400)}
`;
}

function recipeSteelGauntlets(opts) {
  const p = resolvePalette(opts);
  const sx = p.s;
  return `units("m")
# Gothic Steel Vambrace & Wrist Guard — high-res hollow hourglass forearm armor (z=-0.015..+0.190, wall ~9mm, zero finger clash!)
_cuff = loft([
  (-0.014, ${crestedOval(0.044, 0.037, 0.036, 0.007, 0, 28)}),
  (0.038,  ${crestedOval(0.049, 0.042, 0.040, 0.010, 0, 28)}),
  (0.112,  ${crestedOval(0.059, 0.050, 0.047, 0.013, 0, 28)}),
  (0.188,  ${crestedOval(0.070, 0.059, 0.054, 0.015, 0, 28)})
]) | mat("steel", color=${p.metal}, metallic=0.90, roughness=0.20)

# Flared chased brass upper elbow cuff & crisp brass wrist cuff terminating cleanly at z=-0.015
_cuff_rim = loft([
  (0.175, ${crestedOval(0.072, 0.061, 0.056, 0.016, 0, 28)}),
  (0.190, ${crestedOval(0.074, 0.063, 0.058, 0.016, 0, 28)})
]) | mat("brass_trim", color=${p.accent}, metallic=0.88, roughness=0.22)

_wrist_rim = loft([
  (-0.015, ${crestedOval(0.047, 0.040, 0.039, 0.008, 0, 28)}),
  (-0.002, ${crestedOval(0.047, 0.040, 0.039, 0.008, 0, 28)})
]) | mat("brass_trim", color=${p.accent}, metallic=0.88, roughness=0.22)

# Articulated dorsal steel vambrace ridge plate + sleek buckled wrist & forearm leather retaining straps
_dorsal_plate = loft([
  (-0.010, ${archRibbonXY(0.040, -0.025, 0.018, 0.009, 10)}),
  (0.080,  ${archRibbonXY(0.048, -0.034, 0.022, 0.009, 10)}),
  (0.168,  ${archRibbonXY(0.056, -0.044, 0.024, 0.009, 10)})
]) | mat("steel_bright", color=${p.metalBright}, metallic=0.92, roughness=0.18)

_strap1 = loft([
  (0.022, ${crestedOval(0.050, 0.043, 0.042, 0.008, 0, 24)}),
  (0.036, ${crestedOval(0.050, 0.043, 0.042, 0.008, 0, 24)})
]) | mat("leather_dark", color=${p.leatherDark}, metallic=0.06, roughness=0.78)
_strap2 = loft([
  (0.118, ${crestedOval(0.063, 0.054, 0.051, 0.012, 0, 24)}),
  (0.132, ${crestedOval(0.063, 0.054, 0.051, 0.012, 0, 24)})
]) | mat("leather_dark", color=${p.leatherDark}, metallic=0.06, roughness=0.78)

_buckle = box(0.016, 0.014, 0.018) | bevel("all", 0.003, segs=2) | move(${(sx * 0.052).toFixed(4)}, 0.004, 0.029) | mat("brass_trim", color=${p.accent}, metallic=0.88, roughness=0.22)
_rivets = [sphere(0.0055, segs=10, rings=6) | move(x, -0.058, 0.160) | mat("brass_trim", color=${p.accent}, metallic=0.88, roughness=0.22) for x in [-0.032, 0.0, 0.032]]

# Full-length hollow forearm cavity (open at both wrist z=-0.015 & elbow z=+0.190, wall ~9-10mm)
_forearm_cavity = loft([
  (-0.045, ellipse2d(0.034, 0.027, segs=24)),
  (0.038,  ellipse2d(0.039, 0.031, segs=24)),
  (0.112,  ellipse2d(0.049, 0.040, segs=24)),
  (0.218,  ellipse2d(0.060, 0.048, segs=24))
])

gauntlet_steel = ((_cuff | add(_cuff_rim) | add(_wrist_rim) | add(_strap1) | add(_strap2)) | cut(_forearm_cavity)) | add(_dorsal_plate) | add(_buckle) | add(_rivets) | ${finishGear(58, 1150)}
`;
}

function recipeCyberGloves(opts) {
  const p = resolvePalette(opts);
  const sx = p.s;
  return `units("m")
# Cyber Tactical Vambrace & Wrist Actuator — hollow contoured forearm housing (z=-0.015..+0.185, wall ~9mm, zero finger clash!)
_vambrace = loft([
  (-0.014, ${crestedOval(0.045, 0.038, 0.036, 0.005, 0, 28)}),
  (0.080,  ${crestedOval(0.055, 0.045, 0.042, 0.007, 0, 28)}),
  (0.185,  ${crestedOval(0.065, 0.053, 0.049, 0.008, 0, 28)})
]) | mat("composite", color=${p.slateDark}, metallic=0.72, roughness=0.28)

_wrist_ring = loft([
  (-0.015, ellipse2d(0.048, 0.041, segs=28)),
  (-0.002, ellipse2d(0.048, 0.041, segs=28))
]) | mat("titanium", color=${p.metal}, metallic=0.86, roughness=0.22)

_neon_ring = loft([
  (0.002, ellipse2d(0.048, 0.041, segs=28)),
  (0.012, ellipse2d(0.048, 0.041, segs=28))
]) | mat("neon", color=${p.accent}, metallic=0.15, roughness=0.12, emissive=${p.accent})

_forearm_rail = box(0.024, 0.014, 0.145) | bevel("all", 0.004, segs=2) | move(0, -0.048, 0.095) | mat("titanium", color=${p.metal}, metallic=0.84, roughness=0.24)
_forearm_glow = box(0.010, 0.009, 0.120) | bevel("all", 0.002, segs=1) | move(0, -0.055, 0.095) | mat("neon", color=${p.accent}, metallic=0.18, roughness=0.14, emissive=${p.accent})
_servo_pod = cyl(0.014, 0.024, segs=16, axis=x) | move(${(sx * 0.054).toFixed(4)}, -0.004, 0.072) | mat("titanium", color=${p.metal}, metallic=0.84, roughness=0.24)

# Full-length hollow forearm cavity (open at both wrist & elbow ends, wall ~9-10mm)
_forearm_cavity = loft([
  (-0.045, ellipse2d(0.035, 0.028, segs=24)),
  (0.080,  ellipse2d(0.044, 0.035, segs=24)),
  (0.215,  ellipse2d(0.055, 0.043, segs=24))
])

gloves_cyber = ((_vambrace | add(_wrist_ring) | add(_neon_ring)) | cut(_forearm_cavity)) | add(_forearm_rail) | add(_forearm_glow) | add(_servo_pod) | ${finishGear(58, 1400)}
`;
}

function recipeMageWraps(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Arcane Mage Forearm Wraps — hollow contoured cloth bracer (z=-0.015..+0.184, wall ~9mm), gilded wrist & elbow cuffs, dorsal arcane sigil
_sleeve = loft([
  (-0.015, ellipse2d(0.043, 0.036, segs=28)),
  (0.080,  ellipse2d(0.052, 0.044, segs=28)),
  (0.182,  ellipse2d(0.062, 0.052, segs=28))
]) | mat("cloth", color=${p.primary}, metallic=0.04, roughness=0.82)

_wrap1 = torus(0.046, 0.0065, segs=24, rings=8) | rot(10, 0, 0) | move(0, 0, 0.032) | mat("cloth_dark", color=${p.primaryDark}, metallic=0.04, roughness=0.85)
_wrap2 = torus(0.051, 0.0065, segs=24, rings=8) | rot(-10, 0, 0) | move(0, 0, 0.082) | mat("cloth_dark", color=${p.primaryDark}, metallic=0.04, roughness=0.85)
_wrap3 = torus(0.056, 0.0065, segs=24, rings=8) | rot(9, 0, 0) | move(0, 0, 0.132) | mat("cloth_dark", color=${p.primaryDark}, metallic=0.04, roughness=0.85)
_gold_cuff = loft([
  (0.172, ellipse2d(0.064, 0.054, segs=28)),
  (0.184, ellipse2d(0.065, 0.055, segs=28))
]) | mat("gold", color=${p.accent}, metallic=0.88, roughness=0.22)
_wrist_gold = loft([
  (-0.015, ellipse2d(0.045, 0.038, segs=28)),
  (-0.003, ellipse2d(0.045, 0.038, segs=28))
]) | mat("gold", color=${p.accent}, metallic=0.88, roughness=0.22)
_sigil_frame = box(0.028, 0.010, 0.028) | bevel("all", 0.003, segs=2) | rot(0, 45, 0) | move(0, -0.042, 0.024) | mat("gold", color=${p.accent}, metallic=0.88, roughness=0.22)
_sigil_gem = sphere(0.009, segs=12, rings=8) | scale(1.0, 0.55, 1.25) | move(0, -0.046, 0.024) | mat("arcane", color=${p.accent}, metallic=0.15, roughness=0.12, emissive=${p.accent})

# Full-length hollow forearm cavity (open at both wrist & elbow ends, wall ~9mm)
_forearm_cavity = loft([
  (-0.045, ellipse2d(0.034, 0.027, segs=24)),
  (0.080,  ellipse2d(0.042, 0.034, segs=24)),
  (0.212,  ellipse2d(0.052, 0.042, segs=24))
])

gloves_mage = ((_sleeve | add(_wrap1) | add(_wrap2) | add(_wrap3) | add(_gold_cuff) | add(_wrist_gold)) | cut(_forearm_cavity)) | add(_sigil_frame) | add(_sigil_gem) | ${finishGear(58, 1400)}
`;
}

// ============================================================================
// 1B. SCULPTED ARMORED HAND / GLOVE FISTS (weapon-grip frame at origin (0,0,0))
//     - Origin (0,0,0) is DEAD CENTER of the curled fist / weapon grip channel!
//     - Weapon handle runs along Sculta Y axis (r ~ 0.019m, crossguard at -Y, pommel at +Y).
//     - Canonical Right Hand (side='r'): wrist cuff at -X, dorsal metacarpal at -Z,
//       4 curled fingers wrap around (x=0, z=0) via +X -> +Z -> -X, thumb locks over +Z/-Y.
//     - Left Hand (side='l'): clean X-reflection via `| scale(-1, 1, 1)` (preserves outward normals).
// ============================================================================

function recipeSteelGauntletsHand(opts) {
  const p = resolvePalette(opts);
  const mirrorOp = p.side === 'l' ? ' | scale(-1, 1, 1)' : '';

  const fingerDefs = [
    { id: 'f1', y: -0.034, r: 0.99, w: 0.96 }, // index
    { id: 'f2', y: -0.011, r: 1.03, w: 1.00 }, // middle
    { id: 'f3', y: 0.012,  r: 1.00, w: 0.96 }, // ring
    { id: 'f4', y: 0.034,  r: 0.93, w: 0.86 }  // pinky
  ];

  const fingerBlocks = fingerDefs.map(({ id, y, r, w }) => {
    const fy = y.toFixed(4);
    const p0x = (0.012 * r).toFixed(4);
    const p0z = (-0.029 * r).toFixed(4);
    const p1x = (0.044 * r).toFixed(4);
    const p1z = (-0.015 * r).toFixed(4);
    const p2x = (0.040 * r).toFixed(4);
    const p2z = (0.036 * r).toFixed(4);
    const p3x = (-0.014 * r).toFixed(4);
    const p3z = (0.025 * r).toFixed(4);
    // Proximal & middle articulated finger lame bands along the outer arc
    const b1x = (0.034 * r).toFixed(4);
    const b1z = (-0.002 * r).toFixed(4);
    const b2x = (0.020 * r).toFixed(4);
    const b2z = (0.026 * r).toFixed(4);
    const rxIn = (0.0074 * w).toFixed(4);
    const ryIn = (0.0086 * w).toFixed(4);
    return `_${id}_path = bezier([(${p0x}, ${fy}, ${p0z}), (${p1x}, ${fy}, ${p1z}), (${p2x}, ${fy}, ${p2z}), (${p3x}, ${fy}, ${p3z})], segs=12)
_${id}_liner = sweep(ellipse2d(${rxIn}, ${ryIn}, segs=10), _${id}_path, scale_end=0.82, cap="round", up=(0, 1, 0)) | mat("leather_dark", color=${p.leatherDark}, metallic=0.06, roughness=0.80)
_${id}_plate = sweep(${fingerArmorCap(0.0094 * w, 0.0094 * w, 0.0038 * w, 0.0046 * w, 6)}, _${id}_path, scale_end=0.82, cap="flat", up=(0, 1, 0)) | mat("steel_bright", color=${p.metalBright}, metallic=0.92, roughness=0.18)
_${id}_lame1 = cyl(${(0.0098 * w).toFixed(4)}, ${(0.0185 * w).toFixed(4)}, segs=10, axis=y) | scale(0.82, 1.0, 1.08) | move(${b1x}, ${fy}, ${b1z}) | mat("steel", color=${p.metal}, metallic=0.90, roughness=0.20)
_${id}_lame2 = cyl(${(0.0088 * w).toFixed(4)}, ${(0.0172 * w).toFixed(4)}, segs=10, axis=y) | scale(1.06, 1.0, 0.84) | move(${b2x}, ${fy}, ${b2z}) | mat("steel", color=${p.metal}, metallic=0.90, roughness=0.20)
_${id} = _${id}_liner | add(_${id}_plate) | add(_${id}_lame1) | add(_${id}_lame2)`;
  }).join('\n');

  return `units("m")
# AAA Gothic Steel Plate Gauntlet Fist — curved metacarpal plate, brass knuckle bar & 4 gadling studs, 4 articulated curled steel fingers, opposed steel thumb & open r=19mm grip tunnel
_grip_channel = cyl(0.019, 0.145, segs=24, axis=y)

# Dark-leather inner palm heel & wrist-seal cuff (joins seamlessly into Steel Vambrace at -X)
_inner_palm = loft([
  (-0.075, ${handShellSlice(0.025, 0.020, 0.036, 0.0, 20)}),
  (-0.052, ${handShellSlice(0.027, 0.023, 0.041, 0.0, 20)}),
  (-0.024, ${handShellSlice(0.029, 0.024, 0.044, 0.0, 20)}),
  (0.004,  ${handShellSlice(0.028, 0.006, 0.043, 0.0, 20)}),
  (0.018,  ${handShellSlice(0.027, -0.013, 0.041, 0.0, 20)})
]) | rot(0, 90, 0) | mat("leather_dark", color=${p.leatherDark}, metallic=0.06, roughness=0.80)

_wrist_seal = loft([
  (-0.078, ${handShellSlice(0.027, 0.022, 0.038, 0.0, 20)}),
  (-0.054, ${handShellSlice(0.028, 0.023, 0.040, 0.0, 20)})
]) | rot(0, 90, 0) | mat("leather_dark", color=${p.leatherDark}, metallic=0.06, roughness=0.82)

# Curved beveled Gothic steel metacarpal backplate with raised central dorsal ridge
_metacarpal = loft([
  (-0.066, ${dorsalHandArc(0.030, 0.038, 0.013, 0.010, 0.003, 10)}),
  (-0.042, ${dorsalHandArc(0.034, 0.043, 0.015, 0.011, 0.005, 10)}),
  (-0.010, ${dorsalHandArc(0.035, 0.045, 0.016, 0.011, 0.006, 10)}),
  (0.020,  ${dorsalHandArc(0.033, 0.044, 0.014, 0.010, 0.004, 10)})
]) | rot(0, 90, 0) | mat("steel", color=${p.metal}, metallic=0.90, roughness=0.20)

# Overlapping articulated Gothic wrist lame & raised steel medial keel
_wrist_lame = loft([
  (-0.062, ${dorsalHandArc(0.032, 0.040, 0.013, 0.008, 0.003, 10)}),
  (-0.044, ${dorsalHandArc(0.035, 0.043, 0.014, 0.008, 0.004, 10)})
]) | rot(0, 90, 0) | mat("steel_bright", color=${p.metalBright}, metallic=0.92, roughness=0.18)

# Chased arched brass knuckle bar & 4 spherical brass knuckle gadling studs
_knuckle_path = bezier([(0.016, -0.044, -0.024), (0.023, -0.016, -0.034), (0.023, 0.016, -0.034), (0.016, 0.044, -0.024)], segs=14)
_knuckle_bar = sweep(ellipse2d(0.0055, 0.0052, segs=10), _knuckle_path, cap="round", up=(0, 0, -1)) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_knuckle_studs = [sphere(0.0062, segs=10, rings=6) | move(kx, ky, kz) | mat("brass", color=${p.accent}, metallic=0.90, roughness=0.20) for (kx, ky, kz) in [
  (0.021, -0.034, -0.031), (0.025, -0.011, -0.035), (0.025, 0.012, -0.035), (0.020, 0.034, -0.030)
]]

# 4 distinct sculpted curled steel fingers wrapping tightly around the grip tunnel
${fingerBlocks}

# Sculpted articulated steel thumb sweeping from wrist/index side over the curled index & middle fingertips
_thumb_path = bezier([(-0.052, -0.028, -0.004), (-0.036, -0.048, 0.022), (-0.004, -0.044, 0.042), (0.020, -0.018, 0.036)], segs=12)
_thumb_liner = sweep(ellipse2d(0.0080, 0.0092, segs=10), _thumb_path, scale_end=0.84, cap="round", up=(0, 0, 1)) | mat("leather_dark", color=${p.leatherDark}, metallic=0.06, roughness=0.80)
_thumb_plate_path = bezier([(-0.048, -0.032, 0.000), (-0.034, -0.050, 0.025), (-0.003, -0.046, 0.044), (0.016, -0.022, 0.039)], segs=10)
_thumb_plate = sweep(ellipse2d(0.0076, 0.0094, segs=10), _thumb_plate_path, scale_end=0.82, cap="round", up=(0, 0, 1)) | mat("steel_bright", color=${p.metalBright}, metallic=0.92, roughness=0.18)
_thumb_brass = sphere(0.0072, segs=10, rings=6) | scale(1.15, 0.90, 0.90) | move(-0.016, -0.047, 0.036) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)

_hand_core = (_inner_palm | add(_wrist_seal) | add(_metacarpal) | add(_wrist_lame) | add(_f1) | add(_f2) | add(_f3) | add(_f4)) | cut(_grip_channel)
gauntlet_steel_hand = (_hand_core | add(_knuckle_bar) | add(_knuckle_studs) | add(_thumb_liner) | add(_thumb_plate) | add(_thumb_brass))${mirrorOp} | ${finishGear(58, 1200)}
`;
}

function recipeLeatherGlovesHand(opts) {
  const p = resolvePalette(opts);
  const mirrorOp = p.side === 'l' ? ' | scale(-1, 1, 1)' : '';

  const fingerDefs = [
    { id: 'f1', y: -0.034, r: 0.99, w: 0.96 },
    { id: 'f2', y: -0.011, r: 1.03, w: 1.00 },
    { id: 'f3', y: 0.012,  r: 1.00, w: 0.96 },
    { id: 'f4', y: 0.034,  r: 0.93, w: 0.86 }
  ];

  const fingerBlocks = fingerDefs.map(({ id, y, r, w }) => {
    const fy = y.toFixed(4);
    const p0x = (0.012 * r).toFixed(4);
    const p0z = (-0.028 * r).toFixed(4);
    const p1x = (0.043 * r).toFixed(4);
    const p1z = (-0.014 * r).toFixed(4);
    const p2x = (0.039 * r).toFixed(4);
    const p2z = (0.035 * r).toFixed(4);
    const p3x = (-0.014 * r).toFixed(4);
    const p3z = (0.025 * r).toFixed(4);
    const rxOut = (0.0086 * w).toFixed(4);
    const ryOut = (0.0094 * w).toFixed(4);
    const padX = (0.024 * r).toFixed(4);
    const padZ = (-0.026 * r).toFixed(4);
    return `_${id}_path = bezier([(${p0x}, ${fy}, ${p0z}), (${p1x}, ${fy}, ${p1z}), (${p2x}, ${fy}, ${p2z}), (${p3x}, ${fy}, ${p3z})], segs=12)
_${id}_main = sweep(ellipse2d(${rxOut}, ${ryOut}, segs=12), _${id}_path, scale_end=0.82, cap="round", up=(0, 1, 0)) | mat("leather_main", color=${p.leather}, metallic=0.05, roughness=0.72)
_${id}_knuckle = sphere(${(0.0068 * w).toFixed(4)}, segs=10, rings=6) | scale(1.05, 1.10, 0.72) | move(${padX}, ${fy}, ${padZ}) | mat("leather_dark", color=${p.leatherDark}, metallic=0.06, roughness=0.76)
_${id} = _${id}_main | add(_${id}_knuckle)`;
  }).join('\n');

  return `units("m")
# AAA Stitched Ranger Leather Glove Fist — organic contoured leather hand shell, padded knuckle patch, 4 curled leather fingers, opposed thumb & stitched wrist collar
_grip_channel = cyl(0.019, 0.145, segs=24, axis=y)

# Smooth organic warm-leather hand shell & palm heel wrapping wrist -> knuckles
_hand_body = loft([
  (-0.075, ${handShellSlice(0.025, 0.021, 0.036, 0.0, 22)}),
  (-0.050, ${handShellSlice(0.028, 0.023, 0.041, 0.002, 22)}),
  (-0.022, ${handShellSlice(0.031, 0.024, 0.044, 0.002, 22)}),
  (0.004,  ${handShellSlice(0.030, 0.006, 0.043, 0.002, 22)}),
  (0.018,  ${handShellSlice(0.029, -0.012, 0.041, 0.0, 22)})
]) | rot(0, 90, 0) | mat("leather_main", color=${p.leather}, metallic=0.05, roughness=0.72)

# Stitched dark-leather wrist collar, snug cinch strap & miniature brass clasp
_wrist_collar = loft([
  (-0.077, ${handShellSlice(0.028, 0.023, 0.039, 0.0, 22)}),
  (-0.056, ${handShellSlice(0.029, 0.024, 0.041, 0.0, 22)})
]) | rot(0, 90, 0) | mat("leather_dark", color=${p.leatherDark}, metallic=0.06, roughness=0.78)

_wrist_strap = loft([
  (-0.058, ${handShellSlice(0.030, 0.025, 0.042, 0.0, 20)}),
  (-0.046, ${handShellSlice(0.030, 0.025, 0.042, 0.0, 20)})
]) | rot(0, 90, 0) | mat("leather_dark", color=${p.leatherDark}, metallic=0.06, roughness=0.78)

_wrist_buckle = box(0.012, 0.010, 0.014) | bevel("all", 0.0025, segs=2) | move(-0.052, 0.041, -0.006) | mat("brass", color=${p.accent}, metallic=0.86, roughness=0.25)

# Reinforced padded dark-leather dorsal knuckle patch & subtle stitched tendon ribs
_knuckle_patch = loft([
  (-0.036, ${dorsalHandArc(0.033, 0.039, 0.012, 0.009, 0.002, 10)}),
  (-0.006, ${dorsalHandArc(0.034, 0.042, 0.013, 0.009, 0.002, 10)}),
  (0.019,  ${dorsalHandArc(0.032, 0.041, 0.012, 0.008, 0.001, 10)})
]) | rot(0, 90, 0) | mat("leather_dark", color=${p.leatherDark}, metallic=0.06, roughness=0.78)

_tendon_ribs = [cyl(0.0032, 0.042, segs=8, axis=x) | move(-0.012, ry, -0.032) | mat("leather_main", color=${p.leather}, metallic=0.05, roughness=0.70) for ry in [-0.022, 0.0, 0.022]]

# 4 smoothly swept curled leather fingers wrapping around the (x=0, z=0) grip channel
${fingerBlocks}

# Opposed curled leather thumb & reinforced dark-leather thumb-saddle gusset
_thumb_path = bezier([(-0.052, -0.028, -0.004), (-0.036, -0.048, 0.022), (-0.004, -0.044, 0.041), (0.019, -0.018, 0.035)], segs=12)
_thumb = sweep(ellipse2d(0.0088, 0.0098, segs=12), _thumb_path, scale_end=0.82, cap="round", up=(0, 0, 1)) | mat("leather_main", color=${p.leather}, metallic=0.05, roughness=0.72)
_thumb_gusset = sphere(0.013, segs=10, rings=6) | scale(1.15, 0.85, 0.90) | move(-0.038, -0.038, 0.012) | mat("leather_dark", color=${p.leatherDark}, metallic=0.06, roughness=0.78)

_hand_core = (_hand_body | add(_wrist_collar) | add(_wrist_strap) | add(_knuckle_patch) | add(_f1) | add(_f2) | add(_f3) | add(_f4)) | cut(_grip_channel)
gloves_leather_hand = (_hand_core | add(_wrist_buckle) | add(_tendon_ribs) | add(_thumb) | add(_thumb_gusset))${mirrorOp} | ${finishGear(58, 1100)}
`;
}

function recipeCyberGlovesHand(opts) {
  const p = resolvePalette(opts);
  const mirrorOp = p.side === 'l' ? ' | scale(-1, 1, 1)' : '';

  const fingerDefs = [
    { id: 'f1', y: -0.034, r: 0.99, w: 0.96 },
    { id: 'f2', y: -0.011, r: 1.03, w: 1.00 },
    { id: 'f3', y: 0.012,  r: 1.00, w: 0.96 },
    { id: 'f4', y: 0.034,  r: 0.93, w: 0.86 }
  ];

  const fingerBlocks = fingerDefs.map(({ id, y, r, w }) => {
    const fy = y.toFixed(4);
    const p0x = (0.012 * r).toFixed(4);
    const p0z = (-0.029 * r).toFixed(4);
    const p1x = (0.044 * r).toFixed(4);
    const p1z = (-0.015 * r).toFixed(4);
    const p2x = (0.040 * r).toFixed(4);
    const p2z = (0.036 * r).toFixed(4);
    const p3x = (-0.014 * r).toFixed(4);
    const p3z = (0.025 * r).toFixed(4);
    const b1x = (0.034 * r).toFixed(4);
    const b1z = (-0.002 * r).toFixed(4);
    const b2x = (0.020 * r).toFixed(4);
    const b2z = (0.026 * r).toFixed(4);
    const rxIn = (0.0074 * w).toFixed(4);
    const ryIn = (0.0086 * w).toFixed(4);
    return `_${id}_path = bezier([(${p0x}, ${fy}, ${p0z}), (${p1x}, ${fy}, ${p1z}), (${p2x}, ${fy}, ${p2z}), (${p3x}, ${fy}, ${p3z})], segs=12)
_${id}_core = sweep(ellipse2d(${rxIn}, ${ryIn}, segs=10), _${id}_path, scale_end=0.82, cap="round", up=(0, 1, 0)) | mat("sole_dark", color=${p.soleDark}, metallic=0.25, roughness=0.62)
_${id}_armor = sweep(${fingerArmorCap(0.0094 * w, 0.0092 * w, 0.0036 * w, 0.0044 * w, 4)}, _${id}_path, scale_end=0.82, cap="flat", up=(0, 1, 0)) | mat("slate_mid", color=${p.slateMid}, metallic=0.76, roughness=0.26)
_${id}_seg1 = box(${(0.014 * w).toFixed(4)}, ${(0.018 * w).toFixed(4)}, ${(0.015 * w).toFixed(4)}) | bevel("all", 0.0025, segs=1) | move(${b1x}, ${fy}, ${b1z}) | mat("titanium", color=${p.metal}, metallic=0.84, roughness=0.24)
_${id}_seg2 = box(${(0.015 * w).toFixed(4)}, ${(0.017 * w).toFixed(4)}, ${(0.013 * w).toFixed(4)}) | bevel("all", 0.0025, segs=1) | move(${b2x}, ${fy}, ${b2z}) | mat("slate_dark", color=${p.slateDark}, metallic=0.72, roughness=0.28)
_${id} = _${id}_core | add(_${id}_armor) | add(_${id}_seg1) | add(_${id}_seg2)`;
  }).join('\n');

  return `units("m")
# AAA Tactical Cyber-Armored Glove Fist — beveled composite metacarpal armor, glowing neon knuckle strip, 4 segmented tactical curled fingers, opposed tactical thumb & titanium wrist seal
_grip_channel = cyl(0.019, 0.145, segs=24, axis=y)

# Ballistic carbon-weave inner glove & palm grip cradle
_under_glove = loft([
  (-0.075, ${handShellSlice(0.025, 0.020, 0.036, 0.0, 20)}),
  (-0.050, ${handShellSlice(0.027, 0.023, 0.041, 0.0, 20)}),
  (-0.022, ${handShellSlice(0.029, 0.024, 0.044, 0.0, 20)}),
  (0.004,  ${handShellSlice(0.028, 0.006, 0.043, 0.0, 20)}),
  (0.018,  ${handShellSlice(0.027, -0.013, 0.041, 0.0, 20)})
]) | rot(0, 90, 0) | mat("sole_dark", color=${p.soleDark}, metallic=0.25, roughness=0.62)

# Machined titanium wrist coupling seal ring (mates with Cyber Vambrace actuator)
_wrist_seal = loft([
  (-0.077, ${handShellSlice(0.028, 0.023, 0.039, 0.0, 20)}),
  (-0.056, ${handShellSlice(0.029, 0.024, 0.041, 0.0, 20)})
]) | rot(0, 90, 0) | mat("titanium", color=${p.metal}, metallic=0.86, roughness=0.22)

# Sleek faceted beveled composite metacarpal armor shell (slateDark + slateMid top panel)
_dorsal_shell = loft([
  (-0.062, ${dorsalHandArc(0.031, 0.039, 0.012, 0.010, 0.002, 6)}),
  (-0.032, ${dorsalHandArc(0.035, 0.044, 0.014, 0.011, 0.003, 6)}),
  (0.002,  ${dorsalHandArc(0.035, 0.045, 0.014, 0.011, 0.003, 6)}),
  (0.021,  ${dorsalHandArc(0.033, 0.044, 0.013, 0.010, 0.002, 6)})
]) | rot(0, 90, 0) | mat("composite", color=${p.slateDark}, metallic=0.72, roughness=0.28)

_dorsal_panel = box(0.056, 0.054, 0.010) | bevel("all", 0.003, segs=1) | move(-0.022, 0.0, -0.033) | mat("slate_mid", color=${p.slateMid}, metallic=0.78, roughness=0.24)

# Glowing emissive neon knuckle strip curving across the armored knuckle housing + dorsal conduit pip
_neon_path = bezier([(0.018, -0.041, -0.026), (0.024, -0.015, -0.035), (0.024, 0.015, -0.035), (0.018, 0.041, -0.026)], segs=12)
_neon_knuckle = sweep(rect2d(0.0055, 0.0065) | fillet2d(0.0015, segs=2), _neon_path, cap="round", up=(0, 0, -1)) | mat("neon", color=${p.accent}, metallic=0.15, roughness=0.10, emissive=${p.accent})
_neon_pip = box(0.028, 0.010, 0.006) | bevel("all", 0.0015, segs=1) | move(-0.024, 0.0, -0.038) | mat("neon", color=${p.accent}, metallic=0.15, roughness=0.10, emissive=${p.accent})

# 4 articulated segmented tactical curled fingers wrapping around (x=0, z=0)
${fingerBlocks}

# Opposed segmented tactical thumb with titanium knuckle link
_thumb_path = bezier([(-0.052, -0.028, -0.004), (-0.036, -0.048, 0.022), (-0.004, -0.044, 0.042), (0.020, -0.018, 0.036)], segs=12)
_thumb_core = sweep(ellipse2d(0.0080, 0.0092, segs=10), _thumb_path, scale_end=0.84, cap="round", up=(0, 0, 1)) | mat("sole_dark", color=${p.soleDark}, metallic=0.25, roughness=0.62)
_thumb_plate_path = bezier([(-0.048, -0.032, 0.000), (-0.034, -0.050, 0.025), (-0.003, -0.046, 0.044), (0.016, -0.022, 0.039)], segs=10)
_thumb_plate = sweep(ellipse2d(0.0074, 0.0092, segs=8), _thumb_plate_path, scale_end=0.82, cap="round", up=(0, 0, 1)) | mat("slate_mid", color=${p.slateMid}, metallic=0.76, roughness=0.26)
_thumb_link = box(0.014, 0.014, 0.012) | bevel("all", 0.0025, segs=1) | move(-0.016, -0.047, 0.036) | mat("titanium", color=${p.metal}, metallic=0.84, roughness=0.24)

_hand_core = (_under_glove | add(_wrist_seal) | add(_dorsal_shell) | add(_dorsal_panel) | add(_f1) | add(_f2) | add(_f3) | add(_f4)) | cut(_grip_channel)
gloves_cyber_hand = (_hand_core | add(_neon_knuckle) | add(_neon_pip) | add(_thumb_core) | add(_thumb_plate) | add(_thumb_link))${mirrorOp} | ${finishGear(58, 1150)}
`;
}

// ============================================================================
// 2. FOOTWEAR — FULL CLOSED-TOE ENCLOSURE
//    CRITICAL ORIGIN:
//      - Flat sole bottom at z = 0.000
//      - Ankle center at (x = 0, y = 0, z = 0.085)
//      - Closed heel extends to y = +0.095 (-Z in glTF)
//      - Full enclosed toe box extends to y = -0.218 (+Z forward in glTF)
//      - Width = 0.136m (x: -0.068..+0.068) so 100% of Male & Female Tripo3D feet stay inside!
//      - Compact hollow ankle cuff: sabatons z=0.132, boots/cyber_boots/fur_boots z=0.165 (wall ~10mm)
// ============================================================================

const BOOT_SOLE_PROFILE = `[
  (-0.056, 0.095), (0.056, 0.095),
  (0.062, 0.025),  (0.060, -0.035),
  (0.068, -0.115), (0.064, -0.182),
  (0.036, -0.218), (-0.036, -0.218),
  (-0.064, -0.182), (-0.068, -0.115),
  (-0.060, -0.035), (-0.062, 0.025)
] | fillet2d(0.014, segs=4)`;

function recipeSabatons(opts) {
  const p = resolvePalette(opts);
  const sx = p.s;
  return `units("m")
# Gothic Armored Sabatons — hollow compact ankle cuff (z=0..0.133, wall ~10mm), closed heel y=+0.095, toe y=-0.218, 5 curved vamp lames
_sole_prof = ${BOOT_SOLE_PROFILE}
_sole = extrude2d(_sole_prof, 0.000, 0.022, plane="xy") | mat("steel_dark", color=${p.metalDark}, metallic=0.82, roughness=0.34)
_heel_lift = box(0.104, 0.092, 0.014) | move(0, 0.048, 0.007) | mat("sole", color=${p.soleDark}, metallic=0.35, roughness=0.68)

# Compact ankle-hugging armored foot shell (z=0.018..0.132 — meets plate_greaves cleanly!)
_foot_shell = loft([
  (0.018, ${bootFootSlice(0.068, 0.095, -0.217, 0.004, 24)}),
  (0.048, ${bootFootSlice(0.065, 0.091, -0.205, 0.006, 24)}),
  (0.074, ${bootFootSlice(0.059, 0.082, -0.150, 0.007, 24)}),
  (0.098, ${crestedOval(0.056, 0.068, 0.066, 0.008, 0.004, 24)}),
  (0.132, ${crestedOval(0.058, 0.066, 0.066, 0.008, 0.004, 24)})
]) | mat("steel", color=${p.metal}, metallic=0.88, roughness=0.22)

# Deep armored heel cup enclosing Achilles & heel back to y=+0.096
_heel_cup = loft([
  (0.020, ellipse2d(0.062, 0.056, at=(0, 0.039), segs=20)),
  (0.062, ellipse2d(0.060, 0.054, at=(0, 0.037), segs=20)),
  (0.098, ellipse2d(0.055, 0.048, at=(0, 0.030), segs=20))
]) | mat("steel_dark", color=${p.metalDark}, metallic=0.86, roughness=0.26)

# 5 smooth overlapping arched Gothic steel foot lames (n=10 silk-smooth curves!)
_lame1 = loft([
  (0.020, ${archRibbonXY(0.064, -0.175, 0.043, 0.016, 10)}),
  (0.048, ${archRibbonXY(0.058, -0.168, 0.040, 0.016, 10)})
]) | mat("steel_bright", color=${p.metalBright}, metallic=0.92, roughness=0.18)

_lame2 = loft([
  (0.024, ${archRibbonXY(0.068, -0.138, 0.038, 0.016, 10)}),
  (0.056, ${archRibbonXY(0.062, -0.130, 0.038, 0.016, 10)})
]) | mat("steel", color=${p.metal}, metallic=0.88, roughness=0.22)

_lame3 = loft([
  (0.034, ${archRibbonXY(0.068, -0.102, 0.036, 0.016, 10)}),
  (0.068, ${archRibbonXY(0.061, -0.094, 0.036, 0.016, 10)})
]) | mat("steel_bright", color=${p.metalBright}, metallic=0.92, roughness=0.18)

_lame4 = loft([
  (0.048, ${archRibbonXY(0.064, -0.068, 0.035, 0.016, 10)}),
  (0.082, ${archRibbonXY(0.058, -0.060, 0.035, 0.016, 10)})
]) | mat("steel", color=${p.metal}, metallic=0.88, roughness=0.22)

_lame5 = loft([
  (0.064, ${archRibbonXY(0.060, -0.036, 0.034, 0.016, 10)}),
  (0.100, ${archRibbonXY(0.056, -0.030, 0.034, 0.016, 10)})
]) | mat("steel_bright", color=${p.metalBright}, metallic=0.92, roughness=0.18)

# Sculpted malleolus ankle bosses & ankle strap at z=0.085
_ankle_strap = loft([
  (0.080, ${crestedOval(0.058, 0.072, 0.070, 0.008, 0.004, 24)}),
  (0.094, ${crestedOval(0.058, 0.072, 0.070, 0.008, 0.004, 24)})
]) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_boss_out = cyl(0.014, 0.010, segs=16, axis=x) | move(${(sx * 0.060).toFixed(4)}, 0.004, 0.085) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_boss_in = cyl(0.012, 0.009, segs=16, axis=x) | move(${(-sx * 0.059).toFixed(4)}, 0.004, 0.085) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)

# Compact brass ankle cuff rim at z=0.122..0.133 (zero shin interference!)
_top_trim = loft([
  (0.122, ${crestedOval(0.060, 0.068, 0.068, 0.009, 0.004, 24)}),
  (0.133, ${crestedOval(0.061, 0.069, 0.069, 0.009, 0.004, 24)})
]) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)

# Hollow ankle opening cavity (z=0.052..0.165, wall thickness ~10-12mm)
_ankle_cavity = loft([
  (0.052, ellipse2d(0.044, 0.050, at=(0, 0.004), segs=20)),
  (0.100, ellipse2d(0.046, 0.053, at=(0, 0.004), segs=20)),
  (0.165, ellipse2d(0.048, 0.055, at=(0, 0.004), segs=20))
])

boot_sabaton = ((_sole | add(_heel_lift) | add(_foot_shell) | add(_heel_cup) | add(_lame1) | add(_lame2) | add(_lame3) | add(_lame4) | add(_lame5) | add(_ankle_strap) | add(_top_trim)) | cut(_ankle_cavity)) | add(_boss_out) | add(_boss_in) | ${finishGear(58, 1350)}
`;
}

function recipeBoots(opts) {
  const p = resolvePalette(opts);
  const sx = p.s;
  return `units("m")
# Crafted Adventurer Leather Boots — high-res hollow mid-ankle cuff (z=0..0.165, wall ~10mm), heel y=+0.095, toe y=-0.218
_sole_prof = ${BOOT_SOLE_PROFILE}
_sole = extrude2d(_sole_prof, 0.000, 0.022, plane="xy") | mat("sole", color=${p.soleDark}, metallic=0.05, roughness=0.88)
_heel_block = box(0.104, 0.092, 0.014) | move(0, 0.048, 0.007) | mat("sole", color=${p.soleDark}, metallic=0.05, roughness=0.90)
_treads = [box(0.098, 0.014, 0.006) | move(0, y, 0.003) | mat("sole", color=${p.soleDark}, metallic=0.05, roughness=0.92) for y in [-0.072, -0.116, -0.160]]

_upper = loft([
  (0.018, ${bootFootSlice(0.068, 0.095, -0.217, 0.002, 24)}),
  (0.048, ${bootFootSlice(0.065, 0.091, -0.205, 0.003, 24)}),
  (0.074, ${bootFootSlice(0.059, 0.082, -0.148, 0.003, 24)}),
  (0.098, ellipse2d(0.056, 0.067, at=(0, 0.006), segs=24)),
  (0.165, ellipse2d(0.059, 0.064, at=(0, 0.006), segs=24))
]) | mat("leather", color=${p.leather}, metallic=0.06, roughness=0.72)

_toe_cap = loft([
  (0.020, ${archRibbonXY(0.065, -0.166, 0.052, 0.016, 10)}),
  (0.050, ${archRibbonXY(0.059, -0.160, 0.046, 0.016, 10)})
]) | mat("leather_dark", color=${p.leatherDark}, metallic=0.06, roughness=0.76)

_heel_counter = loft([
  (0.020, ellipse2d(0.062, 0.056, at=(0, 0.039), segs=20)),
  (0.086, ellipse2d(0.056, 0.050, at=(0, 0.032), segs=20))
]) | mat("leather_dark", color=${p.leatherDark}, metallic=0.06, roughness=0.76)

_laces = [cyl(0.004, 0.054, segs=10, axis=x) | move(0, y, z) | mat("leather_dark", color=${p.leatherDark}, metallic=0.05, roughness=0.82) for (y, z) in [(-0.088, 0.072), (-0.068, 0.102), (-0.060, 0.130)]]
_collar = loft([
  (0.151, ellipse2d(0.062, 0.066, at=(0, 0.006), segs=24)),
  (0.166, ellipse2d(0.063, 0.067, at=(0, 0.006), segs=24))
]) | mat("leather_dark", color=${p.leatherDark}, metallic=0.06, roughness=0.78)
_strap1 = loft([
  (0.086, ellipse2d(0.059, 0.070, at=(0, 0.006), segs=24)),
  (0.100, ellipse2d(0.059, 0.070, at=(0, 0.006), segs=24))
]) | mat("leather_dark", color=${p.leatherDark}, metallic=0.06, roughness=0.78)
_strap2 = loft([
  (0.126, ellipse2d(0.061, 0.067, at=(0, 0.006), segs=24)),
  (0.140, ellipse2d(0.061, 0.067, at=(0, 0.006), segs=24))
]) | mat("leather_dark", color=${p.leatherDark}, metallic=0.06, roughness=0.78)
_buckle1 = box(0.012, 0.022, 0.016) | bevel("all", 0.0025, segs=2) | move(${(sx * 0.060).toFixed(4)}, -0.006, 0.093) | mat("brass", color=${p.accent}, metallic=0.86, roughness=0.25)
_buckle2 = box(0.012, 0.022, 0.016) | bevel("all", 0.0025, segs=2) | move(${(sx * 0.062).toFixed(4)}, -0.006, 0.133) | mat("brass", color=${p.accent}, metallic=0.86, roughness=0.25)

# Hollow ankle/calf opening cavity (z=0.052..0.198, wall thickness ~10-11mm)
_ankle_cavity = loft([
  (0.052, ellipse2d(0.044, 0.050, at=(0, 0.006), segs=20)),
  (0.105, ellipse2d(0.046, 0.053, at=(0, 0.006), segs=20)),
  (0.198, ellipse2d(0.049, 0.054, at=(0, 0.006), segs=20))
])

boot_leather = ((_sole | add(_heel_block) | add(_treads) | add(_upper) | add(_toe_cap) | add(_heel_counter) | add(_collar) | add(_strap1) | add(_strap2)) | cut(_ankle_cavity)) | add(_laces) | add(_buckle1) | add(_buckle2) | ${finishGear(58, 1500)}
`;
}

function recipeCyberBoots(opts) {
  const p = resolvePalette(opts);
  const sx = p.s;
  return `units("m")
# Cyber Tactical Boots — high-res hollow mid-ankle cuff (z=0..0.165, wall ~10mm), titanium toe cap & neon collar
_sole_prof = ${BOOT_SOLE_PROFILE}
_sole = extrude2d(_sole_prof, 0.000, 0.025, plane="xy") | mat("sole", color=${p.soleDark}, metallic=0.20, roughness=0.72)
_heel_pod = box(0.108, 0.092, 0.024) | bevel("all", 0.004, segs=2) | move(0, 0.048, 0.012) | mat("slate_mid", color=${p.slateMid}, metallic=0.64, roughness=0.34)

_upper = loft([
  (0.022, ${bootFootSlice(0.068, 0.095, -0.217, 0.003, 24)}),
  (0.050, ${bootFootSlice(0.065, 0.091, -0.204, 0.004, 24)}),
  (0.078, ${bootFootSlice(0.059, 0.082, -0.144, 0.004, 24)}),
  (0.104, ${exoTorsoSlice(0.056, 0.066, 0.066, 0.56, 0.006)}),
  (0.165, ${exoTorsoSlice(0.060, 0.064, 0.064, 0.56, 0.006)})
]) | mat("composite", color=${p.slateDark}, metallic=0.70, roughness=0.28)

_heel_guard = loft([
  (0.022, ellipse2d(0.062, 0.056, at=(0, 0.039), segs=20)),
  (0.090, ellipse2d(0.056, 0.050, at=(0, 0.032), segs=20))
]) | mat("slate_mid", color=${p.slateMid}, metallic=0.72, roughness=0.28)

_toe_cap = loft([
  (0.022, ${archRibbonXY(0.065, -0.165, 0.053, 0.016, 10)}),
  (0.052, ${archRibbonXY(0.059, -0.158, 0.047, 0.016, 10)})
]) | mat("titanium", color=${p.metal}, metallic=0.82, roughness=0.24)

_shin_armor = loft([
  (0.094, ${archRibbonXY(0.054, -0.036, 0.032, 0.014, 8)}),
  (0.156, ${archRibbonXY(0.058, -0.038, 0.034, 0.014, 8)})
]) | mat("slate_mid", color=${p.slateMid}, metallic=0.74, roughness=0.26)

_glow_collar = loft([
  (0.153, ${exoTorsoSlice(0.063, 0.066, 0.066, 0.56, 0.006)}),
  (0.166, ${exoTorsoSlice(0.063, 0.066, 0.066, 0.56, 0.006)})
]) | mat("neon", color=${p.accent}, metallic=0.15, roughness=0.12, emissive=${p.accent})
_glow_side = box(0.010, 0.082, 0.011) | move(${(sx * 0.066).toFixed(4)}, -0.106, 0.036) | mat("neon", color=${p.accent}, metallic=0.15, roughness=0.12, emissive=${p.accent})
_clasp = box(0.016, 0.038, 0.022) | bevel("all", 0.003, segs=2) | move(${(sx * 0.061).toFixed(4)}, -0.002, 0.112) | mat("titanium", color=${p.metal}, metallic=0.84, roughness=0.24)

# Hollow ankle/calf opening cavity (z=0.054..0.198, wall thickness ~10mm)
_ankle_cavity = loft([
  (0.054, ellipse2d(0.044, 0.050, at=(0, 0.006), segs=20)),
  (0.104, ellipse2d(0.046, 0.052, at=(0, 0.006), segs=20)),
  (0.198, ellipse2d(0.049, 0.053, at=(0, 0.006), segs=20))
])

boot_cyber = ((_sole | add(_heel_pod) | add(_upper) | add(_heel_guard) | add(_toe_cap) | add(_shin_armor) | add(_glow_collar)) | cut(_ankle_cavity)) | add(_glow_side) | add(_clasp) | ${finishGear(58, 1500)}
`;
}

function recipeFurBoots(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Nordic Fur Boots — high-res hollow mid-ankle cuff (z=0..0.165, wall ~10mm), heel y=+0.095, toe y=-0.218 & top white fur collar
_sole_prof = ${BOOT_SOLE_PROFILE}
_sole = extrude2d(_sole_prof, 0.000, 0.022, plane="xy") | mat("sole", color=${p.soleDark}, metallic=0.04, roughness=0.90)
_heel = box(0.104, 0.092, 0.014) | move(0, 0.048, 0.007) | mat("sole", color=${p.soleDark}, metallic=0.04, roughness=0.90)

_upper = loft([
  (0.018, ${bootFootSlice(0.068, 0.095, -0.217, 0.002, 24)}),
  (0.048, ${bootFootSlice(0.065, 0.091, -0.205, 0.003, 24)}),
  (0.074, ${bootFootSlice(0.059, 0.082, -0.146, 0.003, 24)}),
  (0.100, ellipse2d(0.056, 0.066, at=(0, 0.004), segs=24)),
  (0.142, ellipse2d(0.059, 0.063, at=(0, 0.004), segs=24))
]) | mat("leather", color=${p.leather}, metallic=0.05, roughness=0.78)

_heel_wrap = loft([
  (0.020, ellipse2d(0.062, 0.056, at=(0, 0.039), segs=20)),
  (0.086, ellipse2d(0.056, 0.050, at=(0, 0.032), segs=20))
]) | mat("leather_dark", color=${p.leatherDark}, metallic=0.05, roughness=0.80)

_toe_wrap = loft([
  (0.020, ${archRibbonXY(0.065, -0.166, 0.052, 0.016, 10)}),
  (0.050, ${archRibbonXY(0.059, -0.160, 0.046, 0.016, 10)})
]) | mat("leather_dark", color=${p.leatherDark}, metallic=0.05, roughness=0.80)

# Clean white fur collar positioned symmetrically at TOP boot cuff (z=0.128..0.166, y=0.004)
_fur_cuff = loft([
  (0.128, ellipse2d(0.064, 0.065, at=(0, 0.004), segs=24)),
  (0.140, ellipse2d(0.071, 0.072, at=(0, 0.004), segs=24)),
  (0.155, ellipse2d(0.071, 0.072, at=(0, 0.004), segs=24)),
  (0.166, ellipse2d(0.065, 0.066, at=(0, 0.004), segs=24))
]) | mat("fur", color=${p.furCream}, metallic=0.0, roughness=0.95)

_bind1 = torus(0.058, 0.0055, segs=20, rings=6) | rot(10, 0, 0) | move(0, 0.004, 0.092) | mat("leather_dark", color=${p.leatherDark}, metallic=0.05, roughness=0.80)
_bind2 = torus(0.059, 0.0055, segs=20, rings=6) | rot(-10, 0, 0) | move(0, 0.004, 0.114) | mat("leather_dark", color=${p.leatherDark}, metallic=0.05, roughness=0.80)
_clasp = box(0.026, 0.014, 0.022) | bevel("all", 0.003, segs=2) | move(0, -0.060, 0.103) | mat("bronze", color=${p.accent}, metallic=0.82, roughness=0.30)

# Hollow ankle/calf opening cavity (z=0.052..0.198, wall thickness ~10-12mm)
_ankle_cavity = loft([
  (0.052, ellipse2d(0.044, 0.050, at=(0, 0.004), segs=20)),
  (0.105, ellipse2d(0.046, 0.053, at=(0, 0.004), segs=20)),
  (0.198, ellipse2d(0.049, 0.054, at=(0, 0.004), segs=20))
])

boot_fur = ((_sole | add(_heel) | add(_upper) | add(_heel_wrap) | add(_toe_wrap) | add(_fur_cuff) | add(_bind1) | add(_bind2)) | cut(_ankle_cavity)) | add(_clasp) | ${finishGear(58, 1500)}
`;
}

// ============================================================================
// 3. HEADGEAR (front faces -Y -> +Z glTF; inner clearance > 0.112m for 0.105m head)
// ============================================================================

function recipeHelm(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Gothic Armet / Close-Helm — deep chin bevor (z=-0.096..+0.170), rear skull enclosure, pointed bellows visor, recessed eye-slit & vents
_skull = revolve([
  (0.114, -0.096), (0.129, -0.096),
  (0.131, -0.036), (0.133, 0.032),
  (0.128, 0.088),  (0.106, 0.134),
  (0.064, 0.162),  (0.001, 0.170),
  (0.001, 0.156),  (0.056, 0.148),
  (0.095, 0.122),  (0.115, 0.080),
  (0.118, 0.030),  (0.116, -0.036),
  (0.114, -0.096)
], segs=28) | scale(0.97, 1.09, 1.0) | move(0, 0.005, 0) | mat("steel", color=${p.metal}, metallic=0.88, roughness=0.22)

# Chin / jaw bevor rim molding wrapping cleanly down to z=-0.097
_bevor_rim = pipe(0.132, 0.116, 0.014, segs=28) | scale(0.97, 1.09, 1.0) | move(0, 0.005, -0.090) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)

# Pointed angular sparrow-beak bellows visor wrapping from temples to prow (y=-0.174) & chin z=-0.068
_visor_shell = loft([
  (-0.068, ${visorChevron(0.114, -0.012, -0.148, 0.022)}),
  (-0.024, ${visorChevron(0.124, -0.008, -0.166, 0.022)}),
  (0.016,  ${visorChevron(0.130, -0.005, -0.174, 0.024)}),
  (0.044,  ${visorChevron(0.130, -0.005, -0.164, 0.024)}),
  (0.078,  ${visorChevron(0.122, -0.010, -0.144, 0.020)})
]) | mat("steel_bright", color=${p.metalBright}, metallic=0.90, roughness=0.18)

# Recessed horizontal eye-slit + 4 angled cheek breath vents
_eye_slit_cut = box(0.166, 0.082, 0.013) | move(0, -0.154, 0.038)
_vent_r = [box(0.008, 0.058, 0.018) | rot(0, 0, -28) | move(x, -0.138, -0.020) for x in [0.038, 0.062]]
_vent_l = [box(0.008, 0.058, 0.018) | rot(0, 0, 28) | move(x, -0.138, -0.020) for x in [-0.038, -0.062]]
_visor = _visor_shell | cut(_eye_slit_cut) | cut(_vent_r) | cut(_vent_l)

# Dark inner eye-slit backing so the slit reads crisp & deep from every angle
_eye_backing = box(0.150, 0.014, 0.024) | move(0, -0.130, 0.038) | mat("visor_dark", color=${p.visorDark}, metallic=0.20, roughness=0.90)

# Chased brass brow trim hugging the upper visor edge
_brow_trim = loft([
  (0.068, ${visorChevron(0.128, -0.008, -0.151, 0.010)}),
  (0.080, ${visorChevron(0.126, -0.008, -0.148, 0.010)})
]) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)

# Swept beveled dorsal comb ridge from brow over crown to deep rear nape
_crest_prof = [
  (-0.116, 0.084), (-0.076, 0.156), (0.0, 0.194),
  (0.082, 0.178),  (0.132, 0.124),  (0.150, 0.032),
  (0.128, 0.032),  (0.110, 0.112),  (0.066, 0.152),
  (0.0, 0.162),    (-0.066, 0.138), (-0.102, 0.080)
] | fillet2d(0.008, segs=2)
_crest = extrude2d(_crest_prof, -0.010, 0.010, plane="yz") | bevel("outer_rim", 0.0025, segs=2) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)

# Twin smooth temple pivot rosettes + smooth dome bevor rivets
_pivot_r = cyl(0.015, 0.016, segs=14, axis=x) | move(0.126, -0.012, 0.026) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_pivot_l = _pivot_r | mirror(x)
_rivets = [sphere(0.006, segs=10, rings=6) | move(x, -0.134, -0.090) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22) for x in [-0.048, 0.048]]

helm_knight = _skull | add(_bevor_rim) | add(_visor) | add(_eye_backing) | add(_brow_trim) | add(_crest) | add(_pivot_r) | add(_pivot_l) | add(_rivets) | ${finishGear(58, 2000)}
`;
}

function recipeHornedHelm(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Nordic Spangenhelm — high-res deep rear occiput dome (y=+0.152), 4 raised cross-bands, hinged cheek guards, T-brow nasal & swept horns
_dome = revolve([
  (0.115, -0.026), (0.131, -0.026),
  (0.133, 0.048),  (0.125, 0.102),
  (0.098, 0.142),  (0.056, 0.166),
  (0.001, 0.174),  (0.001, 0.160),
  (0.050, 0.152),  (0.088, 0.130),
  (0.113, 0.094),  (0.119, 0.044),
  (0.115, -0.026)
], segs=20) | scale(0.98, 1.12, 1.0) | move(0, 0.006, 0) | mat("steel", color=${p.metal}, metallic=0.84, roughness=0.26)

# Brow reinforcement band & 4 raised spangenhelm cross-bands hugging the deeper rear skull
_band = pipe(0.135, 0.118, 0.022, segs=20) | scale(0.98, 1.12, 1.0) | move(0, 0.006, -0.008) | mat("brass", color=${p.accent}, metallic=0.86, roughness=0.24)
_arch_fb_prof = [
  (-0.144, -0.010), (-0.136, 0.088), (-0.092, 0.146), (0.0, 0.180),
  (0.096, 0.146),   (0.148, 0.088),  (0.156, -0.010),
  (0.140, -0.010),  (0.132, 0.082),  (0.084, 0.134),  (0.0, 0.164),
  (-0.080, 0.134),  (-0.122, 0.082), (-0.128, -0.010)
]
_cross_fb = extrude2d(_arch_fb_prof, -0.011, 0.011, plane="yz") | mat("brass", color=${p.accent}, metallic=0.86, roughness=0.24)
_arch_lr_prof = [
  (-0.134, -0.010), (-0.128, 0.088), (-0.088, 0.146), (0.0, 0.180),
  (0.088, 0.146),   (0.128, 0.088),  (0.134, -0.010),
  (0.120, -0.010),  (0.114, 0.082),  (0.078, 0.134),  (0.0, 0.164),
  (-0.078, 0.134),  (-0.114, 0.082), (-0.120, -0.010)
]
_cross_lr = extrude2d(_arch_lr_prof, -0.011, 0.011, plane="xz") | move(0, 0.006, 0) | mat("brass", color=${p.accent}, metallic=0.86, roughness=0.24)

# Sculpted T-brow spectacle & nasal guard
_brow_guard = loft([
  (-0.004, ${visorChevron(0.106, -0.068, -0.146, 0.012)}),
  (0.022,  ${visorChevron(0.112, -0.068, -0.149, 0.012)})
]) | mat("steel_dark", color=${p.metalDark}, metallic=0.84, roughness=0.28)
_nasal = box(0.024, 0.018, 0.072) | bevel("all", 0.004, segs=1) | move(0, -0.142, -0.028) | mat("steel_dark", color=${p.metalDark}, metallic=0.84, roughness=0.28)

# Hinged angled cheek guards framing the jaw down to z=-0.088
_cheek_prof = [(-0.044, 0.006), (0.044, 0.006), (0.036, -0.056), (-0.008, -0.084), (-0.044, -0.046)] | fillet2d(0.008, segs=1)
_cheek_r = extrude2d(_cheek_prof, -0.007, 0.007, plane="yz") | rot(0, -14, -18) | move(0.116, -0.022, -0.016) | mat("steel", color=${p.metal}, metallic=0.84, roughness=0.26)
_cheek_l = _cheek_r | mirror(x)

# Swept tapering Nordic horns seated cleanly into brass ferrules (deep overlap avoids coplanar seams)
_path_r = bezier([(0.098, 0.002, 0.062), (0.200, -0.018, 0.102), (0.250, -0.056, 0.188), (0.194, -0.086, 0.258)], segs=14)
_horn_r = sweep(circle2d(0.024, segs=10), _path_r, scale_end=0.0, cap="round_tip") | mat("bone", color=${p.furCream}, metallic=0.06, roughness=0.52)
_horn_l = _horn_r | mirror(x)
_ferrule_r = cyl(0.031, 0.028, segs=12, axis=x) | rot(0, -24, 0) | move(0.126, 0.000, 0.070) | mat("brass", color=${p.accent}, metallic=0.86, roughness=0.24)
_ferrule_l = _ferrule_r | mirror(x)
_rivets = [sphere(0.006, segs=10, rings=6) | move(x, -0.136, -0.008) | mat("brass", color=${p.accent}, metallic=0.86, roughness=0.24) for x in [-0.072, -0.036, 0.036, 0.072]]

helm_horned = _dome | add(_band) | add(_cross_fb) | add(_cross_lr) | add(_brow_guard) | add(_nasal) | add(_cheek_r) | add(_cheek_l) | add(_ferrule_r) | add(_ferrule_l) | add(_horn_r) | add(_horn_l) | add(_rivets) | ${finishGear(58, 2000)}
`;
}

function recipeVisor(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Cyber Tactical Visor — wrap-around contoured brow frame, glowing panoramic HUD lens & ear comms pods
_frame = loft([
  (-0.024, ${visorChevron(0.128, 0.035, -0.146, 0.020)}),
  (0.006,  ${visorChevron(0.132, 0.040, -0.154, 0.022)}),
  (0.036,  ${visorChevron(0.126, 0.038, -0.146, 0.020)})
]) | mat("composite", color=${p.slateDark}, metallic=0.74, roughness=0.25)

_lens = loft([
  (-0.014, ${visorChevron(0.114, -0.052, -0.160, 0.014)}),
  (0.022,  ${visorChevron(0.114, -0.052, -0.160, 0.014)})
]) | mat("neon_lens", color=${p.accent}, metallic=0.15, roughness=0.10, emissive=${p.accent})

_brow_fin = box(0.145, 0.032, 0.014) | bevel("all", 0.003, segs=1) | move(0, -0.136, 0.038) | mat("slate_mid", color=${p.slateMid}, metallic=0.78, roughness=0.24)
_ear_r = cyl(0.030, 0.026, segs=14, axis=x) | move(0.136, -0.004, 0.006) | mat("titanium", color=${p.metal}, metallic=0.84, roughness=0.24)
_ear_l = _ear_r | mirror(x)
_antenna = cyl(0.004, 0.095, segs=8) | rot(14, 0, 0) | move(0.146, 0.008, 0.062) | mat("titanium", color=${p.metal}, metallic=0.86, roughness=0.22)

visor_cyber = _frame | add(_lens) | add(_brow_fin) | add(_ear_r) | add(_ear_l) | add(_antenna) | ${finishGear(34, 650)}
`;
}

function recipeWizardHat(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Arcane Wizard Hat — contoured wide brim, leather hatband with gilded star buckle & swept bent spire
_brim = revolve([
  (0.106, 0.056), (0.256, 0.038),
  (0.260, 0.050), (0.168, 0.068),
  (0.120, 0.082), (0.106, 0.056)
], segs=26) | scale(1.04, 0.98, 1.0) | mat("cloth", color=${p.primary}, metallic=0.04, roughness=0.82)

_crown_base = revolve([
  (0.001, 0.070), (0.122, 0.070),
  (0.116, 0.112), (0.106, 0.132),
  (0.001, 0.132)
], segs=24) | mat("cloth", color=${p.primary}, metallic=0.04, roughness=0.82)

_spire_path = bezier([(0.0, 0.0, 0.105), (0.010, 0.018, 0.215), (0.024, 0.070, 0.315), (0.015, 0.142, 0.365)], segs=18)
_spire = sweep(circle2d(0.110, segs=20), _spire_path, scale_end=0.0, cap="round_tip") | mat("cloth", color=${p.primary}, metallic=0.04, roughness=0.82)

_hatband = torus(0.118, 0.013, segs=24, rings=8) | move(0, 0, 0.094) | mat("leather_dark", color=${p.leatherDark}, metallic=0.08, roughness=0.72)
_buckle = box(0.042, 0.020, 0.036) | bevel("all", 0.004, segs=1) | move(0, -0.124, 0.094) | mat("gold", color=${p.accent}, metallic=0.88, roughness=0.22)
_gem = sphere(0.011, segs=10, rings=6) | scale(1.0, 0.55, 1.2) | move(0, -0.134, 0.094) | mat("arcane", color=${p.accent}, metallic=0.15, roughness=0.12, emissive=${p.accent})

hat_wizard = _brim | add(_crown_base) | add(_spire) | add(_hatband) | add(_buckle) | add(_gem) | ${finishGear(42, 950)}
`;
}

function recipeCrown(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Royal Crown — hollow beveled gold circlet, beaded moldings, 8 forged spires & inlaid royal bezel
_band = pipe(0.130, 0.114, 0.046, segs=28) | move(0, 0, 0.096) | mat("gold", color=${p.accent}, metallic=0.92, roughness=0.18)
_rim_bot = torus(0.122, 0.009, segs=28, rings=8) | move(0, 0, 0.074) | mat("gold", color=${p.accent}, metallic=0.92, roughness=0.18)
_rim_top = torus(0.122, 0.0085, segs=28, rings=8) | move(0, 0, 0.118) | mat("gold", color=${p.accent}, metallic=0.92, roughness=0.18)

_spire = cone(0.018, 0.003, 0.068, segs=6) | move(0, 0, 0.148) | mat("gold", color=${p.accent}, metallic=0.92, roughness=0.18)
_orb = sphere(0.008, segs=8, rings=6) | move(0, 0, 0.184) | mat("gold", color=${p.accent}, metallic=0.92, roughness=0.18)
_spires = (_spire | add(_orb)) | radial(8, r=0.121, axis=z)

_bezel = box(0.034, 0.018, 0.040) | bevel("all", 0.004, segs=1) | move(0, -0.132, 0.100) | mat("gold", color=${p.accent}, metallic=0.92, roughness=0.18)
_gem = sphere(0.013, segs=12, rings=8) | scale(0.95, 0.55, 1.25) | move(0, -0.140, 0.100) | mat("gem", color=${p.primary}, metallic=0.15, roughness=0.10, emissive=${p.primary})

crown_royal = _band | add(_rim_bot) | add(_rim_top) | add(_spires) | add(_bezel) | add(_gem) | ${finishGear(34, 950)}
`;
}

function recipeHood(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Ranger Cloth Cowl — sleek rounded domed hood, gracefully swept pointed tail, clean oval face opening & draped collar
_dome = loft([
  (-0.072, ellipse2d(0.162, 0.156, at=(0, 0.016), segs=24)),
  (-0.015, ellipse2d(0.146, 0.156, at=(0, 0.016), segs=24)),
  (0.045,  ellipse2d(0.144, 0.160, at=(0, 0.018), segs=24)),
  (0.105,  ellipse2d(0.136, 0.154, at=(0, 0.022), segs=24)),
  (0.152,  ellipse2d(0.104, 0.124, at=(0, 0.032), segs=24)),
  (0.180,  ellipse2d(0.052, 0.068, at=(0, 0.046), segs=24))
]) | mat("cloth", color=${p.primary}, metallic=0.04, roughness=0.84)

_tail_path = bezier([(0.0, 0.045, 0.130), (0.0, 0.115, 0.135), (0.0, 0.185, 0.108), (0.0, 0.235, 0.068)], segs=12)
_tail = sweep(ellipse2d(0.068, 0.056, segs=16), _tail_path, scale_end=0.0, cap="round_tip") | mat("cloth", color=${p.primary}, metallic=0.04, roughness=0.84)

# Clean interior skull cavity + rounded oval front face opening (zero side holes!)
_inner_head = sphere(0.110, segs=18, rings=12) | scale(0.96, 1.02, 1.12) | move(0, 0.012, 0.024)
_face_open = sphere(0.104, segs=18, rings=12) | scale(0.92, 1.25, 1.06) | move(0, -0.115, 0.022)

# Soft rolled face-framing hood lip & draped shoulder collar hem
_face_lip = torus(0.108, 0.014, segs=22, rings=8) | scale(0.94, 1.0, 1.06) | rot(90, 0, 0) | move(0, -0.108, 0.022) | mat("cloth_dark", color=${p.primaryDark}, metallic=0.04, roughness=0.86)
_collar_hem = torus(0.158, 0.016, segs=22, rings=8) | scale(1.02, 0.96, 0.85) | move(0, 0.016, -0.068) | mat("cloth_dark", color=${p.primaryDark}, metallic=0.04, roughness=0.86)

hood_ranger = ((_dome | add(_tail)) | cut(_inner_head) | cut(_face_open)) | add(_face_lip | cut(_face_open)) | add(_collar_hem) | ${finishGear(58, 980)}
`;
}

// ============================================================================
// 4. SHOULDERS / PAULDRONS (side='l' -> s=+1, side='r' -> s=-1)
//    Cupped tightly INWARD toward -s*X so they hug the deltoid instead of floating!
// ============================================================================

function recipeSteelPauldrons(opts) {
  const p = resolvePalette(opts);
  const s = p.side === 'l' ? 1 : -1;
  return `units("m")
# Gothic Layered Steel Pauldrons — arched inner haute-piece, 3 nested deltoid-hugging curved lames & brass trim
# Main upper dome cupped tightly around deltoid toward -s*X
_main_cap = loft([
  (-0.008, ${pauldronCupSlice(s, 0.088, 0.098, 0.064, 0.016, 8)}),
  (0.032,  ${pauldronCupSlice(s, 0.084, 0.092, 0.068, 0.016, 8)}),
  (0.068,  ${pauldronCupSlice(s, 0.062, 0.072, 0.058, 0.016, 8)}),
  (0.090,  ${pauldronCupSlice(s, 0.026, 0.044, 0.032, 0.014, 8)})
]) | mat("steel", color=${p.metal}, metallic=0.90, roughness=0.20)

# 2 nested lower articulated shoulder lames stepping cleanly down the upper arm
_lame1 = loft([
  (-0.044, ${pauldronCupSlice(s, 0.092, 0.088, 0.054, 0.014, 8)}),
  (-0.006, ${pauldronCupSlice(s, 0.088, 0.094, 0.058, 0.014, 8)})
]) | mat("steel_dark", color=${p.metalDark}, metallic=0.86, roughness=0.26)

_lame2 = loft([
  (-0.078, ${pauldronCupSlice(s, 0.088, 0.078, 0.046, 0.014, 8)}),
  (-0.040, ${pauldronCupSlice(s, 0.092, 0.084, 0.050, 0.014, 8)})
]) | mat("steel_bright", color=${p.metalBright}, metallic=0.92, roughness=0.18)

# Compact curved top haute-piece lip hugging the upper medial curve (no tall flat vertical fin!)
_haute = loft([
  (0.068, ${pauldronCupSlice(s, 0.046, 0.060, 0.044, 0.014, 8)}),
  (0.090, ${pauldronCupSlice(s, 0.024, 0.046, 0.030, 0.014, 8)}),
  (0.104, ${pauldronCupSlice(s, 0.006, 0.032, 0.018, 0.012, 8)})
]) | mat("steel_bright", color=${p.metalBright}, metallic=0.92, roughness=0.18)

# Chased brass central medial ridge + rolled lower rim & dome rivets
_ridge = loft([
  (-0.074, rect2d(0.016, 0.016, at=(${(s * 0.090).toFixed(4)}, 0))),
  (0.016,  rect2d(0.016, 0.016, at=(${(s * 0.088).toFixed(4)}, 0))),
  (0.076,  rect2d(0.016, 0.016, at=(${(s * 0.048).toFixed(4)}, 0))),
  (0.096,  rect2d(0.014, 0.014, at=(${(s * 0.010).toFixed(4)}, 0)))
]) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)

_brass_trim = loft([
  (-0.080, ${pauldronCupSlice(s, 0.091, 0.079, 0.046, 0.008, 8)}),
  (-0.070, ${pauldronCupSlice(s, 0.092, 0.080, 0.046, 0.008, 8)})
]) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)

_rivets = [sphere(0.006, segs=10, rings=6) | move(${(s * 0.086).toFixed(4)}, y, 0.016) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22) for y in [-0.046, 0.0, 0.046]]

pauldron_steel = _main_cap | add(_lame1) | add(_lame2) | add(_haute) | add(_ridge) | add(_brass_trim) | add(_rivets) | ${finishGear(58, 1150)}
`;
}

function recipeSpikedPauldrons(opts) {
  const p = resolvePalette(opts);
  const s = p.side === 'l' ? 1 : -1;
  return `units("m")
# Spiked War Pauldrons — deltoid-hugging curved steel lames, arched haute-piece & 3 forged war spikes
_main_cap = loft([
  (-0.010, ${pauldronCupSlice(s, 0.090, 0.100, 0.064, 0.016, 8)}),
  (0.032,  ${pauldronCupSlice(s, 0.086, 0.094, 0.068, 0.016, 8)}),
  (0.068,  ${pauldronCupSlice(s, 0.064, 0.074, 0.058, 0.016, 8)}),
  (0.090,  ${pauldronCupSlice(s, 0.028, 0.044, 0.032, 0.014, 8)})
]) | mat("steel", color=${p.metal}, metallic=0.88, roughness=0.22)

_lame1 = loft([
  (-0.052, ${pauldronCupSlice(s, 0.094, 0.088, 0.052, 0.014, 8)}),
  (-0.008, ${pauldronCupSlice(s, 0.090, 0.094, 0.058, 0.014, 8)})
]) | mat("steel_dark", color=${p.metalDark}, metallic=0.86, roughness=0.26)

_brass_trim = loft([
  (-0.054, ${pauldronCupSlice(s, 0.096, 0.089, 0.052, 0.008, 8)}),
  (-0.044, ${pauldronCupSlice(s, 0.096, 0.090, 0.052, 0.008, 8)})
]) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)

_spike_base = cyl(0.026, 0.018, segs=10) | rot(0, ${(s * 36).toFixed(1)}, 0) | move(${(s * 0.064).toFixed(4)}, 0, 0.074) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_main_spike = cone(0.021, 0.003, 0.112, segs=6) | rot(0, ${(s * 36).toFixed(1)}, 0) | move(${(s * 0.096).toFixed(4)}, 0, 0.118) | mat("steel_bright", color=${p.metalBright}, metallic=0.92, roughness=0.18)
_front_spike = cone(0.013, 0.002, 0.068, segs=6) | rot(-24, ${(s * 42).toFixed(1)}, 0) | move(${(s * 0.078).toFixed(4)}, -0.056, 0.072) | mat("steel_bright", color=${p.metalBright}, metallic=0.92, roughness=0.18)
_rear_spike = cone(0.013, 0.002, 0.068, segs=6) | rot(24, ${(s * 42).toFixed(1)}, 0) | move(${(s * 0.078).toFixed(4)}, 0.056, 0.072) | mat("steel_bright", color=${p.metalBright}, metallic=0.92, roughness=0.18)

pauldron_spiked = _main_cap | add(_lame1) | add(_brass_trim) | add(_spike_base) | add(_main_spike) | add(_front_spike) | add(_rear_spike) | ${finishGear(34, 540)}
`;
}

function recipeLeatherMantle(opts) {
  const p = resolvePalette(opts);
  const s = p.side === 'l' ? 1 : -1;
  return `units("m")
# Leather Shoulder Mantle — layered curved rawhide deltoid caps, stitched trim & bronze dome studs
_upper = loft([
  (-0.012, ${pauldronCupSlice(s, 0.088, 0.096, 0.062, 0.015, 8)}),
  (0.032,  ${pauldronCupSlice(s, 0.082, 0.088, 0.064, 0.015, 8)}),
  (0.072,  ${pauldronCupSlice(s, 0.052, 0.064, 0.048, 0.014, 8)}),
  (0.088,  ${pauldronCupSlice(s, 0.020, 0.038, 0.024, 0.012, 8)})
]) | mat("leather", color=${p.leather}, metallic=0.05, roughness=0.76)

_lower = loft([
  (-0.056, ${pauldronCupSlice(s, 0.090, 0.084, 0.050, 0.014, 8)}),
  (-0.008, ${pauldronCupSlice(s, 0.088, 0.092, 0.056, 0.014, 8)})
]) | mat("leather_dark", color=${p.leatherDark}, metallic=0.06, roughness=0.80)

_strap = box(0.115, 0.026, 0.014) | bevel("all", 0.003, segs=1) | rot(0, ${(s * 24).toFixed(1)}, 0) | move(${(s * 0.020).toFixed(4)}, 0, 0.072) | mat("leather_dark", color=${p.leatherDark}, metallic=0.06, roughness=0.80)
_studs = [sphere(0.007, segs=8, rings=5) | move(${(s * 0.089).toFixed(4)}, y, -0.026) | mat("bronze", color=${p.accent}, metallic=0.84, roughness=0.28) for y in [-0.044, 0.0, 0.044]]

mantle_leather = _upper | add(_lower) | add(_strap) | add(_studs) | ${finishGear(40, 540)}
`;
}

function recipeCyberPads(opts) {
  const p = resolvePalette(opts);
  const s = p.side === 'l' ? 1 : -1;
  return `units("m")
# Cyber Exo Shoulder Pads — contoured curved angular deltoid shell, intake cowl & emissive bar
_shell = loft([
  (-0.024, ${pauldronCupSlice(s, 0.092, 0.094, 0.056, 0.018, 4)}),
  (0.036,  ${pauldronCupSlice(s, 0.088, 0.092, 0.062, 0.018, 4)}),
  (0.082,  ${pauldronCupSlice(s, 0.052, 0.068, 0.048, 0.016, 4)})
]) | mat("composite", color=${p.slateDark}, metallic=0.72, roughness=0.28)

_lower_guard = loft([
  (-0.072, ${pauldronCupSlice(s, 0.088, 0.076, 0.042, 0.014, 4)}),
  (-0.022, ${pauldronCupSlice(s, 0.092, 0.084, 0.048, 0.014, 4)})
]) | mat("titanium", color=${p.metal}, metallic=0.84, roughness=0.24)

_cowl = box(0.088, 0.096, 0.028) | bevel("all", 0.006, segs=1) | rot(0, ${(s * 24).toFixed(1)}, 0) | move(${(s * 0.036).toFixed(4)}, 0, 0.082) | mat("slate_mid", color=${p.slateMid}, metallic=0.76, roughness=0.26)
_glow = box(0.014, 0.088, 0.014) | move(${(s * 0.094).toFixed(4)}, 0, 0.014) | mat("neon", color=${p.accent}, metallic=0.15, roughness=0.12, emissive=${p.accent})

pauldron_cyber = _shell | add(_lower_guard) | add(_cowl) | add(_glow) | ${finishGear(28, 540)}
`;
}

// ============================================================================
// 5. TORSO ARMOR & CLOTHING (origin (0,0,0) centered at mid-chest Spine2; 360-deg coverage)
// ============================================================================

function recipeCuirass(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Gothic Plate Cuirass — high-res hollow 360-deg breastplate & deepened backplate, V-ridge sternum, 3-tier fauld & contoured straps
_body = loft([
  (-0.140, ${torsoSlice(0.146, 0.114, 0.120, 0.012, 0.006, 0.0, 26)}),
  (-0.068, ${torsoSlice(0.142, 0.112, 0.128, 0.020, 0.008, 0.0, 26)}),
  (0.018,  ${torsoSlice(0.168, 0.132, 0.158, 0.030, 0.010, -0.004, 26)}),
  (0.098,  ${torsoSlice(0.176, 0.136, 0.162, 0.026, 0.008, -0.006, 26)}),
  (0.158,  ${torsoSlice(0.152, 0.114, 0.146, 0.010, 0.004, 0.0, 26)})
]) | mat("steel", color=${p.metal}, metallic=0.90, roughness=0.20)

# Raised armored gorget neck rim (z=+0.150..+0.194)
_gorget = loft([
  (0.150, ${torsoSlice(0.132, 0.104, 0.126, 0.008, 0.002, 0.0, 26)}),
  (0.186, ${torsoSlice(0.112, 0.092, 0.106, 0.004, 0.002, 0.004, 26)})
]) | mat("steel_bright", color=${p.metalBright}, metallic=0.92, roughness=0.18)
_gorget_lip = loft([
  (0.184, ${torsoSlice(0.116, 0.095, 0.109, 0.004, 0.002, 0.004, 26)}),
  (0.196, ${torsoSlice(0.115, 0.094, 0.108, 0.004, 0.002, 0.004, 26)})
]) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)

# Flared 3-tier articulated Gothic fauld skirt lames (z=-0.136..-0.242)
_fauld1 = loft([
  (-0.172, ${torsoSlice(0.156, 0.122, 0.126, 0.014, 0.004, 0.0, 26)}),
  (-0.136, ${torsoSlice(0.148, 0.116, 0.122, 0.012, 0.004, 0.0, 26)})
]) | mat("steel_dark", color=${p.metalDark}, metallic=0.86, roughness=0.26)

_fauld2 = loft([
  (-0.208, ${torsoSlice(0.166, 0.130, 0.132, 0.016, 0.004, 0.0, 26)}),
  (-0.168, ${torsoSlice(0.158, 0.124, 0.128, 0.014, 0.004, 0.0, 26)})
]) | mat("steel", color=${p.metal}, metallic=0.88, roughness=0.22)

_fauld3 = loft([
  (-0.242, ${torsoSlice(0.176, 0.138, 0.138, 0.018, 0.004, 0.0, 26)}),
  (-0.204, ${torsoSlice(0.168, 0.132, 0.134, 0.016, 0.004, 0.0, 26)})
]) | mat("steel_dark", color=${p.metalDark}, metallic=0.86, roughness=0.26)

# Chased brass waist trim & fauld hem trim
_waist_trim = loft([
  (-0.144, ${torsoSlice(0.152, 0.119, 0.124, 0.013, 0.004, 0.0, 26)}),
  (-0.132, ${torsoSlice(0.152, 0.119, 0.124, 0.013, 0.004, 0.0, 26)})
]) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)

_hem_trim = loft([
  (-0.246, ${torsoSlice(0.179, 0.141, 0.141, 0.018, 0.004, 0.0, 26)}),
  (-0.236, ${torsoSlice(0.178, 0.140, 0.140, 0.018, 0.004, 0.0, 26)})
]) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)

# Smooth contoured arched shoulder straps hugging the cuirass shoulder slope cleanly (zero rectangular bricks!)
_strap_path_r = bezier([(0.106, -0.095, 0.124), (0.118, -0.045, 0.154), (0.118, 0.045, 0.156), (0.106, 0.118, 0.124)], segs=14)
_strap_r = sweep(ellipse2d(0.020, 0.007, segs=12), _strap_path_r, cap="round", up=(0, 0, 1)) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_strap_l = _strap_r | mirror(x)

# Raised heraldic central chest crest
_emblem_v = box(0.018, 0.016, 0.095) | bevel("all", 0.003, segs=2) | move(0, -0.162, 0.056) | mat("brass", color=${p.accent}, metallic=0.90, roughness=0.20)
_emblem_h = box(0.068, 0.016, 0.018) | bevel("all", 0.003, segs=2) | move(0, -0.160, 0.072) | mat("brass", color=${p.accent}, metallic=0.90, roughness=0.20)

# Hollow torso & neck opening cavity (z=-0.275..+0.235, wall ~12-14mm — zero flat top/bottom cap!)
_torso_cavity = loft([
  (-0.275, ${torsoSlice(0.160, 0.122, 0.122, 0.012, 0.002, 0.0, 22)}),
  (-0.140, ${torsoSlice(0.132, 0.100, 0.106, 0.010, 0.004, 0.0, 22)}),
  (-0.068, ${torsoSlice(0.128, 0.098, 0.114, 0.014, 0.006, 0.0, 22)}),
  (0.018,  ${torsoSlice(0.152, 0.116, 0.142, 0.022, 0.008, -0.004, 22)}),
  (0.098,  ${torsoSlice(0.158, 0.118, 0.144, 0.018, 0.006, -0.006, 22)}),
  (0.158,  ${torsoSlice(0.116, 0.090, 0.110, 0.006, 0.002, 0.0, 22)}),
  (0.188,  ${torsoSlice(0.098, 0.078, 0.092, 0.002, 0.001, 0.004, 22)}),
  (0.235,  ${torsoSlice(0.098, 0.078, 0.092, 0.002, 0.001, 0.004, 22)})
])

torso_cuirass = ((_body | add(_gorget) | add(_gorget_lip) | add(_fauld1) | add(_fauld2) | add(_fauld3) | add(_waist_trim) | add(_hem_trim)) | cut(_torso_cavity)) | add(_strap_r) | add(_strap_l) | add(_emblem_v) | add(_emblem_h) | ${finishGear(58, 1900)}
`;
}

function recipeExoVest(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Cyber Tactical Exo-Carrier — body-hugging contoured ballistic vest, flush angled plates, recessed glowing core strip & swept shoulder harness
_chassis = loft([
  (-0.162, ${torsoSlice(0.146, 0.116, 0.120, 0.008, 0.006, 0.0, 20)}),
  (-0.070, ${torsoSlice(0.148, 0.120, 0.124, 0.012, 0.008, 0.0, 20)}),
  (0.030,  ${torsoSlice(0.168, 0.138, 0.144, 0.016, 0.010, -0.004, 20)}),
  (0.112,  ${torsoSlice(0.172, 0.136, 0.146, 0.014, 0.008, -0.004, 20)}),
  (0.162,  ${torsoSlice(0.146, 0.112, 0.128, 0.006, 0.004, 0.0, 20)})
]) | mat("composite", color=${p.slateDark}, metallic=0.72, roughness=0.28)

# Sleek flush-contoured ballistic chest armor plates & oblique rib panels (zero sticking-out slabs!)
_chest_plate = loft([
  (-0.018, ${archRibbonXY(0.118, -0.118, 0.028, 0.014, 8)}),
  (0.048,  ${archRibbonXY(0.130, -0.124, 0.032, 0.014, 8)}),
  (0.116,  ${archRibbonXY(0.122, -0.118, 0.028, 0.014, 8)})
]) | mat("slate_mid", color=${p.slateMid}, metallic=0.76, roughness=0.26)

_ab_plate = loft([
  (-0.142, ${archRibbonXY(0.092, -0.106, 0.020, 0.012, 6)}),
  (-0.034, ${archRibbonXY(0.102, -0.112, 0.022, 0.012, 6)})
]) | mat("titanium", color=${p.metal}, metallic=0.84, roughness=0.24)

# Subtle recessed glowing horizontal/V energy core strip flush on the sternum (zero hockey puck!)
_core_housing = loft([
  (0.042, ${archRibbonXY(0.064, -0.142, 0.018, 0.012, 6)}),
  (0.068, ${archRibbonXY(0.064, -0.142, 0.018, 0.012, 6)})
]) | mat("titanium", color=${p.metal}, metallic=0.88, roughness=0.20)
_core_glow = loft([
  (0.048, ${archRibbonXY(0.052, -0.147, 0.016, 0.008, 6)}),
  (0.062, ${archRibbonXY(0.052, -0.147, 0.016, 0.008, 6)})
]) | mat("neon", color=${p.accent}, metallic=0.12, roughness=0.12, emissive=${p.accent})

# Low-profile sculpted dorsal spine pack, swept shoulder harness straps & angled tactical collar
_spine_pack = [box(0.076, 0.018, 0.038) | bevel("all", 0.004, segs=1) | move(0, 0.142, z) | mat("titanium", color=${p.metal}, metallic=0.84, roughness=0.24) for z in [-0.060, 0.002, 0.064, 0.120]]
_collar = loft([
  (0.156, ${torsoSlice(0.124, 0.098, 0.114, 0.004, 0.002, 0.0, 18)}),
  (0.188, ${torsoSlice(0.114, 0.092, 0.106, 0.002, 0.002, 0.004, 18)})
]) | mat("slate_mid", color=${p.slateMid}, metallic=0.76, roughness=0.26)
_harness_path = bezier([(0.106, -0.095, 0.122), (0.118, -0.040, 0.156), (0.118, 0.045, 0.158), (0.106, 0.120, 0.122)], segs=10)
_strap_r = sweep(ellipse2d(0.022, 0.008, segs=10), _harness_path, cap="round", up=(0, 0, 1)) | mat("titanium", color=${p.metal}, metallic=0.84, roughness=0.24)
_strap_l = _strap_r | mirror(x)

# Hollow torso & tactical collar cavity (z=-0.195..+0.228, wall ~12mm)
_torso_cavity = loft([
  (-0.195, ${torsoSlice(0.132, 0.102, 0.106, 0.006, 0.004, 0.0, 18)}),
  (-0.070, ${torsoSlice(0.134, 0.106, 0.110, 0.008, 0.006, 0.0, 18)}),
  (0.030,  ${torsoSlice(0.152, 0.122, 0.128, 0.012, 0.008, -0.004, 18)}),
  (0.112,  ${torsoSlice(0.156, 0.120, 0.130, 0.010, 0.006, -0.004, 18)}),
  (0.158,  ${torsoSlice(0.108, 0.084, 0.098, 0.003, 0.002, 0.0, 18)}),
  (0.228,  ${torsoSlice(0.098, 0.078, 0.090, 0.002, 0.001, 0.004, 18)})
])

torso_exo = ((_chassis | add(_collar)) | cut(_torso_cavity)) | add(_chest_plate) | add(_ab_plate) | add(_core_housing) | add(_core_glow) | add(_spine_pack) | add(_strap_r) | add(_strap_l) | ${finishGear(58, 1150)}
`;
}

function recipeChainmail(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Steel Chainmail Hauberk — contoured 360-deg maille torso, inward-tapered collar & snug horizontal waist cinch belt
_hauberk = loft([
  (-0.220, ${torsoSlice(0.164, 0.130, 0.130, 0.004, 0.004, 0, 18)}),
  (-0.085, ${torsoSlice(0.144, 0.116, 0.116, 0.004, 0.004, 0, 18)}),
  (0.035,  ${torsoSlice(0.164, 0.128, 0.132, 0.006, 0.006, -0.002, 18)}),
  (0.112,  ${torsoSlice(0.156, 0.120, 0.124, 0.004, 0.004, 0, 18)}),
  (0.155,  ellipse2d(0.126, 0.098, segs=18))
]) | mat("maille", color=${p.metalDark}, metallic=0.78, roughness=0.42)

_bands = [pipe(0.152, 0.134, 0.014, segs=18) | scale(1.05, 0.84, 1.0) | move(0, 0, z) | mat("maille_bright", color=${p.metal}, metallic=0.82, roughness=0.36) for z in [-0.175, -0.025, 0.048]]
_yoke = loft([
  (0.112, ${torsoSlice(0.158, 0.122, 0.126, 0.004, 0.004, 0, 18)}),
  (0.155, ellipse2d(0.128, 0.100, segs=18))
]) | mat("leather_dark", color=${p.leatherDark}, metallic=0.06, roughness=0.76)

# Snug inward-tapered collar rim (no barrel shelf!)
_collar = loft([
  (0.152, ellipse2d(0.126, 0.098, segs=18)),
  (0.172, ellipse2d(0.112, 0.088, segs=18))
]) | mat("leather", color=${p.leather}, metallic=0.06, roughness=0.76)

# Snug horizontal leather waist cinch belt flush against the hauberk at z=-0.085
_cinch_belt = loft([
  (-0.104, ${torsoSlice(0.152, 0.124, 0.124, 0.004, 0.004, 0, 18)}),
  (-0.066, ${torsoSlice(0.152, 0.124, 0.124, 0.004, 0.004, 0, 18)})
]) | mat("leather", color=${p.leather}, metallic=0.06, roughness=0.76)
_buckle = box(0.048, 0.018, 0.044) | bevel("all", 0.004, segs=1) | move(0, -0.126, -0.085) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)

# Hollow maille hauberk & neck collar cavity (z=-0.255..+0.212, wall ~12mm)
_torso_cavity = loft([
  (-0.255, ${torsoSlice(0.150, 0.116, 0.116, 0.003, 0.003, 0, 18)}),
  (-0.085, ${torsoSlice(0.130, 0.102, 0.102, 0.003, 0.003, 0, 18)}),
  (0.035,  ${torsoSlice(0.150, 0.114, 0.118, 0.004, 0.004, -0.002, 18)}),
  (0.112,  ${torsoSlice(0.142, 0.106, 0.110, 0.003, 0.003, 0, 18)}),
  (0.155,  ellipse2d(0.110, 0.084, segs=18)),
  (0.212,  ellipse2d(0.096, 0.074, segs=18))
])

torso_chainmail = ((_hauberk | add(_bands) | add(_yoke) | add(_collar) | add(_cinch_belt)) | cut(_torso_cavity)) | add(_buckle) | ${finishGear(58, 1050)}
`;
}

function recipeRangerCoat(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Tailored Ranger Jerkin & Coat — contoured chest clearance, flared pleated coat tails, folded V-lapels & flush-wrapped curved baldric
_coat = loft([
  (-0.255, ${pleatedSkirtSlice(0.194, 0.156, 0.156, 0.009, 8, 0, 24)}),
  (-0.155, ${pleatedSkirtSlice(0.168, 0.136, 0.136, 0.005, 8, 0, 24)}),
  (-0.088, ${torsoSlice(0.146, 0.122, 0.124, 0.005, 0.005, 0, 24)}),
  (0.038,  ${torsoSlice(0.170, 0.146, 0.138, 0.008, 0.006, -0.004, 24)}),
  (0.110,  ${torsoSlice(0.168, 0.140, 0.138, 0.006, 0.005, -0.002, 24)}),
  (0.158,  ${torsoSlice(0.140, 0.110, 0.118, 0.004, 0.004, 0, 24)})
]) | mat("coat", color=${p.primary}, metallic=0.05, roughness=0.78)

# Sculpted upturned leather collar hugging the neck + folded V-lapels flush against upper chest
_collar = loft([
  (0.154, ellipse2d(0.124, 0.104, at=(0, 0.008), segs=20)),
  (0.192, ellipse2d(0.132, 0.112, at=(0, 0.012), segs=20))
]) | cut(box(0.090, 0.120, 0.080) | move(0, -0.110, 0.185)) | mat("leather", color=${p.leather}, metallic=0.05, roughness=0.78)

_lapel_path_r = bezier([(0.018, -0.144, 0.015), (0.048, -0.144, 0.085), (0.082, -0.112, 0.148)], segs=10)
_lapel_r = sweep(ellipse2d(0.022, 0.009, segs=10), _lapel_path_r, cap="round", up=(0, 0, 1)) | mat("leather_dark", color=${p.leatherDark}, metallic=0.06, roughness=0.80)
_lapel_l = _lapel_r | mirror(x)

# Flush-wrapped contoured diagonal chest strap hugging the chest & back (ZERO sticking-out plank!)
_baldric_front = bezier([(0.102, -0.082, 0.148), (0.048, -0.146, 0.082), (-0.042, -0.148, -0.005), (-0.132, -0.062, -0.088)], segs=14)
_baldric_back = bezier([(-0.132, -0.062, -0.088), (-0.110, 0.105, -0.030), (0.025, 0.142, 0.075), (0.102, 0.085, 0.146)], segs=14)
_strap_f = sweep(ellipse2d(0.018, 0.007, segs=10), _baldric_front, cap="round", up=(0, 0, 1)) | mat("leather", color=${p.leather}, metallic=0.06, roughness=0.76)
_strap_b = sweep(ellipse2d(0.018, 0.007, segs=10), _baldric_back, cap="round", up=(0, 0, 1)) | mat("leather", color=${p.leather}, metallic=0.06, roughness=0.76)

# Snug horizontal leather waist cinch + flush brass clasp
_waist_belt = loft([
  (-0.102, ${torsoSlice(0.152, 0.128, 0.130, 0.005, 0.005, 0, 20)}),
  (-0.072, ${torsoSlice(0.152, 0.128, 0.130, 0.005, 0.005, 0, 20)})
]) | mat("leather_dark", color=${p.leatherDark}, metallic=0.06, roughness=0.78)
_buckle = box(0.044, 0.016, 0.038) | bevel("all", 0.003, segs=1) | move(0, -0.132, -0.087) | mat("brass", color=${p.accent}, metallic=0.86, roughness=0.24)
_hem_piping = loft([
  (-0.258, ${pleatedSkirtSlice(0.197, 0.159, 0.159, 0.009, 8, 0, 24)}),
  (-0.246, ${pleatedSkirtSlice(0.195, 0.157, 0.157, 0.009, 8, 0, 24)})
]) | mat("leather_dark", color=${p.leatherDark}, metallic=0.06, roughness=0.80)

# Hollow ranger coat & neck collar cavity (z=-0.290..+0.232, wall ~12-14mm)
_torso_cavity = loft([
  (-0.290, ${torsoSlice(0.172, 0.134, 0.134, 0.004, 0.004, 0, 20)}),
  (-0.155, ${torsoSlice(0.150, 0.118, 0.118, 0.004, 0.004, 0, 20)}),
  (-0.088, ${torsoSlice(0.132, 0.108, 0.110, 0.004, 0.004, 0, 20)}),
  (0.038,  ${torsoSlice(0.154, 0.130, 0.122, 0.006, 0.004, -0.004, 20)}),
  (0.110,  ${torsoSlice(0.152, 0.124, 0.122, 0.004, 0.004, -0.002, 20)}),
  (0.158,  ellipse2d(0.108, 0.090, at=(0, 0.008), segs=20)),
  (0.232,  ellipse2d(0.114, 0.096, at=(0, 0.012), segs=20))
])

torso_ranger = ((_coat | add(_collar) | add(_waist_belt) | add(_hem_piping)) | cut(_torso_cavity)) | add(_lapel_r) | add(_lapel_l) | add(_strap_f) | add(_strap_b) | add(_buckle) | ${finishGear(58, 1200)}
`;
}

function recipeTunic(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Adventurer Tunic — contoured 360-deg tailored cloth bodice, V-neck trim, pleated sash & hem border
_tunic = loft([
  (-0.200, ${torsoSlice(0.168, 0.136, 0.134, 0.004, 0.004, 0, 22)}),
  (-0.088, ${torsoSlice(0.146, 0.118, 0.116, 0.004, 0.004, 0, 22)}),
  (0.040,  ${torsoSlice(0.168, 0.146, 0.130, 0.006, 0.006, -0.004, 22)}),
  (0.156,  ${torsoSlice(0.146, 0.116, 0.116, 0.004, 0.004, 0, 22)})
]) | mat("cloth", color=${p.primary}, metallic=0.03, roughness=0.84)

_neck_trim = torus(0.106, 0.013, segs=22, rings=6) | scale(1.16, 0.92, 0.85) | move(0, -0.004, 0.156) | mat("accent_trim", color=${p.accent}, metallic=0.14, roughness=0.58)
_v_placket = box(0.024, 0.016, 0.095) | bevel("all", 0.003, segs=1) | move(0, -0.142, 0.108) | mat("accent_trim", color=${p.accent}, metallic=0.14, roughness=0.58)
_sash = torus(0.148, 0.017, segs=22, rings=8) | scale(1.02, 0.84, 1.0) | move(0, 0, -0.095) | mat("cloth_dark", color=${p.primaryDark}, metallic=0.04, roughness=0.84)
_hem_trim = torus(0.166, 0.009, segs=22, rings=6) | scale(1.02, 0.82, 0.85) | move(0, 0, -0.196) | mat("accent_trim", color=${p.accent}, metallic=0.14, roughness=0.58)

# Hollow tunic bodice & neck opening cavity (z=-0.235..+0.205, wall ~12mm)
_torso_cavity = loft([
  (-0.235, ${torsoSlice(0.152, 0.120, 0.118, 0.003, 0.003, 0, 20)}),
  (-0.088, ${torsoSlice(0.132, 0.104, 0.102, 0.003, 0.003, 0, 20)}),
  (0.040,  ${torsoSlice(0.152, 0.130, 0.114, 0.004, 0.004, -0.004, 20)}),
  (0.156,  ellipse2d(0.106, 0.086, at=(0, -0.002), segs=20)),
  (0.205,  ellipse2d(0.106, 0.086, at=(0, -0.002), segs=20))
])

torso_tunic = ((_tunic | add(_neck_trim) | add(_sash) | add(_hem_trim)) | cut(_torso_cavity)) | add(_v_placket) | ${finishGear(58, 950)}
`;
}

function recipeMageRobe(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Arcane Mage Robe — generous bust & abdomen clearance (-Y), cinched gold waist sash, sculpted V-collar mantle & flowing pleated bell-skirt
_robe = loft([
  (-0.315, ${pleatedSkirtSlice(0.236, 0.200, 0.190, 0.014, 10, 0.0, 28)}),
  (-0.200, ${pleatedSkirtSlice(0.194, 0.172, 0.156, 0.010, 10, 0.0, 28)}),
  (-0.088, ${torsoSlice(0.156, 0.156, 0.132, 0.006, 0.005, -0.008, 28)}),
  (0.028,  ${torsoSlice(0.184, 0.190, 0.142, 0.008, 0.006, -0.012, 28)}),
  (0.106,  ${torsoSlice(0.178, 0.180, 0.140, 0.006, 0.005, -0.008, 28)}),
  (0.158,  ${torsoSlice(0.146, 0.130, 0.124, 0.004, 0.004, -0.002, 28)})
]) | mat("robe", color=${p.primary}, metallic=0.04, roughness=0.82)

# Flowing embroidered gold stole hugging the contoured bust & pleated front skirt cleanly
_stole_front_path = bezier([(0.0, -0.136, 0.148), (0.0, -0.198, 0.055), (0.0, -0.162, -0.088), (0.0, -0.208, -0.308)], segs=14)
_stole_front = sweep(ellipse2d(0.036, 0.008, segs=10), _stole_front_path, cap="round", up=(0, 1, 0)) | mat("stole", color=${p.accent}, metallic=0.35, roughness=0.40)

# Sculpted open-front V-collar & draped shoulder mantle
_mantle = loft([
  (0.126, ${torsoSlice(0.184, 0.166, 0.146, 0.004, 0.004, -0.004, 24)}),
  (0.162, ${torsoSlice(0.146, 0.128, 0.126, 0.004, 0.002, 0.000, 24)})
]) | mat("robe_dark", color=${p.primaryDark}, metallic=0.05, roughness=0.82)

_collar = loft([
  (0.156, ellipse2d(0.126, 0.110, at=(0, 0.008), segs=22)),
  (0.206, ellipse2d(0.144, 0.124, at=(0, 0.018), segs=22))
]) | cut(box(0.112, 0.132, 0.095) | move(0, -0.114, 0.195)) | mat("robe_dark", color=${p.primaryDark}, metallic=0.05, roughness=0.82)

# Ornate cinched gold waist sash, clasp & glowing arcane chest brooch
_sash = loft([
  (-0.106, ${torsoSlice(0.164, 0.164, 0.138, 0.006, 0.005, -0.008, 24)}),
  (-0.070, ${torsoSlice(0.164, 0.164, 0.138, 0.006, 0.005, -0.008, 24)})
]) | mat("gold", color=${p.accent}, metallic=0.86, roughness=0.24)
_hem_gold = loft([
  (-0.318, ${pleatedSkirtSlice(0.239, 0.203, 0.193, 0.014, 10, 0.0, 28)}),
  (-0.302, ${pleatedSkirtSlice(0.236, 0.200, 0.190, 0.014, 10, 0.0, 28)})
]) | mat("gold", color=${p.accent}, metallic=0.86, roughness=0.24)
_waist_clasp = box(0.044, 0.018, 0.044) | bevel("all", 0.004, segs=1) | rot(0, 45, 0) | move(0, -0.168, -0.088) | mat("gold", color=${p.accent}, metallic=0.90, roughness=0.20)
_brooch = sphere(0.020, segs=12, rings=8) | scale(1.0, 0.55, 1.25) | move(0, -0.188, 0.110) | mat("arcane", color=${p.accent}, metallic=0.25, roughness=0.14, emissive=${p.accent})

# Hollow flowing mage robe & V-collar neck opening cavity (z=-0.350..+0.245, wall ~14-16mm, preserves generous bust clearance!)
_torso_cavity = loft([
  (-0.350, ${torsoSlice(0.208, 0.172, 0.164, 0.004, 0.004, 0.0, 22)}),
  (-0.200, ${torsoSlice(0.172, 0.150, 0.136, 0.004, 0.004, 0.0, 22)}),
  (-0.088, ${torsoSlice(0.140, 0.140, 0.116, 0.004, 0.004, -0.008, 22)}),
  (0.028,  ${torsoSlice(0.166, 0.172, 0.124, 0.006, 0.004, -0.012, 22)}),
  (0.106,  ${torsoSlice(0.160, 0.162, 0.122, 0.004, 0.004, -0.008, 22)}),
  (0.158,  ellipse2d(0.110, 0.094, at=(0, 0.008), segs=22)),
  (0.245,  ellipse2d(0.126, 0.108, at=(0, 0.018), segs=22))
])

torso_robe = ((_robe | add(_mantle) | add(_collar) | add(_sash) | add(_hem_gold)) | cut(_torso_cavity)) | add(_stole_front) | add(_waist_clasp) | add(_brooch) | ${finishGear(58, 1200)}
`;
}

// ============================================================================
// 6. BACK SLOT (extends strictly behind character along +Y -> -Z in glTF!)
// ============================================================================

function recipeCape(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Draped Heraldic Cloak Cape — hangs purely BEHIND character (y >= +0.045), 5 vertical drapery folds & gold brooches
_drape = loft([
  (-0.850, ${capeSlice(0.340, 0.245, 0.015, 0.024, 5, 16)}),
  (-0.560, ${capeSlice(0.305, 0.188, 0.015, 0.019, 5, 16)}),
  (-0.240, ${capeSlice(0.268, 0.128, 0.015, 0.013, 5, 16)}),
  (0.020,  ${capeSlice(0.232, 0.078, 0.015, 0.007, 5, 16)}),
  (0.138,  ${capeSlice(0.195, 0.056, 0.016, 0.003, 5, 16)})
]) | mat("cape", color=${p.primary}, metallic=0.04, roughness=0.84)

# Embroidered gold hem border along bottom pleated edge
_hem_gold = loft([
  (-0.854, ${capeSlice(0.342, 0.244, 0.018, 0.024, 5, 16)}),
  (-0.812, ${capeSlice(0.336, 0.236, 0.018, 0.023, 5, 16)})
]) | mat("gold", color=${p.accent}, metallic=0.86, roughness=0.24)

# Draped upper shoulder yoke & twin ornate gold clasp brooches (all y >= +0.045 -> zero torso clipping!)
_yoke = loft([
  (0.085, ${capeSlice(0.222, 0.064, 0.020, 0.004, 5, 14)}),
  (0.142, ${capeSlice(0.198, 0.054, 0.020, 0.002, 5, 14)})
]) | mat("cape_dark", color=${p.primaryDark}, metallic=0.05, roughness=0.82)

_brooch_r = cyl(0.024, 0.016, segs=10, axis=y) | move(0.155, 0.062, 0.122) | mat("gold", color=${p.accent}, metallic=0.90, roughness=0.20)
_brooch_l = _brooch_r | mirror(x)
_chain_path = bezier([(-0.155, 0.062, 0.122), (-0.075, 0.052, 0.098), (0.075, 0.052, 0.098), (0.155, 0.062, 0.122)], segs=10)
_chain = sweep(circle2d(0.006, segs=6), _chain_path, cap="round") | mat("gold", color=${p.accent}, metallic=0.90, roughness=0.20)

back_cape = _drape | add(_hem_gold) | add(_yoke) | add(_brooch_r) | add(_brooch_l) | add(_chain) | ${finishGear(58, 560)}
`;
}

function recipeBackpack(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Adventurer Field Backpack — molded pack body, twin side pouches, top bedroll & brass clasps
_pack = box(0.275, 0.155, 0.355) | bevel("all", 0.024, segs=2) | move(0, 0.095, -0.035) | mat("leather", color=${p.leather}, metallic=0.05, roughness=0.80)
_flap = box(0.288, 0.168, 0.088) | bevel("all", 0.018, segs=2) | move(0, 0.098, 0.128) | mat("leather_dark", color=${p.leatherDark}, metallic=0.05, roughness=0.82)
_rear_pouch = box(0.195, 0.068, 0.145) | bevel("all", 0.014, segs=2) | move(0, 0.184, -0.095) | mat("leather_dark", color=${p.leatherDark}, metallic=0.05, roughness=0.82)

_side_r = box(0.062, 0.105, 0.165) | bevel("all", 0.012, segs=2) | move(0.154, 0.095, -0.072) | mat("leather_dark", color=${p.leatherDark}, metallic=0.05, roughness=0.82)
_side_l = _side_r | mirror(x)

_strap_r = box(0.028, 0.020, 0.255) | bevel("all", 0.004, segs=1) | move(0.078, 0.172, 0.020) | mat("leather_dark", color=${p.leatherDark}, metallic=0.06, roughness=0.80)
_strap_l = _strap_r | mirror(x)
_clasp_r = box(0.036, 0.024, 0.038) | bevel("all", 0.004, segs=1) | move(0.078, 0.180, 0.062) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_clasp_l = _clasp_r | mirror(x)

_bedroll = cyl(0.052, 0.330, segs=18, axis=x) | move(0, 0.098, 0.205) | mat("bedroll", color=${p.primary}, metallic=0.03, roughness=0.88)
_tie_r = torus(0.054, 0.007, segs=16, rings=6) | rot(0, 90, 0) | move(0.095, 0.098, 0.205) | mat("leather_dark", color=${p.leatherDark}, metallic=0.05, roughness=0.80)
_tie_l = _tie_r | mirror(x)

back_backpack = _pack | add(_flap) | add(_rear_pouch) | add(_side_r) | add(_side_l) | add(_strap_r) | add(_strap_l) | add(_clasp_r) | add(_clasp_l) | add(_bedroll) | add(_tie_r) | add(_tie_l) | ${finishGear(38, 800)}
`;
}

function recipeBedrollPack(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Expedition Bedroll Pack — framed rucksack with twin canvas sleeping rolls & brass hardware
_pack = box(0.285, 0.165, 0.340) | bevel("all", 0.024, segs=2) | move(0, 0.100, -0.040) | mat("leather", color=${p.leather}, metallic=0.05, roughness=0.82)
_frame_r = cyl(0.010, 0.440, segs=10) | move(0.148, 0.032, 0.0) | mat("wood", color=${p.wood}, metallic=0.05, roughness=0.76)
_frame_l = _frame_r | mirror(x)
_frame_top = cyl(0.010, 0.310, segs=10, axis=x) | move(0, 0.032, 0.215) | mat("wood", color=${p.wood}, metallic=0.05, roughness=0.76)

_top_roll = cyl(0.068, 0.365, segs=18, axis=x) | move(0, 0.102, 0.195) | mat("canvas", color=${p.primary}, metallic=0.03, roughness=0.88)
_bot_roll = cyl(0.048, 0.310, segs=16, axis=x) | move(0, 0.106, -0.232) | mat("canvas_dark", color=${p.primaryDark}, metallic=0.03, roughness=0.88)
_pocket = box(0.210, 0.072, 0.155) | bevel("all", 0.014, segs=2) | move(0, 0.190, -0.065) | mat("leather_dark", color=${p.leatherDark}, metallic=0.05, roughness=0.82)
_clasp_r = box(0.036, 0.024, 0.038) | bevel("all", 0.004, segs=1) | move(0.082, 0.192, 0.068) | mat("brass", color=${p.accent}, metallic=0.86, roughness=0.24)
_clasp_l = _clasp_r | mirror(x)

back_bedroll = _pack | add(_frame_r) | add(_frame_l) | add(_frame_top) | add(_top_roll) | add(_bot_roll) | add(_pocket) | add(_clasp_r) | add(_clasp_l) | ${finishGear(38, 750)}
`;
}

function recipeQuiver(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Ranger Arrow Quiver — tapered leather tube, brass collar & 5 fletched arrows
_tube = revolve([
  (0.001, -0.220), (0.044, -0.220),
  (0.048, -0.190), (0.062, 0.165),
  (0.068, 0.215),  (0.050, 0.215),
  (0.046, 0.145),  (0.001, 0.145)
], segs=20) | mat("leather", color=${p.leather}, metallic=0.05, roughness=0.78)

_collar = torus(0.065, 0.010, segs=20, rings=6) | move(0, 0, 0.206) | mat("brass", color=${p.accent}, metallic=0.86, roughness=0.24)
_mid_band = torus(0.056, 0.008, segs=20, rings=6) | move(0, 0, 0.015) | mat("leather_dark", color=${p.leatherDark}, metallic=0.05, roughness=0.80)
_cap = cone(0.045, 0.022, 0.042, segs=16) | move(0, 0, -0.238) | mat("brass", color=${p.accent}, metallic=0.86, roughness=0.24)

def arrow(ax, ay, az) = (
  cyl(0.0055, 0.175, segs=8) | move(ax, ay, az) | mat("wood", color=${p.wood}, metallic=0.04, roughness=0.75)
  | add(cone(0.018, 0.004, 0.068, segs=4) | move(ax, ay, az + 0.072) | mat("fletch", color=${p.accent}, metallic=0.05, roughness=0.70))
)
_arrows = arrow(0.0, 0.0, 0.245) | add(arrow(0.024, 0.014, 0.235)) | add(arrow(-0.024, 0.012, 0.238)) | add(arrow(0.016, -0.022, 0.228)) | add(arrow(-0.018, -0.020, 0.232))

back_quiver = (_tube | add(_collar) | add(_mid_band) | add(_cap) | add(_arrows)) | rot(0, 20, 0) | move(0.065, 0.095, 0.015) | ${finishGear(38, 750)}
`;
}

function recipeJetpack(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Twin-Nozzle Thruster Jetpack — armored chassis, twin fuel tanks, flared rocket bells & stabilizer fins
_chassis = box(0.265, 0.130, 0.315) | bevel("all", 0.018, segs=2) | move(0, 0.088, 0.0) | mat("composite", color=${p.slateDark}, metallic=0.76, roughness=0.26)
_core_pack = box(0.115, 0.075, 0.195) | bevel("all", 0.012, segs=2) | move(0, 0.155, 0.020) | mat("slate_mid", color=${p.slateMid}, metallic=0.78, roughness=0.26)
_status = box(0.058, 0.018, 0.022) | move(0, 0.192, 0.072) | mat("neon", color=${p.accent}, metallic=0.15, roughness=0.12, emissive=${p.accent})

_tank_body = revolve([
  (0.001, -0.170), (0.052, -0.170),
  (0.056, -0.140), (0.056, 0.135),
  (0.044, 0.172),  (0.001, 0.185)
], segs=18) | mat("titanium", color=${p.metal}, metallic=0.86, roughness=0.22)
_tank_band = torus(0.057, 0.007, segs=18, rings=6) | move(0, 0, 0.040) | mat("composite", color=${p.slateDark}, metallic=0.74, roughness=0.28)
_nozzle = revolve([
  (0.032, -0.165), (0.046, -0.195),
  (0.056, -0.258), (0.046, -0.258),
  (0.034, -0.195), (0.001, -0.175)
], segs=18) | mat("slate_mid", color=${p.slateMid}, metallic=0.84, roughness=0.26)
_plume = cone(0.034, 0.008, 0.072, segs=12) | move(0, 0, -0.258) | mat("thruster", color=${p.accent}, metallic=0.10, roughness=0.10, emissive=${p.accent})

_pod_r = (_tank_body | add(_tank_band) | add(_nozzle) | add(_plume)) | move(0.095, 0.128, -0.010)
_pod_l = _pod_r | mirror(x)

_fin_prof = [(0.0, 0.04), (0.088, 0.165), (0.075, 0.215), (0.0, 0.160)] | fillet2d(0.008, segs=2)
_fin_r = extrude2d(_fin_prof, -0.008, 0.008, plane="yz") | move(0.118, 0.120, 0.035) | mat("titanium", color=${p.metal}, metallic=0.84, roughness=0.24)
_fin_l = _fin_r | mirror(x)

back_jetpack = _chassis | add(_core_pack) | add(_status) | add(_pod_r) | add(_pod_l) | add(_fin_r) | add(_fin_l) | ${finishGear(36, 850)}
`;
}

// ============================================================================
// 7. BELT / WAIST (front buckle at -Y -> +Z glTF)
// ============================================================================

function recipeUtilityBelt(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Adventurer Utility Belt — contoured hip ring, beveled brass buckle & 4 sculpted flap pouches
_ring = pipe(0.160, 0.138, 0.064, segs=26) | scale(1.04, 0.88, 1.0) | move(0, 0, 0.040) | mat("leather_dark", color=${p.leatherDark}, metallic=0.06, roughness=0.76)
_buckle_frame = box(0.082, 0.026, 0.076) | bevel("all", 0.006, segs=1) | move(0, -0.146, 0.040) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_buckle_core = box(0.052, 0.030, 0.046) | bevel("all", 0.003, segs=1) | move(0, -0.146, 0.040) | mat("leather", color=${p.leather}, metallic=0.05, roughness=0.78)
_buckle_pin = cyl(0.005, 0.056, segs=8, axis=x) | move(0, -0.160, 0.040) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)

def pouch(px, py, rotz) = (
  (
    box(0.058, 0.086, 0.098) | bevel("all", 0.009, segs=1) | mat("leather", color=${p.leather}, metallic=0.05, roughness=0.78)
    | add(box(0.064, 0.092, 0.032) | bevel("all", 0.006, segs=1) | move(0, 0, 0.038) | mat("leather_dark", color=${p.leatherDark}, metallic=0.06, roughness=0.80))
    | add(sphere(0.008, segs=8, rings=5) | move(0.032, 0, 0.022) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22))
  ) | rot(0, 0, rotz) | move(px, py, 0.024)
)

_p1 = pouch(0.168, -0.028, -12)
_p2 = _p1 | mirror(x)
_p3 = pouch(0.148, 0.078, 32)
_p4 = _p3 | mirror(x)

belt_utility = _ring | add(_buckle_frame) | add(_buckle_core) | add(_buckle_pin) | add(_p1) | add(_p2) | add(_p3) | add(_p4) | ${finishGear(38, 800)}
`;
}

function recipeKnightBelt(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Knight Tasset Belt — heavy armored girdle, heraldic clasp & 4 curved overlapping 3-lame scalloped thigh tassets
_ring = pipe(0.164, 0.142, 0.068, segs=14) | scale(1.04, 0.88, 1.0) | move(0, 0, 0.042) | mat("leather_dark", color=${p.leatherDark}, metallic=0.08, roughness=0.72)
_girdle_trim_t = pipe(0.167, 0.146, 0.010, segs=14) | scale(1.04, 0.88, 1.0) | move(0, 0, 0.074) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_girdle_trim_b = pipe(0.167, 0.146, 0.010, segs=14) | scale(1.04, 0.88, 1.0) | move(0, 0, 0.010) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)

# Embossed heraldic front belt clasp
_clasp_base = box(0.092, 0.026, 0.084) | bevel("all", 0.006, segs=1) | move(0, -0.148, 0.042) | mat("brass", color=${p.accent}, metallic=0.90, roughness=0.20)
_clasp_inlay = box(0.066, 0.028, 0.058) | move(0, -0.150, 0.042) | mat("steel_dark", color=${p.metalDark}, metallic=0.84, roughness=0.26)
_clasp_cross = (box(0.016, 0.012, 0.052) | add(box(0.048, 0.012, 0.016))) | move(0, -0.164, 0.042) | mat("brass", color=${p.accent}, metallic=0.90, roughness=0.20)

# Sculpted curved 3-tier overlapping tasset plate (curves smoothly around thigh!)
_tasset_unit = (
  loft([
    (-0.040, ${curvedPlateArc(0.066, 0.020, -0.008, 0.014, 3)}),
    (0.016,  ${curvedPlateArc(0.068, 0.020, -0.006, 0.014, 3)})
  ]) | mat("steel", color=${p.metal}, metallic=0.88, roughness=0.22)
  | add(
    loft([
      (-0.096, ${curvedPlateArc(0.062, 0.018, -0.011, 0.014, 3)}),
      (-0.036, ${curvedPlateArc(0.066, 0.020, -0.009, 0.014, 3)})
    ]) | mat("steel_dark", color=${p.metalDark}, metallic=0.86, roughness=0.26)
  )
  | add(
    loft([
      (-0.158, ${curvedPlateArc(0.012, 0.004, -0.014, 0.014, 3)}),
      (-0.120, ${curvedPlateArc(0.054, 0.016, -0.013, 0.014, 3)}),
      (-0.092, ${curvedPlateArc(0.062, 0.018, -0.012, 0.014, 3)})
    ]) | mat("steel_bright", color=${p.metalBright}, metallic=0.92, roughness=0.18)
  )
  | add(
    loft([
      (-0.042, ${curvedPlateArc(0.068, 0.020, -0.013, 0.008, 3)}),
      (-0.032, ${curvedPlateArc(0.068, 0.020, -0.013, 0.008, 3)})
    ]) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
  )
)

# 4 overlapping scalloped tassets: front-right, front-left, side-right, side-left
_tasset_fr = _tasset_unit | rot(10, 0, -28) | move(0.112, -0.118, -0.004)
_tasset_fl = _tasset_fr | mirror(x)
_tasset_sr = _tasset_unit | rot(10, 0, -86) | move(0.168, 0.006, -0.004)
_tasset_sl = _tasset_sr | mirror(x)

belt_knight = _ring | add(_girdle_trim_t) | add(_girdle_trim_b) | add(_clasp_base) | add(_clasp_inlay) | add(_clasp_cross) | add(_tasset_fr) | add(_tasset_fl) | add(_tasset_sr) | add(_tasset_sl) | ${finishGear(58, 580)}
`;
}

function recipeAmmoBelt(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Tactical Ammo Belt — heavy web belt, quick-release titanium buckle, 4 mag cells & twin canisters
_ring = pipe(0.160, 0.138, 0.066, segs=26) | scale(1.04, 0.88, 1.0) | move(0, 0, 0.040) | mat("composite", color=${p.slateDark}, metallic=0.35, roughness=0.58)
_buckle = box(0.088, 0.028, 0.070) | bevel("all", 0.006, segs=1) | move(0, -0.146, 0.040) | mat("titanium", color=${p.metal}, metallic=0.84, roughness=0.24)
_glow_bar = box(0.044, 0.010, 0.014) | move(0, -0.160, 0.040) | mat("neon", color=${p.accent}, metallic=0.15, roughness=0.12, emissive=${p.accent})

def mag(mx, my, rotz) = (
  box(0.044, 0.056, 0.102) | bevel("all", 0.005, segs=1) | mat("slate_mid", color=${p.slateMid}, metallic=0.58, roughness=0.38)
  | add(box(0.048, 0.060, 0.022) | bevel("all", 0.004, segs=1) | move(0, 0, 0.044) | mat("titanium", color=${p.metal}, metallic=0.80, roughness=0.28))
) | rot(0, 0, rotz) | move(mx, my, 0.026)

_m1 = mag(0.125, -0.104, -38)
_m2 = mag(0.168, -0.028, -10)
_m3 = _m1 | mirror(x)
_m4 = _m2 | mirror(x)
_can_r = cyl(0.024, 0.095, segs=12) | move(0.145, 0.075, 0.028) | mat("titanium", color=${p.metal}, metallic=0.82, roughness=0.26)
_can_l = _can_r | mirror(x)

belt_ammo = _ring | add(_buckle) | add(_glow_bar) | add(_m1) | add(_m2) | add(_m3) | add(_m4) | add(_can_r) | add(_can_l) | ${finishGear(32, 800)}
`;
}

// ============================================================================
// 8. LEG ARMOR & CLOTHING
//    - plate_greaves: z=-0.36 (ankle) to +0.02 (knee), centered at (0,0,0) knee joint!
//    - plate_cuisses, leather_leggings, cargo_pants, trousers: z=-0.36 (knee) to 0.0 (hip)
// ============================================================================

function recipePlateGreaves(opts) {
  const p = resolvePalette(opts);
  const s = p.side === 'l' ? 1 : -1;
  return `units("m")
# Full Wrap-Around Gothic Plate Greaves — high-res 28-seg hollow shin armor, hinged rear calf & winged knee poleyn
_shin = loft([
  (-0.360, ${crestedOval(0.052, 0.056, 0.058, 0.011, 0.002, 28)}),
  (-0.260, ${crestedOval(0.058, 0.062, 0.068, 0.014, 0.005, 28)}),
  (-0.145, ${crestedOval(0.068, 0.068, 0.076, 0.016, 0.008, 28)}),
  (-0.048, ${crestedOval(0.066, 0.068, 0.068, 0.014, 0.002, 28)})
]) | mat("steel", color=${p.metal}, metallic=0.90, roughness=0.20)

# Hinged rear calf plate seam & smooth lateral brass hinge barrels
_hinge1 = cyl(0.008, 0.036, segs=14) | move(${(s * 0.066).toFixed(4)}, 0.008, -0.120) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_hinge2 = cyl(0.008, 0.036, segs=14) | move(${(s * 0.060).toFixed(4)}, 0.006, -0.265) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_strap1 = loft([
  (-0.128, ${crestedOval(0.071, 0.071, 0.079, 0.016, 0.008, 28)}),
  (-0.112, ${crestedOval(0.071, 0.071, 0.079, 0.016, 0.008, 28)})
]) | mat("leather_dark", color=${p.leatherDark}, metallic=0.06, roughness=0.78)
_strap2 = loft([
  (-0.292, ${crestedOval(0.060, 0.064, 0.070, 0.014, 0.005, 28)}),
  (-0.276, ${crestedOval(0.060, 0.064, 0.070, 0.014, 0.005, 28)})
]) | mat("leather_dark", color=${p.leatherDark}, metallic=0.06, roughness=0.78)

# Sculpted winged poleyn knee cop centered at knee joint (z=-0.048..+0.022)
_poleyn = loft([
  (-0.048, ${visorChevron(0.066, 0.010, -0.082, 0.022)}),
  (-0.012, ${visorChevron(0.074, 0.012, -0.098, 0.024)}),
  (0.022,  ${visorChevron(0.064, 0.010, -0.078, 0.020)})
]) | mat("steel_bright", color=${p.metalBright}, metallic=0.92, roughness=0.18)

# Outer scalloped fan wing on lateral s*X side + smooth chased brass rim borders
_wing_prof = [(-0.038, -0.036), (0.032, -0.044), (0.048, 0.0), (0.032, 0.044), (-0.038, 0.036)] | fillet2d(0.010, segs=3)
_knee_wing = extrude2d(_wing_prof, -0.008, 0.008, plane="yz") | bevel("outer_rim", 0.002, segs=1) | rot(0, 0, ${(s * 24).toFixed(1)}) | move(${(s * 0.074).toFixed(4)}, -0.018, -0.010) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_rim_top = loft([
  (-0.056, ${crestedOval(0.070, 0.072, 0.072, 0.014, 0.002, 28)}),
  (-0.046, ${crestedOval(0.070, 0.072, 0.072, 0.014, 0.002, 28)})
]) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_rim_bot = loft([
  (-0.360, ${crestedOval(0.055, 0.059, 0.061, 0.011, 0.002, 28)}),
  (-0.348, ${crestedOval(0.055, 0.059, 0.061, 0.011, 0.002, 28)})
]) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)

# Hollow shin/calf leg channel (z=-0.390..+0.045, wall ~10-11mm, clears front poleyn knee-cop!)
_leg_cavity = loft([
  (-0.390, ellipse2d(0.042, 0.045, at=(0, 0.002), segs=24)),
  (-0.260, ellipse2d(0.048, 0.053, at=(0, 0.005), segs=24)),
  (-0.145, ellipse2d(0.057, 0.060, at=(0, 0.008), segs=24)),
  (-0.048, ellipse2d(0.055, 0.055, at=(0, 0.004), segs=24)),
  (0.045,  ellipse2d(0.052, 0.052, at=(0, 0.008), segs=24))
])

greave_plate = ((_shin | add(_strap1) | add(_strap2) | add(_rim_top) | add(_rim_bot)) | cut(_leg_cavity)) | add(_hinge1) | add(_hinge2) | add(_poleyn) | add(_knee_wing) | ${finishGear(58, 1350)}
`;
}

function recipePlateCuisses(opts) {
  const p = resolvePalette(opts);
  const s = p.side === 'l' ? 1 : -1;
  return `units("m")
# Gothic Plate Cuisses — high-res 28-seg hollow 360-deg thigh armor sleeve (wall ~10mm) + smooth arched anterior cuisse
_under_sleeve = loft([
  (-0.360, ellipse2d(0.068, 0.070, segs=28)),
  (-0.240, ellipse2d(0.080, 0.084, segs=28)),
  (-0.110, ellipse2d(0.092, 0.096, segs=28)),
  (0.000,  ellipse2d(0.098, 0.102, segs=28))
]) | mat("maille", color=${p.metalDark}, metallic=0.74, roughness=0.44)

# Smoothly contoured crested anterior-lateral steel cuisse plate (zero coarse polygonal slabs!)
_cuisse_plate = loft([
  (-0.350, ${crestedOval(0.073, 0.076, 0.062, 0.016, -0.008, 28)}),
  (-0.220, ${crestedOval(0.085, 0.088, 0.074, 0.018, -0.008, 28)}),
  (-0.085, ${crestedOval(0.096, 0.098, 0.084, 0.018, -0.008, 28)}),
  (-0.010, ${crestedOval(0.100, 0.102, 0.088, 0.016, -0.006, 28)})
]) | mat("steel", color=${p.metal}, metallic=0.90, roughness=0.20)

# Chased brass top & knee borders + smooth wrapped leather straps & beveled brass buckle
_top_trim = loft([
  (-0.016, ellipse2d(0.102, 0.106, segs=28)),
  (-0.004, ellipse2d(0.102, 0.106, segs=28))
]) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_bot_trim = loft([
  (-0.358, ellipse2d(0.073, 0.075, segs=28)),
  (-0.346, ellipse2d(0.073, 0.075, segs=28))
]) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_strap1 = loft([
  (-0.124, ellipse2d(0.096, 0.100, segs=28)),
  (-0.106, ellipse2d(0.096, 0.100, segs=28))
]) | mat("leather_dark", color=${p.leatherDark}, metallic=0.06, roughness=0.78)
_strap2 = loft([
  (-0.264, ellipse2d(0.084, 0.088, segs=28)),
  (-0.246, ellipse2d(0.084, 0.088, segs=28))
]) | mat("leather_dark", color=${p.leatherDark}, metallic=0.06, roughness=0.78)
_buckle = box(0.016, 0.024, 0.020) | bevel("all", 0.0035, segs=2) | move(${(s * 0.096).toFixed(4)}, 0.008, -0.115) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)

# Hollow thigh channel (z=-0.390..+0.030, wall ~10mm)
_leg_cavity = loft([
  (-0.390, ellipse2d(0.058, 0.060, segs=24)),
  (-0.240, ellipse2d(0.070, 0.074, segs=24)),
  (-0.110, ellipse2d(0.082, 0.086, segs=24)),
  (0.030,  ellipse2d(0.088, 0.092, segs=24))
])

cuisse_plate = ((_under_sleeve | add(_cuisse_plate) | add(_top_trim) | add(_bot_trim) | add(_strap1) | add(_strap2)) | cut(_leg_cavity)) | add(_buckle) | ${finishGear(58, 1250)}
`;
}

function recipeLeatherLeggings(opts) {
  const p = resolvePalette(opts);
  const s = p.side === 'l' ? 1 : -1;
  return `units("m")
# Anatomically Tapered Hollow Leather Leggings — 28-seg fitted upper thigh -> slim knee (wall ~10mm)
_sleeve = loft([
  (-0.360, ${crestedOval(0.060, 0.063, 0.063, 0.002, 0, 28)}),
  (-0.275, ${crestedOval(0.068, 0.071, 0.071, 0.003, 0, 28)}),
  (-0.175, ${crestedOval(0.082, 0.086, 0.086, 0.003, 0, 28)}),
  (-0.075, ${crestedOval(0.093, 0.097, 0.097, 0.003, 0, 28)}),
  (0.000,  ${crestedOval(0.097, 0.101, 0.101, 0.002, 0, 28)})
]) | mat("leather", color=${p.leather}, metallic=0.06, roughness=0.74)

# Flush curved leather knee reinforcement patch & contoured thigh strap (zero protruding blocks!)
_knee_pad = loft([
  (-0.354, ${archRibbonXY(0.052, -0.050, 0.020, 0.010, 10)}),
  (-0.292, ${archRibbonXY(0.056, -0.054, 0.022, 0.010, 10)})
]) | mat("leather_dark", color=${p.leatherDark}, metallic=0.06, roughness=0.78)

_strap = loft([
  (-0.142, ellipse2d(0.089, 0.093, segs=28)),
  (-0.124, ellipse2d(0.089, 0.093, segs=28))
]) | mat("leather_dark", color=${p.leatherDark}, metallic=0.06, roughness=0.78)
_buckle = box(0.012, 0.020, 0.016) | bevel("all", 0.003, segs=2) | move(${(s * 0.088).toFixed(4)}, -0.010, -0.133) | mat("brass", color=${p.accent}, metallic=0.86, roughness=0.25)

# Hollow leg channel (z=-0.390..+0.030, wall ~10mm)
_leg_cavity = loft([
  (-0.390, ellipse2d(0.050, 0.053, segs=24)),
  (-0.275, ellipse2d(0.058, 0.061, segs=24)),
  (-0.175, ellipse2d(0.072, 0.076, segs=24)),
  (-0.075, ellipse2d(0.083, 0.087, segs=24)),
  (0.030,  ellipse2d(0.087, 0.091, segs=24))
])

legs_leather = ((_sleeve | add(_strap)) | cut(_leg_cavity)) | add(_knee_pad) | add(_buckle) | ${finishGear(58, 1450)}
`;
}

function recipeCargoPants(opts) {
  const p = resolvePalette(opts);
  const s = p.side === 'l' ? 1 : -1;
  return `units("m")
# Anatomically Tapered Hollow Tactical Cargo Pants — 28-seg fitted thigh -> slim knee (wall ~10mm)
_sleeve = loft([
  (-0.360, ${crestedOval(0.062, 0.065, 0.065, 0.003, 0, 28)}),
  (-0.275, ${crestedOval(0.070, 0.073, 0.074, 0.003, 0, 28)}),
  (-0.175, ${crestedOval(0.084, 0.088, 0.088, 0.003, 0, 28)}),
  (-0.075, ${crestedOval(0.095, 0.099, 0.099, 0.003, 0, 28)}),
  (0.000,  ${crestedOval(0.099, 0.103, 0.103, 0.002, 0, 28)})
]) | mat("cargo_cloth", color=${p.slateDark}, metallic=0.05, roughness=0.84)

# Flush curved contoured outer-thigh cargo pocket hugging the leg curvature (NOT a sticking-out box!)
_pocket = loft([
  (-0.228, ${pauldronCupSlice(s, 0.090, 0.044, 0.014, 0.014, 10)}),
  (-0.126, ${pauldronCupSlice(s, 0.098, 0.046, 0.016, 0.014, 10)})
]) | mat("cargo_mid", color=${p.slateMid}, metallic=0.08, roughness=0.80)
_flap = loft([
  (-0.134, ${pauldronCupSlice(s, 0.100, 0.048, 0.016, 0.010, 10)}),
  (-0.108, ${pauldronCupSlice(s, 0.101, 0.048, 0.016, 0.010, 10)})
]) | mat("cargo_dark", color=${p.soleDark}, metallic=0.10, roughness=0.78)

# Flush curved tactical knee reinforcement pad + slim ankle/knee cinch band
_knee_guard = loft([
  (-0.354, ${archRibbonXY(0.052, -0.052, 0.022, 0.010, 10)}),
  (-0.292, ${archRibbonXY(0.056, -0.056, 0.024, 0.010, 10)})
]) | mat("composite", color=${p.soleDark}, metallic=0.25, roughness=0.65)
_strap = loft([
  (-0.332, ellipse2d(0.068, 0.071, segs=24)),
  (-0.318, ellipse2d(0.068, 0.071, segs=24))
]) | mat("cargo_dark", color=${p.soleDark}, metallic=0.12, roughness=0.76)

# Hollow leg channel (z=-0.390..+0.030, wall ~10mm)
_leg_cavity = loft([
  (-0.390, ellipse2d(0.052, 0.055, segs=24)),
  (-0.275, ellipse2d(0.060, 0.063, segs=24)),
  (-0.175, ellipse2d(0.074, 0.078, segs=24)),
  (-0.075, ellipse2d(0.085, 0.089, segs=24)),
  (0.030,  ellipse2d(0.089, 0.093, segs=24))
])

legs_cargo = ((_sleeve | add(_strap)) | cut(_leg_cavity)) | add(_pocket) | add(_flap) | add(_knee_guard) | ${finishGear(58, 1500)}
`;
}

function recipeTrousers(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Anatomically Tapered Hollow Tailored Trousers — 28-seg fitted upper thigh -> slim knee (wall ~10mm)
_sleeve = loft([
  (-0.360, ${crestedOval(0.062, 0.065, 0.065, 0.005, 0, 28)}),
  (-0.275, ${crestedOval(0.070, 0.073, 0.073, 0.006, 0, 28)}),
  (-0.175, ${crestedOval(0.083, 0.087, 0.087, 0.006, 0, 28)}),
  (-0.075, ${crestedOval(0.094, 0.098, 0.098, 0.005, 0, 28)}),
  (0.000,  ${crestedOval(0.098, 0.102, 0.102, 0.004, 0, 28)})
]) | mat("cloth", color=${p.primaryDark}, metallic=0.03, roughness=0.86)

_cuff = loft([
  (-0.362, ellipse2d(0.065, 0.068, segs=28)),
  (-0.348, ellipse2d(0.065, 0.068, segs=28))
]) | mat("cloth_trim", color=${p.primary}, metallic=0.04, roughness=0.84)

# Hollow leg channel (z=-0.390..+0.030, wall ~10mm)
_leg_cavity = loft([
  (-0.390, ellipse2d(0.052, 0.055, segs=24)),
  (-0.275, ellipse2d(0.060, 0.063, segs=24)),
  (-0.175, ellipse2d(0.073, 0.077, segs=24)),
  (-0.075, ellipse2d(0.084, 0.088, segs=24)),
  (0.030,  ellipse2d(0.088, 0.092, segs=24))
])

legs_trousers = ((_sleeve | add(_cuff)) | cut(_leg_cavity)) | ${finishGear(58, 1400)}
`;
}

// ============================================================================
// 9. MAIN-HAND WEAPONS (grip at origin, blade/barrel along -Y -> +Z glTF!)
// ============================================================================

function recipeSword(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Forged 1H Knight Broadsword — crisp fullered diamond blade, arched quillons, centered oval ribbed grip & faceted brass pommel
_blade = loft([
  (0.00, ${fulleredBladeSlice(0.030, 0.0095, 0.0090, 0.0038)}),
  (0.48, ${fulleredBladeSlice(0.025, 0.0082, 0.0072, 0.0032)}),
  (0.62, ${fulleredBladeSlice(0.022, 0.0074, 0.0052, 0.0000)}),
  (0.76, ${fulleredBladeSlice(0.015, 0.0054, 0.0032, 0.0000)}),
  (0.85, ${fulleredBladeSlice(0.002, 0.0012, 0.0005, 0.0000)})
]) | rot(90, 0, 0) | move(0, -0.105, 0) | mat("blade_steel", color=${p.metalBright}, metallic=0.95, roughness=0.14)

# Swept curved crossguard quillons with flared tips & beveled central diamond escutcheon
_guard_prof = [
  (-0.118, -0.032), (-0.072, -0.010), (0.0, -0.018),
  (0.072, -0.010),  (0.118, -0.032),  (0.124, -0.014),
  (0.076, 0.014),   (0.0, 0.020),     (-0.076, 0.014), (-0.124, -0.014)
] | fillet2d(0.006, segs=3)
_guard = extrude2d(_guard_prof, -0.016, 0.016, plane="xy") | bevel("top_rim", 0.004, segs=2) | bevel("bottom_rim", 0.004, segs=2) | move(0, -0.102, 0) | mat("brass", color=${p.accent}, metallic=0.90, roughness=0.20)
_escutcheon = box(0.044, 0.044, 0.036) | bevel("all", 0.005, segs=2) | rot(0, 0, 45) | move(0, -0.106, 0) | mat("brass", color=${p.accent}, metallic=0.90, roughness=0.20)

# High-res oval ribbed leather grip centered dead-center at origin (0,0,0) for closed fist!
_grip = revolve([
  (0.001, -0.095), (0.019, -0.095),
  (0.017, -0.068), (0.021, -0.056), (0.017, -0.044),
  (0.019, -0.016), (0.023, 0.000),  (0.019, 0.016),
  (0.017, 0.044),  (0.021, 0.056),  (0.017, 0.068),
  (0.019, 0.095),  (0.001, 0.095)
], segs=24) | scale(1.08, 0.90, 1.0) | rot(90, 0, 0) | mat("leather_grip", color=${p.leatherDark}, metallic=0.05, roughness=0.80)

# Smooth sculpted wheel/scent-stopper brass pommel + peen cap
_pommel = revolve([
  (0.001, 0.092), (0.024, 0.102),
  (0.035, 0.124), (0.024, 0.148),
  (0.008, 0.156), (0.001, 0.160)
], segs=20) | rot(-90, 0, 0) | mat("brass", color=${p.accent}, metallic=0.90, roughness=0.20)

weapon_sword = _blade | add(_guard) | add(_escutcheon) | add(_grip) | add(_pommel) | ${finishGear(58, 1500)}
`;
}

function recipeGreatsword(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Two-Handed Greatsword — high-res fullered diamond blade, parrying lugs, sweeping quillons & smooth pommel
_blade = loft([
  (0.00, ${fulleredBladeSlice(0.042, 0.0135, 0.0125, 0.0052)}),
  (0.72, ${fulleredBladeSlice(0.036, 0.0115, 0.0102, 0.0044)}),
  (0.96, ${fulleredBladeSlice(0.030, 0.0100, 0.0075, 0.0000)}),
  (1.14, ${fulleredBladeSlice(0.020, 0.0072, 0.0044, 0.0000)}),
  (1.26, ${fulleredBladeSlice(0.0025, 0.0016, 0.0008, 0.0000)})
]) | rot(90, 0, 0) | move(0, -0.145, 0) | mat("blade_steel", color=${p.metalBright}, metallic=0.95, roughness=0.14)

_lugs = box(0.122, 0.034, 0.018) | bevel("all", 0.005, segs=2) | move(0, -0.345, 0) | mat("steel", color=${p.metal}, metallic=0.90, roughness=0.20)

_guard_prof = [
  (-0.182, -0.048), (-0.098, -0.012), (0.0, -0.024),
  (0.098, -0.012),  (0.182, -0.048),  (0.188, -0.020),
  (0.102, 0.018),   (0.0, 0.024),     (-0.102, 0.018), (-0.188, -0.020)
] | fillet2d(0.008, segs=3)
_guard = extrude2d(_guard_prof, -0.020, 0.020, plane="xy") | bevel("top_rim", 0.005, segs=2) | bevel("bottom_rim", 0.005, segs=2) | move(0, -0.142, 0) | mat("brass", color=${p.accent}, metallic=0.90, roughness=0.20)
_escutcheon = box(0.056, 0.056, 0.044) | bevel("all", 0.006, segs=2) | rot(0, 0, 45) | move(0, -0.148, 0) | mat("brass", color=${p.accent}, metallic=0.90, roughness=0.20)

_grip = revolve([
  (0.001, -0.140), (0.021, -0.140),
  (0.018, -0.060), (0.023, 0.015),
  (0.018, 0.095),  (0.021, 0.165), (0.001, 0.165)
], segs=24) | scale(1.08, 0.90, 1.0) | rot(90, 0, 0) | mat("leather_grip", color=${p.leatherDark}, metallic=0.05, roughness=0.80)
_riser = torus(0.024, 0.0055, segs=20, rings=8) | rot(90, 0, 0) | move(0, 0.015, 0) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)

_pommel = revolve([
  (0.001, 0.160), (0.028, 0.172),
  (0.042, 0.204), (0.028, 0.236),
  (0.001, 0.252)
], segs=20) | rot(-90, 0, 0) | mat("brass", color=${p.accent}, metallic=0.90, roughness=0.20)

weapon_greatsword = _blade | add(_lugs) | add(_guard) | add(_escutcheon) | add(_grip) | add(_riser) | add(_pommel) | ${finishGear(58, 1800)}
`;
}

function recipeBattleAxe(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Bearded Double-Bit Battle Axe — high-res turned wood haft, crescent-notched beveled blades & top spear spike
_haft = cyl(0.021, 1.080, segs=20, axis=y) | move(0, -0.360, 0) | mat("wood", color=${p.wood}, metallic=0.04, roughness=0.78)
_grip_wrap = cyl(0.024, 0.240, segs=20, axis=y) | move(0, 0.020, 0) | mat("leather_dark", color=${p.leatherDark}, metallic=0.05, roughness=0.82)
_butt_cap = cone(0.025, 0.012, 0.055, segs=18) | rot(-90, 0, 0) | move(0, 0.200, 0) | mat("brass", color=${p.accent}, metallic=0.86, roughness=0.24)
_socket = box(0.068, 0.155, 0.062) | bevel("all", 0.010, segs=2) | move(0, -0.775, 0) | mat("steel_dark", color=${p.metalDark}, metallic=0.86, roughness=0.28)
_tip_spike = cone(0.024, 0.003, 0.135, segs=8) | rot(90, 0, 0) | move(0, -0.945, 0) | mat("steel_bright", color=${p.metalBright}, metallic=0.92, roughness=0.18)

_blade_prof = [
  (0.025, -0.045), (0.145, -0.095), (0.188, -0.145),
  (0.205, -0.065), (0.202, 0.045),  (0.176, 0.128),
  (0.118, 0.088),  (0.025, 0.042)
] | fillet2d(0.014, segs=4)
_blade_r = extrude2d(_blade_prof, -0.016, 0.016, plane="xy") | bevel("top_rim", 0.008, segs=2) | bevel("bottom_rim", 0.008, segs=2) | move(0, -0.775, 0) | mat("steel", color=${p.metal}, metallic=0.92, roughness=0.18)
_blade_l = _blade_r | mirror(x)
_collar = torus(0.026, 0.007, segs=20, rings=8) | rot(90, 0, 0) | move(0, -0.665, 0) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)

weapon_axe = _haft | add(_grip_wrap) | add(_butt_cap) | add(_socket) | add(_tip_spike) | add(_blade_r) | add(_blade_l) | add(_collar) | ${finishGear(58, 1900)}
`;
}

function recipeWarHammer(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# War Hammer — high-res iron-bound haft, beveled octagonal crushing face, armor-piercing fluke & top spike
_haft = cyl(0.022, 1.140, segs=20, axis=y) | move(0, -0.400, 0) | mat("wood", color=${p.wood}, metallic=0.04, roughness=0.78)
_wrap = cyl(0.025, 0.250, segs=20, axis=y) | move(0, 0.020, 0) | mat("leather_dark", color=${p.leatherDark}, metallic=0.05, roughness=0.82)
_pommel = sphere(0.028, segs=18, rings=12) | move(0, 0.180, 0) | mat("brass", color=${p.accent}, metallic=0.86, roughness=0.24)

_head_core = box(0.115, 0.128, 0.115) | bevel("all", 0.014, segs=2) | move(0, -0.860, 0) | mat("steel_dark", color=${p.metalDark}, metallic=0.86, roughness=0.28)
_hammer_face = cyl(0.068, 0.095, segs=12, axis=x) | move(0.098, -0.860, 0) | mat("steel", color=${p.metal}, metallic=0.90, roughness=0.20)
_face_rim = torus(0.064, 0.009, segs=24, rings=8) | rot(0, 90, 0) | move(0.132, -0.860, 0) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)

_beak = cone(0.042, 0.005, 0.145, segs=8) | rot(0, -90, 0) | move(-0.118, -0.860, 0) | mat("steel_bright", color=${p.metalBright}, metallic=0.92, roughness=0.18)
_top_spike = cone(0.026, 0.004, 0.130, segs=8) | rot(90, 0, 0) | move(0, -0.978, 0) | mat("steel_bright", color=${p.metalBright}, metallic=0.92, roughness=0.18)
_langet_f = box(0.016, 0.220, 0.056) | bevel("all", 0.003, segs=2) | move(0, -0.740, 0) | mat("brass", color=${p.accent}, metallic=0.86, roughness=0.24)

weapon_hammer = _haft | add(_wrap) | add(_pommel) | add(_head_core) | add(_hammer_face) | add(_face_rim) | add(_beak) | add(_top_spike) | add(_langet_f) | ${finishGear(58, 1800)}
`;
}

function recipeRifle(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Tactical Sci-Fi Pulse Rifle — high-res contoured receiver, shrouded barrel, optic & glowing energy rail
_receiver = box(0.062, 0.440, 0.105) | bevel("all", 0.010, segs=2) | move(0, -0.220, 0.045) | mat("composite", color=${p.slateDark}, metallic=0.68, roughness=0.30)
_shroud = box(0.056, 0.280, 0.088) | bevel("all", 0.010, segs=2) | move(0, -0.540, 0.048) | mat("slate_mid", color=${p.slateMid}, metallic=0.74, roughness=0.28)
_stock = box(0.048, 0.225, 0.102) | bevel("all", 0.010, segs=2) | move(0, 0.095, 0.026) | mat("composite", color=${p.slateDark}, metallic=0.58, roughness=0.38)
_barrel = cyl(0.016, 0.340, segs=20, axis=y) | move(0, -0.695, 0.056) | mat("titanium", color=${p.metal}, metallic=0.86, roughness=0.22)
_muzzle = cyl(0.022, 0.068, segs=18, axis=y) | move(0, -0.845, 0.056) | mat("slate_mid", color=${p.slateMid}, metallic=0.84, roughness=0.24)
_grip = box(0.038, 0.052, 0.125) | bevel("all", 0.008, segs=2) | rot(-16, 0, 0) | move(0, -0.025, -0.052) | mat("sole", color=${p.soleDark}, metallic=0.15, roughness=0.75)
_mag = box(0.038, 0.082, 0.168) | bevel("all", 0.007, segs=2) | rot(14, 0, 0) | move(0, -0.265, -0.072) | mat("slate_mid", color=${p.slateMid}, metallic=0.64, roughness=0.36)
_rail = box(0.032, 0.420, 0.018) | bevel("all", 0.003, segs=2) | move(0, -0.300, 0.104) | mat("titanium", color=${p.metal}, metallic=0.84, roughness=0.24)
_scope = cyl(0.024, 0.165, segs=20, axis=y) | move(0, -0.205, 0.136) | mat("composite", color=${p.slateDark}, metallic=0.76, roughness=0.26)
_lens = cyl(0.019, 0.016, segs=18, axis=y) | move(0, -0.285, 0.136) | mat("neon", color=${p.accent}, metallic=0.10, roughness=0.10, emissive=${p.accent})
_energy_strip = box(0.064, 0.185, 0.014) | move(0, -0.535, 0.068) | mat("neon", color=${p.accent}, metallic=0.10, roughness=0.10, emissive=${p.accent})

weapon_rifle = _receiver | add(_shroud) | add(_stock) | add(_barrel) | add(_muzzle) | add(_grip) | add(_mag) | add(_rail) | add(_scope) | add(_lens) | add(_energy_strip) | ${finishGear(58, 1800)}
`;
}

function recipeStaff(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Arcane Quarterstaff — high-res turned pole, brass ferrules, crescent cradle & glowing faceted crystal
_pole = cyl(0.019, 1.750, segs=20, axis=y) | move(0, -0.350, 0) | mat("wood", color=${p.wood}, metallic=0.05, roughness=0.74)
_ferrule_bot = cone(0.022, 0.010, 0.075, segs=18) | rot(-90, 0, 0) | move(0, 0.545, 0) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_ferrule_top = cyl(0.028, 0.075, segs=20, axis=y) | move(0, -1.210, 0) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_rings = [torus(0.023, 0.0055, segs=20, rings=8) | rot(90, 0, 0) | move(0, y, 0) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22) for y in [-0.15, 0.12, -1.05]]

_cradle_prof = [
  (-0.024, -1.205), (0.024, -1.205),
  (0.092, -1.265),  (0.104, -1.365),
  (0.068, -1.462),  (0.044, -1.452),
  (0.078, -1.362),  (0.064, -1.280),
  (0.0, -1.258),    (-0.064, -1.280),
  (-0.078, -1.362), (-0.044, -1.452),
  (-0.068, -1.462), (-0.104, -1.365),
  (-0.092, -1.265)
] | fillet2d(0.008, segs=3)
_cradle = extrude2d(_cradle_prof, -0.015, 0.015, plane="xy") | bevel("top_rim", 0.005, segs=2) | bevel("bottom_rim", 0.005, segs=2) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)

_seat = cyl(0.014, 0.085, segs=16, axis=y) | move(0, -1.275, 0) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_crystal = icosphere(0.056, subdiv=2) | scale(0.84, 1.32, 0.84) | move(0, -1.365, 0) | mat("arcane_orb", color=${p.accent}, metallic=0.15, roughness=0.10, emissive=${p.accent})

weapon_staff = _pole | add(_ferrule_bot) | add(_ferrule_top) | add(_rings) | add(_cradle) | add(_seat) | add(_crystal) | ${finishGear(58, 1900)}
`;
}

function recipeDagger(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Forged Stiletto Dagger — high-res fullered diamond blade, curved quillon guard, ribbed grip & teardrop pommel
_blade = loft([
  (0.00, ${fulleredBladeSlice(0.020, 0.0072, 0.0058, 0.0024)}),
  (0.20, ${fulleredBladeSlice(0.015, 0.0058, 0.0040, 0.0014)}),
  (0.28, ${fulleredBladeSlice(0.011, 0.0044, 0.0024, 0.0000)}),
  (0.36, ${fulleredBladeSlice(0.0018, 0.0012, 0.0005, 0.0000)})
]) | rot(90, 0, 0) | move(0, -0.085, 0) | mat("blade_steel", color=${p.metalBright}, metallic=0.95, roughness=0.14)

_guard_prof = [
  (-0.068, -0.022), (-0.036, -0.008), (0.0, -0.012),
  (0.036, -0.008),  (0.068, -0.022),  (0.072, -0.008),
  (0.038, 0.010),   (0.0, 0.014),     (-0.038, 0.010), (-0.072, -0.008)
] | fillet2d(0.004, segs=3)
_guard = extrude2d(_guard_prof, -0.013, 0.013, plane="xy") | bevel("top_rim", 0.003, segs=2) | bevel("bottom_rim", 0.003, segs=2) | move(0, -0.080, 0) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)

_grip = revolve([
  (0.001, -0.074), (0.015, -0.074),
  (0.013, -0.020), (0.016, 0.025),
  (0.014, 0.072),  (0.001, 0.072)
], segs=20) | rot(90, 0, 0) | mat("leather_dark", color=${p.leatherDark}, metallic=0.05, roughness=0.80)
_pommel = sphere(0.021, segs=16, rings=12) | scale(0.95, 1.25, 0.95) | move(0, 0.090, 0) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)

weapon_dagger = _blade | add(_guard) | add(_grip) | add(_pommel) | ${finishGear(58, 1500)}
`;
}

function recipeBow(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Elven / Ranger Recurve Longbow — high-res S-curved laminated wood limbs (z=-0.58..+0.58), leather grip, brass ferrules & horn nock tips
_upper_path = bezier([(0.0, -0.086, 0.0), (0.0, -0.106, 0.18), (0.0, -0.048, 0.42), (0.0, 0.082, 0.58)], segs=24)
_upper_limb = sweep(ellipse2d(0.015, 0.011, segs=16), _upper_path, scale_end=0.45, cap="round") | mat("bow_wood", color=${p.wood}, metallic=0.05, roughness=0.64)
_lower_limb = _upper_limb | mirror(z)

_grip = revolve([
  (0.001, -0.085), (0.017, -0.085),
  (0.019, -0.045), (0.021, 0.0),
  (0.019, 0.045),  (0.017, 0.085), (0.001, 0.085)
], segs=20) | move(0, -0.088, 0) | mat("leather_dark", color=${p.leatherDark}, metallic=0.05, roughness=0.80)

_ferrule_t = cyl(0.019, 0.022, segs=18) | move(0, -0.092, 0.088) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_ferrule_b = _ferrule_t | mirror(z)
_band_t = torus(0.015, 0.004, segs=18, rings=8) | rot(18, 0, 0) | move(0, -0.085, 0.255) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_band_b = _band_t | mirror(z)
_nock_t = cone(0.009, 0.004, 0.032, segs=14) | rot(-58, 0, 0) | move(0, 0.092, 0.588) | mat("horn", color=${p.furCream}, metallic=0.06, roughness=0.46)
_nock_b = _nock_t | mirror(z)

weapon_bow = _upper_limb | add(_lower_limb) | add(_grip) | add(_ferrule_t) | add(_ferrule_b) | add(_band_t) | add(_band_b) | add(_nock_t) | add(_nock_b) | ${finishGear(58, 1600)}
`;
}

// ============================================================================
// 10. OFF-HAND (shields face -Y -> +Z glTF!)
// ============================================================================

function recipeShield(opts) {
  const p = resolvePalette(opts);
  // Smooth 16-point 3D curved heater/kite shield perimeter following y = -0.020 + 0.048*(x/0.228)^2
  const rimPts = [
    [-0.214, 0.023, 0.282], [-0.110, -0.009, 0.285], [0.0, -0.020, 0.286], [0.110, -0.009, 0.285], [0.214, 0.023, 0.282],
    [0.228, 0.028, 0.165],  [0.226, 0.027, 0.055],   [0.212, 0.021, -0.025], [0.194, 0.015, -0.095],
    [0.158, 0.003, -0.160], [0.118, -0.004, -0.215], [0.062, -0.016, -0.268], [0.0, -0.020, -0.310],
    [-0.062, -0.016, -0.268], [-0.118, -0.004, -0.215], [-0.158, 0.003, -0.160], [-0.194, 0.015, -0.095],
    [-0.212, 0.021, -0.025], [-0.226, 0.027, 0.055], [-0.228, 0.028, 0.165]
  ];
  return `units("m")
# AAA Curved Medieval Kite / Heater Shield — smooth bowed plate, beveled swept steel rim, 28-seg dome boss, embossed cross & 12 smooth spherical rivets
_body = loft([
  (-0.310, ${curvedPlateArc(0.014, 0.002, -0.018, 0.022, 12)}),
  (-0.215, ${curvedPlateArc(0.118, 0.016, -0.018, 0.022, 12)}),
  (-0.095, ${curvedPlateArc(0.194, 0.035, -0.018, 0.022, 12)}),
  (0.055,  ${curvedPlateArc(0.226, 0.047, -0.018, 0.022, 12)}),
  (0.165,  ${curvedPlateArc(0.228, 0.048, -0.018, 0.022, 12)}),
  (0.285,  ${curvedPlateArc(0.214, 0.043, -0.018, 0.022, 12)})
]) | mat("shield_face", color=${p.primary}, metallic=0.25, roughness=0.46)

# Smooth beveled 3D swept steel rim border hugging the bowed perimeter
_rim_path = ${path3d(rimPts)}
_rim = sweep(rect2d(0.024, 0.032) | fillet2d(0.007, segs=3), _rim_path, closed=true) | mat("steel", color=${p.metal}, metallic=0.90, roughness=0.20)

# Raised embossed golden heraldic cross following the shield curvature
_cross_v = loft([
  (-0.285, rect2d(0.026, 0.016, at=(0, -0.022))),
  (-0.095, rect2d(0.038, 0.016, at=(0, -0.023))),
  (0.085,  rect2d(0.042, 0.016, at=(0, -0.023))),
  (0.268,  rect2d(0.046, 0.016, at=(0, -0.022)))
]) | mat("brass", color=${p.accent}, metallic=0.90, roughness=0.20)

_cross_h = loft([
  (0.064, ${curvedPlateArc(0.212, 0.042, -0.026, 0.014, 12)}),
  (0.106, ${curvedPlateArc(0.212, 0.042, -0.026, 0.014, 12)})
]) | mat("brass", color=${p.accent}, metallic=0.90, roughness=0.20)

# Smooth 28-segment hemispherical steel umbo dome boss + beveled brass boss ring
_boss = revolve([
  (0.001, 0.0),   (0.068, 0.0),
  (0.066, 0.014), (0.056, 0.030),
  (0.040, 0.044), (0.020, 0.053),
  (0.001, 0.056)
], segs=28) | rot(90, 0, 0) | move(0, -0.024, 0.085) | mat("steel_bright", color=${p.metalBright}, metallic=0.94, roughness=0.16)
_boss_ring = torus(0.068, 0.0085, segs=28, rings=10) | rot(90, 0, 0) | move(0, -0.026, 0.085) | mat("brass", color=${p.accent}, metallic=0.90, roughness=0.20)

# 12 crisp smooth spherical dome rivets seated cleanly along the curved perimeter (ZERO jagged pyramids!)
_rivets = [sphere(0.0085, segs=12, rings=8) | move(rx, ry, rz) | mat("brass", color=${p.accent}, metallic=0.90, roughness=0.20) for (rx, ry, rz) in [
  (-0.186, 0.006, 0.258), (-0.095, -0.016, 0.262), (0.095, -0.016, 0.262), (0.186, 0.006, 0.258),
  (-0.206, 0.014, 0.162), (0.206, 0.014, 0.162),
  (-0.204, 0.013, 0.020), (0.204, 0.013, 0.020),
  (-0.172, 0.003, -0.098), (0.172, 0.003, -0.098),
  (-0.104, -0.014, -0.205), (0.104, -0.014, -0.205)
]]

# Rear leather forearm enarme strap & hand grip bar
_grip_bar = cyl(0.014, 0.145, segs=14) | move(0, 0.052, 0.055) | mat("leather_dark", color=${p.leatherDark}, metallic=0.05, roughness=0.82)
_grip_top = box(0.026, 0.048, 0.022) | bevel("all", 0.003, segs=2) | move(0, 0.028, 0.120) | mat("steel_dark", color=${p.metalDark}, metallic=0.82, roughness=0.30)
_grip_bot = box(0.026, 0.048, 0.022) | bevel("all", 0.003, segs=2) | move(0, 0.028, -0.010) | mat("steel_dark", color=${p.metalDark}, metallic=0.82, roughness=0.30)
_arm_strap = pipe(0.058, 0.044, 0.024, segs=18) | scale(1.15, 0.65, 1.0) | move(-0.082, 0.044, 0.055) | mat("leather", color=${p.leather}, metallic=0.05, roughness=0.80)

offhand_shield = _body | add(_rim) | add(_cross_v) | add(_cross_h) | add(_boss) | add(_boss_ring) | add(_rivets) | add(_grip_bar) | add(_grip_top) | add(_grip_bot) | add(_arm_strap) | ${finishGear(58, 2200)}
`;
}

function recipeBuckler(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Parrying Round Buckler — high-res 32-seg revolved domed plate, rolled brass rim, 28-seg umbo boss & 8 smooth spherical rivets
_plate = revolve([
  (0.001, 0.022), (0.145, 0.014),
  (0.205, -0.004), (0.215, 0.010),
  (0.205, 0.026), (0.140, 0.038),
  (0.001, 0.046)
], segs=32) | rot(90, 0, 0) | mat("steel", color=${p.metal}, metallic=0.88, roughness=0.22)

_rim = torus(0.206, 0.014, segs=32, rings=10) | rot(90, 0, 0) | move(0, -0.008, 0) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_inner_ring = torus(0.135, 0.008, segs=28, rings=8) | rot(90, 0, 0) | move(0, -0.032, 0) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_boss = revolve([
  (0.001, 0.0),   (0.062, 0.0),
  (0.056, 0.018), (0.032, 0.046),
  (0.001, 0.062)
], segs=28) | rot(90, 0, 0) | move(0, -0.038, 0) | mat("steel_bright", color=${p.metalBright}, metallic=0.92, roughness=0.18)

_rivet = sphere(0.0085, segs=12, rings=8) | move(0, -0.022, 0) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_rivets = _rivet | radial(8, r=0.175, axis=y)
_handle = cyl(0.014, 0.135, segs=14) | move(0, 0.046, 0) | mat("leather_dark", color=${p.leatherDark}, metallic=0.05, roughness=0.80)

offhand_buckler = _plate | add(_rim) | add(_inner_ring) | add(_boss) | add(_rivets) | add(_handle) | ${finishGear(58, 1800)}
`;
}

function recipeSpellbook(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Arcane Spellbook Grimoire — beveled leather cover, parchment block, brass clasps & glowing sigil
_cover = box(0.215, 0.275, 0.056) | bevel("all", 0.008, segs=1) | mat("leather_cover", color=${p.primary}, metallic=0.08, roughness=0.68)
_pages = box(0.192, 0.252, 0.040) | bevel("all", 0.003, segs=1) | move(0.014, 0, 0) | mat("parchment", color=${p.parchment}, metallic=0.0, roughness=0.90)
_spine = cyl(0.030, 0.272, segs=14, axis=y) | move(-0.100, 0, 0) | mat("leather_dark", color=${p.primaryDark}, metallic=0.08, roughness=0.72)
_ribs = [torus(0.032, 0.006, segs=12, rings=5) | rot(90, 0, 0) | move(-0.100, y, 0) | mat("gold", color=${p.accent}, metallic=0.88, roughness=0.22) for y in [-0.092, -0.030, 0.030, 0.092]]

_clasp1 = box(0.024, 0.028, 0.060) | bevel("all", 0.004, segs=1) | move(0.104, -0.068, 0) | mat("gold", color=${p.accent}, metallic=0.88, roughness=0.22)
_clasp2 = box(0.024, 0.028, 0.060) | bevel("all", 0.004, segs=1) | move(0.104, 0.068, 0) | mat("gold", color=${p.accent}, metallic=0.88, roughness=0.22)

_sigil_ring = torus(0.058, 0.007, segs=20, rings=6) | move(0.008, 0, 0.030) | mat("gold", color=${p.accent}, metallic=0.90, roughness=0.20)
_sigil_gem = box(0.044, 0.044, 0.016) | bevel("all", 0.004, segs=1) | rot(0, 0, 45) | move(0.008, 0, 0.032) | mat("arcane", color=${p.accent}, metallic=0.15, roughness=0.12, emissive=${p.accent})

offhand_spellbook = _cover | add(_pages) | add(_spine) | add(_ribs) | add(_clasp1) | add(_clasp2) | add(_sigil_ring) | add(_sigil_gem) | ${finishGear(34, 750)}
`;
}

function recipeOffDagger(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Off-Hand Parrying Dagger (Main-Gauche) — slender fullered blade, wide guard & curved brass knuckle bow
_blade = loft([
  (0.00, ${fulleredBladeSlice(0.018, 0.0066, 0.0052, 0.0020)}),
  (0.20, ${fulleredBladeSlice(0.014, 0.0050, 0.0036, 0.0012)}),
  (0.28, ${fulleredBladeSlice(0.010, 0.0038, 0.0022, 0.0000)}),
  (0.35, ${fulleredBladeSlice(0.0018, 0.0012, 0.0005, 0.0000)})
]) | rot(90, 0, 0) | move(0, -0.075, 0) | mat("blade_steel", color=${p.metalBright}, metallic=0.95, roughness=0.14)

_guard = box(0.132, 0.022, 0.022) | bevel("all", 0.005, segs=1) | move(0, -0.072, 0) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_bow_path = bezier([(0.056, -0.068, 0.0), (0.078, -0.015, 0.0), (0.066, 0.055, 0.0), (0.014, 0.088, 0.0)], segs=12)
_bow = sweep(circle2d(0.007, segs=8), _bow_path, cap="round") | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)
_grip = cyl(0.014, 0.145, segs=12, axis=y) | mat("leather_dark", color=${p.leatherDark}, metallic=0.05, roughness=0.80)
_pommel = sphere(0.020, segs=10, rings=8) | move(0, 0.085, 0) | mat("brass", color=${p.accent}, metallic=0.88, roughness=0.22)

offhand_dagger = _blade | add(_guard) | add(_bow) | add(_grip) | add(_pommel) | ${finishGear(32, 600)}
`;
}

function recipeTorch(opts) {
  const p = resolvePalette(opts);
  return `units("m")
# Dungeon Brazier Torch — turned oak handle, iron cage basket & sculpted glowing flame
_handle = cone(0.014, 0.022, 0.360, segs=14) | move(0, 0, 0.020) | mat("wood", color=${p.wood}, metallic=0.04, roughness=0.80)
_collar = torus(0.025, 0.007, segs=14, rings=6) | move(0, 0, 0.195) | mat("iron", color=${p.slateDark}, metallic=0.82, roughness=0.36)
_basket = revolve([
  (0.024, 0.195), (0.048, 0.255),
  (0.056, 0.295), (0.046, 0.295),
  (0.038, 0.255), (0.018, 0.205),
  (0.024, 0.195)
], segs=16) | mat("iron", color=${p.slateDark}, metallic=0.82, roughness=0.36)

_flame = loft([
  (0.265, ellipse2d(0.042, 0.042, segs=14)),
  (0.320, ellipse2d(0.048, 0.044, at=(0.004, -0.004), segs=14)),
  (0.385, ellipse2d(0.024, 0.024, at=(-0.005, 0.005), segs=14)),
  (0.435, ellipse2d(0.004, 0.004, at=(0.003, -0.003), segs=14))
]) | mat("flame", color=(1.000, 0.560, 0.140), metallic=0.0, roughness=0.15, emissive=(1.000, 0.420, 0.050))

offhand_torch = _handle | add(_collar) | add(_basket) | add(_flame) | ${finishGear(42, 650)}
`;
}

// ============================================================================
// RECIPE MAP (53 total recipes across all 10 gear slots)
// ============================================================================

export const SCULTA_GEAR_RECIPES = {
  // Gloves (7: 4 vambraces + 3 sculpted armored hand fists)
  'gloves:leather_gloves': recipeLeatherGloves,
  'gloves:steel_gauntlets': recipeSteelGauntlets,
  'gloves:cyber_gloves': recipeCyberGloves,
  'gloves:mage_wraps': recipeMageWraps,
  'gloves:steel_gauntlets_hand': recipeSteelGauntletsHand,
  'gloves:leather_gloves_hand': recipeLeatherGlovesHand,
  'gloves:cyber_gloves_hand': recipeCyberGlovesHand,

  // Footwear (4)
  'footwear:boots': recipeBoots,
  'footwear:sabatons': recipeSabatons,
  'footwear:cyber_boots': recipeCyberBoots,
  'footwear:fur_boots': recipeFurBoots,

  // Headgear (6)
  'head:helm': recipeHelm,
  'head:horned_helm': recipeHornedHelm,
  'head:visor': recipeVisor,
  'head:wizard_hat': recipeWizardHat,
  'head:crown': recipeCrown,
  'head:hood': recipeHood,

  // Shoulders (4)
  'shoulders:steel_pauldrons': recipeSteelPauldrons,
  'shoulders:spiked_pauldrons': recipeSpikedPauldrons,
  'shoulders:leather_mantle': recipeLeatherMantle,
  'shoulders:cyber_pads': recipeCyberPads,

  // Torso (6)
  'torso:cuirass': recipeCuirass,
  'torso:exo_vest': recipeExoVest,
  'torso:chainmail': recipeChainmail,
  'torso:ranger_coat': recipeRangerCoat,
  'torso:tunic': recipeTunic,
  'torso:mage_robe': recipeMageRobe,

  // Back (5)
  'back:cape': recipeCape,
  'back:backpack': recipeBackpack,
  'back:quiver': recipeQuiver,
  'back:jetpack': recipeJetpack,
  'back:bedroll_pack': recipeBedrollPack,

  // Belt (3)
  'belt:utility_belt': recipeUtilityBelt,
  'belt:knight_belt': recipeKnightBelt,
  'belt:ammo_belt': recipeAmmoBelt,

  // Legs (5)
  'legs:plate_greaves': recipePlateGreaves,
  'legs:plate_cuisses': recipePlateCuisses,
  'legs:leather_leggings': recipeLeatherLeggings,
  'legs:cargo_pants': recipeCargoPants,
  'legs:trousers': recipeTrousers,

  // Main-Hand Weapons (8)
  'mainHand:sword': recipeSword,
  'mainHand:greatsword': recipeGreatsword,
  'mainHand:battle_axe': recipeBattleAxe,
  'mainHand:war_hammer': recipeWarHammer,
  'mainHand:rifle': recipeRifle,
  'mainHand:staff': recipeStaff,
  'mainHand:dagger': recipeDagger,
  'mainHand:bow': recipeBow,

  // Off-Hand (5)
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
    description: 'Hourglass gothic steel gauntlet with dorsal ridge, articulated wrist lame, gilded cuff & forged knuckle gadlings.',
    code: `${recipeSteelGauntlets({ primary: '#1d4ed8', accent: '#d97706', metal: '#cbd5e1', side: 'r' }).trim()}
showcase_gauntlet = gauntlet_steel | align_z0(0)
`
  },
  {
    id: 'armored_sabaton',
    name: 'Armored Sabaton Boot',
    category: 'Armor',
    description: 'Full closed-toe gothic armored boot with 5 curved overlapping vamp lames, malleolus bosses & ridged shin cuff.',
    code: `${recipeSabatons({ primary: '#1d4ed8', accent: '#d97706', metal: '#cbd5e1', side: 'r' }).trim()}
showcase_sabaton = boot_sabaton | align_z0(0)
`
  },
  {
    id: 'sallet_helm',
    name: 'Gothic Armet Helm',
    category: 'Armor',
    description: 'Hollow sculpted gothic armet with pointed bellows visor, recessed eye-slit & breath vents, chin bevor & dorsal comb.',
    code: `${recipeHelm({ primary: '#1d4ed8', accent: '#d97706', metal: '#cbd5e1' }).trim()}
showcase_helm = helm_knight | align_z0(0)
`
  },
  {
    id: 'broadsword',
    name: 'Forged Broadsword',
    category: 'Weapons',
    description: 'Standing exhibition broadsword with hollow-beveled fullered blade, swept quillons, diamond escutcheon & faceted pommel.',
    code: `units("m")
# Exhibition Broadsword — upright presentation orientation (grounded at z=0)
_blade = loft([
  (0.28, ${fulleredBladeSlice(0.032, 0.010, 0.0095, 0.0040)}),
  (0.78, ${fulleredBladeSlice(0.026, 0.0085, 0.0075, 0.0032)}),
  (0.94, ${fulleredBladeSlice(0.022, 0.0074, 0.0052, 0.0000)}),
  (1.08, ${fulleredBladeSlice(0.015, 0.0054, 0.0030, 0.0000)}),
  (1.18, ${fulleredBladeSlice(0.002, 0.0012, 0.0005, 0.0000)})
]) | mat("blade_steel", color=(0.860, 0.890, 0.940), metallic=0.95, roughness=0.14)

_guard_prof = [
  (-0.124, 0.032), (-0.072, 0.010), (0.0, 0.018),
  (0.072, 0.010),  (0.124, 0.032),  (0.128, 0.010),
  (0.076, -0.016), (0.0, -0.022),   (-0.076, -0.016), (-0.128, 0.010)
] | fillet2d(0.007, segs=2)
_guard = extrude2d(_guard_prof, -0.017, 0.017, plane="xz") | bevel("outer_rim", 0.004, segs=1) | move(0, 0, 0.275) | mat("brass", color=(0.851, 0.565, 0.110), metallic=0.90, roughness=0.20)
_escutcheon = box(0.044, 0.036, 0.044) | bevel("all", 0.005, segs=1) | rot(0, 45, 0) | move(0, 0, 0.278) | mat("brass", color=(0.851, 0.565, 0.110), metallic=0.90, roughness=0.20)

_grip = revolve([
  (0.001, 0.065), (0.019, 0.065),
  (0.016, 0.125), (0.021, 0.175),
  (0.016, 0.225), (0.019, 0.268), (0.001, 0.268)
], segs=18) | mat("leather", color=(0.245, 0.140, 0.080), metallic=0.05, roughness=0.80)

_rings = [torus(0.0195, 0.0038, segs=16, rings=5) | rot(10, 0, 0) | move(0, 0, z) | mat("brass", color=(0.851, 0.565, 0.110), metallic=0.88, roughness=0.22) for z in [0.115, 0.155, 0.195, 0.232]]
_pommel = revolve([
  (0.001, 0.000), (0.024, 0.014),
  (0.036, 0.038), (0.024, 0.060),
  (0.001, 0.068)
], segs=8) | mat("brass", color=(0.851, 0.565, 0.110), metallic=0.90, roughness=0.20)

showcase_broadsword = _blade | add(_guard) | add(_escutcheon) | add(_grip) | add(_rings) | add(_pommel) | align_z0(0) | smooth(angle=30) | ${FINISH_UV_AO}
`
  },
  {
    id: 'heater_shield',
    name: 'Heraldic Heater Shield',
    category: 'Armor',
    description: 'Curved concave medieval heater shield with swept riveted steel rim, golden cross & domed umbo boss.',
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
] | fillet2d(0.04, segs=3)

_arch_inner = [
  (-0.56, 0.06), (0.56, 0.06),
  (0.56, 1.48), (0.48, 1.76),
  (0.28, 1.96), (0.0, 2.04),
  (-0.28, 1.96), (-0.48, 1.76),
  (-0.56, 1.48)
] | fillet2d(0.03, segs=3)

_frame = extrude2d(_arch_outer, -0.18, 0.18, holes=[_arch_inner], plane="xz") | bevel("outer_rim", 0.025, segs=2) | mat("stone", color=(0.460, 0.455, 0.440), metallic=0.05, roughness=0.86)
_threshold = box(1.66, 0.42, 0.08) | bevel("top_rim", 0.015, segs=1) | move(0, 0, 0.04) | mat("stone_dark", color=(0.360, 0.355, 0.345), metallic=0.05, roughness=0.88)

_door = extrude2d(_arch_inner, -0.06, 0.06, plane="xz") | mat("oak", color=(0.345, 0.205, 0.110), metallic=0.04, roughness=0.78)
_planks = [box(0.018, 0.135, 1.72) | move(x, 0, 0.96) | mat("oak_seam", color=(0.210, 0.120, 0.065), metallic=0.04, roughness=0.86) for x in [-0.36, -0.18, 0.0, 0.18, 0.36]]

_hinge_b = box(0.96, 0.028, 0.095) | bevel("all", 0.008, segs=1) | move(-0.08, -0.068, 0.48) | mat("wrought_iron", color=(0.145, 0.160, 0.185), metallic=0.84, roughness=0.38)
_hinge_t = box(0.96, 0.028, 0.095) | bevel("all", 0.008, segs=1) | move(-0.08, -0.068, 1.42) | mat("wrought_iron", color=(0.145, 0.160, 0.185), metallic=0.84, roughness=0.38)
_studs = [sphere(0.018, segs=8, rings=5) | move(x, -0.082, z) | mat("iron_stud", color=(0.240, 0.260, 0.300), metallic=0.86, roughness=0.32) for x in [-0.42, -0.18, 0.08, 0.32] for z in [0.48, 1.42]]

_knocker_plate = cyl(0.072, 0.026, segs=16, axis=y) | move(0.32, -0.068, 0.98) | mat("brass", color=(0.820, 0.560, 0.160), metallic=0.88, roughness=0.24)
_knocker_ring = torus(0.068, 0.014, segs=18, rings=6) | rot(90, 0, 0) | move(0.32, -0.092, 0.91) | mat("brass", color=(0.820, 0.560, 0.160), metallic=0.88, roughness=0.24)

showcase_fortress_door = _frame | add(_threshold) | add(_door) | add(_planks) | add(_hinge_b) | add(_hinge_t) | add(_studs) | add(_knocker_plate) | add(_knocker_ring) | align_z0(0) | smooth(angle=34) | ${FINISH_UV_AO}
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
_lid = box(0.88, 0.58, 0.095) | bevel("all", 0.024, segs=1) | move(0, 0, 0.495) | mat("lid", color=(0.245, 0.295, 0.370), metallic=0.70, roughness=0.30)

_rib_f = [box(0.055, 0.028, 0.26) | bevel("all", 0.008, segs=1) | move(x, -0.282, 0.24) | mat("armor", color=(0.310, 0.365, 0.440), metallic=0.78, roughness=0.26) for x in [-0.24, -0.08, 0.08, 0.24]]
_rib_b = [box(0.055, 0.028, 0.26) | bevel("all", 0.008, segs=1) | move(x, 0.282, 0.24) | mat("armor", color=(0.310, 0.365, 0.440), metallic=0.78, roughness=0.26) for x in [-0.24, -0.08, 0.08, 0.24]]

_bumper = box(0.14, 0.14, 0.52) | bevel("all", 0.024, segs=1) | mat("bumper", color=(0.115, 0.135, 0.175), metallic=0.45, roughness=0.52)
_bumpers = [_bumper | move(sx * 0.39, sy * 0.24, 0.26) for sx in [-1, 1] for sy in [-1, 1]]

_latch = box(0.075, 0.036, 0.115) | bevel("all", 0.008, segs=1) | mat("accent", color=(0.880, 0.560, 0.080), metallic=0.84, roughness=0.25)
_latches = [_latch | move(x, -0.294, 0.44) for x in [-0.22, 0.22]]

_handle_r = torus(0.068, 0.014, segs=16, rings=6) | scale(0.75, 1.0, 0.65) | rot(0, 90, 0) | move(0.448, 0, 0.26) | mat("armor", color=(0.380, 0.435, 0.510), metallic=0.85, roughness=0.24)
_handle_l = _handle_r | mirror(x)

_beacon_ring = cyl(0.058, 0.028, segs=16) | move(0, 0, 0.548) | mat("bumper", color=(0.115, 0.135, 0.175), metallic=0.72, roughness=0.30)
_beacon = cyl(0.038, 0.034, segs=14) | move(0, 0, 0.554) | mat("neon", color=(0.140, 0.820, 0.960), metallic=0.10, roughness=0.10, emissive=(0.140, 0.820, 0.960))
_strip = box(0.32, 0.018, 0.024) | move(0, -0.292, 0.495) | mat("neon", color=(0.140, 0.820, 0.960), metallic=0.10, roughness=0.10, emissive=(0.140, 0.820, 0.960))

showcase_scifi_crate = _hull | add(_lid) | add(_rib_f) | add(_rib_b) | add(_bumpers) | add(_latches) | add(_handle_r) | add(_handle_l) | add(_beacon_ring) | add(_beacon) | add(_strip) | align_z0(0) | smooth(angle=32) | ${FINISH_UV_AO}
`
  }
];
