import * as THREE from 'three'

export interface WakePoint {
  x: number
  z: number
  radius: number
  intensity: number // positive = bow heave, negative = trailing collapsed trench
}

export interface BreachCrater {
  x: number
  z: number
  dirX: number
  dirZ: number
  length: number
  radius: number
  depth: number
}

export interface PumpRipple {
  x: number
  z: number
  radius: number
  strength: number
}

export interface FunnelDeform {
  x: number
  z: number
  radius: number
  depth: number
  swirlPhase: number
}

export const MAX_WAKE_POINTS = 10
export const MAX_RIPPLES = 4
export const MAX_CRATERS = 3

/** Wrap an angle into -PI..PI. */
export function wrapAngle(a: number): number {
  a = (a + Math.PI) % (Math.PI * 2)
  if (a < 0) a += Math.PI * 2
  return a - Math.PI
}

/**
 * Signed horizontal bearing (radians, -PI..PI) from a viewer looking along camera yaw
 * to a world offset (dx, dz). Camera forward is (-sin(yaw), -cos(yaw)) and right is
 * (cos(yaw), -sin(yaw)), so positive angles are to the viewer's RIGHT.
 */
export function computeRelativeBearingRad(dx: number, dz: number, cameraYaw: number): number {
  const sinY = Math.sin(cameraYaw)
  const cosY = Math.cos(cameraYaw)
  const forwardDot = -dx * sinY - dz * cosY
  const rightDot = dx * cosY - dz * sinY
  return Math.atan2(rightDot, forwardDot)
}

export interface DynamicTerrainState {
  wakePoints: WakePoint[]
  ripples: PumpRipple[]
  craters: BreachCrater[]
  funnel: FunnelDeform
}

export function createDynamicTerrainState(): DynamicTerrainState {
  const wakePoints: WakePoint[] = []
  for (let i = 0; i < MAX_WAKE_POINTS; i++) {
    wakePoints.push({ x: 0, z: 0, radius: 1, intensity: 0 })
  }
  const ripples: PumpRipple[] = []
  for (let i = 0; i < MAX_RIPPLES; i++) {
    ripples.push({ x: 0, z: 0, radius: 0, strength: 0 })
  }
  const craters: BreachCrater[] = []
  for (let i = 0; i < MAX_CRATERS; i++) {
    craters.push({ x: 0, z: 0, dirX: 1, dirZ: 0, length: 1, radius: 1, depth: 0 })
  }
  return {
    wakePoints,
    ripples,
    craters,
    funnel: { x: 0, z: 0, radius: 1, depth: 0, swirlPhase: 0 },
  }
}

function fract(x: number): number {
  return x - Math.floor(x)
}

function clamp(x: number, min: number, max: number): number {
  return x < min ? min : x > max ? max : x
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1)
  return t * t * (3 - 2 * t)
}

/**
 * Asymmetric wind-carved dune wave:
 * - Long sweeping windward slope (0..crestPos)
 * - Razor-sharp crest at crestPos
 * - Steep leeward slip face (crestPos..1)
 * - Smooth U-shaped trough at 0/1
 */
function asymmetricDuneWave(phase: number, crestPos: number): number {
  const t = fract(phase)
  if (t < crestPos) {
    const s = t / crestPos
    return Math.pow(s, 1.48)
  } else {
    const s = (1.0 - t) / (1.0 - crestPos)
    return Math.pow(s, 1.32)
  }
}

/**
 * Base procedural desert heightfield (must stay identical to GLSL baseDuneHeight).
 */
