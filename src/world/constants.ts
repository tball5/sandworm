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
  /** Seconds the worm listens to a thumping pump before it commits and comes */
  lureDelay: 12,
  listenSpeed: 20,
  approachSpeed: 36,
  approachSpeedClose: 46,
  approachCloseRange: 150,
  /** Footstep noise (0..1) at which the worm hears a player on sand, and below which it loses them */
  hearNoise: 0.7,
  loseNoise: 0.35,
  /** Seconds of quiet before a hunting worm gives up */
  loseGrace: 1.2,
  huntSpeed: 34,
  /** Within this distance a hunting worm commits to the player's current spot and lunges there */
  huntCommitRange: 45,
  /** Players this close to an ambush eruption on sand are swallowed */
  swallowRadius: 13,
  funnelRange: 140,
  breachTriggerRange: 15,
  /** Length of the above-ground breach arc along the path parameter */
  breachArcLength: 190,
  /** After the slam the worm U-turns underground with this radius... */
  uTurnRadius: 16,
  /** ...then runs this far back toward the breach before resurfacing stunned, near the player */
  resurfaceRun: 45,
  stunDuration: 18,
  stunSpeedStart: 5,
  stunSpeedEnd: 9,
  /** Reach beyond a segment's radius within which the player can hook on */
  mountReach: 5,
  /** Reach beyond the head's radius within which the maw throws the player */
  mawReach: 1.5,
  diveSpeed: 26,
  /** Clearance a surfaced worm keeps from outpost rock */
  outpostClearance: 22,
  /** Clearance an underground worm (and its wake) keeps from outpost rock */
  outpostClearanceUnderground: 6,
  /** The pump can't be planted closer than this to the foot of an outpost's rock */
  pumpRockClearance: 25,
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
  /** Sideways speed when jumping off the worm's flank (carried through the air, so you land well clear) */
  vaultSide: 32,
  /** Sideways push when jumping off with the chute (it lifts you clear) */
  chuteSide: 9,
  vaultUp: 17,
} as const

/** The small chute pulled when you jump off the worm, and the glide down. */
export const CHUTE_TUNING = {
  /** Upward yank as the chute snaps open, lifting you clear of the worm (m/s) */
  lift: 9,
  /** Seconds from the jump until the canopy is fully open */
  openTime: 0.45,
  /** Glide airspeed: normal, diving (W) and flaring (S) (m/s) */
  airspeed: 10,
  diveSpeed: 15,
  flareSpeed: 6,
  /** Sink rate: normal, diving and flaring (m/s) */
  sink: 2.4,
  diveSink: 5.5,
  flareSink: 1.3,
  /** Turn rate at full steer (rad/s) */
  turnRate: 1.3,
} as const

/** On-foot movement tuning: walking, the short sprint and the quiet sand walk. */
export const MOVE_TUNING = {
  walkSpeed: 7.4,
  /** Walking while winded (sprint stamina empty) */
  windedWalkSpeed: 6.2,
  /** Seconds of sprint from full stamina */
  sprintSeconds: 3.5,
  /** Seconds after letting go of sprint before stamina starts coming back */
  sprintRecoverDelay: 0.8,
  /** Seconds to refill stamina from empty */
  sprintRecoverSeconds: 6,
  /** After running dry you can't sprint again until stamina is back to this fraction */
  windedUntil: 0.4,
  /** Sand walk: forward speed, and sideways slide speed at the middle of each step (m/s) */
  sandWalkSpeed: 3.6,
  sandWalkLateral: 2.4,
  /** Footstep noise (0..1) each gait settles toward on sand */
  walkNoise: 0.85,
  loudNoise: 1,
  sandWalkNoise: 0.1,
  /** Gliding down a slip face: soft, quieter than walking */
  glideNoise: 0.2,
  /** Per-second rise of footstep noise: walking creeps up, sprinting and sliding shoot up */
  walkNoiseRise: 0.12,
  loudNoiseRise: 0.45,
} as const

/** Strength of all camera shake (pump thumps, tremor, breaches); 1 = original */
export const CAMERA_SHAKE = 0.5
