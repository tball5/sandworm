import * as THREE from 'three'
import { CAMERA_SHAKE } from '../world/constants'
import { sampleDuneHeight } from '../world/duneMath'
import type { Ground } from '../world/outposts'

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
    ground: Ground,
    /** Worm heading while riding; the camera pulls back and swings in behind it */
    rideForward: THREE.Vector3 | null,
    /** Riding: how steeply the worm's body rises behind the rider; the camera stays above it */
    rearSlope?: number
  ) => void
}

export function createThirdPersonCamera(): ThirdPersonCameraController {
  // Start with a sweeping vista looking across the sunlit dunes and distant worm patrol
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
  let rideBlend = 0 // 0 on foot .. 1 riding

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
      targetDistance = Math.max(4.4, Math.min(24.0, targetDistance + delta * 0.0085))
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

      // Camera forward is (-sin(yaw), -sin(pitch), -cos(yaw))
      const desiredYaw = Math.atan2(-dx, -dz)
      const desiredPitch = Math.max(
        -0.38,
        Math.min(0.65, -Math.atan2(dy, horiz) + 0.08)
      )

      let dYaw = desiredYaw - yaw
      while (dYaw > Math.PI) dYaw -= Math.PI * 2
      while (dYaw < -Math.PI) dYaw += Math.PI * 2

      const k = 1.0 - Math.exp(-strength * dt)
      yaw += dYaw * k
      pitch += (desiredPitch - pitch) * k
    },

    update(dt, time, camera, playerPos, playerSpeed, breachDrama, ground, rideForward, rearSlope = 0) {
      const clampedDt = Math.min(dt, 0.05)

      // Riding: ease in behind the worm so steering stays readable. Mouse look still
      // works but drifts back over a second or so.
      rideBlend += ((rideForward ? 1 : 0) - rideBlend) * (1.0 - Math.exp(-2.5 * clampedDt))
      if (rideForward) {
        const behindYaw = Math.atan2(-rideForward.x, -rideForward.z)
        let dYaw = behindYaw - yaw
        while (dYaw > Math.PI) dYaw -= Math.PI * 2
        while (dYaw < -Math.PI) dYaw += Math.PI * 2
        yaw += dYaw * (1.0 - Math.exp(-1.8 * clampedDt))
        // High enough to look over the body behind, whatever dune it is climbing
        const clear = Math.min(0.95, Math.atan(Math.max(rearSlope, 0)) + 0.16)
        const ridePitch = Math.max(0.34, clear)
        pitch += (ridePitch - pitch) * (1.0 - Math.exp(-(pitch < clear ? 4 : 1.2) * clampedDt))
      }

      // Smoothly track character with a subtle cinematic over-the-shoulder vertical lift
      targetPivot.set(
        playerPos.x,
        playerPos.y + 1.85 + breachDrama * 0.55 + rideBlend * 2.5,
        playerPos.z
      )
      if (!initialized) {
        currentPivot.copy(targetPivot)
      } else {
        const pivotFollow = 1.0 - Math.exp(-10.5 * clampedDt)
        currentPivot.lerp(targetPivot, pivotFollow)
      }

      // Slightly pull camera back during high-speed sand glide or colossal breach
      const dynamicDist =
        targetDistance +
        Math.min(playerSpeed * 0.14, 2.2) +
        breachDrama * 4.5 +
        rideBlend * 5.0
      currentDistance +=
        (dynamicDist - currentDistance) * (1.0 - Math.exp(-5.0 * clampedDt))

      // Spherical orbit coordinates
      const cosP = Math.cos(pitch)
      const sinP = Math.sin(pitch)
      const sinY = Math.sin(yaw)
      const cosY = Math.cos(yaw)

      // Subtle right-shoulder offset so the desert vista ahead stays clear
      const shoulderOffset = 0.65
      desiredCamPos.set(
        currentPivot.x + sinY * cosP * currentDistance + cosY * shoulderOffset,
        currentPivot.y + sinP * currentDistance,
        currentPivot.z + cosY * cosP * currentDistance - sinY * shoulderOffset
      )

      // Prevent camera from clipping below the undulating dune sand
      const camGroundY = ground.height(desiredCamPos.x, desiredCamPos.z)
      const minCamY = camGroundY + 1.05
      if (desiredCamPos.y < minCamY) {
        desiredCamPos.y = minCamY
      }

      if (!initialized) {
        smoothedCamPos.copy(desiredCamPos)
        initialized = true
      } else {
        const camFollow = 1.0 - Math.exp(-13.5 * clampedDt)
        smoothedCamPos.lerp(desiredCamPos, camFollow)
        // Re-clamp after lerp so fast downhill drops never poke through crests
        const postGroundY = ground.height(smoothedCamPos.x, smoothedCamPos.z)
        if (smoothedCamPos.y < postGroundY + 0.85) {
          smoothedCamPos.y = postGroundY + 0.85
        }
      }

      // Decay burst trauma smoothly
      trauma = Math.max(0, trauma - clampedDt * 0.95)
      const shakePower =
        Math.min(1.15, trauma * trauma + continuousTremor * 0.42) * CAMERA_SHAKE

      // Weighty low-frequency seismic rumble + sharp impact shudder
      const shakeX =
        (Math.sin(time * 27.3) * 0.55 + Math.sin(time * 13.1 + 1.4) * 0.45) *
        shakePower *
        0.52
      const shakeY =
        (Math.cos(time * 31.7) * 0.6 + Math.sin(time * 11.4 + 0.7) * 0.4) *
        shakePower *
        0.65
      const shakeZ =
        Math.sin(time * 23.9 + 2.1) * shakePower * 0.35

      camera.position.set(
        smoothedCamPos.x + shakeX,
        smoothedCamPos.y + shakeY,
        smoothedCamPos.z + shakeZ
      )

      // Look slightly ahead of the explorer with matching seismic look tremor
      const lookTargetX =
        currentPivot.x - sinY * 2.2 + shakeX * 0.5
      const lookTargetY =
        currentPivot.y + 0.35 + breachDrama * 2.4 + shakeY * 0.55
      const lookTargetZ =
        currentPivot.z - cosY * 2.2 + shakeZ * 0.5
      camera.lookAt(lookTargetX, lookTargetY, lookTargetZ)

      // Subtle dynamic FOV widens slightly during sprinting or worm breach for scale
      const targetFov = 58 + Math.min(playerSpeed * 0.35, 5.0) + breachDrama * 7.5
      if (Math.abs(camera.fov - targetFov) > 0.05) {
        camera.fov += (targetFov - camera.fov) * (1.0 - Math.exp(-4.5 * clampedDt))
        camera.updateProjectionMatrix()
      }
    },
  }
}
