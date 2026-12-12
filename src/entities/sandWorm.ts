import * as THREE from 'three'
import {
  type DynamicTerrainState,
  MAX_CRATERS,
  MAX_WAKE_POINTS,
  sampleDuneHeight,
} from '../world/duneMath'
import type { LandmarkSystem } from '../world/landmarks'
import type { SandParticlePool } from '../world/particleSystem'

export type WormPhase =
  | 'patrol'
  | 'approaching'
  | 'surface_skim'
  | 'ridden'
  | 'breaching'
  | 'vertical_ambush'
  | 'submerging'
  | 'distant_breach'

export interface WormTelemetry {
  phase: WormPhase
  headPos: THREE.Vector3
  distanceToPlayer: number
  distanceToPump: number
  bearingRad: number
  tremorIntensity: number
  breachDrama: number
  dustOcclude: number
  isAboveGround: boolean
  canMount: boolean
  isRidden: boolean
  rideSpeed: number
  rideSteer: number
}

export interface WormMountPose {
  position: THREE.Vector3
  forward: THREE.Vector3
  up: THREE.Vector3
  velocity: THREE.Vector3
}

export interface SandWormCallbacks {
  onBreachErupt: (pos: THREE.Vector3, isDistant: boolean) => void
  onBreachSlam: (pos: THREE.Vector3, isDistant: boolean) => void
  onBuryPump: () => void
  onSwallowPlayer: () => void
  onBowWavePush: (pushX: number, pushY: number, pushZ: number) => void
}

export interface SandWorm {
  group: THREE.Group
  telemetry: WormTelemetry
  mountWorm: () => boolean
  dismountWorm: () => WormMountPose
  getMountPose: (out: WormMountPose) => void
  update: (
    dt: number,
    time: number,
    playerPos: THREE.Vector3,
    playerOnSafeRock: boolean,
    playerNoise: number,
    steerInput: number,
    pumpPos: THREE.Vector3 | null,
    pumpActive: boolean,
    dynamicState: DynamicTerrainState,
    landmarks: LandmarkSystem,
    particles: SandParticlePool,
    callbacks: SandWormCallbacks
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

  const grad = ctx.createLinearGradient(0, 0, 0, h)
  grad.addColorStop(0, '#46382c')
  grad.addColorStop(0.35, '#5b4837')
  grad.addColorStop(0.7, '#3f3227')
  grad.addColorStop(1, '#2b221a')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, w, h)

  for (let i = 0; i < 18; i++) {
    const x = (i / 18) * w
    ctx.fillStyle = 'rgba(22, 16, 12, 0.55)'
    ctx.fillRect(x, 0, 4, h)
    ctx.fillStyle = 'rgba(182, 150, 108, 0.22)'
    ctx.fillRect(x + 4, 0, 3, h)
  }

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

  ctx.fillStyle = 'rgba(208, 180, 138, 0.28)'
  ctx.fillRect(0, 0, w, 46)
  ctx.fillRect(0, h - 54, w, 54)

  const map = new THREE.CanvasTexture(cCol)
  map.colorSpace = THREE.SRGBColorSpace
  map.wrapS = THREE.RepeatWrapping
  map.wrapT = THREE.RepeatWrapping
  map.repeat.set(3, 1)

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
    bctx.fillStyle =
      Math.random() > 0.5 ? 'rgba(235,235,235,0.28)' : 'rgba(25,25,25,0.28)'
    bctx.fillRect(x, y, 2 + Math.random() * 3, 8 + Math.random() * 28)
  }

  const bumpMap = new THREE.CanvasTexture(cBump)
  bumpMap.wrapS = THREE.RepeatWrapping
  bumpMap.wrapT = THREE.RepeatWrapping
  bumpMap.repeat.set(3, 1)

  const cRough = document.createElement('canvas')
  cRough.width = w
  cRough.height = h
  const rctx = cRough.getContext('2d')!
  rctx.fillStyle = '#d8d8d8'
  rctx.fillRect(0, 0, w, h)
  for (let i = 0; i < 500; i++) {
    rctx.fillStyle = 'rgba(130,130,130,0.3)'
    rctx.fillRect(
      Math.random() * w,
      Math.random() * h,
      6 + Math.random() * 16,
      12 + Math.random() * 32
    )
  }
  const roughnessMap = new THREE.CanvasTexture(cRough)
  roughnessMap.wrapS = THREE.RepeatWrapping
  roughnessMap.wrapT = THREE.RepeatWrapping
  roughnessMap.repeat.set(3, 1)

  return { map, bumpMap, roughnessMap }
}

const SEGMENT_COUNT = 46
const BODY_COUNT = SEGMENT_COUNT - 1
const SEGMENT_SPACING = 4.35 // ~200m colossal total length
const MAX_RADIUS = 10.6
const MOUNT_SEGMENT_IDX = 5

