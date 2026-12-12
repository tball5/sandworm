import * as THREE from 'three'
import {
  type DynamicTerrainState,
  MAX_CRATERS,
  MAX_WAKE_POINTS,
  sampleBaseDuneHeight,
  sampleDuneHeight,
} from '../world/duneMath'
import type { SandParticlePool } from '../world/particleSystem'

export type WormPhase =
  | 'patrol'
  | 'approaching'
  | 'breaching'
  | 'submerging'

export interface WormTelemetry {
  phase: WormPhase
  headPos: THREE.Vector3
  distanceToPlayer: number
  distanceToPump: number
  bearingRad: number // angle from player to worm head
  tremorIntensity: number // 0..1 continuous ground rumble
  breachDrama: number // 0..1 cinematic camera / FOV drama
  dustOcclude: number // 0..1 sun-blotting dust cloud factor
  isAboveGround: boolean
}

export interface SandWorm {
  group: THREE.Group
  telemetry: WormTelemetry
  update: (
    dt: number,
    time: number,
    playerPos: THREE.Vector3,
    pumpPos: THREE.Vector3 | null,
    pumpActive: boolean,
    dynamicState: DynamicTerrainState,
    particles: SandParticlePool,
    callbacks: {
      onBreachErupt: (pos: THREE.Vector3) => void
      onBreachSlam: (pos: THREE.Vector3) => void
      onBuryPump: () => void
    }
  ) => void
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
const SEGMENT_SPACING = 4.35 // ~200m colossal total length!
const MAX_RADIUS = 10.6      // ~21m+ diameter leviathan!

export function createSandWorm(): SandWorm {
  const group = new THREE.Group()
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
  const headCowl = new THREE.Mesh(headCowlGeo, armorMat)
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
  const gullet = new THREE.Mesh(gulletGeo, gulletMat)
  gullet.position.z = -SEGMENT_SPACING * 1.4
  headSeg.add(gullet)

  // Muscular pale-reddish inner oral rim ring
  const innerRimGeo = new THREE.TorusGeometry(headRadius * 0.96, headRadius * 0.16, 12, 24)
  const innerRim = new THREE.Mesh(innerRimGeo, innerLipMat)
  innerRim.position.z = SEGMENT_SPACING * 0.95
  headSeg.add(innerRim)

  // 10 massive flaring armored jaw petals around the circular maw
  const jawPetals: THREE.Group[] = []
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
    pivot.rotation.z = ang

    const petalMesh = new THREE.Mesh(
      petalGeo,
      p % 2 === 0 ? armorMat : dustyRidgeMat
    )
    petalMesh.scale.set(0.65, 1.0, 1.0)
    petalMesh.castShadow = true
    pivot.add(petalMesh)
    headSeg.add(pivot)
    jawPetals.push(pivot)
  }

  // THREE CONCENTRIC RINGS OF PALE, JAGGED CRYSTALLINE TEETH!
  const toothGeo = new THREE.ConeGeometry(0.45, 3.8, 5)
  toothGeo.translate(0, 1.9, 0) // Tip points +Y

