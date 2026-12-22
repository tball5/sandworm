import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import {
  type DynamicTerrainState,
  sampleBaseDuneHeight,
  sampleDuneHeight,
  sampleDuneNormal,
  sampleRenderedDuneHeight,
  terrainAnchor,
} from './duneMath'
import { createRockMaterials } from './rockMaterial'

/**
 * Rock outposts: flat-topped mesas scattered over the endless desert, one per grid
 * cell. Rock is silent (footsteps can't be heard) and the worm can't reach you there.
 * Placement is deterministic, so the same outposts appear every visit.
 */
export interface Outpost {
  id: string
  x: number
  z: number
  /** Radius of the flat top */
  radius: number
  /** Width of the sloped rim from the top down to the sand */
  rampWidth: number
  /** World height of the flat top */
  top: number
  seed: number
}

export const OUTPOST_CELL = 820

const cache = new Map<string, Outpost>()

/** Deterministic 0..1 hash of two integers and a salt. */
function hash(ix: number, iz: number, salt: number): number {
  let h = (ix * 374761393 + iz * 668265263 + salt * 2147483647) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h ^= h >>> 16
  return (h >>> 0) / 4294967296
}

/** The outpost in grid cell (ix, iz). Cell (0, 0) holds the starting outpost at the origin. */
export function outpostForCell(ix: number, iz: number): Outpost {
  const id = `${ix},${iz}`
  const cached = cache.get(id)
  if (cached) return cached

  const isStart = ix === 0 && iz === 0
  const x = isStart ? 0 : (ix + 0.5 + (hash(ix, iz, 1) - 0.5) * 0.6) * OUTPOST_CELL
  const z = isStart ? 0 : (iz + 0.5 + (hash(ix, iz, 2) - 0.5) * 0.6) * OUTPOST_CELL
  const radius = isStart ? 18 : 13 + hash(ix, iz, 3) * 10
  const rampWidth = 9
  const height = isStart ? 6 : 5 + hash(ix, iz, 4) * 4

  // Sit the top above the highest sand under the outpost
  let highest = -Infinity
  for (let k = 0; k < 12; k++) {
    const ang = (k / 12) * Math.PI * 2
    const r = k === 0 ? 0 : radius + rampWidth * 0.5
    highest = Math.max(highest, sampleBaseDuneHeight(x + Math.cos(ang) * r, z + Math.sin(ang) * r))
  }

  const outpost: Outpost = { id, x, z, radius, rampWidth, top: highest + height, seed: hash(ix, iz, 5) }
  if (cache.size > 4000) cache.clear()
  cache.set(id, outpost)
  return outpost
}

/** All outposts whose center lies within `range` of (x, z). */
export function outpostsNear(x: number, z: number, range: number, out: Outpost[] = []): Outpost[] {
  out.length = 0
  const minX = Math.floor((x - range) / OUTPOST_CELL)
  const maxX = Math.floor((x + range) / OUTPOST_CELL)
  const minZ = Math.floor((z - range) / OUTPOST_CELL)
  const maxZ = Math.floor((z + range) / OUTPOST_CELL)
  for (let ix = minX; ix <= maxX; ix++) {
    for (let iz = minZ; iz <= maxZ; iz++) {
      const o = outpostForCell(ix, iz)
      if (Math.hypot(o.x - x, o.z - z) <= range) out.push(o)
    }
  }
  return out
}

const _near: Outpost[] = []

/** Closest outpost to (x, z). */
export function nearestOutpost(x: number, z: number): Outpost {
  outpostsNear(x, z, OUTPOST_CELL * 1.6, _near)
  let best = _near[0]
  let bestD = Infinity
  for (const o of _near) {
    const d = Math.hypot(o.x - x, o.z - z)
    if (d < bestD) {
      bestD = d
      best = o
    }
  }
  return best ?? outpostForCell(Math.floor(x / OUTPOST_CELL), Math.floor(z / OUTPOST_CELL))
}