interface ScuteDescriptor {
  segIdx: number
  localMat: THREE.Matrix4
  isDusty: boolean
}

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

  const hookMetalMat = new THREE.MeshStandardMaterial({
    color: '#d4a35d',
    emissive: '#8f4d18',
    emissiveIntensity: 0.45,
    roughness: 0.35,
    metalness: 0.85,
  })

  // -----------------------------------------------------------------
  // PRECOMPUTE SEGMENT RADII & INSTANCED BODY MESHES (~18 DRAW CALLS TOTAL!)
  // -----------------------------------------------------------------
  const segmentRadii: number[] = []
  for (let i = 0; i < SEGMENT_COUNT; i++) {
    const t = i / (SEGMENT_COUNT - 1)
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
  }

  // Shared geometries oriented with cylinder axis along local +Z (forward toward head)
  const mainRingGeo = new THREE.CylinderGeometry(1.06, 0.94, 1.38, 20, 1, false)
  mainRingGeo.rotateX(Math.PI / 2)

  const flangeGeo = new THREE.CylinderGeometry(1.13, 1.02, 0.56, 20, 1, true)
  flangeGeo.rotateX(Math.PI / 2)

  const jointGeo = new THREE.CylinderGeometry(0.89, 0.89, 0.95, 16)
  jointGeo.rotateX(Math.PI / 2)

  const ridgePlateGeo = new THREE.BoxGeometry(0.28, 0.24, 1.18)

  // Instanced body rings, flanges, and joints (3 draw calls instead of 135!)
  const ringInstanced = new THREE.InstancedMesh(mainRingGeo, armorMat, BODY_COUNT)
  ringInstanced.castShadow = true
  ringInstanced.receiveShadow = true
  ringInstanced.frustumCulled = false
  group.add(ringInstanced)

  const flangeInstanced = new THREE.InstancedMesh(flangeGeo, dustyRidgeMat, BODY_COUNT)
  flangeInstanced.receiveShadow = true
  flangeInstanced.frustumCulled = false
  group.add(flangeInstanced)

  const jointInstanced = new THREE.InstancedMesh(jointGeo, darkJointMat, BODY_COUNT)
  jointInstanced.frustumCulled = false
  group.add(jointInstanced)

  // Precompute local scute transforms across all 45 body segments -> 2 InstancedMeshes!
  const armorScutes: ScuteDescriptor[] = []
  const dustyScutes: ScuteDescriptor[] = []
  const _tmpPos = new THREE.Vector3()
  const _tmpQuat = new THREE.Quaternion()
  const _tmpScale = new THREE.Vector3()
  const _tmpZAxis = new THREE.Vector3(0, 0, 1)

  for (let i = 1; i < SEGMENT_COUNT; i++) {
    const radius = segmentRadii[i]
    const scuteCount = i < 24 ? 8 : 6
    for (let s = 0; s < scuteCount; s++) {
      const ang = (s / scuteCount) * Math.PI * 2 + (i % 2) * 0.22
      const rOut = radius * 1.04
      _tmpPos.set(Math.cos(ang) * rOut, Math.sin(ang) * rOut, 0)
      _tmpQuat.setFromAxisAngle(_tmpZAxis, ang - Math.PI / 2)
      _tmpScale.set(radius * 0.34, radius * 0.13, SEGMENT_SPACING * 0.88)
      const localMat = new THREE.Matrix4().compose(_tmpPos, _tmpQuat, _tmpScale)
      const desc: ScuteDescriptor = { segIdx: i, localMat, isDusty: s % 2 !== 0 }
      if (desc.isDusty) dustyScutes.push(desc)
      else armorScutes.push(desc)
    }
  }

  const scuteArmorInstanced = new THREE.InstancedMesh(
    ridgePlateGeo,
    armorMat,
    armorScutes.length
  )
  scuteArmorInstanced.frustumCulled = false
  group.add(scuteArmorInstanced)

  const scuteDustyInstanced = new THREE.InstancedMesh(
    ridgePlateGeo,
    dustyRidgeMat,
    dustyScutes.length
  )
  scuteDustyInstanced.frustumCulled = false
  group.add(scuteDustyInstanced)

  // Precomputed per-segment local matrices for ring, flange, joint
  const ringLocalMats: THREE.Matrix4[] = []
  const flangeLocalMats: THREE.Matrix4[] = []
  const jointLocalMats: THREE.Matrix4[] = []
  for (let i = 1; i < SEGMENT_COUNT; i++) {
    const r = segmentRadii[i]
    ringLocalMats.push(
      new THREE.Matrix4().makeScale(r, r, SEGMENT_SPACING * 0.85)
    )
    const fMat = new THREE.Matrix4().makeScale(r, r, SEGMENT_SPACING * 0.42)
    fMat.setPosition(0, 0, -SEGMENT_SPACING * 0.25)
    flangeLocalMats.push(fMat)

    const jMat = new THREE.Matrix4().makeScale(r, r, SEGMENT_SPACING * 0.45)
    jMat.setPosition(0, 0, -SEGMENT_SPACING * 0.52)
    jointLocalMats.push(jMat)
  }

  // -----------------------------------------------------------------
  // HEAD SEGMENT: CAVERNOUS MAW + FLARING PETALS + INSTANCED TEETH
  // -----------------------------------------------------------------
  const headSeg = new THREE.Group()
  group.add(headSeg)
  const headRadius = segmentRadii[0]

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

  const innerRimGeo = new THREE.TorusGeometry(headRadius * 0.96, headRadius * 0.16, 12, 24)
  const innerRim = new THREE.Mesh(innerRimGeo, innerLipMat)
  innerRim.position.z = SEGMENT_SPACING * 0.95
  headSeg.add(innerRim)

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

    const petalMesh = new THREE.Mesh(petalGeo, p % 2 === 0 ? armorMat : dustyRidgeMat)
    petalMesh.scale.set(0.65, 1.0, 1.0)
    petalMesh.castShadow = true
    pivot.add(petalMesh)
    headSeg.add(pivot)
    jawPetals.push(pivot)
  }

  // All 82 jagged crystalline teeth batched into a SINGLE InstancedMesh!
  const toothGeo = new THREE.ConeGeometry(0.45, 3.8, 5)
  toothGeo.translate(0, 1.9, 0)
  const ringConfigs = [
    { count: 32, rScale: 0.96, zOffset: SEGMENT_SPACING * 1.02, toothScale: 1.08, tiltIn: 0.48 },
    { count: 28, rScale: 0.78, zOffset: SEGMENT_SPACING * 0.58, toothScale: 0.92, tiltIn: 0.68 },
    { count: 22, rScale: 0.58, zOffset: SEGMENT_SPACING * 0.12, toothScale: 0.74, tiltIn: 0.85 },
  ]
  const totalTeeth = ringConfigs.reduce((acc, c) => acc + c.count, 0)
  const teethInstanced = new THREE.InstancedMesh(toothGeo, toothMat, totalTeeth)
  teethInstanced.frustumCulled = false
  headSeg.add(teethInstanced)

  const toothDummy = new THREE.Object3D()
  let toothIdx = 0
  for (const cfg of ringConfigs) {
    for (let k = 0; k < cfg.count; k++) {
      const ang = (k / cfg.count) * Math.PI * 2 + cfg.zOffset * 0.3
      toothDummy.position.set(
        Math.cos(ang) * headRadius * cfg.rScale,
        Math.sin(ang) * headRadius * cfg.rScale,
        cfg.zOffset
      )
      toothDummy.rotation.set(cfg.tiltIn + (k % 3) * 0.08, 0, ang + Math.PI / 2, 'ZXY')
      const scaleJitter = cfg.toothScale * (0.78 + ((k * 37) % 10) * 0.045)
      toothDummy.scale.set(scaleJitter * 0.85, scaleJitter, scaleJitter * 0.85)
      toothDummy.updateMatrix()
      teethInstanced.setMatrixAt(toothIdx++, toothDummy.matrix)
    }
  }
  teethInstanced.instanceMatrix.needsUpdate = true

  // -----------------------------------------------------------------
  // MAKER-HOOK HARNESS VISUAL (SHOWN ON DORSAL PLATES WHEN RIDDEN!)
  // -----------------------------------------------------------------
  const makerHooksGroup = new THREE.Group()
  makerHooksGroup.visible = false
  const hookBarGeo = new THREE.CylinderGeometry(0.11, 0.11, 3.2, 8)
  const hookTipGeo = new THREE.ConeGeometry(0.28, 0.9, 6)
  for (const side of [-1, 1]) {
    const rod = new THREE.Mesh(hookBarGeo, hookMetalMat)
    rod.position.set(side * 1.45, 0.45, 0.5)
    rod.rotation.z = side * 0.38
    rod.rotation.x = 0.25
    makerHooksGroup.add(rod)

    const tip = new THREE.Mesh(hookTipGeo, hookMetalMat)
    tip.position.set(side * 2.05, -0.75, 0.9)
    tip.rotation.z = Math.PI + side * 0.35
    makerHooksGroup.add(tip)
  }
  group.add(makerHooksGroup)

  group.visible = false

  // -----------------------------------------------------------------
  // PARALLEL-TRANSPORT (BISHOP) FRAME ARRAYS FOR ALL 46 SEGMENTS
  // -----------------------------------------------------------------
  const segPositions: THREE.Vector3[] = []
  const segTangents: THREE.Vector3[] = []
  const segRights: THREE.Vector3[] = []
  const segUps: THREE.Vector3[] = []
  const segVisible: boolean[] = []
  const segMatrices: THREE.Matrix4[] = []

  for (let i = 0; i < SEGMENT_COUNT; i++) {
    segPositions.push(new THREE.Vector3())
    segTangents.push(new THREE.Vector3(0, 0, 1))
    segRights.push(new THREE.Vector3(1, 0, 0))
    segUps.push(new THREE.Vector3(0, 1, 0))
    segVisible.push(false)
    segMatrices.push(new THREE.Matrix4())
  }

  const _zeroMat = new THREE.Matrix4().makeScale(0, 0, 0)
  const _combMat = new THREE.Matrix4()
  const _transportQuat = new THREE.Quaternion()
  const _worldUp = new THREE.Vector3(0, 1, 0)
  const _refLateral = new THREE.Vector3()
  const _rRot = new THREE.Vector3()
  const _uRot = new THREE.Vector3()

  /**
   * Computes smooth, flip-free Parallel-Transport (Bishop) frames along the 46-segment spine
   * and uploads all InstancedMesh transforms in one tight pass!
   */
  const syncInstancesFromSpine = (
    time: number,
    refLateralVec: THREE.Vector3 | null,
    dynamicState: DynamicTerrainState,
    forceVisibleThreshold = 1.35
  ): number => {
    let visibleCount = 0

    // 1. Compute unit tangents from tail toward head (+Z forward)
    for (let i = 0; i < SEGMENT_COUNT; i++) {
      if (i === 0) {
        segTangents[0].subVectors(segPositions[0], segPositions[1])
      } else if (i === SEGMENT_COUNT - 1) {
        segTangents[i].subVectors(segPositions[i - 1], segPositions[i])
      } else {
        segTangents[i].subVectors(segPositions[i - 1], segPositions[i + 1])
      }
      if (segTangents[i].lengthSq() < 1e-6) {
        segTangents[i].set(0, 0, 1)
      } else {
        segTangents[i].normalize()
      }
    }

    // 2. Seed stable initial frame at head (i = 0) with zero vertical gimbal singularity!
    const t0 = segTangents[0]
    if (refLateralVec && refLateralVec.lengthSq() > 0.01) {
      // Breach / Vertical Ambush: lateral vector lies horizontally perpendicular to the breach plane,
      // so t0 x lateral is ALWAYS perpendicular to t0 even when t0 points straight up (+Y) or straight down (-Y)!
      segUps[0].crossVectors(t0, refLateralVec)
      if (segUps[0].lengthSq() < 1e-5) {
        segUps[0].set(0, 0, 1)
      } else {
        segUps[0].normalize()
      }
      segRights[0].crossVectors(segUps[0], t0).normalize()
    } else {
      // Horizontal surface-skim / ridden: anchor cleanly against world up
      segRights[0].crossVectors(_worldUp, t0)
      if (segRights[0].lengthSq() < 1e-5) {
        segRights[0].set(1, 0, 0)
      } else {
        segRights[0].normalize()
      }
      segUps[0].crossVectors(t0, segRights[0]).normalize()
    }

    // 3. Parallel-transport frame from head -> tail!
    for (let i = 1; i < SEGMENT_COUNT; i++) {
      _transportQuat.setFromUnitVectors(segTangents[i - 1], segTangents[i])
      segUps[i].copy(segUps[i - 1]).applyQuaternion(_transportQuat)
      // Gram-Schmidt orthonormalization against T_i
      const dotTU = segUps[i].dot(segTangents[i])
      segUps[i].addScaledVector(segTangents[i], -dotTU).normalize()
      segRights[i].crossVectors(segUps[i], segTangents[i]).normalize()
    }

    // 4. Build world matrices + update head & InstancedMeshes
    for (let i = 0; i < SEGMENT_COUNT; i++) {
      const pos = segPositions[i]
      const groundY = sampleDuneHeight(pos.x, pos.z, dynamicState)
      const above = pos.y > groundY - segmentRadii[i] * forceVisibleThreshold
      segVisible[i] = above
      if (above) visibleCount++

      // Subtle living muscular axial roll along the body
      const roll =
        phase === 'ridden'
          ? -smoothSteer * 0.22 + Math.sin(time * 1.6 - i * 0.12) * 0.06
          : Math.sin(time * 1.4 - i * 0.14) * 0.18
      const cosR = Math.cos(roll)
      const sinR = Math.sin(roll)
      _rRot
        .copy(segRights[i])
        .multiplyScalar(cosR)
        .addScaledVector(segUps[i], sinR)
      _uRot
        .copy(segUps[i])
        .multiplyScalar(cosR)
        .addScaledVector(segRights[i], -sinR)

      // Store rolled basis so sand curtains & riding perch match exact rendered orientation
      segRights[i].copy(_rRot)
      segUps[i].copy(_uRot)

      segMatrices[i].makeBasis(_rRot, _uRot, segTangents[i])
      segMatrices[i].setPosition(pos)

      if (i === 0) {
        headSeg.visible = above
        headSeg.position.copy(pos)
        headSeg.quaternion.setFromRotationMatrix(segMatrices[0])
      } else {
        const bodyIdx = i - 1
        if (above) {
          _combMat.multiplyMatrices(segMatrices[i], ringLocalMats[bodyIdx])
          ringInstanced.setMatrixAt(bodyIdx, _combMat)

          _combMat.multiplyMatrices(segMatrices[i], flangeLocalMats[bodyIdx])
          flangeInstanced.setMatrixAt(bodyIdx, _combMat)

          _combMat.multiplyMatrices(segMatrices[i], jointLocalMats[bodyIdx])
          jointInstanced.setMatrixAt(bodyIdx, _combMat)
        } else {
          ringInstanced.setMatrixAt(bodyIdx, _zeroMat)
          flangeInstanced.setMatrixAt(bodyIdx, _zeroMat)
          jointInstanced.setMatrixAt(bodyIdx, _zeroMat)
        }
      }
    }

    // Update instanced dorsal & lateral keel scutes
    for (let s = 0; s < armorScutes.length; s++) {
      const d = armorScutes[s]
      if (segVisible[d.segIdx]) {
        _combMat.multiplyMatrices(segMatrices[d.segIdx], d.localMat)
        scuteArmorInstanced.setMatrixAt(s, _combMat)
      } else {
        scuteArmorInstanced.setMatrixAt(s, _zeroMat)
      }
    }
    for (let s = 0; s < dustyScutes.length; s++) {
      const d = dustyScutes[s]
      if (segVisible[d.segIdx]) {
        _combMat.multiplyMatrices(segMatrices[d.segIdx], d.localMat)
        scuteDustyInstanced.setMatrixAt(s, _combMat)
      } else {
        scuteDustyInstanced.setMatrixAt(s, _zeroMat)
      }
    }

    ringInstanced.instanceMatrix.needsUpdate = true
    flangeInstanced.instanceMatrix.needsUpdate = true
    jointInstanced.instanceMatrix.needsUpdate = true
    scuteArmorInstanced.instanceMatrix.needsUpdate = true
    scuteDustyInstanced.instanceMatrix.needsUpdate = true

    return visibleCount
  }

  // -----------------------------------------------------------------
  // LIVING LEVIATHAN STATE MACHINE
  // -----------------------------------------------------------------
  let phase: WormPhase = 'patrol'
  const subPos = new THREE.Vector2(130, -170)
  let subHeading = Math.PI * 0.65
  let subSpeed = 28.0
  let patrolAngle = 0.4
  let wakeSampleTimer = 0
  let wakeDustAccum = 0
  let breachSandAccum = 0
  let breachDustAccum = 0
  let craterCursor = 0

  // Surface-Skim & Worm-Riding Spine History Buffer (128 dense waypoints -> smooth 200m body!)
  const SPINE_HISTORY = 140
  const spineHistory: THREE.Vector3[] = []
  for (let i = 0; i < SPINE_HISTORY; i++) {
    spineHistory.push(new THREE.Vector3(subPos.x - i * 1.8, 0, subPos.y))
  }
  let spineSampleAccum = 0
  let skimTimer = 0
  let skimCooldown = 14.0
  let distantBreachCooldown = 26.0
  let smoothSteer = 0
  let breachStyleToggle = 0
  let swallowCooldown = 0
  let bowPushCooldown = 0

  // Breach / Vertical Ambush / Distant Breach state
  const breachOrigin = new THREE.Vector3()
  const breachDir = new THREE.Vector2(1, 0)
  let breachBaseY = 0
  let breachArcDist = 0
  let breachSlammed = false
  let breachBuriedPump = false
  let breachPeakHeight = 82
  let breachSpan = 96
  let breachSpeed = 48
  let isCurrentBreachDistant = false

  // Vertical Maw Ambush timer
  let verticalTimer = 0
  let verticalSlammed = false

  let dustOcclude = 0
  let breachDrama = 0

  const headWorldPos = new THREE.Vector3(
    subPos.x,
    sampleDuneHeight(subPos.x, subPos.y) - 8,
    subPos.y
  )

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
    canMount: false,
    isRidden: false,
    rideSpeed: 0,
    rideSteer: 0,
  }

  const seedSpineAtSubPos = (dynamicState: DynamicTerrainState, surfaceLift: number) => {
    const dirX = Math.cos(subHeading)
    const dirZ = Math.sin(subHeading)
    for (let i = 0; i < SPINE_HISTORY; i++) {
      const wx = subPos.x - dirX * (i * 1.65)
      const wz = subPos.y - dirZ * (i * 1.65)
      const wy = sampleDuneHeight(wx, wz, dynamicState) + surfaceLift
      spineHistory[i].set(wx, wy, wz)
    }
  }

  const sampleSpineByArcDistance = (distBack: number, out: THREE.Vector3): THREE.Vector3 => {
    let accum = 0
    for (let i = 0; i < SPINE_HISTORY - 1; i++) {
      const a = spineHistory[i]
      const b = spineHistory[i + 1]
      const segLen = a.distanceTo(b)
      if (accum + segLen >= distBack) {
        const t = segLen > 1e-4 ? (distBack - accum) / segLen : 0
        return out.lerpVectors(a, b, t)
      }
      accum += segLen
    }
    return out.copy(spineHistory[SPINE_HISTORY - 1])
  }

  const _evalTmp = new THREE.Vector3()
  const evaluateBreachPath = (s: number, time: number, out: THREE.Vector3): THREE.Vector3 => {
    const arcLen = 190.0
    if (s < 0) {
      const back = -s
      const horiz = -back * 0.42
      const depth = -back * 0.91
      return out.set(
        breachOrigin.x + breachDir.x * horiz,
        breachBaseY + depth - 4.0,
        breachOrigin.z + breachDir.y * horiz
      )
    } else if (s <= arcLen) {
      const u = s / arcLen
      const horiz = u * breachSpan
      const height = Math.sin(u * Math.PI) * breachPeakHeight - 4.5
      const perpX = -breachDir.y
      const perpZ = breachDir.x
      const sway =
        Math.sin(u * Math.PI * 2.2 - time * 1.4) * Math.sin(u * Math.PI) * 5.2
      return out.set(
        breachOrigin.x + breachDir.x * horiz + perpX * sway,
        breachBaseY + height,
        breachOrigin.z + breachDir.y * horiz + perpZ * sway
      )
    } else {
      const past = s - arcLen
      const diveT = Math.min(past / 45.0, 1.0)
      const horiz = breachSpan + past * (0.45 + 0.55 * diveT)
      const depth =
        -4.5 -
        Math.sin(diveT * Math.PI * 0.5) * 32.0 -
        Math.max(0, past - 45) * 0.1
      return out.set(
        breachOrigin.x + breachDir.x * horiz,
        breachBaseY + depth,
        breachOrigin.z + breachDir.y * horiz
      )
    }
  }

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

  /** Smoothly steer away from solid rock mesa footprints so the worm never clips through stone sanctuaries */
  const avoidRockMesas = (
    x: number,
    z: number,
    heading: number,
    landmarks: LandmarkSystem,
    dt: number,
    turnStrength = 3.2
  ): number => {
    let steerBias = 0
    for (let i = 0; i < landmarks.mesas.length; i++) {
      const m = landmarks.mesas[i]
      const dx = x - m.x
      const dz = z - m.z
      const avoidR = m.outerRadius + 24
      const d2 = dx * dx + dz * dz
      if (d2 < avoidR * avoidR && d2 > 1) {
        const d = Math.sqrt(d2)
        const awayAngle = Math.atan2(dz, dx)
        let diff = awayAngle - heading
        while (diff > Math.PI) diff -= Math.PI * 2
        while (diff < -Math.PI) diff += Math.PI * 2
        const urgency = 1.0 - d / avoidR
        steerBias += Math.sign(diff || 1) * urgency * turnStrength
      }
    }
    return heading + steerBias * dt
  }

  /** Emit cascading sand off the full 3D circular cross-section of a visible worm segment! */
  const emitSegmentSandCurtain = (
    segIdx: number,
    particles: SandParticlePool,
    downSpeed = 4.0
  ) => {
    if (!segVisible[segIdx]) return
    const pos = segPositions[segIdx]
    const right = segRights[segIdx]
    const up = segUps[segIdx]
    const r = segmentRadii[segIdx] * 0.96
    const ang = Math.random() * Math.PI * 2
    const ca = Math.cos(ang)
    const sa = Math.sin(ang)

    // True 3D ring offset around the segment's orthonormal cross-section!
    const ox = right.x * ca + up.x * sa
    const oy = right.y * ca + up.y * sa
    const oz = right.z * ca + up.z * sa

    const outSpd = 3.2 + Math.random() * 6.0
    particles.emitSand(
      pos.x + ox * r,
      pos.y + oy * r,
      pos.z + oz * r,
      ox * outSpd,
      oy * outSpd * 0.45 - downSpeed - Math.random() * 6.5,
      oz * outSpd,
      0.68 + Math.random() * 0.92,
      1.85 + Math.random() * 1.35,
      1.15
    )
  }

  const computeMountPose = (out: WormMountPose) => {
    const segPos = segPositions[MOUNT_SEGMENT_IDX]
    const segUp = segUps[MOUNT_SEGMENT_IDX]
    const segTan = segTangents[MOUNT_SEGMENT_IDX]
    const r = segmentRadii[MOUNT_SEGMENT_IDX]

    // Ensure dorsal perch always faces skyward
    const upY = segUp.y >= 0 ? 1 : -1
    out.up.copy(segUp).multiplyScalar(upY).normalize()
    out.forward.copy(segTan).normalize()
    out.position
      .copy(segPos)
      .addScaledVector(out.up, r * 1.06)
    out.velocity
      .copy(out.forward)
      .multiplyScalar(subSpeed)
  }

  const startArchingBreach = (
    originX: number,
    originZ: number,
    playerPos: THREE.Vector3,
    dynamicState: DynamicTerrainState,
    particles: SandParticlePool,
    callbacks: SandWormCallbacks,
    isDistant: boolean
  ) => {
    phase = isDistant ? 'distant_breach' : 'breaching'
    isCurrentBreachDistant = isDistant
    breachBaseY = sampleDuneHeight(originX, originZ, dynamicState)
    breachOrigin.set(originX, breachBaseY, originZ)

    const appX = Math.cos(subHeading)
    const appZ = Math.sin(subHeading)
    let dirX = appX
    let dirZ = appZ
    if (!isDistant) {
      const toPlayerX = playerPos.x - originX
      const toPlayerZ = playerPos.z - originZ
      const playerDist = Math.hypot(toPlayerX, toPlayerZ)
      if (playerDist > 1) {
        const dot = (appX * toPlayerX + appZ * toPlayerZ) / playerDist
        if (dot > 0.72 && playerDist < 95) {
          dirX = (-toPlayerZ / playerDist) * 0.65 + appX * 0.75
          dirZ = (toPlayerX / playerDist) * 0.65 + appZ * 0.75
          const norm = Math.hypot(dirX, dirZ)
          dirX /= norm
          dirZ /= norm
        }
      }
    }
    breachDir.set(dirX, dirZ)
    breachArcDist = 2.0
    breachSlammed = false
    breachBuriedPump = isDistant
    breachPeakHeight = isDistant ? 94 + Math.random() * 18 : 78 + Math.random() * 14
    breachSpan = isDistant ? 105 + Math.random() * 18 : 90 + Math.random() * 14
    breachSpeed = 48.0
    group.visible = true

    if (!isDistant) {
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
    }

    callbacks.onBreachErupt(breachOrigin, isDistant)

    const sandBurstCount = isDistant ? 55 : 140
    for (let k = 0; k < sandBurstCount; k++) {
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
    const dustBurstCount = isDistant ? 18 : 42
    for (let k = 0; k < dustBurstCount; k++) {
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
        0.54
      )
    }
  }

  const startVerticalAmbush = (
    originX: number,
    originZ: number,
    dynamicState: DynamicTerrainState,
    particles: SandParticlePool,
    callbacks: SandWormCallbacks
  ) => {
    phase = 'vertical_ambush'
    breachBaseY = sampleDuneHeight(originX, originZ, dynamicState)
    breachOrigin.set(originX, breachBaseY, originZ)
    breachDir.set(Math.cos(subHeading), Math.sin(subHeading))
    verticalTimer = 0
    verticalSlammed = false
    breachBuriedPump = false
    group.visible = true

    addCrater(dynamicState, originX, originZ, 1, 0, 8, 22, 10.5)
    dustOcclude = Math.max(dustOcclude, 0.72)
    callbacks.onBreachErupt(breachOrigin, false)

    for (let k = 0; k < 120; k++) {
      const ang = Math.random() * Math.PI * 2
      const rad = 4 + Math.random() * 13
      particles.emitSand(
        originX + Math.cos(ang) * rad,
        breachBaseY + 1,
        originZ + Math.sin(ang) * rad,
        Math.cos(ang) * (8 + Math.random() * 14),
        16 + Math.random() * 28,
        Math.sin(ang) * (8 + Math.random() * 14),
        0.8 + Math.random() * 1.0,
        2.1 + Math.random() * 1.2,
        0.95
      )
    }
  }

  const enterSurfaceSkim = (dynamicState: DynamicTerrainState, duration = 20) => {
    phase = 'surface_skim'
    skimTimer = duration
    subSpeed = 30.0
    group.visible = true
    seedSpineAtSubPos(dynamicState, -MAX_RADIUS * 0.24)
  }

  const pushWakeTrail = (
    dt: number,
    approachBoost: number,
    dynamicState: DynamicTerrainState,
    particles: SandParticlePool,
    isSkimming: boolean
  ) => {
    wakeSampleTimer += dt
    const interval = isSkimming ? 0.18 : 0.28
    if (wakeSampleTimer >= interval) {
      wakeSampleTimer = 0
      for (let i = MAX_WAKE_POINTS - 1; i > 0; i--) {
        wakeTrail[i].x = wakeTrail[i - 1].x
        wakeTrail[i].z = wakeTrail[i - 1].z
        wakeTrail[i].age = wakeTrail[i - 1].age + interval
      }
    }
    wakeTrail[0].x = subPos.x
    wakeTrail[0].z = subPos.y
    wakeTrail[0].age = 0

    for (let i = 0; i < MAX_WAKE_POINTS; i++) {
      const wp = dynamicState.wakePoints[i]
      wp.x = wakeTrail[i].x
      wp.z = wakeTrail[i].z
      if (i === 0) {
        wp.radius = (isSkimming ? 26.0 : 23.0) * approachBoost
        wp.intensity = (isSkimming ? 8.2 : 10.5) * approachBoost
      } else if (i === 1) {
        wp.radius = 20.0 * approachBoost
        wp.intensity = (isSkimming ? 3.5 : 5.2) * approachBoost
      } else {
        const decay = 1.0 - (i - 1) / MAX_WAKE_POINTS
        wp.radius = 17.5 + i * 1.15
        wp.intensity = (isSkimming ? -7.2 : -5.2) * decay * approachBoost
      }
    }

    // Twin rooster-tails when surface-skimming / ridden, or rolling subterranean dust plume
    const dirX = Math.cos(subHeading)
    const dirZ = Math.sin(subHeading)
    const perpX = -dirZ
    const perpZ = dirX
    const surfaceY = sampleDuneHeight(subPos.x, subPos.y, dynamicState)

    const dustRate = isSkimming ? 46 : phase === 'approaching' ? 32 : 17
    wakeDustAccum += dt * dustRate
    while (wakeDustAccum >= 1) {
      wakeDustAccum -= 1
      if (isSkimming) {
        // Dramatic twin rooster-tails peeling off both armored flanks like a breaching submarine!
        const side = Math.random() < 0.5 ? -1 : 1
        const back = 4 + Math.random() * 48
        const px = subPos.x - dirX * back + perpX * side * (MAX_RADIUS * 0.92)
        const pz = subPos.y - dirZ * back + perpZ * side * (MAX_RADIUS * 0.92)
        const py = sampleDuneHeight(px, pz, dynamicState)

        particles.emitSand(
          px,
          py + 2.0,
          pz,
          perpX * side * (9 + Math.random() * 11) - dirX * 5,
          10 + Math.random() * 11,
          perpZ * side * (9 + Math.random() * 11) - dirZ * 5,
          0.62 + Math.random() * 0.72,
          1.45 + Math.random() * 0.75,
          1.0
        )
        particles.emitDust(
          px,
          py + 3.0,
          pz,
          perpX * side * (6 + Math.random() * 7) - dirX * 4,
          6 + Math.random() * 6,
          perpZ * side * (6 + Math.random() * 7) - dirZ * 4,
          5.2 + Math.random() * 5,
          5.4,
          3.4 + Math.random() * 1.6,
          0.42
        )
      } else {
        const behind = Math.random() * 34
        const side = (Math.random() - 0.5) * 24
        const px = subPos.x - dirX * behind - dirZ * side
        const pz = subPos.y - dirZ * behind + dirX * side
        const py = sampleDuneHeight(px, pz, dynamicState)
        particles.emitDust(
          px,
          py + 1.5 + Math.random() * 3,
          pz,
          -dirX * 3 + (Math.random() - 0.5) * 4,
          4.5 + Math.random() * 5.5 * approachBoost,
          -dirZ * 3 + (Math.random() - 0.5) * 4,
          4.2 + Math.random() * 4.5,
          4.8,
          3.2 + Math.random() * 1.8,
          0.38 * Math.min(approachBoost, 1.25)
        )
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
  }

  return {
    group,
    telemetry,

    mountWorm() {
      if (!telemetry.canMount || phase === 'ridden') return false
      phase = 'ridden'
      subSpeed = 42.0
      makerHooksGroup.visible = true
      return true
    },

    dismountWorm() {
      const pose: WormMountPose = {
        position: new THREE.Vector3(),
        forward: new THREE.Vector3(),
        up: new THREE.Vector3(),
        velocity: new THREE.Vector3(),
      }
      computeMountPose(pose)
      makerHooksGroup.visible = false
      // Worm continues plowing briefly then dives smoothly back beneath the dunes
      phase = 'surface_skim'
      skimTimer = 6.5
      skimCooldown = 14.0
      return pose
    },

    getMountPose(out) {
      computeMountPose(out)
    },

    update(
      dt,
      time,
      playerPos,
      playerOnSafeRock,
      playerNoise,
      steerInput,
      pumpPos,
      pumpActive,
      dynamicState,
      landmarks,
      particles,
      callbacks
    ) {
      const clampedDt = Math.min(dt, 0.05)
      skimCooldown = Math.max(0, skimCooldown - clampedDt)
      distantBreachCooldown = Math.max(0, distantBreachCooldown - clampedDt)
      swallowCooldown = Math.max(0, swallowCooldown - clampedDt)
      bowPushCooldown = Math.max(0, bowPushCooldown - clampedDt)

      // Refill old breach craters slowly
      for (let i = 0; i < MAX_CRATERS; i++) {
        if (dynamicState.craters[i].depth > 0.01) {
          dynamicState.craters[i].depth = Math.max(
            0,
            dynamicState.craters[i].depth - clampedDt * 0.085
          )
        }
      }
      dustOcclude = Math.max(0, dustOcclude - clampedDt * 0.13)

      let canMount = false

      // -------------------------------------------------------------
      // STATE: RIDDEN (PLAYER STEERING THE 200M LEVIATHAN!)
      // -------------------------------------------------------------
      if (phase === 'ridden') {
        group.visible = true
        makerHooksGroup.visible = true

        // Responsive, weighty leviathan steering!
        smoothSteer += (steerInput - smoothSteer) * (1 - Math.exp(-5.0 * clampedDt))
        subHeading += smoothSteer * 0.78 * clampedDt
        subHeading = avoidRockMesas(subPos.x, subPos.y, subHeading, landmarks, clampedDt, 2.8)

        const targetRideSpd = 43.5
        subSpeed += (targetRideSpd - subSpeed) * (1 - Math.exp(-2.8 * clampedDt))

        subPos.x += Math.cos(subHeading) * subSpeed * clampedDt
        subPos.y += Math.sin(subHeading) * subSpeed * clampedDt

        const headGroundY = sampleDuneHeight(subPos.x, subPos.y, dynamicState)
        const headLift = -MAX_RADIUS * 0.16 + Math.sin(time * 2.2) * 1.15
        spineHistory[0].set(subPos.x, headGroundY + headLift, subPos.y)

        spineSampleAccum += subSpeed * clampedDt
        if (spineSampleAccum >= 1.65) {
          spineSampleAccum = 0
          for (let i = SPINE_HISTORY - 1; i > 0; i--) {
            spineHistory[i].copy(spineHistory[i - 1])
          }
        }

        // Sample 46 body segments smoothly along the dorsal plow spine
        for (let i = 0; i < SEGMENT_COUNT; i++) {
          sampleSpineByArcDistance(i * SEGMENT_SPACING, segPositions[i])
          // Undulate tail slightly deeper into sand toward rear
          const tailT = i / SEGMENT_COUNT
          segPositions[i].y -= tailT * 4.5
        }
        headWorldPos.copy(segPositions[0])

        syncInstancesFromSpine(time, null, dynamicState, 1.55)

        // Position Maker-Hook visual right on the rider's dorsal segment!
        const hookPos = segPositions[MOUNT_SEGMENT_IDX]
        makerHooksGroup.position.copy(hookPos)
        makerHooksGroup.quaternion.setFromRotationMatrix(segMatrices[MOUNT_SEGMENT_IDX])
        makerHooksGroup.translateY(segmentRadii[MOUNT_SEGMENT_IDX] * 0.98)

        // Semi-flared maw plowing sand aside
        for (let p = 0; p < jawPetals.length; p++) {
          jawPetals[p].rotation.y = -0.22 + Math.sin(time * 4 + p) * 0.03
        }

        pushWakeTrail(clampedDt, 1.45, dynamicState, particles, true)
        dynamicState.funnel.depth *= Math.exp(-3.0 * clampedDt)
        breachDrama += (0.55 - breachDrama) * (1 - Math.exp(-3.0 * clampedDt))
      }

      // -------------------------------------------------------------
      // STATE: SURFACE-SKIM / PLOWING (MOUNTABLE SUBMARINE STATE!)
      // -------------------------------------------------------------
      else if (phase === 'surface_skim') {
        group.visible = true
        makerHooksGroup.visible = false
        skimTimer -= clampedDt

        // If a decoy sand pump is active, peel off toward the pump!
        let targetX = playerPos.x
        let targetZ = playerPos.z
        if (pumpActive && pumpPos) {
          targetX = pumpPos.x
          targetZ = pumpPos.z
        } else if (playerOnSafeRock) {
          // Circle dramatically near the sanctuary cliff wall so the player can leap onto its back!
          const orbitAng = time * 0.24
          targetX = playerPos.x + Math.cos(orbitAng) * 72
          targetZ = playerPos.z + Math.sin(orbitAng) * 72
        } else {
          // Sweep a slightly curving pass near the player (~18m flank offset) inviting a maker-hook intercept!
          const perpAng = subHeading + Math.PI * 0.5
          targetX = playerPos.x + Math.cos(perpAng) * 14
          targetZ = playerPos.z + Math.sin(perpAng) * 14
        }

        const desiredHeading = Math.atan2(targetZ - subPos.y, targetX - subPos.x)
        let dh = desiredHeading - subHeading
        while (dh > Math.PI) dh -= Math.PI * 2
        while (dh < -Math.PI) dh += Math.PI * 2
        subHeading += dh * Math.min(1, clampedDt * 0.92)
        subHeading = avoidRockMesas(subPos.x, subPos.y, subHeading, landmarks, clampedDt, 3.6)

        subSpeed += (29.5 - subSpeed) * Math.min(1, clampedDt * 2.0)
        subPos.x += Math.cos(subHeading) * subSpeed * clampedDt
        subPos.y += Math.sin(subHeading) * subSpeed * clampedDt

        // Dive smoothly at the end of skimTimer
        const diveFrac = skimTimer < 2.6 ? 1.0 - Math.max(0, skimTimer) / 2.6 : 0
        const headGroundY = sampleDuneHeight(subPos.x, subPos.y, dynamicState)
        const headLift = -MAX_RADIUS * 0.22 - diveFrac * 24.0 + Math.sin(time * 2.0) * 0.9
        spineHistory[0].set(subPos.x, headGroundY + headLift, subPos.y)

        spineSampleAccum += subSpeed * clampedDt
        if (spineSampleAccum >= 1.65) {
          spineSampleAccum = 0
          for (let i = SPINE_HISTORY - 1; i > 0; i--) {
            spineHistory[i].copy(spineHistory[i - 1])
          }
        }

        for (let i = 0; i < SEGMENT_COUNT; i++) {
          sampleSpineByArcDistance(i * SEGMENT_SPACING, segPositions[i])
          segPositions[i].y -= (i / SEGMENT_COUNT) * 3.8
        }
        headWorldPos.copy(segPositions[0])

        syncInstancesFromSpine(time, null, dynamicState, 1.45)

        for (let p = 0; p < jawPetals.length; p++) {
          jawPetals[p].rotation.y = -0.26 + Math.sin(time * 4.5 + p) * 0.04
        }

        pushWakeTrail(clampedDt, 1.35, dynamicState, particles, true)
        dynamicState.funnel.depth *= Math.exp(-2.5 * clampedDt)

        // Check if player is close enough to flank/dorsal segments (2..16) to drive MAKER-HOOKS!
        if (skimTimer > 1.5) {
          let minFlankDist = Infinity
          for (let i = 2; i <= 16; i++) {
            const d = playerPos.distanceTo(segPositions[i])
            if (d < minFlankDist) minFlankDist = d
          }
          if (minFlankDist < 28.0) {
            canMount = true
          }
        }

        // Physical bow-wave knockback if standing directly in front of the plowing head on open sand
        const distHead = Math.hypot(headWorldPos.x - playerPos.x, headWorldPos.z - playerPos.z)
        if (!playerOnSafeRock && distHead < 17.5 && bowPushCooldown <= 0) {
          bowPushCooldown = 0.8
          const nx = (playerPos.x - headWorldPos.x) / Math.max(distHead, 0.5)
          const nz = (playerPos.z - headWorldPos.z) / Math.max(distHead, 0.5)
          callbacks.onBowWavePush(nx * 22, 10.5, nz * 22)
        }

        // If lured right onto an active sand pump while skimming, erupt into a breach!
        if (pumpActive && pumpPos) {
          const dPump = Math.hypot(pumpPos.x - subPos.x, pumpPos.z - subPos.y)
          if (dPump < 20.0) {
            breachStyleToggle = (breachStyleToggle + 1) % 2
            if (breachStyleToggle === 1) {
              startVerticalAmbush(pumpPos.x, pumpPos.z, dynamicState, particles, callbacks)
            } else {
              startArchingBreach(pumpPos.x, pumpPos.z, playerPos, dynamicState, particles, callbacks, false)
            }
          }
        }

        if (skimTimer <= 0) {
          phase = 'patrol'
          group.visible = false
          skimCooldown = 16.0 + Math.random() * 10.0
          patrolAngle = Math.atan2(subPos.y - playerPos.z, subPos.x - playerPos.x)
        }

        breachDrama += (0.28 - breachDrama) * (1 - Math.exp(-2.8 * clampedDt))
      }

      // -------------------------------------------------------------
      // STATE: SUBTERRANEAN PATROL & PUMP / SEISMIC-NOISE APPROACH
      // -------------------------------------------------------------
      else if (phase === 'patrol' || phase === 'approaching') {
        group.visible = false
        makerHooksGroup.visible = false
        breachDrama += (0 - breachDrama) * (1 - Math.exp(-3.0 * clampedDt))

        const attractingByPump = Boolean(pumpActive && pumpPos)
        const attractingByNoise = !attractingByPump && !playerOnSafeRock && playerNoise > 0.52

        if (attractingByPump || attractingByNoise) {
          phase = 'approaching'
        } else {
          phase = 'patrol'
        }

        if (phase === 'patrol') {
          patrolAngle += clampedDt * 0.115
          const orbitRadius = 205 + Math.sin(patrolAngle * 1.7) * 55
          const targetX = playerPos.x + Math.cos(patrolAngle) * orbitRadius
          const targetZ = playerPos.z + Math.sin(patrolAngle) * orbitRadius

          const desiredHeading = Math.atan2(targetZ - subPos.y, targetX - subPos.x)
          let dh = desiredHeading - subHeading
          while (dh > Math.PI) dh -= Math.PI * 2
          while (dh < -Math.PI) dh += Math.PI * 2
          subHeading += dh * Math.min(1, clampedDt * 1.15)
          subHeading = avoidRockMesas(subPos.x, subPos.y, subHeading, landmarks, clampedDt, 2.5)
          subSpeed += (28.0 - subSpeed) * Math.min(1, clampedDt * 1.8)
          dynamicState.funnel.depth *= Math.exp(-2.2 * clampedDt)

          // Periodically trigger a dramatic DISTANT UNPROVOKED HORIZON BREACH (480-720m away)!
          if (distantBreachCooldown <= 0) {
            distantBreachCooldown = 36 + Math.random() * 26
            const horizonAng = patrolAngle + (Math.random() - 0.5) * 1.2
            const horizonDist = 480 + Math.random() * 240
            const bx = playerPos.x + Math.cos(horizonAng) * horizonDist
            const bz = playerPos.z + Math.sin(horizonAng) * horizonDist
            if (!landmarks.isPointSafeFromWorm(bx, bz, 30)) {
              startArchingBreach(bx, bz, playerPos, dynamicState, particles, callbacks, true)
            }
          }
          // Periodically surface into mountable Surface-Skim when patrolling near player!
          else if (
            skimCooldown <= 0 &&
            Math.hypot(subPos.x - playerPos.x, subPos.y - playerPos.z) < 235
          ) {
            enterSurfaceSkim(dynamicState, 22)
          }
        } else if (phase === 'approaching') {
          const targetX = attractingByPump && pumpPos ? pumpPos.x : playerPos.x
          const targetZ = attractingByPump && pumpPos ? pumpPos.z : playerPos.z
          const dx = targetX - subPos.x
          const dz = targetZ - subPos.y
          const distToTarget = Math.hypot(dx, dz)

          const desiredHeading = Math.atan2(dz, dx)
          let dh = desiredHeading - subHeading
          while (dh > Math.PI) dh -= Math.PI * 2
          while (dh < -Math.PI) dh += Math.PI * 2
          const turnRate = distToTarget < 120 ? 3.2 : 2.1
          subHeading += dh * Math.min(1, clampedDt * turnRate)
          subHeading = avoidRockMesas(subPos.x, subPos.y, subHeading, landmarks, clampedDt, 2.4)

          const targetSpd = distToTarget < 150 ? 52.0 : 44.0
          subSpeed += (targetSpd - subSpeed) * Math.min(1, clampedDt * 2.5)

          if (attractingByPump && pumpPos) {
            // Open widening draining sand funnel around the pump
            const funnelFactor = Math.max(0, Math.min(1, 1.0 - (distToTarget - 14) / 140))
            dynamicState.funnel.x = pumpPos.x
            dynamicState.funnel.z = pumpPos.z
            dynamicState.funnel.radius = 6.0 + funnelFactor * 28.0
            dynamicState.funnel.depth = funnelFactor * 7.8
            dynamicState.funnel.swirlPhase += clampedDt * (1.2 + funnelFactor * 3.0)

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

            if (distToTarget < 16.0) {
              breachStyleToggle = (breachStyleToggle + 1) % 3
              if (breachStyleToggle === 1) {
                // Terrifying Vertical Maw Ambush!
                startVerticalAmbush(pumpPos.x, pumpPos.z, dynamicState, particles, callbacks)
              } else {
                // Classic colossal skyward arching breach!
                startArchingBreach(
                  pumpPos.x,
                  pumpPos.z,
                  playerPos,
                  dynamicState,
                  particles,
                  callbacks,
                  false
                )
              }
            }
          } else {
            // Approaching noisy player on open sand -> surge into mountable Surface-Skim OR ambush if very close!
            dynamicState.funnel.depth *= Math.exp(-2.2 * clampedDt)
            if (distToTarget < 105 && skimCooldown <= 0) {
              enterSurfaceSkim(dynamicState, 22)
            } else if (distToTarget < 24 && !landmarks.isPointSafeFromWorm(playerPos.x, playerPos.z, 6)) {
              startVerticalAmbush(playerPos.x, playerPos.z, dynamicState, particles, callbacks)
            }
          }
        }

        // Advance subterranean position (only if still subterranean)
        if (phase === 'patrol' || phase === 'approaching') {
          subPos.x += Math.cos(subHeading) * subSpeed * clampedDt
          subPos.y += Math.sin(subHeading) * subSpeed * clampedDt
          const surfaceY = sampleDuneHeight(subPos.x, subPos.y, dynamicState)
          headWorldPos.set(subPos.x, surfaceY + 4.0, subPos.y)
          pushWakeTrail(
            clampedDt,
            phase === 'approaching' ? 1.38 : 1.0,
            dynamicState,
            particles,
            false
          )
        }
      }

      // -------------------------------------------------------------
      // STATE: VERTICAL MAW AMBUSH (SLOW RISE, HANG, CRASHING SLAM!)
      // -------------------------------------------------------------
      else if (phase === 'vertical_ambush') {
        group.visible = true
        makerHooksGroup.visible = false
        verticalTimer += clampedDt

        // 0..3.2s: slow menacing vertical rise to +54m
        // 3.2..5.0s: terrifying hang suspended skyward with roaring flaring maw!
        // 5.0..6.5s: thunderous downward crash back into the funnel!
        let headHeight = 0
        if (verticalTimer < 3.2) {
          const u = verticalTimer / 3.2
          const easeOut = 1.0 - Math.pow(1.0 - u, 2.4)
          headHeight = -8.0 + easeOut * 62.0
        } else if (verticalTimer < 5.0) {
          headHeight = 54.0 + Math.sin((verticalTimer - 3.2) * 3.5) * 1.4
        } else {
          const u = Math.min(1.0, (verticalTimer - 5.0) / 1.45)
          headHeight = 54.0 - u * u * 118.0
        }

        if (!breachBuriedPump && verticalTimer > 0.65) {
          breachBuriedPump = true
          callbacks.onBuryPump()
        }

        // Build vertical undulating spine straight up out of the draining funnel
        for (let i = 0; i < SEGMENT_COUNT; i++) {
          const y = breachBaseY + headHeight - i * SEGMENT_SPACING
          const sway = Math.sin(time * 2.2 - i * 0.24) * Math.min(2.6, Math.max(0, (y - breachBaseY) * 0.06))
          segPositions[i].set(
            breachOrigin.x + sway * breachDir.x,
            y,
            breachOrigin.z + sway * breachDir.y
          )
        }
        headWorldPos.copy(segPositions[0])

        // Stable horizontal lateral vector guarantees ZERO vertical gimbal flip!
        _refLateral.set(-breachDir.y, 0, breachDir.x).normalize()
        const visibleSegments = syncInstancesFromSpine(time, _refLateral, dynamicState)

        // Flare maw widest during the dramatic suspended hang!
        const hangFlare =
          verticalTimer > 1.0 && verticalTimer < 5.4 ? 0.68 : 0.24
        for (let p = 0; p < jawPetals.length; p++) {
          jawPetals[p].rotation.y = -hangFlare + Math.sin(time * 6.5 + p) * 0.05
        }

        // Heavy vertical curtains of sand pouring off the rising tower
        if (visibleSegments > 0) {
          breachSandAccum += clampedDt * 170
          while (breachSandAccum >= 1) {
            breachSandAccum -= 1
            const segIdx = Math.floor(Math.random() * Math.min(SEGMENT_COUNT, 20))
            emitSegmentSandCurtain(segIdx, particles, 7.5)
          }
        }

        // Swallow check if player fell into the active ambush maw on open sand
        const pDist = Math.hypot(playerPos.x - breachOrigin.x, playerPos.z - breachOrigin.z)
        if (!playerOnSafeRock && pDist < 15.5 && verticalTimer < 4.5 && swallowCooldown <= 0) {
          swallowCooldown = 4.0
          callbacks.onSwallowPlayer()
        }

        // Impact slam as the colossal body crashes back down!
        if (!verticalSlammed && verticalTimer >= 5.95) {
          verticalSlammed = true
          dustOcclude = 0.92
          addCrater(dynamicState, breachOrigin.x, breachOrigin.z, 1, 0, 12, 26, 11.0)
          callbacks.onBreachSlam(breachOrigin, false)

          if (!playerOnSafeRock && pDist < 38.0 && bowPushCooldown <= 0) {
            bowPushCooldown = 1.0
            const nx = (playerPos.x - breachOrigin.x) / Math.max(pDist, 0.5)
            const nz = (playerPos.z - breachOrigin.z) / Math.max(pDist, 0.5)
            callbacks.onBowWavePush(nx * 24, 11.0, nz * 24)
          }

          for (let k = 0; k < 160; k++) {
            const ang = (k / 160) * Math.PI * 2
            const spd = 12 + Math.random() * 26
            particles.emitSand(
              breachOrigin.x + Math.cos(ang) * 10,
              breachBaseY + 2,
              breachOrigin.z + Math.sin(ang) * 10,
              Math.cos(ang) * spd,
              14 + Math.random() * 24,
              Math.sin(ang) * spd,
              0.85 + Math.random() * 1.15,
              2.2 + Math.random() * 1.4,
              1.0
            )
          }
          for (let k = 0; k < 48; k++) {
            const ang = (k / 48) * Math.PI * 2
            const spd = 8 + Math.random() * 16
            particles.emitDust(
              breachOrigin.x + Math.cos(ang) * 12,
              breachBaseY + 4,
              breachOrigin.z + Math.sin(ang) * 12,
              Math.cos(ang) * spd,
              9 + Math.random() * 14,
              Math.sin(ang) * spd,
              9.0 + Math.random() * 7,
              7.2,
              4.8 + Math.random() * 2.0,
              0.56
            )
          }
        }

        breachDrama += ((verticalTimer < 6.4 ? 1.0 : 0.0) - breachDrama) * (1 - Math.exp(-3.2 * clampedDt))
        dynamicState.funnel.depth *= Math.exp(-0.9 * clampedDt)

        if (verticalTimer >= 7.1) {
          phase = 'patrol'
          group.visible = false
          subPos.set(breachOrigin.x + breachDir.x * 28, breachOrigin.z + breachDir.y * 28)
          patrolAngle = Math.atan2(subPos.y - playerPos.z, subPos.x - playerPos.x)
          skimCooldown = 8.0
        }
      }

      // -------------------------------------------------------------
      // STATE: SKYWARD ARCHING BREACH, DISTANT BREACH & SUBMERGING
      // -------------------------------------------------------------
      else if (
        phase === 'breaching' ||
        phase === 'submerging' ||
        phase === 'distant_breach'
      ) {
        group.visible = true
        makerHooksGroup.visible = false

        const arcProgress = breachArcDist / 190.0
        const speedCurve =
          arcProgress < 0.35 ? 56.0 : arcProgress < 0.72 ? 36.0 : 54.0
        breachSpeed += (speedCurve - breachSpeed) * Math.min(1, clampedDt * 3.5)
        breachArcDist += breachSpeed * clampedDt

        for (let i = 0; i < MAX_WAKE_POINTS; i++) {
          dynamicState.wakePoints[i].intensity *= Math.exp(-2.8 * clampedDt)
        }
        dynamicState.funnel.depth *= Math.exp(-1.5 * clampedDt)

        if (!breachBuriedPump && breachArcDist > 26) {
          breachBuriedPump = true
          callbacks.onBuryPump()
        }

        // Evaluate 46 segment positions along 3D breach spline
        for (let i = 0; i < SEGMENT_COUNT; i++) {
          const segS = breachArcDist - i * SEGMENT_SPACING
          evaluateBreachPath(segS, time, segPositions[i])
        }
        headWorldPos.copy(segPositions[0])

        // Parallel-Transport frame anchored perpendicular to the breach plane — ZERO flip!
        _refLateral.set(-breachDir.y, 0, breachDir.x).normalize()
        const visibleSegments = syncInstancesFromSpine(time, _refLateral, dynamicState)

        // Flare jaws skyward
        const mawFlare =
          arcProgress < 1.0
            ? Math.sin(Math.min(arcProgress, 1.0) * Math.PI) * 0.58 + 0.18
            : 0.12
        for (let p = 0; p < jawPetals.length; p++) {
          jawPetals[p].rotation.y = -mawFlare + Math.sin(time * 5 + p) * 0.04
        }

        // Check swallow if player stood right inside eruption pit on open sand
        if (!isCurrentBreachDistant && !playerOnSafeRock && breachArcDist < 60 && swallowCooldown <= 0) {
          const dErupt = Math.hypot(playerPos.x - breachOrigin.x, playerPos.z - breachOrigin.z)
          if (dErupt < 14.5) {
            swallowCooldown = 4.0
            callbacks.onSwallowPlayer()
          }
        }

        // Heavy curtains of sand cascading around full 3D circular segment cross-sections!
        if (visibleSegments > 0) {
          const sandRate = isCurrentBreachDistant ? 55 : 185
          breachSandAccum += clampedDt * sandRate
          while (breachSandAccum >= 1) {
            breachSandAccum -= 1
            const segIdx = Math.floor(Math.random() * Math.min(SEGMENT_COUNT, 34))
            emitSegmentSandCurtain(segIdx, particles, 4.0)
          }

          const dustRate = isCurrentBreachDistant ? 10 : 26
          breachDustAccum += clampedDt * dustRate
          while (breachDustAccum >= 1) {
            breachDustAccum -= 1
            if (Math.random() < 0.6) {
              const segIdx = Math.floor(Math.random() * 24)
              if (segVisible[segIdx]) {
                const sp = segPositions[segIdx]
                particles.emitDust(
                  sp.x + (Math.random() - 0.5) * 14,
                  sp.y + (Math.random() - 0.5) * 10,
                  sp.z + (Math.random() - 0.5) * 14,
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

        // Deafening impact slam when head crashes back into the dunes
        if (!breachSlammed && breachArcDist >= 188.0) {
          breachSlammed = true
          if (!isCurrentBreachDistant) phase = 'submerging'
          const slamX = breachOrigin.x + breachDir.x * breachSpan
          const slamZ = breachOrigin.z + breachDir.y * breachSpan
          const slamY = sampleDuneHeight(slamX, slamZ, dynamicState)
          const slamPos = new THREE.Vector3(slamX, slamY, slamZ)

          if (!isCurrentBreachDistant) {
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

            // Bow-wave shockwave push if player is right beside slam impact on open sand
            const dSlam = Math.hypot(playerPos.x - slamX, playerPos.z - slamZ)
            if (!playerOnSafeRock && dSlam < 36.0 && bowPushCooldown <= 0) {
              bowPushCooldown = 1.0
              const nx = (playerPos.x - slamX) / Math.max(dSlam, 0.5)
              const nz = (playerPos.z - slamZ) / Math.max(dSlam, 0.5)
              callbacks.onBowWavePush(nx * 24, 11.5, nz * 24)
            }
          }

          callbacks.onBreachSlam(slamPos, isCurrentBreachDistant)

          const sCount = isCurrentBreachDistant ? 60 : 180
          for (let k = 0; k < sCount; k++) {
            const ang = (k / sCount) * Math.PI * 2 + Math.random() * 0.1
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
          const dCount = isCurrentBreachDistant ? 20 : 56
          for (let k = 0; k < dCount; k++) {
            const ang = (k / dCount) * Math.PI * 2 + Math.random() * 0.2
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
              0.56
            )
          }
        }

        if (!isCurrentBreachDistant && breachArcDist < 220) {
          dustOcclude = Math.max(
            dustOcclude,
            0.55 * Math.sin(Math.min(breachArcDist / 220, 1) * Math.PI)
          )
        }

        const targetDrama =
          !isCurrentBreachDistant && breachArcDist < 235 ? 1.0 : 0.0
        breachDrama += (targetDrama - breachDrama) * (1 - Math.exp(-3.2 * clampedDt))

        const tailS = breachArcDist - (SEGMENT_COUNT - 1) * SEGMENT_SPACING
        if (tailS > 225) {
          phase = 'patrol'
          group.visible = false
          const exitPos = evaluateBreachPath(breachArcDist, time, _evalTmp)
          if (!isCurrentBreachDistant) {
            subPos.set(exitPos.x, exitPos.z)
            subHeading = Math.atan2(breachDir.y, breachDir.x)
            subSpeed = 30.0
            patrolAngle = Math.atan2(subPos.y - playerPos.z, subPos.x - playerPos.x)
            for (let i = 0; i < MAX_WAKE_POINTS; i++) {
              wakeTrail[i].x = subPos.x - breachDir.x * i * 14
              wakeTrail[i].z = subPos.y - breachDir.y * i * 14
            }
            // Invite riding shortly after a thrilling close breach!
            skimCooldown = 9.0
          }
        }
      }

      // -------------------------------------------------------------
      // UPDATE TELEMETRY
      // -------------------------------------------------------------
      const dxP = headWorldPos.x - playerPos.x
      const dzP = headWorldPos.z - playerPos.z
      const distPlayer = Math.hypot(dxP, dzP)

      let distPump = 999
      if (pumpPos) {
        distPump = Math.hypot(headWorldPos.x - pumpPos.x, headWorldPos.z - pumpPos.z)
      }

      let tremor = 0
      if (phase === 'ridden') {
        tremor = 0.72
      } else if (phase === 'breaching' || phase === 'submerging' || phase === 'vertical_ambush') {
        tremor = Math.max(0.35, 1.0 - distPlayer / 380)
      } else if (phase === 'distant_breach') {
        tremor = Math.max(0.08, (1.0 - distPlayer / 900) * 0.35)
      } else if (phase === 'surface_skim') {
        tremor = Math.max(0.18, Math.pow(Math.max(0, 1.0 - distPlayer / 280), 1.25) * 0.92)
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
      telemetry.isAboveGround =
        phase === 'breaching' ||
        phase === 'submerging' ||
        phase === 'vertical_ambush' ||
        phase === 'surface_skim' ||
        phase === 'ridden' ||
        phase === 'distant_breach'
      telemetry.canMount = canMount
      telemetry.isRidden = phase === 'ridden'
      telemetry.rideSpeed = phase === 'ridden' ? subSpeed : 0
      telemetry.rideSteer = smoothSteer
    },

    dispose() {
      mainRingGeo.dispose()
      flangeGeo.dispose()
      jointGeo.dispose()
      ridgePlateGeo.dispose()
      headCowlGeo.dispose()
      gulletGeo.dispose()
      innerRimGeo.dispose()
      petalGeo.dispose()
      toothGeo.dispose()
      hookBarGeo.dispose()
      hookTipGeo.dispose()
      map.dispose()
      bumpMap.dispose()
      roughnessMap.dispose()
      armorMat.dispose()
      dustyRidgeMat.dispose()
      darkJointMat.dispose()
      gulletMat.dispose()
      innerLipMat.dispose()
      toothMat.dispose()
      hookMetalMat.dispose()
    },
  }
}
