import { WORLD_COLORS } from './constants'

/** Renderer exposure. fromDisplay() below undoes it, so change it only here. */
export const EXPOSURE = 1.08

/**
 * The sky, dust and particles are painted in final screen colours, while the sand, rock
 * and models are lit and then tone mapped. These helpers let the two mix:
 *
 * - fromDisplay(c): the scene colour that tone mapping turns into the screen colour c
 *   (the inverse of three's ACES curve and sRGB encoding).
 * - paintDisplay(c): what a shader painting screen colours must write. Straight to the
 *   canvas that is c itself; into the post-processing buffer (where three leaves
 *   TONE_MAPPING undefined, because tone mapping happens at the end) it is fromDisplay(c).
 */
export const DISPLAY_COLOR_GLSL = /* glsl */ `
  vec3 fromDisplay(vec3 c) {
    // The curve is very steep near white; stop short so bright sky doesn't explode
    c = clamp(c, vec3(0.0), vec3(0.975, 0.955, 0.90));
    c = mix(pow((c + 0.055) / 1.055, vec3(2.4)), c / 12.92, vec3(lessThanEqual(c, vec3(0.04045))));
    const mat3 fromOutput = mat3(
      0.643038, 0.059269, 0.005962,
      0.311187, 0.931436, 0.063929,
      0.045775, 0.009295, 0.930118);
    const mat3 fromInput = mat3(
      1.764741, -0.147028, -0.036337,
      -0.675778, 1.160252, -0.162436,
      -0.088963, -0.013224, 1.198773);
    vec3 y = clamp(fromOutput * c, 0.0, 0.985);
    vec3 qa = 1.0 - 0.983729 * y;
    vec3 qb = 0.0245786 - 0.4329510 * y;
    vec3 qc = -(0.000090537 + 0.238081 * y);
    vec3 v = (-qb + sqrt(max(qb * qb - 4.0 * qa * qc, 0.0))) / (2.0 * qa);
    return max(fromInput * v, 0.0) * ${(0.6 / EXPOSURE).toFixed(6)};
  }

  vec3 paintDisplay(vec3 c) {
    #ifdef TONE_MAPPING
      return c;
    #else
      return fromDisplay(c);
    #endif
  }
`

const rgb = (c: { r: number; g: number; b: number }) =>
  `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`

/**
 * Screen colours of the sky's glow, shared by the sky and by everything that fades into
 * it with distance, so far dunes and rock melt into the sky right behind them.
 */
export const HAZE_GLSL = /* glsl */ `
  float sunVisibilityIn(float dust) {
    return 1.0 - clamp(dust * 0.62, 0.0, 0.72);
  }

  // Glow around the sun: a wide warm veil and a tighter bright core
  vec3 sunHalo(float sunDot) {
    return ${rgb(WORLD_COLORS.sunColor)} * (pow(sunDot, 12.0) * 0.30 + pow(sunDot, 90.0) * 0.42 + pow(sunDot, 900.0) * 0.5);
  }

  vec3 dustWash(vec3 sky, float dust, float amount) {
    return mix(sky, vec3(0.76, 0.54, 0.32), clamp(dust * 0.48, 0.0, 0.55) * amount);
  }

  // The sky at the horizon in the (level) direction of dir
  vec3 horizonSky(vec3 dir, vec3 sunDir, float dust) {
    vec3 level = normalize(vec3(dir.x, 0.0, dir.z) + 1e-5);
    float s = max(dot(level, sunDir), 0.0);
    vec3 sky = ${rgb(WORLD_COLORS.skyHorizon)} + vec3(0.32, 0.16, 0.04) * (0.45 + 0.55 * s * s);
    sky += sunHalo(s) * sunVisibilityIn(dust);
    return dustWash(sky, dust, 1.0);
  }

  // How much haze lies between the camera and a point camDist away
  float hazeAmount(float camDist, float worldY, float dust) {
    float density = 0.00145 + dust * 0.00135;
    float heightFog = exp(-max(worldY + 18.0, 0.0) * 0.018);
    return 1.0 - exp(-pow(camDist * density, 1.38) * (0.72 + 0.45 * heightFog));
  }
`