/** Rock surface height at (x, z), or -Infinity where there is no rock. */
export function rockHeightAt(x: number, z: number, duneHeight: number): number {
  const o = nearestOutpost(x, z)
  const d = Math.hypot(x - o.x, z - o.z)
  // The drawn top has a little relief; follow it so feet don't float or sink
  if (d <= o.radius) return o.top + mesaTopY(o, x - o.x, z - o.z)
  if (d >= o.radius + o.rampWidth) return -Infinity
  // Straight slope from the rim of the top down to the sand
  const t = (d - o.radius) / o.rampWidth
  return o.top + (duneHeight - o.top) * t
}

// -----------------------------------------------------------------
// GROUND QUERY: dunes + rock, used by the player, camera and game rules
// -----------------------------------------------------------------
export interface Ground {
  state: DynamicTerrainState
  height: (x: number, z: number) => number
  normal: (x: number, z: number, out: THREE.Vector3) => THREE.Vector3
  /** Standing on outpost rock (top or upper slope) */
  isRock: (x: number, z: number) => boolean
  /**
   * Follow the drawn sand mesh, which is anchored near the player: call once a frame
   * with the player's position so height() matches the sand on screen.
   */
  setAnchor: (playerX: number, playerZ: number) => void
}

export function createGround(state: DynamicTerrainState, terrainSegments?: number): Ground {
  let anchorX = 0
  let anchorZ = 0
  const height = (x: number, z: number) => {
    const dune = sampleRenderedDuneHeight(x, z, anchorX, anchorZ, state, terrainSegments)
    return Math.max(dune, rockHeightAt(x, z, dune))
  }
  return {
    state,
    height,
    setAnchor(playerX, playerZ) {
      anchorX = terrainAnchor(playerX)
      anchorZ = terrainAnchor(playerZ)
    },
    normal(x, z, out) {
      const dune = sampleDuneHeight(x, z, state)
      if (rockHeightAt(x, z, dune) <= dune) return sampleDuneNormal(x, z, state, out)
      const eps = 0.65
      return out
        .set(height(x - eps, z) - height(x + eps, z), 2 * eps, height(x, z - eps) - height(x, z + eps))
        .normalize()
    },
    isRock(x, z) {
      const dune = sampleDuneHeight(x, z, state)
      return rockHeightAt(x, z, dune) > dune + 0.05
    },
  }
}

