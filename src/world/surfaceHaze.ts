import * as THREE from 'three'
import { SUN_DIR } from './constants'
import { DISPLAY_COLOR_GLSL, HAZE_GLSL } from './displayColor'

/** How much breach dust hangs in the air, shared by every hazed material */
const dustUniform = { value: 0 }
const sunUniform = { value: SUN_DIR.clone() }

export function setHazeDust(dustOcclude: number) {
  dustUniform.value = dustOcclude
}

/**
 * Patches a standard material's shader so it fades into the desert haze with distance,
 * and gives both stages `vSurfacePos` (world position). `maxHaze` caps the fade for
 * things players need to see from afar; `clearWithin` keeps them free of it up close (m).
 */
export function injectHaze(shader: THREE.WebGLProgramParametersWithUniforms, maxHaze: number, clearWithin = 0) {
  shader.uniforms.uHazeSunDir = sunUniform
  shader.uniforms.uHazeDust = dustUniform
  shader.uniforms.uMaxHaze = { value: maxHaze }
  shader.uniforms.uHazeFrom = { value: clearWithin }
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vSurfacePos;')
    .replace(
      '#include <begin_vertex>',
      /* glsl */ `#include <begin_vertex>
      vec4 surfacePos = vec4(position, 1.0);
      #ifdef USE_INSTANCING
        surfacePos = instanceMatrix * surfacePos;
      #endif
      vSurfacePos = (modelMatrix * surfacePos).xyz;`
    )
  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      /* glsl */ `#include <common>
      varying vec3 vSurfacePos;
      uniform vec3 uHazeSunDir;
      uniform float uHazeDust;
      uniform float uMaxHaze;
      uniform float uHazeFrom;
      ${DISPLAY_COLOR_GLSL}
      ${HAZE_GLSL}`
    )
    .replace(
      '#include <tonemapping_fragment>',
      /* glsl */ `
      vec3 toSurface = vSurfacePos - cameraPosition;
      float surfaceDist = length(toSurface);
      gl_FragColor.rgb = mix(
        gl_FragColor.rgb,
        fromDisplay(horizonSky(toSurface / surfaceDist, uHazeSunDir, uHazeDust)),
        min(hazeAmount(max(surfaceDist - uHazeFrom, 0.0), vSurfacePos.y, uHazeDust), uMaxHaze)
      );
      #include <tonemapping_fragment>`
    )
}
