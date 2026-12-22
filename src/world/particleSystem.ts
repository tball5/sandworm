import * as THREE from 'three'
import { SUN_DIR, WIND_DIR } from './constants'
import { DISPLAY_COLOR_GLSL } from './displayColor'

export interface SandParticlePool {
  group: THREE.Group
  /** Emit crisp sand grains (footsteps, pump ejecta, worm sand curtains, funnel drain) */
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
  /** Emit soft billowing dust clouds (worm wake plumes, pump dust puffs, breach sun-blotting clouds) */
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
  /** Pull nearby active sand grains gently toward a draining funnel */
  applyFunnelPull: (cx: number, cy: number, cz: number, radius: number, strength: number, dt: number) => void
  /** Keep point sizes correct when the window moves between displays */
  setPixelRatio: (pixelRatio: number) => void
  update: (dt: number, dustOcclude: number) => void
  dispose: () => void
}

export function createSandParticlePool(low = false): SandParticlePool {
  const MAX_SAND = low ? 2200 : 4200
  const MAX_DUST = low ? 700 : 1300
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
  const sVelAttr = new THREE.BufferAttribute(sVel, 3)
  sVelAttr.setUsage(THREE.DynamicDrawUsage)
  sandGeo.setAttribute('aVel', sVelAttr)

  const sandUniforms = {
    uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) },
    uDustOcclude: { value: 0 },
  }

  const sandMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: sandUniforms,
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aAlpha;
      attribute vec3 aVel;
      uniform float uPixelRatio;
      varying float vAlpha;
      varying vec3 vStreak; // xy: direction on screen, z: half-length as a share of the sprite
      varying float vPixels;
      varying float vSeed;
      void main() {
        vAlpha = aAlpha;
        if (aAlpha <= 0.001) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = 0.0;
          return;
        }
        vec4 mvPos = viewMatrix * vec4(position, 1.0);
        float dist = max(-mvPos.z, 1.0);
        // A clump of grains, drawn out along the way it flies
        float clump = clamp((aSize * 95.0 * uPixelRatio) / dist, 1.3 * uPixelRatio, 18.0 * uPixelRatio);
        vec3 v = (viewMatrix * vec4(aVel, 0.0)).xyz;
        vec2 smear = (v.xy - mvPos.xy / mvPos.z * v.z) * 0.03 * 420.0 * uPixelRatio / dist;
        float smearLen = min(length(smear), clump * 2.2);
        vStreak = vec3(smearLen > 0.01 ? normalize(smear) * vec2(1.0, -1.0) : vec2(0.0), 0.5 * smearLen / (clump + smearLen));
        gl_PointSize = clump + smearLen;
        vPixels = clump;
        vSeed = fract(float(gl_VertexID) * 0.6180339);
        // Right at the lens a clump would be a big blurry ball
        vAlpha *= smoothstep(3.0, 14.0, dist);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      ${DISPLAY_COLOR_GLSL}
      uniform float uDustOcclude;
      varying float vAlpha;
      varying vec3 vStreak;
      varying float vPixels;
      varying float vSeed;
      float grainHash(vec2 p) {
        p = fract(p * vec2(127.1, 311.7) + vSeed);
        p += dot(p, p + 34.5);
        return fract(p.x * p.y);
      }
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        // Distance to the streak's centre line
        vec2 along = vStreak.xy * clamp(dot(c, vStreak.xy), -vStreak.z, vStreak.z);
        float width = 0.5 - vStreak.z;
        float r = length(c - along) / width;
        if (r > 1.0) discard;
        // Fades out along its length, so it reads as sand in motion and not a dash
        float ends = 1.0 - smoothstep(0.1, 1.0, abs(dot(c, vStreak.xy)) * 2.0);
        float soft = pow(1.0 - r * r, 1.35) * mix(1.0, ends, step(0.01, vStreak.z));
        // Big enough on screen, it breaks up into separate grains
        float grains = step(0.45 + 0.4 * r, grainHash(floor(gl_PointCoord * (vPixels / width) * 0.22)));
        soft *= mix(1.0, grains, smoothstep(5.0, 12.0, vPixels));
        vec3 col = mix(vec3(0.74, 0.54, 0.32), vec3(0.96, 0.78, 0.50), vSeed) * (1.0 - uDustOcclude * 0.25);
        gl_FragColor = vec4(paintDisplay(col), soft * vAlpha);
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
    uSunDir: { value: SUN_DIR.clone() },
    // Big soft sprites are the costly part of a breach, so their size on screen is capped
    uMaxPixels: { value: low ? 220 : 300 },
    uDustOcclude: { value: 0 },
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
      uniform float uMaxPixels;
      uniform vec3 uSunDir;
      varying float vAlpha;
      varying float vSeed;
      varying vec3 vSun; // toward the sun, in screen space
      varying float vThrough;
      void main() {
        vAlpha = aAlpha;
        vSeed = aSeed;
        vSun = (viewMatrix * vec4(uSunDir, 0.0)).xyz;
        if (aAlpha <= 0.001) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = 0.0;
          return;
        }
        vec4 mvPos = viewMatrix * vec4(position, 1.0);
        float dist = max(-mvPos.z, 1.5);
        gl_PointSize = clamp((aSize * 460.0 * uPixelRatio) / dist, 4.0, uMaxPixels * (0.6 + 0.4 * uPixelRatio));
        vThrough = pow(max(dot(normalize(mvPos.xyz), vSun), 0.0), 3.0);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      ${DISPLAY_COLOR_GLSL}
      uniform float uDustOcclude;
      varying float vAlpha;
      varying float vSeed;
      varying vec3 vSun;
      varying float vThrough;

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
        // Billowy multi-lobe cloud puff texture
        float ang = vSeed * 0.5;
        mat2 rot = mat2(cos(ang), -sin(ang), sin(ang), cos(ang));
        vec2 ruv = rot * c * 3.8 + vec2(vSeed, vSeed * 0.7);
        float n = noise(ruv) * 0.55 + noise(ruv * 2.1) * 0.29 + noise(ruv * 4.7) * 0.16;
        float radial = pow(1.0 - r2 * 4.0, 1.4);
        // Ragged, billowing outline; thin puffs fray first
        float body = radial * 1.25 + n * 0.75 - 0.62;
        float alpha = smoothstep(0.0, 0.6, body) * radial * vAlpha;
        if (alpha < 0.004) discard;

        // Lit like a lumpy ball by the low sun, warm shadow on the far side
        vec2 lump = vec2(noise(ruv + vec2(0.35, 0.0)), noise(ruv + vec2(0.0, 0.35))) - noise(ruv);
        lump = vec2(dot(lump, rot[0]), dot(lump, rot[1]));
        vec3 bulge = vec3(c.x * 2.0, -c.y * 2.0, 0.0) - vec3(lump.x, -lump.y, 0.0) * 1.1;
        bulge.z = sqrt(max(0.0, 1.0 - min(dot(bulge.xy, bulge.xy), 1.0)));
        float sun = smoothstep(-0.45, 0.95, dot(bulge, vSun));
        vec3 baseCol = mix(vec3(0.50, 0.335, 0.205), vec3(0.95, 0.76, 0.50), sun);
        // Thin dust in front of the sun glows
        baseCol = mix(baseCol, vec3(1.0, 0.84, 0.58), vThrough * (1.0 - radial) * 0.8);
        baseCol *= (1.0 - uDustOcclude * 0.22);
        gl_FragColor = vec4(paintDisplay(baseCol), alpha);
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
          // Inward pull + subtle spiral swirl
          sVel[i3] += ((dx / dist) * pull - (dz / dist) * pull * 0.45)
          sVel[i3 + 2] += ((dz / dist) * pull + (dx / dist) * pull * 0.45)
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

    update(dt, dustOcclude) {
      sandUniforms.uDustOcclude.value = dustOcclude
      dustUniforms.uDustOcclude.value = dustOcclude
      // Skip the full-pool walk and GPU re-upload when nothing is alive
      const sandWasActive = sActive > 0
      const dustWasActive = dActive > 0

      const windX = WIND_DIR.x * 5.5
      const windZ = WIND_DIR.y * 5.5

      for (let i = 0; sandWasActive && i < MAX_SAND; i++) {
        const life = sLife[i]
        if (life <= 0) continue
        const age = sAge[i] + dt
        if (age >= life) {
          sLife[i] = 0
          sAlpha[i] = 0
          sActive--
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

      for (let i = 0; dustWasActive && i < MAX_DUST; i++) {
        const life = dLife[i]
        if (life <= 0) continue
        const age = dAge[i] + dt
        if (age >= life) {
          dLife[i] = 0
          dAlpha[i] = 0
          dActive--
          continue
        }
        dAge[i] = age
        const i3 = i * 3
        const drag = Math.exp(-0.65 * dt)
        dVel[i3] = dVel[i3] * drag + WIND_DIR.x * 6.5 * (1.0 - drag)
        dVel[i3 + 1] = dVel[i3 + 1] * drag + 0.85 * dt
        dVel[i3 + 2] = dVel[i3 + 2] * drag + WIND_DIR.y * 6.5 * (1.0 - drag)

        dPos[i3] += dVel[i3] * dt
        dPos[i3 + 1] += dVel[i3 + 1] * dt
        dPos[i3 + 2] += dVel[i3 + 2] * dt
        dSize[i] += dGrow[i] * dt

        const t = age / life
        const fadeIn = Math.min(t / 0.16, 1.0)
        const fadeOut = 1.0 - Math.pow(Math.max((t - 0.25) / 0.75, 0.0), 1.6)
        dAlpha[i] = fadeIn * fadeOut * dMaxOp[i]
      }

      if (sandWasActive) {
        sPosAttr.needsUpdate = true
        sSizeAttr.needsUpdate = true
        sAlphaAttr.needsUpdate = true
        sVelAttr.needsUpdate = true
      }
      if (dustWasActive) {
        dPosAttr.needsUpdate = true
        dSizeAttr.needsUpdate = true
        dAlphaAttr.needsUpdate = true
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
