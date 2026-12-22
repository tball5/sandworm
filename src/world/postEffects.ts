import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { SUN_DIR } from './constants'

/**
 * Layer for airborne dust and sand. Contact shading is worked out from the solid scene
 * and applied before this layer is drawn, so it never shows through a dust cloud.
 */
export const DUST_LAYER = 1

/** Contact shading fades out by this distance (m) */
const SHADE_RANGE = 75

const QUAD_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`

/** Half-resolution contact shading: r = open to the sky, g = open to the sun, b = view depth. */
const SHADE_FRAGMENT = /* glsl */ `
  #define AO_SAMPLES 14
  #define SUN_STEPS 12
  uniform highp sampler2D uDepth;
  uniform mat4 uProjection;
  uniform mat4 uProjectionInverse;
  uniform vec3 uSunView;

  // View position of a whole depth pixel. Never sampled in between: half-resolution pixels
  // sit on the corners of four depth pixels, where the pick would be arbitrary.
  vec3 viewPos(ivec2 px) {
    ivec2 size = textureSize(uDepth, 0);
    px = clamp(px, ivec2(0), size - 1);
    vec2 uv = (vec2(px) + 0.5) / vec2(size);
    vec4 p = uProjectionInverse * vec4(vec3(uv, texelFetch(uDepth, px, 0).r) * 2.0 - 1.0, 1.0);
    return p.xyz / p.w;
  }

  void main() {
    vec2 size = vec2(textureSize(uDepth, 0));
    // One in from the border, so all four neighbours exist
    ivec2 px = clamp(ivec2(gl_FragCoord.xy) * 2, ivec2(1), ivec2(size) - 2);
    vec2 here = (vec2(px) + 0.5) / size;
    vec3 P = viewPos(px);
    float z = -P.z;
    gl_FragColor = vec4(1.0, 1.0, min(z, 4000.0), 1.0);
    if (z > ${SHADE_RANGE.toFixed(1)}) return;

    // Surface normal from depth, taking the nearer neighbour so edges stay clean
    vec3 r = viewPos(px + ivec2(1, 0)), l = viewPos(px - ivec2(1, 0));
    vec3 u = viewPos(px + ivec2(0, 1)), d = viewPos(px - ivec2(0, 1));
    vec3 dx = abs(r.z - P.z) < abs(l.z - P.z) ? r - P : P - l;
    vec3 dy = abs(u.z - P.z) < abs(d.z - P.z) ? u - P : P - d;
    vec3 N = normalize(cross(dx, dy));
    float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));

    // Ambient occlusion: how much nearby geometry covers the sky
    float radius = clamp(z * 0.06, 0.45, 2.2);
    float covered = 0.0;
    float taken = 0.0;
    for (int i = 0; i < AO_SAMPLES; i++) {
      float f = (float(i) + noise) / float(AO_SAMPLES);
      float a = float(i) * 2.39996 + noise * 6.2831;
      vec2 offset = vec2(cos(a), sin(a)) * f * radius * vec2(uProjection[0][0], uProjection[1][1]) * 0.5 / z;
      vec2 uv = here + offset;
      // Nothing is known beyond the screen edge
      if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) continue;
      taken += 1.0;
      vec3 v = viewPos(ivec2(uv * size)) - P;
      float len = length(v) + 1e-4;
      covered += max(0.0, (dot(v, N) - 0.003 * z) / len - 0.14) * smoothstep(radius * 1.3, radius * 0.3, len);
    }
    float open = clamp(1.0 - covered / max(taken, 1.0) * 2.6, 0.0, 1.0);

    // Contact shadow: a short march toward the sun, for gaps the shadow map is too coarse to
    // see. Only on sun-facing surfaces close by; anywhere else would be darkened twice.
    float sun = 1.0;
    float facing = smoothstep(0.0, 0.15, dot(N, uSunView)) * (1.0 - smoothstep(18.0, 40.0, z));
    if (facing > 0.01) {
      float reach = clamp(z * 0.05, 0.35, 1.4);
      vec3 start = P + N * z * 0.0022;
      for (int i = 0; i < SUN_STEPS; i++) {
        float t = (float(i) + noise) / float(SUN_STEPS);
        vec3 q = start + uSunView * reach * t;
        vec4 clip = uProjection * vec4(q, 1.0);
        vec2 uv = clip.xy / clip.w * 0.5 + 0.5;
        if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) break;
        float behind = viewPos(ivec2(uv * size)).z - q.z;
        if (behind > 0.012 + z * 0.0012 && behind < 0.35) {
          sun = mix(0.52, 1.0, t * 0.6);
          break;
        }
      }
      sun = mix(1.0, sun, facing);
    }

    float fade = 1.0 - smoothstep(35.0, ${SHADE_RANGE.toFixed(1)}, z);
    gl_FragColor.rg = mix(vec2(1.0), vec2(open, sun), fade);
  }
