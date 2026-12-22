import * as THREE from 'three'
import { SUN_DIR } from './constants'
import type { Ground } from './outposts'
import { DISPLAY_COLOR_GLSL } from './displayColor'

/**
 * Boot prints pressed into the sand. A pool of flat decals laid on the dunes
 * where each foot lands; the print shape, tread and pressed-in shading are
 * drawn in the shader (no texture to download). Prints fade out over time, so
 * the trail behind you slowly blows away.
 */
export interface Footprints {
  mesh: THREE.InstancedMesh
  /** A foot came down at (x, z), facing yaw; side -1 / +1 for left / right. */
  add: (x: number, z: number, yaw: number, side: number, ground: Ground, time: number) => void
  /** A sand-walk slide: a foot dragged from (x0, z0) to (x1, z1), piling sand at the end. */
  addSlide: (x0: number, z0: number, x1: number, z1: number, ground: Ground, time: number) => void
  update: (time: number) => void
  dispose: () => void
}

const MAX_PRINTS = 140
const LIFETIME = 45
const PRINT_W = 0.15
const PRINT_L = 0.3
/** Width of a sand-walk slide mark (m) */
const SLIDE_W = 0.26

export function createFootprints(): Footprints {
  const geo = new THREE.PlaneGeometry(PRINT_W, PRINT_L)
  geo.rotateX(-Math.PI / 2)
  const born = new Float32Array(MAX_PRINTS).fill(-1e6)
  const flip = new Float32Array(MAX_PRINTS)
  // Slide marks: length in metres (0 = a boot print)
  const slideLen = new Float32Array(MAX_PRINTS)
  const bornAttr = new THREE.InstancedBufferAttribute(born, 1)
  const flipAttr = new THREE.InstancedBufferAttribute(flip, 1)
  const lenAttr = new THREE.InstancedBufferAttribute(slideLen, 1)
  for (const a of [bornAttr, flipAttr, lenAttr]) a.setUsage(THREE.DynamicDrawUsage)
  geo.setAttribute('aBorn', bornAttr)
  geo.setAttribute('aFlip', flipAttr)
  geo.setAttribute('aSlideLen', lenAttr)

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
    uniforms: {
      uTime: { value: 0 },
      uLifetime: { value: LIFETIME },
      uSunDir: { value: SUN_DIR.clone() },
    },
    vertexShader: /* glsl */ `
      attribute float aBorn;
      attribute float aFlip;
      attribute float aSlideLen;
      uniform float uTime;
      varying float vSlideLen;
      uniform float uLifetime;
      varying vec2 vUv;
      varying float vFade;
      varying vec3 vSunLocal;
      uniform vec3 uSunDir;
      void main() {
        vUv = uv - 0.5;
        vUv.x *= aFlip;
        vSlideLen = aSlideLen;
        float age = uTime - aBorn;
        vFade = (1.0 - smoothstep(uLifetime * 0.55, uLifetime, age)) * smoothstep(0.0, 0.08, age);
        // Sun direction in the print's own frame, so the pressed-in walls shade correctly
        mat3 m = mat3(instanceMatrix);
        vSunLocal = normalize(transpose(m) * uSunDir);
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        // The drawn dunes are interpolated between vertices, so they can sit a little
        // above the exact height. Slide the print toward the camera along the view ray:
        // same place on screen, but it wins the depth test against the sand.
        float dist = length(mv.xyz);
        mv.xyz *= max(0.0, 1.0 - 0.45 / max(dist, 0.5));
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      ${DISPLAY_COLOR_GLSL}
      varying vec2 vUv;
      varying float vFade;
      varying vec3 vSunLocal;
      varying float vSlideLen;

      float ellipse(vec2 p, vec2 r) {
        return (length(p / r) - 1.0) * min(r.x, r.y);
      }

      void main() {
        if (vFade <= 0.001) discard;
        vec2 p = vUv;
        float d;
        float rim;
        float tread;
        float inside;
        if (vSlideLen > 0.0) {
          // Slide mark, in a frame scaled so the quad is 1 x (length / width):
          // a shallow groove that widens toward the end (uv.y = -0.5), where the
          // pushed sand piles up into a crescent.
          float L = vSlideLen / ${SLIDE_W.toFixed(2)};
          vec2 q = vec2(p.x, p.y * L);
          float along = clamp(0.5 - q.y / L, 0.0, 1.0); // 0 at the start, 1 at the end
          float r = mix(0.14, 0.28, along);
          float yc = clamp(q.y, -0.5 * L + 0.5, 0.5 * L - 0.36);
          d = (length(q - vec2(0.0, yc)) - r) * 0.6;
          if (d > 0.12) discard;
          inside = smoothstep(0.01, -0.025, d) * (0.55 + 0.45 * along);
          float endPile = smoothstep(0.6, 0.95, along);
          rim = smoothstep(0.12, 0.03, d) * smoothstep(-0.005, 0.03, d) * (0.7 + endPile * 1.4);
          // Streaks dragged along the slide
          tread = step(0.62, fract(p.x * 9.0 + sin(q.y * 1.7) * 0.15)) * inside * 0.6;
        } else {
          // Boot sole: a broad forefoot and a heel, joined by the arch
          float fore = ellipse(p - vec2(0.03, 0.16), vec2(0.36, 0.27));
          float heel = ellipse(p - vec2(-0.01, -0.25), vec2(0.3, 0.2));
          float arch = ellipse(p - vec2(-0.09, -0.04), vec2(0.22, 0.2));
          d = min(min(fore, heel), arch + 0.012);
          if (d > 0.12) discard;

          inside = smoothstep(0.01, -0.025, d);
          // Raised lip of displaced sand around the print
          rim = smoothstep(0.12, 0.03, d) * smoothstep(-0.005, 0.03, d);
          // Tread bars across the sole
          tread = step(0.5, fract(p.y * 13.0 + abs(p.x) * 2.0)) * inside * step(d, -0.03);
        }

        // Pressed-in shading: the wall facing the sun is lit, the far wall in shadow
        vec2 slope = normalize(p + 1e-4);
        float sunSide = dot(slope, normalize(vSunLocal.xz + 1e-4));
        float wall = smoothstep(-0.05, 0.0, d) * inside;

        vec3 shadowCol = vec3(0.32, 0.2, 0.11);
        vec3 lightCol = vec3(1.0, 0.9, 0.72);
        float darken = inside * (0.4 + 0.14 * tread) + wall * max(0.0, -sunSide) * 0.3;
        float lighten = rim * 0.22 + wall * max(0.0, sunSide) * 0.18;
        vec3 col = mix(shadowCol, lightCol, lighten / max(darken + lighten, 1e-4));
        float alpha = clamp(darken + lighten, 0.0, 0.7) * vFade;
        gl_FragColor = vec4(paintDisplay(sRGBTransferOETF(vec4(col, 1.0)).rgb), alpha);
      }
    `,
  })

  const mesh = new THREE.InstancedMesh(geo, material, MAX_PRINTS)
  mesh.frustumCulled = false
  mesh.renderOrder = 1
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0)
  for (let i = 0; i < MAX_PRINTS; i++) mesh.setMatrixAt(i, hidden)

  let next = 0
  const _n = new THREE.Vector3()
  const _q = new THREE.Quaternion()
  const _qYaw = new THREE.Quaternion()
  const _up = new THREE.Vector3(0, 1, 0)
  const _pos = new THREE.Vector3()
  const _scale = new THREE.Vector3(1, 1, 1)
  const _m = new THREE.Matrix4()

  const place = (x: number, z: number, yaw: number, ground: Ground, time: number, side: number, len: number) => {
    ground.normal(x, z, _n)
    _q.setFromUnitVectors(_up, _n)
    _qYaw.setFromAxisAngle(_up, yaw)
    _q.multiply(_qYaw)
    _pos.set(x, ground.height(x, z) + 0.015, z)
    if (len > 0) _scale.set(SLIDE_W / PRINT_W, 1, len / PRINT_L)
    else _scale.set(1, 1, 1)
    _m.compose(_pos, _q, _scale)
    const i = next
    next = (next + 1) % MAX_PRINTS
    mesh.setMatrixAt(i, _m)
    born[i] = time
    flip[i] = side
    slideLen[i] = len
    mesh.instanceMatrix.needsUpdate = true
    bornAttr.needsUpdate = true
    flipAttr.needsUpdate = true
    lenAttr.needsUpdate = true
  }

  return {
    mesh,
    add(x, z, yaw, side, ground, time) {
      if (ground.isRock(x, z)) return
      place(x, z, yaw, ground, time, side, 0)
    },
    addSlide(x0, z0, x1, z1, ground, time) {
      const mx = (x0 + x1) * 0.5
      const mz = (z0 + z1) * 0.5
      if (ground.isRock(mx, mz) || ground.isRock(x1, z1)) return
      const len = Math.hypot(x1 - x0, z1 - z0)
      if (len < 0.2) return
      // Local +z points along the slide, so uv.y = -0.5 is the end of it
      place(mx, mz, Math.atan2(x1 - x0, z1 - z0), ground, time, 1, Math.min(len, 2.4))
    },
    update(time) {
      material.uniforms.uTime.value = time
    },
    dispose() {
      geo.dispose()
      material.dispose()
      mesh.dispose()
    },
  }
}