export function sampleBaseDuneHeight(x: number, z: number): number {
  // Align primary coordinate along prevailing wind (0.86, 0.51)
  const wU = x * 0.86 + z * 0.51
  const wV = -x * 0.51 + z * 0.86

  // Organic meandering ridge warp (creates realistic curved barchan & star dune spines)
  const warp1 =
    Math.sin(wV * 0.0065 + Math.cos(wU * 0.0042) * 1.35) * 0.34 +
    Math.cos(wV * 0.0135 - wU * 0.0031) * 0.14
  const megaPhase = wU * 0.0044 + warp1
  const megaAmpMod = 0.72 + 0.28 * Math.sin(wV * 0.0037 + 0.9) * Math.cos(wU * 0.0023)
  const mega = asymmetricDuneWave(megaPhase, 0.73) * 27.5 * megaAmpMod

  // Primary sharp wind-carved ridges (slightly cross-angled for dramatic interlocking crests)
  const u2 = x * 0.79 + z * 0.61
  const v2 = -x * 0.61 + z * 0.79
  const warp2 =
    Math.sin(v2 * 0.0145 + Math.sin(u2 * 0.0085) * 1.1) * 0.36 +
    Math.cos(v2 * 0.026 + u2 * 0.005) * 0.12
  const primaryPhase = u2 * 0.0108 + warp2
  const primary = asymmetricDuneWave(primaryPhase, 0.74) * 10.2

  // Secondary wind-sculpted ridges & local dunes
  const u3 = x * 0.92 + z * 0.39
  const v3 = -x * 0.39 + z * 0.92
  const warp3 = Math.sin(v3 * 0.031 + u3 * 0.014) * 0.28
  const secondary = asymmetricDuneWave(u3 * 0.0235 + warp3, 0.72) * 2.65

  // Broad erg swell so distant vistas rise & dip monumentally
  const macro =
    Math.sin(x * 0.0019 + 0.4) * Math.cos(z * 0.0021 - 0.7) * 9.5 +
    Math.sin((x + z) * 0.0011) * 5.0

  return mega + primary + secondary + macro - 14.0
}

/**
 * Dynamic deformation delta from worm wake, draining funnel, craters, and pump ripples.
 * Matches GLSL dynamicDisplacement() identically.
 */
export function sampleDynamicDisplacement(
  x: number,
  z: number,
  state?: DynamicTerrainState
): number {
  if (!state) return 0
  let dy = 0

  // 1. Subterranean worm wake & trailing buckled trench
  for (let i = 0; i < state.wakePoints.length; i++) {
    const wp = state.wakePoints[i]
    if (Math.abs(wp.intensity) < 0.001) continue
    const dx = x - wp.x
    const dz = z - wp.z
    const distSq = dx * dx + dz * dz
    const maxR = wp.radius * 2.2
    if (distSq > maxR * maxR) continue

    const rNorm = Math.sqrt(distSq) / wp.radius
    if (wp.intensity > 0) {
      // Surging subterranean bow swell: massive central dome with subtle buckling shoulder
      const dome = Math.exp(-rNorm * rNorm * 1.45)
      const rim = Math.exp(-Math.pow(rNorm - 1.15, 2.0) * 3.5) * 0.22
      dy += (dome - rim * 0.35) * wp.intensity
    } else {
      // Collapsed trailing trench: deep center furrow with displaced side berms
      const mag = -wp.intensity
      const trench = -Math.exp(-rNorm * rNorm * 2.1) * 0.95
      const berm = Math.exp(-Math.pow(rNorm - 1.05, 2.0) * 3.8) * 0.48
      dy += (trench + berm) * mag
    }
  }

  // 2. Draining sand funnel around active sand pump
  const fn = state.funnel
  if (fn.depth > 0.01 && fn.radius > 0.5) {
    const dx = x - fn.x
    const dz = z - fn.z
    const d = Math.sqrt(dx * dx + dz * dz)
    if (d < fn.radius * 1.65) {
      const t = clamp(1.0 - d / fn.radius, 0, 1)
      const cone = Math.pow(t, 1.55)
      // Subtle raised rim outside funnel lip
      const lip = Math.exp(-Math.pow(d / fn.radius - 1.02, 2.0) * 14.0) * 0.14
      dy += (-cone + lip) * fn.depth
    }
  }

  // 3. Breach eruption & impact slam trenches
  for (let i = 0; i < state.craters.length; i++) {
    const c = state.craters[i]
    if (c.depth < 0.01) continue
    const relX = x - c.x
    const relZ = z - c.z
    // Project onto trench axis segment [-length*0.5, +length*0.5]
    const proj = clamp(relX * c.dirX + relZ * c.dirZ, -c.length * 0.5, c.length * 0.5)
    const closestX = c.x + c.dirX * proj
    const closestZ = c.z + c.dirZ * proj
    const dx = x - closestX
    const dz = z - closestZ
    const d = Math.sqrt(dx * dx + dz * dz)
    if (d < c.radius * 2.1) {
      const rNorm = d / c.radius
      const pit = -Math.exp(-rNorm * rNorm * 1.8)
      const rim = Math.exp(-Math.pow(rNorm - 1.15, 2.0) * 3.2) * 0.55
      dy += (pit + rim) * c.depth
    }
  }

  // 4. Concentric seismic ripples from pump strikes
  for (let i = 0; i < state.ripples.length; i++) {
    const rp = state.ripples[i]
    if (rp.strength < 0.005) continue
    const dx = x - rp.x
    const dz = z - rp.z
    const d = Math.sqrt(dx * dx + dz * dz)
    const delta = d - rp.radius
    if (Math.abs(delta) < 6.5) {
      const env = Math.exp(-delta * delta * 0.18)
      const wave = Math.sin(delta * 2.2)
      const fade = smoothstep(55.0, 2.0, rp.radius)
      dy += env * wave * rp.strength * 0.28 * fade
    }
  }

  return dy
}

