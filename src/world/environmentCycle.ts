import * as THREE from 'three'
import { WIND_DIR } from './constants'

export type TimePhaseName =
  | 'HIGH SUN'
  | 'CRIMSON DUSK'
  | 'INDIGO NIGHT'
  | 'OCHRE DAWN'

export interface EnvironmentState {
  timeOfDay: number // 0..1 continuous cycle
  phaseName: TimePhaseName
  sunDir: THREE.Vector3 // Directional light vector (sun during day/dusk/dawn, moon at night)
  sunColor: THREE.Color
  sunIntensity: number
  hemiSky: THREE.Color
  hemiGround: THREE.Color
  hemiIntensity: number
  skyZenith: THREE.Color
  skyMid: THREE.Color
  skyHorizon: THREE.Color
  sandLit: THREE.Color
  sandCrest: THREE.Color
  sandShadow: THREE.Color
  bounceLight: THREE.Color
  nightFactor: number // 0 = day, 1 = deep moonlit night
  haboobIntensity: number // 0..1 rolling sandstorm intensity
  haboobWallDist: number // 0..1 how close the dust wall looms on the horizon
  haboobDir: THREE.Vector2 // direction the dust wall approaches from
  lightningFlash: number // 0..1 static storm lightning pulse
  dustColor: THREE.Color
}

export interface EnvironmentCycle {
  state: EnvironmentState
  advancePhaseOnAwakening: (awakenedCount: number) => void
  update: (
    dt: number,
    time: number,
    onLightningCrack?: (intensity: number, bearingRad: number) => void,
    cameraYaw?: number
  ) => void
}

interface KeyframePalette {
  t: number
  skyZenith: THREE.Color
  skyMid: THREE.Color
  skyHorizon: THREE.Color
  sunColor: THREE.Color
  sandLit: THREE.Color
  sandCrest: THREE.Color
  sandShadow: THREE.Color
  bounceLight: THREE.Color
  hemiSky: THREE.Color
  hemiGround: THREE.Color
  sunIntensity: number
  hemiIntensity: number
  nightFactor: number
  dustColor: THREE.Color
}

