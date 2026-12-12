import * as THREE from 'three'
import { WIND_DIR } from './constants'
import {
  type DynamicTerrainState,
  sampleBaseDuneHeight,
  sampleDuneHeight,
  sampleDuneNormal,
} from './duneMath'
import type { EnvironmentState } from './environmentCycle'

export interface RockMesa {
  id: number
  x: number
  z: number
  baseY: number
  topRadius: number
  outerRadius: number
  height: number // Height above baseY
  rampAngle: number // Direction of gentle climbable talus ramp
  rampWidth: number
  isMonolith: boolean
  seed: number
}

export interface MonolithShrine {
  id: number
  name: string
  mesaId: number
  x: number
  z: number
  altarY: number
  awakened: boolean
  awakenAnim: number // 0..1 smooth activation ramp
  beaconMesh: THREE.Mesh
  beaconMat: THREE.MeshBasicMaterial
  coreMesh: THREE.Mesh
  coreMat: THREE.MeshStandardMaterial
  ringGroup: THREE.Group
  pointLight: THREE.PointLight
}

export interface SurfaceSample {
  height: number
  isRock: boolean
  isSafe: boolean
  mesaId: number
}

export interface LandmarkSystem {
  group: THREE.Group
  mesas: RockMesa[]
  monoliths: MonolithShrine[]
  sampleSurfaceAt: (
    x: number,
    z: number,
    dynamicState?: DynamicTerrainState
  ) => SurfaceSample
  sampleSurfaceNormal: (
    x: number,
    z: number,
    dynamicState: DynamicTerrainState,
    target?: THREE.Vector3
  ) => THREE.Vector3
  isPointSafeFromWorm: (x: number, z: number, margin?: number) => boolean
  getNearestSanctuaryPos: (x: number, z: number, out?: THREE.Vector3) => THREE.Vector3
  getNearestUnawakenedMonolith: (
    x: number,
    z: number
  ) => { monolith: MonolithShrine; distance: number } | null
  getInteractableMonolith: (x: number, z: number) => MonolithShrine | null
  awakenMonolith: (id: number) => MonolithShrine | null
  getAwakenedCount: () => number
  update: (dt: number, time: number, env: EnvironmentState) => void
  dispose: () => void
}

function createSandstoneTextures(): {
  map: THREE.CanvasTexture
  bumpMap: THREE.CanvasTexture
} {
  const w = 512
  const h = 512
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')!

  // Stratified desert sandstone horizontal bands
  const grad = ctx.createLinearGradient(0, 0, 0, h)
  grad.addColorStop(0.0, '#7c5338')
  grad.addColorStop(0.18, '#966644')
  grad.addColorStop(0.32, '#6c4730')
  grad.addColorStop(0.55, '#8c5d3d')
  grad.addColorStop(0.75, '#5b3a27')
  grad.addColorStop(1.0, '#a67a52')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, w, h)

  // Sedimentary strata lines
  for (let y = 0; y < h; y += 5) {
    const alpha = 0.06 + Math.random() * 0.16
    ctx.fillStyle =
      Math.random() > 0.45
        ? `rgba(42, 24, 15, ${alpha})`
        : `rgba(218, 176, 128, ${alpha})`
    ctx.fillRect(0, y, w, 1 + Math.random() * 3)
  }

  // Wind-pitted fractures & dust pockets
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle =
      Math.random() > 0.5
        ? 'rgba(34, 20, 12, 0.18)'
        : 'rgba(215, 180, 132, 0.14)'
    ctx.fillRect(
      Math.random() * w,
      Math.random() * h,
      4 + Math.random() * 28,
      1 + Math.random() * 4
    )
  }

  const map = new THREE.CanvasTexture(c)
  map.colorSpace = THREE.SRGBColorSpace
  map.wrapS = THREE.RepeatWrapping
  map.wrapT = THREE.RepeatWrapping
  map.repeat.set(3, 2)

  const b = document.createElement('canvas')
  b.width = w
  b.height = h
  const bctx = b.getContext('2d')!
  bctx.fillStyle = '#808080'
  bctx.fillRect(0, 0, w, h)
  for (let y = 0; y < h; y += 4) {
    const shade = 70 + Math.floor(Math.random() * 120)
    bctx.fillStyle = `rgb(${shade},${shade},${shade})`
    bctx.fillRect(0, y, w, 2)
  }
  const bumpMap = new THREE.CanvasTexture(b)
  bumpMap.wrapS = THREE.RepeatWrapping
  bumpMap.wrapT = THREE.RepeatWrapping
  bumpMap.repeat.set(3, 2)

  return { map, bumpMap }
}

