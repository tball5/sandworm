import * as THREE from 'three'

/** Cells across the wing, and vertices across each one */
const CELLS = 9
const CELL_STEPS = 4
/** The wing curves down toward its tips along a circle of this radius (m) */
const ARC_RADIUS = 6.2
const ARC_HALF = 0.39
const CHORD = 1.95
/** Wing section, nose to tail: [distance back 0..1, top (m), bottom (m)] */
const SECTION: readonly (readonly [number, number, number])[] = [
  [0, 0.24, 0.04],
  [0.06, 0.32, 0],
  [0.18, 0.37, -0.01],
  [0.4, 0.33, 0],
  [0.68, 0.19, 0.02],
  [1, 0.03, 0.02],
]

export interface Canopy {
  geometry: THREE.BufferGeometry
  /** Seams between the cells, as line segments */
  seams: THREE.BufferGeometry
  /** Where suspension lines meet the wing's underside, by side (-x first) */
  lineEnds: [THREE.Vector3[], THREE.Vector3[]]
}

/**
 * A rectangular ram-air parachute: a row of air-filled cells between two skins, open at
 * the nose, arched from tip to tip. Span along x, nose toward +z, origin under its middle.
 */
export function createCanopy(): Canopy {
  const point = (across: number, back: number, height: number, out = new THREE.Vector3()) => {
    const angle = across * ARC_HALF
    const r = ARC_RADIUS + height
    return out.set(Math.sin(angle) * r, Math.cos(angle) * r - ARC_RADIUS, (0.5 - back) * CHORD)
  }
  const position: number[] = []
  const color: number[] = []
  const index: number[] = []
  const columns = CELLS * CELL_STEPS
  const rust = new THREE.Color('#c98a58')
  const sand = new THREE.Color('#e2bd8a')
  const inside = new THREE.Color('#2a1a10')
  const v = new THREE.Vector3()

  /** Grid of `rows` strips across the span; `at` gives [back, height] for a row */
  const skin = (rows: number, at: (row: number, billow: number) => [number, number], tint: (cell: number) => THREE.Color, flip: boolean) => {
    for (let cell = 0; cell < CELLS; cell++) {
      const start = position.length / 3
      const c = tint(cell)
      for (let s = 0; s <= CELL_STEPS; s++) {
        const f = s / CELL_STEPS
        const across = ((cell * CELL_STEPS + s) / columns) * 2 - 1
        for (let r = 0; r < rows; r++) {
          const [back, height] = at(r, Math.sin(Math.PI * f))
          point(across, back, height, v)
          position.push(v.x, v.y, v.z)
          color.push(c.r, c.g, c.b)
          if (s < CELL_STEPS && r < rows - 1) {
            const a = start + s * rows + r
            const b = a + rows
            if (flip) index.push(a, a + 1, b, a + 1, b + 1, b)
            else index.push(a, b, a + 1, a + 1, b, b + 1)
          }
        }
      }
    }
  }
  const stripe = (cell: number) => (cell % 2 ? sand : rust)
  // Air pressure bulges each cell between its seams, less toward the tail
  skin(SECTION.length, (r, billow) => [SECTION[r][0], SECTION[r][1] + billow * 0.09 * (1 - SECTION[r][0] * 0.8)], stripe, true)
  skin(SECTION.length, (r, billow) => [SECTION[r][0], SECTION[r][2] - billow * 0.04 * (1 - SECTION[r][0] * 0.8)], stripe, false)
  // The dark mouths of the cells, just inside the nose
  skin(2, (r, billow) => [0.035, r ? SECTION[0][1] + billow * 0.07 : SECTION[0][2]], () => inside, false)
  // Closed tips
  for (const side of [-1, 1]) {
    const start = position.length / 3
    for (const [back, top, bottom] of SECTION) {
      for (const h of [top, bottom]) {
        point(side, back, h, v)
        position.push(v.x, v.y, v.z)
        color.push(rust.r, rust.g, rust.b)
      }
    }
    for (let r = 0; r < SECTION.length - 1; r++) {
      const a = start + r * 2
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3))
  geometry.setIndex(index)
  geometry.computeVertexNormals()

  const seam: number[] = []
  for (let cell = 0; cell <= CELLS; cell++) {
    const across = (cell / CELLS) * 2 - 1
    for (let r = 0; r < SECTION.length - 1; r++) {
      for (const k of [1, 2]) {
        const lift = k === 1 ? 0.008 : -0.008
        for (const s of [r, r + 1]) {
          point(across, SECTION[s][0], SECTION[s][k] + lift, v)
          seam.push(v.x, v.y, v.z)
        }
      }
    }
  }
  const seams = new THREE.BufferGeometry()
  seams.setAttribute('position', new THREE.Float32BufferAttribute(seam, 3))

  const ends = (side: number) => {
    const out: THREE.Vector3[] = []
    for (const cell of [1, 3, 5, 7, 9]) {
      const across = (side * cell) / CELLS
      out.push(point(across, 0.08, 0), point(across, 0.7, 0.02))
    }
    return out
  }
  return { geometry, seams, lineEnds: [ends(-1), ends(1)] }
}
