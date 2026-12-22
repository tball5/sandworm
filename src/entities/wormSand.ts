import * as THREE from 'three'
import { SUN_DIR } from '../world/constants'
import { DISPLAY_COLOR_GLSL } from '../world/displayColor'

/**
 * Falling sheets of sand for the breach: curtains pouring off the airborne body, and the
 * crown thrown up where it bursts out and slams back in. Both are thin surfaces whose
 * shader tears them into streams that fall under gravity.
 */
export interface WormSand {
  group: THREE.Group
  /** Throw up a crown of sand at a point; `power` 1 is the eruption */
  burst: (x: number, y: number, z: number, dirX: number, dirZ: number, radius: number, power: number) => void
  /**
   * Hang curtains off the body. For each ring, `ring(i, out)` fills in where it is and
   * how much sand it is shedding (0 hides it).
   */
  updateCurtains: (ring: (i: number, out: CurtainRing) => void) => void
  hideCurtains: () => void
  update: (dt: number, time: number, dustOcclude: number) => void
  dispose: () => void
}

export interface CurtainRing {
  position: THREE.Vector3
  /** Unit vector to the ring's side, level with the ground */
  side: THREE.Vector3
  /** Unit vector from the ring's centre toward its back */
  up: THREE.Vector3
  /** The body's velocity (m/s): shed sand keeps some of it */
  velocity: THREE.Vector3
  radius: number
  amount: number
}

const GRAVITY = 15
/** Seconds of fall a curtain covers from top to bottom */
const FALL_TIME = 1.75
/** Rows down each curtain */
const ROWS = 8

const SHEET_FRAGMENT = /* glsl */ `
  ${DISPLAY_COLOR_GLSL}
  uniform float uTime;
  uniform float uDust;
  uniform vec3 uSunDir;
  varying vec2 vStream; // x: metres along the sheet, y: seconds since the sand let go
  varying float vAmount;
  varying float vFade;
  varying float vEdge; // 0 at a sheet's ragged rim .. 1 inside it
  varying vec3 vPos;

  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.5);
    return fract(p.x * p.y);
  }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
               mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
  }

  void main() {
    if (vAmount < 0.01) discard;
    // Sand that let go at the same moment stays together: the pattern rides on release time
    float released = vStream.y - uTime;
    float clumps = noise(vec2(vStream.x * 0.13, released * 0.9));
    float streams = noise(vec2(vStream.x * 0.6, released * 1.0 + 7.0));
    float threads = noise(vec2(vStream.x * 2.3, released * 1.7));
    float grain = noise(vec2(vStream.x * 7.0, released * 5.0));
    float sand = clumps * 0.38 + streams * 0.34 + threads * 0.2 + grain * 0.08;
    // A solid sheet at the top breaks up into separate streams as it falls
    float tear = mix(0.30, 0.56, vFade) + (1.0 - vAmount) * 0.22 + (1.0 - vEdge) * 0.42;
    float alpha = smoothstep(tear, tear + 0.34, sand) * (1.0 - smoothstep(0.35, 1.0, vFade)) * smoothstep(0.02, 0.24, vFade) * min(1.0, vAmount * 1.6);
    if (alpha < 0.01) discard;

    // Lit by the low sun; glows when it hangs between you and the light
    vec3 view = normalize(vPos - cameraPosition);
    float glow = pow(max(dot(view, uSunDir), 0.0), 3.0);
    float body = 0.5 + 0.5 * smoothstep(0.35, 0.75, streams * 0.6 + threads * 0.4);
    vec3 col = mix(vec3(0.68, 0.47, 0.27), vec3(0.95, 0.75, 0.48), body);
    col = mix(col, vec3(1.0, 0.86, 0.60), glow * (1.0 - alpha * 0.5) * 0.7);
    col *= 1.0 - uDust * 0.2;
    gl_FragColor = vec4(paintDisplay(col), alpha * 0.8);
  }
`

const CROWN_LIFE = 5.5
const CROWN_EMIT = 1.5

