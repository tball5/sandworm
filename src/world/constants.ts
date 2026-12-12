import * as THREE from 'three'

// Prevailing sirocco wind blows along (+0.86, 0, +0.51) so steep slip faces face downwind (+X, +Z).
export const WIND_DIR = new THREE.Vector2(0.86, 0.51).normalize()
export const WIND_PERP = new THREE.Vector2(-WIND_DIR.y, WIND_DIR.x)

// Default midday sun direction (vector pointing TOWARD the sun)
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
