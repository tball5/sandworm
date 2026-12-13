import * as THREE from 'three'
import { SUN_DIR } from './constants'
import type { Ground } from './outposts'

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
  update: (time: number) => void
  dispose: () => void
}

const MAX_PRINTS = 140
const LIFETIME = 45
const PRINT_W = 0.15
const PRINT_L = 0.3

export function createFootprints(): Footprints {
  const geo = new THREE.PlaneGeometry(PRINT_W, PRINT_L)
  geo.rotateX(-Math.PI / 2)
  const born = new Float32Array(MAX_PRINTS).fill(-1e6)
  const flip = new Float32Array(MAX_PRINTS)
  const bornAttr = new THREE.InstancedBufferAttribute(born, 1)
  const flipAttr = new THREE.InstancedBufferAttribute(flip, 1)
  bornAttr.setUsage(THREE.DynamicDrawUsage)
  flipAttr.setUsage(THREE.DynamicDrawUsage)
  geo.setAttribute('aBorn', bornAttr)
  geo.setAttribute('aFlip', flipAttr)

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
      uniform float uTime;
      uniform float uLifetime;
      varying vec2 vUv;
      varying float vFade;
      varying vec3 vSunLocal;
      uniform vec3 uSunDir;
      void main() {
        vUv = uv - 0.5;
        vUv.x *= aFlip;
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
      varying vec2 vUv;
      varying float vFade;
      varying vec3 vSunLocal;

      float ellipse(vec2 p, vec2 r) {
        return (length(p / r) - 1.0) * min(r.x, r.y);
      }

      void main() {
        if (vFade <= 0.001) discard;
        // Boot sole: a broad forefoot and a heel, joined by the arch
        vec2 p = vUv * vec2(1.0, 1.0);
        float fore = ellipse(p - vec2(0.03, 0.16), vec2(0.36, 0.27));
        float heel = ellipse(p - vec2(-0.01, -0.25), vec2(0.3, 0.2));
        float arch = ellipse(p - vec2(-0.09, -0.04), vec2(0.22, 0.2));
        float d = min(min(fore, heel), arch + 0.012);
        if (d > 0.12) discard;

        float inside = smoothstep(0.01, -0.025, d);
        // Raised lip of displaced sand around the print
        float rim = smoothstep(0.12, 0.03, d) * smoothstep(-0.005, 0.03, d);
        // Tread bars across the sole
        float tread = step(0.5, fract(p.y * 13.0 + abs(p.x) * 2.0)) * inside * step(d, -0.03);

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
        gl_FragColor = vec4(col, alpha);
        #include <colorspace_fragment>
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

  return {
    mesh,
    add(x, z, yaw, side, ground, time) {
      if (ground.isRock(x, z)) return
      ground.normal(x, z, _n)
      _q.setFromUnitVectors(_up, _n)
      _qYaw.setFromAxisAngle(_up, yaw)
      _q.multiply(_qYaw)
      _pos.set(x, ground.height(x, z) + 0.015, z)
      _m.compose(_pos, _q, _scale)
      const i = next
      next = (next + 1) % MAX_PRINTS
      mesh.setMatrixAt(i, _m)
      born[i] = time
      flip[i] = side
      mesh.instanceMatrix.needsUpdate = true
      bornAttr.needsUpdate = true
      flipAttr.needsUpdate = true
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
