import * as THREE from 'three'
import { RIDE_TUNING, WORM_TUNING } from '../world/constants'
import {
  type DynamicTerrainState,
  MAX_CRATERS,
  MAX_WAKE_POINTS,
  sampleBaseDuneHeight,
  sampleDuneHeight,
  wrapAngle,
} from '../world/duneMath'
import type { ModelLibrary, ModelPart } from '../assets/models'
import type { Outpost } from '../world/outposts'
import type { SandParticlePool } from '../world/particleSystem'
import { type BackRing, fallbackProfile, measureRing, type RingProfile, ringTopAt } from './wormBack'
import { createWormSand } from './wormSand'
import { createWormSkin } from './wormSkin'

/**
 * Worm life cycle:
 *   patrol -> listening (pump thumping) -> approaching -> breaching -> submerging
 *   (U-turn underground) -> stunned (crawling on the surface; the player can hook on)
 *   -> ridden -> diving -> patrol
 * A loud player on sand is hunted instead: patrol -> hunting -> breaching at the player.
 * A stunned worm that is not mounted in time, or whose maw catches the player, dives.
 */
export type WormPhase =
  | 'patrol'
  | 'listening'
  | 'approaching'
  | 'hunting'
  | 'breaching'
  | 'submerging'
  | 'stunned'
  | 'ridden'
  | 'diving'

export interface WormTelemetry {
  phase: WormPhase
  headPos: THREE.Vector3
  distanceToPlayer: number
  tremorIntensity: number // 0..1 continuous ground rumble
  breachDrama: number // 0..1 cinematic camera / FOV drama
  dustOcclude: number // 0..1 sun-blotting dust cloud factor
  /** Any part of the body is above the sand */
  isAboveGround: boolean
  /** The player is beside a stunned worm's flank and can hook on */
  canMount: boolean
  /** Seconds before a stunned worm dives */
  stunRemaining: number
  /** 0..1 stamina left while ridden */
  rideEnergy: number
  /** Seconds before a listening worm commits to the pump */
  lureRemaining: number
  /** Stunned: nearest grip point on the flank, and its horizontal distance from the player */
  gripPos: THREE.Vector3
  gripDistance: number
  /** Hunting: the worm has committed to a spot and a funnel is opening there */
  huntCommitted: boolean
}

export interface WormMountPose {
  position: THREE.Vector3
  forward: THREE.Vector3
  velocity: THREE.Vector3
  /** -1..1 how hard the rider is turning the worm (right positive), smoothed */
  turn: number
  /** Where the rider's two lines hook into the worm: ahead of the seat, one on each side of
   * its back (the rider's -x side first) */
  anchors: [THREE.Vector3, THREE.Vector3]
  /** Height of the worm's solid back at a spot near the rider (-Infinity past its sides) */
  backAt: (x: number, z: number) => number
  /** Steepest rise from the seat to the body behind it; the camera looks over that */
  rearSlope: number
}

export interface WormCallbacks {
  onBreachErupt: (pos: THREE.Vector3) => void
  onBreachSlam: (pos: THREE.Vector3) => void
  onBuryPump: () => void
  /** The worm resurfaced after the slam and can be mounted */
  onStunned: (pos: THREE.Vector3) => void
  /** The player walked into a stunned worm's maw; (dirX, dirZ) is the throw direction */
  onMawThrow: (dirX: number, dirZ: number) => void
  /** Ride stamina ran out; the worm is diving with the player still on it */
  onRideExhausted: () => void
  /** The player was standing on sand where a hunting worm erupted */
  onSwallowPlayer: () => void
}

export interface WormUpdateContext {
  playerPos: THREE.Vector3
  /** Position of a thumping pump, or null when none is active */
  pumpPos: THREE.Vector3 | null
  /** Ridden only: -1 (left) .. 1 (right) */
  steer: number
  /** Ridden only: -1 rein in, 0 cruise, 1 spur */
  throttle: number
  /** 0..1 footstep noise; loud players on sand get hunted */
  playerNoise: number
  playerOnRock: boolean
  /** Nearest rock outpost, which a surfaced worm steers around */
  nearestOutpost: (x: number, z: number) => Outpost
  dynamicState: DynamicTerrainState
  particles: SandParticlePool
  callbacks: WormCallbacks
}

export interface SandWorm {
  group: THREE.Group
  /** Settles once the worm's textures have loaded (or failed to) */
  texturesReady: Promise<void>
  /** Sand pouring off the worm: drawn with the airborne dust, not with the body */
  sandGroup: THREE.Group
  telemetry: WormTelemetry
  update: (dt: number, time: number, ctx: WormUpdateContext) => void
  /** Hook onto a stunned worm. Returns false if the player is not in reach. */
  mount: () => boolean
  /** Let go; the worm dives. */
  dismount: () => void
  /** Where the rider sits this frame. */
  getMountPose: (out: WormMountPose) => void
  /** Swap the built-in shapes for the Blender models once they have loaded. */
  applyModels: (lib: ModelLibrary) => void
  dispose: () => void
}

function createWormArmorTextures(): {
  map: THREE.CanvasTexture
  bumpMap: THREE.CanvasTexture
  roughnessMap: THREE.CanvasTexture
} {
  const w = 512
  const h = 512
  const cCol = document.createElement('canvas')
  cCol.width = w
  cCol.height = h
  const ctx = cCol.getContext('2d')!

  // Deep ancient weathered desert chitin / volcanic bronze-ochre base
  const grad = ctx.createLinearGradient(0, 0, 0, h)
  grad.addColorStop(0, '#46382c')
  grad.addColorStop(0.35, '#5b4837')
  grad.addColorStop(0.7, '#3f3227')
  grad.addColorStop(1, '#2b221a')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, w, h)

  // Overlapping vertical armor plate seams & deep desert erosion scars
  for (let i = 0; i < 18; i++) {
    const x = (i / 18) * w
    ctx.fillStyle = 'rgba(22, 16, 12, 0.55)'
    ctx.fillRect(x, 0, 4, h)
    ctx.fillStyle = 'rgba(182, 150, 108, 0.22)'
    ctx.fillRect(x + 4, 0, 3, h)
  }

  // Pale caked desert dust settled in crevices & scarred ridges
  for (let i = 0; i < 1600; i++) {
    const x = Math.random() * w
    const y = Math.random() * h
    const len = 6 + Math.random() * 34
    const thick = 1 + Math.random() * 4
    const pick = Math.random()
    if (pick < 0.52) {
      ctx.fillStyle = `rgba(198, 168, 125, ${0.08 + Math.random() * 0.22})`
    } else if (pick < 0.82) {
      ctx.fillStyle = `rgba(34, 26, 20, ${0.14 + Math.random() * 0.22})`
    } else {
      ctx.fillStyle = `rgba(130, 96, 66, ${0.14 + Math.random() * 0.16})`
    }
    ctx.fillRect(x, y, thick, len)
  }

  // Heavy horizontal dust caking near plate overlaps
  ctx.fillStyle = 'rgba(208, 180, 138, 0.28)'
  ctx.fillRect(0, 0, w, 46)
  ctx.fillRect(0, h - 54, w, 54)

  const map = new THREE.CanvasTexture(cCol)
  map.colorSpace = THREE.SRGBColorSpace
  map.wrapS = THREE.RepeatWrapping
  map.wrapT = THREE.RepeatWrapping
  map.repeat.set(3, 1)

  // High-relief bump map for scarred chitin plates
  const cBump = document.createElement('canvas')
  cBump.width = w
  cBump.height = h
  const bctx = cBump.getContext('2d')!
  bctx.fillStyle = '#7c7c7c'
  bctx.fillRect(0, 0, w, h)
  for (let i = 0; i < 18; i++) {
    const x = (i / 18) * w
    bctx.fillStyle = '#1d1d1d'
    bctx.fillRect(x, 0, 5, h)
    bctx.fillStyle = '#d4d4d4'
    bctx.fillRect(x + 5, 0, 5, h)
  }
  for (let i = 0; i < 1400; i++) {
    const x = Math.random() * w
    const y = Math.random() * h
    bctx.fillStyle = Math.random() > 0.5 ? 'rgba(235,235,235,0.28)' : 'rgba(25,25,25,0.28)'
    bctx.fillRect(x, y, 2 + Math.random() * 3, 8 + Math.random() * 28)
  }

  const bumpMap = new THREE.CanvasTexture(cBump)
  bumpMap.wrapS = THREE.RepeatWrapping
  bumpMap.wrapT = THREE.RepeatWrapping
  bumpMap.repeat.set(3, 1)

  // Roughness map (caked dust is super matte, worn chitin ridges slightly sheen)
  const cRough = document.createElement('canvas')
  cRough.width = w
  cRough.height = h
  const rctx = cRough.getContext('2d')!
  rctx.fillStyle = '#d8d8d8'
  rctx.fillRect(0, 0, w, h)
  for (let i = 0; i < 500; i++) {
    rctx.fillStyle = 'rgba(130,130,130,0.3)'
    rctx.fillRect(Math.random() * w, Math.random() * h, 6 + Math.random() * 16, 12 + Math.random() * 32)
  }
  const roughnessMap = new THREE.CanvasTexture(cRough)
  roughnessMap.wrapS = THREE.RepeatWrapping
  roughnessMap.wrapT = THREE.RepeatWrapping
  roughnessMap.repeat.set(3, 1)

  return { map, bumpMap, roughnessMap }
}

const SEGMENT_COUNT = 46
const SEGMENT_SPACING = 4.35 // ~200m total length
const MAX_RADIUS = 10.6 // ~21m diameter
/** Segment the rider sits on, and the flank range the player can hook onto */
const MOUNT_SEGMENT_IDX = 6
/** The rider stands on the raised rear edge of that ring (fraction of a ring from its middle) */
const SEAT_ALONG = -0.27
/** Seconds after surfacing when the grips work no matter what */
const BACK_CLEAR_TIMEOUT = 5
/** The rider's hooks: which ring, how far along it, and how far round from the crest (radians) */
const HOOK_SEGMENT_IDX = MOUNT_SEGMENT_IDX - 1
const HOOK_ALONG = -0.46
const HOOK_SPREAD = 0.34
/** Under the rider's boots and trailing cloak: [forward, sideways] metres from the seat */
const SEAT_FOOTPRINT = [
  [0, 0], [0, 0.22], [0, -0.22], [0.3, 0.14], [0.3, -0.14], [0.55, 0], [-0.3, 0.14], [-0.3, -0.14], [-0.55, 0],
]
/** Every other body ring is turned, so plates don't line up */
const ringRoll = (i: number) => (i % 2) * 0.31
const MOUNT_SEGMENT_MIN = 3
const MOUNT_SEGMENT_MAX = 20

