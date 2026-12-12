import * as THREE from 'three'
import { createDesertSoundEngine } from '../audio/soundEngine'
import { createSandPump, type PumpStatus } from '../entities/sandPump'
import {
  createSandWorm,
  type WormMountPose,
  type WormPhase,
} from '../entities/sandWorm'
import { createPlayerCharacter, type PlayerInput } from '../player/character'
import { createThirdPersonCamera } from '../player/thirdPersonCamera'
import { createDesertMotionSystem } from './desertMotion'
import { createDesertTerrain } from './desertTerrain'
import {
  computeRelativeBearingRad,
  createDynamicTerrainState,
} from './duneMath'
import {
  createEnvironmentCycle,
  type TimePhaseName,
} from './environmentCycle'
import { createLandmarkSystem } from './landmarks'
import { createSandParticlePool } from './particleSystem'
import { createSandTrailSystem } from './sandTrails'
import { createSkyAtmosphere } from './skyAtmosphere'

export type ContextActionKind =
  | 'mount_worm'
  | 'riding_worm'
  | 'awaken_monolith'
  | 'retrieve_pump'
  | 'relocate_pump'
  | 'plant_pump'
  | 'safe_rock_no_pump'

export interface HudSnapshot {
  wormPhase: WormPhase
  wormDistance: number
  wormBearingDeg: number // relative to camera look (-180..180, positive = RIGHT)
  tremorIntensity: number
  playerNoise: number // 0..1 seismic footprint meter
  pumpStatus: PumpStatus
  pumpDistance: number
  pumpBearingDeg: number
  monolithBearingDeg: number | null
  monolithDistance: number | null
  monolithName: string | null
  awakenedMonoliths: number
  totalMonoliths: number
  timePhase: TimePhaseName
  haboobIntensity: number
  cameraHeadingDeg: number // 0..360 compass heading for cardinal ticks
  isSliding: boolean
  isWindSailing: boolean
  isOnSafeRock: boolean
  isRidingWorm: boolean
  canMountWorm: boolean
  contextAction: ContextActionKind
  contextLabel: string
  swallowFlash: number // 0..1 brief sand-engulfing fade on respawn
  eventBanner: string | null
  isPointerLocked: boolean
  isMuted: boolean
  volume: number // 0..1
  breachCount: number
}

export interface DesertWorldController {
  startExperience: () => void
  performPrimaryAction: () => void
  dismountWorm: () => void
  toggleMute: () => void
  setVolume: (volume: number) => void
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
  const initialPixelRatio = Math.min(window.devicePixelRatio, 2)
  renderer.setPixelRatio(initialPixelRatio)
  renderer.setSize(container.clientWidth, container.clientHeight)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.08
  renderer.outputColorSpace = THREE.SRGBColorSpace
  container.appendChild(renderer.domElement)

  const scene = new THREE.Scene()
  scene.background = new THREE.Color('#e6b97d')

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

  const hemiLight = new THREE.HemisphereLight('#8cb6df', '#d9934c', 1.15)
  scene.add(hemiLight)

  // -----------------------------------------------------------------
  // WORLD SUBSYSTEMS
  // -----------------------------------------------------------------
  const dynamicState = createDynamicTerrainState()
  const envCycle = createEnvironmentCycle()
  const sky = createSkyAtmosphere()
  const terrain = createDesertTerrain()
  const landmarks = createLandmarkSystem()
  const trails = createSandTrailSystem()
  const motion = createDesertMotionSystem()
  const particles = createSandParticlePool()
  const player = createPlayerCharacter()
  const camController = createThirdPersonCamera()
  const sandPump = createSandPump()
  const sandWorm = createSandWorm()
  const sound = createDesertSoundEngine()

  scene.add(sky.mesh)
  scene.add(terrain.mesh)
  scene.add(landmarks.group)
  scene.add(motion.group)
  scene.add(particles.group)
  scene.add(player.group)
  scene.add(sandPump.group)
  scene.add(sandWorm.group)

  const startSurf = landmarks.sampleSurfaceAt(0, 0, dynamicState)
  player.position.set(0, startSurf.height, 0)

  // -----------------------------------------------------------------
  // INPUT HANDLING (KEYBOARD + POINTER LOCK + DRAG ORBIT + BLUR CLEAR)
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
  let swallowFlash = 0
  let eventBanner: string | null = null
  let eventBannerTimer = 0

  const showBanner = (text: string, duration = 3.6) => {
    eventBanner = text
    eventBannerTimer = duration
  }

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