export function sampleDuneHeight(
  x: number,
  z: number,
  state?: DynamicTerrainState
): number {
  return sampleBaseDuneHeight(x, z) + sampleDynamicDisplacement(x, z, state)
}

/**
 * The drawn dune mesh: a square grid stretched outward from an anchor that follows
 * the player in snapped steps. Shared with the terrain shader.
 */
export const TERRAIN_GRID = {
  /** Grid segments per side at full quality (phones use fewer; see quality.ts) */
  segments: 236,
  /** stretch(g) = g * (near + far * |g|^power), g in -1..1 */
  near: 145,
  far: 1405,
  power: 2.65,
  /** The anchor follows the player in steps this size (m) */
  snap: 1.25,
} as const

export function terrainAnchor(v: number): number {
  return Math.round(v / TERRAIN_GRID.snap) * TERRAIN_GRID.snap
}

const stretchGrid = (g: number) => g * (TERRAIN_GRID.near + TERRAIN_GRID.far * Math.pow(Math.abs(g), TERRAIN_GRID.power))

/** Grid coordinate g whose stretched offset is `offset` (Newton's method; stretch is monotonic) */
const unstretchGrid = (offset: number) => {
  let g = offset / TERRAIN_GRID.near
  for (let k = 0; k < 6; k++) {
    const a = Math.abs(g)
    const f = stretchGrid(g) - offset
    const df = TERRAIN_GRID.near + TERRAIN_GRID.far * (TERRAIN_GRID.power + 1) * Math.pow(a, TERRAIN_GRID.power)
    g -= f / df
  }
  return g
}

/**
 * Height of the sand as it is actually drawn: the mesh is flat between its vertices
 * (about 1.2 m apart near the player), so on curved crests it sits a little below the
 * exact dune height. Standing things on this keeps feet on the visible sand.
 */
export function sampleRenderedDuneHeight(
  x: number,
  z: number,
  anchorX: number,
  anchorZ: number,
  state?: DynamicTerrainState,
  segments: number = TERRAIN_GRID.segments
): number {
  const gx = unstretchGrid(x - anchorX)
  const gz = unstretchGrid(z - anchorZ)
  if (Math.abs(gx) >= 1 || Math.abs(gz) >= 1) return sampleDuneHeight(x, z, state)
  const step = 2 / segments
  const fx0 = (gx + 1) / step
  const fz0 = (gz + 1) / step
  const ix = Math.floor(fx0)
  const iz = Math.floor(fz0)
  const fx = fx0 - ix
  const fz = fz0 - iz
  const vx0 = anchorX + stretchGrid(ix * step - 1)
  const vx1 = anchorX + stretchGrid((ix + 1) * step - 1)
  const vz0 = anchorZ + stretchGrid(iz * step - 1)
  const vz1 = anchorZ + stretchGrid((iz + 1) * step - 1)
  // Each grid square is two triangles split along its (0,1)-(1,0) diagonal (three.js PlaneGeometry)
  const h01 = sampleDuneHeight(vx0, vz1, state)
  const h10 = sampleDuneHeight(vx1, vz0, state)
  if (fx + fz <= 1) {
    const h00 = sampleDuneHeight(vx0, vz0, state)
    return h00 + fx * (h10 - h00) + fz * (h01 - h00)
  }
  const h11 = sampleDuneHeight(vx1, vz1, state)
  return h11 + (1 - fx) * (h01 - h11) + (1 - fz) * (h10 - h11)
}

