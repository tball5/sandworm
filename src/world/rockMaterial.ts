import * as THREE from 'three'
import { SUN_DIR } from './constants'
import { DISPLAY_COLOR_GLSL, HAZE_GLSL } from './displayColor'

/** Strongest haze on far rock: outposts are landmarks, so they never fade out completely */
const MAX_HAZE = 0.3

export interface RockMaterials {
  /** Weathered stone: cracks, pitting and strata on top of the mesh's vertex colours */
  stone: THREE.MeshStandardMaterial
  /** Adds the desert haze to another outpost material */
  addHaze: (material: THREE.MeshStandardMaterial) => void
  setDust: (dustOcclude: number) => void
  dispose: () => void
}

export function createRockMaterials(low: boolean): RockMaterials {
  const uniforms = {
    uRockDetail: { value: null as THREE.Texture | null },
    uRockDetailOn: { value: 0 },
    uRockSunDir: { value: SUN_DIR.clone() },
    uRockDust: { value: 0 },
  }
  // Baked stone detail (tools/blender/textures.py): normal in rg, height in b
  const detail = new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}textures/rock_detail.webp`, () => {
    uniforms.uRockDetailOn.value = 1
  })
  detail.wrapS = THREE.RepeatWrapping
  detail.wrapT = THREE.RepeatWrapping
  detail.anisotropy = low ? 2 : 8
  uniforms.uRockDetail.value = detail

  const addWorldPos = (shader: THREE.WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRockPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRockPos = (modelMatrix * vec4(position, 1.0)).xyz;')
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        varying vec3 vRockPos;
        uniform sampler2D uRockDetail;
        uniform float uRockDetailOn;
        uniform vec3 uRockSunDir;
        uniform float uRockDust;
        ${DISPLAY_COLOR_GLSL}
        ${HAZE_GLSL}`
      )
      .replace(
        '#include <tonemapping_fragment>',
        /* glsl */ `
        vec3 toRock = vRockPos - cameraPosition;
        float rockDist = length(toRock);
        gl_FragColor.rgb = mix(
          gl_FragColor.rgb,
          fromDisplay(horizonSky(toRock / rockDist, uRockSunDir, uRockDust)),
          min(hazeAmount(rockDist, vRockPos.y, uRockDust), ${MAX_HAZE.toFixed(2)})
        );
        #include <tonemapping_fragment>`
      )
  }

  const stone = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, metalness: 0, flatShading: true })
  if (low) stone.defines = { ...stone.defines, ROCK_LOW: '' }
  stone.onBeforeCompile = (shader) => {
    addWorldPos(shader)
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
        // Detail projected along the three world axes, so it never stretches down a slope
        vec3 rockFace = normalize(cross(dFdx(vRockPos), dFdy(vRockPos)));
        vec3 rockW = pow(abs(rockFace), vec3(5.0));
        rockW /= rockW.x + rockW.y + rockW.z;
        vec3 rockBump = vec3(0.0);
        float rockHeight = 0.5;
        if (uRockDetailOn > 0.5) {
          vec3 q = vRockPos / 3.4;
          vec3 dX = texture2D(uRockDetail, q.zy).rgb;
          vec3 dY = texture2D(uRockDetail, q.xz).rgb;
          vec3 dZ = texture2D(uRockDetail, q.xy).rgb;
          rockHeight = dX.b * rockW.x + dY.b * rockW.y + dZ.b * rockW.z;
          dX.rg = dX.rg * 2.0 - 1.0; dY.rg = dY.rg * 2.0 - 1.0; dZ.rg = dZ.rg * 2.0 - 1.0;
          rockBump = vec3(0.0, dX.g, dX.r) * rockW.x + vec3(dY.r, 0.0, dY.g) * rockW.y + vec3(dZ.r, dZ.g, 0.0) * rockW.z;
          #ifndef ROCK_LOW
            // A second, larger and turned copy breaks up the repeat
            vec2 big = vec2(vRockPos.x * 0.8 + vRockPos.z * 0.6, vRockPos.z * 0.8 - vRockPos.x * 0.6) / 13.0;
            vec3 dB = texture2D(uRockDetail, big).rgb;
            rockHeight = mix(rockHeight, dB.b, 0.35);
            vec2 bigN = (dB.rg * 2.0 - 1.0) * 0.7 * rockW.y;
            rockBump += vec3(bigN.x * 0.8 - bigN.y * 0.6, 0.0, bigN.x * 0.6 + bigN.y * 0.8);
          #endif
          // Strata on the flanks: the same detail squashed into thin level beds
          float flank = smoothstep(0.02, 0.22, 1.0 - abs(rockFace.y));
          vec2 side = abs(rockFace.xz) + 1e-4;
          side = side * side / dot(side, side);
          vec3 bed = texture2D(uRockDetail, vec2(vRockPos.z * 0.031, vRockPos.y * 0.23)).rgb * side.x
                   + texture2D(uRockDetail, vec2(vRockPos.x * 0.031 + 0.4, vRockPos.y * 0.23)).rgb * side.y;
          rockBump *= 1.0 - 0.4 * flank;
          rockBump.y += (bed.g * 2.0 - 1.0) * 0.9 * flank;
          rockHeight = mix(rockHeight, bed.b, 0.72 * flank);
          // Cracks and hollows stay dark; worn high spots are paler
          diffuseColor.rgb *= mix(0.5, 1.28, smoothstep(0.08, 0.92, rockHeight));
        }`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nroughnessFactor *= mix(1.06, 0.84, rockHeight);'
      )
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `#include <normal_fragment_maps>
        normal = normalize(normal + (viewMatrix * vec4(rockBump, 0.0)).xyz * 0.85);`
      )
  }

  return {
    stone,
    addHaze(material) {
      material.onBeforeCompile = addWorldPos
    },
    setDust(dustOcclude) {
      uniforms.uRockDust.value = dustOcclude
    },
    dispose() {
      stone.dispose()
      detail.dispose()
    },
  }
}
