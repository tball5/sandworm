import * as THREE from 'three'

const ANGLES = 180
const SLICES = 64
/** Slices span this much of the ring's own length axis (rings overlap their neighbours) */
const Z_MIN = -0.62
const Z_MAX = 0.62
/** Before the model loads: clears the built-in shapes' ridge plates */
const FALLBACK_RADIUS = 1.18

/** Outer surface of one body ring: radius by angle and position along it, in unit-ring space. */
export interface RingProfile {
  radiusAt: (angle: number, z: number) => number
}

export const fallbackProfile: RingProfile = {
  radiusAt: (_angle, z) => (z < Z_MIN || z > Z_MAX ? 0 : FALLBACK_RADIUS),
}

/**
 * Measures a ring's outer surface from its mesh, so things can stand on exactly what is
 * drawn: ridges, plates, flanges and all.
 */
export function measureRing(geometry: THREE.BufferGeometry): RingProfile {
  const radius = new Float32Array(ANGLES * SLICES)
  const pos = geometry.getAttribute('position')
  const index = geometry.index
  const corners = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]
  const p = new THREE.Vector3()
  const count = index ? index.count : pos.count
  const STEPS = 6
  for (let t = 0; t < count; t += 3) {
    for (let k = 0; k < 3; k++) corners[k].fromBufferAttribute(pos, index ? index.getX(t + k) : t + k)
    // Scatter points over the triangle, finer than the table's cells
    for (let a = 0; a <= STEPS; a++) {
      for (let b = 0; b <= STEPS - a; b++) {
        const u = a / STEPS
        const v = b / STEPS
        p.set(0, 0, 0)
          .addScaledVector(corners[0], 1 - u - v)
          .addScaledVector(corners[1], u)
          .addScaledVector(corners[2], v)
        const s = Math.floor(((p.z - Z_MIN) / (Z_MAX - Z_MIN)) * SLICES)
        if (s < 0 || s >= SLICES) continue
        const turn = Math.atan2(p.y, p.x) / (Math.PI * 2)
        const cell = (Math.floor((turn + 1) * ANGLES) % ANGLES) * SLICES + s
        radius[cell] = Math.max(radius[cell], Math.hypot(p.x, p.y))
      }
    }
  }
  // Widen every ridge by a cell each way: blending between cells must never dip below a
  // narrow keel, or whoever stands there sinks into it
  const solid = new Float32Array(radius.length)
  for (let a = 0; a < ANGLES; a++) {
    for (let s = 0; s < SLICES; s++) {
      for (let da = -1; da <= 1; da++) {
        for (let ds = -1; ds <= 1; ds++) {
          const cell = ((a + da + ANGLES) % ANGLES) * SLICES + Math.max(0, Math.min(SLICES - 1, s + ds))
          solid[a * SLICES + s] = Math.max(solid[a * SLICES + s], radius[cell])
        }
      }
    }
  }
  const at = (a: number, s: number) =>
    solid[(((a % ANGLES) + ANGLES) % ANGLES) * SLICES + Math.max(0, Math.min(SLICES - 1, s))]
  return {
    radiusAt(angle, z) {
      if (z < Z_MIN || z > Z_MAX) return 0
      const fa = (angle / (Math.PI * 2)) * ANGLES - 0.5
      const fs = ((z - Z_MIN) / (Z_MAX - Z_MIN)) * SLICES - 0.5
      const a = Math.floor(fa)
      const s = Math.floor(fs)
      const ta = fa - a
      const ts = fs - s
      return (
        (at(a, s) * (1 - ts) + at(a, s + 1) * ts) * (1 - ta) + (at(a + 1, s) * (1 - ts) + at(a + 1, s + 1) * ts) * ta
      )
    },
  }
}

export interface BackRing {
  /** Rigid world transform; +Z runs along the body */
  matrix: THREE.Matrix4
  radius: number
  /** Length of one ring (m) */
  length: number
  /** How far this ring's armour is turned about the body */
  roll: number
}

/** World height of the top of a ring at (x, z), or -Infinity where that ring isn't. */
export function ringTopAt(ring: BackRing, profile: RingProfile, x: number, z: number): number {
  const m = ring.matrix.elements
  const dx = x - m[12]
  const dz = z - m[14]
  // Walk straight up or down to the armour: the surface is close to round, so this
  // settles in a few steps
  let dy = ring.radius * 1.1
  for (let i = 0; i < 6; i++) {
    const lx = dx * m[0] + dy * m[1] + dz * m[2]
    const ly = dx * m[4] + dy * m[5] + dz * m[6]
    const lz = (dx * m[8] + dy * m[9] + dz * m[10]) / ring.length
    const surface = profile.radiusAt(Math.atan2(ly, lx) - ring.roll, lz) * ring.radius
    if (surface <= 0) return -Infinity
    const r = Math.hypot(lx, ly) || 1e-4
    const climb = (lx * m[1] + ly * m[5]) / r
    if (climb < 0.35) return -Infinity // the flank, not the back
    const step = (surface - r) / climb
    dy += step
    if (Math.abs(step) < 0.002) break
  }
  return m[13] + dy
}
