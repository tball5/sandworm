import * as THREE from 'three'

// Sun sits low-to-mid in the sky to cast razor-sharp shadows down the steep leeward slip faces
// Wind blows predominantly along (+0.86, 0, +0.51) so slip faces face downwind (+X, +Z).
// Placing the sun behind the windward side (-X, +Y, -Z) puts every steep slip face in deep shadow.
export const WIND_DIR = new THREE.Vector2(0.86, 0.51).normalize()
export const WIND_PERP = new THREE.Vector2(-WIND_DIR.y, WIND_DIR.x)

// Sun direction (vector pointing TOWARD the sun)
export const SUN_DIR = new THREE.Vector3(-0.74, 0.39, -0.54).normalize()

export const WORLD_COLORS = {
  skyZenith: new THREE.Color('#6b97c4'),      // Pale dusty blue
  skyMid: new THREE.Color('#c8baa8'),         // Bleached desert air
  skyHorizon: new THREE.Color('#e6b97d'),     // Warm amber / ochre haze
  sunColor: new THREE.Color('#fff1d0'),       // Blazing sun
  sandLit: new THREE.Color('#dfa969'),        // Sunlit warm silica gold
  sandCrest: new THREE.Color('#edd09c'),      // Bleached wind-swept ridge sand
  sandShadow: new THREE.Color('#6c4428'),     // Deep warm shadow tone
  bounceLight: new THREE.Color('#d48942'),    // Warm golden bounce light in troughs
  fogColor: new THREE.Color('#e2b882'),       // Sun-bleached ochre horizon haze
}

export const TERRAIN_CONFIG = {
  // Inner high-resolution mesh follows player smoothly, snapped to cell grid
  innerSize: 260,
  innerSegments: 200,
  // Mid detail ring extends outward seamlessly
  midSize: 900,
  midSegments: 180,
  // Far horizon skirt stretches to 2600m so the desert feels truly endless
  farSize: 2600,
  farSegments: 130,
}

/**
 * Sand worm gameplay tuning. Distances in meters, speeds in m/s, times in seconds.
 * Visual-only numbers (particle counts, colors) stay next to the code that uses them.
 */
export const WORM_TUNING = {
  patrolSpeed: 28,
  patrolOrbitRadius: 215,
  patrolOrbitWobble: 58,
  approachSpeed: 44,
  approachSpeedClose: 54,
  approachCloseRange: 150,
  funnelRange: 140,
  breachTriggerRange: 15,
  /** Length of the above-ground breach arc along the path parameter */
  breachArcLength: 190,
  /** After the slam the worm U-turns underground with this radius and resurfaces stunned */
  uTurnRadius: 24,
  stunDuration: 15,
  stunSpeedStart: 4,
  stunSpeedEnd: 11,
  /** How fast a stunned worm turns toward the player (rad/s) */
  stunTurnRate: 0.32,
  /** Reach beyond a segment's radius within which the player can hook on */
  mountReach: 3.5,
  /** Reach beyond the head's radius within which the maw throws the player */
  mawReach: 3.0,
  diveSpeed: 26,
} as const

/** Worm riding tuning. */
export const RIDE_TUNING = {
  cruiseSpeed: 36,
  spurSpeed: 50,
  reinSpeed: 24,
  /** Turn rate at full steer (rad/s) */
  turnRate: 0.75,
  /** Seconds of stamina at cruise speed */
  duration: 30,
  spurDrain: 2.0,
  reinDrain: 0.6,
  /** Stamina fraction below which the HUD warns that the worm is about to dive */
  warnThreshold: 0.25,
  vaultForward: 22,
  vaultUp: 15,
} as const