export function createWormSand(ringCount: number, low: boolean): WormSand {
  const group = new THREE.Group()
  const shared = {
    uTime: { value: 0 },
    uDust: { value: 0 },
    uSunDir: { value: SUN_DIR.clone() },
  }

  // -----------------------------------------------------------------
  // CURTAINS: strips hung along the body, rebuilt each frame it is in the air
  // -----------------------------------------------------------------
  // Where round the body they hang from: 0 = the side, negative = underneath
  const hang = low ? [0.05] : [0.3, -0.12, -0.62]
  const strips = hang.length * 2
  const vertexCount = strips * ringCount * ROWS
  const position = new THREE.BufferAttribute(new Float32Array(vertexCount * 3), 3).setUsage(THREE.DynamicDrawUsage)
  const amount = new THREE.BufferAttribute(new Float32Array(vertexCount), 1).setUsage(THREE.DynamicDrawUsage)
  const stream = new Float32Array(vertexCount * 2)
  const fade = new Float32Array(vertexCount)
  const index: number[] = []
  for (let s = 0; s < strips; s++) {
    for (let i = 0; i < ringCount; i++) {
      for (let r = 0; r < ROWS; r++) {
        const v = (s * ringCount + i) * ROWS + r
        const f = r / (ROWS - 1)
        stream[v * 2] = i * 4.35 + s * 71
        stream[v * 2 + 1] = f * FALL_TIME
        fade[v] = f
        if (i < ringCount - 1 && r < ROWS - 1) index.push(v, v + 1, v + ROWS, v + 1, v + ROWS + 1, v + ROWS)
      }
    }
  }
  const curtainGeo = new THREE.BufferGeometry()
  curtainGeo.setAttribute('position', position)
  curtainGeo.setAttribute('aAmount', amount)
  curtainGeo.setAttribute('aStream', new THREE.BufferAttribute(stream, 2))
  curtainGeo.setAttribute('aFade', new THREE.BufferAttribute(fade, 1))
  curtainGeo.setIndex(index)
  const curtainMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: shared,
    vertexShader: /* glsl */ `
      attribute float aAmount;
      attribute vec2 aStream;
      attribute float aFade;
      varying vec2 vStream;
      varying float vAmount;
      varying float vFade;
      varying float vEdge;
      varying vec3 vPos;
      void main() {
        vEdge = 1.0;
        vStream = aStream;
        vAmount = aAmount;
        vFade = aFade;
        vPos = position;
        gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: SHEET_FRAGMENT,
  })
  const curtains = new THREE.Mesh(curtainGeo, curtainMat)
  curtains.frustumCulled = false
  curtains.renderOrder = 4
  curtains.visible = false
  group.add(curtains)

  // -----------------------------------------------------------------
  // CROWNS: a ring of sand thrown up and out, flown entirely in the shader
  // -----------------------------------------------------------------
  const AROUND = low ? 48 : 96
  const UP = low ? 10 : 16
  const layers = low ? 1 : 2
  const crownGeo = new THREE.BufferGeometry()
  {
    // x: turn 0..1, y: release time 0..1, z: layer
    const at: number[] = []
    const idx: number[] = []
    for (let l = 0; l < layers; l++) {
      for (let a = 0; a <= AROUND; a++) {
        for (let r = 0; r <= UP; r++) {
          const v = at.length / 3
          at.push(a / AROUND, r / UP, l)
          if (a < AROUND && r < UP) idx.push(v, v + 1, v + UP + 1, v + 1, v + UP + 2, v + UP + 1)
        }
      }
    }
    crownGeo.setAttribute('position', new THREE.Float32BufferAttribute(at, 3))
    crownGeo.setIndex(idx)
  }
  interface Crown {
    mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>
    age: number
  }
  const crowns: Crown[] = [0, 1].map(() => {
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        ...shared,
        uAge: { value: 0 },
        uOrigin: { value: new THREE.Vector3() },
        uLean: { value: new THREE.Vector2() },
        uRadius: { value: 14 },
        uPower: { value: 1 },
      },
      vertexShader: /* glsl */ `
        uniform float uAge;
        uniform vec3 uOrigin;
        uniform vec2 uLean;
        uniform float uRadius;
        uniform float uPower;
        varying vec2 vStream;
        varying float vAmount;
        varying float vFade;
        varying float vEdge;
        varying vec3 vPos;
        void main() {
          float turn = position.x * 6.28318;
          float layer = position.z;
          // Tongues of different heights round the ring (whole waves, so the ring closes)
          float tongue = 0.78 + 0.08 * sin(turn * 5.0 + layer * 2.0 + uOrigin.x)
            + 0.08 * sin(turn * 13.0 + uOrigin.z) + 0.06 * sin(turn * 23.0 + layer);
          float age = uAge - position.y * ${CROWN_EMIT.toFixed(2)};
          float flown = max(age, 0.0);
          vEdge = smoothstep(0.0, 0.55, position.y);
          // Sand let go later leaves slower, so the crown sinks back into itself
          float late = 1.0 - position.y * 0.45;
          float rise = mix(34.0, 25.0, layer) * uPower * tongue * late;
          float spread = mix(7.5, 14.0, layer) * uPower * (0.8 + 0.4 * tongue);
          vec2 dir = vec2(cos(turn), sin(turn));
          // Air drags the spread to a stop
          float out_ = uRadius * (0.85 + layer * 0.2) + spread * (1.0 - exp(-flown * 0.8)) / 0.8;
          vec3 p = uOrigin;
          p.xz += dir * out_ + uLean * flown * 5.0 * uPower;
          p.y += rise * flown - ${(GRAVITY / 2).toFixed(1)} * flown * flown - 1.5;
          vStream = vec2(position.x * 6.28318 * uRadius + layer * 37.0, age);
          vFade = clamp(flown / 3.4, 0.0, 1.0);
          vAmount = step(0.0, age) * (1.0 - smoothstep(${(CROWN_LIFE - 2.2).toFixed(1)}, ${CROWN_LIFE.toFixed(1)}, uAge));
          vPos = p;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: SHEET_FRAGMENT,
    })
    const mesh = new THREE.Mesh(crownGeo, mat)
    mesh.frustumCulled = false
    mesh.renderOrder = 4
    mesh.visible = false
    group.add(mesh)
    return { mesh, age: CROWN_LIFE }
  })
  let nextCrown = 0

  const ring: CurtainRing = {
    position: new THREE.Vector3(),
    side: new THREE.Vector3(),
    up: new THREE.Vector3(),
    velocity: new THREE.Vector3(),
    radius: 1,
    amount: 0,
  }

  return {
    group,
    burst(x, y, z, dirX, dirZ, radius, power) {
      const crown = crowns[nextCrown]
      nextCrown = (nextCrown + 1) % crowns.length
      crown.age = 0
      crown.mesh.visible = true
      const u = crown.mesh.material.uniforms
      u.uOrigin.value.set(x, y, z)
      u.uLean.value.set(dirX, dirZ)
      u.uRadius.value = radius
      u.uPower.value = power
    },
    updateCurtains(fill) {
      const p = position.array as Float32Array
      const am = amount.array as Float32Array
      let any = false
      for (let i = 0; i < ringCount; i++) {
        fill(i, ring)
        if (ring.amount > 0.01) any = true
        for (let s = 0; s < strips; s++) {
          const sign = s % 2 === 0 ? 1 : -1
          const angle = hang[s >> 1]
          const across = Math.cos(angle) * ring.radius * sign
          const above = Math.sin(angle) * ring.radius
          for (let r = 0; r < ROWS; r++) {
            const t = (r / (ROWS - 1)) * FALL_TIME
            const v = (s * ringCount + i) * ROWS + r
            // Slides off the armour sideways, keeps some of the body's speed, and falls
            const drift = across + sign * t * 1.6
            const carry = t * 0.35
            p[v * 3] = ring.position.x + ring.side.x * drift + ring.up.x * above + ring.velocity.x * carry
            p[v * 3 + 1] =
              ring.position.y + ring.side.y * drift + ring.up.y * above + ring.velocity.y * carry - (GRAVITY / 2) * t * t
            p[v * 3 + 2] = ring.position.z + ring.side.z * drift + ring.up.z * above + ring.velocity.z * carry
            am[v] = ring.amount
          }
        }
      }
      curtains.visible = any
      if (!any) return
      position.needsUpdate = true
      amount.needsUpdate = true
    },
    hideCurtains() {
      curtains.visible = false
    },
    update(dt, time, dustOcclude) {
      shared.uTime.value = time
      shared.uDust.value = dustOcclude
      for (const crown of crowns) {
        if (!crown.mesh.visible) continue
        crown.age += dt
        crown.mesh.material.uniforms.uAge.value = crown.age
        if (crown.age >= CROWN_LIFE) crown.mesh.visible = false
      }
    },
    dispose() {
      curtainGeo.dispose()
      curtainMat.dispose()
      crownGeo.dispose()
      for (const crown of crowns) crown.mesh.material.dispose()
    },
  }
}
