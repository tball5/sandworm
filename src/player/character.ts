import * as THREE from 'three'
import { createCanopy } from './canopy'
import { CHUTE_TUNING as C, MOVE_TUNING as M, WIND_DIR } from '../world/constants'
import { sampleDuneHeight } from '../world/duneMath'
import type { Ground } from '../world/outposts'
import type { SandParticlePool } from '../world/particleSystem'
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js'
import { type ModelFile, bakeAttributes } from '../assets/models'
import type { WormMountPose } from '../entities/sandWorm'

export interface PlayerInput {
  forward: boolean
  backward: boolean
  left: boolean
  right: boolean
  sprint: boolean
  /** Sand walk: slow, broken sideways slides the worm can't hear */
  sandWalk: boolean
  jump: boolean
  /**
   * Touch joystick, -1..1 (x right, y forward). When pushed it replaces the four
   * direction keys, and pushing it part-way moves slower.
   */
  stickX: number
  stickY: number
}

export interface PlayerCharacter {
  group: THREE.Group
  position: THREE.Vector3
  velocity: THREE.Vector3
  facingYaw: number
  isGrounded: boolean
  isSliding: boolean
  speed: number
  isRiding: boolean
  /** Hanging under the chute after jumping off the worm */
  isGliding: boolean
  /** Pull the chute (right after jumping off the worm): lifts you clear, then you glide down */
  deployChute: () => void
  /** Standing on outpost rock: silent and out of the worm's reach */
  isOnRock: boolean
  /**
   * 0..1 how loud the player's footsteps are on sand. Walking slowly creeps up past
   * the worm's hearing; sprinting shoots up; sliding, sand walking, rock and
   * standing still are quiet.
   */
  noise: number
  /** Sand walking right now (quiet sideways slides) */
  isSandWalking: boolean
  /** 0..1 sprint stamina */
  sprintStamina: number
  /** Sprint ran dry: no sprinting until stamina recovers */
  isWinded: boolean
  /** Teleport (after being swallowed) */
  respawnAt: (pos: THREE.Vector3) => void
  triggerPlantAnimation: () => void
  setHolsterPumpVisible: (visible: boolean) => void
  /** Add an instant velocity change (vaulting off the worm, being thrown by the maw) */
  applyImpulse: (vx: number, vy: number, vz: number) => void
  /**
   * @param mount When riding, the worm's mount pose; the character is locked to it
   *              and movement input is ignored.
   */
  update: (
    dt: number,
    time: number,
    input: PlayerInput,
    cameraYaw: number,
    ground: Ground,
    particles: SandParticlePool,
    /** footX/footZ: where a foot came down (for footprints); absent for slides */
    onFootstep: (intensity: number, isSlide: boolean, isRock: boolean, footX?: number, footZ?: number) => void,
    /** A sand-walk step slid a foot from (x0, z0) to (x1, z1) */
    onSlideMark: (x0: number, z0: number, x1: number, z1: number) => void,
    mount: WormMountPose | null
  ) => void
  /** Swap the built-in shapes for the Blender-built, skinned rider once loaded. */
  applyModels: (file: ModelFile) => void
  dispose: () => void
}

/** Per-second rates at which footstep noise settles */
const NOISE_FALL = 0.3
const NOISE_FALL_ROCK = 0.8

/** Sprint speed on flat sand (m/s) */
export const SPRINT_SPEED = 12.6

