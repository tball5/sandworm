import * as THREE from 'three'
import { SUN_DIR, WIND_DIR, WORLD_COLORS } from './constants'
import {
  DUNE_MATH_GLSL,
  type DynamicTerrainState,
  MAX_CRATERS,
  MAX_RIPPLES,
  MAX_WAKE_POINTS,
} from './duneMath'
import type { EnvironmentState } from './environmentCycle'
import type { SandTrailSystem } from './sandTrails'

export interface DesertTerrain {
  mesh: THREE.Mesh
  update: (
    playerPos: THREE.Vector3,
    time: number,
    dynamicState: DynamicTerrainState,
    dustOcclude: number,
    env: EnvironmentState,
    trails: SandTrailSystem
  ) => void
  dispose: () => void
}

const GRID_SEGMENTS = 236

export function createDesertTerrain(): DesertTerrain {
  const geometry = new THREE.PlaneGeometry(2, 2, GRID_SEGMENTS, GRID_SEGMENTS)
  geometry.rotateX(-Math.PI / 2)

  const wakeUniforms: THREE.Vector4[] = []
  for (let i = 0; i < MAX_WAKE_POINTS; i++) {
    wakeUniforms.push(new THREE.Vector4(0, 0, 1, 0))
  }
  const rippleUniforms: THREE.Vector4[] = []
  for (let i = 0; i < MAX_RIPPLES; i++) {
    rippleUniforms.push(new THREE.Vector4(0, 0, 0, 0))
  }
  const craterPosUniforms: THREE.Vector4[] = []
  const craterDirUniforms: THREE.Vector4[] = []
  for (let i = 0; i < MAX_CRATERS; i++) {
    craterPosUniforms.push(new THREE.Vector4(0, 0, 1, 0))
    craterDirUniforms.push(new THREE.Vector4(1, 0, 1, 0))
  }

  const customUniforms = {
    uTime: { value: 0 },
    uAnchor: { value: new THREE.Vector2(0, 0) },
    uSunDir: { value: SUN_DIR.clone() },
    uSunColor: { value: WORLD_COLORS.sunColor.clone() },
    uWindDir: { value: WIND_DIR.clone() },
    uSandLit: { value: WORLD_COLORS.sandLit.clone() },
    uSandCrest: { value: WORLD_COLORS.sandCrest.clone() },
    uSandShadow: { value: WORLD_COLORS.sandShadow.clone() },
    uBounceLight: { value: WORLD_COLORS.bounceLight.clone() },
    uHorizonColor: { value: WORLD_COLORS.skyHorizon.clone() },
    uZenithColor: { value: WORLD_COLORS.skyZenith.clone() },
    uDustOcclude: { value: 0 },
    uNightFactor: { value: 0 },
    uHaboobIntensity: { value: 0 },
    uLightningFlash: { value: 0 },
    uWakePoints: { value: wakeUniforms },
    uWakeBound: { value: new THREE.Vector4(0, 0, 0, 0) }, // cx, cz, radiusSq, active(0/1)
    uRipples: { value: rippleUniforms },
    uRippleCount: { value: 0 },
    uCraterPos: { value: craterPosUniforms },
    uCraterDir: { value: craterDirUniforms },
    uCraterCount: { value: 0 },
    uFunnel: { value: new THREE.Vector4(0, 0, 1, 0) }, // x, z, radius, depth
    uFunnelSwirl: { value: 0 },
    uTrailMap: { value: null as THREE.Texture | null },
    uTrailAnchor: { value: new THREE.Vector2(0, 0) },
    uTrailSpan: { value: 96.0 },
  }

  const uniforms = THREE.UniformsUtils.merge([
    THREE.UniformsLib.lights,
    customUniforms,
  ])

  uniforms.uWakePoints.value = wakeUniforms
  uniforms.uRipples.value = rippleUniforms
  uniforms.uCraterPos.value = craterPosUniforms
  uniforms.uCraterDir.value = craterDirUniforms

  const dynamicDeformGLSL = /* glsl */ `
    uniform vec4 uWakePoints[${MAX_WAKE_POINTS}];
    uniform vec4 uWakeBound;
    uniform vec4 uRipples[${MAX_RIPPLES}];
    uniform int uRippleCount;
    uniform vec4 uCraterPos[${MAX_CRATERS}];
    uniform vec4 uCraterDir[${MAX_CRATERS}];
    uniform int uCraterCount;
    uniform vec4 uFunnel;

    float dynamicDisplacement(vec2 p) {
      float dy = 0.0;

      // 1. Subterranean worm wake + trailing buckled trench (bounding circle early-out!)
      if (uWakeBound.w > 0.5) {
        vec2 wbRel = p - uWakeBound.xy;
        if (dot(wbRel, wbRel) < uWakeBound.z) {
          for (int i = 0; i < ${MAX_WAKE_POINTS}; i++) {
            vec4 wp = uWakePoints[i];
            if (abs(wp.w) < 0.001) continue;
            vec2 dVec = p - wp.xy;
            float distSq = dot(dVec, dVec);
            float maxR = wp.z * 2.2;
            if (distSq > maxR * maxR) continue;
            float rNorm = sqrt(distSq) / wp.z;
            if (wp.w > 0.0) {
              float dome = exp(-rNorm * rNorm * 1.45);
              float rim = exp(-pow(rNorm - 1.15, 2.0) * 3.5) * 0.22;
              dy += (dome - rim * 0.35) * wp.w;
            } else {
              float mag = -wp.w;
              float trench = -exp(-rNorm * rNorm * 2.1) * 0.95;
              float berm = exp(-pow(rNorm - 1.05, 2.0) * 3.8) * 0.48;
              dy += (trench + berm) * mag;
            }
          }
        }
      }

      // 2. Widening draining funnel around active sand pump / vertical ambush
      if (uFunnel.w > 0.01 && uFunnel.z > 0.5) {
        vec2 fRel = p - uFunnel.xy;
        float maxFR = uFunnel.z * 1.65;
        if (dot(fRel, fRel) < maxFR * maxFR) {
          float d = length(fRel);
          float t = clamp(1.0 - d / uFunnel.z, 0.0, 1.0);
          float cone = pow(t, 1.55);
          float lip = exp(-pow(d / uFunnel.z - 1.02, 2.0) * 14.0) * 0.14;
          dy += (-cone + lip) * uFunnel.w;
        }
      }

      // 3. Breach eruption & slam impact trenches
      if (uCraterCount > 0) {
        for (int i = 0; i < ${MAX_CRATERS}; i++) {
          vec4 cp = uCraterPos[i];
          if (cp.w < 0.01) continue;
          vec4 cd = uCraterDir[i];
          vec2 rel = p - cp.xy;
          float maxCR = cd.z * 0.55 + cp.z * 2.15;
          if (dot(rel, rel) > maxCR * maxCR) continue;
          float proj = clamp(dot(rel, cd.xy), -cd.z * 0.5, cd.z * 0.5);
          vec2 closest = cp.xy + cd.xy * proj;
          float d = length(p - closest);
          if (d < cp.z * 2.1) {
            float rNorm = d / cp.z;
            float pit = -exp(-rNorm * rNorm * 1.8);
            float rim = exp(-pow(rNorm - 1.15, 2.0) * 3.2) * 0.55;
            dy += (pit + rim) * cp.w;
          }
        }
      }

      // 4. Concentric seismic ripples from pump strikes & player footstep pulses
      if (uRippleCount > 0) {
        for (int i = 0; i < ${MAX_RIPPLES}; i++) {
          vec4 rp = uRipples[i];
          if (rp.w < 0.005) continue;
          vec2 rRel = p - rp.xy;
          float maxRR = rp.z + 6.5;
          if (dot(rRel, rRel) > maxRR * maxRR) continue;
          float d = length(rRel);
          float delta = d - rp.z;
          if (abs(delta) < 6.5) {
            float env = exp(-delta * delta * 0.18);
            float wave = sin(delta * 2.2);
            float fade = smoothstep(55.0, 2.0, rp.z);
            dy += env * wave * rp.w * 0.28 * fade;
          }
        }
      }

      return dy;
    }

    float totalDuneHeight(vec2 p) {
      return baseDuneHeight(p) + dynamicDisplacement(p);
    }
  `

  const material = new THREE.ShaderMaterial({
    lights: true,
    uniforms,
    vertexShader: /* glsl */ `
      #define HAS_NORMAL
      #include <common>
      #include <shadowmap_pars_vertex>

      uniform vec2 uAnchor;
      ${DUNE_MATH_GLSL}
      ${dynamicDeformGLSL}

      varying vec3 vWorldPos;
      varying vec3 vVertexNormal;
      varying float vDistFromAnchor;

      vec2 stretchGrid(vec2 g) {
        vec2 a = abs(g);
        return g * (145.0 + 1405.0 * pow(a, vec2(2.65)));
      }

      void main() {
        vec2 offset = stretchGrid(position.xz);
        vec2 worldXZ = uAnchor + offset;
        float h = totalDuneHeight(worldXZ);

        float eps = 0.8 + length(offset) * 0.003;
        float hL = totalDuneHeight(worldXZ - vec2(eps, 0.0));
        float hR = totalDuneHeight(worldXZ + vec2(eps, 0.0));
        float hD = totalDuneHeight(worldXZ - vec2(0.0, eps));
        float hU = totalDuneHeight(worldXZ + vec2(0.0, eps));
        vec3 worldNormal = normalize(vec3(hL - hR, 2.0 * eps, hD - hU));

        vec3 worldPos = vec3(worldXZ.x, h, worldXZ.y);
        vWorldPos = worldPos;
        vVertexNormal = worldNormal;
        vDistFromAnchor = length(offset);

        vec4 worldPosition = vec4(worldPos, 1.0);
        vec4 mvPosition = viewMatrix * worldPosition;
        vec3 transformedNormal = normalize((viewMatrix * vec4(worldNormal, 0.0)).xyz);

        #include <shadowmap_vertex>

        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <packing>
      #include <lights_pars_begin>
      #include <shadowmap_pars_fragment>

      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec2 uWindDir;
      uniform vec3 uSandLit;
      uniform vec3 uSandCrest;
      uniform vec3 uSandShadow;
      uniform vec3 uBounceLight;
      uniform vec3 uHorizonColor;
      uniform vec3 uZenithColor;
      uniform float uDustOcclude;
      uniform float uNightFactor;
      uniform float uHaboobIntensity;
      uniform float uLightningFlash;
      uniform float uFunnelSwirl;
      uniform sampler2D uTrailMap;
      uniform vec2 uTrailAnchor;
      uniform float uTrailSpan;

      ${DUNE_MATH_GLSL}
      ${dynamicDeformGLSL}

      varying vec3 vWorldPos;
      varying vec3 vVertexNormal;
      varying float vDistFromAnchor;

      float hash21(vec2 p) {
        p = fract(p * vec2(234.34, 435.345));
        p += dot(p, p + 34.23);
        return fract(p.x * p.y);
      }

      vec2 hash22(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.xx + p3.yz) * p3.zy);
      }

      float valueNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      // Ray-marched analytical self-shadowing across the dune heightfield
      float duneSelfShadow(vec3 worldPos, vec3 sunDir, float camDist) {
        float shadow = 1.0;
        float t = 2.6;
        float maxSteps = camDist < 280.0 ? 5.0 : 3.0;
        for (int i = 0; i < 5; i++) {
          if (float(i) >= maxSteps) break;
          vec3 samplePos = worldPos + sunDir * t;
          float terrainH = baseDuneHeight(samplePos.xz);
          float diff = samplePos.y - terrainH;
          if (diff < 0.0) {
            return 0.0;
          }
          shadow = min(shadow, smoothstep(0.0, 0.08 * t + 0.35, diff));
          t *= 2.18;
        }
        return clamp(shadow, 0.0, 1.0);
      }

      void main() {
        vec3 viewVec = cameraPosition - vWorldPos;
        float camDist = length(viewVec);
        vec3 viewDir = viewVec / max(camDist, 0.0001);
        vec3 sunDir = normalize(uSunDir);
        vec2 p = vWorldPos.xz;

        // Optimized analytical normal:
        // - Near/mid range (< 260m): crisp 4-tap finite difference (reusing vWorldPos.y for curvature!)
        // - Skip dynamicDisplacement in per-pixel normal beyond 210m (vertex shader already displaces!)
        // - Far horizon (> 260m): smoothly reuse vertex normal for huge GPU savings!
        vec3 N = normalize(vVertexNormal);
        float crestHighlight = 0.0;
        if (camDist < 290.0) {
          float eps = clamp(0.28 + camDist * 0.0014, 0.28, 1.8);
          float hL, hR, hD, hU;
          if (camDist < 210.0) {
            hL = totalDuneHeight(p - vec2(eps, 0.0));
            hR = totalDuneHeight(p + vec2(eps, 0.0));
            hD = totalDuneHeight(p - vec2(0.0, eps));
            hU = totalDuneHeight(p + vec2(0.0, eps));
          } else {
            hL = baseDuneHeight(p - vec2(eps, 0.0));
            hR = baseDuneHeight(p + vec2(eps, 0.0));
            hD = baseDuneHeight(p - vec2(0.0, eps));
            hU = baseDuneHeight(p + vec2(0.0, eps));
          }
          vec3 analyticalN = normalize(vec3(hL - hR, 2.0 * eps, hD - hU));
          float nBlend = smoothstep(230.0, 290.0, camDist);
          N = normalize(mix(analyticalN, N, nBlend));

          // Reuse interpolated vertex height vWorldPos.y instead of a redundant 5th heightfield tap!
          float curvature = max(0.0, (vWorldPos.y * 4.0 - (hL + hR + hD + hU)) / (eps * eps) * 1.4);
          crestHighlight = clamp(curvature, 0.0, 1.0) * (1.0 - nBlend);
        }

        float slope = 1.0 - N.y;
        float leewardMask = smoothstep(0.02, 0.22, dot(N.xz, uWindDir)) * smoothstep(0.06, 0.16, slope);

        // -----------------------------------------------------------
        // 1. PERSISTENT SAND TRAILS & FOOTPRINTS (PLAYER-CENTERED RT)
        // -----------------------------------------------------------
        float trailChurn = 0.0;
        vec3 trailNormalDelta = vec3(0.0);
        vec2 trailUv = (p - uTrailAnchor) / uTrailSpan + 0.5;
        if (trailUv.x > 0.02 && trailUv.x < 0.98 && trailUv.y > 0.02 && trailUv.y < 0.98 && camDist < 85.0) {
          float texel = 1.0 / 512.0;
          vec4 tC = texture2D(uTrailMap, trailUv);
          trailChurn = tC.g;
          if (trailChurn > 0.008 || abs(tC.r - 0.5) > 0.005) {
            float tL = texture2D(uTrailMap, trailUv - vec2(texel, 0.0)).r;
            float tR = texture2D(uTrailMap, trailUv + vec2(texel, 0.0)).r;
            float tD = texture2D(uTrailMap, trailUv - vec2(0.0, texel)).r;
            float tU = texture2D(uTrailMap, trailUv + vec2(0.0, texel)).r;
            float edgeFade = smoothstep(0.02, 0.10, min(min(trailUv.x, 1.0 - trailUv.x), min(trailUv.y, 1.0 - trailUv.y)));
            trailNormalDelta = vec3((tL - tR) * 3.4, 0.0, (tD - tU) * 3.4) * edgeFade;
            trailChurn *= edgeFade;
          }
        }

        // -----------------------------------------------------------
        // 2. FINE-GRAINED WIND RIPPLES & SLIP-FACE TRICKLE STREAKS
        // -----------------------------------------------------------
        float detailFade = 1.0 - smoothstep(28.0, 145.0, camDist);
        vec2 windPerp = vec2(-uWindDir.y, uWindDir.x);
        float wU = dot(p, uWindDir);
        float wV = dot(p, windPerp);

        vec3 detailN = N + trailNormalDelta;
        float slipFlow = 0.5;
        if (detailFade > 0.01) {
          float creep = uTime * (0.42 + uHaboobIntensity * 0.9);
          float rippleWarp = valueNoise(p * 0.19 + vec2(0.0, uTime * 0.02)) * 2.4
                           + valueNoise(p * 0.55) * 0.65;
          float ripplePhase = wU * 3.15 + rippleWarp - creep * 0.18;
          float rippleSlope = cos(ripplePhase) * 0.65 + cos(ripplePhase * 2.0 + 0.6) * 0.22;
          float microRipple = sin(wU * 9.5 + rippleWarp * 1.8) * 0.28;

          slipFlow = valueNoise(vec2(wV * 1.4, wU * 0.35 - uTime * (0.85 + uHaboobIntensity * 0.8)));
          float slipStreaks = (slipFlow - 0.5) * 0.55;

          // Footprints & glide trenches flatten untouched wind ripples inside the trail!
          float trailSuppress = 1.0 - clamp(trailChurn * 0.88, 0.0, 0.88);
          float windRippleWeight = (1.0 - leewardMask * 0.88) * detailFade * trailSuppress;
          vec3 tangentWind = vec3(uWindDir.x, 0.0, uWindDir.y);
          vec3 tangentPerp = vec3(windPerp.x, 0.0, windPerp.y);

          detailN += tangentWind * (rippleSlope * 0.145 + microRipple * 0.045) * windRippleWeight;
          detailN += tangentPerp * (slipStreaks * 0.11) * leewardMask * detailFade;
        }

        // Funnel inward-draining sand streaks
        float funnelVisual = 0.0;
        if (uFunnel.w > 0.05 && uFunnel.z > 0.5) {
          vec2 fRel = p - uFunnel.xy;
          float fDist = length(fRel);
          if (fDist < uFunnel.z * 1.25) {
            float fMask = smoothstep(uFunnel.z * 1.2, uFunnel.z * 0.15, fDist);
            float angle = atan(fRel.y, fRel.x);
            float spiral = sin(angle * 16.0 + fDist * 0.45 + uFunnelSwirl * 3.5);
            float drain = valueNoise(vec2(angle * 5.0, fDist * 0.65 + uFunnelSwirl * 4.2));
            detailN.xz += normalize(fRel + 0.001) * (drain - 0.5) * 0.22 * fMask;
            funnelVisual = fMask * (0.35 + 0.65 * (0.5 + 0.5 * spiral));
          }
        }

        // Fine silica grain normal noise up close
        float closeFade = 1.0 - smoothstep(10.0, 52.0, camDist);
        if (closeFade > 0.01) {
          vec2 grainCell = floor(p * 18.0);
          vec2 gRand = hash22(grainCell) - 0.5;
          detailN += vec3(gRand.x, 0.0, gRand.y) * 0.095 * closeFade;
        }
        detailN = normalize(detailN);

        // -----------------------------------------------------------
        // 3. DIEGETIC CONCENTRIC SEISMIC PULSE RINGS ON THE SAND
        // -----------------------------------------------------------
        float rippleGlow = 0.0;
        if (uRippleCount > 0) {
          for (int i = 0; i < ${MAX_RIPPLES}; i++) {
            vec4 rp = uRipples[i];
            if (rp.w < 0.005) continue;
            vec2 rRel = p - rp.xy;
            float maxRR = rp.z + 5.5;
            if (dot(rRel, rRel) > maxRR * maxRR) continue;
            float d = length(rRel);
            float delta = d - rp.z;
            if (abs(delta) < 5.5) {
              float ring = exp(-delta * delta * 0.48) * rp.w * smoothstep(55.0, 1.5, rp.z);
              rippleGlow += ring;
              vec2 radial = normalize(rRel + vec2(0.0001));
              detailN = normalize(detailN + vec3(radial.x, 0.0, radial.y) * sin(delta * 2.4) * ring * 0.24);
            }
          }
        }

        // -----------------------------------------------------------
        // 4. SHADOWS (THREE.JS ENTITY SHADOW MAP + ANALYTICAL DUNE SELF-SHADOW)
        // -----------------------------------------------------------
        float entityShadow = 1.0;
        #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
          entityShadow = getShadow(
            directionalShadowMap[0],
            directionalLightShadows[0].shadowMapSize,
            directionalLightShadows[0].shadowIntensity,
            directionalLightShadows[0].shadowBias,
            directionalLightShadows[0].shadowRadius,
            vDirectionalShadowCoord[0]
          );
        #endif

        float selfShadow = duneSelfShadow(vWorldPos + vec3(0.0, 0.35, 0.0), sunDir, camDist);
        float shadowFactor = min(entityShadow, selfShadow);

        // -----------------------------------------------------------
        // 5. DYNAMIC TIME-OF-DAY LIGHTING + BOUNCE + QUARTZ SPARKLES
        // -----------------------------------------------------------
        float NdotL = dot(detailN, sunDir);
        float directLit = max(NdotL, 0.0) * shadowFactor;
        float stormDim = clamp(uDustOcclude * 0.55 + uHaboobIntensity * 0.35, 0.0, 0.72);
        float sunOcclude = 1.0 - stormDim;

        float macroTint = valueNoise(p * 0.0075);
        vec3 sandBase = mix(uSandLit * 0.92, uSandLit * 1.07, macroTint);
        sandBase = mix(sandBase, uSandCrest, crestHighlight * 0.42);
        // Darken freshly churned sand in footprints, glide trenches, and draining funnel
        sandBase = mix(
          sandBase,
          sandBase * 0.76,
          clamp(funnelVisual * 0.38 + trailChurn * 0.36 + leewardMask * (1.0 - slipFlow) * 0.09, 0.0, 0.6)
        );
        // Diegetic seismic pulse highlight ring (amber-gold by day, crisp luminous pale-gold at night!)
        vec3 rippleTint = mix(uSandCrest * 1.18, vec3(1.15, 0.85, 0.45), uNightFactor * 0.75);
        sandBase = mix(sandBase, rippleTint, clamp(rippleGlow * 0.65, 0.0, 0.55));

        float NdotV = max(dot(detailN, viewDir), 0.0);
        float roughScatter = mix(0.85, 1.15, pow(1.0 - NdotV, 1.8));

        // Direct solar/lunar light driven by EnvironmentCycle palette
        vec3 directTint = uSunColor * mix(1.42, 0.95, uNightFactor) * sunOcclude;
        vec3 directColor = sandBase * directTint * directLit * roughScatter;

        // Warm golden (or cool indigo at night) bounce light radiating into dune troughs
        float troughMask = smoothstep(14.0, -14.0, vWorldPos.y);
        float bounceWrap = clamp(0.45 - NdotL * 0.35, 0.15, 0.85);
        vec3 bounceColor = sandBase * uBounceLight * (0.38 + 0.32 * troughMask) * bounceWrap * sunOcclude;

        vec3 skyAmbient = sandBase * mix(uSandShadow, uZenithColor * 0.68, detailN.y * 0.5 + 0.5) * mix(0.36, 0.48, uNightFactor);

        // Static lightning inside approaching haboobs briefly illuminates dune crests with blue-white flash
        vec3 lightningBounce = sandBase * vec3(0.75, 0.85, 1.1) * uLightningFlash * (0.28 + 0.45 * max(detailN.y, 0.0));

        vec3 halfVec = normalize(sunDir + viewDir);
        float broadSpec = pow(max(dot(detailN, halfVec), 0.0), 18.0) * mix(0.14, 0.22, uNightFactor) * shadowFactor * sunOcclude;

        // Sparkling quartz micro-grains (gold in sun, silver in moonlight!)
        float sparkle = 0.0;
        if (camDist < 72.0 && shadowFactor > 0.25) {
          float sparkleFade = (1.0 - smoothstep(14.0, 72.0, camDist)) * smoothstep(0.05, 0.45, NdotL);
          vec2 cell1 = floor(p * 24.0);
          vec2 rnd1 = hash22(cell1);
          vec3 microN1 = normalize(detailN + vec3(rnd1.x - 0.5, 0.12, rnd1.y - 0.5) * 1.35);
          float glint1 = pow(max(dot(microN1, halfVec), 0.0), 160.0) * step(0.82, hash21(cell1 + 7.1));

          vec2 cell2 = floor(p * 11.0 + vec2(3.7, 9.2));
          vec2 rnd2 = hash22(cell2);
          vec3 microN2 = normalize(detailN + vec3(rnd2.x - 0.5, 0.15, rnd2.y - 0.5) * 1.25);
          float glint2 = pow(max(dot(microN2, halfVec), 0.0), 120.0) * step(0.88, hash21(cell2 + 19.4));

          sparkle = (glint1 * 1.65 + glint2 * 0.95) * sparkleFade * shadowFactor * sunOcclude;
        }

        float crestWindSheen = crestHighlight * pow(1.0 - NdotV, 2.2) * (0.22 + uHaboobIntensity * 0.18)
                             * (0.5 + 0.5 * sin(wU * 0.35 - uTime * 2.2 + wV * 0.12));

        vec3 color = directColor + bounceColor + skyAmbient + lightningBounce
                   + uSunColor * (broadSpec + crestWindSheen)
                   + mix(vec3(1.85, 1.65, 1.30), vec3(1.1, 1.3, 1.75), uNightFactor) * sparkle;

        // -----------------------------------------------------------
        // 6. ATMOSPHERIC HAZE, HABOOB DUST WALL FOG & HEAT SHIMMER
        // -----------------------------------------------------------
        float shimmerWave = sin(vWorldPos.x * 0.18 + vWorldPos.z * 0.14 + uTime * 5.2 + vWorldPos.y * 0.7) * 0.5 + 0.5;
        float distNorm = clamp(camDist / 1380.0, 0.0, 1.0);
        float hazeDensity = 0.00142 + uDustOcclude * 0.0013 + uHaboobIntensity * 0.0022;
        float heightFog = exp(-max(vWorldPos.y + 18.0, 0.0) * 0.018);
        float fogFactor = 1.0 - exp(-pow(camDist * hazeDensity, 1.38) * (0.72 + 0.45 * heightFog));
        fogFactor = clamp(fogFactor + smoothstep(0.76, 1.0, distNorm), 0.0, 1.0);

        float sunScatter = pow(max(dot(-viewDir, sunDir), 0.0), 5.0);
        vec3 scatterTint = mix(vec3(0.28, 0.16, 0.05), vec3(0.08, 0.12, 0.22), uNightFactor);
        vec3 fogCol = uHorizonColor + scatterTint * sunScatter * sunOcclude;
        vec3 stormFogTint = mix(vec3(0.76, 0.53, 0.31), vec3(0.14, 0.17, 0.25), uNightFactor);
        fogCol = mix(fogCol, stormFogTint, clamp(uDustOcclude * 0.48 + uHaboobIntensity * 0.52, 0.0, 0.72));
        fogCol += vec3(0.04, 0.025, 0.01) * shimmerWave * (1.0 - uNightFactor) * smoothstep(220.0, 750.0, camDist);
        fogCol += vec3(0.28, 0.34, 0.48) * uLightningFlash * 0.5;

        color = mix(color, fogCol, fogFactor);

        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })

  const mesh = new THREE.Mesh(geometry, material)
  mesh.receiveShadow = true
  mesh.frustumCulled = false

  return {
    mesh,
    update(playerPos, time, dynamicState, dustOcclude, env, trails) {
      const snap = 1.25
      uniforms.uAnchor.value.set(
        Math.round(playerPos.x / snap) * snap,
        Math.round(playerPos.z / snap) * snap
      )
      uniforms.uTime.value = time
      uniforms.uDustOcclude.value = dustOcclude

      // Sync time-of-day & haboob atmosphere palette
      uniforms.uSunDir.value.copy(env.sunDir)
      uniforms.uSunColor.value.copy(env.sunColor)
      uniforms.uSandLit.value.copy(env.sandLit)
      uniforms.uSandCrest.value.copy(env.sandCrest)
      uniforms.uSandShadow.value.copy(env.sandShadow)
      uniforms.uBounceLight.value.copy(env.bounceLight)
      uniforms.uHorizonColor.value.copy(env.skyHorizon)
      uniforms.uZenithColor.value.copy(env.skyZenith)
      uniforms.uNightFactor.value = env.nightFactor
      uniforms.uHaboobIntensity.value = env.haboobIntensity
      uniforms.uLightningFlash.value = env.lightningFlash

      // Persistent sand trail render target
      uniforms.uTrailMap.value = trails.texture
      uniforms.uTrailAnchor.value.copy(trails.anchor)
      uniforms.uTrailSpan.value = trails.span

      // Compute tight bounding circle around active wake points for shader early-out!
      let wakeMinX = Infinity
      let wakeMaxX = -Infinity
      let wakeMinZ = Infinity
      let wakeMaxZ = -Infinity
      let wakeMaxR = 0
      let hasWake = false

      for (let i = 0; i < MAX_WAKE_POINTS; i++) {
        const wp = dynamicState.wakePoints[i]
        wakeUniforms[i].set(wp.x, wp.z, wp.radius, wp.intensity)
        if (Math.abs(wp.intensity) >= 0.001) {
          hasWake = true
          if (wp.x < wakeMinX) wakeMinX = wp.x
          if (wp.x > wakeMaxX) wakeMaxX = wp.x
          if (wp.z < wakeMinZ) wakeMinZ = wp.z
          if (wp.z > wakeMaxZ) wakeMaxZ = wp.z
          if (wp.radius > wakeMaxR) wakeMaxR = wp.radius
        }
      }
      if (hasWake) {
        const cx = (wakeMinX + wakeMaxX) * 0.5
        const cz = (wakeMinZ + wakeMaxZ) * 0.5
        const halfDiag = Math.hypot(wakeMaxX - cx, wakeMaxZ - cz) + wakeMaxR * 2.25
        uniforms.uWakeBound.value.set(cx, cz, halfDiag * halfDiag, 1)
      } else {
        uniforms.uWakeBound.value.set(0, 0, 0, 0)
      }

      let activeRipples = 0
      for (let i = 0; i < MAX_RIPPLES; i++) {
        const rp = dynamicState.ripples[i]
        rippleUniforms[i].set(rp.x, rp.z, rp.radius, rp.strength)
        if (rp.strength >= 0.005) activeRipples++
      }
      uniforms.uRippleCount.value = activeRipples

      let activeCraters = 0
      for (let i = 0; i < MAX_CRATERS; i++) {
        const c = dynamicState.craters[i]
        craterPosUniforms[i].set(c.x, c.z, c.radius, c.depth)
        craterDirUniforms[i].set(c.dirX, c.dirZ, c.length, 0)
        if (c.depth >= 0.01) activeCraters++
      }
      uniforms.uCraterCount.value = activeCraters

      uniforms.uFunnel.value.set(
        dynamicState.funnel.x,
        dynamicState.funnel.z,
        dynamicState.funnel.radius,
        dynamicState.funnel.depth
      )
      uniforms.uFunnelSwirl.value = dynamicState.funnel.swirlPhase
    },
    dispose() {
      geometry.dispose()
      material.dispose()
    },
  }
}