  const dismountWorm = () => {
    if (!sandWorm.telemetry.isRidden) return
    const pose = sandWorm.dismountWorm()
    // Launch the worm-rider skyward with epic forward momentum onto tall mesas & citadels!
    player.applyImpulse(
      pose.forward.x * 32.0,
      23.5,
      pose.forward.z * 32.0
    )
    camController.addTrauma(0.32)
    sound.playWindSailBoost()
    showBanner('VAULTED FROM THE LEVIATHAN', 2.6)
  }

  const performPrimaryAction = () => {
    sound.unlock()

    // 1. If riding, E or Space can dismount (keep E safe from accidental dismount; Space vaults!)
    if (sandWorm.telemetry.isRidden) {
      return
    }

    // 2. Drive MAKER-HOOKS to mount a skimming sand worm!
    if (sandWorm.telemetry.canMount) {
      if (sandWorm.mountWorm()) {
        camController.addTrauma(0.52)
        sound.playHookLatch()
        showBanner('MAKER-HOOKS SET — STEER WITH A / D · VAULT WITH SPACE', 4.2)
      }
      return
    }

    // 3. Awaken a Horizon Monolith Shrine if standing at its altar!
    const nearMonolith = landmarks.getInteractableMonolith(
      player.position.x,
      player.position.z
    )
    if (nearMonolith) {
      const awakened = landmarks.awakenMonolith(nearMonolith.id)
      if (awakened) {
        const count = landmarks.getAwakenedCount()
        envCycle.advancePhaseOnAwakening(count)
        sound.playMonolithAwaken()
        camController.addTrauma(0.45)

        // Radiant ascending sand & light burst
        for (let i = 0; i < 65; i++) {
          const ang = (i / 65) * Math.PI * 2
          const rad = 2.0 + Math.random() * 6.5
          particles.emitSand(
            awakened.x + Math.cos(ang) * rad,
            awakened.altarY + 0.5,
            awakened.z + Math.sin(ang) * rad,
            Math.cos(ang) * 4.5,
            12 + Math.random() * 18,
            Math.sin(ang) * 4.5,
            0.55 + Math.random() * 0.45,
            1.9 + Math.random() * 0.8,
            0.15
          )
        }

        if (count >= landmarks.monoliths.length) {
          showBanner('ALL FIVE MONOLITHS AWAKENED — THE PILGRIMAGE IS COMPLETE', 6.5)
        } else {
          showBanner(`${awakened.name} AWAKENED (${count}/${landmarks.monoliths.length})`, 4.6)
        }
      }
      return
    }

    // 4. Plant / Retrieve / Relocate Sand Pump (must be planted on open sand, not solid rock!)
    const plantX = player.position.x + Math.sin(player.facingYaw) * 2.2
    const plantZ = player.position.z + Math.cos(player.facingYaw) * 2.2

    if (sandPump.status === 'active') {
      const dist = player.position.distanceTo(sandPump.position)
      if (dist < 6.5 && !sandWorm.telemetry.isAboveGround) {
        sandPump.retrieve()
        player.setHolsterPumpVisible(true)
        sound.playPumpPlant()
        return
      }
      if (!sandWorm.telemetry.isAboveGround) {
        if (landmarks.sampleSurfaceAt(plantX, plantZ, dynamicState).isRock) {
          showBanner('STEP ONTO OPEN SAND TO PLANT THE PUMP', 2.4)
          return
        }
        sandPump.deployAt(plantX, plantZ, dynamicState)
        player.setHolsterPumpVisible(false)
        player.triggerPlantAnimation()
        sound.playPumpPlant()
      }
      return
    }

    if (landmarks.sampleSurfaceAt(plantX, plantZ, dynamicState).isRock) {
      showBanner('STEP ONTO OPEN SAND TO PLANT THE PUMP', 2.4)
      return
    }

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
        e.preventDefault()
        if (sandWorm.telemetry.isRidden) {
          if (!e.repeat) dismountWorm()
        } else {
          input.jump = true
        }
        break
      case 'KeyE':
        if (!e.repeat) performPrimaryAction()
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

  const onBlur = () => {
    clearInputs()
  }

  const onVisibilityChange = () => {
    if (document.hidden) clearInputs()
  }

  const onResize = () => {
    const w = container.clientWidth
    const h = Math.max(container.clientHeight, 1)
    const pr = Math.min(window.devicePixelRatio, 2)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    renderer.setPixelRatio(pr)
    renderer.setSize(w, h)
    particles.setPixelRatio(pr)
    motion.setPixelRatio(pr)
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
  // MAIN SIMULATION & RENDER LOOP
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
  const _respawnPos = new THREE.Vector3()
  const _mountPose: WormMountPose = {
    position: new THREE.Vector3(),
    forward: new THREE.Vector3(0, 0, 1),
    up: new THREE.Vector3(0, 1, 0),
    velocity: new THREE.Vector3(),
  }

  const tick = () => {
    animFrameId = requestAnimationFrame(tick)
    const dt = Math.min(clock.getDelta(), 0.05)
    elapsed += dt

    if (swallowFlash > 0) swallowFlash = Math.max(0, swallowFlash - dt * 0.85)
    if (eventBannerTimer > 0) {
      eventBannerTimer = Math.max(0, eventBannerTimer - dt)
      if (eventBannerTimer <= 0) eventBanner = null
    }

    // 1. Update Time-of-Day Cycle & Approaching Haboob Sandstorms
    envCycle.update(
      dt,
      elapsed,
      (intensity, relBearing) => sound.playLightningCrack(intensity, relBearing),
      camController.yaw
    )
    const env = envCycle.state

    // 2. Update Sand Worm FIRST when ridden so player locks tightly to dorsal plates with 0-frame lag!
    const steerInput = (input.right ? 1 : 0) - (input.left ? 1 : 0)
    sandWorm.update(
      dt,
      elapsed,
      player.position,
      player.isOnSafeRock,
      player.seismicNoise,
      steerInput,
      sandPump.status === 'active' ? sandPump.position : null,
      sandPump.status === 'active',
      dynamicState,
      landmarks,
      particles,
      {
        onBreachErupt: (pos, isDistant) => {
          if (!isDistant) breachCount++
          const dist = player.position.distanceTo(pos)
          const relBearing = computeRelativeBearingRad(
            pos.x - player.position.x,
            pos.z - player.position.z,
            camController.yaw
          )
          if (!isDistant) {
            const burst = Math.max(0.45, Math.min(1.0, 1.4 / (1.0 + dist * 0.008)))
            camController.addTrauma(burst)
            focusWormPulse = 0.85
          } else {
            camController.addTrauma(0.14)
          }
          sound.playBreachErupt(dist, relBearing, isDistant)
        },
        onBreachSlam: (pos, isDistant) => {
          const dist = player.position.distanceTo(pos)
          const relBearing = computeRelativeBearingRad(
            pos.x - player.position.x,
            pos.z - player.position.z,
            camController.yaw
          )
          if (!isDistant) {
            const burst = Math.max(0.55, Math.min(1.0, 1.6 / (1.0 + dist * 0.007)))
            camController.addTrauma(burst)
          } else {
            camController.addTrauma(0.16)
          }
          sound.playBreachSlam(dist, relBearing, isDistant)
        },
        onBuryPump: () => {
          sandPump.bury()
          player.setHolsterPumpVisible(true)
        },
        onSwallowPlayer: () => {
          swallowFlash = 1.0
          camController.addTrauma(1.0)
          sound.playSwallowImpact()
          landmarks.getNearestSanctuaryPos(
            player.position.x,
            player.position.z,
            _respawnPos
          )
          player.respawnAt(_respawnPos)
          showBanner('SWALLOWED BY THE MAW — AWAKENED AT NEAREST SANCTUARY', 4.4)
        },
        onBowWavePush: (px, py, pz) => {
          player.applyImpulse(px, py, pz)
          camController.addTrauma(0.55)
        },
      }
    )

    const tele = sandWorm.telemetry
    let activeMountPose: WormMountPose | null = null
    if (tele.isRidden) {
      sandWorm.getMountPose(_mountPose)
      activeMountPose = _mountPose
    }

    // 3. Update Explorer character (grounded dunes, sandstone mesas, wind-sail boost, or worm-riding!)
    player.update(
      dt,
      elapsed,
      input,
      camController.yaw,
      dynamicState,
      landmarks,
      trails,
      particles,
      env.nightFactor,
      env.haboobIntensity,
      activeMountPose,
      tele.rideSteer,
      {
        onFootstep: (intensity, isSlide, isRock) =>
          sound.playFootstep(intensity, isSlide, isRock),
        onWindSailBoost: () => {
          sound.playWindSailBoost()
          camController.addTrauma(0.16)
        },
      }
    )

    // 4. Update Mechanical Sand Pump
    sandPump.update(
      dt,
      elapsed,
      dynamicState,
      particles,
      (pumpPos, strength) => {
        const dist = player.position.distanceTo(pumpPos)
        const shakeAmt = Math.max(
          0.03,
          Math.min(0.42, (1.0 / (1.0 + dist * 0.032)) * 0.42 * strength)
        )
        camController.addTrauma(shakeAmt)
        const pumpRelBearing = computeRelativeBearingRad(
          pumpPos.x - player.position.x,
          pumpPos.z - player.position.z,
          camController.yaw
        )
        sound.playPumpThump(dist, pumpRelBearing)
      },
      env.nightFactor
    )

    // 5. Update Landmarks (monolith halos, beacons & flapping ridge banners)
    landmarks.update(dt, elapsed, env)

    // 6. Camera tremor, worm focus assist, and dynamic 3rd-person / worm-rider camera
    camController.setContinuousTremor(tele.tremorIntensity)

    if (!experienceStarted) {
      camController.addLookDelta(dt * 12.0, 0)
    } else if (!tele.isRidden && (focusWormHeld || focusWormPulse > 0)) {
      focusWormPulse = Math.max(0, focusWormPulse - dt)
      _focusPoint.copy(tele.headPos)
      if (!tele.isAboveGround) {
        _focusPoint.y =
          landmarks.sampleSurfaceAt(_focusPoint.x, _focusPoint.z, dynamicState).height + 6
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
      landmarks,
      activeMountPose,
      player.isWindSailing
    )

    // 7. Texel-Snapped Shadow Frustum (eliminates shadow map edge swimming!)
    const focusX = tele.isAboveGround
      ? THREE.MathUtils.lerp(player.position.x, tele.headPos.x, 0.35)
      : player.position.x
    const focusZ = tele.isAboveGround
      ? THREE.MathUtils.lerp(player.position.z, tele.headPos.z, 0.35)
      : player.position.z
    const focusY = landmarks.sampleSurfaceAt(focusX, focusZ, dynamicState).height

    // Project target onto light-space right & up basis and snap to shadow-map texel increments
    _sunRight.crossVectors(_worldUp, env.sunDir)
    if (_sunRight.lengthSq() < 1e-4) _sunRight.set(1, 0, 0)
    else _sunRight.normalize()
    _sunUp.crossVectors(env.sunDir, _sunRight).normalize()

    const texelWorldSize = (SHADOW_SPAN * 2) / SHADOW_MAP_SIZE
    _sunTargetPos.set(focusX, focusY, focusZ)
    const projR = Math.round(_sunTargetPos.dot(_sunRight) / texelWorldSize) * texelWorldSize
    const projU = Math.round(_sunTargetPos.dot(_sunUp) / texelWorldSize) * texelWorldSize
    const projD = _sunTargetPos.dot(env.sunDir)
    _sunTargetPos
      .copy(_sunRight)
      .multiplyScalar(projR)
      .addScaledVector(_sunUp, projU)
      .addScaledVector(env.sunDir, projD)

    sunLight.target.position.copy(_sunTargetPos)
    sunLight.target.updateMatrixWorld()
    sunLight.position.copy(_sunTargetPos).addScaledVector(env.sunDir, 220)

    sunLight.color.copy(env.sunColor)
    sunLight.intensity =
      env.sunIntensity * (1.0 - tele.dustOcclude * 0.48) + env.lightningFlash * 1.4
    hemiLight.color.copy(env.hemiSky)
    hemiLight.groundColor.copy(env.hemiGround)
    hemiLight.intensity = env.hemiIntensity + env.lightningFlash * 0.45
    ;(scene.background as THREE.Color).copy(env.skyHorizon)

    // 8. Update persistent sand trail RT, sky, terrain, motion & particles
    trails.update(renderer, player.position, dt, env.haboobIntensity)
    sky.update(camera.position, elapsed, tele.dustOcclude, env)
    terrain.update(player.position, elapsed, dynamicState, tele.dustOcclude, env, trails)
    motion.update(
      camera.position,
      player.position,
      elapsed,
      dt,
      dynamicState,
      tele.dustOcclude,
      env
    )
    particles.update(dt, tele.dustOcclude, env)

    // 9. Update spatialized procedural Web Audio + reactive score
    const wormRelBearing = computeRelativeBearingRad(
      tele.headPos.x - player.position.x,
      tele.headPos.z - player.position.z,
      camController.yaw
    )
    const nearestMono = landmarks.getNearestUnawakenedMonolith(
      player.position.x,
      player.position.z
    )
    const monolithProximity = nearestMono
      ? Math.max(0, 1.0 - nearestMono.distance / 140)
      : 0

    sound.updateContinuous(
      elapsed,
      player.position.y,
      tele.tremorIntensity,
      tele.breachDrama,
      player.isSliding,
      wormRelBearing,
      env.haboobIntensity,
      env.nightFactor,
      monolithProximity,
      tele.isRidden
    )

    renderer.render(scene, camera)

    // 10. Push throttled HUD snapshot (~15 Hz)
    hudAccum += dt
    if (hudAccum >= 0.065) {
      hudAccum = 0

      let pumpBearingDeg = 0
      let pumpDist = 0
      if (sandPump.status === 'active') {
        pumpDist = Math.round(player.position.distanceTo(sandPump.position))
        const pRel = computeRelativeBearingRad(
          sandPump.position.x - player.position.x,
          sandPump.position.z - player.position.z,
          camController.yaw
        )
        pumpBearingDeg = Math.round((pRel * 180) / Math.PI)
      }

      let monolithBearingDeg: number | null = null
      let monolithDistance: number | null = null
      let monolithName: string | null = null
      if (nearestMono) {
        monolithDistance = Math.round(nearestMono.distance)
        monolithName = nearestMono.monolith.name
        const mRel = computeRelativeBearingRad(
          nearestMono.monolith.x - player.position.x,
          nearestMono.monolith.z - player.position.z,
          camController.yaw
        )
        monolithBearingDeg = Math.round((mRel * 180) / Math.PI)
      }

      // Compute clean contextual primary action
      const interactableMono = landmarks.getInteractableMonolith(
        player.position.x,
        player.position.z
      )
      let contextAction: ContextActionKind = 'plant_pump'
      let contextLabel = 'Plant Sand Pump [E]'

      if (tele.isRidden) {
        contextAction = 'riding_worm'
        contextLabel = 'Steer [A / D] · Vault Off [SPACE]'
      } else if (tele.canMount) {
        contextAction = 'mount_worm'
        contextLabel = 'Drive Maker-Hooks [E]'
      } else if (interactableMono) {
        contextAction = 'awaken_monolith'
        contextLabel = `Awaken ${interactableMono.name} [E]`
      } else if (sandPump.status === 'active') {
        if (pumpDist < 6.5) {
          contextAction = 'retrieve_pump'
          contextLabel = `Retrieve Pump (${pumpDist}m) [E]`
        } else {
          contextAction = 'relocate_pump'
          contextLabel = `Relocate Pump (${pumpDist}m) [E]`
        }
      } else if (player.isOnSafeRock) {
        contextAction = 'safe_rock_no_pump'
        contextLabel = 'Sanctuary Rock · Step to Sand for Pump'
      } else if (sandPump.status === 'buried') {
        contextAction = 'plant_pump'
        contextLabel = 'Pump Buried · Plant New [E]'
      }

      // Camera compass heading in degrees (0 = North (-Z), 90 = East (+X))
      const rawDeg = ((-camController.yaw * 180) / Math.PI) % 360
      const cameraHeadingDeg = (rawDeg + 360) % 360

      onHudUpdate({
        wormPhase: tele.phase,
        wormDistance: Math.round(tele.distanceToPlayer),
        wormBearingDeg: Math.round((wormRelBearing * 180) / Math.PI),
        tremorIntensity: tele.tremorIntensity,
        playerNoise: player.seismicNoise,
        pumpStatus: sandPump.status,
        pumpDistance: pumpDist,
        pumpBearingDeg,
        monolithBearingDeg,
        monolithDistance,
        monolithName,
        awakenedMonoliths: landmarks.getAwakenedCount(),
        totalMonoliths: landmarks.monoliths.length,
        timePhase: env.phaseName,
        haboobIntensity: env.haboobIntensity,
        cameraHeadingDeg,
        isSliding: player.isSliding,
        isWindSailing: player.isWindSailing,
        isOnSafeRock: player.isOnSafeRock,
        isRidingWorm: tele.isRidden,
        canMountWorm: tele.canMount,
        contextAction,
        contextLabel,
        swallowFlash,
        eventBanner,
        isPointerLocked,
        isMuted: sound.isMuted(),
        volume: sound.getVolume(),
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
    performPrimaryAction,
    dismountWorm,
    toggleMute() {
      sound.unlock()
      sound.setMuted(!sound.isMuted())
    },
    setVolume(volume: number) {
      sound.unlock()
      sound.setVolume(volume)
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
      landmarks.dispose()
      trails.dispose()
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