/**
 * Exact deterministic height profile of a sandstone mesa at world offset (dx, dz).
 * Shared identically between procedural mesh generation and player collision sampling!
 */
function evaluateMesaProfile(dx: number, dz: number, mesa: RockMesa): number {
  const r = Math.hypot(dx, dz)
  const ang = Math.atan2(dz, dx)

  // Organic angular rock faceting (matches stratified desert mesa erosion)
  const facet =
    1.0 +
    0.09 * Math.sin(ang * 3.0 + mesa.seed) +
    0.055 * Math.cos(ang * 5.0 - mesa.seed * 1.7) +
    0.03 * Math.sin(ang * 8.0 + mesa.seed * 0.6)

  const effTop = mesa.topRadius * facet
  const effOuter = mesa.outerRadius * facet

  // Check if point lies on the natural climbable sand-drifted rock ramp sector
  let angDiff = ang - mesa.rampAngle
  while (angDiff > Math.PI) angDiff -= Math.PI * 2
  while (angDiff < -Math.PI) angDiff += Math.PI * 2
  const rampMask = Math.exp(-Math.pow(angDiff / mesa.rampWidth, 2.0))

  // Ramp extends outer slope smoothly so explorer can run straight up onto the mesa
  const rampOuter = effOuter + rampMask * (mesa.outerRadius * 0.65)
  if (r >= rampOuter) return -999

  if (r <= effTop) {
    // Broad flat sandstone plateau with subtle worn rock relief
    const crownRipple =
      (Math.sin(dx * 0.22 + mesa.seed) * Math.cos(dz * 0.22 - mesa.seed)) * 0.22
    return mesa.height + crownRipple
  }

  const t = Math.max(0, Math.min(1, (r - effTop) / Math.max(0.01, rampOuter - effTop)))

  // Steep terraced sandstone cliff normally, smooth climbable ramp along rampMask!
  const cliffProfile = Math.pow(1.0 - t, 0.55)
  const terraceStep =
    cliffProfile + Math.sin(cliffProfile * Math.PI * 3.0) * 0.045 * (1.0 - rampMask)
  const rampProfile = 1.0 - t * t * (3.0 - 2.0 * t)

  const blend = terraceStep * (1.0 - rampMask * 0.85) + rampProfile * (rampMask * 0.85)
  return Math.max(0, blend) * mesa.height
}

