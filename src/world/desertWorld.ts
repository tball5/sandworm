import * as THREE from 'three'
import { createDesertSoundEngine } from '../audio/soundEngine'
import { createSandPump, type PumpStatus } from '../entities/sandPump'
import { createSandWorm, type WormPhase } from '../entities/sandWorm'
import { createPlayerCharacter, type PlayerInput } from '../player/character'
import { createThirdPersonCamera } from '../player/thirdPersonCamera'
import { SUN_DIR, WORLD_COLORS } from './constants'
import { createDesertMotionSystem } from './desertMotion'
import { createDesertTerrain } from './desertTerrain'
import {
  computeRelativeBearingRad,
  createDynamicTerrainState,
  sampleDuneHeight,
} from './duneMath'
import { createSandParticlePool } from './particleSystem'
import { createSkyAtmosphere } from './skyAtmosphere'

export interface HudSnapshot {
  wormPhase: WormPhase
  wormDistance: number
  wormBearingDeg: number // relative to camera look (-180..180, positive = right)
  tremorIntensity: number
  pumpStatus: PumpStatus
  pumpDistance: number
  isSliding: boolean
  isPointerLocked: boolean
  isMuted: boolean
  breachCount: number
}

export interface DesertWorldController {
  startExperience: () => void
  deployOrTogglePump: () => void
  toggleMute: () => void
  focusWormNow: () => void
  setVirtualInput: (partial: Partial<PlayerInput>) => void
  addTouchLook: (dx: number, dy: number) => void
  dispose: () => void
}