// -----------------------------------------------------------------
// ROCK GEOMETRY: a closed, outward-facing mesa with strata colours
// -----------------------------------------------------------------
function seeded(seed: number): () => number {
  let a = Math.floor(seed * 4294967296) >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Smooth 3D value noise, roughly -1..1 */
function noise3(x: number, y: number, z: number): number {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const zi = Math.floor(z)
  const fx = x - xi
  const fy = y - yi
  const fz = z - zi
  const ux = fx * fx * (3 - 2 * fx)
  const uy = fy * fy * (3 - 2 * fy)
  const uz = fz * fz * (3 - 2 * fz)
  const h = (i: number, j: number, k: number) => hash(xi + i + (zi + k) * 7919, yi + j, 11) * 2 - 1
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t
  return lerp(
    lerp(lerp(h(0, 0, 0), h(1, 0, 0), ux), lerp(h(0, 1, 0), h(1, 1, 0), ux), uy),
    lerp(lerp(h(0, 0, 1), h(1, 0, 1), ux), lerp(h(0, 1, 1), h(1, 1, 1), ux), uy),
    uz,
  )
}

const STRATA = [new THREE.Color('#8a4a2c'), new THREE.Color('#a05a35'), new THREE.Color('#b26d41'), new THREE.Color('#c28451')]
const DUST = new THREE.Color('#c9a06e')
const SAND = new THREE.Color('#d9b27c')
const _c = new THREE.Color()

/** Rock colour at a world position: banded strata, dusty on flat tops, sandy near the dunes. */
function rockColor(wx: number, wy: number, wz: number, upness: number, aboveSand: number, out: THREE.Color): THREE.Color {
  const band = wy * 0.7 + noise3(wx * 0.06, wy * 0.1, wz * 0.06) * 1.4
  const f = ((band % STRATA.length) + STRATA.length) % STRATA.length
  const i = Math.floor(f)
  out.copy(STRATA[i]).lerp(STRATA[(i + 1) % STRATA.length], f - i)
  // Fine grain so faces don't look painted
  const grain = 1 + noise3(wx * 0.9, wy * 0.9, wz * 0.9) * 0.1 + noise3(wx * 0.25, wy * 0.25, wz * 0.25) * 0.08
  out.multiplyScalar(grain)
  // Wind-blown dust collects on flat ground, patchily
  const patch = Math.max(0, noise3(wx * 0.12, 3.1, wz * 0.12) * 1.4 + 0.05)
  const dust = Math.max(0, upness - 0.85) * 6.6 * patch
  out.lerp(DUST, Math.min(0.6, dust))
  // Dark weathering patches (desert varnish)
  const varnish = noise3(wx * 0.3, 7.7, wz * 0.3) + noise3(wx * 0.9, wy * 0.5, wz * 0.9) * 0.35
  if (varnish > 0.25) out.multiplyScalar(1 - Math.min(0.3, (varnish - 0.25) * 0.7))
  // Blend into the sand where the rock meets the dunes
  if (aboveSand < 1.2) out.lerp(SAND, (1 - Math.max(0, aboveSand) / 1.2) * 0.7)
  return out
}

function paint(geo: THREE.BufferGeometry, originY: number, ox: number, oz: number, sandAt: (x: number, z: number) => number) {
  const flat = geo.index ? geo.toNonIndexed() : geo
  flat.computeVertexNormals()
  const pos = flat.getAttribute('position') as THREE.BufferAttribute
  const nor = flat.getAttribute('normal') as THREE.BufferAttribute
  const colors = new Float32Array(pos.count * 3)
  for (let i = 0; i < pos.count; i++) {
    // Colour per vertex: smooth strata across the faceted (flat-shaded) faces
    const wx = pos.getX(i) + ox
    const wy = pos.getY(i) + originY
    const wz = pos.getZ(i) + oz
    rockColor(wx, wy, wz, nor.getY(i), wy - sandAt(wx, wz), _c).toArray(colors, i * 3)
  }
  flat.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  if (flat.getAttribute('uv')) flat.deleteAttribute('uv')
  if (flat !== geo) geo.dispose()
  return flat
}

const MESA_SEGMENTS = 72

/**
 * The walkable mesa: a flat top and a sloped rim down into the sand, matching
 * rockHeightAt(), with a jagged edge and a skirt that runs under the dunes.
 */
function buildMesa(o: Outpost): THREE.BufferGeometry {
  const top = [0.08, 0.17, 0.27, 0.37, 0.47, 0.57, 0.67, 0.76, 0.84, 0.91, 0.96, 1]
  const slope = [0.12, 0.26, 0.42, 0.58, 0.74, 0.88, 1]
  const positions: number[] = [0, 0.04, 0]
  const ringCount = top.length + slope.length + 1
  const sand = (lx: number, lz: number) => sampleBaseDuneHeight(o.x + lx, o.z + lz) - o.top
  for (let ring = 0; ring < ringCount; ring++) {
    for (let j = 0; j < MESA_SEGMENTS; j++) {
      const ang = (j / MESA_SEGMENTS) * Math.PI * 2
      const ca = Math.cos(ang)
      const sa = Math.sin(ang)
      // Jagged outline, stronger toward the edge
      const edge = ring >= top.length - 2 ? 1 : 0.25
      const jag = 1 + (noise3(ca * 2.2 + o.seed * 40, sa * 2.2, ring * 0.35) * 0.06 + noise3(ca * 7, sa * 7 + o.seed * 9, 1.7) * 0.025) * edge
      let r: number
      let y: number
      if (ring < top.length) {
        r = o.radius * top[ring]
        // Low relief so the top reads as rock, not a flat disc
        const lx = ca * r
        const lz = sa * r
        y = mesaTopY(o, lx, lz)
      } else if (ring < top.length + slope.length) {
        const t = slope[ring - top.length]
        r = o.radius + o.rampWidth * t
        const base = sand(ca * r, sa * r)
        y = base * t
        // Ledges: rock steps down in shallow strata, plus rough lumps
        y += Math.sin(t * Math.PI) * (noise3(ca * 3 + o.seed, t * 4, sa * 3) * 0.35 - 0.08)
        y -= ((y * 1.3) % 1 + 1) % 1 * 0.18
      } else {
        r = o.radius + o.rampWidth + 1.8
        y = sand(ca * r, sa * r) - 3
      }
      r *= jag
      positions.push(ca * r, y, sa * r)
    }
  }
  const index: number[] = []
  const v = (ring: number, j: number) => 1 + ring * MESA_SEGMENTS + (j % MESA_SEGMENTS)
  for (let j = 0; j < MESA_SEGMENTS; j++) index.push(0, v(0, j + 1), v(0, j))
  for (let ring = 0; ring < ringCount - 1; ring++) {
    for (let j = 0; j < MESA_SEGMENTS; j++) {
      const a = v(ring, j)
      const b = v(ring, j + 1)
      const c = v(ring + 1, j)
      const d = v(ring + 1, j + 1)
      index.push(a, b, d, a, d, c)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setIndex(index)
  return paint(geo, o.top, o.x, o.z, (x, z) => sampleBaseDuneHeight(x, z))
}

/** Height of the mesa's flat top (low relief) at mesa-local (lx, lz) */
function mesaTopY(o: Outpost, lx: number, lz: number): number {
  return noise3(lx * 0.22 + o.seed * 30, 0.5, lz * 0.22) * 0.1 + noise3(lx * 0.7, 2.5, lz * 0.7) * 0.05 + 0.02
}

/**
 * A lumpy, faceted boulder (closed, outward-facing), in mesa-local coordinates.
 * With `bottomAt`, y is ignored: the stone's lowest point goes there and then it sinks by
 * `sink` (a fraction of its height), so it is bedded into what's under it, not hovering.
 */
function buildBoulder(
  x: number, y: number, z: number, size: number, rand: () => number, originY: number, squash = 0.7,
  bottomAt?: number, sink = 0,
): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1, 1)
  const pos = geo.getAttribute('position') as THREE.BufferAttribute
  const sx = size * (0.85 + rand() * 0.4)
  const sz = size * (0.85 + rand() * 0.4)
  const sy = size * squash * (0.8 + rand() * 0.4)
  const off = rand() * 100
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i)
    const py = pos.getY(i)
    const pz = pos.getZ(i)
    const n = 1 + noise3(px * 1.6 + off, py * 1.6, pz * 1.6) * 0.22
    pos.setXYZ(i, px * sx * n, py * sy * n, pz * sz * n)
  }
  geo.rotateY(rand() * Math.PI * 2)
  if (bottomAt !== undefined) {
    let minY = Infinity
    let maxY = -Infinity
    for (let i = 0; i < pos.count; i++) {
      minY = Math.min(minY, pos.getY(i))
      maxY = Math.max(maxY, pos.getY(i))
    }
    y = bottomAt - minY - (maxY - minY) * sink
  }
  geo.translate(x, y, z)
  // Boulders are painted in world space, with the sand line from their own spot
  return paint(geo, originY, 0, 0, () => -Infinity)
}