function buildMesaGeometry(mesa: RockMesa): THREE.BufferGeometry {
  const rings = 22
  const sectors = 44
  const maxR = mesa.outerRadius * 1.78
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []

  // Center vertex
  const centerH = evaluateMesaProfile(0, 0, mesa)
  positions.push(0, mesa.baseY + centerH, 0)
  uvs.push(0.5, 0.5)

  for (let ri = 1; ri <= rings; ri++) {
    const rNorm = Math.pow(ri / rings, 1.15)
    const r = rNorm * maxR
    for (let si = 0; si < sectors; si++) {
      const ang = (si / sectors) * Math.PI * 2
      const dx = Math.cos(ang) * r
      const dz = Math.sin(ang) * r
      const prof = evaluateMesaProfile(dx, dz, mesa)
      const groundY = sampleBaseDuneHeight(mesa.x + dx, mesa.z + dz)
      const y = prof > -100 ? Math.max(groundY - 3.5, mesa.baseY + prof) : groundY - 4.5
      positions.push(dx, y, dz)
      uvs.push((si / sectors) * 4.0, (y - mesa.baseY) * 0.14)
    }
  }

  // Center fan
  for (let si = 0; si < sectors; si++) {
    const next = (si + 1) % sectors
    indices.push(0, 1 + next, 1 + si)
  }

  // Ring quads
  for (let ri = 1; ri < rings; ri++) {
    const rowA = 1 + (ri - 1) * sectors
    const rowB = 1 + ri * sectors
    for (let si = 0; si < sectors; si++) {
      const next = (si + 1) % sectors
      const a0 = rowA + si
      const a1 = rowA + next
      const b0 = rowB + si
      const b1 = rowB + next
      indices.push(a0, a1, b1)
      indices.push(a0, b1, b0)
    }
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

interface BannerItem {
  geo: THREE.PlaneGeometry
  basePos: Float32Array
  phase: number
}

export function createLandmarkSystem(): LandmarkSystem {
  const group = new THREE.Group()
  const { map: rockMap, bumpMap: rockBump } = createSandstoneTextures()

  const rockMat = new THREE.MeshStandardMaterial({
    map: rockMap,
    bumpMap: rockBump,
    bumpScale: 0.35,
    roughness: 0.92,
    metalness: 0.04,
  })

  const monolithStoneMat = new THREE.MeshStandardMaterial({
    color: '#392d26',
    bumpMap: rockBump,
    bumpScale: 0.25,
    roughness: 0.78,
    metalness: 0.18,
  })

  const brassAccentMat = new THREE.MeshStandardMaterial({
    color: '#c9974c',
    roughness: 0.35,
    metalness: 0.82,
  })

  const boneMat = new THREE.MeshStandardMaterial({
    color: '#dfd3bc',
    roughness: 0.88,
    metalness: 0.02,
  })

  const rustMat = new THREE.MeshStandardMaterial({
    color: '#5c3624',
    bumpMap: rockBump,
    bumpScale: 0.15,
    roughness: 0.86,
    metalness: 0.55,
  })

  const bannerMat = new THREE.MeshStandardMaterial({
    color: '#9e3824',
    roughness: 0.9,
    metalness: 0.02,
    side: THREE.DoubleSide,
  })

  const poleMat = new THREE.MeshStandardMaterial({
    color: '#3d3026',
    roughness: 0.82,
    metalness: 0.35,
  })

  // -----------------------------------------------------------------
  // 1. DEFINE SAFE ROCK MESAS & 5 PILGRIMAGE HORIZON MONOLITH CITADELS
  // -----------------------------------------------------------------
  const mesaSpecs: {
    x: number
    z: number
    topR: number
    outerR: number
    height: number
    rampAngle: number
    isMonolith: boolean
    monolithName?: string
    seed: number
  }[] = [
    // Starting Sanctuary Rock Outcrop right behind/beside spawn (~32m away)
    {
      x: -26,
      z: 22,
      topR: 12,
      outerR: 21,
      height: 7.5,
      rampAngle: -0.6,
      isMonolith: false,
      seed: 1.1,
    },
    // MONOLITH 1 — First visible shrine on the windward horizon (~230m ahead)
    {
      x: 110,
      z: -205,
      topR: 17,
      outerR: 29,
      height: 15.0,
      rampAngle: 2.1,
      isMonolith: true,
      monolithName: 'SIROCCO SPIRE',
      seed: 2.4,
    },
    // Safe Rock Stepping-Stone Mesas scattered across the erg
    {
      x: -145,
      z: -130,
      topR: 15,
      outerR: 26,
      height: 13.5,
      rampAngle: 0.7,
      isMonolith: false,
      seed: 3.7,
    },
    {
      x: 210,
      z: 55,
      topR: 14,
      outerR: 25,
      height: 11.0,
      rampAngle: 3.0,
      isMonolith: false,
      seed: 4.5,
    },
    // MONOLITH 2 — Crimson Ridge Citadel (~430m NW)
    {
      x: -265,
      z: -345,
      topR: 20,
      outerR: 34,
      height: 20.5,
      rampAngle: 0.9,
      isMonolith: true,
      monolithName: 'ASHEN CITADEL',
      seed: 5.9,
    },
    // Safe Mesa between Monolith 1 and 3
    {
      x: 345,
      z: -280,
      topR: 16,
      outerR: 28,
      height: 14.0,
      rampAngle: 2.5,
      isMonolith: false,
      seed: 6.3,
    },
    {
      x: -90,
      z: 245,
      topR: 15,
      outerR: 26,
      height: 12.0,
      rampAngle: -1.2,
      isMonolith: false,
      seed: 7.2,
    },
    // MONOLITH 3 — Sun-Glass Vault (~590m ENE — tall mesa, thrilling worm-vault target!)
    {
      x: 515,
      z: -295,
      topR: 21,
      outerR: 35,
      height: 24.0,
      rampAngle: 2.7,
      isMonolith: true,
      monolithName: 'SUN-GLASS VAULT',
      seed: 8.8,
    },
    // Mid-basin safe rock islands
    {
      x: 270,
      z: 365,
      topR: 18,
      outerR: 30,
      height: 15.5,
      rampAngle: -2.2,
      isMonolith: false,
      seed: 9.4,
    },
    {
      x: -440,
      z: 90,
      topR: 16,
      outerR: 28,
      height: 13.5,
      rampAngle: -0.2,
      isMonolith: false,
      seed: 10.1,
    },
    // MONOLITH 4 — Maw-Watcher Bastion (~740m SE)
    {
      x: 495,
      z: 550,
      topR: 22,
      outerR: 37,
      height: 25.5,
      rampAngle: -2.3,
      isMonolith: true,
      monolithName: 'MAW-WATCHER BASTION',
      seed: 11.6,
    },
    {
      x: -475,
      z: 420,
      topR: 17,
      outerR: 29,
      height: 14.5,
      rampAngle: -0.9,
      isMonolith: false,
      seed: 12.8,
    },
    // MONOLITH 5 — The Crown of the Deep Erg (~940m WSW)
    {
      x: -740,
      z: 580,
      topR: 24,
      outerR: 40,
      height: 28.0,
      rampAngle: -0.65,
      isMonolith: true,
      monolithName: 'CROWN OF THE DEEP ERG',
      seed: 14.2,
    },
    // Outer ring rock sanctuaries
    {
      x: 40,
      z: -560,
      topR: 16,
      outerR: 28,
      height: 14.0,
      rampAngle: 1.5,
      isMonolith: false,
      seed: 15.5,
    },
    {
      x: -630,
      z: -310,
      topR: 17,
      outerR: 30,
      height: 16.0,
      rampAngle: 0.4,
      isMonolith: false,
      seed: 16.9,
    },
  ]

  const mesas: RockMesa[] = []
  const monoliths: MonolithShrine[] = []
  const disposables: (THREE.BufferGeometry | THREE.Material)[] = [
    rockMat,
    monolithStoneMat,
    brassAccentMat,
    boneMat,
    rustMat,
    bannerMat,
    poleMat,
  ]

  // Shared monolith sub-geometries
  const slabGeo = new THREE.BoxGeometry(4.4, 48, 3.2)
  const capGeo = new THREE.ConeGeometry(4.2, 10, 4)
  const altarRingGeo = new THREE.TorusGeometry(4.6, 0.38, 10, 32)
  const haloRingGeo = new THREE.TorusGeometry(6.8, 0.22, 8, 36)
  const coreGeo = new THREE.OctahedronGeometry(1.55, 0)
  const beaconGeo = new THREE.CylinderGeometry(1.35, 3.6, 540, 16, 1, true)
  beaconGeo.translate(0, 270, 0)
  disposables.push(slabGeo, capGeo, altarRingGeo, haloRingGeo, coreGeo, beaconGeo)

  mesaSpecs.forEach((spec, idx) => {
    const baseY = sampleBaseDuneHeight(spec.x, spec.z)
    const mesa: RockMesa = {
      id: idx,
      x: spec.x,
      z: spec.z,
      baseY,
      topRadius: spec.topR,
      outerRadius: spec.outerR,
      height: spec.height,
      rampAngle: spec.rampAngle,
      rampWidth: 0.56,
      isMonolith: spec.isMonolith,
      seed: spec.seed,
    }
    mesas.push(mesa)

    const geo = buildMesaGeometry(mesa)
    disposables.push(geo)
    const mesh = new THREE.Mesh(geo, rockMat)
    mesh.position.set(mesa.x, 0, mesa.z)
    mesh.castShadow = true
    mesh.receiveShadow = true
    group.add(mesh)

    if (spec.isMonolith) {
      const altarY = baseY + spec.height + evaluateMesaProfile(0, 0, mesa) - spec.height
      const shrineGroup = new THREE.Group()
      shrineGroup.position.set(mesa.x, altarY, mesa.z)
      group.add(shrineGroup)

      // Twin colossal split brutalist obelisk pylons framing the horizon silhouette!
      for (const side of [-1, 1]) {
        const pylon = new THREE.Mesh(slabGeo, monolithStoneMat)
        pylon.position.set(side * 4.9, 23.0, -3.5)
        pylon.rotation.z = side * 0.045
        pylon.castShadow = true
        pylon.receiveShadow = true
        shrineGroup.add(pylon)

        const cap = new THREE.Mesh(capGeo, brassAccentMat)
        cap.position.set(side * 3.9, 51.0, -3.5)
        cap.rotation.y = Math.PI * 0.25
        cap.castShadow = true
        shrineGroup.add(cap)
      }

      // Stepped ceremonial altar ring on the plaza floor
      const altarRing = new THREE.Mesh(altarRingGeo, brassAccentMat)
      altarRing.rotation.x = Math.PI / 2
      altarRing.position.y = 0.25
      altarRing.receiveShadow = true
      shrineGroup.add(altarRing)

      // Floating rotating sun-dial halo rings
      const ringGroup = new THREE.Group()
      ringGroup.position.set(0, 12.5, -3.5)
      const halo1 = new THREE.Mesh(haloRingGeo, brassAccentMat)
      const halo2 = new THREE.Mesh(haloRingGeo, monolithStoneMat)
      halo2.scale.setScalar(0.76)
      halo2.rotation.x = Math.PI * 0.45
      ringGroup.add(halo1, halo2)
      shrineGroup.add(ringGroup)

      // Central interactive resonance crystal core
      const coreMat = new THREE.MeshStandardMaterial({
        color: '#c98842',
        emissive: '#d97a28',
        emissiveIntensity: 0.75,
        roughness: 0.22,
        metalness: 0.65,
      })
      disposables.push(coreMat)
      const coreMesh = new THREE.Mesh(coreGeo, coreMat)
      coreMesh.position.set(0, 2.4, 0)
      coreMesh.castShadow = true
      shrineGroup.add(coreMesh)

      // Towering skyward light beacon — subtle dust-amber while dormant, radiant gold-cyan when awakened!
      const beaconMat = new THREE.MeshBasicMaterial({
        color: '#ffba66',
        transparent: true,
        opacity: 0.085,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
      disposables.push(beaconMat)
      const beaconMesh = new THREE.Mesh(beaconGeo, beaconMat)
      beaconMesh.position.set(0, 1.0, 0)
      beaconMesh.renderOrder = 7
      shrineGroup.add(beaconMesh)

      const pointLight = new THREE.PointLight('#ffaa44', 5.0, 48, 1.5)
      pointLight.position.set(0, 4.0, 0)
      shrineGroup.add(pointLight)

      monoliths.push({
        id: monoliths.length,
        name: spec.monolithName ?? `MONOLITH ${monoliths.length + 1}`,
        mesaId: idx,
        x: mesa.x,
        z: mesa.z,
        altarY,
        awakened: false,
        awakenAnim: 0,
        beaconMesh,
        beaconMat,
        coreMesh,
        coreMat,
        ringGroup,
        pointLight,
      })
    }
  })

  // -----------------------------------------------------------------
  // 2. HALF-BURIED BRUTALIST OBELISKS IN DUNE TROUGHS
  // -----------------------------------------------------------------
  const ruinObeliskGeo = new THREE.BoxGeometry(3.8, 28, 3.2)
  disposables.push(ruinObeliskGeo)
  const obeliskCoords = [
    { x: 64, z: -78, tiltX: 0.34, tiltZ: -0.22, rotY: 0.5 },
    { x: -120, z: -240, tiltX: -0.28, tiltZ: 0.31, rotY: 1.4 },
    { x: 265, z: -155, tiltX: 0.42, tiltZ: 0.16, rotY: 2.3 },
    { x: -245, z: 120, tiltX: -0.35, tiltZ: -0.25, rotY: 0.9 },
    { x: 165, z: 240, tiltX: 0.25, tiltZ: -0.38, rotY: 1.9 },
    { x: -395, z: -180, tiltX: 0.38, tiltZ: 0.28, rotY: 2.8 },
  ]
  for (const ob of obeliskCoords) {
    const m = new THREE.Mesh(ruinObeliskGeo, monolithStoneMat)
    const y = sampleBaseDuneHeight(ob.x, ob.z)
    m.position.set(ob.x, y + 4.5, ob.z)
    m.rotation.set(ob.tiltX, ob.rotY, ob.tiltZ)
    m.castShadow = true
    m.receiveShadow = true
    group.add(m)
  }

  // -----------------------------------------------------------------
  // 3. ANCIENT LEVIATHAN SKELETONS (COLOSSAL BLEACHED RIB ARCS!)
  // -----------------------------------------------------------------
  const ribGeo = new THREE.TorusGeometry(11.5, 0.72, 7, 18, Math.PI * 1.18)
  const spineGeo = new THREE.CylinderGeometry(1.15, 1.35, 5.2, 8)
  spineGeo.rotateX(Math.PI / 2)
  disposables.push(ribGeo, spineGeo)

  const skeletonSites = [
    { x: -65, z: -175, yaw: 0.45 },
    { x: 320, z: 190, yaw: -1.15 },
  ]
  for (const site of skeletonSites) {
    const skelGroup = new THREE.Group()
    const cosY = Math.cos(site.yaw)
    const sinY = Math.sin(site.yaw)
    for (let i = 0; i < 12; i++) {
      const dist = (i - 5.5) * 6.8
      const curve = Math.sin(i * 0.42) * 5.0
      const wx = site.x + cosY * dist - sinY * curve
      const wz = site.z + sinY * dist + cosY * curve
      const wy = sampleBaseDuneHeight(wx, wz)
      const scale = 1.0 - Math.abs(i - 4.5) * 0.065

      const rib = new THREE.Mesh(ribGeo, boneMat)
      rib.position.set(wx, wy - 1.8, wz)
      rib.rotation.y = site.yaw + Math.PI * 0.5 + (i % 2 === 0 ? 0.08 : -0.08)
      rib.rotation.z = -0.1 + (i % 3) * 0.05
      rib.scale.setScalar(scale)
      rib.castShadow = true
      rib.receiveShadow = true
      skelGroup.add(rib)

      if (i % 2 === 0) {
        const vert = new THREE.Mesh(spineGeo, boneMat)
        vert.position.set(wx, wy + 0.6, wz)
        vert.rotation.y = site.yaw
        vert.scale.setScalar(scale)
        vert.castShadow = true
        skelGroup.add(vert)
      }
    }
    group.add(skelGroup)
  }

  // -----------------------------------------------------------------
  // 4. RUSTED RIBS OF SWALLOWED SPICE HARVESTERS
  // -----------------------------------------------------------------
  const hullGeo = new THREE.BoxGeometry(16, 6.5, 34)
  const harvesterRibGeo = new THREE.TorusGeometry(6.8, 0.55, 6, 12, Math.PI)
  const gearGeo = new THREE.TorusGeometry(4.2, 0.6, 6, 14)
  disposables.push(hullGeo, harvesterRibGeo, gearGeo)

  const wreckSites = [
    { x: 155, z: -65, yaw: 0.72 },
    { x: -310, z: 265, yaw: -0.58 },
  ]
  for (const w of wreckSites) {
    const wg = new THREE.Group()
    const wy = sampleBaseDuneHeight(w.x, w.z)
    wg.position.set(w.x, wy - 1.2, w.z)
    wg.rotation.set(0.24, w.yaw, -0.32)

    const hull = new THREE.Mesh(hullGeo, rustMat)
    hull.castShadow = true
    hull.receiveShadow = true
    wg.add(hull)

    for (let r = -2; r <= 2; r++) {
      const hRib = new THREE.Mesh(harvesterRibGeo, rustMat)
      hRib.position.set(0, 2.2, r * 6.2)
      hRib.rotation.z = (r % 2 === 0 ? 0.14 : -0.1)
      hRib.castShadow = true
      wg.add(hRib)
    }

    const gear = new THREE.Mesh(gearGeo, rustMat)
    gear.position.set(8.2, 1.5, 11)
    gear.rotation.y = Math.PI * 0.45
    gear.castShadow = true
    wg.add(gear)

    group.add(wg)
  }

  // -----------------------------------------------------------------
  // 5. WIND-TATTERED CLOTH BANNERS ON RIDGE CAIRNS (WAYFINDING!)
  // -----------------------------------------------------------------
  const poleGeo = new THREE.CylinderGeometry(0.08, 0.12, 6.2, 7)
  poleGeo.translate(0, 3.1, 0)
  const cairnGeo = new THREE.DodecahedronGeometry(0.95, 0)
  disposables.push(poleGeo, cairnGeo)

  const windYaw = Math.atan2(-WIND_DIR.y, WIND_DIR.x)
  const banners: BannerItem[] = []
  const bannerCoords = [
    { x: 22, z: -36 },
    { x: 58, z: -115 },
    { x: 88, z: -165 },
    { x: -65, z: -72 },
    { x: -195, z: -235 },
    { x: 240, z: -220 },
    { x: 390, z: -255 },
    { x: 185, z: 180 },
    { x: 365, z: 425 },
    { x: -320, z: 330 },
  ]
  for (let i = 0; i < bannerCoords.length; i++) {
    const bc = bannerCoords[i]
    const y = sampleBaseDuneHeight(bc.x, bc.z)
    const cairnGroup = new THREE.Group()
    cairnGroup.position.set(bc.x, y - 0.1, bc.z)

    const rock = new THREE.Mesh(cairnGeo, rockMat)
    rock.scale.set(1.3, 0.7, 1.1)
    rock.position.y = 0.25
    rock.castShadow = true
    cairnGroup.add(rock)

    const pole = new THREE.Mesh(poleGeo, poleMat)
    pole.rotation.z = 0.08
    pole.castShadow = true
    cairnGroup.add(pole)

    const clothGeo = new THREE.PlaneGeometry(3.4, 0.85, 10, 2)
    clothGeo.translate(1.7, 0, 0)
    disposables.push(clothGeo)
    const basePos = new Float32Array(clothGeo.attributes.position.array)

    const cloth = new THREE.Mesh(clothGeo, bannerMat)
    cloth.position.set(0.05, 5.4, 0)
    cloth.rotation.y = windYaw
    cloth.castShadow = true
    cairnGroup.add(cloth)

    banners.push({ geo: clothGeo, basePos, phase: i * 1.37 })
    group.add(cairnGroup)
  }

  // -----------------------------------------------------------------
  // COLLISION & QUERY HELPERS
  // -----------------------------------------------------------------
  const sampleSurfaceAt = (
    x: number,
    z: number,
    dynamicState?: DynamicTerrainState
  ): SurfaceSample => {
    const sandY = sampleDuneHeight(x, z, dynamicState)
    let bestY = sandY
    let isRock = false
    let mesaId = -1

    for (let i = 0; i < mesas.length; i++) {
      const m = mesas[i]
      const dx = x - m.x
      const dz = z - m.z
      const maxCheck = m.outerRadius * 1.85
      if (dx * dx + dz * dz > maxCheck * maxCheck) continue
      const prof = evaluateMesaProfile(dx, dz, m)
      if (prof > -100) {
        const rockY = m.baseY + prof
        if (rockY > bestY) {
          bestY = rockY
          isRock = true
          mesaId = m.id
        }
      }
    }

    return { height: bestY, isRock, isSafe: isRock, mesaId }
  }

  const _normTmp = new THREE.Vector3()
  const sampleSurfaceNormal = (
    x: number,
    z: number,
    dynamicState: DynamicTerrainState,
    target: THREE.Vector3 = _normTmp
  ): THREE.Vector3 => {
    const center = sampleSurfaceAt(x, z, dynamicState)
    if (!center.isRock) {
      return sampleDuneNormal(x, z, dynamicState, target)
    }
    const eps = 0.65
    const hL = sampleSurfaceAt(x - eps, z, dynamicState).height
    const hR = sampleSurfaceAt(x + eps, z, dynamicState).height
    const hD = sampleSurfaceAt(x, z - eps, dynamicState).height
    const hU = sampleSurfaceAt(x, z + eps, dynamicState).height
    return target.set(hL - hR, 2.0 * eps, hD - hU).normalize()
  }

  const isPointSafeFromWorm = (x: number, z: number, margin = 0): boolean => {
    for (let i = 0; i < mesas.length; i++) {
      const m = mesas[i]
      const dx = x - m.x
      const dz = z - m.z
      const safeR = m.outerRadius + margin
      if (dx * dx + dz * dz < safeR * safeR) {
        if (margin > 0) return true
        const prof = evaluateMesaProfile(dx, dz, m)
        if (prof > 0.35) return true
      }
    }
    return false
  }

  const getNearestSanctuaryPos = (
    x: number,
    z: number,
    out: THREE.Vector3 = new THREE.Vector3()
  ): THREE.Vector3 => {
    let bestMesa = mesas[0]
    let bestDistSq = Infinity
    for (let i = 0; i < mesas.length; i++) {
      const m = mesas[i]
      const dx = x - m.x
      const dz = z - m.z
      const d2 = dx * dx + dz * dz
      if (d2 < bestDistSq) {
        bestDistSq = d2
        bestMesa = m
      }
    }
    const spawnOffset = bestMesa.isMonolith ? 7.5 : 0
    const sx = bestMesa.x + spawnOffset
    const sz = bestMesa.z + spawnOffset
    const sy = sampleSurfaceAt(sx, sz).height
    return out.set(sx, sy, sz)
  }

  const getNearestUnawakenedMonolith = (x: number, z: number) => {
    let best: MonolithShrine | null = null
    let bestDist = Infinity
    for (const mono of monoliths) {
      if (mono.awakened) continue
      const d = Math.hypot(mono.x - x, mono.z - z)
      if (d < bestDist) {
        bestDist = d
        best = mono
      }
    }
    return best ? { monolith: best, distance: bestDist } : null
  }

  const getInteractableMonolith = (x: number, z: number): MonolithShrine | null => {
    for (const mono of monoliths) {
      if (mono.awakened) continue
      const d = Math.hypot(mono.x - x, mono.z - z)
      if (d < 13.5) return mono
    }
    return null
  }

  const awakenMonolith = (id: number): MonolithShrine | null => {
    const mono = monoliths.find((m) => m.id === id)
    if (!mono || mono.awakened) return null
    mono.awakened = true
    return mono
  }

  const getAwakenedCount = () => {
    let c = 0
    for (const m of monoliths) if (m.awakened) c++
    return c
  }

  return {
    group,
    mesas,
    monoliths,
    sampleSurfaceAt,
    sampleSurfaceNormal,
    isPointSafeFromWorm,
    getNearestSanctuaryPos,
    getNearestUnawakenedMonolith,
    getInteractableMonolith,
    awakenMonolith,
    getAwakenedCount,

    update(dt, time, env) {
      const clampedDt = Math.min(dt, 0.05)

      // Animate monolith shrines & beacons (glow pops vividly during indigo night & sandstorms!)
      const nightPop = 1.0 + env.nightFactor * 1.45 + env.haboobIntensity * 0.5
      for (const mono of monoliths) {
        if (mono.awakened) {
          mono.awakenAnim = Math.min(1, mono.awakenAnim + clampedDt * 0.85)
        }
        const a = mono.awakenAnim
        mono.coreMesh.rotation.y = time * (0.65 + a * 2.1) + mono.id
        mono.coreMesh.rotation.x = Math.sin(time * 1.2 + mono.id) * 0.25
        mono.coreMesh.position.y = 2.4 + Math.sin(time * 2.2 + mono.id) * 0.35 + a * 1.2

        mono.ringGroup.rotation.y = time * (0.18 + a * 1.35) + mono.id
        mono.ringGroup.rotation.z = Math.sin(time * 0.55 + mono.id) * 0.16

        if (mono.awakened) {
          mono.coreMat.emissive.set('#6de2ff')
          mono.coreMat.emissiveIntensity = (2.4 + Math.sin(time * 5.0) * 0.4) * nightPop
          mono.beaconMat.color.set('#7be6ff')
          mono.beaconMat.opacity = Math.min(0.45, (0.18 + a * 0.16) * (0.85 + env.nightFactor * 0.5))
          mono.beaconMesh.scale.set(1.0 + a * 0.45, 1.0, 1.0 + a * 0.45)
          mono.pointLight.color.set('#74e0ff')
          mono.pointLight.intensity = (14.0 + a * 18.0) * nightPop
        } else {
          const pulse = 0.65 + 0.35 * Math.sin(time * 2.4 + mono.id * 1.7)
          mono.coreMat.emissiveIntensity = (0.6 + pulse * 0.65) * nightPop
          mono.beaconMat.opacity = (0.055 + pulse * 0.035) * nightPop
          mono.pointLight.intensity = (4.5 + pulse * 3.5) * nightPop
        }
      }

      // Animate wind-tattered cloth banners flapping hard in the sirocco / haboob!
      const windAmp = 1.0 + env.haboobIntensity * 1.25
      for (const b of banners) {
        const attr = b.geo.attributes.position as THREE.BufferAttribute
        const arr = attr.array as Float32Array
        const base = b.basePos
        for (let i = 0; i < attr.count; i++) {
          const i3 = i * 3
          const bx = base[i3]
          const by = base[i3 + 1]
          const t = Math.min(Math.max(bx / 3.4, 0), 1)
          const wave =
            Math.sin(t * 7.0 - time * (9.5 * windAmp) + b.phase) * 0.34 * t * windAmp
          const flutter =
            Math.cos(t * 13.0 - time * (15.0 * windAmp) + by * 4.0) * 0.09 * t * t
          arr[i3] = bx
          arr[i3 + 1] = by - t * t * 0.25 + flutter * 0.5
          arr[i3 + 2] = wave + flutter
        }
        attr.needsUpdate = true
        b.geo.computeVertexNormals()
      }
    },

    dispose() {
      rockMap.dispose()
      rockBump.dispose()
      for (const d of disposables) {
        d.dispose()
      }
    },
  }
}