export function createSandWorm(low = false): SandWorm {
  const group = new THREE.Group()
  const skin = createWormSkin(low)
  const wormSand = createWormSand(SEGMENT_COUNT, low)
  /** Particle counts, thinned out on phones */
  const amountOf = (n: number) => Math.round(low ? n * 0.55 : n)
  const { map, bumpMap, roughnessMap } = createWormArmorTextures()

  const armorMat = new THREE.MeshStandardMaterial({
    map,
    bumpMap,
    bumpScale: 0.45,
    roughnessMap,
    roughness: 0.9,
    metalness: 0.08,
  })

  const dustyRidgeMat = new THREE.MeshStandardMaterial({
    color: '#9c7e5a',
    bumpMap,
    bumpScale: 0.35,
    roughness: 0.95,
    metalness: 0.04,
  })

  const darkJointMat = new THREE.MeshStandardMaterial({
    color: '#251c16',
    roughness: 0.95,
    metalness: 0.05,
  })

  const gulletMat = new THREE.MeshStandardMaterial({
    color: '#140c0a',
    roughness: 0.95,
    metalness: 0.0,
    side: THREE.DoubleSide,
  })

  const innerLipMat = new THREE.MeshStandardMaterial({
    color: '#4e2f24',
    roughness: 0.85,
    metalness: 0.05,
    side: THREE.DoubleSide,
  })

  const toothMat = new THREE.MeshStandardMaterial({
    color: '#efe3cb',
    roughness: 0.38,
    metalness: 0.14,
  })

  // -----------------------------------------------------------------
  // BODY SEGMENTS (INSTANCED)
  // -----------------------------------------------------------------
  // Each segment is an empty Object3D used only as a transform. The armor parts of all
  // body segments are drawn with five InstancedMeshes (one per geometry/material pair)
  // instead of ~500 individual meshes. Segment 0 is the head and owns real child meshes.
  const segments: THREE.Object3D[] = []
  const segmentRadii: number[] = []

  // Shared geometries; cylinder axis aligned along local Z (+Z is forward toward head)
  const mainRingGeo = new THREE.CylinderGeometry(1.06, 0.94, 1.38, 20, 1, false)
  mainRingGeo.rotateX(Math.PI / 2)

  const flangeGeo = new THREE.CylinderGeometry(1.13, 1.02, 0.56, 20, 1, true)
  flangeGeo.rotateX(Math.PI / 2)

  const jointGeo = new THREE.CylinderGeometry(0.89, 0.89, 0.95, 16)
  jointGeo.rotateX(Math.PI / 2)

  const ridgePlateGeo = new THREE.BoxGeometry(0.28, 0.24, 1.18)

  interface InstancedPart {
    mesh: THREE.InstancedMesh
    segIndex: number[] // which segment each instance belongs to
    local: THREE.Matrix4[] // instance transform relative to its segment
  }
  const partBuilders: { geo: THREE.BufferGeometry; mat: THREE.Material; shadow: boolean; segIndex: number[]; local: THREE.Matrix4[] }[] = []
  const makePart = (geo: THREE.BufferGeometry, mat: THREE.Material, shadow: boolean) => {
    const b = { geo, mat, shadow, segIndex: [] as number[], local: [] as THREE.Matrix4[] }
    partBuilders.push(b)
    return b
  }
  const ringPart = makePart(mainRingGeo, armorMat, true)
  const flangePart = makePart(flangeGeo, dustyRidgeMat, false)
  const jointPart = makePart(jointGeo, darkJointMat, false)
  const scuteArmorPart = makePart(ridgePlateGeo, armorMat, false)
  const scuteDustyPart = makePart(ridgePlateGeo, dustyRidgeMat, false)

  const _localObj = new THREE.Object3D()
  const addLocal = (
    part: (typeof partBuilders)[number],
    segIdx: number,
    pos: [number, number, number],
    rotZ: number,
    scale: [number, number, number]
  ) => {
    _localObj.position.set(pos[0], pos[1], pos[2])
    _localObj.rotation.set(0, 0, rotZ)
    _localObj.scale.set(scale[0], scale[1], scale[2])
    _localObj.updateMatrix()
    part.segIndex.push(segIdx)
    part.local.push(_localObj.matrix.clone())
  }

  for (let i = 0; i < SEGMENT_COUNT; i++) {
    const t = i / (SEGMENT_COUNT - 1)
    // Thick head and upper torso, tapering toward the tail
    let radius = MAX_RADIUS
    if (i === 0) {
      radius = MAX_RADIUS * 1.08
    } else if (t < 0.28) {
      radius = MAX_RADIUS * (1.03 - t * 0.18)
    } else {
      const tailT = (t - 0.28) / 0.72
      radius = MAX_RADIUS * (0.98 - Math.pow(tailT, 1.45) * 0.68)
    }
    segmentRadii.push(radius)

    const seg = new THREE.Object3D()
    seg.matrixAutoUpdate = false

    if (i > 0) {
      addLocal(ringPart, i, [0, 0, 0], 0, [radius, radius, SEGMENT_SPACING * 0.85])
      addLocal(flangePart, i, [0, 0, -SEGMENT_SPACING * 0.25], 0, [radius, radius, SEGMENT_SPACING * 0.42])
      addLocal(jointPart, i, [0, 0, -SEGMENT_SPACING * 0.52], 0, [radius, radius, SEGMENT_SPACING * 0.45])

      // Dorsal and lateral keel scutes
      const scuteCount = i < 24 ? 8 : 6
      for (let k = 0; k < scuteCount; k++) {
        const ang = (k / scuteCount) * Math.PI * 2 + (i % 2) * 0.22
        const rOut = radius * 1.04
        addLocal(
          k % 2 === 0 ? scuteArmorPart : scuteDustyPart,
          i,
          [Math.cos(ang) * rOut, Math.sin(ang) * rOut, 0],
          ang - Math.PI / 2,
          [radius * 0.34, radius * 0.13, SEGMENT_SPACING * 0.88]
        )
      }
    }

    group.add(seg)
    segments.push(seg)
  }

  const instancedParts: InstancedPart[] = partBuilders.map((b) => {
    const mesh = new THREE.InstancedMesh(b.geo, b.mat, b.local.length)
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    mesh.castShadow = b.shadow
    mesh.receiveShadow = true
    // Instances span ~200m and move every frame; the geometry-based bounds would be wrong
    mesh.frustumCulled = false
    group.add(mesh)
    return { mesh, segIndex: b.segIndex, local: b.local }
  })

  const _instMat = new THREE.Matrix4()
  const _hiddenMat = new THREE.Matrix4().makeScale(0, 0, 0)

  /** Push every segment's transform/visibility into the instanced body meshes. */
  const syncBodyInstances = () => {
    for (let i = 0; i < SEGMENT_COUNT; i++) segments[i].updateMatrix()
    for (const part of instancedParts) {
      for (let k = 0; k < part.local.length; k++) {
        const seg = segments[part.segIndex[k]]
        if (seg.visible) {
          _instMat.multiplyMatrices(seg.matrix, part.local[k])
          part.mesh.setMatrixAt(k, _instMat)
        } else {
          part.mesh.setMatrixAt(k, _hiddenMat)
        }
      }
      part.mesh.instanceMatrix.needsUpdate = true
    }
  }

  // -----------------------------------------------------------------
  // BUILD CAVERNOUS CIRCULAR MAW WITH FLARING PLATES & JAGGED TEETH
  // -----------------------------------------------------------------
  const headSeg = segments[0]
  const headRadius = segmentRadii[0]

  // Outer armored head cowl
  const headCowlGeo = new THREE.CylinderGeometry(
    headRadius * 1.14,
    headRadius * 0.98,
    SEGMENT_SPACING * 1.65,
    24,
    1,
    true
  )
  headCowlGeo.rotateX(Math.PI / 2)
  const headCowl = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(headCowlGeo, armorMat)
  headCowl.position.z = SEGMENT_SPACING * 0.25
  headCowl.castShadow = true
  headCowl.receiveShadow = true
  headSeg.add(headCowl)

  // Deep cavernous dark gullet funnel inside the maw
  const gulletGeo = new THREE.CylinderGeometry(
    headRadius * 0.95,
    headRadius * 0.28,
    SEGMENT_SPACING * 4.8,
    22,
    1,
    true
  )
  gulletGeo.rotateX(Math.PI / 2)
  const gullet = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(gulletGeo, gulletMat)
  gullet.position.z = -SEGMENT_SPACING * 1.4
  headSeg.add(gullet)

  // Muscular pale-reddish inner oral rim ring
  const innerRimGeo = new THREE.TorusGeometry(headRadius * 0.96, headRadius * 0.16, 12, 24)
  const innerRim = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(innerRimGeo, innerLipMat)
  innerRim.position.z = SEGMENT_SPACING * 0.95
  headSeg.add(innerRim)

  // 10 massive flaring armored jaw petals around the circular maw
  const jawPetals: THREE.Group[] = []
  const petalMeshes: THREE.Mesh<THREE.BufferGeometry, THREE.Material>[] = []
  const petalGeo = new THREE.ConeGeometry(headRadius * 0.42, headRadius * 0.95, 5)
  petalGeo.rotateX(Math.PI / 2)
  petalGeo.translate(0, 0, headRadius * 0.35)

  for (let p = 0; p < 10; p++) {
    const ang = (p / 10) * Math.PI * 2
    const pivot = new THREE.Group()
    pivot.position.set(
      Math.cos(ang) * headRadius * 0.98,
      Math.sin(ang) * headRadius * 0.98,
      SEGMENT_SPACING * 0.92
    )
    // Apply z (spin around the ring) first, then y in the petal's own frame,
    // so rotation.y opens every petal radially outward instead of all of
    // them tilting the same way (which folded half of them across the teeth).
    pivot.rotation.order = 'ZYX'
    pivot.rotation.z = ang

    const petalMesh = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(
      petalGeo,
      p % 2 === 0 ? armorMat : dustyRidgeMat
    )
    petalMesh.scale.set(0.65, 1.0, 1.0)
    petalMesh.castShadow = true
    pivot.add(petalMesh)
    petalMeshes.push(petalMesh)
    headSeg.add(pivot)
    jawPetals.push(pivot)
  }

  // Three concentric rings of teeth
  const toothGeo = new THREE.ConeGeometry(0.45, 3.8, 5)
  toothGeo.translate(0, 1.9, 0) // Tip points +Y

  const toothRings: THREE.Group[] = []
  const toothMeshes: THREE.Mesh<THREE.BufferGeometry, THREE.Material>[] = []
  const ringConfigs = [
    { count: 32, rScale: 0.96, zOffset: SEGMENT_SPACING * 1.02, toothScale: 1.08, tiltIn: 0.48 },
    { count: 28, rScale: 0.78, zOffset: SEGMENT_SPACING * 0.58, toothScale: 0.92, tiltIn: 0.68 },
    { count: 22, rScale: 0.58, zOffset: SEGMENT_SPACING * 0.12, toothScale: 0.74, tiltIn: 0.85 },
  ]

  for (const cfg of ringConfigs) {
    const ringGroup = new THREE.Group()
    ringGroup.position.z = cfg.zOffset
    for (let k = 0; k < cfg.count; k++) {
      const ang = (k / cfg.count) * Math.PI * 2 + cfg.zOffset * 0.3
      const toothPivot = new THREE.Group()
      toothPivot.position.set(
        Math.cos(ang) * headRadius * cfg.rScale,
        Math.sin(ang) * headRadius * cfg.rScale,
        0
      )
      // Orient tooth radially inward toward maw center & angled slightly forward/inward
      toothPivot.rotation.z = ang + Math.PI / 2
      toothPivot.rotation.x = cfg.tiltIn + (k % 3) * 0.08

      const scaleJitter = cfg.toothScale * (0.78 + ((k * 37) % 10) * 0.045)
      const tooth = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(toothGeo, toothMat)
      toothMeshes.push(tooth)
      tooth.scale.set(scaleJitter * 0.85, scaleJitter, scaleJitter * 0.85)
      toothPivot.add(tooth)
      ringGroup.add(toothPivot)
    }
    headSeg.add(ringGroup)
    toothRings.push(ringGroup)
  }

  // -----------------------------------------------------------------
  // BLENDER MODELS: swapped in when public/models/worm.glb has loaded
  // -----------------------------------------------------------------
  let modelsApplied = false
  // The armour's true surface, so a rider stands on it and nothing sinks in
  let ringProfile: RingProfile = fallbackProfile
  let ringRolls = false
  const _backRing: BackRing = { matrix: new THREE.Matrix4(), radius: 1, length: SEGMENT_SPACING, roll: 0 }

  /** Height of the worm's back at (x, z) on the rings around the seat */
  const backAt = (x: number, z: number): number => {
    let top = -Infinity
    for (let i = MOUNT_SEGMENT_IDX - 2; i <= MOUNT_SEGMENT_IDX + 2; i++) {
      _backRing.matrix = segments[i].matrix
      _backRing.radius = segmentRadii[i]
      _backRing.roll = ringRolls ? ringRoll(i) : 0
      top = Math.max(top, ringTopAt(_backRing, ringProfile, x, z))
    }
    return top
  }
  const sharedGeometry = new Set<THREE.BufferGeometry>()
  const applyModels = (lib: ModelLibrary) => {
    const seg = lib.get('WormSegment')
    const joint = lib.get('WormJoint')
    const tail = lib.get('WormTail')
    const cowl = lib.get('WormCowl')
    const gul = lib.get('WormGullet')
    const gum = lib.get('WormGum')
    const petal = lib.get('WormPetal')
    const tooth = lib.get('WormTooth')
    if (modelsApplied || !seg || !joint || !tail || !cowl || !gul || !gum || !petal || !tooth) return
    modelsApplied = true
    for (const p of lib.values()) sharedGeometry.add(p.geometry)
    for (const p of [seg, joint, tail, cowl, gul, gum, petal]) skin.apply(p.material)
    ringProfile = measureRing(seg.geometry)
    ringRolls = true

    // Body: one armoured ring + one joint per segment, and the tail on the last one
    for (const part of instancedParts) {
      group.remove(part.mesh)
      part.mesh.dispose()
    }
    instancedParts.length = 0
    const addInstanced = (p: ModelPart, shadow: boolean, segs: number[], roll: (i: number) => number) => {
      const mesh = new THREE.InstancedMesh(p.geometry, p.material, segs.length)
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      mesh.castShadow = shadow
      mesh.receiveShadow = true
      mesh.frustumCulled = false
      group.add(mesh)
      const local = segs.map((i) => {
        _localObj.position.set(0, 0, 0)
        _localObj.rotation.set(0, 0, roll(i))
        _localObj.scale.set(segmentRadii[i], segmentRadii[i], SEGMENT_SPACING)
        _localObj.updateMatrix()
        return _localObj.matrix.clone()
      })
      instancedParts.push({ mesh, segIndex: segs, local })
    }
    const bodySegs = Array.from({ length: SEGMENT_COUNT - 1 }, (_, k) => k + 1)
    addInstanced(seg, true, bodySegs, ringRoll)
    addInstanced(joint, false, bodySegs, () => 0)
    addInstanced(tail, true, [SEGMENT_COUNT - 1], () => 0)

    // Head: the model parts are authored in head-segment metres
    headCowl.geometry = cowl.geometry
    headCowl.material = cowl.material
    headCowl.position.set(0, 0, 0)
    gullet.geometry = gul.geometry
    gullet.material = gul.material
    gullet.position.set(0, 0, 0)
    innerRim.geometry = gum.geometry
    innerRim.material = gum.material
    innerRim.position.set(0, 0, 0)
    for (const m of petalMeshes) {
      m.geometry = petal.geometry
      m.material = petal.material
      m.scale.set(1, 1, 1)
    }
    for (const m of toothMeshes) {
      m.geometry = tooth.geometry
      m.material = tooth.material
    }
    syncBodyInstances()
  }

  // -----------------------------------------------------------------
  // GRIP MARKERS: glowing bands over the flank while the worm is stunned, so it's
  // obvious where to hook on (beside the body, not at the head)
  // -----------------------------------------------------------------
  const GRIP_SEGMENTS = [4, 7, 10, 13, 16, 19]
  // Solid bands (not additive, which washes out against bright sand) plus a tall
  // light beam above each grip that is visible from across the dunes.
  const gripMat = new THREE.MeshBasicMaterial({ color: '#ffb347', transparent: true, opacity: 1 })
  const beamMat = new THREE.MeshBasicMaterial({
    color: '#ffd27a',
    transparent: true,
    opacity: 0.35,
    depthWrite: false,
    side: THREE.DoubleSide,
  })
  const gripGeo = new THREE.TorusGeometry(1.1, 0.06, 6, 32, Math.PI)
  const beamGeo = new THREE.CylinderGeometry(0.45, 0.9, 34, 10, 1, true)
  beamGeo.translate(0, 17, 0)
  const gripMarkers = GRIP_SEGMENTS.map(() => {
    const band = new THREE.Mesh(gripGeo, gripMat)
    band.matrixAutoUpdate = false
    band.visible = false
    band.frustumCulled = false
    group.add(band)
    const beam = new THREE.Mesh(beamGeo, beamMat)
    beam.visible = false
    beam.frustumCulled = false
    group.add(beam)
    return { band, beam }
  })
  const _gripScale = new THREE.Matrix4()

  const updateGripMarkers = (time: number) => {
    const show = phase === 'stunned'
    const pulse = 0.5 + 0.5 * Math.sin(time * 6)
    gripMat.opacity = canMount ? 1 : 0.7 + pulse * 0.3
    gripMat.color.set(canMount ? '#fff4c2' : '#ffb347')
    beamMat.opacity = canMount ? 0.55 : 0.22 + pulse * 0.18
    for (let k = 0; k < gripMarkers.length; k++) {
      const i = GRIP_SEGMENTS[k]
      const { band, beam } = gripMarkers[k]
      const visible = show && segments[i].visible
      band.visible = visible
      beam.visible = visible
      if (!visible) continue
      const r = segmentRadii[i]
      _gripScale.makeScale(r, r, r * 4)
      band.matrix.multiplyMatrices(segments[i].matrix, _gripScale)
      beam.position.copy(segments[i].position)
      beam.position.y += r
    }
  }

  group.visible = false

  // -----------------------------------------------------------------
  // STATE
  // -----------------------------------------------------------------
  let phase: WormPhase = 'patrol'
  // Horizontal head state shared by every phase. Heading is atan2(z, x), so the
  // direction of travel is (cos h, sin h) in the XZ plane.
  // Start patrolling ~210m out so the wake is visible straight away.
  const subPos = new THREE.Vector2(135, -185)
  let subHeading = Math.PI * 0.65
  let subSpeed: number = WORM_TUNING.patrolSpeed
  let patrolAngle = 0.4
  let wakeDustAccum = 0
  let breachSandAccum = 0
  let breachDustAccum = 0
  let craterCursor = 0

  // Breach arc
  const breachOrigin = new THREE.Vector3()
  const breachDir = new THREE.Vector2(1, 0)
  let breachBaseY = 0
  let breachArcDist = 0 // head position along the breach path parameter
  let breachSlammed = false
  let breachBuriedPump = false
  let breachPeakHeight = 82
  let breachSpan = 96
  let breachSpeed = 48
  let uTurnSide = 1 // which way the underground U-turn bends (+1 / -1)

  // Pump lure and player hunting
  let lureTimer = 0
  let quietTimer = 0
  let huntCooldown = 0 // after a dive it ignores footsteps for a moment
  let huntCommitted = false
  const huntTarget = new THREE.Vector2()

  // Surface phases (stunned / ridden / diving)
  let stunTimer = 0
  let rideEnergy = 1
  let smoothSteer = 0
  let headDepth = 0 // head center relative to the local dune surface
  let diveSinkSpeed = 0
  let diveTimer = 0
  let canMount = false
  let gripDistance = Infinity

  let dustOcclude = 0
  let breachDrama = 0
  let surfacedFor = 0 // seconds since it came up stunned, still shedding sand

  const headWorldPos = new THREE.Vector3(subPos.x, sampleBaseDuneHeight(subPos.x, subPos.y) - 8, subPos.y)

  // Wake path: ring buffer of head positions spaced WAKE_STEP apart (newest first).
  // Wake points are sampled at fixed distances along it every frame, so the swell
  // glides continuously instead of hopping from sample to sample.
  const WAKE_STEP = 2.0
  const WAKE_HISTORY = 64
  const wakeHist: THREE.Vector2[] = []
  for (let i = 0; i < WAKE_HISTORY; i++) wakeHist.push(new THREE.Vector2())
  let wakeNewest = 0
  // How high the sand domes over the worm: 1 swimming beneath it. On the surface the body
  // parts the sand instead, or the dome would wash over whoever is riding
  let wakeSwell = 1
  const wakeTip = new THREE.Vector2()
  // Long, low bow swell (overlapping bumps read as one ridge) then a collapsing trench
  const WAKE_LAYOUT: { d: number; radius: number; intensity: number }[] = [
    { d: 0, radius: 15, intensity: 2.1 },
    { d: 7, radius: 16, intensity: 2.5 },
    { d: 14, radius: 16, intensity: 2.2 },
    { d: 21, radius: 15, intensity: 1.5 },
    { d: 30, radius: 15, intensity: -2.4 },
    { d: 42, radius: 16, intensity: -2.8 },
    { d: 56, radius: 17, intensity: -2.4 },
    { d: 72, radius: 18, intensity: -1.8 },
    { d: 90, radius: 19, intensity: -1.1 },
    { d: 110, radius: 20, intensity: -0.5 },
  ]
  const _wakeSample = new THREE.Vector2()

  const resetWake = (x: number, z: number, heading: number) => {
    wakeTip.set(x, z)
    wakeNewest = 0
    for (let i = 0; i < WAKE_HISTORY; i++) {
      wakeHist[i].set(x - Math.cos(heading) * WAKE_STEP * (i + 1), z - Math.sin(heading) * WAKE_STEP * (i + 1))
    }
  }
  resetWake(subPos.x, subPos.y, subHeading)

  const telemetry: WormTelemetry = {
    phase,
    headPos: headWorldPos,
    distanceToPlayer: 220,
    tremorIntensity: 0,
    breachDrama: 0,
    dustOcclude: 0,
    isAboveGround: false,
    canMount: false,
    stunRemaining: 0,
    rideEnergy: 1,
    lureRemaining: 0,
    gripPos: new THREE.Vector3(),
    gripDistance: Infinity,
    huntCommitted: false,
  }

  const uTurnLength = Math.PI * WORM_TUNING.uTurnRadius
  /** Path length from the slam to where the head resurfaces stunned */
  const underRunLength = uTurnLength + WORM_TUNING.resurfaceRun

  /**
   * Breach trajectory, parameterized by `s` (meters along the path):
   * - s < 0: rising steeply underground toward breachOrigin
   * - 0..arcLength: eruption, skyward arc and slam back into the dunes
   * - s > arcLength: a U-turn underground and a short run back toward the breach
   *   origin, after which the worm resurfaces stunned
   */
  const evaluateBreachPath = (s: number, time: number, out: THREE.Vector3): THREE.Vector3 => {
    const arcLen = WORM_TUNING.breachArcLength
    if (s < 0) {
      const back = -s
      const horiz = -back * 0.42
      const depth = -back * 0.91
      return out.set(
        breachOrigin.x + breachDir.x * horiz,
        breachBaseY + depth - 4.0,
        breachOrigin.z + breachDir.y * horiz
      )
    }
    if (s <= arcLen) {
      const u = s / arcLen // 0 = eruption, 0.5 = apex, 1 = slam
      const horiz = u * breachSpan
      const height = Math.sin(u * Math.PI) * breachPeakHeight - 4.5
      // Serpentine sway perpendicular to the breach plane
      const perpX = -breachDir.y
      const perpZ = breachDir.x
      const sway = Math.sin(u * Math.PI * 2.2 - time * 1.4) * Math.sin(u * Math.PI) * 5.2
      return out.set(
        breachOrigin.x + breachDir.x * horiz + perpX * sway,
        breachBaseY + height,
        breachOrigin.z + breachDir.y * horiz + perpZ * sway
      )
    }
    // Underground U-turn starting at the slam point
    const R = WORM_TUNING.uTurnRadius
    const past = s - arcLen
    const theta = Math.min(past, uTurnLength) / R
    const extra = Math.max(0, past - uTurnLength) // straight on, back toward the origin
    const along = R * Math.sin(theta) - extra
    const across = R * (1 - Math.cos(theta))
    const perpX = -breachDir.y * uTurnSide
    const perpZ = breachDir.x * uTurnSide
    const slamX = breachOrigin.x + breachDir.x * breachSpan
    const slamZ = breachOrigin.z + breachDir.y * breachSpan
    const depth = -4.5 - Math.sin(Math.min(past / underRunLength, 1) * Math.PI) * 22
    return out.set(
      slamX + breachDir.x * along + perpX * across,
      breachBaseY + depth,
      slamZ + breachDir.y * along + perpZ * across
    )
  }

  // -----------------------------------------------------------------
  // SPINE HISTORY (body follows the path the head travelled)
  // -----------------------------------------------------------------
  // Ring buffer of points spaced SPINE_STEP apart, newest first, plus the live head
  // position (spineTip). Used in the surface phases, where the head is steered freely.
  const SPINE_STEP = 2.0
  const SPINE_POINTS = 150 // 300m of history, longer than the ~200m body
  const spine: THREE.Vector3[] = []
  for (let i = 0; i < SPINE_POINTS; i++) spine.push(new THREE.Vector3())
  let spineNewest = 0
  const spineTip = new THREE.Vector3()
  const _spineDir = new THREE.Vector3()

  const spinePoint = (k: number) => spine[(spineNewest + k) % SPINE_POINTS]

  const advanceSpine = (head: THREE.Vector3) => {
    spineTip.copy(head)
    let guard = 0
    while (spineTip.distanceTo(spinePoint(0)) >= SPINE_STEP && guard++ < 64) {
      const last = spinePoint(0)
      _spineDir.subVectors(spineTip, last).normalize()
      spineNewest = (spineNewest - 1 + SPINE_POINTS) % SPINE_POINTS
      spine[spineNewest].copy(last).addScaledVector(_spineDir, SPINE_STEP)
    }
  }

  /** Point `d` meters back along the body from the head. */
  const sampleSpine = (d: number, out: THREE.Vector3) => {
    const p0 = spinePoint(0)
    const first = spineTip.distanceTo(p0)
    if (d <= first) {
      return out.lerpVectors(spineTip, p0, first > 1e-4 ? d / first : 0)
    }
    const rem = (d - first) / SPINE_STEP
    const k = Math.min(Math.floor(rem), SPINE_POINTS - 2)
    const f = Math.min(rem - k, 1)
    return out.lerpVectors(spinePoint(k), spinePoint(k + 1), f)
  }

  /** Seed the spine from the breach path so the body flows on without a jump. */
  const seedSpineFromBreach = (time: number) => {
    evaluateBreachPath(breachArcDist, time, spineTip)
    spineNewest = 0
    for (let k = 0; k < SPINE_POINTS; k++) {
      evaluateBreachPath(breachArcDist - (k + 1) * SPINE_STEP, time, spine[k])
    }
  }

  // -----------------------------------------------------------------
  // HELPERS
  // -----------------------------------------------------------------
  const _segPos = new THREE.Vector3()
  const _segAhead = new THREE.Vector3()
  const _lookUp = new THREE.Vector3(0, 1, 0)
  const _dummyMat = new THREE.Matrix4()
  const _slamPos = new THREE.Vector3()

  const addCrater = (
    dynamicState: DynamicTerrainState,
    x: number,
    z: number,
    dirX: number,
    dirZ: number,
    length: number,
    radius: number,
    depth: number
  ) => {
    const c = dynamicState.craters[craterCursor]
    craterCursor = (craterCursor + 1) % MAX_CRATERS
    c.x = x
    c.z = z
    c.dirX = dirX
    c.dirZ = dirZ
    c.length = length
    c.radius = radius
    c.depth = depth
  }

  /** Orient a segment so +Z points from `pos` toward `ahead`, hide it if buried. */
  const placeSegment = (i: number, pos: THREE.Vector3, ahead: THREE.Vector3, roll: number): boolean => {
    const seg = segments[i]
    seg.position.copy(pos)
    _dummyMat.lookAt(ahead, pos, _lookUp)
    seg.quaternion.setFromRotationMatrix(_dummyMat)
    seg.rotateZ(roll)
    const localGround = sampleBaseDuneHeight(pos.x, pos.z)
    seg.visible = pos.y > localGround - segmentRadii[i] * 1.35
    return seg.visible
  }

  const setMawOpen = (flare: number, time: number, jitter = 0.04) => {
    for (let p = 0; p < jawPetals.length; p++) {
      jawPetals[p].rotation.y = flare + 0.1 + Math.sin(time * 5 + p) * jitter
    }
    for (let r = 0; r < toothRings.length; r++) {
      const sc = 1.0 + flare * 0.14
      toothRings[r].scale.set(sc, sc, 1)
      toothRings[r].rotation.z = Math.sin(time * 2.2 + r) * 0.05
    }
  }

  /**
   * Record the bow wave / trench trail behind the head and push it into the terrain
   * shader, with dust plumes and sand spray. `boost` scales the effect.
   */
  const updateWake = (dt: number, boost: number, dynamicState: DynamicTerrainState, particles: SandParticlePool) => {
    // Extend the wake path behind the head
    wakeTip.set(subPos.x, subPos.y)
    let guard = 0
    while (wakeTip.distanceTo(wakeHist[wakeNewest]) >= WAKE_STEP && guard++ < 64) {
      const last = wakeHist[wakeNewest]
      const len = wakeTip.distanceTo(last)
      wakeNewest = (wakeNewest - 1 + WAKE_HISTORY) % WAKE_HISTORY
      wakeHist[wakeNewest].set(
        last.x + ((wakeTip.x - last.x) / len) * WAKE_STEP,
        last.y + ((wakeTip.y - last.y) / len) * WAKE_STEP
      )
    }

    const swellTarget = phase === 'ridden' || phase === 'stunned' ? 0.2 : 1
    wakeSwell += (swellTarget - wakeSwell) * (1 - Math.exp(-(swellTarget < wakeSwell ? 8 : 1.2) * dt))
    for (let i = 0; i < MAX_WAKE_POINTS; i++) {
      const layout = WAKE_LAYOUT[i]
      sampleWakePath(layout.d, _wakeSample)
      const wp = dynamicState.wakePoints[i]
      wp.x = _wakeSample.x
      wp.z = _wakeSample.y
      wp.radius = layout.radius * (layout.intensity > 0 ? Math.sqrt(boost) : 1)
      wp.intensity = layout.intensity * boost * (layout.intensity > 0 ? wakeSwell : 1)
    }

    const surfaceY = sampleBaseDuneHeight(subPos.x, subPos.y)
    const cosH = Math.cos(subHeading)
    const sinH = Math.sin(subHeading)
    wakeDustAccum += dt * 17 * boost
    while (wakeDustAccum >= 1) {
      wakeDustAccum -= 1
      const behind = Math.random() * 34
      const side = (Math.random() - 0.5) * 24
      const px = subPos.x - cosH * behind - sinH * side
      const pz = subPos.y - sinH * behind + cosH * side
      const py = sampleDuneHeight(px, pz, dynamicState)

      particles.emitDust(
        px,
        py + 1.5 + Math.random() * 3,
        pz,
        -cosH * 3 + (Math.random() - 0.5) * 4,
        4.5 + Math.random() * 5.5 * boost,
        -sinH * 3 + (Math.random() - 0.5) * 4,
        4.2 + Math.random() * 4.5,
        4.8,
        3.2 + Math.random() * 1.8,
        0.38 * Math.min(boost, 1.25)
      )

      // Crest sand spray kicked up at the bow wave
      if (Math.random() < 0.72) {
        particles.emitSand(
          subPos.x + (Math.random() - 0.5) * 18,
          surfaceY + 6.0,
          subPos.y + (Math.random() - 0.5) * 18,
          (Math.random() - 0.5) * 12,
          6.5 + Math.random() * 9.5 * boost,
          (Math.random() - 0.5) * 12,
          0.55 + Math.random() * 0.65,
          1.3 + Math.random() * 0.8
        )
      }
    }
  }

  /** Point `d` meters back along the wake path from the head. */
  const sampleWakePath = (d: number, out: THREE.Vector2) => {
    const p0 = wakeHist[wakeNewest]
    const first = wakeTip.distanceTo(p0)
    if (d <= first) return out.lerpVectors(wakeTip, p0, first > 1e-4 ? d / first : 0)
    const rem = (d - first) / WAKE_STEP
    const k = Math.min(Math.floor(rem), WAKE_HISTORY - 2)
    const f = Math.min(rem - k, 1)
    return out.lerpVectors(
      wakeHist[(wakeNewest + k) % WAKE_HISTORY],
      wakeHist[(wakeNewest + k + 1) % WAKE_HISTORY],
      f
    )
  }

  // -----------------------------------------------------------------
  // PHASE: PATROL & APPROACH (underground)
  // -----------------------------------------------------------------
  /**
   * Erupt at (targetX, targetZ). `ambush` breaches come up under a hunted player and
   * swallow them if they are still standing on the sand there.
   */
  const startBreach = (targetX: number, targetZ: number, ctx: WormUpdateContext, ambush: boolean) => {
    const { playerPos, dynamicState, particles, callbacks } = ctx
    phase = 'breaching'
    breachOrigin.set(targetX, sampleBaseDuneHeight(targetX, targetZ), targetZ)
    breachBaseY = breachOrigin.y

    // Continue along the approach heading, veering sideways if the arc would land
    // right on top of the player so the whole body stays in frame.
    const appX = Math.cos(subHeading)
    const appZ = Math.sin(subHeading)
    const toPlayerX = playerPos.x - targetX
    const toPlayerZ = playerPos.z - targetZ
    const playerDist = Math.hypot(toPlayerX, toPlayerZ)
    let dirX = appX
    let dirZ = appZ
    if (playerDist > 1) {
      const dot = (appX * toPlayerX + appZ * toPlayerZ) / playerDist
      if (dot > 0.75 && playerDist < 95) {
        dirX = (-toPlayerZ / playerDist) * 0.65 + appX * 0.75
        dirZ = (toPlayerX / playerDist) * 0.65 + appZ * 0.75
        const norm = Math.hypot(dirX, dirZ)
        dirX /= norm
        dirZ /= norm
      }
    }
    breachPeakHeight = 76 + Math.random() * 14
    breachSpan = 88 + Math.random() * 14

    // Never arc onto outpost rock: swing the leap round until its path is all sand
    const arcClear = (cx: number, cz: number) => {
      for (let t = 0.2; t <= 1.21; t += 0.2) {
        const px = targetX + cx * breachSpan * t
        const pz = targetZ + cz * breachSpan * t
        const o = ctx.nearestOutpost(px, pz)
        if (Math.hypot(px - o.x, pz - o.z) < o.radius + o.rampWidth + WORM_TUNING.outpostClearanceUnderground) return false
      }
      return true
    }
    if (!arcClear(dirX, dirZ)) {
      for (const turn of [0.5, -0.5, 1.0, -1.0, 1.5, -1.5, 2.1, -2.1, Math.PI]) {
        const c = Math.cos(turn)
        const sn = Math.sin(turn)
        const cx = dirX * c - dirZ * sn
        const cz = dirX * sn + dirZ * c
        if (arcClear(cx, cz)) {
          dirX = cx
          dirZ = cz
          break
        }
      }
    }
    breachDir.set(dirX, dirZ)

    // Bend the underground U-turn toward the player's side, so the stunned worm
    // resurfaces within running distance.
    const slamX = targetX + dirX * breachSpan
    const slamZ = targetZ + dirZ * breachSpan
    const side = -dirZ * (playerPos.x - slamX) + dirX * (playerPos.z - slamZ)
    uTurnSide = side >= 0 ? 1 : -1

    breachArcDist = 2.0
    breachSlammed = false
    breachBuriedPump = false
    breachSpeed = 48.0
    group.visible = true

    // Eruption pit under the pump
    addCrater(dynamicState, breachOrigin.x, breachOrigin.z, breachDir.x, breachDir.y, 24, 19, 8.5)
    dustOcclude = Math.max(dustOcclude, 0.78)
    callbacks.onBreachErupt(breachOrigin)
    wormSand.burst(breachOrigin.x, breachBaseY, breachOrigin.z, breachDir.x, breachDir.y, 13, 1)
    dustWave(breachOrigin.x, breachBaseY, breachOrigin.z, amountOf(38), 0.85, particles)
    if (
      ambush &&
      !ctx.playerOnRock &&
      Math.hypot(playerPos.x - targetX, playerPos.z - targetZ) < WORM_TUNING.swallowRadius &&
      playerPos.y < breachOrigin.y + 8
    ) {
      callbacks.onSwallowPlayer()
    }

    for (let k = 0; k < amountOf(320); k++) {
      const ang = Math.random() * Math.PI * 2
      const rad = 3 + Math.random() * 14
      const outSpd = 6 + Math.random() * 20
      particles.emitSand(
        breachOrigin.x + Math.cos(ang) * rad,
        breachBaseY + 1 + Math.random() * 6,
        breachOrigin.z + Math.sin(ang) * rad,
        Math.cos(ang) * outSpd + breachDir.x * 8,
        18 + Math.random() * 34,
        Math.sin(ang) * outSpd + breachDir.y * 8,
        0.75 + Math.random() * 1.15,
        2.0 + Math.random() * 1.6,
        0.95
      )
    }
    for (let k = 0; k < amountOf(48); k++) {
      const ang = Math.random() * Math.PI * 2
      const rad = Math.random() * 16
      particles.emitDust(
        breachOrigin.x + Math.cos(ang) * rad,
        breachBaseY + 3 + Math.random() * 10,
        breachOrigin.z + Math.sin(ang) * rad,
        Math.cos(ang) * (5 + Math.random() * 12),
        12 + Math.random() * 18,
        Math.sin(ang) * (5 + Math.random() * 12),
        7.5 + Math.random() * 7,
        6.5,
        3.8 + Math.random() * 2,
        0.44
      )
    }
  }

  /** Open the draining funnel at (x, z); `factor` 0..1 is how close the worm is. */
  const drainFunnel = (x: number, z: number, factor: number, dt: number, dynamicState: DynamicTerrainState, particles: SandParticlePool) => {
    dynamicState.funnel.x = x
    dynamicState.funnel.z = z
    dynamicState.funnel.radius = 6.0 + factor * 28.0
    dynamicState.funnel.depth = factor * 7.2
    dynamicState.funnel.swirlPhase += dt * (1.2 + factor * 2.8)
    if (factor <= 0.08) return
    const drainCount = Math.floor(2 + factor * 8)
    for (let k = 0; k < drainCount; k++) {
      const ang = Math.random() * Math.PI * 2
      const r = dynamicState.funnel.radius * (0.35 + Math.random() * 0.72)
      const px = x + Math.cos(ang) * r
      const pz = z + Math.sin(ang) * r
      const py = sampleDuneHeight(px, pz, dynamicState) + 0.2
      particles.emitSand(
        px,
        py,
        pz,
        -Math.cos(ang) * (4 + factor * 7) - Math.sin(ang) * 2.5,
        0.8 + Math.random() * 1.4,
        -Math.sin(ang) * (4 + factor * 7) + Math.cos(ang) * 2.5,
        0.24 + Math.random() * 0.22,
        0.95 + Math.random() * 0.45,
        0.35
      )
    }
    particles.applyFunnelPull(
      x,
      sampleBaseDuneHeight(x, z) - dynamicState.funnel.depth,
      z,
      dynamicState.funnel.radius * 1.15,
      18 * factor,
      dt
    )
  }

  /** Bank toward (x, z), accelerate, and open the funnel there. Returns the distance. */
  const chase = (
    x: number,
    z: number,
    farSpeed: number,
    closeSpeed: number,
    dt: number,
    dynamicState: DynamicTerrainState,
    particles: SandParticlePool,
    openFunnel = true
  ) => {
    const dx = x - subPos.x
    const dz = z - subPos.y
    const dist = Math.hypot(dx, dz)
    const dh = wrapAngle(Math.atan2(dz, dx) - subHeading)
    subHeading += dh * Math.min(1, dt * (dist < 120 ? 3.2 : 2.1))
    const targetSpd = dist < WORM_TUNING.approachCloseRange ? closeSpeed : farSpeed
    subSpeed += (targetSpd - subSpeed) * Math.min(1, dt * 2.5)
    if (openFunnel) {
      drainFunnel(x, z, Math.max(0, Math.min(1, 1.0 - (dist - 14) / WORM_TUNING.funnelRange)), dt, dynamicState, particles)
    } else {
      dynamicState.funnel.depth *= Math.exp(-2.2 * dt)
    }
    return dist
  }

  const patrolStep = (dt: number, playerPos: THREE.Vector3, speed: number, dynamicState: DynamicTerrainState) => {
    // Orbit the player's region so the wake is usually visible somewhere on the horizon
    patrolAngle += dt * 0.115
    const orbitRadius =
      WORM_TUNING.patrolOrbitRadius + Math.sin(patrolAngle * 1.7) * WORM_TUNING.patrolOrbitWobble
    const targetX = playerPos.x + Math.cos(patrolAngle) * orbitRadius
    const targetZ = playerPos.z + Math.sin(patrolAngle) * orbitRadius
    const dh = wrapAngle(Math.atan2(targetZ - subPos.y, targetX - subPos.x) - subHeading)
    subHeading += dh * Math.min(1, dt * 1.15)
    subSpeed += (speed - subSpeed) * Math.min(1, dt * 1.8)
    dynamicState.funnel.depth *= Math.exp(-2.2 * dt)
  }

  /** Which way the worm last swam round a rock (kept when it hits the rock head-on) */
  let orbitSide = 1

  /** Turn away from the nearest outpost rock before reaching it */
  const steerAroundOutposts = (dt: number, ctx: WormUpdateContext, margin: number) => {
    const o = ctx.nearestOutpost(subPos.x, subPos.y)
    const ox = subPos.x - o.x
    const oz = subPos.y - o.z
    const od = Math.hypot(ox, oz)
    const clear = o.radius + o.rampWidth + margin
    if (od >= clear + 40) return
    const fx = Math.cos(subHeading)
    const fz = Math.sin(subHeading)
    const closing = -(ox * fx + oz * fz) / Math.max(od, 0.01) // >0 when heading toward the rock
    if (closing > -0.2) {
      const urgency = Math.min(1, (clear + 40 - od) / 40)
      // Turn toward whichever tangent is closer
      const side = fx * oz - fz * ox >= 0 ? -1 : 1
      subHeading += side * urgency * 2.4 * dt
    }
  }

  /** Hard limit: if steering lost the fight (a hard chase, a rider), slide the head along the rock's edge */
  const keepOutOfOutposts = (ctx: WormUpdateContext, margin: number) => {
    const o = ctx.nearestOutpost(subPos.x, subPos.y)
    const ox = subPos.x - o.x
    const oz = subPos.y - o.z
    const od = Math.max(Math.hypot(ox, oz), 0.01)
    const clear = o.radius + o.rampWidth + margin
    if (od >= clear) return
    const nx = ox / od
    const nz = oz / od
    subPos.x = o.x + nx * clear
    subPos.y = o.z + nz * clear
    // Swim along the edge (whichever way it was already leaning), so a target on the
    // far side of the rock can't pin it head-on against the rock
    const fx = Math.cos(subHeading)
    const fz = Math.sin(subHeading)
    const cross = fx * nz - fz * nx
    const side = cross > 0.05 ? -1 : cross < -0.05 ? 1 : orbitSide
    orbitSide = side
    subHeading = Math.atan2(nx * side, -nz * side)
  }

  /**
   * How close the head must get to (x, z) to breach there. A target at the foot of an
   * outpost is inside the rock's keep-out ring, so the worm breaches from the ring's edge.
   */
  const breachReach = (x: number, z: number, ctx: WormUpdateContext) => {
    const o = ctx.nearestOutpost(x, z)
    const clear = o.radius + o.rampWidth + WORM_TUNING.outpostClearanceUnderground
    return WORM_TUNING.breachTriggerRange + Math.max(0, clear - Math.hypot(x - o.x, z - o.z))
  }

  const updateUnderground = (dt: number, ctx: WormUpdateContext) => {
    const { playerPos, pumpPos, dynamicState, particles } = ctx
    group.visible = false
    breachDrama += (0 - breachDrama) * (1 - Math.exp(-3.0 * dt))

    // Decide what the worm is doing. A thumping pump always wins over footsteps.
    lureTimer = pumpPos ? lureTimer + dt : 0
    huntCooldown = Math.max(0, huntCooldown - dt)
    const playerAudible = huntCooldown <= 0 && !ctx.playerOnRock && ctx.playerNoise >= WORM_TUNING.hearNoise
    if (pumpPos) {
      phase = lureTimer >= WORM_TUNING.lureDelay ? 'approaching' : 'listening'
      huntCommitted = false
    } else if (phase === 'hunting') {
      // Keep hunting until the player goes quiet for a moment or reaches rock
      const quiet = ctx.playerOnRock || ctx.playerNoise < WORM_TUNING.loseNoise
      quietTimer = quiet ? quietTimer + dt : 0
      if (!huntCommitted && (ctx.playerOnRock || quietTimer > WORM_TUNING.loseGrace)) phase = 'patrol'
    } else if (playerAudible) {
      phase = 'hunting'
      quietTimer = 0
      huntCommitted = false
    } else {
      phase = 'patrol'
    }
    if (phase !== 'hunting') huntCommitted = false

    if (phase === 'patrol') {
      patrolStep(dt, playerPos, WORM_TUNING.patrolSpeed, dynamicState)
    } else if (phase === 'listening' && pumpPos) {
      // Slows and starts drifting toward the thumping, but hasn't committed yet
      patrolStep(dt, playerPos, WORM_TUNING.listenSpeed, dynamicState)
      const dh = wrapAngle(Math.atan2(pumpPos.z - subPos.y, pumpPos.x - subPos.x) - subHeading)
      subHeading += dh * Math.min(1, dt * 0.35)
    } else if (phase === 'approaching' && pumpPos) {
      const dist = chase(
        pumpPos.x,
        pumpPos.z,
        WORM_TUNING.approachSpeed,
        WORM_TUNING.approachSpeedClose,
        dt,
        dynamicState,
        particles
      )
      if (dist < breachReach(pumpPos.x, pumpPos.z, ctx)) {
        startBreach(pumpPos.x, pumpPos.z, ctx, false)
        return
      }
    } else if (phase === 'hunting') {
      // Track the player until close, then commit to the spot they were standing on.
      // Moving off that spot (fast) is how you survive.
      const toPlayer = Math.hypot(playerPos.x - subPos.x, playerPos.z - subPos.y)
      if (!huntCommitted && toPlayer < WORM_TUNING.huntCommitRange) {
        huntCommitted = true
        huntTarget.set(playerPos.x, playerPos.z)
      }
      const tx = huntCommitted ? huntTarget.x : playerPos.x
      const tz = huntCommitted ? huntTarget.y : playerPos.z
      // The funnel only opens once it commits: that's the warning to run
      const dist = chase(tx, tz, WORM_TUNING.huntSpeed, WORM_TUNING.huntSpeed, dt, dynamicState, particles, huntCommitted)
      if (huntCommitted && dist < breachReach(tx, tz, ctx)) {
        huntCommitted = false
        startBreach(tx, tz, ctx, true)
        return
      }
    }

    // Rock is solid: tunnel around outposts, never through them
    steerAroundOutposts(dt, ctx, WORM_TUNING.outpostClearanceUnderground)
    subPos.x += Math.cos(subHeading) * subSpeed * dt
    subPos.y += Math.sin(subHeading) * subSpeed * dt
    keepOutOfOutposts(ctx, WORM_TUNING.outpostClearanceUnderground)
    headWorldPos.set(subPos.x, sampleBaseDuneHeight(subPos.x, subPos.y) + 4.0, subPos.y)
    const boost = phase === 'approaching' || phase === 'hunting' ? 1.38 : phase === 'listening' ? 1.12 : 1.0
    updateWake(dt, boost, dynamicState, particles)
  }

  // -----------------------------------------------------------------
  // PHASE: BREACH, SLAM & UNDERGROUND U-TURN
  // -----------------------------------------------------------------
  const enterStunned = (time: number, ctx: WormUpdateContext) => {
    seedSpineFromBreach(time)
    phase = 'stunned'
    subPos.set(spineTip.x, spineTip.z)
    subHeading = Math.atan2(-breachDir.y, -breachDir.x) // facing back toward the breach
    subSpeed = WORM_TUNING.stunSpeedStart
    headDepth = spineTip.y - sampleBaseDuneHeight(spineTip.x, spineTip.z)
    stunTimer = WORM_TUNING.stunDuration
    surfacedFor = 0
    headWorldPos.copy(spineTip)
    resetWake(subPos.x, subPos.y, subHeading)
    ctx.callbacks.onStunned(headWorldPos)
  }

  /** A low wall of dust rolling outward along the ground */
  const dustWave = (x: number, y: number, z: number, count: number, power: number, particles: SandParticlePool) => {
    for (let k = 0; k < count; k++) {
      const ang = (k / count) * Math.PI * 2 + Math.random() * 0.12
      const speed = (17 + Math.random() * 15) * power
      const from = 12 + Math.random() * 6
      const px = x + Math.cos(ang) * from
      const pz = z + Math.sin(ang) * from
      particles.emitDust(
        px,
        Math.max(y, sampleBaseDuneHeight(px, pz)) + 2 + Math.random() * 3,
        pz,
        Math.cos(ang) * speed,
        1.5 + Math.random() * 3.5,
        Math.sin(ang) * speed,
        8 + Math.random() * 7,
        7.5,
        3.6 + Math.random() * 2.4,
        0.44
      )
    }
  }

  const slam = (ctx: WormUpdateContext) => {
    const { dynamicState, particles, callbacks } = ctx
    breachSlammed = true
    phase = 'submerging'
    const slamX = breachOrigin.x + breachDir.x * breachSpan
    const slamZ = breachOrigin.z + breachDir.y * breachSpan
    const slamY = sampleBaseDuneHeight(slamX, slamZ)
    _slamPos.set(slamX, slamY, slamZ)

    // Trench connecting the eruption pit and the impact point
    addCrater(
      dynamicState,
      breachOrigin.x + breachDir.x * (breachSpan * 0.58),
      breachOrigin.z + breachDir.y * (breachSpan * 0.58),
      breachDir.x,
      breachDir.y,
      breachSpan * 0.92,
      23.0,
      9.2
    )

    dustOcclude = 0.92
    callbacks.onBreachSlam(_slamPos)
    wormSand.burst(slamX, slamY, slamZ, breachDir.x, breachDir.y, 16, 0.9)

    // Radial shockwave of sand and dust
    const grains = amountOf(420)
    for (let k = 0; k < grains; k++) {
      const ang = (k / grains) * Math.PI * 2 + Math.random() * 0.1
      const outSpd = 12 + Math.random() * 28
      particles.emitSand(
        slamX + Math.cos(ang) * (6 + Math.random() * 10),
        slamY + 1.5,
        slamZ + Math.sin(ang) * (6 + Math.random() * 10),
        Math.cos(ang) * outSpd + breachDir.x * 10,
        14 + Math.random() * 28,
        Math.sin(ang) * outSpd + breachDir.y * 10,
        0.85 + Math.random() * 1.25,
        2.2 + Math.random() * 1.7,
        1.0
      )
    }
    dustWave(slamX, slamY, slamZ, amountOf(56), 1.15, particles)
    const puffs = amountOf(44)
    for (let k = 0; k < puffs; k++) {
      const ang = (k / puffs) * Math.PI * 2 + Math.random() * 0.2
      const spd = 8 + Math.random() * 18
      particles.emitDust(
        slamX + Math.cos(ang) * 10,
        slamY + 4 + Math.random() * 6,
        slamZ + Math.sin(ang) * 10,
        Math.cos(ang) * spd,
        8 + Math.random() * 16,
        Math.sin(ang) * spd,
        9.0 + Math.random() * 8,
        7.5,
        5.0 + Math.random() * 2.5,
        0.58
      )
    }
  }

  const updateBreach = (dt: number, time: number, ctx: WormUpdateContext) => {
    const { dynamicState, particles, callbacks } = ctx
    const arcLen = WORM_TUNING.breachArcLength
    group.visible = true

    // Explosive launch, heavy hang at the apex, accelerating slam
    const arcProgress = breachArcDist / arcLen
    const speedCurve = arcProgress < 0.35 ? 56.0 : arcProgress < 0.72 ? 36.0 : 54.0
    breachSpeed += (speedCurve - breachSpeed) * Math.min(1, dt * 3.5)
    breachArcDist += breachSpeed * dt

    for (let i = 0; i < MAX_WAKE_POINTS; i++) {
      dynamicState.wakePoints[i].intensity *= Math.exp(-2.8 * dt)
    }
    dynamicState.funnel.depth *= Math.exp(-1.5 * dt)

    if (!breachBuriedPump && breachArcDist > 26) {
      breachBuriedPump = true
      callbacks.onBuryPump()
    }

    let visibleSegments = 0
    for (let i = 0; i < SEGMENT_COUNT; i++) {
      const segS = breachArcDist - i * SEGMENT_SPACING
      evaluateBreachPath(segS, time, _segPos)
      evaluateBreachPath(segS + 2.5, time, _segAhead)
      if (placeSegment(i, _segPos, _segAhead, Math.sin(time * 1.4 - i * 0.14) * 0.25)) visibleSegments++
      if (i === 0) headWorldPos.copy(_segPos)
    }
    syncBodyInstances()

    // Sheets of sand sliding off both flanks, heaviest just after a ring leaves the dune
    wormSand.updateCurtains((i, out) => {
      const s = breachArcDist - i * SEGMENT_SPACING
      const drained = 1 - 0.65 * THREE.MathUtils.smoothstep(s, 50, arcLen)
      out.amount = s < arcLen ? THREE.MathUtils.smoothstep(s, 3, 16) * drained : 0
      if (out.amount <= 0) return
      const e = segments[i].matrix.elements
      out.position.copy(segments[i].position)
      out.velocity.set(e[8], e[9], e[10])
      out.side.set(-breachDir.y, 0, breachDir.x)
      out.up.crossVectors(out.velocity, out.side).normalize()
      if (out.up.y < 0) out.up.negate()
      out.velocity.multiplyScalar(breachSpeed)
      out.radius = segmentRadii[i] * 1.12
    })

    const mawFlare = arcProgress < 1.0 ? Math.sin(arcProgress * Math.PI) * 0.58 + 0.18 : 0.12
    setMawOpen(mawFlare, time)

    // Sand curtains pouring off the airborne body
    if (visibleSegments > 0) {
      breachSandAccum += dt * amountOf(420)
      while (breachSandAccum >= 1) {
        breachSandAccum -= 1
        const segIdx = Math.floor(Math.random() * Math.min(SEGMENT_COUNT, 34))
        const seg = segments[segIdx]
        if (!seg.visible) continue
        const r = segmentRadii[segIdx]
        const ang = Math.random() * Math.PI * 2
        particles.emitSand(
          seg.position.x + Math.cos(ang) * r * 0.98,
          seg.position.y + Math.sin(ang) * r * 0.85,
          seg.position.z + Math.sin(ang) * r * 0.98,
          Math.cos(ang) * (3 + Math.random() * 6),
          -3.5 - Math.random() * 8.0,
          Math.sin(ang) * (3 + Math.random() * 6),
          0.68 + Math.random() * 0.92,
          1.85 + Math.random() * 1.35,
          1.15
        )
      }

      breachDustAccum += dt * amountOf(28)
      while (breachDustAccum >= 1) {
        breachDustAccum -= 1
        if (Math.random() < 0.6) {
          const seg = segments[Math.floor(Math.random() * 24)]
          if (seg.visible) {
            particles.emitDust(
              seg.position.x + (Math.random() - 0.5) * 14,
              seg.position.y + (Math.random() - 0.5) * 10,
              seg.position.z + (Math.random() - 0.5) * 14,
              (Math.random() - 0.5) * 8,
              2.5 + Math.random() * 5,
              (Math.random() - 0.5) * 8,
              6.5 + Math.random() * 6,
              5.2,
              3.0 + Math.random() * 1.4,
              0.24
            )
          }
        } else {
          particles.emitDust(
            breachOrigin.x + (Math.random() - 0.5) * 20,
            breachBaseY + 3,
            breachOrigin.z + (Math.random() - 0.5) * 20,
            (Math.random() - 0.5) * 10,
            8 + Math.random() * 11,
            (Math.random() - 0.5) * 10,
            7.0 + Math.random() * 5,
            6.2,
            3.4 + Math.random() * 1.6,
            0.36
          )
        }
      }
    }

    if (!breachSlammed && breachArcDist >= arcLen - 2) slam(ctx)

    if (breachArcDist < 220) {
      dustOcclude = Math.max(dustOcclude, 0.55 * Math.sin(Math.min(breachArcDist / 220, 1) * Math.PI))
    }
    const targetDrama = breachArcDist < 235 ? 1.0 : 0.35
    breachDrama += (targetDrama - breachDrama) * (1 - Math.exp(-3.2 * dt))

    // Head has come back up after the U-turn: the worm is stunned on the surface
    if (breachArcDist >= arcLen + underRunLength) enterStunned(time, ctx)
  }

  // -----------------------------------------------------------------
  // PHASE: STUNNED / RIDDEN / DIVING (head steered on the surface)
  // -----------------------------------------------------------------
  const startDive = () => {
    phase = 'diving'
    diveSinkSpeed = 2
    diveTimer = 0
    canMount = false
  }

  const updateSurface = (dt: number, time: number, ctx: WormUpdateContext) => {
    const { playerPos, dynamicState, particles, callbacks } = ctx
    group.visible = true
    dynamicState.funnel.depth *= Math.exp(-1.5 * dt)
    const headRadius = segmentRadii[0]

    // 1. Steering, speed and depth for this phase
    let targetDepth = headDepth
    let bob = 0
    let roll = 0
    if (phase === 'stunned') {
      stunTimer -= dt
      const recovered = 1 - Math.max(0, stunTimer) / WORM_TUNING.stunDuration
      subSpeed = THREE.MathUtils.lerp(WORM_TUNING.stunSpeedStart, WORM_TUNING.stunSpeedEnd, recovered)
      // Dazed: drifts on with a slow meander, so its flank stays easy to reach
      subHeading += Math.sin(time * 0.4) * 0.08 * dt
      targetDepth = -headRadius * 0.5
      bob = Math.sin(time * 0.9) * 1.4
      roll = Math.sin(time * 0.7) * 0.18
      setMawOpen(0.3 + Math.sin(time * 1.3) * 0.15, time, 0.02)
      breachDrama += (0.35 - breachDrama) * (1 - Math.exp(-2.0 * dt))
      if (stunTimer <= 0) startDive()
    } else if (phase === 'ridden') {
      smoothSteer += (ctx.steer - smoothSteer) * (1 - Math.exp(-5.0 * dt))
      subHeading += smoothSteer * RIDE_TUNING.turnRate * dt
      const targetSpeed =
        ctx.throttle > 0 ? RIDE_TUNING.spurSpeed : ctx.throttle < 0 ? RIDE_TUNING.reinSpeed : RIDE_TUNING.cruiseSpeed
      subSpeed += (targetSpeed - subSpeed) * (1 - Math.exp(-1.6 * dt))
      const drain = ctx.throttle > 0 ? RIDE_TUNING.spurDrain : ctx.throttle < 0 ? RIDE_TUNING.reinDrain : 1
      rideEnergy = Math.max(0, rideEnergy - (drain * dt) / RIDE_TUNING.duration)
      // High enough that dune crests pass under the rider
      targetDepth = -headRadius * 0.33
      bob = Math.sin(time * 2.2) * 0.9
      roll = smoothSteer * -0.12
      setMawOpen(0.16, time, 0.03)
      breachDrama += (0.25 - breachDrama) * (1 - Math.exp(-2.0 * dt))
      if (rideEnergy <= 0) {
        startDive()
        callbacks.onRideExhausted()
      }
    }
    if (phase === 'diving') {
      diveTimer += dt
      diveSinkSpeed = Math.min(diveSinkSpeed + 9 * dt, 16)
      headDepth -= diveSinkSpeed * dt
      subSpeed += (WORM_TUNING.diveSpeed - subSpeed) * (1 - Math.exp(-1.2 * dt))
      setMawOpen(0.05, time, 0.02)
      breachDrama += (0 - breachDrama) * (1 - Math.exp(-2.0 * dt))
    } else {
      headDepth += (targetDepth - headDepth) * (1 - Math.exp(-2.0 * dt))
    }

    // Steer around outpost rock (overrides the rider near the rim)
    steerAroundOutposts(dt, ctx, WORM_TUNING.outpostClearance)
    if (phase === 'diving') {
      // Veer away from a rider who just jumped off, so the body never swings back over
      // them. Wins over rock avoidance (the hard rock limit below still holds).
      const px = ctx.playerPos.x - subPos.x
      const pz = ctx.playerPos.z - subPos.y
      const pd = Math.hypot(px, pz)
      const fx = Math.cos(subHeading)
      const fz = Math.sin(subHeading)
      if (pd < 120 && fx * px + fz * pz > -0.8 * pd) {
        const cross = fx * pz - fz * px // > 0: the player is at a larger heading angle
        subHeading -= Math.sign(cross) * 2.2 * (1 - pd / 120) * dt
      }
    }

    // 2. Advance the head and let the body follow its path
    subPos.x += Math.cos(subHeading) * subSpeed * dt
    subPos.y += Math.sin(subHeading) * subSpeed * dt
    keepOutOfOutposts(ctx, WORM_TUNING.outpostClearance)
    const groundY = sampleBaseDuneHeight(subPos.x, subPos.y)
    headWorldPos.set(subPos.x, groundY + headDepth + bob, subPos.y)
    advanceSpine(headWorldPos)

    let visibleSegments = 0
    for (let i = 0; i < SEGMENT_COUNT; i++) {
      if (i === 0) {
        _segPos.copy(headWorldPos)
        _segAhead.set(
          headWorldPos.x + Math.cos(subHeading) * 2.5,
          headWorldPos.y,
          headWorldPos.z + Math.sin(subHeading) * 2.5
        )
      } else {
        sampleSpine(i * SEGMENT_SPACING, _segPos)
        sampleSpine(i * SEGMENT_SPACING - 2.5, _segAhead)
      }
      if (placeSegment(i, _segPos, _segAhead, roll * Math.cos(i * 0.3))) visibleSegments++
    }
    syncBodyInstances()

    // 3. Stunned: hook-on reach along the flank, and the maw's danger zone
    canMount = false
    gripDistance = Infinity
    if (phase === 'stunned') {
      // It surfaces through the sand its own craters threw up. The grips work once the back
      // from the head to the seat is out, or a rider would be dragged through the last of it.
      let backClear = true
      for (let i = 1; i <= MOUNT_SEGMENT_IDX && surfacedFor < BACK_CLEAR_TIMEOUT; i++) {
        const p = segments[i].position
        if (p.y + segmentRadii[i] < sampleDuneHeight(p.x, p.z, dynamicState) + 1) backClear = false
      }
      for (let i = MOUNT_SEGMENT_MIN; i <= MOUNT_SEGMENT_MAX; i++) {
        const seg = segments[i]
        if (!seg.visible) continue
        const horiz = Math.hypot(playerPos.x - seg.position.x, playerPos.z - seg.position.z)
        const edge = Math.max(0, horiz - segmentRadii[i])
        // Guide toward mid-body grips, well clear of the head
        if (i >= GRIP_SEGMENTS[1] && edge < gripDistance) {
          gripDistance = edge
          telemetry.gripPos.copy(seg.position)
          telemetry.gripPos.y += segmentRadii[i]
        }
        const top = seg.position.y + segmentRadii[i]
        if (backClear && horiz < segmentRadii[i] + WORM_TUNING.mountReach && playerPos.y > top - 10 && playerPos.y < top + 6) {
          canMount = true
        }
      }

      const fx = Math.cos(subHeading)
      const fz = Math.sin(subHeading)
      const dx = playerPos.x - headWorldPos.x
      const dz = playerPos.z - headWorldPos.z
      const d = Math.hypot(dx, dz)
      const inFront = (dx * fx + dz * fz) / Math.max(d, 0.01) > 0.5
      if (d < headRadius + WORM_TUNING.mawReach && inFront && playerPos.y < headWorldPos.y + headRadius + 2) {
        callbacks.onMawThrow(fx, fz)
        startDive()
      }
    }

    updateGripMarkers(time)

    // Sand still running off the flanks after it surfaces
    surfacedFor += dt
    if (phase === 'stunned' && surfacedFor < 9) {
      const left = 0.85 * Math.exp(-surfacedFor / 3.5)
      wormSand.updateCurtains((i, out) => {
        const seg = segments[i]
        out.amount = i > 0 && seg.visible ? left : 0
        if (out.amount <= 0) return
        const e = seg.matrix.elements
        out.position.copy(seg.position)
        out.velocity.set(e[8], e[9], e[10])
        out.side.set(-e[10], 0, e[8]).normalize()
        out.up.set(0, 1, 0)
        out.velocity.multiplyScalar(subSpeed)
        out.radius = segmentRadii[i] * 1.12
      })
    } else {
      wormSand.hideCurtains()
    }

    // 4. Bow wave and wake
    const wakeBoost = phase === 'ridden' ? 1.0 + (subSpeed / RIDE_TUNING.cruiseSpeed) * 0.4 : 0.8
    updateWake(dt, wakeBoost, dynamicState, particles)

    // 5. Fully submerged after a dive: back to patrol
    if (phase === 'diving' && ((headDepth < -45 && visibleSegments === 0) || diveTimer > 20)) {
      phase = 'patrol'
      group.visible = false
      huntCooldown = 6
      subSpeed = WORM_TUNING.patrolSpeed
      patrolAngle = Math.atan2(subPos.y - playerPos.z, subPos.x - playerPos.x)
    }
  }

  // -----------------------------------------------------------------
  // PUBLIC API
  // -----------------------------------------------------------------
  return {
    group,
    texturesReady: skin.ready,
    sandGroup: wormSand.group,
    telemetry,

    mount() {
      if (phase !== 'stunned' || !canMount) return false
      phase = 'ridden'
      rideEnergy = 1
      smoothSteer = 0
      canMount = false
      return true
    },

    dismount() {
      if (phase === 'ridden') startDive()
    },

    getMountPose(out) {
      const i = MOUNT_SEGMENT_IDX
      const a = segments[i - 1].position
      const b = segments[i + 1].position
      out.forward.set(a.x - b.x, 0, a.z - b.z)
      if (out.forward.lengthSq() < 1e-6) out.forward.set(Math.cos(subHeading), 0, Math.sin(subHeading))
      out.forward.normalize()
      const fx = out.forward.x
      const fz = out.forward.z
      // Straight up through the ring from its crest, standing on the highest armour
      // anywhere under the rider's boots
      const e = segments[i].matrix.elements
      const lift = segmentRadii[i] * 1.18
      const along = SEAT_ALONG * SEGMENT_SPACING
      const x = e[12] + e[8] * along + e[4] * lift
      const z = e[14] + e[10] * along + e[6] * lift
      let y = -Infinity
      for (const [f, s] of SEAT_FOOTPRINT) y = Math.max(y, backAt(x + fx * f - fz * s, z + fz * f + fx * s))
      if (!Number.isFinite(y)) y = e[13] + e[9] * along + e[5] * lift
      out.position.set(x, y, z)
      out.velocity.copy(out.forward).multiplyScalar(subSpeed)
      out.turn = phase === 'ridden' ? smoothSteer : 0
      // One line hooks in on each side of the back, on the ring ahead: near enough that no
      // ridge stands in the lines' way. The spot is fixed to that ring's armour, so the hooks
      // stay planted as the worm bends.
      const ring = segments[HOOK_SEGMENT_IDX].matrix
      const ringRadius = segmentRadii[HOOK_SEGMENT_IDX]
      const roll = ringRolls ? ringRoll(HOOK_SEGMENT_IDX) : 0
      for (const [k, side] of [-1, 1].entries()) {
        const angle = Math.PI / 2 - side * HOOK_SPREAD
        const r = ringProfile.radiusAt(angle - roll, HOOK_ALONG) * ringRadius
        out.anchors[k].set(Math.cos(angle) * r, Math.sin(angle) * r, HOOK_ALONG * SEGMENT_SPACING).applyMatrix4(ring)
      }
      out.backAt = backAt
      let slope = -1
      for (let k = i + 1; k <= i + 6; k++) {
        const q = segments[k].position
        const d = Math.hypot(q.x - x, q.z - z)
        if (d > 1) slope = Math.max(slope, (q.y + segmentRadii[k] * 1.2 - y) / d)
      }
      out.rearSlope = slope
    },

    update(dt, time, ctx) {
      const clampedDt = Math.min(dt, 0.05)
      const { playerPos, dynamicState } = ctx

      // Blowing sand slowly refills old breach trenches (~80s)
      for (let i = 0; i < MAX_CRATERS; i++) {
        const c = dynamicState.craters[i]
        if (c.depth > 0.01) c.depth = Math.max(0, c.depth - clampedDt * 0.085)
      }
      dustOcclude = Math.max(0, dustOcclude - clampedDt * 0.13)
      wormSand.update(clampedDt, time, dustOcclude)

      if (phase === 'patrol' || phase === 'listening' || phase === 'approaching' || phase === 'hunting') {
        updateUnderground(clampedDt, ctx)
      } else if (phase === 'breaching' || phase === 'submerging') {
        updateBreach(clampedDt, time, ctx)
      } else {
        updateSurface(clampedDt, time, ctx)
      }

      // Telemetry for audio, camera shake and HUD
      const distPlayer = Math.hypot(headWorldPos.x - playerPos.x, headWorldPos.z - playerPos.z)
      let tremor: number
      if (phase === 'breaching' || phase === 'submerging') {
        tremor = Math.max(0.35, 1.0 - distPlayer / 380)
      } else if (phase === 'ridden') {
        tremor = 0.22
      } else if (phase === 'stunned' || phase === 'diving') {
        tremor = Math.pow(Math.max(0, 1.0 - distPlayer / 220), 1.3) * 0.55
      } else {
        const chasing = phase === 'approaching' || phase === 'hunting'
        const raw = Math.max(0, 1.0 - distPlayer / (chasing ? 320 : 250))
        tremor = Math.pow(raw, 1.45) * (chasing ? 0.92 : phase === 'listening' ? 0.55 : 0.45)
      }

      telemetry.phase = phase
      telemetry.distanceToPlayer = distPlayer
      telemetry.tremorIntensity = tremor
      telemetry.breachDrama = breachDrama
      telemetry.dustOcclude = dustOcclude
      telemetry.isAboveGround =
        phase === 'breaching' ||
        phase === 'submerging' ||
        phase === 'stunned' ||
        phase === 'ridden' ||
        phase === 'diving'
      telemetry.canMount = canMount
      telemetry.stunRemaining = phase === 'stunned' ? Math.max(0, stunTimer) : 0
      telemetry.rideEnergy = rideEnergy
      telemetry.lureRemaining = phase === 'listening' ? Math.max(0, WORM_TUNING.lureDelay - lureTimer) : 0
      telemetry.gripDistance = gripDistance
      telemetry.huntCommitted = phase === 'hunting' && huntCommitted
    },

    applyModels,

    dispose() {
      skin.dispose()
      wormSand.dispose()
      // Loaded model geometry/materials are shared (cached) and stay alive
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh && !sharedGeometry.has(obj.geometry)) obj.geometry.dispose()
      })
      for (const g of [mainRingGeo, flangeGeo, jointGeo, ridgePlateGeo, headCowlGeo, gulletGeo, innerRimGeo, petalGeo, toothGeo]) g.dispose()
      for (const part of instancedParts) part.mesh.dispose()
      gripMat.dispose()
      beamMat.dispose()
      map.dispose()
      bumpMap.dispose()
      roughnessMap.dispose()
      armorMat.dispose()
      dustyRidgeMat.dispose()
      darkJointMat.dispose()
      gulletMat.dispose()
      innerLipMat.dispose()
      toothMat.dispose()
    },
  }
}
