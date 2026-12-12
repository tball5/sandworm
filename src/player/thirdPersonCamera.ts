import * as THREE from 'three'
import type { WormMountPose } from '../entities/sandWorm'
import { type DynamicTerrainState, sampleDuneHeight } from '../world/duneMath'
import type { LandmarkSystem } from '../world/landmarks'

export interface ThirdPersonCameraController {
  yaw: number
  pitch: number
  distance: number
  addLookDelta: (dx: number, dy: number) => void
  addZoomDelta: (delta: number) => void
  addTrauma: (amount: number) => void
  setContinuousTremor: (amount: number) => void
  focusWorldPoint: (target: THREE.Vector3, strength: number, dt: number) => void
  update: (
    dt: number,
    time: number,
    camera: THREE.PerspectiveCamera,
    playerPos: THREE.Vector3,
    playerSpeed: number,
    breachDrama: number,
    dynamicState: DynamicTerrainState,
    landmarks: LandmarkSystem,
    mountPose?: WormMountPose | null,
    isWindSailing?: boolean
  ) => void
}

export function createThirdPersonCamera(): ThirdPersonCameraController {
  let yaw = Math.PI * 0.15
  let pitch = 0.22
  let targetDistance = 8.4
  let currentDistance = 8.4

  const currentPivot = new THREE.Vector3(0, sampleDuneHeight(0, 0) + 1.8, 0)
  const targetPivot = new THREE.Vector3()
  const desiredCamPos = new THREE.Vector3()
  const smoothedCamPos = new THREE.Vector3()
  let initialized = false

  let trauma = 0
  let continuousTremor = 0

  return {
    get yaw() {
      return yaw
    },
    get pitch() {
      return pitch
    },
    get distance() {
      return currentDistance
    },

    addLookDelta(dx: number, dy: number) {
      const sensitivity = 0.0032
      yaw -= dx * sensitivity
      pitch = Math.max(-0.42, Math.min(1.18, pitch + dy * sensitivity))
    },

    addZoomDelta(delta: number) {
      targetDistance = Math.max(4.4, Math.min(26.0, targetDistance + delta * 0.0085))
    },

    addTrauma(amount: number) {
      trauma = Math.min(1.0, trauma + amount)
    },

    setContinuousTremor(amount: number) {
      continuousTremor = Math.max(0, Math.min(1.0, amount))
    },

    focusWorldPoint(target: THREE.Vector3, strength: number, dt: number) {
      const dx = target.x - currentPivot.x
      const dz = target.z - currentPivot.z
      const dy = target.y - currentPivot.y
      const horiz = Math.hypot(dx, dz)
      if (horiz < 1.0) return

      const desiredYaw = Math.atan2(-dx, -dz)
      const desiredPitch = Math.max(-0.38, Math.min(0.65, -Math.atan2(dy, horiz) + 0.08))

      let dYaw = desiredYaw - yaw
      while (dYaw > Math.PI) dYaw -= Math.PI * 2
      while (dYaw < -Math.PI) dYaw += Math.PI * 2

      const k = 1.0 - Math.exp(-strength * dt)
      yaw += dYaw * k
      pitch += (desiredPitch - pitch) * k
    },

    update(
      dt,
      time,
      camera,
      playerPos,
      playerSpeed,
      breachDrama,
      dynamicState,
      landmarks,
      mountPose = null,
      isWindSailing = false
    ) {
      const clampedDt = Math.min(dt, 0.05)
      const isRiding = Boolean(mountPose)

      // Gently align camera behind the worm's steering heading while riding (still allowing orbit!)
      if (mountPose) {
        const wormYaw = Math.atan2(-mountPose.forward.x, -mountPose.forward.z)
        let dYaw = wormYaw - yaw
        while (dYaw > Math.PI) dYaw -= Math.PI * 2
        while (dYaw < -Math.PI) dYaw += Math.PI * 2
        yaw += dYaw * (1.0 - Math.exp(-1.8 * clampedDt))
        pitch += (0.26 - pitch) * (1.0 - Math.exp(-2.0 * clampedDt))
      }

      targetPivot.set(
        playerPos.x,
        playerPos.y + (isRiding ? 4.4 : 1.85 + breachDrama * 0.55),
        playerPos.z
      )
      if (!initialized) {
        currentPivot.copy(targetPivot)
      } else {
        const pivotFollow = 1.0 - Math.exp(-(isRiding ? 14.0 : 10.5) * clampedDt)
        currentPivot.lerp(targetPivot, pivotFollow)
      }

      // Dynamic pull-back for worm riding, wind-sail boost, and colossal breaches
      const dynamicDist = isRiding
        ? Math.max(21.5, targetDistance + 12.5)
        : targetDistance +
          Math.min(playerSpeed * 0.14, 2.5) +
          breachDrama * 4.5 +
          (isWindSailing ? 2.4 : 0)

      currentDistance +=
        (dynamicDist - currentDistance) * (1.0 - Math.exp(-4.5 * clampedDt))

      const cosP = Math.cos(pitch)
      const sinP = Math.sin(pitch)
      const sinY = Math.sin(yaw)
      const cosY = Math.cos(yaw)

      const shoulderOffset = isRiding ? 0.0 : 0.65
      desiredCamPos.set(
        currentPivot.x + sinY * cosP * currentDistance + cosY * shoulderOffset,
        currentPivot.y + sinP * currentDistance,
        currentPivot.z + cosY * cosP * currentDistance - sinY * shoulderOffset
      )

      const camSurfaceY = landmarks.sampleSurfaceAt(
        desiredCamPos.x,
        desiredCamPos.z,
        dynamicState
      ).height
      if (desiredCamPos.y < camSurfaceY + 1.15) {
        desiredCamPos.y = camSurfaceY + 1.15
      }

      if (!initialized) {
        smoothedCamPos.copy(desiredCamPos)
        initialized = true
      } else {
        const camFollow = 1.0 - Math.exp(-13.5 * clampedDt)
        smoothedCamPos.lerp(desiredCamPos, camFollow)
        const postSurfaceY = landmarks.sampleSurfaceAt(
          smoothedCamPos.x,
          smoothedCamPos.z,
          dynamicState
        ).height
        if (smoothedCamPos.y < postSurfaceY + 0.9) {
          smoothedCamPos.y = postSurfaceY + 0.9
        }
      }

      trauma = Math.max(0, trauma - clampedDt * 0.95)
      const shakePower = Math.min(
        1.15,
        trauma * trauma + continuousTremor * (isRiding ? 0.34 : 0.42)
      )

      const shakeX =
        (Math.sin(time * 27.3) * 0.55 + Math.sin(time * 13.1 + 1.4) * 0.45) *
        shakePower *
        0.52
      const shakeY =
        (Math.cos(time * 31.7) * 0.6 + Math.sin(time * 11.4 + 0.7) * 0.4) *
        shakePower *
        0.65
      const shakeZ = Math.sin(time * 23.9 + 2.1) * shakePower * 0.35

      camera.position.set(
        smoothedCamPos.x + shakeX,
        smoothedCamPos.y + shakeY,
        smoothedCamPos.z + shakeZ
      )

      const lookAhead = isRiding ? 14.0 : 2.2
      const lookTargetX = currentPivot.x - sinY * lookAhead + shakeX * 0.5
      const lookTargetY =
        currentPivot.y + (isRiding ? 1.2 : 0.35 + breachDrama * 2.4) + shakeY * 0.55
      const lookTargetZ = currentPivot.z - cosY * lookAhead + shakeZ * 0.5
      camera.lookAt(lookTargetX, lookTargetY, lookTargetZ)

      // Wide epic FOV when riding the 200m leviathan or wind-sailing off a crest!
      const targetFov = isRiding
        ? 70.0
        : 58 +
          Math.min(playerSpeed * 0.35, 5.0) +
          breachDrama * 7.5 +
          (isWindSailing ? 5.5 : 0)
      if (Math.abs(camera.fov - targetFov) > 0.05) {
        camera.fov += (targetFov - camera.fov) * (1.0 - Math.exp(-4.5 * clampedDt))
        camera.updateProjectionMatrix()
      }
    },
  }
}