const PALETTES: KeyframePalette[] = [
  // 0.00 — Blazing Gold Noon / High Sirocco
  {
    t: 0.0,
    skyZenith: new THREE.Color('#6b97c4'),
    skyMid: new THREE.Color('#c8baa8'),
    skyHorizon: new THREE.Color('#e6b97d'),
    sunColor: new THREE.Color('#fff1d0'),
    sandLit: new THREE.Color('#dfa969'),
    sandCrest: new THREE.Color('#edd09c'),
    sandShadow: new THREE.Color('#6c4428'),
    bounceLight: new THREE.Color('#d48942'),
    hemiSky: new THREE.Color('#8cb6df'),
    hemiGround: new THREE.Color('#d9934c'),
    sunIntensity: 3.4,
    hemiIntensity: 1.15,
    nightFactor: 0.0,
    dustColor: new THREE.Color('#c99459'),
  },
  // 0.28 — Golden Amber Afternoon
  {
    t: 0.28,
    skyZenith: new THREE.Color('#5a7ba8'),
    skyMid: new THREE.Color('#d1a886'),
    skyHorizon: new THREE.Color('#eb9e5c'),
    sunColor: new THREE.Color('#ffdca4'),
    sandLit: new THREE.Color('#de9755'),
    sandCrest: new THREE.Color('#f0c082'),
    sandShadow: new THREE.Color('#5e3220'),
    bounceLight: new THREE.Color('#cc7234'),
    hemiSky: new THREE.Color('#8a9cc4'),
    hemiGround: new THREE.Color('#c97a3e'),
    sunIntensity: 3.15,
    hemiIntensity: 1.0,
    nightFactor: 0.05,
    dustColor: new THREE.Color('#c47d43'),
  },
  // 0.44 — Razor-Shadow Crimson Sunset
  {
    t: 0.44,
    skyZenith: new THREE.Color('#2a284c'),
    skyMid: new THREE.Color('#8f4645'),
    skyHorizon: new THREE.Color('#e36e3b'),
    sunColor: new THREE.Color('#ff8e52'),
    sandLit: new THREE.Color('#c86c43'),
    sandCrest: new THREE.Color('#e69a68'),
    sandShadow: new THREE.Color('#391d28'),
    bounceLight: new THREE.Color('#b04d2c'),
    hemiSky: new THREE.Color('#704d6c'),
    hemiGround: new THREE.Color('#8f482b'),
    sunIntensity: 2.85,
    hemiIntensity: 0.85,
    nightFactor: 0.28,
    dustColor: new THREE.Color('#9c4c2e'),
  },
  // 0.65 — Deep Indigo Moonlit Night
  {
    t: 0.65,
    skyZenith: new THREE.Color('#090d1f'),
    skyMid: new THREE.Color('#141e3c'),
    skyHorizon: new THREE.Color('#263358'),
    sunColor: new THREE.Color('#b7d2ff'), // Cool silver-blue moonlight
    sandLit: new THREE.Color('#5d6e8f'),
    sandCrest: new THREE.Color('#8ea5c9'),
    sandShadow: new THREE.Color('#13192b'),
    bounceLight: new THREE.Color('#2e4268'),
    hemiSky: new THREE.Color('#2d4375'),
    hemiGround: new THREE.Color('#1c2640'),
    sunIntensity: 1.65,
    hemiIntensity: 0.72,
    nightFactor: 1.0,
    dustColor: new THREE.Color('#32405e'),
  },
  // 0.84 — Ochre Rose Dawn
  {
    t: 0.84,
    skyZenith: new THREE.Color('#3f5885'),
    skyMid: new THREE.Color('#b8897e'),
    skyHorizon: new THREE.Color('#eda46b'),
    sunColor: new THREE.Color('#ffdfb0'),
    sandLit: new THREE.Color('#d69a67'),
    sandCrest: new THREE.Color('#f0c897'),
    sandShadow: new THREE.Color('#583735'),
    bounceLight: new THREE.Color('#c77946'),
    hemiSky: new THREE.Color('#7f90b8'),
    hemiGround: new THREE.Color('#ba7949'),
    sunIntensity: 2.85,
    hemiIntensity: 0.96,
    nightFactor: 0.14,
    dustColor: new THREE.Color('#b88255'),
  },
]

const _haboobHorizonTint = new THREE.Color('#7a4d2c')
const _haboobNightTint = new THREE.Color('#1c1f2e')
const _haboobTint = new THREE.Color()