// -----------------------------------------------------------------
// VISUALS: one rock mesh + one flag per nearby outpost, built lazily
// -----------------------------------------------------------------
export interface OutpostSystem {
  group: THREE.Group
  update: (playerPos: THREE.Vector3, time: number, dustOcclude: number) => void
  dispose: () => void
}

const VISIBLE_RANGE = 1200

export function createOutpostSystem(low = false): OutpostSystem {
  const group = new THREE.Group()
  const materials = createRockMaterials(low)
  const rockMat = materials.stone
  const poleMat = new THREE.MeshStandardMaterial({ color: '#3a2a1e', roughness: 0.8 })
  const flagMat = new THREE.MeshStandardMaterial({ color: '#b2442a', roughness: 0.9, side: THREE.DoubleSide })
  materials.addHaze(poleMat)
  materials.addHaze(flagMat)
  const poleGeo = new THREE.CylinderGeometry(0.12, 0.16, 12, 6)
  poleGeo.translate(0, 6, 0)
  const flagGeo = new THREE.PlaneGeometry(3.2, 1.6, 6, 1)
  flagGeo.translate(1.6, 0, 0)

  interface Built {
    root: THREE.Group
    rockGeo: THREE.BufferGeometry
    flag: THREE.Mesh
    phase: number
  }
  const built = new Map<string, Built>()
  const near: Outpost[] = []

  const buildRock = (o: Outpost): THREE.BufferGeometry => {
    const parts: THREE.BufferGeometry[] = [buildMesa(o)]
    const rand = seeded(o.seed)
    // Broken-off boulders around the foot, half sunk in the sand
    const footR = o.radius + o.rampWidth
    for (let k = 0; k < 9; k++) {
      const ang = rand() * Math.PI * 2
      const r = footR + (rand() - 0.35) * 6
      const size = 1.2 + rand() * 2.4
      const wx = o.x + Math.cos(ang) * r
      const wz = o.z + Math.sin(ang) * r
      const y = sampleBaseDuneHeight(wx, wz) - o.top - size * 0.35
      parts.push(buildBoulder(Math.cos(ang) * r, y, Math.sin(ang) * r, size, rand, o.top))
    }
    // A few loose stones on the top, kept to the edges
    for (let k = 0; k < 7; k++) {
      const ang = rand() * Math.PI * 2
      const r = o.radius * (0.7 + rand() * 0.25)
      const lx = Math.cos(ang) * r
      const lz = Math.sin(ang) * r
      parts.push(buildBoulder(lx, 0, lz, 0.25 + rand() * 0.45, rand, o.top, 0.7, mesaTopY(o, lx, lz), 0.3))
    }
    // Low slabs set into the top, breaking up the surface
    for (let k = 0; k < 10; k++) {
      const ang = rand() * Math.PI * 2
      const r = o.radius * (0.3 + rand() * 0.6)
      const lx = Math.cos(ang) * r
      const lz = Math.sin(ang) * r
      parts.push(buildBoulder(lx, 0, lz, 1.1 + rand() * 1.6, rand, o.top, 0.12, mesaTopY(o, lx, lz), 0.55))
    }
    // Cairn: flat stones, each one resting on the one below
    const cx = -o.radius * 0.55
    const cz = o.radius * 0.45
    let rest = mesaTopY(o, cx, cz)
    for (let k = 0; k < 4; k++) {
      const stone = buildBoulder(cx, 0, cz, 0.95 - k * 0.18, rand, o.top, 0.55, rest, 0.18)
      stone.computeBoundingBox()
      // Settle the next stone a little into this one's top
      rest = stone.boundingBox!.max.y - (0.16 - k * 0.025)
      parts.push(stone)
    }
    const merged = mergeGeometries(parts)
    for (const p of parts) p.dispose()
    merged.computeVertexNormals()
    return merged
  }

  const build = (o: Outpost): Built => {
    const root = new THREE.Group()
    root.position.set(o.x, o.top, o.z)
    const rockGeo = buildRock(o)
    const rock = new THREE.Mesh(rockGeo, rockMat)
    rock.castShadow = true
    rock.receiveShadow = true
    root.add(rock)
    const pole = new THREE.Mesh(poleGeo, poleMat)
    // Flag near the rim so it doesn't block the view from the middle of the top
    const poleX = -o.radius * 0.6
    const poleZ = -o.radius * 0.5
    pole.position.set(poleX, 0, poleZ)
    root.add(pole)
    const flag = new THREE.Mesh(flagGeo, flagMat)
    flag.position.set(poleX, 11, poleZ)
    root.add(flag)
    group.add(root)
    return { root, rockGeo, flag, phase: o.seed * 10 }
  }

  return {
    group,
    update(playerPos, time, dustOcclude) {
      materials.setDust(dustOcclude)
      outpostsNear(playerPos.x, playerPos.z, VISIBLE_RANGE, near)
      const keep = new Set<string>()
      for (const o of near) {
        keep.add(o.id)
        if (!built.has(o.id)) built.set(o.id, build(o))
      }
      for (const [id, b] of built) {
        if (!keep.has(id)) {
          group.remove(b.root)
          b.rockGeo.dispose()
          built.delete(id)
          continue
        }
        b.flag.rotation.y = Math.sin(time * 1.3 + b.phase) * 0.35 - 0.4
      }
    },
    dispose() {
      for (const b of built.values()) b.rockGeo.dispose()
      built.clear()
      materials.dispose()
      poleMat.dispose()
      flagMat.dispose()
      poleGeo.dispose()
      flagGeo.dispose()
    },
  }
}
