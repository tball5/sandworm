import * as THREE from 'three'
import { injectHaze } from '../world/surfaceHaze'

/** The worm stays readable far off: it's what players watch for */
const MAX_HAZE = 0.35
/** Close up it stays dark against the sunset instead of glowing with it */
const CLEAR_WITHIN = 130

export interface WormSkin {
  /** Add creased hide and caked sand to one of the worm model's materials */
  apply: (material: THREE.MeshStandardMaterial) => void
  /** Settles once the texture has loaded (or failed to) */
  ready: Promise<void>
  dispose: () => void
}

/**
 * Close-up detail for the Blender worm: old, creased hide over the baked colours, worn
 * shiny on the high spots, with sand packed into the creases and lying on top.
 */
export function createWormSkin(low: boolean): WormSkin {
  const uniforms = {
    uHide: { value: null as THREE.Texture | null },
    uHideOn: { value: 0 },
  }
  // Baked hide detail (tools/blender/textures.py): normal in rg, height in b
  let settle = () => {}
  const ready = new Promise<void>((resolve) => (settle = resolve))
  const hide = new THREE.TextureLoader().load(
    `${import.meta.env.BASE_URL}textures/worm_hide.webp`,
    () => {
      uniforms.uHideOn.value = 1
      settle()
    },
    undefined,
    () => settle()
  )
  hide.wrapS = THREE.RepeatWrapping
  hide.wrapT = THREE.RepeatWrapping
  hide.anisotropy = low ? 2 : 8
  uniforms.uHide.value = hide

  const patch = (shader: THREE.WebGLProgramParametersWithUniforms) => {
    injectHaze(shader, MAX_HAZE, CLEAR_WITHIN)
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vRing;')
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `#include <begin_vertex>
        // Shifts the pattern per body ring, so neighbours don't match
        #ifdef USE_INSTANCING
          vRing = float(gl_InstanceID);
        #else
          vRing = 0.0;
        #endif`
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        uniform sampler2D uHide;
        uniform float uHideOn;
        varying float vRing;`
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
        vec3 hideNormal = vec3(0.0);
        float hideHeight = 0.6;
        float sandCover = 0.0;
        #ifdef USE_NORMALMAP_TANGENTSPACE
        if (uHideOn > 0.5) {
          vec2 huv = vNormalMapUv * vec2(1.0, 0.8) + vec2(0.0, vRing * 0.37);
          vec3 h1 = texture2D(uHide, huv).rgb;
          hideNormal.xy = h1.rg * 2.0 - 1.0;
          hideHeight = h1.b;
          #ifndef HIDE_LOW
            // Finer copy for when you're standing on it
            vec3 h2 = texture2D(uHide, huv * vec2(3.0, 3.0) + 0.31).rgb;
            float near = 1.0 - smoothstep(18.0, 70.0, length(vViewPosition));
            hideNormal.xy += (h2.rg * 2.0 - 1.0) * 0.55 * near;
            hideHeight = mix(hideHeight, h2.b, 0.3 * near);
          #endif
          diffuseColor.rgb *= mix(0.55, 1.3, smoothstep(0.05, 0.95, hideHeight));

          // Sand settles on whatever faces up and stays packed in the creases
          vec3 up = normalize(cross(dFdx(vSurfacePos), dFdy(vSurfacePos)) + vec3(0.0, 1e-9, 0.0));
          float lie = smoothstep(0.35, 0.95, up.y + (0.55 - hideHeight) * 0.7);
          sandCover = clamp(lie * 0.55 + (1.0 - smoothstep(0.08, 0.3, hideHeight)) * 0.12, 0.0, 0.7);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.60, 0.43, 0.25), sandCover);
        }
        #endif`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor * mix(1.1, 0.72, hideHeight), 0.97, sandCover);`
      )
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `#include <normal_fragment_maps>
        #ifdef USE_NORMALMAP_TANGENTSPACE
          normal = normalize(normal + tbn * hideNormal * (1.0 - sandCover * 0.55) * 0.9);
        #endif`
      )
  }

  const applied = new Set<THREE.Material>()
  return {
    ready,
    apply(material) {
      if (applied.has(material)) return
      applied.add(material)
      if (low) material.defines = { ...material.defines, HIDE_LOW: '' }
      material.onBeforeCompile = patch
      material.needsUpdate = true
    },
    dispose() {
      hide.dispose()
    },
  }
}