`

/** Smooths the noise out of the shading without crossing depth edges; multiplied onto the scene. */
const APPLY_FRAGMENT = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D uShade;
  uniform vec2 uTexel;
  void main() {
    vec4 centre = texture2D(uShade, vUv);
    vec2 sum = centre.rg;
    float weight = 1.0;
    for (int x = -1; x <= 1; x++) {
      for (int y = -1; y <= 1; y++) {
        if (x == 0 && y == 0) continue;
        vec4 s = texture2D(uShade, vUv + vec2(float(x), float(y)) * uTexel * 1.25);
        float w = exp(-abs(s.b - centre.b) / (0.02 * centre.b + 0.02));
        sum += s.rg * w;
        weight += w;
      }
    }
    sum /= weight;
    // Occluded sand and cloth still glow warm from light bouncing around them
    gl_FragColor = vec4(mix(vec3(0.42, 0.27, 0.18), vec3(1.0), sum.r) * sum.g, 1.0);
  }
`

/** Draws the scene with contact shading into the composer's buffer. */
class ScenePass extends Pass {
  private readonly scene: THREE.Scene
  private readonly camera: THREE.PerspectiveCamera
  private readonly shadeTarget = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false })
  private readonly shade = new FullScreenQuad(
    new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uDepth: { value: null },
        uProjection: { value: new THREE.Matrix4() },
        uProjectionInverse: { value: new THREE.Matrix4() },
        uSunView: { value: new THREE.Vector3() },
      },
      vertexShader: QUAD_VERTEX,
      fragmentShader: SHADE_FRAGMENT,
    })
  )
  private readonly apply = new FullScreenQuad(
    new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      transparent: true,
      blending: THREE.MultiplyBlending,
      premultipliedAlpha: true,
      uniforms: { uShade: { value: this.shadeTarget.texture }, uTexel: { value: new THREE.Vector2() } },
      vertexShader: QUAD_VERTEX,
      fragmentShader: APPLY_FRAGMENT,
    })
  )

  constructor(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    super()
    this.scene = scene
    this.camera = camera
    this.needsSwap = false
  }

  override setSize(width: number, height: number) {
    const w = Math.max(1, Math.ceil(width / 2))
    const h = Math.max(1, Math.ceil(height / 2))
    this.shadeTarget.setSize(w, h)
    ;(this.apply.material as THREE.ShaderMaterial).uniforms.uTexel.value.set(1 / w, 1 / h)
  }

  override render(renderer: THREE.WebGLRenderer, _write: THREE.WebGLRenderTarget, target: THREE.WebGLRenderTarget) {
    const { scene, camera } = this
    const layers = camera.layers.mask
    // Every step draws onto the one before it
    const autoClear = renderer.autoClear
    renderer.autoClear = false

    // 1. Everything solid
    camera.layers.disable(DUST_LAYER)
    renderer.setRenderTarget(target)
    renderer.clear()
    renderer.render(scene, camera)

    // 2. Contact shading from its depth, multiplied on
    const u = (this.shade.material as THREE.ShaderMaterial).uniforms
    u.uDepth.value = target.depthTexture
    u.uProjection.value.copy(camera.projectionMatrix)
    u.uProjectionInverse.value.copy(camera.projectionMatrixInverse)
    u.uSunView.value.copy(SUN_DIR).transformDirection(camera.matrixWorldInverse)
    renderer.setRenderTarget(this.shadeTarget)
    this.shade.render(renderer)
    renderer.setRenderTarget(target)
    this.apply.render(renderer)

    // 3. Airborne dust on top, against the same depth. The shadow map and matrices are
    // already up to date, and a background colour would wipe the picture.
    const background = scene.background
    const shadowAutoUpdate = renderer.shadowMap.autoUpdate
    scene.background = null
    scene.matrixWorldAutoUpdate = false
    renderer.shadowMap.autoUpdate = false
    camera.layers.set(DUST_LAYER)
    renderer.render(scene, camera)
    camera.layers.mask = layers
    renderer.shadowMap.autoUpdate = shadowAutoUpdate
    scene.matrixWorldAutoUpdate = true
    scene.background = background
    renderer.autoClear = autoClear
  }

  override dispose() {
    this.shadeTarget.dispose()
    for (const quad of [this.shade, this.apply]) {
      quad.material.dispose()
      quad.dispose()
    }
  }
}

export interface PostEffects {
  setSize: (width: number, height: number, pixelRatio: number) => void
  render: () => void
  dispose: () => void
}

/** Contact shading and a soft glow around the sun, for devices with a real graphics card. */
export function createPostEffects(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera
): PostEffects {
  const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 })
  target.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType)
  const composer = new EffectComposer(renderer, target)
  const scenePass = new ScenePass(scene, camera)
  const bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.045, 0.35, 1.6)
  // Tone maps to the screen. Nothing follows it, so the buffers never need to swap and
  // the composer's second one is never allocated.
  const output = new OutputPass()
  output.needsSwap = false
  composer.addPass(scenePass)
  composer.addPass(bloom)
  composer.addPass(output)
  return {
    setSize(width, height, pixelRatio) {
      composer.setPixelRatio(pixelRatio)
      composer.setSize(width, height)
    },
    render: () => composer.render(),
    dispose() {
      scenePass.dispose()
      bloom.dispose()
      output.dispose()
      composer.renderTarget1.depthTexture?.dispose()
      composer.renderTarget2.depthTexture?.dispose()
      composer.dispose()
    },
  }
}
