import * as THREE from 'three'
import { createDesertSoundEngine } from '../audio/soundEngine'
import { createSandPump, type PumpStatus } from '../entities/sandPump'
import { createSandWorm, type WormMountPose, type WormPhase } from '../entities/sandWorm'
import { createPlayerCharacter, type PlayerInput } from '../player/character'
import { createThirdPersonCamera } from '../player/thirdPersonCamera'
import { loadModels } from '../assets/models'
import { RIDE_TUNING, SUN_DIR, WORLD_COLORS, WORM_TUNING } from './constants'
import { createDesertEnvironment } from './environmentMap'
import { EXPOSURE } from './displayColor'
import { createFootprints } from './footprints'
import { createDesertMotionSystem } from './desertMotion'
import { createDesertTerrain } from './desertTerrain'
import { computeRelativeBearingRad, createDynamicTerrainState, sampleDuneHeight } from './duneMath'
import { createGround, createOutpostSystem, nearestOutpost } from './outposts'
import { createPostEffects, DUST_LAYER } from './postEffects'
import { createSandParticlePool } from './particleSystem'
import { createResolutionScaler, detectQuality } from './quality'
import { createSkyAtmosphere } from './skyAtmosphere'
import { setHazeDust } from './surfaceHaze'
import { warmUp } from './warmUp'

