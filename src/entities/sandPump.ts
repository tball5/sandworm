import * as THREE from 'three'
import {
  type DynamicTerrainState,
  MAX_RIPPLES,
  sampleDuneHeight,
  sampleDuneNormal,
} from '../world/duneMath'
import type { SandParticlePool } from '../world/particleSystem'

export type PumpStatus = 'carried' | 'active' | 'buried'

export interface SandPump {
  group: THREE.Group
  /** The beacon's glow. Always in the scene, dark while there's no pump: adding or removing a
   * light makes every lit material rebuild its shader, a visible stutter. Null on phones. */
  light: THREE.PointLight | null
  position: THREE.Vector3
  status: PumpStatus
  activeTime: number
  deployAt: (x: number, z: number, dynamicState: DynamicTerrainState) => void
  retrieve: () => void
  bury: () => void
  update: (
    dt: number,
    time: number,
    dynamicState: DynamicTerrainState,
    particles: SandParticlePool,
    onThump: (pos: THREE.Vector3, strength: number) => void
  ) => void
  dispose: () => void
}

function createWeatheredMetalTexture(): {
  map: THREE.CanvasTexture
  bumpMap: THREE.CanvasTexture
} {
  const size = 256
  const cColor = document.createElement('canvas')
  cColor.width = size
  cColor.height = size
  const ctx = cColor.getContext('2d')!

  // Base oxidized steel
  ctx.fillStyle = '#47403a'
  ctx.fillRect(0, 0, size, size)

  // Sandblasted rust & desert dust streaks
  for (let i = 0; i < 650; i++) {
    const x = Math.random() * size
    const y = Math.random() * size
    const w = 2 + Math.random() * 18
    const h = 1 + Math.random() * 5
    const r = Math.random()
    ctx.fillStyle =
      r < 0.45
        ? 'rgba(130, 74, 38, 0.25)' // rust patch
        : r < 0.8
          ? 'rgba(196, 162, 114, 0.22)' // caked desert dust
          : 'rgba(30, 26, 22, 0.25)' // oil grime
    ctx.fillRect(x, y, w, h)
  }

  // Rivet rows
  ctx.fillStyle = '#2d2723'
  for (let y = 16; y < size; y += 64) {
    for (let x = 12; x < size; x += 24) {
      ctx.beginPath()
      ctx.arc(x, y, 2.5, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  // Worn industrial hazard stripe band
  ctx.save()
  ctx.beginPath()
  ctx.rect(0, 110, size, 32)
  ctx.clip()
  ctx.fillStyle = '#a87834'
  ctx.fillRect(0, 110, size, 32)
  ctx.fillStyle = '#26211d'
  for (let x = -40; x < size + 40; x += 28) {
    ctx.beginPath()
    ctx.moveTo(x, 110)
    ctx.lineTo(x + 14, 110)
    ctx.lineTo(x - 4, 142)
    ctx.lineTo(x - 18, 142)
    ctx.closePath()
    ctx.fill()
  }
  // Scuff dust over stripes
  ctx.fillStyle = 'rgba(186, 152, 108, 0.34)'
  ctx.fillRect(0, 110, size, 32)
  ctx.restore()

  const map = new THREE.CanvasTexture(cColor)
  map.colorSpace = THREE.SRGBColorSpace
  map.wrapS = THREE.RepeatWrapping
  map.wrapT = THREE.RepeatWrapping

  // Bump map from rivets & scratches
  const cBump = document.createElement('canvas')
  cBump.width = size
  cBump.height = size
  const bctx = cBump.getContext('2d')!
  bctx.fillStyle = '#808080'
  bctx.fillRect(0, 0, size, size)
  for (let i = 0; i < 450; i++) {
    bctx.fillStyle = Math.random() > 0.5 ? 'rgba(220,220,220,0.22)' : 'rgba(40,40,40,0.22)'
    bctx.fillRect(Math.random() * size, Math.random() * size, 3 + Math.random() * 14, 2)
  }
  bctx.fillStyle = '#efefef'
  for (let y = 16; y < size; y += 64) {
    for (let x = 12; x < size; x += 24) {
      bctx.beginPath()
      bctx.arc(x, y, 2.5, 0, Math.PI * 2)
      bctx.fill()
    }
  }
  const bumpMap = new THREE.CanvasTexture(cBump)
  bumpMap.wrapS = THREE.RepeatWrapping
  bumpMap.wrapT = THREE.RepeatWrapping

  return { map, bumpMap }
}

export function createSandPump(low = false): SandPump {
  const group = new THREE.Group()
  group.visible = false

  const { map, bumpMap } = createWeatheredMetalTexture()

  const steelMat = new THREE.MeshStandardMaterial({
    map,
    bumpMap,
    bumpScale: 0.04,
    roughness: 0.72,
    metalness: 0.62,
  })
  const darkIronMat = new THREE.MeshStandardMaterial({
    color: '#2c2723',
    roughness: 0.76,
    metalness: 0.72,
  })
  const copperMat = new THREE.MeshStandardMaterial({
    color: '#9e693c',
    roughness: 0.5,
    metalness: 0.78,
  })
  const beaconMat = new THREE.MeshStandardMaterial({
    color: '#ff9d2e',
    emissive: '#ff7b14',
    emissiveIntensity: 1.5,
    roughness: 0.25,
    metalness: 0.1,
  })

  const assembly = new THREE.Group()
  group.add(assembly)

  // Heavy sand-anchoring base collar
  const basePlate = new THREE.Mesh(
    new THREE.CylinderGeometry(0.68, 0.88, 0.22, 12),
    darkIronMat
  )
  basePlate.position.y = 0.08
  basePlate.castShadow = true
  basePlate.receiveShadow = true
  assembly.add(basePlate)

  // Three heavy splayed stabilizing tripod legs with broad sand shoes
  for (let i = 0; i < 3; i++) {
    const ang = (i * Math.PI * 2) / 3 + 0.35
    const legGroup = new THREE.Group()
    legGroup.rotation.y = ang

    const strut = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 1.38, 0.16),
      steelMat
    )
    strut.position.set(0.68, 0.62, 0)
    strut.rotation.z = 0.44
    strut.castShadow = true
    legGroup.add(strut)

    const hydraulicArm = new THREE.Mesh(
      new THREE.CylinderGeometry(0.045, 0.045, 0.9, 8),
      copperMat
    )
    hydraulicArm.position.set(0.54, 0.56, 0)
    hydraulicArm.rotation.z = 0.55
    legGroup.add(hydraulicArm)

    const footPad = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.3, 0.12, 8),
      darkIronMat
    )
    footPad.position.set(0.98, 0.03, 0)
    footPad.castShadow = true
    legGroup.add(footPad)

    assembly.add(legGroup)
  }

  // Main weathered vertical pneumatic housing cylinder
  const mainBarrel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.38, 0.44, 1.55, 16),
    steelMat
  )
  mainBarrel.position.y = 1.25
  mainBarrel.castShadow = true
  mainBarrel.receiveShadow = true
  assembly.add(mainBarrel)

  // Heavy bolted ring collars
  for (const ry of [0.65, 1.45, 1.98]) {
    const collar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.47, 0.47, 0.12, 16),
      darkIronMat
    )
    collar.position.y = ry
    collar.castShadow = true
    assembly.add(collar)
  }

  // Twin side pressure tanks & copper manifold pipes
  for (const side of [-1, 1]) {
    const tank = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.14, 0.68, 6, 12),
      steelMat
    )
    tank.position.set(side * 0.48, 1.25, 0)
    tank.castShadow = true
    assembly.add(tank)

    const pipe = new THREE.Mesh(
      new THREE.CylinderGeometry(0.035, 0.035, 0.65, 8),
      copperMat
    )
    pipe.position.set(side * 0.36, 1.68, 0.18)
    pipe.rotation.z = side * 0.32
    assembly.add(pipe)
  }

  // Reciprocating heavy piston hammer + top weight cap + sand-striking anvil foot
  const pistonGroup = new THREE.Group()
  assembly.add(pistonGroup)

  const pistonRod = new THREE.Mesh(
    new THREE.CylinderGeometry(0.15, 0.17, 2.35, 14),
    darkIronMat
  )
  pistonRod.position.y = 1.35
  pistonRod.castShadow = true
  pistonGroup.add(pistonRod)

  const hammerHead = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.36, 0.34, 14),
    steelMat
  )
  hammerHead.position.y = 2.45
  hammerHead.castShadow = true
  pistonGroup.add(hammerHead)

  const anvilFoot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.46, 0.56, 0.24, 14),
    darkIronMat
  )
  anvilFoot.position.y = 0.18
  anvilFoot.castShadow = true
  pistonGroup.add(anvilFoot)

  // Glowing amber seismic transmitter beacon on top of hammer cap
  const beaconCage = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.13, 0.22, 10),
    beaconMat
  )
  beaconCage.position.y = 2.72
  pistonGroup.add(beaconCage)

  const light = low ? null : new THREE.PointLight('#ff8f28', 0, 14, 1.8)
  const setGlow = (intensity: number) => {
    if (!light) return
    light.intensity = intensity
    beaconCage.getWorldPosition(light.position)
  }

  // State
  const position = new THREE.Vector3()
  let status: PumpStatus = 'carried'
  let activeTime = 0
  let cycleTimer = 0
  let hasStruckThisCycle = false
  let rippleCursor = 0
  let buryProgress = 0
  let recoilOffset = 0

  const CYCLE_DURATION = 1.38 // Heavy rhythmic strike interval
  const _normal = new THREE.Vector3()
  const _up = new THREE.Vector3(0, 1, 0)
  const _targetQuat = new THREE.Quaternion()

  const alignToTerrain = (x: number, z: number, dynamicState: DynamicTerrainState) => {
    const y = sampleDuneHeight(x, z, dynamicState)
    sampleDuneNormal(x, z, dynamicState, _normal)
    position.set(x, y, z)
    group.position.set(x, y - buryProgress * 3.8, z)
    // Softly conform to dune slope while remaining sturdy
    _normal.lerp(_up, 0.35).normalize()
    _targetQuat.setFromUnitVectors(_up, _normal)
    group.quaternion.slerp(_targetQuat, 0.25)
  }

  return {
    group,
    light,
    position,
    get status() {
      return status
    },
    get activeTime() {
      return activeTime
    },

    deployAt(x, z, dynamicState) {
      status = 'active'
      activeTime = 0
      cycleTimer = 0.85 // First heavy strike lands quickly (~0.4s after planting)
      hasStruckThisCycle = false
      buryProgress = 0
      recoilOffset = 0
      group.visible = true
      const y = sampleDuneHeight(x, z, dynamicState)
      position.set(x, y, z)
      group.position.copy(position)
      sampleDuneNormal(x, z, dynamicState, _normal)
      _normal.lerp(_up, 0.35).normalize()
      group.quaternion.setFromUnitVectors(_up, _normal)
    },

    retrieve() {
      status = 'carried'
      activeTime = 0
      group.visible = false
      setGlow(0)
    },

    bury() {
      if (status === 'active') {
        status = 'buried'
      }
    },

    update(dt, time, dynamicState, particles, onThump) {
      // Always advance active concentric ripples so they finish fading naturally
      for (let i = 0; i < MAX_RIPPLES; i++) {
        const rp = dynamicState.ripples[i]
        if (rp.strength > 0.004) {
          rp.radius += 26.5 * dt
          rp.strength *= Math.exp(-0.92 * dt)
          if (rp.strength < 0.005 || rp.radius > 62) {
            rp.strength = 0
          }
        }
      }

      if (status === 'carried') return

      if (status === 'buried') {
        buryProgress = Math.min(1.0, buryProgress + dt * 1.4)
        alignToTerrain(position.x, position.z, dynamicState)
        // Tilt sharply as displaced sand buries the machine
        assembly.rotation.z += (0.58 - assembly.rotation.z) * Math.min(1, dt * 3.5)
        beaconMat.emissiveIntensity = Math.max(0, beaconMat.emissiveIntensity - dt * 3.0)
        setGlow(beaconMat.emissiveIntensity * 2.5)
        if (buryProgress >= 0.99) {
          group.visible = false
          setGlow(0)
        }
        return
      }

      // Active thumping cycle
      assembly.rotation.z *= Math.exp(-6 * dt)
      activeTime += dt
      cycleTimer += dt

      if (cycleTimer >= CYCLE_DURATION) {
        cycleTimer -= CYCLE_DURATION
        hasStruckThisCycle = false
      }

      const phase = cycleTimer / CYCLE_DURATION
      // 0.00 -> 0.58: heavy hydraulic lift
      // 0.58 -> 0.72: brief pressurized hold at top
      // 0.72 -> 0.80: downward slam
      // 0.80 -> 1.00: grounded dwell + vibration recoil
      let pistonY = 0
      if (phase < 0.58) {
        const t = phase / 0.58
        pistonY = t * t * (3 - 2 * t) * 0.95
      } else if (phase < 0.72) {
        pistonY = 0.95 + Math.sin(time * 45) * 0.012
      } else if (phase < 0.80) {
        const t = (phase - 0.72) / 0.08
        pistonY = 0.95 * (1.0 - t * t)
      } else {
        pistonY = 0
      }

      // Trigger strike impact as the hammer lands
      if (phase >= 0.795 && !hasStruckThisCycle) {
        hasStruckThisCycle = true
        recoilOffset = 0.12

        // Spawn concentric seismic ripple across the dunes
        const rp = dynamicState.ripples[rippleCursor]
        rippleCursor = (rippleCursor + 1) % MAX_RIPPLES
        rp.x = position.x
        rp.z = position.z
        rp.radius = 1.2
        rp.strength = 1.0

        // Kick up radial puffs of dust & loose sand grains
        for (let i = 0; i < 28; i++) {
          const ang = (i / 28) * Math.PI * 2 + Math.random() * 0.2
          const spd = 2.6 + Math.random() * 4.2
          particles.emitSand(
            position.x + Math.cos(ang) * 0.9,
            position.y + 0.25,
            position.z + Math.sin(ang) * 0.9,
            Math.cos(ang) * spd,
            2.2 + Math.random() * 3.1,
            Math.sin(ang) * spd,
            0.26 + Math.random() * 0.22,
            0.75 + Math.random() * 0.45
          )
        }
        for (let i = 0; i < 7; i++) {
          const ang = (i / 7) * Math.PI * 2 + Math.random() * 0.4
          particles.emitDust(
            position.x + Math.cos(ang) * 1.1,
            position.y + 0.5,
            position.z + Math.sin(ang) * 1.1,
            Math.cos(ang) * 2.2,
            1.4 + Math.random() * 1.2,
            Math.sin(ang) * 2.2,
            1.6,
            2.8,
            1.8 + Math.random() * 0.6,
            0.34
          )
        }

        // Steam/dust vent bursts from side pressure tanks
        for (const side of [-1, 1]) {
          particles.emitDust(
            position.x + side * 0.55,
            position.y + 1.85,
            position.z,
            side * 1.8,
            2.4,
            (Math.random() - 0.5) * 0.8,
            0.65,
            1.8,
            0.85,
            0.28
          )
        }

        onThump(position, 1.0)
      }

      recoilOffset *= Math.exp(-16 * dt)
      pistonGroup.position.y = pistonY
      assembly.position.y = -recoilOffset

      // Beacon pulses brightly on each strike
      const pulse = hasStruckThisCycle
        ? 0.7 + Math.exp(-(phase - 0.8) * 14) * 2.4
        : 0.45 + phase * 0.7
      beaconMat.emissiveIntensity = pulse
      setGlow(pulse * 2.8)

      // Keep pump seated tightly in the shifting/draining funnel sand
      alignToTerrain(position.x, position.z, dynamicState)

      // Tilt slightly as draining funnel opens beneath it
      if (dynamicState.funnel.depth > 0.35) {
        const tilt = Math.sin(time * 2.6) * 0.04 + dynamicState.funnel.depth * 0.025
        assembly.rotation.x = tilt
      } else {
        assembly.rotation.x *= Math.exp(-5 * dt)
      }
    },

    dispose() {
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh) obj.geometry.dispose()
      })
      map.dispose()
      bumpMap.dispose()
      steelMat.dispose()
      darkIronMat.dispose()
      copperMat.dispose()
      beaconMat.dispose()
    },
  }
}