export function createEnvironmentCycle(): EnvironmentCycle {
  // Start in iconic sunlit gold noon (~0.06) so first impression matches DUNEFALL's blazing dunes
  let timeOfDay = 0.06
  let targetTimeShift = 0 // Smoothly glides forward when monoliths are awakened

  // Haboob storm scheduler
  let stormCycleTimer = 38 // First subtle distant storm gathers ~60s in
  let stormActive = false
  let stormDuration = 34
  let stormAge = 0
  let lightningCooldown = 2.4
  let lightningFlash = 0
  let forcedStormPulse = 0

  // Storm rolls in from upwind (-WIND_DIR)
  const haboobDir = new THREE.Vector2(-WIND_DIR.x, -WIND_DIR.y).normalize()

  const state: EnvironmentState = {
    timeOfDay,
    phaseName: 'HIGH SUN',
    sunDir: new THREE.Vector3(-0.74, 0.39, -0.54).normalize(),
    sunColor: new THREE.Color('#fff1d0'),
    sunIntensity: 3.4,
    hemiSky: new THREE.Color('#8cb6df'),
    hemiGround: new THREE.Color('#d9934c'),
    hemiIntensity: 1.15,
    skyZenith: new THREE.Color('#6b97c4'),
    skyMid: new THREE.Color('#c8baa8'),
    skyHorizon: new THREE.Color('#e6b97d'),
    sandLit: new THREE.Color('#dfa969'),
    sandCrest: new THREE.Color('#edd09c'),
    sandShadow: new THREE.Color('#6c4428'),
    bounceLight: new THREE.Color('#d48942'),
    nightFactor: 0,
    haboobIntensity: 0,
    haboobWallDist: 0,
    haboobDir,
    lightningFlash: 0,
    dustColor: new THREE.Color('#c99459'),
  }

  const samplePalettes = (t: number) => {
    const wrapped = ((t % 1) + 1) % 1
    let idxA = PALETTES.length - 1
    let idxB = 0
    for (let i = 0; i < PALETTES.length; i++) {
      const next = (i + 1) % PALETTES.length
      const tA = PALETTES[i].t
      const tB = next === 0 ? 1.0 : PALETTES[next].t
      if (wrapped >= tA && wrapped <= tB) {
        idxA = i
        idxB = next
        break
      }
    }
    const pA = PALETTES[idxA]
    const pB = PALETTES[idxB]
    const tA = pA.t
    const tB = idxB === 0 ? 1.0 : pB.t
    const span = Math.max(0.0001, tB - tA)
    const u = Math.max(0, Math.min(1, (wrapped - tA) / span))
    const s = u * u * (3 - 2 * u)

    state.skyZenith.copy(pA.skyZenith).lerp(pB.skyZenith, s)
    state.skyMid.copy(pA.skyMid).lerp(pB.skyMid, s)
    state.skyHorizon.copy(pA.skyHorizon).lerp(pB.skyHorizon, s)
    state.sunColor.copy(pA.sunColor).lerp(pB.sunColor, s)
    state.sandLit.copy(pA.sandLit).lerp(pB.sandLit, s)
    state.sandCrest.copy(pA.sandCrest).lerp(pB.sandCrest, s)
    state.sandShadow.copy(pA.sandShadow).lerp(pB.sandShadow, s)
    state.bounceLight.copy(pA.bounceLight).lerp(pB.bounceLight, s)
    state.hemiSky.copy(pA.hemiSky).lerp(pB.hemiSky, s)
    state.hemiGround.copy(pA.hemiGround).lerp(pB.hemiGround, s)
    state.dustColor.copy(pA.dustColor).lerp(pB.dustColor, s)

    state.sunIntensity = THREE.MathUtils.lerp(pA.sunIntensity, pB.sunIntensity, s)
    state.hemiIntensity = THREE.MathUtils.lerp(pA.hemiIntensity, pB.hemiIntensity, s)
    state.nightFactor = THREE.MathUtils.lerp(pA.nightFactor, pB.nightFactor, s)

    if (wrapped < 0.34) state.phaseName = 'HIGH SUN'
    else if (wrapped < 0.56) state.phaseName = 'CRIMSON DUSK'
    else if (wrapped < 0.80) state.phaseName = 'INDIGO NIGHT'
    else state.phaseName = 'OCHRE DAWN'

    // Dynamic sun/moon arc: sweeps azimuth across the windward sky so slip faces keep razor-sharp shadow contrast!
    // Elevation dips low at crimson dusk (0.44) for dramatic long shadows, rises slightly as cool moon at night (0.65).
    const azimuth = -2.52 + wrapped * Math.PI * 1.15
    const dayElev =
      0.39 -
      0.23 * Math.exp(-Math.pow((wrapped - 0.45) / 0.13, 2)) -
      0.16 * Math.exp(-Math.pow((wrapped - 0.86) / 0.11, 2))
    const moonElev = 0.34
    const elev = THREE.MathUtils.lerp(dayElev, moonElev, state.nightFactor)
    const cosE = Math.cos(elev)
    state.sunDir
      .set(Math.cos(azimuth) * cosE, Math.max(0.16, Math.sin(elev)), Math.sin(azimuth) * cosE)
      .normalize()
  }

  samplePalettes(timeOfDay)

  return {
    state,

    advancePhaseOnAwakening(awakenedCount: number) {
      // Shift world epoch dramatically on each awakened monolith:
      // 1st -> Crimson Dusk, 2nd -> Indigo Night, 3rd -> Haboob Dawn, 4th -> High Sun/Storm, 5th -> Golden Ascension
      targetTimeShift += 0.215
      if (awakenedCount === 2 || awakenedCount === 4) {
        // Trigger an atmospheric approaching haboob wall as the pilgrimage intensifies
        forcedStormPulse = 1.0
        stormActive = true
        stormAge = 0
        stormDuration = 36
      }
    },

    update(dt, _time, onLightningCrack, cameraYaw = 0) {
      const clampedDt = Math.min(dt, 0.05)

      // Gentle ambient drift (~1 full desert day-night cycle every 8 minutes)
      // plus rapid smooth glide whenever a monolith shifts the sky
      const shiftStep = targetTimeShift * (1 - Math.exp(-1.1 * clampedDt))
      targetTimeShift -= shiftStep
      timeOfDay = (timeOfDay + clampedDt * 0.0021 + shiftStep) % 1.0
      state.timeOfDay = timeOfDay

      samplePalettes(timeOfDay)

      // Update approaching Haboob dust storm wall
      if (!stormActive) {
        stormCycleTimer -= clampedDt
        if (stormCycleTimer <= 0) {
          stormActive = true
          stormAge = 0
          stormDuration = 32 + Math.random() * 18
        }
      } else {
        stormAge += clampedDt
        if (stormAge >= stormDuration) {
          stormActive = false
          stormCycleTimer = 55 + Math.random() * 45
          forcedStormPulse = 0
        }
      }

      let targetHaboob = 0
      let wallDist = 0
      if (stormActive) {
        const u = stormAge / stormDuration // 0 -> 1
        // Wall looms on horizon (0..0.3), sweeps over (0.3..0.72), recedes (0.72..1.0)
        wallDist = Math.sin(Math.min(1, u * 1.15) * Math.PI)
        if (u < 0.28) {
          targetHaboob = THREE.MathUtils.smoothstep(u, 0.04, 0.28) * 0.85
        } else if (u < 0.72) {
          targetHaboob = 0.82 + 0.14 * Math.sin(u * 18.0)
        } else {
          targetHaboob = (1.0 - THREE.MathUtils.smoothstep(u, 0.72, 1.0)) * 0.85
        }
        if (forcedStormPulse > 0) {
          targetHaboob = Math.max(targetHaboob, wallDist * 0.88)
        }
      }

      state.haboobIntensity +=
        (targetHaboob - state.haboobIntensity) * (1 - Math.exp(-1.4 * clampedDt))
      state.haboobWallDist +=
        (wallDist - state.haboobWallDist) * (1 - Math.exp(-1.6 * clampedDt))

      // Blend dusty haboob atmosphere tint into horizon & directional light
      const hAmt = state.haboobIntensity
      if (hAmt > 0.01) {
        _haboobTint
          .copy(_haboobHorizonTint)
          .lerp(_haboobNightTint, state.nightFactor * 0.82)
        state.skyHorizon.lerp(_haboobTint, hAmt * 0.58)
        state.skyMid.lerp(_haboobTint, hAmt * 0.45)
        state.sunIntensity *= 1.0 - hAmt * 0.42
      }

      // Static lightning flickers inside rolling haboob dust walls (especially dramatic at dusk/night!)
      lightningFlash = Math.max(0, lightningFlash - clampedDt * 5.2)
      if (hAmt > 0.28) {
        lightningCooldown -= clampedDt
        if (lightningCooldown <= 0) {
          lightningCooldown = 2.6 + Math.random() * 5.5
          lightningFlash = 0.65 + Math.random() * 0.35
          if (onLightningCrack) {
            const stormAngle = Math.atan2(haboobDir.x, haboobDir.y)
            const sinY = Math.sin(cameraYaw)
            const cosY = Math.cos(cameraYaw)
            const relBearing = Math.atan2(
              Math.sin(stormAngle) * cosY - Math.cos(stormAngle) * sinY,
              -Math.sin(stormAngle) * sinY - Math.cos(stormAngle) * cosY
            )
            onLightningCrack(lightningFlash, relBearing)
          }
        }
      }
      state.lightningFlash = lightningFlash
    },
  }
}
