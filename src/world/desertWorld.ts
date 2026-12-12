import * as THREE from 'three'
import { createDesertSoundEngine } from '../audio/soundEngine'
import { createSandPump, type PumpStatus } from '../entities/sandPump'
import { createSandWorm, type WormMountPose, type WormPhase } from '../entities/sandWorm'
import { createPlayerCharacter, type PlayerInput } from '../player/character'
import { createThirdPersonCamera } from '../player/thirdPersonCamera'
import { RIDE_TUNING, SUN_DIR, WORLD_COLORS } from './constants'
import { createDesertMotionSystem } from './desertMotion'
import { createDesertTerrain } from './desertTerrain'
import { computeRelativeBearingRad, createDynamicTerrainState, sampleDuneHeight } from './duneMath'
import { createSandParticlePool } from './particleSystem'
import { createSkyAtmosphere } from './skyAtmosphere'

/** What the primary action (E key / action button) does right now. */
export type PrimaryActionKind =
  | 'vault' // riding: let go and vault off
  | 'mount' // beside a stunned worm: hook on
  | 'retrieve_pump'
  | 'relocate_pump'
  | 'plant_pump'
  | 'locked' // pump is thumping but the worm is above ground

export interface PrimaryAction {
  kind: PrimaryActionKind
  label: string
  key: string
}

export interface HudSnapshot {
  wormPhase: WormPhase
  wormDistance: number
  wormBearingDeg: number // relative to camera look (-180..180, positive = right)
  tremorIntensity: number
  pumpStatus: PumpStatus
  action: PrimaryAction
  stunRemaining: number
  rideEnergy: number
  banner: string | null
  isSliding: boolean
  isPointerLocked: boolean
  isMuted: boolean
  breachCount: number
  rideCount: number
}

export interface DesertWorldController {
  startExperience: () => void
  performPrimaryAction: () => void
  toggleMute: () => void
  focusWormNow: () => void
  setVirtualInput: (partial: Partial<PlayerInput>) => void
  addTouchLook: (dx: number, dy: number) => void
  dispose: () => void
}