  const toothRings: THREE.Group[] = []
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
      const tooth = new THREE.Mesh(toothGeo, toothMat)
      tooth.scale.set(scaleJitter * 0.85, scaleJitter, scaleJitter * 0.85)
      toothPivot.add(tooth)
      ringGroup.add(toothPivot)
    }
    headSeg.add(ringGroup)
    toothRings.push(ringGroup)
  }

  group.visible = false

  // -----------------------------------------------------------------
  // SUBTERRANEAN PATROL, APPROACH & BREACH CHOREOGRAPHY STATE
  // -----------------------------------------------------------------
  let phase: WormPhase = 'patrol'
  // Start patrolling in clear view ahead of the player (~210m away) so you immediately see its rolling wake!
  const subPos = new THREE.Vector2(135, -185)
  let subHeading = Math.PI * 0.65
  let subSpeed = 27.0
  let patrolAngle = 0.4
  let wakeSampleTimer = 0
  let wakeDustAccum = 0
  let breachSandAccum = 0
  let breachDustAccum = 0
  let craterCursor = 0

  // Breach arc state
  const breachOrigin = new THREE.Vector3()
  const breachDir = new THREE.Vector2(1, 0)
  let breachBaseY = 0
  let breachArcDist = 0 // Distance travelled along the 3D breach spline (0 -> ~340m)
  let breachSlammed = false
  let breachBuriedPump = false
  let breachPeakHeight = 82
  let breachSpan = 96
  let breachSpeed = 48

  let dustOcclude = 0
  let breachDrama = 0

  const headWorldPos = new THREE.Vector3(subPos.x, sampleBaseDuneHeight(subPos.x, subPos.y) - 8, subPos.y)

  // Wake history buffer (index 0 = active surging bow wave; 1..9 = trailing collapsed trench)
  const wakeTrail: { x: number; z: number; age: number }[] = []
  for (let i = 0; i < MAX_WAKE_POINTS; i++) {
    wakeTrail.push({ x: subPos.x - i * 14, z: subPos.y, age: i * 0.5 })
  }

  const telemetry: WormTelemetry = {
    phase,
    headPos: headWorldPos,
    distanceToPlayer: 220,
    distanceToPump: 999,
    bearingRad: 0,
    tremorIntensity: 0,
    breachDrama: 0,
    dustOcclude: 0,
    isAboveGround: false,
  }

  /**
   * Evaluates a smooth, awe-inspiring 3D breach trajectory parameterized by arc parameter `s` (meters):
   * - s < 0: deep subterranean approach straight toward breachOrigin
   * - 0 <= s <= arcLength: explosive eruption at ~68° angle, soaring up to +82m into the sky,
   *   arching majestically overhead, and slamming back down into the dunes!
   * - s > arcLength: plunging back deep under the desert floor along breachDir
   */
  const _evalTmp = new THREE.Vector3()
  const evaluateBreachPath = (s: number, time: number, out: THREE.Vector3): THREE.Vector3 => {
    const arcLen = 190.0 // Total above-ground curved arc length
    if (s < 0) {
      // Rising steeply underground into exit point
      const back = -s
      const horiz = -back * 0.42
      const depth = -back * 0.91
      return out.set(
        breachOrigin.x + breachDir.x * horiz,
        breachBaseY + depth - 4.0,
        breachOrigin.z + breachDir.y * horiz
      )
    } else if (s <= arcLen) {
      const u = s / arcLen // 0 = eruption, 0.5 = skyward apex, 1.0 = deafening impact slam!
      // Parabolic-cubic skyward leviathan arc
      const horiz = u * breachSpan
      const height = Math.sin(u * Math.PI) * breachPeakHeight - 4.5
      // Subtle organic serpentine undulation perpendicular to breach plane
      const perpX = -breachDir.y
      const perpZ = breachDir.x
      const sway = Math.sin(u * Math.PI * 2.2 - time * 1.4) * Math.sin(u * Math.PI) * 5.2
      return out.set(
        breachOrigin.x + breachDir.x * horiz + perpX * sway,
        breachBaseY + height,
        breachOrigin.z + breachDir.y * horiz + perpZ * sway
      )
    } else {
      // Plunging back down beneath the slam crater & levelling out underground
      const past = s - arcLen
      const diveT = Math.min(past / 45.0, 1.0)
      const horiz = breachSpan + past * (0.45 + 0.55 * diveT)
      const depth = -4.5 - Math.sin(diveT * Math.PI * 0.5) * 32.0 - Math.max(0, past - 45) * 0.1
      return out.set(
        breachOrigin.x + breachDir.x * horiz,
        breachBaseY + depth,
        breachOrigin.z + breachDir.y * horiz
      )
    }
  }

  const _segPos = new THREE.Vector3()
  const _segAhead = new THREE.Vector3()
  const _lookUp = new THREE.Vector3(0, 1, 0)
  const _dummyMat = new THREE.Matrix4()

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

  return {
    group,
    telemetry,

    update(dt, time, playerPos, pumpPos, pumpActive, dynamicState, particles, callbacks) {
      const clampedDt = Math.min(dt, 0.05)

      // Slowly soften old breach trenches as blowing sand refills them over ~80 seconds
      for (let i = 0; i < MAX_CRATERS; i++) {
        if (dynamicState.craters[i].depth > 0.01) {
          dynamicState.craters[i].depth = Math.max(
            0,
            dynamicState.craters[i].depth - clampedDt * 0.085
          )
        }
      }

      // Decay sun-blotting dust cloud occlusion smoothly
      dustOcclude = Math.max(0, dustOcclude - clampedDt * 0.13)

      // -------------------------------------------------------------
      // STATE 1 & 2: SUBTERRANEAN PATROL & PUMP-ATTRACTED APPROACH
      // -------------------------------------------------------------
      if (phase === 'patrol' || phase === 'approaching') {
        group.visible = false
        breachDrama += (0 - breachDrama) * (1 - Math.exp(-3.0 * clampedDt))

        if (pumpActive && pumpPos) {
          phase = 'approaching'
        } else {
          phase = 'patrol'
        }

        if (phase === 'patrol') {
          // Orbit continuously around player's broad region (~190-290m) so you can always spot its
          // colossal subterranean wake, collapsing dune crests, and dust plumes in the distance!
          patrolAngle += clampedDt * 0.115
          const orbitRadius = 215 + Math.sin(patrolAngle * 1.7) * 58
          const targetX = playerPos.x + Math.cos(patrolAngle) * orbitRadius
          const targetZ = playerPos.z + Math.sin(patrolAngle) * orbitRadius

          const desiredHeading = Math.atan2(targetZ - subPos.y, targetX - subPos.x)
          let dh = desiredHeading - subHeading
          while (dh > Math.PI) dh -= Math.PI * 2
          while (dh < -Math.PI) dh += Math.PI * 2
          subHeading += dh * Math.min(1, clampedDt * 1.15)
          subSpeed += (28.0 - subSpeed) * Math.min(1, clampedDt * 1.8)

          // Relax funnel if no pump active
          dynamicState.funnel.depth *= Math.exp(-2.2 * clampedDt)
        } else if (phase === 'approaching' && pumpPos) {
          // Bank smoothly and ACCELERATE straight toward the rhythmic sand pump!
          const dx = pumpPos.x - subPos.x
          const dz = pumpPos.z - subPos.y
          const distToPump = Math.hypot(dx, dz)

          const desiredHeading = Math.atan2(dz, dx)
          let dh = desiredHeading - subHeading
          while (dh > Math.PI) dh -= Math.PI * 2
          while (dh < -Math.PI) dh += Math.PI * 2
          // Tighter turning radius as it locks on
          const turnRate = distToPump < 120 ? 3.2 : 2.1
          subHeading += dh * Math.min(1, clampedDt * turnRate)

          // Accelerate dramatically as it closes in on the thumper!
          const targetSpd = distToPump < 150 ? 54.0 : 44.0
          subSpeed += (targetSpd - subSpeed) * Math.min(1, clampedDt * 2.5)

          // Open widening draining sand funnel around the pump as worm closes within 155m!
          const funnelFactor = Math.max(0, Math.min(1, 1.0 - (distToPump - 14) / 140))
          dynamicState.funnel.x = pumpPos.x
          dynamicState.funnel.z = pumpPos.z
          dynamicState.funnel.radius = 6.0 + funnelFactor * 28.0
          dynamicState.funnel.depth = funnelFactor * 7.2
          dynamicState.funnel.swirlPhase += clampedDt * (1.2 + funnelFactor * 2.8)

          // Emit swirling loose sand draining inward into the widening funnel!
          if (funnelFactor > 0.08) {
            const drainCount = Math.floor(2 + funnelFactor * 8)
            for (let k = 0; k < drainCount; k++) {
              const ang = Math.random() * Math.PI * 2
              const r = dynamicState.funnel.radius * (0.35 + Math.random() * 0.72)
              const px = pumpPos.x + Math.cos(ang) * r
              const pz = pumpPos.z + Math.sin(ang) * r
              const py = sampleDuneHeight(px, pz, dynamicState) + 0.2
              particles.emitSand(
                px,
                py,
                pz,
                -Math.cos(ang) * (4 + funnelFactor * 7) - Math.sin(ang) * 2.5,
                0.8 + Math.random() * 1.4,
                -Math.sin(ang) * (4 + funnelFactor * 7) + Math.cos(ang) * 2.5,
                0.24 + Math.random() * 0.22,
                0.95 + Math.random() * 0.45,
                0.35
              )
            }
            particles.applyFunnelPull(
              pumpPos.x,
              pumpPos.y - dynamicState.funnel.depth,
              pumpPos.z,
              dynamicState.funnel.radius * 1.15,
              18 * funnelFactor,
              clampedDt
            )
          }

          // TRIGGER VIOLENT BREACH ERUPTION right under the Sand Pump!
          if (distToPump < 15.0) {
            phase = 'breaching'
            breachOrigin.set(pumpPos.x, sampleBaseDuneHeight(pumpPos.x, pumpPos.z), pumpPos.z)
            breachBaseY = breachOrigin.y

            // Choose an awe-inspiring breach arc direction: continue along worm's approach heading,
            // nudged slightly oblique to the player if it would land directly on top of the camera
            const appX = Math.cos(subHeading)
            const appZ = Math.sin(subHeading)
            const toPlayerX = playerPos.x - pumpPos.x
            const toPlayerZ = playerPos.z - pumpPos.z
            const playerDist = Math.hypot(toPlayerX, toPlayerZ)
            let dirX = appX
            let dirZ = appZ
            if (playerDist > 1) {
              const dot = (appX * toPlayerX + appZ * toPlayerZ) / playerDist
              if (dot > 0.75 && playerDist < 95) {
                // Veer slightly sideways so the full colossal arc frames cinematically!
                dirX = -toPlayerZ / playerDist * 0.65 + appX * 0.75
                dirZ = toPlayerX / playerDist * 0.65 + appZ * 0.75
                const norm = Math.hypot(dirX, dirZ)
                dirX /= norm
                dirZ /= norm
              }
            }
            breachDir.set(dirX, dirZ)
            breachArcDist = 2.0
            breachSlammed = false
            breachBuriedPump = false
            breachPeakHeight = 76 + Math.random() * 14
            breachSpan = 88 + Math.random() * 14
            breachSpeed = 48.0
            group.visible = true

            // Carve violent eruption pit immediately under the pump
            addCrater(
              dynamicState,
              breachOrigin.x,
              breachOrigin.z,
              breachDir.x,
              breachDir.y,
              24,
              19,
              8.5
            )
            dustOcclude = Math.max(dustOcclude, 0.78)
            callbacks.onBreachErupt(breachOrigin)

            // Massive initial sand explosion skyward!
            for (let k = 0; k < 140; k++) {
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
            for (let k = 0; k < 42; k++) {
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
                4.2 + Math.random() * 2.2,
                0.56
              )
            }
          }
        }

        // Advance subterranean position & update surging wake + trailing collapsed trench
        subPos.x += Math.cos(subHeading) * subSpeed * clampedDt
        subPos.y += Math.sin(subHeading) * subSpeed * clampedDt

        const surfaceY = sampleBaseDuneHeight(subPos.x, subPos.y)
        headWorldPos.set(subPos.x, surfaceY + 4.0, subPos.y)

        // Record wake trail smoothly
        wakeSampleTimer += clampedDt
        if (wakeSampleTimer >= 0.28) {
          wakeSampleTimer = 0
          for (let i = MAX_WAKE_POINTS - 1; i > 0; i--) {
            wakeTrail[i].x = wakeTrail[i - 1].x
            wakeTrail[i].z = wakeTrail[i - 1].z
            wakeTrail[i].age = wakeTrail[i - 1].age + 0.28
          }
        }
        wakeTrail[0].x = subPos.x
        wakeTrail[0].z = subPos.y
        wakeTrail[0].age = 0

        // Push wake points into dynamic terrain shader!
        const approachBoost = phase === 'approaching' ? 1.38 : 1.0
        for (let i = 0; i < MAX_WAKE_POINTS; i++) {
          const wp = dynamicState.wakePoints[i]
          wp.x = wakeTrail[i].x
          wp.z = wakeTrail[i].z
          if (i === 0) {
            // Surging subterranean bow swell rolling under the dunes!
            wp.radius = 23.0 * approachBoost
            wp.intensity = 10.5 * approachBoost
          } else if (i === 1) {
            // Transitioning shoulder behind bow wave
            wp.radius = 20.0 * approachBoost
            wp.intensity = 5.2 * approachBoost
          } else {
            // Buckled, collapsed trailing trough behind the worm's wake
            const decay = 1.0 - (i - 1) / MAX_WAKE_POINTS
            wp.radius = 16.5 + i * 1.1
            wp.intensity = -5.2 * decay * approachBoost
          }
        }

        // Spawn heavy billowing dust plumes & tumbling sand along the subterranean wake!
        wakeDustAccum += clampedDt * (phase === 'approaching' ? 32 : 17)
        while (wakeDustAccum >= 1) {
          wakeDustAccum -= 1
          const behind = Math.random() * 34
          const side = (Math.random() - 0.5) * 24
          const px = subPos.x - Math.cos(subHeading) * behind - Math.sin(subHeading) * side
          const pz = subPos.y - Math.sin(subHeading) * behind + Math.cos(subHeading) * side
          const py = sampleDuneHeight(px, pz, dynamicState)

          particles.emitDust(
            px,
            py + 1.5 + Math.random() * 3,
            pz,
            -Math.cos(subHeading) * 3 + (Math.random() - 0.5) * 4,
            4.5 + Math.random() * 5.5 * approachBoost,
            -Math.sin(subHeading) * 3 + (Math.random() - 0.5) * 4,
            4.2 + Math.random() * 4.5,
            4.8,
            3.2 + Math.random() * 1.8,
            0.38 * Math.min(approachBoost, 1.25)
          )

          // Buckling crest sand spray kicked up at the surging bow wave
          if (Math.random() < 0.72) {
            particles.emitSand(
              subPos.x + (Math.random() - 0.5) * 18,
              surfaceY + 6.0,
              subPos.y + (Math.random() - 0.5) * 18,
              (Math.random() - 0.5) * 12,
              6.5 + Math.random() * 9.5 * approachBoost,
              (Math.random() - 0.5) * 12,
              0.55 + Math.random() * 0.65,
              1.3 + Math.random() * 0.8
            )
          }
        }
      }
      // -------------------------------------------------------------
      // STATE 3 & 4: VIOLENT BREACH, SKYWARD ARC & DEAFENING SLAM!
      // -------------------------------------------------------------
      else if (phase === 'breaching' || phase === 'submerging') {
        group.visible = true

        // Ease speed dramatically: explosive launch -> majestic heavy apex hang -> accelerating slam!
        const arcProgress = breachArcDist / 190.0
        const speedCurve =
          arcProgress < 0.35
            ? 56.0
            : arcProgress < 0.72
              ? 36.0 // Hang dramatically at skyward apex so player feels monumental weight!
              : 54.0
        breachSpeed += (speedCurve - breachSpeed) * Math.min(1, clampedDt * 3.5)
        breachArcDist += breachSpeed * clampedDt

        // Soften subterranean wake points while worm is airborne
        for (let i = 0; i < MAX_WAKE_POINTS; i++) {
          dynamicState.wakePoints[i].intensity *= Math.exp(-2.8 * clampedDt)
        }
        dynamicState.funnel.depth *= Math.exp(-1.5 * clampedDt)

        // Bury the sand pump as the colossal body rips through and blankets the site
        if (!breachBuriedPump && breachArcDist > 26) {
          breachBuriedPump = true
          callbacks.onBuryPump()
        }

        // Update all 46 overlapping armored segments along the 3D breach spline!
        let visibleSegments = 0
        for (let i = 0; i < SEGMENT_COUNT; i++) {
          const segS = breachArcDist - i * SEGMENT_SPACING
          evaluateBreachPath(segS, time, _segPos)
          evaluateBreachPath(segS + 2.5, time, _segAhead)

          const seg = segments[i]
          seg.position.copy(_segPos)

          // Orient segment tangent along breach trajectory with subtle rolling twist
          _dummyMat.lookAt(_segAhead, _segPos, _lookUp)
          seg.quaternion.setFromRotationMatrix(_dummyMat)
          seg.rotateZ(Math.sin(time * 1.4 - i * 0.14) * 0.25)

          const localGround = sampleBaseDuneHeight(_segPos.x, _segPos.z)
          const above = _segPos.y > localGround - segmentRadii[i] * 1.35
          seg.visible = above
          if (above) visibleSegments++

          if (i === 0) {
            headWorldPos.copy(_segPos)
          }
        }
        syncBodyInstances()

        // Flare the massive circular maw wide open as the leviathan surges skyward!
        const mawFlare =
          arcProgress < 1.0
            ? Math.sin(Math.min(arcProgress, 1.0) * Math.PI) * 0.58 + 0.18
            : 0.12
        for (let p = 0; p < jawPetals.length; p++) {
          jawPetals[p].rotation.y = -mawFlare + Math.sin(time * 5 + p) * 0.04
        }
        for (let r = 0; r < toothRings.length; r++) {
          const s = 1.0 + mawFlare * 0.14
          toothRings[r].scale.set(s, s, 1)
          toothRings[r].rotation.z = Math.sin(time * 2.2 + r) * 0.05
        }

        // HEAVY CURTAINS OF SAND CASCADING OFF RISING & ARCHING BODY SEGMENTS!
        if (visibleSegments > 0) {
          breachSandAccum += clampedDt * 185
          while (breachSandAccum >= 1) {
            breachSandAccum -= 1
            const segIdx = Math.floor(Math.random() * Math.min(SEGMENT_COUNT, 34))
            const seg = segments[segIdx]
            if (!seg.visible) continue
            const r = segmentRadii[segIdx]
            const ang = Math.random() * Math.PI * 2
            const sx = seg.position.x + Math.cos(ang) * r * 0.98
            const sy = seg.position.y + Math.sin(ang) * r * 0.85
            const sz = seg.position.z + Math.sin(ang) * r * 0.98
            particles.emitSand(
              sx,
              sy,
              sz,
              Math.cos(ang) * (3 + Math.random() * 6),
              -3.5 - Math.random() * 8.0,
              Math.sin(ang) * (3 + Math.random() * 6),
              0.68 + Math.random() * 0.92,
              1.85 + Math.random() * 1.35,
              1.15
            )
          }

          // Billowing sun-blotting dust clouds around exit crater & airborne body
          breachDustAccum += clampedDt * 26
          while (breachDustAccum >= 1) {
            breachDustAccum -= 1
            const pickBody = Math.random() < 0.6
            if (pickBody) {
              const segIdx = Math.floor(Math.random() * 24)
              const seg = segments[segIdx]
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
                  3.8 + Math.random() * 1.6,
                  0.45
                )
              }
            } else {
              // Continuous boiling dust from exit hole
              particles.emitDust(
                breachOrigin.x + (Math.random() - 0.5) * 20,
                breachBaseY + 3,
                breachOrigin.z + (Math.random() - 0.5) * 20,
                (Math.random() - 0.5) * 10,
                8 + Math.random() * 11,
                (Math.random() - 0.5) * 10,
                7.0 + Math.random() * 5,
                6.2,
                3.6 + Math.random() * 1.8,
                0.48
              )
            }
          }
        }

        // DEAFENING IMPACT SLAM WHEN THE MASSIVE HEAD CRASHES BACK INTO THE DUNES!
        if (!breachSlammed && breachArcDist >= 188.0) {
          breachSlammed = true
          phase = 'submerging'
          const slamX = breachOrigin.x + breachDir.x * breachSpan
          const slamZ = breachOrigin.z + breachDir.y * breachSpan
          const slamY = sampleBaseDuneHeight(slamX, slamZ)
          const slamPos = new THREE.Vector3(slamX, slamY, slamZ)

          // Carve colossal churning trench connecting eruption pit & impact slam across desert floor!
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
          callbacks.onBreachSlam(slamPos)

          // Colossal radial shockwave wall of displaced sand & billowing dust!
          for (let k = 0; k < 180; k++) {
            const ang = (k / 180) * Math.PI * 2 + Math.random() * 0.1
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
          for (let k = 0; k < 56; k++) {
            const ang = (k / 56) * Math.PI * 2 + Math.random() * 0.2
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

        // Keep sun-dimming atmospheric dust high during main airborne arc
        if (breachArcDist < 220) {
          dustOcclude = Math.max(dustOcclude, 0.55 * Math.sin(Math.min(breachArcDist / 220, 1) * Math.PI))
        }

        const targetDrama = breachArcDist < 235 ? 1.0 : 0.0
        breachDrama += (targetDrama - breachDrama) * (1 - Math.exp(-3.2 * clampedDt))

        // Finish breach once the entire 200m tail submerges beneath the churning trench
        const tailS = breachArcDist - (SEGMENT_COUNT - 1) * SEGMENT_SPACING
        if (tailS > 225) {
          phase = 'patrol'
          group.visible = false
          // Resume patrolling seamlessly from the slam exit heading
          const exitPos = evaluateBreachPath(breachArcDist, time, _evalTmp)
          subPos.set(exitPos.x, exitPos.z)
          subHeading = Math.atan2(breachDir.y, breachDir.x)
          subSpeed = 30.0
          patrolAngle = Math.atan2(subPos.y - playerPos.z, subPos.x - playerPos.x)
          for (let i = 0; i < MAX_WAKE_POINTS; i++) {
            wakeTrail[i].x = subPos.x - breachDir.x * i * 14
            wakeTrail[i].z = subPos.y - breachDir.y * i * 14
          }
        }
      }

      // -------------------------------------------------------------
      // UPDATE TELEMETRY FOR AUDIO, CAMERA SHAKE & COMPASS HUD
      // -------------------------------------------------------------
      const dxP = headWorldPos.x - playerPos.x
      const dzP = headWorldPos.z - playerPos.z
      const distPlayer = Math.hypot(dxP, dzP)

      let distPump = 999
      if (pumpPos) {
        distPump = Math.hypot(headWorldPos.x - pumpPos.x, headWorldPos.z - pumpPos.z)
      }

      // Ground tremor builds steadily as worm passes nearby or breaches
      let tremor = 0
      if (phase === 'breaching' || phase === 'submerging') {
        tremor = Math.max(0.35, 1.0 - distPlayer / 380)
      } else {
        const range = phase === 'approaching' ? 320 : 250
        const raw = Math.max(0, 1.0 - distPlayer / range)
        tremor = Math.pow(raw, 1.45) * (phase === 'approaching' ? 0.92 : 0.45)
      }

      telemetry.phase = phase
      telemetry.distanceToPlayer = distPlayer
      telemetry.distanceToPump = distPump
      telemetry.bearingRad = Math.atan2(dxP, dzP)
      telemetry.tremorIntensity = tremor
      telemetry.breachDrama = breachDrama
      telemetry.dustOcclude = dustOcclude
      telemetry.isAboveGround = phase === 'breaching' || phase === 'submerging'
    },

    dispose() {
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh) obj.geometry.dispose()
      })
      for (const part of instancedParts) part.mesh.dispose()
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