export function createDesertWorld(
  container: HTMLElement,
  onHudUpdate: (snapshot: HudSnapshot) => void
): DesertWorldController {
  // -----------------------------------------------------------------
  // RENDERER, SCENE & LIGHTING
  // -----------------------------------------------------------------
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance',
  })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.setSize(container.clientWidth, container.clientHeight)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.08
  renderer.outputColorSpace = THREE.SRGBColorSpace
  container.appendChild(renderer.domElement)

  const scene = new THREE.Scene()
  scene.background = WORLD_COLORS.skyHorizon.clone()

  const camera = new THREE.PerspectiveCamera(
    58,
    container.clientWidth / Math.max(container.clientHeight, 1),
    0.35,
    3600
  )

  // Blazing desert sun DirectionalLight casting razor-sharp shadows across player, pump & colossal worm!
  const SHADOW_MAP_SIZE = 2048
  const SHADOW_SPAN = 135
  const sunLight = new THREE.DirectionalLight('#fff0d2', 3.4)
  sunLight.castShadow = true
  sunLight.shadow.mapSize.set(SHADOW_MAP_SIZE, SHADOW_MAP_SIZE)
  sunLight.shadow.camera.near = 10
  sunLight.shadow.camera.far = 520
  sunLight.shadow.camera.left = -SHADOW_SPAN
  sunLight.shadow.camera.right = SHADOW_SPAN
  sunLight.shadow.camera.top = SHADOW_SPAN
  sunLight.shadow.camera.bottom = -SHADOW_SPAN
  sunLight.shadow.bias = -0.0005
  sunLight.shadow.normalBias = 0.08
  scene.add(sunLight)
  scene.add(sunLight.target)

  // Dusty pale-blue sky above, warm golden sand bounce light below
  const hemiLight = new THREE.HemisphereLight('#8cb6df', '#d9934c', 1.15)
  scene.add(hemiLight)

  // -----------------------------------------------------------------
  // WORLD SUBSYSTEMS
  // -----------------------------------------------------------------
  const dynamicState = createDynamicTerrainState()
  const sky = createSkyAtmosphere()
  const terrain = createDesertTerrain()
  const motion = createDesertMotionSystem()
  const particles = createSandParticlePool()
  const player = createPlayerCharacter()
  const camController = createThirdPersonCamera()
  const sandPump = createSandPump()
  const sandWorm = createSandWorm()
  const sound = createDesertSoundEngine()

  scene.add(sky.mesh)
  scene.add(terrain.mesh)
  scene.add(motion.group)
  scene.add(particles.group)
  scene.add(player.group)
  scene.add(sandPump.group)
  scene.add(sandWorm.group)

  // Place player initially atop a scenic windward dune overlooking the open vista
  player.position.set(0, sampleDuneHeight(0, 0), 0)

  // -----------------------------------------------------------------
  // INPUT HANDLING (KEYBOARD + POINTER LOCK + CLICK-DRAG ORBIT + ZOOM)
  // -----------------------------------------------------------------
  const input: PlayerInput = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    sprint: false,
    jump: false,
  }

  let experienceStarted = false
  let isPointerLocked = false
  let isDragging = false
  let lastPointerX = 0
  let lastPointerY = 0
  let focusWormHeld = false
  let focusWormPulse = 0
  let breachCount = 0

  // Release every held key when focus is lost, otherwise the player keeps walking
  // after alt-tab because the keyup never arrives.
  const clearInputs = () => {
    input.forward = false
    input.backward = false
    input.left = false
    input.right = false
    input.sprint = false
    input.jump = false
    focusWormHeld = false
    isDragging = false
  }

  const deployOrTogglePump = () => {
    sound.unlock()
    if (sandPump.status === 'active') {
      // Allow retrieving only if the worm isn't actively breaching right on top of it
      const dist = player.position.distanceTo(sandPump.position)
      if (dist < 6.0 && !sandWorm.telemetry.isAboveGround) {
        sandPump.retrieve()
        player.setHolsterPumpVisible(true)
        sound.playPumpPlant()
        return
      }
      // If far away or player wants to relocate, redeploy right in front of the player!
      if (!sandWorm.telemetry.isAboveGround) {
        const plantX = player.position.x + Math.sin(player.facingYaw) * 2.2
        const plantZ = player.position.z + Math.cos(player.facingYaw) * 2.2
        sandPump.deployAt(plantX, plantZ, dynamicState)
        player.setHolsterPumpVisible(false)
        player.triggerPlantAnimation()
        sound.playPumpPlant()
      }
      return
    }

    // Deploy new sand pump directly in front of explorer (even after previous pump was buried!)
    const plantX = player.position.x + Math.sin(player.facingYaw) * 2.2
    const plantZ = player.position.z + Math.cos(player.facingYaw) * 2.2
    sandPump.deployAt(plantX, plantZ, dynamicState)
    player.setHolsterPumpVisible(false)
    player.triggerPlantAnimation()
    sound.playPumpPlant()
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (!experienceStarted) return
    switch (e.code) {
      case 'KeyW':
      case 'ArrowUp':
        input.forward = true
        break
      case 'KeyS':
      case 'ArrowDown':
        input.backward = true
        break
      case 'KeyA':
      case 'ArrowLeft':
        input.left = true
        break
      case 'KeyD':
      case 'ArrowRight':
        input.right = true
        break
      case 'ShiftLeft':
      case 'ShiftRight':
        input.sprint = true
        break
      case 'Space':
        input.jump = true
        e.preventDefault()
        break
      case 'KeyE':
        if (!e.repeat) deployOrTogglePump()
        break
      case 'KeyF':
        focusWormHeld = true
        break
      case 'KeyM':
        if (!e.repeat) sound.setMuted(!sound.isMuted())
        break
    }
  }

  const onKeyUp = (e: KeyboardEvent) => {
    switch (e.code) {
      case 'KeyW':
      case 'ArrowUp':
        input.forward = false
        break
      case 'KeyS':
      case 'ArrowDown':
        input.backward = false
        break
      case 'KeyA':
      case 'ArrowLeft':
        input.left = false
        break
      case 'KeyD':
      case 'ArrowRight':
        input.right = false
        break
      case 'ShiftLeft':
      case 'ShiftRight':
        input.sprint = false
        break
      case 'Space':
        input.jump = false
        break
      case 'KeyF':
        focusWormHeld = false
        break
    }
  }

  const onMouseDown = (e: MouseEvent) => {
    if (!experienceStarted) return
    if (e.target !== renderer.domElement) return
    sound.unlock()
    if (e.button === 0 || e.button === 2) {
      isDragging = true
      lastPointerX = e.clientX
      lastPointerY = e.clientY
    }
  }

  const onMouseUp = () => {
    isDragging = false
  }

  const onMouseMove = (e: MouseEvent) => {
    if (!experienceStarted) return
    if (isPointerLocked) {
      camController.addLookDelta(e.movementX, e.movementY)
    } else if (isDragging) {
      const dx = e.clientX - lastPointerX
      const dy = e.clientY - lastPointerY
      lastPointerX = e.clientX
      lastPointerY = e.clientY
      camController.addLookDelta(dx * 1.15, dy * 1.15)
    }
  }

  const onDoubleClick = (e: MouseEvent) => {
    if (!experienceStarted || e.target !== renderer.domElement) return
    if (!document.pointerLockElement && renderer.domElement.requestPointerLock) {
      renderer.domElement.requestPointerLock()
    }
  }

  const onWheel = (e: WheelEvent) => {
    if (!experienceStarted) return
    camController.addZoomDelta(e.deltaY)
  }

  const onPointerLockChange = () => {
    isPointerLocked = document.pointerLockElement === renderer.domElement
  }

  const onContextMenu = (e: MouseEvent) => {
    if (e.target === renderer.domElement) e.preventDefault()
  }

  const onBlur = () => clearInputs()
  const onVisibilityChange = () => {
    if (document.hidden) clearInputs()
  }

  const onResize = () => {
    const w = container.clientWidth
    const h = Math.max(container.clientHeight, 1)
    const pixelRatio = Math.min(window.devicePixelRatio, 2)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    renderer.setPixelRatio(pixelRatio)
    renderer.setSize(w, h)
    particles.setPixelRatio(pixelRatio)
    motion.setPixelRatio(pixelRatio)
  }

  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  window.addEventListener('mousedown', onMouseDown)
  window.addEventListener('mouseup', onMouseUp)
  window.addEventListener('mousemove', onMouseMove)
  window.addEventListener('dblclick', onDoubleClick)
  window.addEventListener('wheel', onWheel, { passive: true })
  document.addEventListener('pointerlockchange', onPointerLockChange)
  window.addEventListener('contextmenu', onContextMenu)
  window.addEventListener('blur', onBlur)
  document.addEventListener('visibilitychange', onVisibilityChange)
  window.addEventListener('resize', onResize)

  // -----------------------------------------------------------------
  // MAIN 60FPS SIMULATION & RENDER LOOP
  // -----------------------------------------------------------------
  const clock = new THREE.Clock()
  let elapsed = 0
  let hudAccum = 0
  let animFrameId = 0

  const _sunTargetPos = new THREE.Vector3()
  const _sunRight = new THREE.Vector3()
  const _sunUp = new THREE.Vector3()
  const _worldUp = new THREE.Vector3(0, 1, 0)
  const _focusPoint = new THREE.Vector3()

  // Light-space basis is constant because the sun never moves
  _sunRight.crossVectors(_worldUp, SUN_DIR).normalize()
  _sunUp.crossVectors(SUN_DIR, _sunRight).normalize()
  const SHADOW_TEXEL = (SHADOW_SPAN * 2) / SHADOW_MAP_SIZE

  const tick = () => {
    animFrameId = requestAnimationFrame(tick)
    const dt = Math.min(clock.getDelta(), 0.05)
    elapsed += dt

    // 1. Update 3rd-person character grounded dune movement
    player.update(
      dt,
      elapsed,
      input,
      camController.yaw,
      dynamicState,
      particles,
      (intensity, isSlide) => sound.playFootstep(intensity, isSlide)
    )

    // 2. Update mechanical Sand Pump (rhythmic strikes, concentric ripples, dust puffs)
    sandPump.update(dt, elapsed, dynamicState, particles, (pumpPos, strength) => {
      const dist = player.position.distanceTo(pumpPos)
      const shakeAmt = Math.max(0.03, Math.min(0.42, (1.0 / (1.0 + dist * 0.032)) * 0.42 * strength))
      camController.addTrauma(shakeAmt)
      sound.playPumpThump(dist)
    })

    // 3. Update Colossal Sand Worm (patrol, approach, draining funnel, breach & slam!)
    sandWorm.update(
      dt,
      elapsed,
      player.position,
      sandPump.status === 'active' ? sandPump.position : null,
      sandPump.status === 'active',
      dynamicState,
      particles,
      {
        onBreachErupt: (pos) => {
          breachCount++
          const dist = player.position.distanceTo(pos)
          const burst = Math.max(0.45, Math.min(1.0, 1.4 / (1.0 + dist * 0.008)))
          camController.addTrauma(burst)
          sound.playBreachErupt(dist)
          // Subtle auto-nudge toward breach if player was looking elsewhere
          focusWormPulse = 0.85
        },
        onBreachSlam: (pos) => {
          const dist = player.position.distanceTo(pos)
          const burst = Math.max(0.55, Math.min(1.0, 1.6 / (1.0 + dist * 0.007)))
          camController.addTrauma(burst)
          sound.playBreachSlam(dist)
        },
        onBuryPump: () => {
          sandPump.bury()
          player.setHolsterPumpVisible(true)
        },
      }
    )

    const tele = sandWorm.telemetry

    // 4. Camera tremor, optional worm focus assist, and smooth 3rd-person orbit
    camController.setContinuousTremor(tele.tremorIntensity)

    if (!experienceStarted) {
      // Gentle slow cinematic orbit around explorer & sunlit dunes on title screen
      camController.addLookDelta(dt * 12.0, 0)
    } else if (focusWormHeld || focusWormPulse > 0) {
      focusWormPulse = Math.max(0, focusWormPulse - dt)
      _focusPoint.copy(tele.headPos)
      if (!tele.isAboveGround) {
        _focusPoint.y = sampleDuneHeight(_focusPoint.x, _focusPoint.z, dynamicState) + 6
      }
      camController.focusWorldPoint(
        _focusPoint,
        focusWormHeld ? 5.2 : 2.1,
        dt
      )
    }

    camController.update(
      dt,
      elapsed,
      camera,
      player.position,
      player.speed,
      tele.breachDrama,
      dynamicState
    )

    // 5. Update shadow-casting sun frustum centered near player & worm action
    const focusX = tele.isAboveGround
      ? THREE.MathUtils.lerp(player.position.x, tele.headPos.x, 0.45)
      : player.position.x
    const focusZ = tele.isAboveGround
      ? THREE.MathUtils.lerp(player.position.z, tele.headPos.z, 0.45)
      : player.position.z
    const focusY = sampleDuneHeight(focusX, focusZ, dynamicState)
    // Snap the shadow frustum to whole shadow-map texels so shadow edges don't
    // shimmer as the player walks.
    _sunTargetPos.set(focusX, focusY, focusZ)
    const projR = Math.round(_sunTargetPos.dot(_sunRight) / SHADOW_TEXEL) * SHADOW_TEXEL
    const projU = Math.round(_sunTargetPos.dot(_sunUp) / SHADOW_TEXEL) * SHADOW_TEXEL
    const projD = _sunTargetPos.dot(SUN_DIR)
    _sunTargetPos
      .copy(_sunRight)
      .multiplyScalar(projR)
      .addScaledVector(_sunUp, projU)
      .addScaledVector(SUN_DIR, projD)
    sunLight.target.position.copy(_sunTargetPos)
    sunLight.target.updateMatrixWorld()
    sunLight.position.copy(_sunTargetPos).addScaledVector(SUN_DIR, 220)
    // Dim directional sunlight slightly as breach dust curtains blot out the sky
    sunLight.intensity = 3.4 * (1.0 - tele.dustOcclude * 0.48)

    // 6. Update endless desert terrain, procedural sky, continuous wind motion & particles
    sky.update(camera.position, elapsed, tele.dustOcclude)
    terrain.update(player.position, elapsed, dynamicState, tele.dustOcclude)
    motion.update(
      camera.position,
      player.position,
      elapsed,
      dt,
      dynamicState,
      tele.dustOcclude
    )
    particles.update(dt, tele.dustOcclude)

    // 7. Update reactive procedural audio soundscape
    sound.updateContinuous(
      elapsed,
      player.position.y,
      tele.tremorIntensity,
      tele.breachDrama,
      player.isSliding
    )

    renderer.render(scene, camera)

    // 8. Push throttled HUD snapshot (~15 Hz so React stays zero-overhead)
    hudAccum += dt
    if (hudAccum >= 0.065) {
      hudAccum = 0
      const relAngle = computeRelativeBearingRad(
        tele.headPos.x - player.position.x,
        tele.headPos.z - player.position.z,
        camController.yaw
      )

      onHudUpdate({
        wormPhase: tele.phase,
        wormDistance: Math.round(tele.distanceToPlayer),
        wormBearingDeg: Math.round((relAngle * 180) / Math.PI),
        tremorIntensity: tele.tremorIntensity,
        pumpStatus: sandPump.status,
        pumpDistance:
          sandPump.status === 'active'
            ? Math.round(player.position.distanceTo(sandPump.position))
            : 0,
        isSliding: player.isSliding,
        isPointerLocked,
        isMuted: sound.isMuted(),
        breachCount,
      })
    }
  }

  animFrameId = requestAnimationFrame(tick)

  return {
    startExperience() {
      experienceStarted = true
      sound.unlock()
    },
    deployOrTogglePump,
    toggleMute() {
      sound.unlock()
      sound.setMuted(!sound.isMuted())
    },
    focusWormNow() {
      focusWormPulse = 1.4
    },
    setVirtualInput(partial) {
      Object.assign(input, partial)
    },
    addTouchLook(dx, dy) {
      camController.addLookDelta(dx, dy)
    },
    dispose() {
      cancelAnimationFrame(animFrameId)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('mouseup', onMouseUp)
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('dblclick', onDoubleClick)
      window.removeEventListener('wheel', onWheel)
      document.removeEventListener('pointerlockchange', onPointerLockChange)
      window.removeEventListener('contextmenu', onContextMenu)
      window.removeEventListener('blur', onBlur)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('resize', onResize)
      sky.dispose()
      terrain.dispose()
      motion.dispose()
      particles.dispose()
      player.dispose()
      sandPump.dispose()
      sandWorm.dispose()
      sound.dispose()
      renderer.dispose()
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement)
      }
    },
  }
}
