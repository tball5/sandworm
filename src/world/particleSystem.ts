import * as THREE from 'three'
import { WIND_DIR } from './constants'
import type { EnvironmentState } from './environmentCycle'

export interface SandParticlePool {
  group: THREE.Group
  emitSand: (
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    size: number,
    life: number,
    gravityScale?: number
  ) => void
  emitDust: (
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    startSize: number,
    growRate: number,
    life: number,
    opacity?: number
  ) => void
  applyFunnelPull: (
    cx: number,
    cy: number,
    cz: number,
    radius: number,
    strength: number,
    dt: number
  ) => void
  setPixelRatio: (pixelRatio: number) => void
  update: (dt: number, dustOcclude: number, env?: EnvironmentState) => void
  dispose: () => void
}

const MAX_SAND = 2600
const MAX_DUST = 950

export function createSandParticlePool(): SandParticlePool {
  const group = new THREE.Group()

  // -------------------------------------------------------------------
  // LAYER A: CRISP CASCADING SAND GRAINS / CURTAINS
  // -------------------------------------------------------------------
  const sPos = new Float32Array(MAX_SAND * 3)
  const sVel = new Float32Array(MAX_SAND * 3)
  const sSize = new Float32Array(MAX_SAND)
  const sAlpha = new Float32Array(MAX_SAND)
  const sAge = new Float32Array(MAX_SAND)
  const sLife = new Float32Array(MAX_SAND)
  const sGrav = new Float32Array(MAX_SAND)
  let sCursor = 0
  let sActive = 0
  let sDirty = false

  const sandGeo = new THREE.BufferGeometry()
  const sPosAttr = new THREE.BufferAttribute(sPos, 3)
  const sSizeAttr = new THREE.BufferAttribute(sSize, 1)
  const sAlphaAttr = new THREE.BufferAttribute(sAlpha, 1)
  sPosAttr.setUsage(THREE.DynamicDrawUsage)
  sSizeAttr.setUsage(THREE.DynamicDrawUsage)
  sAlphaAttr.setUsage(THREE.DynamicDrawUsage)
  sandGeo.setAttribute('position', sPosAttr)
  sandGeo.setAttribute('aSize', sSizeAttr)
  sandGeo.setAttribute('aAlpha', sAlphaAttr)

  const sandUniforms = {
    uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) },
    uDustOcclude: { value: 0 },
    uSandColor: { value: new THREE.Color(0.9, 0.72, 0.47) },
  }

  const sandMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: sandUniforms,
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aAlpha;
      uniform float uPixelRatio;
      varying float vAlpha;
      void main() {
        vAlpha = aAlpha;
        if (aAlpha <= 0.001) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = 0.0;
          return;
        }
        vec4 mvPos = viewMatrix * vec4(position, 1.0);
        float dist = max(-mvPos.z, 1.0);
        gl_PointSize = clamp((aSize * 210.0 * uPixelRatio) / dist, 1.5, 42.0);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uDustOcclude;
      uniform vec3 uSandColor;
      varying float vAlpha;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float r2 = dot(c, c);
        if (r2 > 0.25) discard;
        float soft = pow(1.0 - r2 * 4.0, 1.35);
        vec3 col = uSandColor * (1.0 - uDustOcclude * 0.25);
        gl_FragColor = vec4(col, soft * vAlpha);
      }
    `,
  })

  const sandPoints = new THREE.Points(sandGeo, sandMat)
  sandPoints.frustumCulled = false
  sandPoints.renderOrder = 5
  group.add(sandPoints)

  // -------------------------------------------------------------------
  // LAYER B: VOLUMETRIC BILLOWING DUST CLOUDS
  // -------------------------------------------------------------------
  const dPos = new Float32Array(MAX_DUST * 3)
  const dVel = new Float32Array(MAX_DUST * 3)
  const dSize = new Float32Array(MAX_DUST)
  const dGrow = new Float32Array(MAX_DUST)
  const dAlpha = new Float32Array(MAX_DUST)
  const dMaxOp = new Float32Array(MAX_DUST)
  const dAge = new Float32Array(MAX_DUST)
  const dLife = new Float32Array(MAX_DUST)
  const dSeed = new Float32Array(MAX_DUST)
  let dCursor = 0
  let dActive = 0
  let dDirty = false

  for (let i = 0; i < MAX_DUST; i++) {
    dSeed[i] = Math.random() * 100
  }

  const dustGeo = new THREE.BufferGeometry()
  const dPosAttr = new THREE.BufferAttribute(dPos, 3)
  const dSizeAttr = new THREE.BufferAttribute(dSize, 1)
  const dAlphaAttr = new THREE.BufferAttribute(dAlpha, 1)
  const dSeedAttr = new THREE.BufferAttribute(dSeed, 1)
  dPosAttr.setUsage(THREE.DynamicDrawUsage)
  dSizeAttr.setUsage(THREE.DynamicDrawUsage)
  dAlphaAttr.setUsage(THREE.DynamicDrawUsage)
  dustGeo.setAttribute('position', dPosAttr)
  dustGeo.setAttribute('aSize', dSizeAttr)
  dustGeo.setAttribute('aAlpha', dAlphaAttr)
  dustGeo.setAttribute('aSeed', dSeedAttr)

  const dustUniforms = {
    uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) },
    uDustOcclude: { value: 0 },
    uDustLight: { value: new THREE.Color(0.95, 0.79, 0.55) },
    uDustDark: { value: new THREE.Color(0.66, 0.47, 0.29) },
  }

  const dustMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: dustUniforms,
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aAlpha;
      attribute float aSeed;
      uniform float uPixelRatio;
      varying float vAlpha;
      varying float vSeed;
      void main() {
        vAlpha = aAlpha;
        vSeed = aSeed;
        if (aAlpha <= 0.001) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = 0.0;
          return;
        }
        vec4 mvPos = viewMatrix * vec4(position, 1.0);
        float dist = max(-mvPos.z, 1.5);
        gl_PointSize = clamp((aSize * 460.0 * uPixelRatio) / dist, 4.0, 280.0);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uDustOcclude;
      uniform vec3 uDustLight;
      uniform vec3 uDustDark;
      varying float vAlpha;
      varying float vSeed;

      float hash21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.5);
        return fract(p.x * p.y);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float r2 = dot(c, c);
        if (r2 > 0.25) discard;
        float ang = vSeed * 0.5;
        mat2 rot = mat2(cos(ang), -sin(ang), sin(ang), cos(ang));
        vec2 ruv = rot * c * 3.8 + vec2(vSeed, vSeed * 0.7);
        float n = noise(ruv) * 0.65 + noise(ruv * 2.1) * 0.35;
        float radial = pow(1.0 - r2 * 4.0, 1.55);
        float alpha = radial * smoothstep(0.15, 0.9, n + 0.18) * vAlpha;
        if (alpha < 0.004) discard;

        float topLight = clamp(0.55 - gl_PointCoord.y * 0.9, 0.0, 1.0);
        vec3 baseCol = mix(uDustDark, uDustLight, topLight);
        baseCol *= (1.0 - uDustOcclude * 0.22);
        gl_FragColor = vec4(baseCol, alpha);
      }
    `,
  })

  const dustPoints = new THREE.Points(dustGeo, dustMat)
  dustPoints.frustumCulled = false
  dustPoints.renderOrder = 6
  group.add(dustPoints)

  return {
    group,
    emitSand(x, y, z, vx, vy, vz, size, life, gravityScale = 1.0) {
      const i = sCursor
      sCursor = (sCursor + 1) % MAX_SAND
      if (sLife[i] <= 0) sActive++
      const i3 = i * 3
      sPos[i3] = x
      sPos[i3 + 1] = y
      sPos[i3 + 2] = z
      sVel[i3] = vx
      sVel[i3 + 1] = vy
      sVel[i3 + 2] = vz
      sSize[i] = size
      sAge[i] = 0
      sLife[i] = Math.max(life, 0.05)
      sGrav[i] = gravityScale
      sAlpha[i] = 0.85
      sDirty = true
    },

    emitDust(x, y, z, vx, vy, vz, startSize, growRate, life, opacity = 0.42) {
      const i = dCursor
      dCursor = (dCursor + 1) % MAX_DUST
      if (dLife[i] <= 0) dActive++
      const i3 = i * 3
      dPos[i3] = x
      dPos[i3 + 1] = y
      dPos[i3 + 2] = z
      dVel[i3] = vx
      dVel[i3 + 1] = vy
      dVel[i3 + 2] = vz
      dSize[i] = startSize
      dGrow[i] = growRate
      dAge[i] = 0
      dLife[i] = Math.max(life, 0.1)
      dMaxOp[i] = opacity
      dAlpha[i] = 0.01
      dDirty = true
    },

    applyFunnelPull(cx, cy, cz, radius, strength, dt) {
      if (sActive === 0) return
      const r2 = radius * radius
      for (let i = 0; i < MAX_SAND; i++) {
        if (sLife[i] <= 0 || sAge[i] >= sLife[i]) continue
        const i3 = i * 3
        const dx = cx - sPos[i3]
        const dz = cz - sPos[i3 + 2]
        const distSq = dx * dx + dz * dz
        if (distSq < r2 && distSq > 0.25) {
          const dist = Math.sqrt(distSq)
          const pull = (1.0 - dist / radius) * strength * dt
          sVel[i3] += (dx / dist) * pull - (dz / dist) * pull * 0.45
          sVel[i3 + 2] += (dz / dist) * pull + (dx / dist) * pull * 0.45
          if (sPos[i3 + 1] > cy - 2) {
            sVel[i3 + 1] -= pull * 0.5
          }
        }
      }
    },

    setPixelRatio(pixelRatio) {
      sandUniforms.uPixelRatio.value = pixelRatio
      dustUniforms.uPixelRatio.value = pixelRatio
    },

    update(dt, dustOcclude, env) {
      sandUniforms.uDustOcclude.value = dustOcclude
      dustUniforms.uDustOcclude.value = dustOcclude

      if (env) {
        sandUniforms.uSandColor.value.copy(env.sandCrest)
        dustUniforms.uDustLight.value.copy(env.sandCrest)
        dustUniforms.uDustDark.value.copy(env.dustColor)
      }

      const windBoost = env ? 1.0 + env.haboobIntensity * 1.8 : 1.0
      const windX = WIND_DIR.x * 5.5 * windBoost
      const windZ = WIND_DIR.y * 5.5 * windBoost

      if (sActive > 0 || sDirty) {
        let updated = false
        for (let i = 0; i < MAX_SAND; i++) {
          const life = sLife[i]
          if (life <= 0) continue
          updated = true
          const age = sAge[i] + dt
          if (age >= life) {
            sLife[i] = 0
            sAlpha[i] = 0
            sActive = Math.max(0, sActive - 1)
            continue
          }
          sAge[i] = age
          const i3 = i * 3
          sVel[i3] += (windX - sVel[i3]) * 0.35 * dt
          sVel[i3 + 1] -= 19.5 * sGrav[i] * dt
          sVel[i3 + 2] += (windZ - sVel[i3 + 2]) * 0.35 * dt

          sPos[i3] += sVel[i3] * dt
          sPos[i3 + 1] += sVel[i3 + 1] * dt
          sPos[i3 + 2] += sVel[i3 + 2] * dt

          const t = age / life
          sAlpha[i] = (t < 0.12 ? t / 0.12 : 1.0 - Math.pow((t - 0.12) / 0.88, 1.4)) * 0.82
        }
        if (updated || sDirty) {
          sPosAttr.needsUpdate = true
          sSizeAttr.needsUpdate = true
          sAlphaAttr.needsUpdate = true
          sDirty = false
        }
      }

      if (dActive > 0 || dDirty) {
        let updated = false
        for (let i = 0; i < MAX_DUST; i++) {
          const life = dLife[i]
          if (life <= 0) continue
          updated = true
          const age = dAge[i] + dt
          if (age >= life) {
            dLife[i] = 0
            dAlpha[i] = 0
            dActive = Math.max(0, dActive - 1)
            continue
          }
          dAge[i] = age
          const i3 = i * 3
          const drag = Math.exp(-0.65 * dt)
          dVel[i3] = dVel[i3] * drag + WIND_DIR.x * 6.5 * windBoost * (1.0 - drag)
          dVel[i3 + 1] = dVel[i3 + 1] * drag + 0.85 * dt
          dVel[i3 + 2] = dVel[i3 + 2] * drag + WIND_DIR.y * 6.5 * windBoost * (1.0 - drag)

          dPos[i3] += dVel[i3] * dt
          dPos[i3 + 1] += dVel[i3 + 1] * dt
          dPos[i3 + 2] += dVel[i3 + 2] * dt
          dSize[i] += dGrow[i] * dt

          const t = age / life
          const fadeIn = Math.min(t / 0.16, 1.0)
          const fadeOut = 1.0 - Math.pow(Math.max((t - 0.25) / 0.75, 0.0), 1.6)
          dAlpha[i] = fadeIn * fadeOut * dMaxOp[i]
        }
        if (updated || dDirty) {
          dPosAttr.needsUpdate = true
          dSizeAttr.needsUpdate = true
          dAlphaAttr.needsUpdate = true
          dDirty = false
        }
      }
    },

    dispose() {
      sandGeo.dispose()
      sandMat.dispose()
      dustGeo.dispose()
      dustMat.dispose()
    },
  }
}
