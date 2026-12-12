import * as THREE from 'three'
import type { WormMountPose } from '../entities/sandWorm'
import { WIND_DIR } from '../world/constants'
import {
  type DynamicTerrainState,
  sampleCrestFactor,
  sampleDuneHeight,
} from '../world/duneMath'
import type { LandmarkSystem } from '../world/landmarks'
import type { SandParticlePool } from '../world/particleSystem'
import type { SandTrailSystem } from '../world/sandTrails'

export interface PlayerInput {
  forward: boolean
  backward: boolean
  left: boolean
  right: boolean
  sprint: boolean
  jump: boolean
}

export interface PlayerCallbacks {
  onFootstep: (intensity: number, isSlide: boolean, isRock: boolean) => void
  onWindSailBoost: () => void
}

export interface PlayerCharacter {
  group: THREE.Group
  position: THREE.Vector3
  velocity: THREE.Vector3
  facingYaw: number
  isGrounded: boolean
  isSliding: boolean
  isOnSafeRock: boolean
  isWindSailing: boolean
  seismicNoise: number // 0..1 rhythmic sand tremor built by footsteps/jumps
  speed: number
  triggerPlantAnimation: () => void
  setHolsterPumpVisible: (visible: boolean) => void
  applyImpulse: (vx: number, vy: number, vz: number) => void
  respawnAt: (pos: THREE.Vector3) => void
  update: (
    dt: number,
    time: number,
    input: PlayerInput,
    cameraYaw: number,
    dynamicState: DynamicTerrainState,
    landmarks: LandmarkSystem,
    trails: SandTrailSystem,
    particles: SandParticlePool,
    nightFactor: number,
    haboobIntensity: number,
    mountPose: WormMountPose | null,
    rideSteer: number,
    callbacks: PlayerCallbacks
  ) => void
  dispose: () => void
}