const _normalOut = new THREE.Vector3()

/**
 * Computes terrain surface normal via central finite differences.
 */
export function sampleDuneNormal(
  x: number,
  z: number,
  state?: DynamicTerrainState,
  target: THREE.Vector3 = _normalOut
): THREE.Vector3 {
  const eps = 0.65
  const hL = sampleDuneHeight(x - eps, z, state)
  const hR = sampleDuneHeight(x + eps, z, state)
  const hD = sampleDuneHeight(x, z - eps, state)
  const hU = sampleDuneHeight(x, z + eps, state)
  return target.set(hL - hR, 2.0 * eps, hD - hU).normalize()
}

/**
 * Measures how close a world point is to a sharp wind-carved dune crest (0..1)
 * Used to spawn blowing crest-peeling sand ribbons along real dune ridges.
 */
export function sampleCrestFactor(x: number, z: number): number {
  const step = 2.8
  const hC = sampleBaseDuneHeight(x, z)
  const hN = sampleBaseDuneHeight(x, z - step)
  const hS = sampleBaseDuneHeight(x, z + step)
  const hE = sampleBaseDuneHeight(x + step, z)
  const hW = sampleBaseDuneHeight(x - step, z)
  const laplacian = hC * 4.0 - (hN + hS + hE + hW)
  return clamp(laplacian * 0.55, 0, 1)
}

/**
 * GLSL snippet shared with the desert terrain vertex & fragment shaders.
 * Kept bit-for-bit aligned with TypeScript sampleBaseDuneHeight & sampleDynamicDisplacement.
 */
export const DUNE_MATH_GLSL = /* glsl */ `
float asymmetricDuneWave(float phase, float crestPos) {
  float t = fract(phase);
  if (t < crestPos) {
    float s = t / crestPos;
    return pow(max(s, 0.0001), 1.48);
  } else {
    float s = (1.0 - t) / (1.0 - crestPos);
    return pow(max(s, 0.0001), 1.32);
  }
}

float baseDuneHeight(vec2 p) {
  float wU = p.x * 0.86 + p.y * 0.51;
  float wV = -p.x * 0.51 + p.y * 0.86;

  float warp1 = sin(wV * 0.0065 + cos(wU * 0.0042) * 1.35) * 0.34
              + cos(wV * 0.0135 - wU * 0.0031) * 0.14;
  float megaPhase = wU * 0.0044 + warp1;
  float megaAmpMod = 0.72 + 0.28 * sin(wV * 0.0037 + 0.9) * cos(wU * 0.0023);
  float mega = asymmetricDuneWave(megaPhase, 0.73) * 27.5 * megaAmpMod;

  float u2 = p.x * 0.79 + p.y * 0.61;
  float v2 = -p.x * 0.61 + p.y * 0.79;
  float warp2 = sin(v2 * 0.0145 + sin(u2 * 0.0085) * 1.1) * 0.36
              + cos(v2 * 0.026 + u2 * 0.005) * 0.12;
  float primaryPhase = u2 * 0.0108 + warp2;
  float primary = asymmetricDuneWave(primaryPhase, 0.74) * 10.2;

  float u3 = p.x * 0.92 + p.y * 0.39;
  float v3 = -p.x * 0.39 + p.y * 0.92;
  float warp3 = sin(v3 * 0.031 + u3 * 0.014) * 0.28;
  float secondary = asymmetricDuneWave(u3 * 0.0235 + warp3, 0.72) * 2.65;

  float macro = sin(p.x * 0.0019 + 0.4) * cos(p.y * 0.0021 - 0.7) * 9.5
              + sin((p.x + p.y) * 0.0011) * 5.0;

  return mega + primary + secondary + macro - 14.0;
}
`