const PUMP_RETRIEVE_RANGE = 6.0
const PUMP_PLANT_OFFSET = 2.2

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

  // Dusty blue sky above, warm sand bounce below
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

  player.position.set(0, sampleDuneHeight(0, 0), 0)

  // -----------------------------------------------------------------
  // GAME STATE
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
  let rideCount = 0
  let banner: string | null = null
  let bannerTimer = 0

  const showBanner = (text: string, seconds = 3.5) => {
    banner = text
    bannerTimer = seconds
  }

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

  // -----------------------------------------------------------------
  // PRIMARY ACTION (single source of truth for both the E key and the HUD button)
  // -----------------------------------------------------------------
  const resolvePrimaryAction = (): PrimaryAction => {
    const tele = sandWorm.telemetry
    if (tele.phase === 'ridden') return { kind: 'vault', label: 'Vault off', key: 'SPACE' }
    if (tele.canMount) return { kind: 'mount', label: 'Hook on', key: 'E' }
    if (sandPump.status === 'active') {
      if (tele.isAboveGround) return { kind: 'locked', label: 'Pump thumping', key: '' }
      const dist = Math.round(player.position.distanceTo(sandPump.position))
      return dist < PUMP_RETRIEVE_RANGE
        ? { kind: 'retrieve_pump', label: `Retrieve pump (${dist}m)`, key: 'E' }
        : { kind: 'relocate_pump', label: `Move pump here (${dist}m)`, key: 'E' }
    }
    if (sandPump.status === 'buried') return { kind: 'plant_pump', label: 'Pump buried · Plant new', key: 'E' }
    return { kind: 'plant_pump', label: 'Plant sand pump', key: 'E' }
  }

  const plantPumpInFront = () => {
    sandPump.deployAt(
      player.position.x + Math.sin(player.facingYaw) * PUMP_PLANT_OFFSET,
      player.position.z + Math.cos(player.facingYaw) * PUMP_PLANT_OFFSET,
      dynamicState
    )
    player.setHolsterPumpVisible(false)
    player.triggerPlantAnimation()
    sound.playPumpPlant()
  }

  const launchFromWorm = (forwardScale: number, sideways: number) => {
    const pose = _mountPose
    sandWorm.getMountPose(pose)
    sandWorm.dismount()
    // The player keeps the worm's velocity next frame; add a vault on top of it
    player.applyImpulse(
      pose.forward.x * RIDE_TUNING.vaultForward * forwardScale - pose.forward.z * sideways,
      RIDE_TUNING.vaultUp,
      pose.forward.z * RIDE_TUNING.vaultForward * forwardScale + pose.forward.x * sideways
    )
    sound.playVault()
  }

  const performPrimaryAction = () => {
    sound.unlock()
    const action = resolvePrimaryAction()
    switch (action.kind) {
      case 'vault':
        launchFromWorm(1, 0)
        camController.addTrauma(0.3)
        showBanner('Vaulted off', 2.2)
        break
      case 'mount':
        if (sandWorm.mount()) {
          rideCount++
          camController.addTrauma(0.5)
          sound.playHookLatch()
          showBanner('Hooked on — steer A / D · spur W · rein S', 4.5)
        }
        break
      case 'retrieve_pump':
        sandPump.retrieve()
        player.setHolsterPumpVisible(true)
        sound.playPumpPlant()
        break
      case 'relocate_pump':
      case 'plant_pump':
        plantPumpInFront()
        break
      case 'locked':
        break
    }
  }

  // -----------------------------------------------------------------
  // INPUT
  // -----------------------------------------------------------------
  const setMoveKey = (code: string, down: boolean): boolean => {
    switch (code) {
      case 'KeyW':
      case 'ArrowUp':
        input.forward = down
        return true
      case 'KeyS':
      case 'ArrowDown':
        input.backward = down
        return true
      case 'KeyA':
      case 'ArrowLeft':
        input.left = down
        return true
      case 'KeyD':
      case 'ArrowRight':
        input.right = down
        return true
      case 'ShiftLeft':
      case 'ShiftRight':
        input.sprint = down
        return true
    }
    return false
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (!experienceStarted) return
    if (setMoveKey(e.code, true)) return
    switch (e.code) {
      case 'Space':
        e.preventDefault()
        if (sandWorm.telemetry.phase === 'ridden') {
          if (!e.repeat) performPrimaryAction()
        } else {
          input.jump = true
        }
        break
      case 'KeyE':
        // E never dismounts, so a double-tap while hooking on can't throw you off
        if (!e.repeat && sandWorm.telemetry.phase !== 'ridden') performPrimaryAction()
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
    if (setMoveKey(e.code, false)) return
    if (e.code === 'Space') input.jump = false
    if (e.code === 'KeyF') focusWormHeld = false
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
  // SIMULATION & RENDER LOOP
  // -----------------------------------------------------------------
  const timer = new THREE.Timer()
  timer.connect(document)
  let elapsed = 0
  let hudAccum = 0
  let animFrameId = 0

  const _sunTargetPos = new THREE.Vector3()
  const _sunRight = new THREE.Vector3()
  const _sunUp = new THREE.Vector3()
  const _worldUp = new THREE.Vector3(0, 1, 0)
  const _focusPoint = new THREE.Vector3()
  const _mountPose: WormMountPose = {
    position: new THREE.Vector3(),
    forward: new THREE.Vector3(0, 0, 1),
    velocity: new THREE.Vector3(),
  }

  // Light-space basis is constant because the sun never moves
  _sunRight.crossVectors(_worldUp, SUN_DIR).normalize()
  _sunUp.crossVectors(SUN_DIR, _sunRight).normalize()
  const SHADOW_TEXEL = (SHADOW_SPAN * 2) / SHADOW_MAP_SIZE

  const wormCallbacks = {
    onBreachErupt: (pos: THREE.Vector3) => {
      breachCount++
      const dist = player.position.distanceTo(pos)
      camController.addTrauma(Math.max(0.45, Math.min(1.0, 1.4 / (1.0 + dist * 0.008))))
      sound.playBreachErupt(dist)
      // Nudge the camera toward the breach in case the player was looking elsewhere
      focusWormPulse = 0.85
    },
    onBreachSlam: (pos: THREE.Vector3) => {
      const dist = player.position.distanceTo(pos)
      camController.addTrauma(Math.max(0.55, Math.min(1.0, 1.6 / (1.0 + dist * 0.007))))
      sound.playBreachSlam(dist)
    },
    onBuryPump: () => {
      sandPump.bury()
      player.setHolsterPumpVisible(true)
    },
    onStunned: () => {
      focusWormPulse = 1.2
      showBanner("It's stunned — climb its flank before it dives", 4.5)
    },
    onMawThrow: (dirX: number, dirZ: number) => {
      player.applyImpulse(dirX * 26, 13, dirZ * 26)
      camController.addTrauma(1.0)
      sound.playBreachSlam(10)
      showBanner('The maw threw you — it dove', 3.5)
    },
    onRideExhausted: () => {
      // The worm is going under with the player on it: thrown clear sideways
      launchFromWorm(0.4, (Math.random() < 0.5 ? -1 : 1) * 14)
      camController.addTrauma(0.7)
      showBanner('Thrown clear as it dove', 3.0)
    },
  }

  const tick = (timestamp: number) => {
    animFrameId = requestAnimationFrame(tick)
    timer.update(timestamp)
    const dt = Math.min(timer.getDelta(), 0.05)
    elapsed += dt

    if (bannerTimer > 0) {
      bannerTimer -= dt
      if (bannerTimer <= 0) banner = null
    }

    // 1. Worm first, so a rider is placed on this frame's body without lag
    sandWorm.update(dt, elapsed, {
      playerPos: player.position,
      pumpPos: sandPump.status === 'active' ? sandPump.position : null,
      steer: (input.right ? 1 : 0) - (input.left ? 1 : 0),
      throttle: input.forward ? 1 : input.backward ? -1 : 0,
      dynamicState,
      particles,
      callbacks: wormCallbacks,
    })
    const tele = sandWorm.telemetry
    const riding = tele.phase === 'ridden'
    if (riding) sandWorm.getMountPose(_mountPose)

    // 2. Player
    player.update(
      dt,
      elapsed,
      input,
      camController.yaw,
      dynamicState,
      particles,
      (intensity, isSlide) => sound.playFootstep(intensity, isSlide),
      riding ? _mountPose : null
    )

    // 3. Pump
    sandPump.update(dt, elapsed, dynamicState, particles, (pumpPos, strength) => {
      const dist = player.position.distanceTo(pumpPos)
      camController.addTrauma(Math.max(0.03, Math.min(0.42, (1.0 / (1.0 + dist * 0.032)) * 0.42 * strength)))
      sound.playPumpThump(dist)
    })

    // 4. Camera: tremor, worm focus assist, orbit
    camController.setContinuousTremor(tele.tremorIntensity)
    if (!experienceStarted) {
      // Slow cinematic orbit on the title screen
      camController.addLookDelta(dt * 12.0, 0)
    } else if (!riding && (focusWormHeld || focusWormPulse > 0)) {
      focusWormPulse = Math.max(0, focusWormPulse - dt)
      _focusPoint.copy(tele.headPos)
      if (!tele.isAboveGround) {
        _focusPoint.y = sampleDuneHeight(_focusPoint.x, _focusPoint.z, dynamicState) + 6
      }
      camController.focusWorldPoint(_focusPoint, focusWormHeld ? 5.2 : 2.1, dt)
    }

    camController.update(
      dt,
      elapsed,
      camera,
      player.position,
      player.speed,
      tele.breachDrama,
      dynamicState,
      riding ? _mountPose.forward : null
    )

    // 5. Sun shadow frustum follows the action, snapped to whole shadow-map texels
    // so shadow edges don't shimmer as the player moves.
    const focusX = tele.isAboveGround && !riding
      ? THREE.MathUtils.lerp(player.position.x, tele.headPos.x, 0.45)
      : player.position.x
    const focusZ = tele.isAboveGround && !riding
      ? THREE.MathUtils.lerp(player.position.z, tele.headPos.z, 0.45)
      : player.position.z
    _sunTargetPos.set(focusX, sampleDuneHeight(focusX, focusZ, dynamicState), focusZ)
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
    // Breach dust dims the sun
    sunLight.intensity = 3.4 * (1.0 - tele.dustOcclude * 0.48)

    // 6. Terrain, sky, ambient motion, particles
    sky.update(camera.position, elapsed, tele.dustOcclude)
    terrain.update(player.position, elapsed, dynamicState, tele.dustOcclude)
    motion.update(camera.position, player.position, elapsed, dt, dynamicState, tele.dustOcclude)
    particles.update(dt, tele.dustOcclude)

    // 7. Audio
    sound.updateContinuous(elapsed, player.position.y, tele.tremorIntensity, tele.breachDrama, player.isSliding)

    renderer.render(scene, camera)

    // 8. HUD snapshot (~15 Hz)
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
        action: resolvePrimaryAction(),
        stunRemaining: tele.stunRemaining,
        rideEnergy: tele.rideEnergy,
        banner,
        isSliding: player.isSliding,
        isPointerLocked,
        isMuted: sound.isMuted(),
        breachCount,
        rideCount,
      })
    }
  }

  animFrameId = requestAnimationFrame(tick)

  return {
    startExperience() {
      experienceStarted = true
      sound.unlock()
    },
    performPrimaryAction,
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
      timer.dispose()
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