export function createPlayerCharacter(): PlayerCharacter {
  const group = new THREE.Group()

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
    emissive: '#38b6ff',
    emissiveIntensity: 0.45,
    roughness: 0.2,
    metalness: 0.85,
  })

  const bodyRoot = new THREE.Group()
  group.add(bodyRoot)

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

  const harness = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.08, 0.29), trimMat)
  harness.position.y = 0.28
  harness.castShadow = true
  torso.add(harness)

  const mantle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.34, 0.22, 12, 1, true),
    cloakMat
  )
  mantle.position.y = 0.42
  mantle.castShadow = true
  torso.add(mantle)

  const pack = new THREE.Group()
  pack.position.set(0, 0.28, -0.19)
  torso.add(pack)

  const packBody = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.36, 0.14), trimMat)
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

  const headGroup = new THREE.Group()
  headGroup.position.y = 0.56
  torso.add(headGroup)

  const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.135, 14, 12), suitMat)
  headMesh.castShadow = true
  headGroup.add(headMesh)

  const hoodMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.168, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.72),
    cloakMat
  )
  hoodMesh.position.set(0, 0.01, -0.025)
  hoodMesh.rotation.x = -0.18
  hoodMesh.castShadow = true
  headGroup.add(hoodMesh)

  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.062, 0.09), visorMat)
  visor.position.set(0, 0.015, 0.105)
  headGroup.add(visor)

  // Subtle night visor point-light glinting off scarf & sand when indigo night falls
  const visorLight = new THREE.PointLight('#4ec7ff', 0.0, 5.5, 2.0)
  visorLight.position.set(0, 0.02, 0.25)
  headGroup.add(visorLight)

  const neckWrap = new THREE.Mesh(
    new THREE.TorusGeometry(0.13, 0.042, 8, 14),
    scarfMat
  )
  neckWrap.rotation.x = Math.PI / 2
  neckWrap.position.y = -0.075
  neckWrap.castShadow = true
  headGroup.add(neckWrap)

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

    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.1, 0.23), suitMat)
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

    return { shoulder, elbow }
  }

  const leftArm = buildArm(-1)
  const rightArm = buildArm(1)

  // Wind-billowing cloak & scarf
  const cloakGeo = new THREE.PlaneGeometry(0.56, 1.08, 6, 12)
  cloakGeo.translate(0, -0.54, 0)
  const cloakBasePos = new Float32Array(cloakGeo.attributes.position.array)
  const cloakMesh = new THREE.Mesh(cloakGeo, cloakMat)
  cloakMesh.position.set(0, 0.48, -0.15)
  cloakMesh.castShadow = true
  torso.add(cloakMesh)

  const scarfGeo = new THREE.PlaneGeometry(0.13, 1.25, 2, 14)
  scarfGeo.translate(0, -0.625, 0)
  const scarfBasePos = new Float32Array(scarfGeo.attributes.position.array)
  const scarfMesh = new THREE.Mesh(scarfGeo, scarfMat)
  scarfMesh.position.set(0.11, 0.49, -0.11)
  scarfMesh.castShadow = true
  torso.add(scarfMesh)

  // Movement & physics state
  const position = new THREE.Vector3(0, sampleDuneHeight(0, 0), 0)
  const velocity = new THREE.Vector3(0, 0, 0)
  let facingYaw = Math.PI * 0.15
  let isGrounded = true
  let isSliding = false
  let isOnSafeRock = false
  let windSailTimer = 0
  let windSailCooldown = 0
  let seismicNoise = 0
  let stridePhase = 0
  let lastStepHalf = 0
  let slideEmitAccum = 0
  let glideStampAccum = 0
  let playerRippleCursor = 4 // Slots 4 & 5 in dynamicState.ripples reserved for player pulses
  let coyoteTimer = 0
  let plantAnimTimer = 0
  let landingSquash = 0
  let jumpWasDown = false

  const _moveDir = new THREE.Vector3()
  const _slopeNormal = new THREE.Vector3()
  const _downhillDir = new THREE.Vector3()
  const _worldWind3 = new THREE.Vector3(WIND_DIR.x, 0, WIND_DIR.y)
  const _localWind = new THREE.Vector3()

  const emitPlayerSeismicRing = (
    dynamicState: DynamicTerrainState,
    x: number,
    z: number,
    strength: number
  ) => {
    const rp = dynamicState.ripples[playerRippleCursor]
    playerRippleCursor = playerRippleCursor === 4 ? 5 : 4
    rp.x = x
    rp.z = z
    rp.radius = 0.8
    rp.strength = strength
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
      const t = Math.min(Math.max(-by / 1.15, 0), 1)
      const t2 = t * t

      const wave1 = Math.sin(t * 5.2 - time * 7.8 + bx * 4.5 + phaseOffset)
      const wave2 = Math.cos(t * 8.5 - time * 11.4 + phaseOffset * 1.7) * 0.35
      const flutter = (wave1 + wave2) * flutterAmp * t2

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
    get isOnSafeRock() {
      return isOnSafeRock
    },
    get isWindSailing() {
      return windSailTimer > 0
    },
    get seismicNoise() {
      return seismicNoise
    },
    get speed() {
      return Math.hypot(velocity.x, velocity.z)
    },

    triggerPlantAnimation() {
      plantAnimTimer = 0.65
    },

    setHolsterPumpVisible(visible: boolean) {
      holsterPump.visible = visible
    },

    applyImpulse(vx, vy, vz) {
      velocity.set(vx, vy, vz)
      isGrounded = false
      coyoteTimer = 0
    },

    respawnAt(pos) {
      position.copy(pos)
      velocity.set(0, 0, 0)
      isGrounded = true
      isSliding = false
      isOnSafeRock = true
      seismicNoise = 0
      windSailTimer = 0
      group.position.copy(position)
    },

    update(
      dt,
      time,
      input,
      cameraYaw,
      dynamicState,
      landmarks,
      trails,
      particles,
      nightFactor,
      haboobIntensity,
      mountPose,
      rideSteer,
      callbacks
    ) {
      const clampedDt = Math.min(dt, 0.05)
      windSailTimer = Math.max(0, windSailTimer - clampedDt)
      windSailCooldown = Math.max(0, windSailCooldown - clampedDt)

      // Visor glow intensifies dramatically during indigo night & sandstorms!
      const visorPop = 0.45 + nightFactor * 2.4 + haboobIntensity * 0.9
      visorMat.emissiveIntensity = visorPop
      visorLight.intensity = nightFactor * 3.2

      // -----------------------------------------------------------
      // WORM-RIDING HEROIC POSE (LOCKED TO DORSAL ARMOR PLATES!)
      // -----------------------------------------------------------
      if (mountPose) {
        position.copy(mountPose.position)
        velocity.copy(mountPose.velocity)
        facingYaw = Math.atan2(mountPose.forward.x, mountPose.forward.z)
        isGrounded = true
        isSliding = false
        isOnSafeRock = false
        seismicNoise = Math.max(0, seismicNoise - clampedDt * 0.8)

        group.position.copy(position)
        group.rotation.y = facingYaw

        // Braced heroic worm-rider stance leaning into turns!
        hips.position.y = 0.84 + Math.sin(time * 18) * 0.025
        torso.rotation.x = 0.24
        torso.rotation.z = -rideSteer * 0.32
        leftLeg.hipPivot.rotation.x = -0.35
        leftLeg.kneePivot.rotation.x = 0.58
        rightLeg.hipPivot.rotation.x = 0.28
        rightLeg.kneePivot.rotation.x = 0.42
        leftArm.shoulder.rotation.x = -0.95
        rightArm.shoulder.rotation.x = -0.95
        leftArm.shoulder.rotation.z = 0.26 - rideSteer * 0.15
        rightArm.shoulder.rotation.z = -0.26 - rideSteer * 0.15
        leftArm.elbow.rotation.x = -0.45
        rightArm.elbow.rotation.x = -0.45

        // Whip cloak & scarf violently backward at 43 m/s!
        updateCloth(cloakGeo, cloakBasePos, rideSteer * 0.45, -1.25, time * 1.8, 0.19, 1.35, 0)
        updateCloth(scarfGeo, scarfBasePos, rideSteer * 0.65, -1.45, time * 2.2, 0.26, 1.65, 2.4)
        return
      }

      // -----------------------------------------------------------
      // STANDARD GROUNDED / GLIDING / WIND-SAIL / MESA MOVEMENT
      // -----------------------------------------------------------
      let moveX = 0
      let moveZ = 0
      if (input.forward) moveZ -= 1
      if (input.backward) moveZ += 1
      if (input.left) moveX -= 1
      if (input.right) moveX += 1

      const hasInput = moveX !== 0 || moveZ !== 0
      if (hasInput) {
        const len = Math.hypot(moveX, moveZ)
        moveX /= len
        moveZ /= len
        const sinY = Math.sin(cameraYaw)
        const cosY = Math.cos(cameraYaw)
        _moveDir.set(moveX * cosY + moveZ * sinY, 0, -moveX * sinY + moveZ * cosY)
      } else {
        _moveDir.set(0, 0, 0)
      }

      const surf = landmarks.sampleSurfaceAt(position.x, position.z, dynamicState)
      isOnSafeRock = isGrounded && surf.isSafe
      landmarks.sampleSurfaceNormal(position.x, position.z, dynamicState, _slopeNormal)
      const slopeSteepness = 1.0 - _slopeNormal.y

      _downhillDir.set(_slopeNormal.x, 0, _slopeNormal.z)
      const downhillLen = _downhillDir.length()
      if (downhillLen > 0.001) _downhillDir.divideScalar(downhillLen)

      const moveAlongDownhill = hasInput ? _moveDir.dot(_downhillDir) : 0
      const isDescendingSteep =
        isGrounded && !surf.isRock && slopeSteepness > 0.052 && moveAlongDownhill > 0.32

      // Downhill dune-gliding stays quiet and exhilaratingly fast!
      isSliding = isDescendingSteep && (input.sprint || slopeSteepness > 0.095)

      let targetSpeed = 0
      if (hasInput) {
        const baseWalk = input.sprint ? 13.0 : 7.6
        const slopeMod = isSliding
          ? 1.48 + slopeSteepness * 2.4
          : 1.0 + moveAlongDownhill * slopeSteepness * 1.65
        targetSpeed = baseWalk * Math.max(0.62, Math.min(slopeMod, 1.85))
      }

      if (plantAnimTimer > 0) {
        plantAnimTimer = Math.max(0, plantAnimTimer - clampedDt)
        targetSpeed *= 0.25
      }

      const targetVx = _moveDir.x * targetSpeed
      const targetVz = _moveDir.z * targetSpeed
      const accel = isGrounded ? (hasInput ? 11.5 : 8.5) : 3.2
      const blend = 1.0 - Math.exp(-accel * clampedDt)
      velocity.x += (targetVx - velocity.x) * blend
      velocity.z += (targetVz - velocity.z) * blend

      if (isSliding) {
        velocity.x += _downhillDir.x * slopeSteepness * 26.0 * clampedDt
        velocity.z += _downhillDir.z * slopeSteepness * 26.0 * clampedDt
      }

      // Stronger draining funnel suction on open sand — must sprint/jump to break free!
      const fn = dynamicState.funnel
      if (!surf.isRock && fn.depth > 0.35 && fn.radius > 1) {
        const fdx = fn.x - position.x
        const fdz = fn.z - position.z
        const fDist = Math.hypot(fdx, fdz)
        if (fDist < fn.radius * 1.15 && fDist > 1.0) {
          const pull = (1.0 - fDist / (fn.radius * 1.15)) * fn.depth * 2.15
          velocity.x += (fdx / fDist) * pull * clampedDt
          velocity.z += (fdz / fDist) * pull * clampedDt
        }
      }

      // Jump + Crest Wind-Sail Boost!
      if (isGrounded) {
        coyoteTimer = 0.14
      } else {
        coyoteTimer = Math.max(0, coyoteTimer - clampedDt)
      }

      const horizSpeedPre = Math.hypot(velocity.x, velocity.z)
      const crestFactor = !surf.isRock ? sampleCrestFactor(position.x, position.z) : 0

      // Automatic wind-sail surge if sprinting/gliding fast right over a razor-sharp crest!
      if (
        isGrounded &&
        !surf.isRock &&
        horizSpeedPre > 11.5 &&
        crestFactor > 0.42 &&
        windSailCooldown <= 0
      ) {
        windSailTimer = 1.1
        windSailCooldown = 1.8
        const dirX = velocity.x / horizSpeedPre
        const dirZ = velocity.z / horizSpeedPre
        velocity.x += dirX * 8.5
        velocity.z += dirZ * 8.5
        velocity.y = Math.max(velocity.y, 11.2)
        isGrounded = false
        coyoteTimer = 0
        callbacks.onWindSailBoost()
        for (let i = 0; i < 18; i++) {
          particles.emitSand(
            position.x + (Math.random() - 0.5) * 0.8,
            position.y + 0.3,
            position.z + (Math.random() - 0.5) * 0.8,
            -dirX * (4 + Math.random() * 6) + (Math.random() - 0.5) * 4,
            2 + Math.random() * 4,
            -dirZ * (4 + Math.random() * 6) + (Math.random() - 0.5) * 4,
            0.35 + Math.random() * 0.25,
            0.85 + Math.random() * 0.35
          )
        }
      }

      const jumpPressed = input.jump && !jumpWasDown
      jumpWasDown = input.jump
      if (jumpPressed && coyoteTimer > 0) {
        const isCrestBoostJump =
          !surf.isRock && (isSliding || horizSpeedPre > 10.0) && crestFactor > 0.22 && windSailCooldown <= 0
        if (isCrestBoostJump) {
          // Exhilarating Sand-Boost / Wind-Sail launch off a dune crest!
          windSailTimer = 1.25
          windSailCooldown = 1.6
          const dirX = horizSpeedPre > 0.5 ? velocity.x / horizSpeedPre : Math.sin(facingYaw)
          const dirZ = horizSpeedPre > 0.5 ? velocity.z / horizSpeedPre : Math.cos(facingYaw)
          velocity.x += dirX * 9.5
          velocity.z += dirZ * 9.5
          velocity.y = 13.4
          callbacks.onWindSailBoost()
        } else {
          velocity.y = 9.6
          if (!surf.isRock) {
            seismicNoise = Math.min(1, seismicNoise + 0.16)
            emitPlayerSeismicRing(dynamicState, position.x, position.z, 0.36)
          }
        }
        isGrounded = false
        coyoteTimer = 0
        if (!surf.isRock) {
          trails.stampImpact(position.x, position.z, 0.55, 0.34)
          for (let i = 0; i < 12; i++) {
            const ang = Math.random() * Math.PI * 2
            const spd = 1.2 + Math.random() * 2.8
            particles.emitSand(
              position.x + Math.cos(ang) * 0.25,
              position.y + 0.15,
              position.z + Math.sin(ang) * 0.25,
              Math.cos(ang) * spd,
              1.6 + Math.random() * 2.2,
              Math.sin(ang) * spd,
              0.24 + Math.random() * 0.18,
              0.6 + Math.random() * 0.35
            )
          }
        }
      }

      // Lighter floaty gravity during wind-sail boost for sweeping dune-to-dune arcs!
      const gravity = windSailTimer > 0 && velocity.y < 3.0 ? 15.8 : 23.5
      velocity.y -= gravity * clampedDt
      position.x += velocity.x * clampedDt
      position.y += velocity.y * clampedDt
      position.z += velocity.z * clampedDt

      const nextSurf = landmarks.sampleSurfaceAt(position.x, position.z, dynamicState)
      const groundY = nextSurf.height
      if (position.y <= groundY + 0.05 && velocity.y <= 1.2) {
        if (!isGrounded && velocity.y < -5.0) {
          landingSquash = Math.min(0.28, -velocity.y * 0.022)
          callbacks.onFootstep(1.0, false, nextSurf.isRock)
          if (!nextSurf.isRock) {
            seismicNoise = Math.min(1, seismicNoise + Math.min(0.32, -velocity.y * 0.025))
            emitPlayerSeismicRing(dynamicState, position.x, position.z, 0.48)
            trails.stampImpact(position.x, position.z, 0.65, 0.42)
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
        }
        position.y = groundY
        velocity.y = 0
        isGrounded = true
        isOnSafeRock = nextSurf.isSafe
      } else if (position.y > groundY + 0.35) {
        isGrounded = false
        isOnSafeRock = false
      }

      landingSquash = Math.max(0, landingSquash - clampedDt * 1.8)

      // Update seismic noise budget:
      // - Safe sandstone rock & dune-gliding stay quiet!
      // - Sprinting & running on open sand builds rhythmic tremor that draws the worm.
      const horizSpeed = Math.hypot(velocity.x, velocity.z)
      if (isOnSafeRock || isSliding || !isGrounded || horizSpeed < 1.2) {
        seismicNoise = Math.max(0, seismicNoise - clampedDt * (isOnSafeRock ? 0.35 : 0.14))
      } else {
        const noiseBuild = input.sprint ? 0.145 : 0.045
        seismicNoise = Math.min(1.0, seismicNoise + clampedDt * noiseBuild)
      }

      // Smooth yaw facing velocity direction
      if (horizSpeed > 0.45) {
        const targetYaw = Math.atan2(velocity.x, velocity.z)
        let deltaYaw = targetYaw - facingYaw
        while (deltaYaw > Math.PI) deltaYaw -= Math.PI * 2
        while (deltaYaw < -Math.PI) deltaYaw += Math.PI * 2
        facingYaw += deltaYaw * (1.0 - Math.exp(-11.0 * clampedDt))
      }

      group.position.copy(position)
      group.rotation.y = facingYaw

      // Procedural stride animation + footprints + sand spray
      const speedNorm = Math.min(horizSpeed / 12.5, 1.35)
      if (isGrounded && horizSpeed > 0.35 && !isSliding) {
        stridePhase += horizSpeed * clampedDt * 1.35
        const stepHalf = Math.floor(stridePhase / Math.PI)
        if (stepHalf !== lastStepHalf) {
          lastStepHalf = stepHalf
          callbacks.onFootstep(0.35 + speedNorm * 0.55, false, nextSurf.isRock)
          const footSide = stepHalf % 2 === 0 ? 0.19 : -0.19
          const cosF = Math.cos(facingYaw)
          const sinF = Math.sin(facingYaw)
          const fx = position.x + cosF * footSide - sinF * 0.12
          const fz = position.z - sinF * footSide - cosF * 0.12

          if (!nextSurf.isRock) {
            // Stamp persistent boot print into player-centered sand trail render target!
            trails.stampFootprint(fx, fz, facingYaw, input.sprint ? 0.28 : 0.2)
            // Subtle diegetic seismic pulse ring when sprinting hard on open sand
            if (input.sprint && seismicNoise > 0.35) {
              emitPlayerSeismicRing(dynamicState, fx, fz, 0.22 + seismicNoise * 0.18)
            }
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
      }

      // Continuous dune-glide carved trench + golden sand spray!
      if (isSliding && horizSpeed > 4.0) {
        glideStampAccum += clampedDt * 22
        if (glideStampAccum >= 1) {
          glideStampAccum = 0
          trails.stampGlide(position.x, position.z, 0.62, 0.32)
        }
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
          callbacks.onFootstep(0.55, true, false)
        }
      }

      const plantCrouch =
        plantAnimTimer > 0
          ? Math.sin((plantAnimTimer / 0.65) * Math.PI) * 0.36
          : 0

      if (!isGrounded) {
        hips.position.y = 0.94
        torso.rotation.x = windSailTimer > 0 ? 0.32 : 0.18
        torso.rotation.z = 0
        leftLeg.hipPivot.rotation.x = -0.55
        leftLeg.kneePivot.rotation.x = 0.72
        rightLeg.hipPivot.rotation.x = 0.35
        rightLeg.kneePivot.rotation.x = 0.45
        leftArm.shoulder.rotation.x = windSailTimer > 0 ? -0.35 : -0.65
        rightArm.shoulder.rotation.x = windSailTimer > 0 ? -0.35 : -0.45
        leftArm.shoulder.rotation.z = windSailTimer > 0 ? 0.75 : 0.15
        rightArm.shoulder.rotation.z = windSailTimer > 0 ? -0.75 : -0.15
        leftArm.elbow.rotation.x = -0.35
        rightArm.elbow.rotation.x = -0.35
      } else if (isSliding) {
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
      } else {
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
        leftArm.elbow.rotation.x =
          -0.25 - Math.max(0, s) * 0.45 * Math.min(speedNorm, 1.0)
        rightArm.elbow.rotation.x =
          -0.25 - Math.max(0, -s) * 0.45 * Math.min(speedNorm, 1.0)
      }

      // Wind-whipped cloak & scarf (amplified during wind-sail boost & haboob storms!)
      const stormBoost = 1.0 + haboobIntensity * 1.45 + (windSailTimer > 0 ? 0.8 : 0)
      const relWindX = _worldWind3.x * 5.2 * stormBoost - velocity.x * 0.65
      const relWindZ = _worldWind3.z * 5.2 * stormBoost - velocity.z * 0.65
      const cosY = Math.cos(-facingYaw)
      const sinY = Math.sin(-facingYaw)
      _localWind.set(
        relWindX * cosY - relWindZ * sinY,
        0,
        relWindX * sinY + relWindZ * cosY
      )
      const windMag = Math.min(_localWind.length() / 7.5, 1.9)
      const lwX = (_localWind.x / 7.5) * 0.52
      const lwZ = Math.min((_localWind.z / 7.5) * 0.52, -0.12)

      updateCloth(
        cloakGeo,
        cloakBasePos,
        lwX,
        lwZ,
        time,
        0.095 * (0.75 + windMag * 0.5),
        0.85,
        0
      )
      updateCloth(
        scarfGeo,
        scarfBasePos,
        lwX * 1.55,
        lwZ * 1.65,
        time * 1.28,
        0.16 * (0.8 + windMag * 0.65),
        1.15,
        2.4
      )
    },

    dispose() {
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose()
        }
      })
      suitMat.dispose()
      trimMat.dispose()
      cloakMat.dispose()
      scarfMat.dispose()
      brassMat.dispose()
      visorMat.dispose()
    },
  }
}