/** What the primary action (E key / action button) does right now. */
export type PrimaryActionKind =
  | 'vault' // riding: let go and vault off
  | 'mount' // beside a stunned worm: hook on
  | 'reach_grip' // worm is stunned but out of reach: E does nothing (no accidental pump)
  | 'retrieve_pump'
  | 'relocate_pump'
  | 'plant_pump'
  | 'no_sand' // on rock, or too close to it: the pump needs open sand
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
  /** Seconds until a listening worm commits to the pump */
  lureRemaining: number
  /** Stunned: distance to the nearest grip and its bearing (positive = right) */
  gripDistance: number
  gripBearingDeg: number
  /** 0..1 footstep noise, and the level at which the worm hears you */
  noise: number
  /** 0..1 sprint stamina, and whether it ran dry */
  sprintStamina: number
  isWinded: boolean
  isSandWalking: boolean
  hearNoise: number
  isOnRock: boolean
  huntCommitted: boolean
  /** 0..1 fade after being swallowed */
  flash: number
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
  /** Pinch: positive spreads the fingers (zoom in), in screen pixels */
  addTouchZoom: (spreadPixels: number) => void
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
  const quality = detectQuality()
  const renderer = new THREE.WebGLRenderer({
    antialias: quality.antialias,
    powerPreference: 'high-performance',
  })
  renderer.setPixelRatio(quality.maxPixelRatio)
  renderer.setSize(container.clientWidth, container.clientHeight)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = EXPOSURE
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

  const SHADOW_MAP_SIZE = quality.shadowMapSize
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
  const hemiLight = new THREE.HemisphereLight('#8cb6df', '#d9934c', 0.85)
  scene.add(hemiLight)
  // Image-based light for the PBR models (worm, rider, rock)
  const environment = createDesertEnvironment(renderer)
  scene.environment = environment
  scene.environmentIntensity = 0.55

  // -----------------------------------------------------------------
  // WORLD SUBSYSTEMS
  // -----------------------------------------------------------------
  const dynamicState = createDynamicTerrainState()
  const ground = createGround(dynamicState, quality.terrainSegments)
  const outposts = createOutpostSystem(quality.low)
  const sky = createSkyAtmosphere()
  const terrain = createDesertTerrain(quality)
  const motion = createDesertMotionSystem(quality.low)
  const particles = createSandParticlePool(quality.low)
  const player = createPlayerCharacter()
  const camController = createThirdPersonCamera()
  const sandPump = createSandPump(quality.low)
  const sandWorm = createSandWorm(quality.low)
  const footprints = createFootprints()
  let printStride = 0
  let printSide = 1
  let lastPrintX = 0
  let lastPrintZ = 0
  // Blender models stream in after start-up; the built-in shapes show until then
  let disposed = false
  const wormLoaded = loadModels('worm')
    .then((file) => {
      if (!disposed) sandWorm.applyModels(file.parts)
    })
    .catch((err) => console.warn('Worm model failed to load; keeping built-in shapes', err))
  const riderLoaded = loadModels('rider')
    .then((file) => {
      if (!disposed) player.applyModels(file)
    })
    .catch((err) => console.warn('Rider model failed to load; keeping built-in shapes', err))
  const sound = createDesertSoundEngine()

  scene.add(sky.mesh)
  scene.add(terrain.mesh)
  scene.add(motion.group)
  scene.add(particles.group)
  scene.add(player.group)
  scene.add(sandPump.group)
  if (sandPump.light) scene.add(sandPump.light)
  scene.add(sandWorm.group)
  scene.add(sandWorm.sandGroup)
  scene.add(footprints.mesh)
  scene.add(outposts.group)

  // Airborne dust sits on its own layer, so post effects can shade the scene beneath it
  camera.layers.enable(DUST_LAYER)
  for (const group of [motion.group, particles.group, sandWorm.sandGroup]) {
    group.traverse((obj) => obj.layers.set(DUST_LAYER))
  }
  let postEffects = quality.postEffects ? createPostEffects(renderer, scene, camera) : null
  const resizeEffects = (pixelRatio: number) =>
    postEffects?.setSize(container.clientWidth, Math.max(container.clientHeight, 1), pixelRatio)
  resizeEffects(quality.maxPixelRatio)

  // Start on the outpost at the origin, overlooking the sand
  const startOutpost = nearestOutpost(0, 0)
  player.position.set(startOutpost.x, startOutpost.top, startOutpost.z)

  // -----------------------------------------------------------------
  // GAME STATE
  // -----------------------------------------------------------------
  const input: PlayerInput = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    sprint: false,
    sandWalk: false,
    jump: false,
    stickX: 0,
    stickY: 0,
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
  let flash = 0
  // One-time tips, shown the first time each situation comes up
  const tipsShown = new Set<string>()
  const tip = (id: string, text: string, seconds = 5) => {
    if (tipsShown.has(id)) return
    tipsShown.add(id)
    showBanner(text, seconds)
  }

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
    input.sandWalk = false
    input.jump = false
    input.stickX = 0
    input.stickY = 0
    focusWormHeld = false
    isDragging = false
  }

  // -----------------------------------------------------------------
  // PRIMARY ACTION (single source of truth for both the E key and the HUD button)
  // -----------------------------------------------------------------
  const resolvePrimaryAction = (): PrimaryAction => {
    const tele = sandWorm.telemetry
    if (tele.phase === 'ridden') return { kind: 'vault', label: 'Jump off', key: 'SPACE' }
    if (tele.canMount) return { kind: 'mount', label: 'Hook on', key: 'E' }
    // Mashing E on the way to a stunned worm must not plant a pump
    if (tele.phase === 'stunned') return { kind: 'reach_grip', label: 'Sprint to a glowing grip', key: '' }
    const fx = player.position.x + Math.sin(player.facingYaw) * PUMP_PLANT_OFFSET
    const fz = player.position.z + Math.cos(player.facingYaw) * PUMP_PLANT_OFFSET
    // Open sand only, and well out from the rock so the worm has room to come for it
    const o = nearestOutpost(fx, fz)
    const tooClose = Math.ceil(o.radius + o.rampWidth + WORM_TUNING.pumpRockClearance - Math.hypot(fx - o.x, fz - o.z))
    if (sandPump.status === 'active') {
      if (tele.isAboveGround) return { kind: 'locked', label: 'Pump thumping', key: '' }
      const dist = Math.round(player.position.distanceTo(sandPump.position))
      if (dist < PUMP_RETRIEVE_RANGE) return { kind: 'retrieve_pump', label: `Retrieve pump (${dist}m)`, key: 'E' }
      if (tooClose > 0) return { kind: 'no_sand', label: `Too close to rock · move ${tooClose}m out`, key: '' }
      return { kind: 'relocate_pump', label: `Move pump here (${dist}m)`, key: 'E' }
    }
    if (player.isOnRock || ground.isRock(fx, fz)) return { kind: 'no_sand', label: 'Step onto sand to plant the pump', key: '' }
    if (tooClose > 0) return { kind: 'no_sand', label: `Too close to rock · move ${tooClose}m out`, key: '' }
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
      case 'vault': {
        // Jump off and pull the chute: it lifts you clear, then you glide down
        const side = input.left && !input.right ? -1 : 1
        launchFromWorm(0.25, side * RIDE_TUNING.chuteSide)
        player.deployChute()
        sound.playChuteOpen()
        camController.addTrauma(0.3)
        showBanner('Chute open — steer A / D · dive W · flare S · Space cuts away', 4.5)
        break
      }
      case 'mount':
        if (sandWorm.mount()) {
          rideCount++
          camController.addTrauma(0.5)
          sound.playHookLatch()
          showBanner('Hooked on — steer A / D · spur W · rein S · jump off Space', 4.5)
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
        tip('pump', "It's listening — about 12 seconds. Get clear and watch where it rises.", 5)
        break
      case 'no_sand':
      case 'reach_grip':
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
      case 'KeyC':
        input.sandWalk = down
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
      // Drag moves the view like grabbing the world: drag right to look left, drag up to look down
      camController.addLookDelta(-dx * 1.15, -dy * 1.15)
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

  const applyPixelRatio = (pixelRatio: number) => {
    renderer.setPixelRatio(pixelRatio)
    renderer.setSize(container.clientWidth, Math.max(container.clientHeight, 1))
    resizeEffects(pixelRatio)
    particles.setPixelRatio(pixelRatio)
    motion.setPixelRatio(pixelRatio)
  }
  // Drops the resolution when frames run slow (phones, weak laptops), raises it back with headroom
  const resolution = createResolutionScaler(quality, applyPixelRatio, () => {
    postEffects?.dispose()
    postEffects = null
  })

  // Get everything onto the graphics card while the title screen is up. Otherwise it all
  // happens the moment the worm bursts out, and the game stutters right then.
  let warmUpPending = false
  void Promise.all([wormLoaded, riderLoaded, sandWorm.texturesReady]).then(() => {
    warmUpPending = !disposed
  })

  const onResize = () => {
    const w = container.clientWidth
    const h = Math.max(container.clientHeight, 1)
    const pixelRatio = resolution.pixelRatio
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    renderer.setPixelRatio(pixelRatio)
    renderer.setSize(w, h)
    resizeEffects(pixelRatio)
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
  const _glideForward = new THREE.Vector3()
  const _respawn = new THREE.Vector3()
  const _mountPose: WormMountPose = {
    position: new THREE.Vector3(),
    forward: new THREE.Vector3(0, 0, 1),
    velocity: new THREE.Vector3(),
    turn: 0,
    anchors: [new THREE.Vector3(), new THREE.Vector3()],
    backAt: () => -Infinity,
    rearSlope: 0,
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
      showBanner('Stunned! Sprint to a glowing grip on its side and press E. It can’t hunt you now. Avoid the head.', 6)
    },
    onSwallowPlayer: () => {
      flash = 1
      camController.addTrauma(1.0)
      sound.playBreachSlam(0)
      const o = nearestOutpost(player.position.x, player.position.z)
      _respawn.set(o.x, o.top, o.z)
      player.respawnAt(_respawn)
      showBanner('Swallowed. You woke up at the nearest outpost. Walk, don’t run, on open sand.', 6)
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
    const frameSeconds = timer.getDelta()
    const dt = Math.min(frameSeconds, 0.05)
    elapsed += dt
    resolution.tick(frameSeconds)

    if (bannerTimer > 0) {
      bannerTimer -= dt
      if (bannerTimer <= 0) banner = null
    }
    flash = Math.max(0, flash - dt * 0.6)

    // 1. Worm first, so a rider is placed on this frame's body without lag
    sandWorm.update(dt, elapsed, {
      playerPos: player.position,
      pumpPos: sandPump.status === 'active' ? sandPump.position : null,
      steer: (input.right ? 1 : 0) - (input.left ? 1 : 0),
      throttle: input.forward ? 1 : input.backward ? -1 : 0,
      playerNoise: player.noise,
      playerOnRock: player.isOnRock,
      nearestOutpost,
      dynamicState,
      particles,
      callbacks: wormCallbacks,
    })
    const tele = sandWorm.telemetry
    const riding = tele.phase === 'ridden'
    if (riding) sandWorm.getMountPose(_mountPose)

    // First-time tips
    if (experienceStarted) {
      if (!player.isOnRock && !riding) {
        tip('sand', 'On sand the worm hears you. Walking gets loud after a few seconds; sprinting much faster. Hold C to sand walk: slow sideways slides it can’t hear.', 8)
      }
      if (tele.phase === 'hunting') {
        tip('hunted', 'It heard you! Sand walk (hold C) to go quiet, or get to rock. If a funnel opens under you, sprint out of it.', 6)
      }
    }

    // 2. Player (stood on the sand mesh as drawn this frame)
    ground.setAnchor(player.position.x, player.position.z)
    player.update(
      dt,
      elapsed,
      input,
      camController.yaw,
      ground,
      particles,
      (intensity, isSlide, isRock, footX, footZ) => {
        sound.playFootstep(intensity, isSlide, isRock)
        if (footX === undefined || footZ === undefined || isSlide) return
        const dx = footX - player.position.x
        const dz = footZ - player.position.z
        if (dx * dx + dz * dz < 0.0004) {
          // Landing: both feet at once
          const cx = Math.cos(player.facingYaw) * 0.12
          const sz = Math.sin(player.facingYaw) * 0.12
          footprints.add(footX + cx, footZ - sz, player.facingYaw, 1, ground, elapsed)
          footprints.add(footX - cx, footZ + sz, player.facingYaw, -1, ground, elapsed)
          printStride = 0
        }
      },
      (x0, z0, x1, z1) => footprints.addSlide(x0, z0, x1, z1, ground, elapsed),
      riding ? _mountPose : null
    )

    ground.setAnchor(player.position.x, player.position.z)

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
      // When stunned, look at the nearest grip rather than the head
      _focusPoint.copy(tele.phase === 'stunned' && tele.gripDistance < Infinity ? tele.gripPos : tele.headPos)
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
      ground,
      riding
        ? _mountPose.forward
        : player.isGliding
          ? _glideForward.set(Math.sin(player.facingYaw), 0, Math.cos(player.facingYaw))
          : null,
      riding ? _mountPose.rearSlope : 0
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

    // 6. Terrain, outposts, sky, ambient motion, particles
    setHazeDust(tele.dustOcclude)
    outposts.update(player.position, elapsed)
    sky.update(camera.position, elapsed, tele.dustOcclude)
    terrain.update(player.position, elapsed, dynamicState, tele.dustOcclude)
    footprints.update(elapsed)
    // Walking prints: one every stride of real distance, alternating feet
    {
      const dx = player.position.x - lastPrintX
      const dz = player.position.z - lastPrintZ
      lastPrintX = player.position.x
      lastPrintZ = player.position.z
      const moved = Math.hypot(dx, dz)
      if (!riding && player.isGrounded && !player.isSliding && !player.isSandWalking && moved < 3) {
        printStride += moved
        const stride = player.speed > 9 ? 1.15 : 0.78
        if (printStride >= stride) {
          printStride = 0
          printSide = -printSide
          const yaw = player.facingYaw
          footprints.add(
            player.position.x + Math.cos(yaw) * 0.11 * printSide,
            player.position.z - Math.sin(yaw) * 0.11 * printSide,
            yaw,
            printSide,
            ground,
            elapsed
          )
        }
      }
    }
    motion.update(camera.position, player.position, elapsed, dt, dynamicState, tele.dustOcclude)
    particles.update(dt, tele.dustOcclude)

    // 7. Audio
    sound.updateContinuous(elapsed, player.position.y, tele.tremorIntensity, tele.breachDrama, player.isSliding)

    if (warmUpPending) {
      warmUpPending = false
      warmUp(renderer, scene, camera, postEffects)
    }
    if (postEffects) postEffects.render()
    else renderer.render(scene, camera)

    // 8. HUD snapshot (~15 Hz)
    hudAccum += dt
    if (hudAccum >= 0.065) {
      hudAccum = 0
      const relAngle = computeRelativeBearingRad(
        tele.headPos.x - player.position.x,
        tele.headPos.z - player.position.z,
        camController.yaw
      )
      let gripBearingDeg = 0
      if (tele.phase === 'stunned') {
        gripBearingDeg = Math.round(
          (computeRelativeBearingRad(
            tele.gripPos.x - player.position.x,
            tele.gripPos.z - player.position.z,
            camController.yaw
          ) * 180) / Math.PI
        )
      }
      onHudUpdate({
        wormPhase: tele.phase,
        wormDistance: Math.round(tele.distanceToPlayer),
        wormBearingDeg: Math.round((relAngle * 180) / Math.PI),
        tremorIntensity: tele.tremorIntensity,
        pumpStatus: sandPump.status,
        action: resolvePrimaryAction(),
        stunRemaining: tele.stunRemaining,
        rideEnergy: tele.rideEnergy,
        lureRemaining: tele.lureRemaining,
        gripDistance: Number.isFinite(tele.gripDistance) ? Math.round(tele.gripDistance) : -1,
        gripBearingDeg,
        noise: player.noise,
        sprintStamina: player.sprintStamina,
        isWinded: player.isWinded,
        isSandWalking: player.isSandWalking,
        hearNoise: WORM_TUNING.hearNoise,
        isOnRock: player.isOnRock,
        huntCommitted: tele.huntCommitted,
        flash,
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
      tip('start', 'You’re on rock — the worm can’t hear or reach you here. Step onto the sand when you’re ready.', 6)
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
    addTouchZoom(spreadPixels) {
      camController.addZoomDelta(-spreadPixels * 3.2)
    },
    addTouchLook(dx, dy) {
      camController.addLookDelta(dx, dy)
    },
    dispose() {
      disposed = true
      footprints.dispose()
      environment.dispose()
      postEffects?.dispose()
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
      outposts.dispose()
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