export function createPlayerCharacter(): PlayerCharacter {
  const group = new THREE.Group()

  // Materials (weathered desert stillsuit + sun-bleached linen cloak + copper hardware)
  const suitMat = new THREE.MeshStandardMaterial({
    color: '#2c2623',
    roughness: 0.86,
    metalness: 0.14,
  })
  const trimMat = new THREE.MeshStandardMaterial({
    color: '#5a4636',
    roughness: 0.78,
    metalness: 0.22,
  })
  const cloakMat = new THREE.MeshStandardMaterial({
    color: '#c49d6c',
    roughness: 0.94,
    metalness: 0.02,
    side: THREE.DoubleSide,
  })
  const scarfMat = new THREE.MeshStandardMaterial({
    color: '#9c4e2d',
    roughness: 0.9,
    metalness: 0.02,
    side: THREE.DoubleSide,
  })
  const brassMat = new THREE.MeshStandardMaterial({
    color: '#b0864d',
    roughness: 0.45,
    metalness: 0.75,
  })
  const visorMat = new THREE.MeshStandardMaterial({
    color: '#3c5a6e',
    emissive: '#1e3a4a',
    emissiveIntensity: 0.45,
    roughness: 0.2,
    metalness: 0.85,
  })

  const bodyRoot = new THREE.Group()
  group.add(bodyRoot)

  // Pelvis / hips
  const hips = new THREE.Group()
  hips.position.y = 0.94
  bodyRoot.add(hips)

  const pelvisMesh = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.16, 0.12, 6, 12),
    suitMat
  )
  pelvisMesh.scale.set(1.15, 0.75, 0.82)
  pelvisMesh.castShadow = true
  hips.add(pelvisMesh)

  // Torso
  const torso = new THREE.Group()
  torso.position.y = 0.12
  hips.add(torso)

  const chestMesh = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.18, 0.32, 6, 12),
    suitMat
  )
  chestMesh.position.y = 0.24
  chestMesh.scale.set(1.12, 1.0, 0.78)
  chestMesh.castShadow = true
  torso.add(chestMesh)

  // Chest harness straps
  const harness = new THREE.Mesh(
    new THREE.BoxGeometry(0.38, 0.08, 0.29),
    trimMat
  )
  harness.position.y = 0.28
  harness.castShadow = true
  torso.add(harness)

  // Desert Mantle / Shoulders
  const mantle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.34, 0.22, 12, 1, true),
    cloakMat
  )
  mantle.position.y = 0.42
  mantle.castShadow = true
  torso.add(mantle)

  // Survival Backpack
  const pack = new THREE.Group()
  pack.position.set(0, 0.28, -0.19)
  torso.add(pack)

  const packBody = new THREE.Mesh(
    new THREE.BoxGeometry(0.28, 0.36, 0.14),
    trimMat
  )
  packBody.castShadow = true
  pack.add(packBody)

  const canisterL = new THREE.Mesh(
    new THREE.CylinderGeometry(0.042, 0.042, 0.32, 10),
    brassMat
  )
  canisterL.position.set(-0.14, 0.02, -0.02)
  canisterL.castShadow = true
  pack.add(canisterL)

  const canisterR = canisterL.clone()
  canisterR.position.x = 0.14
  pack.add(canisterR)

  // Compact folded Sand Pump holstered on pack when carried
  const holsterPump = new THREE.Group()
  holsterPump.position.set(0, 0.06, -0.11)
  holsterPump.rotation.z = 0.22
  const holsterShaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.038, 0.045, 0.48, 10),
    brassMat
  )
  holsterShaft.castShadow = true
  holsterPump.add(holsterShaft)
  const holsterCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.065, 0.055, 0.1, 10),
    suitMat
  )
  holsterCap.position.y = 0.2
  holsterPump.add(holsterCap)
  pack.add(holsterPump)

  // Head + Hooded Cowl + Desert Goggles
  const headGroup = new THREE.Group()
  headGroup.position.y = 0.56
  torso.add(headGroup)

  const headMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.135, 14, 12),
    suitMat
  )
  headMesh.castShadow = true
  headGroup.add(headMesh)

  // Hood enveloping head
  const hoodMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.168, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.72),
    cloakMat
  )
  hoodMesh.position.set(0, 0.01, -0.025)
  hoodMesh.rotation.x = -0.18
  hoodMesh.castShadow = true
  headGroup.add(hoodMesh)

  // Desert goggles / visor
  const visor = new THREE.Mesh(
    new THREE.BoxGeometry(0.18, 0.062, 0.09),
    visorMat
  )
  visor.position.set(0, 0.015, 0.105)
  headGroup.add(visor)

  // Cloth face wrap around lower face
  const neckWrap = new THREE.Mesh(
    new THREE.TorusGeometry(0.13, 0.042, 8, 14),
    scarfMat
  )
  neckWrap.rotation.x = Math.PI / 2
  neckWrap.position.y = -0.075
  neckWrap.castShadow = true
  headGroup.add(neckWrap)

  // ---------------------------------------------------------------
  // ARTICULATED LEGS & ARMS
  // ---------------------------------------------------------------
  const buildLeg = (side: number) => {
    const hipPivot = new THREE.Group()
    hipPivot.position.set(side * 0.125, -0.04, 0)
    hips.add(hipPivot)

    const thigh = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.072, 0.33, 6, 10),
      suitMat
    )
    thigh.position.y = -0.21
    thigh.castShadow = true
    hipPivot.add(thigh)

    const kneePivot = new THREE.Group()
    kneePivot.position.y = -0.43
    hipPivot.add(kneePivot)

    const shin = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.06, 0.32, 6, 10),
      trimMat
    )
    shin.position.y = -0.2
    shin.castShadow = true
    kneePivot.add(shin)

    const boot = new THREE.Mesh(
      new THREE.BoxGeometry(0.11, 0.1, 0.23),
      suitMat
    )
    boot.position.set(0, -0.42, 0.045)
    boot.castShadow = true
    kneePivot.add(boot)

    return { hipPivot, kneePivot }
  }

  const leftLeg = buildLeg(-1)
  const rightLeg = buildLeg(1)

  const buildArm = (side: number) => {
    const shoulder = new THREE.Group()
    shoulder.position.set(side * 0.25, 0.44, 0)
    torso.add(shoulder)

    const upperArm = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.056, 0.24, 6, 10),
      suitMat
    )
    upperArm.position.y = -0.15
    upperArm.castShadow = true
    shoulder.add(upperArm)

    const elbow = new THREE.Group()
    elbow.position.y = -0.3
    shoulder.add(elbow)

    const forearm = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.048, 0.22, 6, 10),
      trimMat
    )
    forearm.position.y = -0.14
    forearm.castShadow = true
    elbow.add(forearm)

    // Where the hand grips (ride lines, chute risers)
    const hand = new THREE.Group()
    hand.position.y = -0.3
    elbow.add(hand)

    return { shoulder, elbow, hand }
  }

  const leftArm = buildArm(-1)
  const rightArm = buildArm(1)

  // ---------------------------------------------------------------
  // DYNAMIC WIND-BILLOWING CLOAK & SCARF (VERTEX ANIMATED)
  // ---------------------------------------------------------------
  const cloakSegX = 6
  const cloakSegY = 12
  const cloakGeo = new THREE.PlaneGeometry(0.56, 1.08, cloakSegX, cloakSegY)
  // Anchor top edge at y=0, hanging downward to y=-1.08
  cloakGeo.translate(0, -0.54, 0)
  let cloakBasePos = new Float32Array(cloakGeo.attributes.position.array)

  const cloakMesh = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(cloakGeo, cloakMat)
  cloakMesh.position.set(0, 0.48, -0.15)
  cloakMesh.castShadow = true
  torso.add(cloakMesh)

  // Long terracotta desert scarf fluttering wildly in the sirocco wind
  const scarfSegY = 14
  const scarfGeo = new THREE.PlaneGeometry(0.13, 1.25, 2, scarfSegY)
  scarfGeo.translate(0, -0.625, 0)
  let scarfBasePos = new Float32Array(scarfGeo.attributes.position.array)

  const scarfMesh = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(scarfGeo, scarfMat)
  scarfMesh.position.set(0.11, 0.49, -0.11)
  scarfMesh.castShadow = true
  torso.add(scarfMesh)

  // ---------------------------------------------------------------
  // MOVEMENT & GROUNDED PHYSICS STATE
  // ---------------------------------------------------------------
  const position = new THREE.Vector3(0, sampleDuneHeight(0, 0), 0)
  const velocity = new THREE.Vector3(0, 0, 0)
  let facingYaw = Math.PI * 0.15 // Face out toward open sweeping dunes
  let isGrounded = true
  let isSliding = false
  let stridePhase = 0
  let lastStepHalf = 0
  let slideEmitAccum = 0
  let coyoteTimer = 0
  let plantAnimTimer = 0
  let landingSquash = 0
  let jumpWasDown = false
  let isRiding = false
  /** Thrown or vaulting: keep the launch momentum through the air instead of braking */
  let isLaunched = false
  let isOnRock = false
  let noise = 0
  // Sprint stamina
  let sprintStamina = 1
  let isWinded = false
  let sprintRestTimer = 0
  // Sand walk: irregular steps, each one a sideways slide of one foot
  let isSandWalking = false
  let sandStepIndex = 0
  let sandStepT = 0
  let sandStepDur = 0.45
  let sandStepSide = 1
  let sandStepStutter = false
  let sandMarkStarted = false
  let sandMarkX = 0
  let sandMarkZ = 0
  /** Repeatable 0..1 noise per step, so the rhythm is broken but not jittery */
  const stepHash = (i: number, k: number) => {
    const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453
    return v - Math.floor(v)
  }

  const _moveDir = new THREE.Vector3()
  const _slopeNormal = new THREE.Vector3()
  const _downhillDir = new THREE.Vector3()
  const _worldWind3 = new THREE.Vector3(WIND_DIR.x, 0, WIND_DIR.y)
  const _localWind = new THREE.Vector3()

  // ---------------------------------------------------------------
  // RIDE LINES & CHUTE
  // ---------------------------------------------------------------
  const ropeMat = new THREE.MeshStandardMaterial({ color: '#3a2c20', roughness: 0.9 })
  const ropeGeo = new THREE.CylinderGeometry(0.018, 0.018, 1, 5)
  ropeGeo.translate(0, 0.5, 0)
  const ropes = [new THREE.Mesh(ropeGeo, ropeMat), new THREE.Mesh(ropeGeo, ropeMat)]
  for (const r of ropes) {
    r.visible = false
    r.castShadow = true
    group.add(r)
  }
  // The hooks they end in: a shank and a curved point that bites into the armour
  const hookMat = new THREE.MeshStandardMaterial({ color: '#8d7a66', roughness: 0.42, metalness: 0.85 })
  const shankGeo = new THREE.CylinderGeometry(0.035, 0.045, 0.42, 7)
  shankGeo.translate(0, -0.21, 0)
  const clawGeo = new THREE.TorusGeometry(0.17, 0.04, 7, 14, Math.PI * 1.15)
  clawGeo.rotateZ(Math.PI)
  clawGeo.translate(-0.17, 0, 0)
  const hooks = [0, 1].map(() => {
    const hook = new THREE.Group()
    for (const geo of [shankGeo, clawGeo]) {
      const part = new THREE.Mesh(geo, hookMat)
      part.castShadow = true
      hook.add(part)
    }
    hook.visible = false
    group.add(hook)
    return hook
  })
  /** Show or hide the ride lines and their hooks together */
  const showLines = (visible: boolean) => {
    for (const o of [...ropes, ...hooks]) o.visible = visible
  }

  // Rectangular ram-air wing (canopy.ts)
  const CANOPY_HEIGHT = 4.5
  const wing = createCanopy()
  const canopyMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.92,
    side: THREE.DoubleSide,
  })
  const canopy = new THREE.Mesh(wing.geometry, canopyMat)
  canopy.castShadow = true
  const seamMat = new THREE.LineBasicMaterial({ color: '#6e4126', transparent: true, opacity: 0.6 })
  canopy.add(new THREE.LineSegments(wing.seams, seamMat))
  canopy.visible = false
  group.add(canopy)
  // Suspension lines, from each hand to that side of the wing
  const chuteLinePos = new Float32Array((wing.lineEnds[0].length + wing.lineEnds[1].length) * 2 * 3)
  const chuteLineGeo = new THREE.BufferGeometry()
  chuteLineGeo.setAttribute('position', new THREE.BufferAttribute(chuteLinePos, 3))
  const chuteLineMat = new THREE.LineBasicMaterial({ color: '#2e241c' })
  const chuteLines = new THREE.LineSegments(chuteLineGeo, chuteLineMat)
  chuteLines.frustumCulled = false
  chuteLines.visible = false
  group.add(chuteLines)

  let isGliding = false
  let chuteOpen = 0 // 0 packed .. 1 fully open
  let chuteAge = 0
  let chuteSnapped = false
  let glideYaw = 0
  let glideBank = 0
  let rideLean = 0
  const _hand = new THREE.Vector3()
  const _lineEnd = new THREE.Vector3()
  const _ropeDir = new THREE.Vector3()
  const _yUp = new THREE.Vector3(0, 1, 0)

  /** A hand's position in the character group's own space (after posing). */
  const handLocal = (hand: THREE.Object3D, out: THREE.Vector3) => {
    hand.getWorldPosition(out)
    return group.worldToLocal(out)
  }

  const placeRope = (rope: THREE.Mesh, from: THREE.Vector3, to: THREE.Vector3) => {
    _ropeDir.subVectors(to, from)
    const len = _ropeDir.length()
    rope.position.copy(from)
    rope.quaternion.setFromUnitVectors(_yUp, _ropeDir.divideScalar(len || 1))
    rope.scale.set(1, len, 1)
    rope.visible = true
  }

  /** Canopy size, height and lines for the current chuteOpen (opening or collapsing). */
  const poseChute = (time: number) => {
    const visible = chuteOpen > 0.02
    canopy.visible = visible
    chuteLines.visible = visible
    if (!visible) return
    // Overshoot a little as it snaps open
    const u = chuteOpen
    const o = isGliding ? 1 + 2.2 * Math.pow(u - 1, 3) + 1.2 * Math.pow(u - 1, 2) : u
    // Unrolls from the middle out to the tips
    canopy.position.set(0, THREE.MathUtils.lerp(1.7, CANOPY_HEIGHT, Math.min(1, o)), 0.05)
    canopy.scale.set(Math.max(0.06, o), 0.3 + 0.7 * Math.min(1.1, o), Math.max(0.12, Math.min(1.05, 0.3 + 0.75 * o)))
    canopy.rotation.set(0.08, 0, Math.sin(time * 1.3) * 0.03)
    canopy.updateMatrix()
    group.updateMatrixWorld(true)
    let k = 0
    for (const [arm, ends] of [
      [leftArm, wing.lineEnds[0]],
      [rightArm, wing.lineEnds[1]],
    ] as const) {
      handLocal(arm.hand, _hand)
      for (const end of ends) {
        _lineEnd.copy(end).applyMatrix4(canopy.matrix)
        _hand.toArray(chuteLinePos, k)
        _lineEnd.toArray(chuteLinePos, k + 3)
        k += 6
      }
    }
    chuteLineGeo.attributes.position.needsUpdate = true
  }

  const updateCloth = (
    geo: THREE.BufferGeometry,
    baseArr: Float32Array,
    localWindX: number,
    localWindZ: number,
    time: number,
    flutterAmp: number,
    billowScale: number,
    phaseOffset: number
  ) => {
    const attr = geo.attributes.position as THREE.BufferAttribute
    const arr = attr.array as Float32Array
    const count = attr.count
    for (let i = 0; i < count; i++) {
      const i3 = i * 3
      const bx = baseArr[i3]
      const by = baseArr[i3 + 1]
      const bz = baseArr[i3 + 2]
      // t = 0 at shoulders, 1 at bottom hem
      const t = Math.min(Math.max(-by / 1.15, 0), 1)
      const t2 = t * t

      const wave1 = Math.sin(t * 5.2 - time * 7.8 + bx * 4.5 + phaseOffset)
      const wave2 = Math.cos(t * 8.5 - time * 11.4 + phaseOffset * 1.7) * 0.35
      const flutter = (wave1 + wave2) * flutterAmp * t2

      // Flare cloak wider near the bottom hem
      const flare = 1.0 + t * 0.38
      arr[i3] = bx * flare + localWindX * t2 * billowScale + flutter * 0.45
      arr[i3 + 1] = by + Math.abs(localWindZ) * t2 * 0.16
      arr[i3 + 2] =
        bz -
        0.04 * t +
        Math.min(localWindZ * t2 * billowScale, -0.06 * t) +
        flutter
    }
    attr.needsUpdate = true
    geo.computeVertexNormals()
  }

  // ---------------------------------------------------------------
  // BLENDER MODEL: a skinned body whose bones follow the pivots above
  // ---------------------------------------------------------------
  const boneLinks: { bone: THREE.Bone; pivot: THREE.Object3D }[] = []
  const loadedGeometry: THREE.BufferGeometry[] = []
  // Meshes cloned from the cached model share its geometry; never dispose those
  const modelMeshes = new Set<THREE.Object3D>()
  let modelsApplied = false

  const syncSkeleton = () => {
    for (const { bone, pivot } of boneLinks) {
      bone.position.copy(pivot.position)
      bone.quaternion.copy(pivot.quaternion)
    }
  }

  const applyModels = (file: ModelFile) => {
    if (modelsApplied) return
    const root = SkeletonUtils.clone(file.scene)
    const bones = new Map<string, THREE.Bone>()
    root.traverse((o) => {
      if (o instanceof THREE.Bone) bones.set(o.name, o)
    })
    const pivots: [string, THREE.Object3D][] = [
      ['hips', hips], ['torso', torso], ['head', headGroup],
      ['hip_R', rightLeg.hipPivot], ['knee_R', rightLeg.kneePivot],
      ['hip_L', leftLeg.hipPivot], ['knee_L', leftLeg.kneePivot],
      ['shoulder_R', rightArm.shoulder], ['elbow_R', rightArm.elbow],
      ['shoulder_L', leftArm.shoulder], ['elbow_L', leftArm.elbow],
    ]
    if (pivots.some(([name]) => !bones.has(name))) {
      console.warn('Rider model is missing bones; keeping built-in shapes')
      return
    }
    modelsApplied = true

    // The file's bind matrices also carry the mesh dequantisation (the meshes
    // are compressed). Bake the rest pose into plain float geometry first.
    root.updateMatrixWorld(true)
    const _rest = new THREE.Matrix4()
    root.traverse((o) => {
      if (!(o instanceof THREE.SkinnedMesh)) return
      const sk = o.skeleton
      _rest.multiplyMatrices(sk.bones[0].matrixWorld, sk.boneInverses[0])
      _rest.premultiply(o.bindMatrixInverse).multiply(o.bindMatrix)
      const geo = bakeAttributes(o.geometry)
      geo.applyMatrix4(_rest)
      loadedGeometry.push(geo)
      o.geometry = geo
    })

    // Re-zero the skeleton: Blender bones carry rest rotations, the pivots don't.
    // Keep each bone where it is, drop its rotation, then re-bind the skin there.
    const worldPos = new Map<THREE.Bone, THREE.Vector3>()
    for (const b of bones.values()) worldPos.set(b, b.getWorldPosition(new THREE.Vector3()))
    for (const b of bones.values()) {
      const parentPos = b.parent instanceof THREE.Bone ? worldPos.get(b.parent)! : new THREE.Vector3()
      b.position.copy(worldPos.get(b)!).sub(parentPos)
      b.quaternion.identity()
      b.scale.set(1, 1, 1)
    }
    root.updateMatrixWorld(true)
    root.traverse((o) => {
      if (o instanceof THREE.SkinnedMesh) {
        o.bind(o.skeleton, new THREE.Matrix4())
        o.skeleton.calculateInverses()
        o.castShadow = true
        o.receiveShadow = true
        o.frustumCulled = false
      }
    })
    for (const [name, pivot] of pivots) boneLinks.push({ bone: bones.get(name)!, pivot })

    // Hide the built-in body (the holstered pump stays: it's shown/hidden by the game)
    const keep = new Set<THREE.Object3D>([cloakMesh, scarfMesh])
    holsterPump.traverse((o) => keep.add(o))
    bodyRoot.traverse((o) => {
      if (o instanceof THREE.Mesh && !keep.has(o)) o.visible = false
    })

    // Cloak and scarf: same vertex animation, Blender-built folds and hems
    const swapSheet = (mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material>, name: string) => {
      const part = file.parts.get(name)
      if (!part) return null
      const geo = part.geometry.clone()
      loadedGeometry.push(geo)
      mesh.geometry = geo
      mesh.material = part.material
      return new Float32Array(geo.attributes.position.array)
    }
    cloakBasePos = swapSheet(cloakMesh, 'cloak_cloth') ?? cloakBasePos
    scarfBasePos = swapSheet(scarfMesh, 'scarf_cloth') ?? scarfBasePos

    root.traverse((o) => {
      if (o instanceof THREE.Mesh && !(o instanceof THREE.SkinnedMesh)) o.visible = false
    })
    root.traverse((o) => modelMeshes.add(o))
    bodyRoot.add(root)
    syncSkeleton()
  }

  /**
   * Crouched on the worm's back, gripping two lines hooked into it ahead. Turning
   * the worm leans the rider hard into the turn, legs braced, hanging off the lines.
   */
  const updateRiding = (dt: number, time: number, mount: WormMountPose) => {
    isRiding = true
    isGrounded = true
    isSliding = false
    position.copy(mount.position)
    velocity.copy(mount.velocity)
    facingYaw = Math.atan2(mount.forward.x, mount.forward.z)
    group.position.copy(position)
    group.rotation.y = facingYaw
    isGliding = false
    chuteOpen = 0
    poseChute(time)

    // Lean into the turn only while turning; straighten up when the steer is let go
    rideLean += (mount.turn - rideLean) * (1 - Math.exp(-7 * dt))
    const k = Math.min(1, Math.abs(rideLean))
    group.rotation.z = rideLean * 0.85
    // Leaning tips the low boot down past the pivot; stand that much higher
    group.position.y += Math.abs(Math.sin(group.rotation.z)) * 0.17

    const sway = Math.sin(time * 2.2) * 0.04 * (1 - k)
    hips.position.y = 0.7 + k * 0.16 + Math.sin(time * 4.4) * 0.02
    torso.rotation.x = 0.42 - k * 0.32
    torso.rotation.z = sway
    leftLeg.hipPivot.rotation.z = 0
    rightLeg.hipPivot.rotation.z = 0
    leftLeg.hipPivot.rotation.x = -0.9 + k * 0.5
    rightLeg.hipPivot.rotation.x = -0.6 + k * 0.32
    leftLeg.kneePivot.rotation.x = 1.25 - k * 0.75
    rightLeg.kneePivot.rotation.x = 1.0 - k * 0.55
    // Arms reach forward along the lines, straightening as the lean takes the weight
    leftArm.shoulder.rotation.x = -1.1 - k * 0.3
    rightArm.shoulder.rotation.x = -1.1 - k * 0.3
    leftArm.shoulder.rotation.z = -0.32
    rightArm.shoulder.rotation.z = 0.32
    leftArm.elbow.rotation.x = -0.5 + k * 0.4
    rightArm.elbow.rotation.x = -0.5 + k * 0.4

    group.updateMatrixWorld(true)
    showLines(true)
    for (const [i, arm] of [leftArm, rightArm].entries()) {
      // Each line runs out to its own side of the worm's back
      group.worldToLocal(_lineEnd.copy(mount.anchors[i]))
      placeRope(ropes[i], handLocal(arm.hand, _hand), _lineEnd)
      hooks[i].position.copy(_lineEnd)
      hooks[i].quaternion.copy(ropes[i].quaternion)
      // The point turns down into the armour
      hooks[i].rotateY(Math.atan2(_ropeDir.x, _ropeDir.z) + Math.PI / 2)
    }

    // Cloak streams straight back in the headwind
    updateCloth(cloakMesh.geometry, cloakBasePos, sway * 2, -0.9, time * 1.6, 0.16, 1.0, 0)
    updateCloth(scarfMesh.geometry, scarfBasePos, sway * 3, -1.3, time * 2.1, 0.24, 1.25, 2.4)
    layOnBack(cloakMesh, mount.backAt)
    layOnBack(scarfMesh, mount.backAt)
  }

  const _clothPoint = new THREE.Vector3()
  const _clothInverse = new THREE.Matrix4()
  /** Cloth that would hang into the worm's back lies on top of it instead. */
  const layOnBack = (mesh: THREE.Mesh, backAt: WormMountPose['backAt']) => {
    const pos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute
    _clothInverse.copy(mesh.matrixWorld).invert()
    let moved = false
    for (let i = 0; i < pos.count; i++) {
      _clothPoint.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld)
      const floor = backAt(_clothPoint.x, _clothPoint.z) + 0.05
      if (_clothPoint.y >= floor) continue
      _clothPoint.y = floor
      _clothPoint.applyMatrix4(_clothInverse)
      pos.setXYZ(i, _clothPoint.x, _clothPoint.y, _clothPoint.z)
      moved = true
    }
    if (moved) pos.needsUpdate = true
  }

  /** Cloak and scarf whipped by the wind relative to the body. */
  const animateCloth = (time: number) => {
    const relWindX = _worldWind3.x * 5.2 - velocity.x * 0.65
    const relWindZ = _worldWind3.z * 5.2 - velocity.z * 0.65
    const cosY = Math.cos(-facingYaw)
    const sinY = Math.sin(-facingYaw)
    _localWind.set(
      relWindX * cosY - relWindZ * sinY,
      0,
      relWindX * sinY + relWindZ * cosY
    )
    const windMag = Math.min(_localWind.length() / 7.5, 1.6)
    const lwX = (_localWind.x / 7.5) * 0.52
    const lwZ = Math.min((_localWind.z / 7.5) * 0.52, -0.12)

    updateCloth(
      cloakMesh.geometry,
      cloakBasePos,
      lwX,
      lwZ,
      time,
      0.095 * (0.75 + windMag * 0.5),
      0.85,
      0
    )
    updateCloth(
      scarfMesh.geometry,
      scarfBasePos,
      lwX * 1.55,
      lwZ * 1.65,
      time * 1.28,
      0.16 * (0.8 + windMag * 0.65),
      1.15,
      2.4
    )
  }

  /** Hanging under the chute: steer, dive or flare, and sink to the ground. */
  const updateGlide = (
    dt: number,
    time: number,
    input: PlayerInput,
    ground: Ground,
    particles: SandParticlePool,
    onFootstep: (intensity: number, isSlide: boolean, isRock: boolean, footX?: number, footZ?: number) => void
  ) => {
    chuteAge += dt
    chuteOpen = Math.min(1, chuteAge / C.openTime)

    const stickLen = Math.hypot(input.stickX, input.stickY)
    let steer: number
    let pitch: number
    if (stickLen > 0.18) {
      steer = input.stickX
      pitch = input.stickY
    } else {
      steer = (input.right ? 1 : 0) - (input.left ? 1 : 0)
      pitch = (input.forward ? 1 : 0) - (input.backward ? 1 : 0)
    }
    const dive = Math.max(0, pitch)
    const flare = Math.max(0, -pitch)
    glideBank += (steer - glideBank) * (1 - Math.exp(-4 * dt))
    // Turning right is a falling yaw (forward is (sin yaw, cos yaw))
    glideYaw -= glideBank * C.turnRate * chuteOpen * dt
    const airspeed = C.airspeed + dive * (C.diveSpeed - C.airspeed) - flare * (C.airspeed - C.flareSpeed)
    const sink = C.sink + dive * (C.diveSink - C.sink) - flare * (C.sink - C.flareSink)

    if (chuteOpen < 1) {
      velocity.y -= 23.5 * 0.55 * dt
    } else {
      if (!chuteSnapped) {
        // The canopy bites: a jolt upward that lifts you clear of the worm
        chuteSnapped = true
        velocity.y = Math.max(velocity.y + C.lift * 0.4, C.lift * 0.5)
      }
      velocity.y += (-sink - velocity.y) * (1 - Math.exp(-2.2 * dt))
    }
    const hb = 1 - Math.exp(-1.1 * chuteOpen * dt)
    velocity.x += (Math.sin(glideYaw) * airspeed - velocity.x) * hb
    velocity.z += (Math.cos(glideYaw) * airspeed - velocity.z) * hb
    position.addScaledVector(velocity, dt)

    // Space again cuts the chute away
    const jumpPressed = input.jump && !jumpWasDown
    jumpWasDown = input.jump
    if (jumpPressed) {
      isGliding = false
      isLaunched = false
    }

    const groundY = ground.height(position.x, position.z)
    isOnRock = ground.isRock(position.x, position.z)
    if (position.y <= groundY + 0.04 && velocity.y <= 0.5) {
      // A soft landing: run it out while the canopy folds away
      position.y = groundY
      velocity.y = 0
      velocity.x *= 0.4
      velocity.z *= 0.4
      isGliding = false
      isGrounded = true
      isLaunched = false
      landingSquash = 0.12
      onFootstep(0.45, false, isOnRock, position.x, position.z)
      for (let i = 0; i < 8; i++) {
        const ang = Math.random() * Math.PI * 2
        const spd = 1 + Math.random() * 2
        particles.emitSand(
          position.x,
          groundY + 0.15,
          position.z,
          Math.cos(ang) * spd,
          1 + Math.random() * 1.4,
          Math.sin(ang) * spd,
          0.22,
          0.55
        )
      }
    }

    let dYaw = glideYaw - facingYaw
    while (dYaw > Math.PI) dYaw -= Math.PI * 2
    while (dYaw < -Math.PI) dYaw += Math.PI * 2
    facingYaw += dYaw * (1 - Math.exp(-6 * dt))
    group.position.copy(position)
    group.rotation.y = facingYaw
    group.rotation.z = glideBank * 0.3
    showLines(false)

    // Hanging from the risers, legs dangling; flaring pulls the hands down
    const swing = Math.sin(time * 1.7) * 0.08
    hips.position.y = 0.94
    torso.rotation.x = -0.06 + dive * 0.25
    torso.rotation.z = 0
    leftLeg.hipPivot.rotation.z = 0
    rightLeg.hipPivot.rotation.z = 0
    leftLeg.hipPivot.rotation.x = 0.12 + swing
    rightLeg.hipPivot.rotation.x = -0.08 - swing
    leftLeg.kneePivot.rotation.x = 0.3
    rightLeg.kneePivot.rotation.x = 0.45
    leftArm.shoulder.rotation.x = -2.75 + flare * 0.6
    rightArm.shoulder.rotation.x = -2.75 + flare * 0.6
    leftArm.shoulder.rotation.z = 0.3
    rightArm.shoulder.rotation.z = -0.3
    leftArm.elbow.rotation.x = -0.35 - flare * 0.4
    rightArm.elbow.rotation.x = -0.35 - flare * 0.4

    animateCloth(time)
    poseChute(time)
  }

  return {
    group,
    position,
    velocity,
    get facingYaw() {
      return facingYaw
    },
    get isGrounded() {
      return isGrounded
    },
    get isSliding() {
      return isSliding
    },
    get speed() {
      return Math.hypot(velocity.x, velocity.z)
    },
    get isRiding() {
      return isRiding
    },
    get isGliding() {
      return isGliding
    },
    get isOnRock() {
      return isOnRock
    },
    get noise() {
      return noise
    },
    get isSandWalking() {
      return isSandWalking
    },
    get sprintStamina() {
      return sprintStamina
    },
    get isWinded() {
      return isWinded
    },

    respawnAt(pos) {
      position.copy(pos)
      velocity.set(0, 0, 0)
      isGrounded = true
      isRiding = false
      isLaunched = false
      isGliding = false
      chuteOpen = 0
      canopy.visible = false
      chuteLines.visible = false
      noise = 0
      sprintStamina = 1
      isWinded = false
    },

    applyImpulse(vx, vy, vz) {
      velocity.x += vx
      velocity.y += vy
      velocity.z += vz
      if (vy > 0) {
        isGrounded = false
        isLaunched = true
        coyoteTimer = 0
      }
    },

    deployChute() {
      isGliding = true
      isLaunched = false
      isGrounded = false
      chuteAge = 0
      chuteOpen = 0
      chuteSnapped = false
      glideYaw = facingYaw
      glideBank = 0
      // The Space press that jumped off must be let go before Space can cut away
      jumpWasDown = true
    },

    triggerPlantAnimation() {
      plantAnimTimer = 0.65
    },

    setHolsterPumpVisible(visible: boolean) {
      holsterPump.visible = visible
    },

    update(dt, time, input, cameraYaw, ground, particles, onFootstep, onSlideMark, mount) {
      const clampedDt = Math.min(dt, 0.05)

      if (mount) {
        updateRiding(clampedDt, time, mount)
        noise = 0
        isOnRock = false
        isSandWalking = false
        sprintStamina = 1
        isWinded = false
        syncSkeleton()
        return
      }
      if (isRiding) {
        // Just let go: keep the worm's momentum (the caller adds the vault impulse)
        isRiding = false
        isGrounded = false
        rideLean = 0
        showLines(false)
      }
      if (isGliding) {
        updateGlide(clampedDt, time, input, ground, particles, onFootstep)
        syncSkeleton()
        return
      }

      // 1. Desired movement direction relative to camera yaw
      let moveX = 0
      let moveZ = 0
      // How far the move input is pushed (keys are all-or-nothing; the stick is analog)
      let push = 1
      const stickLen = Math.hypot(input.stickX, input.stickY)
      if (stickLen > 0.18) {
        moveX = input.stickX
        moveZ = -input.stickY
        push = Math.min(1, 0.3 + ((stickLen - 0.18) / 0.62) * 0.7)
      } else {
        if (input.forward) moveZ -= 1
        if (input.backward) moveZ += 1
        if (input.left) moveX -= 1
        if (input.right) moveX += 1
      }

      const hasInput = moveX !== 0 || moveZ !== 0
      if (hasInput) {
        const len = Math.hypot(moveX, moveZ)
        moveX /= len
        moveZ /= len
        const sinY = Math.sin(cameraYaw)
        const cosY = Math.cos(cameraYaw)
        _moveDir.set(
          moveX * cosY + moveZ * sinY,
          0,
          -moveX * sinY + moveZ * cosY
        )
      } else {
        _moveDir.set(0, 0, 0)
      }

      // 2. Sample local dune height & slope normal
      ground.normal(position.x, position.z, _slopeNormal)
      const slopeSteepness = 1.0 - _slopeNormal.y // 0 = flat, ~0.18 = steep slip face

      // Downhill tangent projection
      _downhillDir.set(_slopeNormal.x, 0, _slopeNormal.z)
      const downhillLen = _downhillDir.length()
      if (downhillLen > 0.001) _downhillDir.divideScalar(downhillLen)

      const moveAlongDownhill = hasInput ? _moveDir.dot(_downhillDir) : 0
      const isDescendingSteep =
        isGrounded && slopeSteepness > 0.055 && moveAlongDownhill > 0.35

      // Sand walk: hold it while moving on the ground
      const wasSandWalking = isSandWalking
      isSandWalking = input.sandWalk && hasInput && isGrounded
      if (isSandWalking && !wasSandWalking) {
        sandStepT = 0
        sandStepDur = 0.4
        sandStepStutter = false
        sandMarkStarted = false
      }

      // Sprint runs on stamina: a few seconds, then you're winded until it recovers
      const sprinting = input.sprint && hasInput && !isSandWalking && !isWinded && sprintStamina > 0
      if (sprinting && isGrounded) {
        sprintStamina = Math.max(0, sprintStamina - clampedDt / M.sprintSeconds)
        sprintRestTimer = M.sprintRecoverDelay
        if (sprintStamina <= 0) isWinded = true
      } else if (!sprinting) {
        sprintRestTimer = Math.max(0, sprintRestTimer - clampedDt)
        if (sprintRestTimer <= 0) {
          sprintStamina = Math.min(1, sprintStamina + clampedDt / M.sprintRecoverSeconds)
        }
        if (isWinded && sprintStamina >= M.windedUntil) isWinded = false
      }

      // Sand-glide when sprinting down steep slopes (very steep faces slide anyway)
      isSliding = isDescendingSteep && !isSandWalking && (sprinting || slopeSteepness > 0.1)

      let targetSpeed = 0
      if (hasInput) {
        const baseWalk = isSandWalking
          ? M.sandWalkSpeed
          : sprinting
            ? SPRINT_SPEED
            : isWinded
              ? M.windedWalkSpeed
              : M.walkSpeed
        // Climbing steep slip faces slows slightly; descending accelerates smoothly
        const slopeMod = isSliding
          ? 1.42 + slopeSteepness * 2.2
          : 1.0 + moveAlongDownhill * slopeSteepness * 1.65
        targetSpeed = baseWalk * Math.max(0.62, Math.min(slopeMod, 1.75))
        // A half-pushed stick walks slowly (sprint and sand walk keep their own pace)
        if (!sprinting && !isSandWalking) targetSpeed *= push
      }

      // Reduce speed momentarily during pump planting kneel
      if (plantAnimTimer > 0) {
        plantAnimTimer = Math.max(0, plantAnimTimer - clampedDt)
        targetSpeed *= 0.25
      }

      // Sand walk: each step slides sideways, in a broken rhythm with odd stutters
      let targetVx = _moveDir.x * targetSpeed
      let targetVz = _moveDir.z * targetSpeed
      if (isSandWalking) {
        // Sideways = the character's local +x for this move direction
        const perpX = _moveDir.z
        const perpZ = -_moveDir.x
        sandStepT += clampedDt
        const u = Math.min(1, sandStepT / sandStepDur)
        if (!sandStepStutter && !sandMarkStarted && u >= 0.3) {
          // The foot plants and starts to slide
          sandMarkStarted = true
          sandMarkX = position.x + perpX * sandStepSide * 0.16
          sandMarkZ = position.z + perpZ * sandStepSide * 0.16
        }
        if (sandStepT >= sandStepDur) {
          if (sandMarkStarted) {
            onSlideMark(
              sandMarkX,
              sandMarkZ,
              position.x + perpX * sandStepSide * 0.34,
              position.z + perpZ * sandStepSide * 0.34
            )
            onFootstep(0.1, true, isOnRock)
          }
          sandStepIndex++
          sandStepT = 0
          sandMarkStarted = false
          sandStepDur = 0.34 + stepHash(sandStepIndex, 1) * 0.32
          sandStepStutter = stepHash(sandStepIndex, 2) < 0.14
          if (sandStepStutter) sandStepDur *= 0.6
          // Usually alternate feet, sometimes slide the same way twice
          if (stepHash(sandStepIndex, 3) > 0.22) sandStepSide = -sandStepSide
        }
        const env = Math.sin(Math.PI * Math.min(1, sandStepT / sandStepDur))
        if (sandStepStutter) {
          targetVx *= 0.3
          targetVz *= 0.3
        } else {
          const lateral = sandStepSide * M.sandWalkLateral * env
          targetVx += perpX * lateral
          targetVz += perpZ * lateral
        }
      }

      // Smooth horizontal velocity acceleration / sand friction
      const accel = isGrounded ? (hasInput ? 11.5 : 8.5) : isLaunched ? 0.3 : 3.8
      const blend = 1.0 - Math.exp(-accel * clampedDt)
      velocity.x += (targetVx - velocity.x) * blend
      velocity.z += (targetVz - velocity.z) * blend

      // Gentle gravity assist on very steep slip faces while sliding
      if (isSliding) {
        velocity.x += _downhillDir.x * slopeSteepness * 24.0 * clampedDt
        velocity.z += _downhillDir.z * slopeSteepness * 24.0 * clampedDt
      }

      // Gently pull player inward if standing inside an active draining funnel
      const fn = ground.state.funnel
      if (fn.depth > 0.4 && fn.radius > 1) {
        const fdx = fn.x - position.x
        const fdz = fn.z - position.z
        const fDist = Math.hypot(fdx, fdz)
        if (fDist < fn.radius * 1.1 && fDist > 1.2) {
          const pull = (1.0 - fDist / (fn.radius * 1.1)) * fn.depth * 1.2
          velocity.x += (fdx / fDist) * pull * clampedDt
          velocity.z += (fdz / fDist) * pull * clampedDt
        }
      }

      // 3. Jump & vertical grounding
      if (isGrounded) {
        coyoteTimer = 0.14
      } else {
        coyoteTimer = Math.max(0, coyoteTimer - clampedDt)
      }

      const jumpPressed = input.jump && !jumpWasDown
      jumpWasDown = input.jump
      if (jumpPressed && coyoteTimer > 0) {
        velocity.y = 9.4
        isGrounded = false
        coyoteTimer = 0
        // Kick up sand puff on takeoff
        for (let i = 0; i < 10; i++) {
          const ang = Math.random() * Math.PI * 2
          const spd = 1.2 + Math.random() * 2.4
          particles.emitSand(
            position.x + Math.cos(ang) * 0.25,
            position.y + 0.15,
            position.z + Math.sin(ang) * 0.25,
            Math.cos(ang) * spd,
            1.4 + Math.random() * 2.0,
            Math.sin(ang) * spd,
            0.22 + Math.random() * 0.16,
            0.55 + Math.random() * 0.35
          )
        }
      }

      velocity.y -= 23.5 * clampedDt
      position.x += velocity.x * clampedDt
      position.y += velocity.y * clampedDt
      position.z += velocity.z * clampedDt

      const groundY = ground.height(position.x, position.z)
      if (position.y <= groundY + 0.04 && velocity.y <= 1.2) {
        if (!isGrounded && velocity.y < -5.0) {
          landingSquash = Math.min(0.28, -velocity.y * 0.022)
          onFootstep(1.0, false, isOnRock, position.x, position.z)
          // A hard landing on sand thumps like a small pump
          if (!isOnRock) noise = Math.min(1, noise + 0.2)
          for (let i = 0; i < 12; i++) {
            const ang = Math.random() * Math.PI * 2
            const spd = 1.5 + Math.random() * 3.0
            particles.emitSand(
              position.x,
              groundY + 0.15,
              position.z,
              Math.cos(ang) * spd,
              1.2 + Math.random() * 1.8,
              Math.sin(ang) * spd,
              0.24,
              0.6
            )
          }
        }
        position.y = groundY
        velocity.y = 0
        isGrounded = true
        isLaunched = false
      } else if (position.y > groundY + 0.35) {
        isGrounded = false
      }

      landingSquash = Math.max(0, landingSquash - clampedDt * 1.8)

      // Footstep noise: how much the worm can hear. Rock is silent.
      isOnRock = ground.isRock(position.x, position.z)
      const groundSpeed = Math.hypot(velocity.x, velocity.z)
      let noiseTarget = 0
      let noiseRise: number = M.walkNoiseRise
      if (!isOnRock && isGrounded) {
        if (isSliding) {
          noiseTarget = M.glideNoise // gliding down sand is soft
        } else if (groundSpeed > 9.5) {
          noiseTarget = M.loudNoise // sprinting
          noiseRise = M.loudNoiseRise
        } else if (isSandWalking) {
          noiseTarget = M.sandWalkNoise
        } else if (groundSpeed > 0.5) {
          noiseTarget = M.walkNoise // plain walking creeps past the worm's hearing
        }
      } else if (!isOnRock) {
        noiseTarget = noise // airborne: holds until landing
      }
      const noiseRate = noiseTarget > noise ? noiseRise : isOnRock ? NOISE_FALL_ROCK : NOISE_FALL
      noise += Math.max(-noiseRate * clampedDt, Math.min(noiseRate * clampedDt, noiseTarget - noise))

      // 4. Smooth character yaw facing velocity direction
      const horizSpeed = Math.hypot(velocity.x, velocity.z)
      if (isSandWalking) {
        // Body turned toward the sliding foot, travelling the way you steer
        const env = Math.sin(Math.PI * Math.min(1, sandStepT / sandStepDur))
        const targetYaw = Math.atan2(_moveDir.x, _moveDir.z) - sandStepSide * 0.45 * env
        let deltaYaw = targetYaw - facingYaw
        while (deltaYaw > Math.PI) deltaYaw -= Math.PI * 2
        while (deltaYaw < -Math.PI) deltaYaw += Math.PI * 2
        facingYaw += deltaYaw * (1.0 - Math.exp(-9.0 * clampedDt))
      } else if (horizSpeed > 0.45) {
        const targetYaw = Math.atan2(velocity.x, velocity.z)
        let deltaYaw = targetYaw - facingYaw
        while (deltaYaw > Math.PI) deltaYaw -= Math.PI * 2
        while (deltaYaw < -Math.PI) deltaYaw += Math.PI * 2
        facingYaw += deltaYaw * (1.0 - Math.exp(-11.0 * clampedDt))
      }

      group.position.copy(position)
      group.rotation.y = facingYaw
      group.rotation.z = 0

      // 5. Expressive procedural character animation
      const speedNorm = Math.min(horizSpeed / 12.5, 1.35)
      if (isGrounded && horizSpeed > 0.35 && !isSliding && !isSandWalking) {
        stridePhase += horizSpeed * clampedDt * 1.35
        const stepHalf = Math.floor(stridePhase / Math.PI)
        if (stepHalf !== lastStepHalf) {
          lastStepHalf = stepHalf
          // Kick up small sand puff behind active foot
          const footSide = stepHalf % 2 === 0 ? 0.15 : -0.15
          const cosF = Math.cos(facingYaw)
          const sinF = Math.sin(facingYaw)
          onFootstep(
            0.35 + speedNorm * 0.55,
            false,
            isOnRock,
            position.x + cosF * footSide * 0.8,
            position.z - sinF * footSide * 0.8
          )
          const fx = position.x + cosF * footSide - sinF * 0.15
          const fz = position.z - sinF * footSide - cosF * 0.15
          for (let k = 0; k < 5; k++) {
            particles.emitSand(
              fx + (Math.random() - 0.5) * 0.2,
              groundY + 0.1,
              fz + (Math.random() - 0.5) * 0.2,
              -velocity.x * 0.25 + (Math.random() - 0.5) * 1.6,
              1.1 + Math.random() * 1.4,
              -velocity.z * 0.25 + (Math.random() - 0.5) * 1.6,
              0.18 + Math.random() * 0.14,
              0.45 + Math.random() * 0.3
            )
          }
        }
      }

      // Continuous sand spray while dune-gliding down steep slip faces
      if (isSliding && horizSpeed > 4.0) {
        slideEmitAccum += clampedDt * 55
        while (slideEmitAccum >= 1) {
          slideEmitAccum -= 1
          particles.emitSand(
            position.x + (Math.random() - 0.5) * 0.45,
            groundY + 0.12,
            position.z + (Math.random() - 0.5) * 0.45,
            -velocity.x * 0.3 + (Math.random() - 0.5) * 2.4,
            1.6 + Math.random() * 2.2,
            -velocity.z * 0.3 + (Math.random() - 0.5) * 2.4,
            0.22 + Math.random() * 0.18,
            0.6 + Math.random() * 0.35
          )
        }
        if (Math.random() < clampedDt * 5.0) {
          onFootstep(0.55, true, isOnRock)
        }
      }

      const plantCrouch =
        plantAnimTimer > 0
          ? Math.sin((plantAnimTimer / 0.65) * Math.PI) * 0.36
          : 0

      leftLeg.hipPivot.rotation.z = 0
      rightLeg.hipPivot.rotation.z = 0

      if (!isGrounded) {
        // Mid-air athletic leap pose
        hips.position.y = 0.94
        torso.rotation.x = 0.18
        leftLeg.hipPivot.rotation.x = -0.55
        leftLeg.kneePivot.rotation.x = 0.72
        rightLeg.hipPivot.rotation.x = 0.35
        rightLeg.kneePivot.rotation.x = 0.45
        leftArm.shoulder.rotation.x = -0.65
        rightArm.shoulder.rotation.x = -0.45
        leftArm.elbow.rotation.x = -0.35
        rightArm.elbow.rotation.x = -0.35
      } else if (isSliding) {
        // Low balanced dune-surf crouch
        hips.position.y = 0.78 + Math.sin(time * 14) * 0.015
        torso.rotation.x = 0.34
        torso.rotation.z = Math.sin(time * 5) * 0.06
        leftLeg.hipPivot.rotation.x = -0.42
        leftLeg.kneePivot.rotation.x = 0.65
        rightLeg.hipPivot.rotation.x = 0.25
        rightLeg.kneePivot.rotation.x = 0.42
        leftArm.shoulder.rotation.z = 0.55
        rightArm.shoulder.rotation.z = -0.55
        leftArm.shoulder.rotation.x = -0.15
        rightArm.shoulder.rotation.x = -0.25
        leftArm.elbow.rotation.x = -0.3
        rightArm.elbow.rotation.x = -0.3
      } else if (isSandWalking) {
        // Low crouch; one leg sweeps out sideways and drags back, arms out for balance
        const u = Math.min(1, sandStepT / sandStepDur)
        const env = sandStepStutter ? 0 : Math.sin(Math.PI * u)
        const lead = sandStepSide > 0 ? rightLeg : leftLeg
        const trail = sandStepSide > 0 ? leftLeg : rightLeg
        hips.position.y = 0.84 - env * 0.06 - plantCrouch
        torso.rotation.x = 0.26 + plantCrouch * 1.1
        torso.rotation.z = -sandStepSide * 0.12 * env
        lead.hipPivot.rotation.z = sandStepSide * 0.5 * env
        lead.hipPivot.rotation.x = -0.1
        lead.kneePivot.rotation.x = 0.15 + (1 - env) * 0.25
        trail.hipPivot.rotation.z = sandStepSide * 0.08 * env
        trail.hipPivot.rotation.x = -0.32
        trail.kneePivot.rotation.x = 0.62
        leftArm.shoulder.rotation.z = 0.45 + (sandStepSide < 0 ? env * 0.25 : 0)
        rightArm.shoulder.rotation.z = -0.45 - (sandStepSide > 0 ? env * 0.25 : 0)
        leftArm.shoulder.rotation.x = -0.2
        rightArm.shoulder.rotation.x = -0.2
        leftArm.elbow.rotation.x = -0.4
        rightArm.elbow.rotation.x = -0.4
      } else {
        // Grounded walk / sprint / idle cycle
        const strideAmp = Math.min(speedNorm, 1.0) * 0.78
        const s = Math.sin(stridePhase)
        const c = Math.cos(stridePhase)
        const bob =
          Math.abs(Math.sin(stridePhase)) * 0.065 * Math.min(speedNorm, 1.0)
        const idleBreath = Math.sin(time * 2.1) * 0.012

        hips.position.y = 0.94 + bob + idleBreath - landingSquash - plantCrouch
        torso.rotation.x =
          0.06 + speedNorm * 0.24 + plantCrouch * 1.1 + landingSquash * 0.4
        torso.rotation.z = -s * 0.045 * Math.min(speedNorm, 1.0)

        leftLeg.hipPivot.rotation.x = s * strideAmp - plantCrouch * 1.1
        rightLeg.hipPivot.rotation.x = -s * strideAmp - plantCrouch * 0.85
        leftLeg.kneePivot.rotation.x =
          Math.max(0, -c) * 0.85 * Math.min(speedNorm, 1.0) +
          plantCrouch * 1.85 +
          landingSquash * 1.2
        rightLeg.kneePivot.rotation.x =
          Math.max(0, c) * 0.85 * Math.min(speedNorm, 1.0) +
          plantCrouch * 1.65 +
          landingSquash * 1.2

        leftArm.shoulder.rotation.z = 0.1
        rightArm.shoulder.rotation.z = -0.1
        leftArm.shoulder.rotation.x = -s * strideAmp * 0.85 - plantCrouch * 1.2
        rightArm.shoulder.rotation.x = s * strideAmp * 0.85 - plantCrouch * 1.4
        leftArm.elbow.rotation.x = -0.25 - Math.max(0, s) * 0.45 * Math.min(speedNorm, 1.0)
        rightArm.elbow.rotation.x = -0.25 - Math.max(0, -s) * 0.45 * Math.min(speedNorm, 1.0)
      }

      // 6. Cloak and scarf in the wind; a dropped chute folds away
      animateCloth(time)
      if (chuteOpen > 0) {
        chuteOpen = Math.max(0, chuteOpen - clampedDt * 2.2)
        poseChute(time)
      }
      syncSkeleton()
    },

    applyModels,

    dispose() {
      for (const g of loadedGeometry) g.dispose()
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh && !modelMeshes.has(obj)) {
          obj.geometry.dispose()
        }
      })
      suitMat.dispose()
      trimMat.dispose()
      cloakMat.dispose()
      scarfMat.dispose()
      brassMat.dispose()
      ropeMat.dispose()
      canopyMat.dispose()
      seamMat.dispose()
      wing.seams.dispose()
      hookMat.dispose()
      chuteLineMat.dispose()
      chuteLineGeo.dispose()
      visorMat.dispose()
    },
  }
}
