import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { type DynamicTerrainState, sampleBaseDuneHeight, sampleDuneHeight, sampleDuneNormal } from './duneMath'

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

export const OUTPOST_CELL = 520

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
  if (d <= o.radius) return o.top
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
}

export function createGround(state: DynamicTerrainState): Ground {
  const height = (x: number, z: number) => {
    const dune = sampleDuneHeight(x, z, state)
    return Math.max(dune, rockHeightAt(x, z, dune))
  }
  return {
    state,
    height,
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
// VISUALS: one rock mesh + one flag per nearby outpost, built lazily
// -----------------------------------------------------------------
export interface OutpostSystem {
  group: THREE.Group
  update: (playerPos: THREE.Vector3, time: number) => void
  dispose: () => void
}

const VISIBLE_RANGE = 1400

export function createOutpostSystem(): OutpostSystem {
  const group = new THREE.Group()
  const rockMat = new THREE.MeshStandardMaterial({ color: '#8d5f3d', roughness: 0.96, metalness: 0.02, flatShading: true })
  const poleMat = new THREE.MeshStandardMaterial({ color: '#3a2a1e', roughness: 0.8 })
  const flagMat = new THREE.MeshStandardMaterial({ color: '#b2442a', roughness: 0.9, side: THREE.DoubleSide })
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
    const bottom = sampleBaseDuneHeight(o.x + o.radius + o.rampWidth, o.z) - o.top
    const profile = [
      new THREE.Vector2(0.01, 0),
      new THREE.Vector2(o.radius * 0.7, 0.15),
      new THREE.Vector2(o.radius, -0.2),
      new THREE.Vector2(o.radius + o.rampWidth * 0.5, (bottom - 1) * 0.5),
      new THREE.Vector2(o.radius + o.rampWidth, bottom - 1.5),
      new THREE.Vector2(o.radius + o.rampWidth + 2, bottom - 8),
    ]
    const mesa = new THREE.LatheGeometry(profile, 20).toNonIndexed()
    // Jagged rock: push the rim in and out a little, deterministically
    const pos = mesa.getAttribute('position') as THREE.BufferAttribute
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i)
      const pz = pos.getZ(i)
      const r = Math.hypot(px, pz)
      if (r < o.radius * 0.5) continue
      const ang = Math.atan2(pz, px)
      const jag = 1 + Math.sin(ang * 5 + o.seed * 20) * 0.05 + Math.sin(ang * 11 + o.seed * 7) * 0.03
      pos.setX(i, px * jag)
      pos.setZ(i, pz * jag)
    }
    const parts: THREE.BufferGeometry[] = [mesa]
    // Boulders around the foot and a small cairn on top
    for (let k = 0; k < 6; k++) {
      const ang = o.seed * 10 + k * 1.13
      const r = o.radius + o.rampWidth * (0.6 + ((k * 37) % 5) * 0.08)
      const b = new THREE.DodecahedronGeometry(1.4 + ((k * 13) % 4) * 0.6, 0).toNonIndexed()
      b.translate(Math.cos(ang) * r, bottom * (0.55 + ((k * 7) % 3) * 0.1), Math.sin(ang) * r)
      parts.push(b)
    }
    for (let k = 0; k < 3; k++) {
      const c = new THREE.DodecahedronGeometry(0.9 - k * 0.22, 0).toNonIndexed()
      c.translate(-o.radius * 0.55, 0.6 + k * 1.0, o.radius * 0.45)
      parts.push(c)
    }
    const merged = mergeGeometries(parts.map((g) => {
      g.deleteAttribute('uv')
      return g
    }))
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
    update(playerPos, time) {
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
      rockMat.dispose()
      poleMat.dispose()
      flagMat.dispose()
      poleGeo.dispose()
      flagGeo.dispose()
    },
  }
}
