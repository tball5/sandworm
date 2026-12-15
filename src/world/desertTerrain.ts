import * as THREE from 'three'
import { SUN_DIR, WIND_DIR, WORLD_COLORS } from './constants'
import {
  DUNE_MATH_GLSL,
  type DynamicTerrainState,
  MAX_CRATERS,
  MAX_RIPPLES,
  MAX_WAKE_POINTS,
  TERRAIN_GRID,
  terrainAnchor,
} from './duneMath'
import type { QualitySettings } from './quality'

export interface DesertTerrain {
  mesh: THREE.Mesh
  update: (
    playerPos: THREE.Vector3,
    time: number,
    dynamicState: DynamicTerrainState,
    dustOcclude: number
  ) => void
  dispose: () => void
}


export function createDesertTerrain(quality: QualitySettings): DesertTerrain {
  // Normalized [-1, 1] x [-1, 1] plane stretched non-linearly in the vertex shader
  // so vertices are ~1.2m apart near the player/pump and stretch to 1550m.
  const geometry = new THREE.PlaneGeometry(2, 2, quality.terrainSegments, quality.terrainSegments)
  geometry.rotateX(-Math.PI / 2)

  // Pack dynamic deformation uniform arrays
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
    uWindDir: { value: WIND_DIR.clone() },
    uSandLit: { value: WORLD_COLORS.sandLit.clone() },
    uSandCrest: { value: WORLD_COLORS.sandCrest.clone() },
    uSandShadow: { value: WORLD_COLORS.sandShadow.clone() },
    uBounceLight: { value: WORLD_COLORS.bounceLight.clone() },
    uHorizonColor: { value: WORLD_COLORS.skyHorizon.clone() },
    uZenithColor: { value: WORLD_COLORS.skyZenith.clone() },
    uDustOcclude: { value: 0 },
    uWakePoints: { value: wakeUniforms },
    uRipples: { value: rippleUniforms },
    uCraterPos: { value: craterPosUniforms },
    uCraterDir: { value: craterDirUniforms },
    uFunnel: { value: new THREE.Vector4(0, 0, 1, 0) }, // x, z, radius, depth
    uFunnelSwirl: { value: 0 },
  }

  const uniforms = THREE.UniformsUtils.merge([
    THREE.UniformsLib.lights,
    customUniforms,
  ])

  // Re-bind references after UniformsUtils.merge clones them
  uniforms.uWakePoints.value = wakeUniforms
  uniforms.uRipples.value = rippleUniforms
  uniforms.uCraterPos.value = craterPosUniforms
  uniforms.uCraterDir.value = craterDirUniforms

  // Baked wind-ripple detail (tools/blender/textures.py); streams in after start-up
  uniforms.uSandDetail = { value: null }
  uniforms.uSandDetailOn = { value: 0 }
  const sandDetail = new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}textures/sand_ripples_n.webp`, () => {
    uniforms.uSandDetailOn.value = 1
  })
  sandDetail.wrapS = THREE.RepeatWrapping
  sandDetail.wrapT = THREE.RepeatWrapping
  sandDetail.anisotropy = 8
  uniforms.uSandDetail.value = sandDetail

  const dynamicDeformGLSL = /* glsl */ `
    uniform vec4 uWakePoints[${MAX_WAKE_POINTS}];
    uniform vec4 uRipples[${MAX_RIPPLES}];
    uniform vec4 uCraterPos[${MAX_CRATERS}];
    uniform vec4 uCraterDir[${MAX_CRATERS}];
    uniform vec4 uFunnel;

    float dynamicDisplacement(vec2 p) {
      float dy = 0.0;

      // 1. Subterranean worm wake + trailing buckled trench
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

      // 2. Widening draining funnel around active sand pump
      if (uFunnel.w > 0.01 && uFunnel.z > 0.5) {
        float d = length(p - uFunnel.xy);
        if (d < uFunnel.z * 1.65) {
          float t = clamp(1.0 - d / uFunnel.z, 0.0, 1.0);
          float cone = pow(t, 1.55);
          float lip = exp(-pow(d / uFunnel.z - 1.02, 2.0) * 14.0) * 0.14;
          dy += (-cone + lip) * uFunnel.w;
        }
      }

      // 3. Breach eruption & slam impact trenches
      for (int i = 0; i < ${MAX_CRATERS}; i++) {
        vec4 cp = uCraterPos[i];
        vec4 cd = uCraterDir[i];
        if (cp.w < 0.01) continue;
        vec2 rel = p - cp.xy;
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

      // 4. Concentric seismic ripples from pump strikes
      for (int i = 0; i < ${MAX_RIPPLES}; i++) {
        vec4 rp = uRipples[i];
        if (rp.w < 0.005) continue;
        float d = length(p - rp.xy);
        float delta = d - rp.z;
        if (abs(delta) < 6.5) {
          float env = exp(-delta * delta * 0.18);
          float wave = sin(delta * 2.2);
          float fade = smoothstep(55.0, 2.0, rp.z);
          dy += env * wave * rp.w * 0.28 * fade;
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
    defines: quality.low ? { LOW_QUALITY: '' } : {},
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
        // High density (~1.2m) near player, expanding smoothly to ~1550m horizon
        vec2 a = abs(g);
        return g * (${TERRAIN_GRID.near.toFixed(1)} + ${TERRAIN_GRID.far.toFixed(1)} * pow(a, vec2(${TERRAIN_GRID.power})));
      }

      void main() {
        vec2 offset = stretchGrid(position.xz);
        vec2 worldXZ = uAnchor + offset;
        float h = totalDuneHeight(worldXZ);

        // Compute smooth vertex normal for shadow bias & fallback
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
      uniform vec2 uWindDir;
      uniform vec3 uSandLit;
      uniform vec3 uSandCrest;
      uniform vec3 uSandShadow;
      uniform vec3 uBounceLight;
      uniform vec3 uHorizonColor;
      uniform vec3 uZenithColor;
      uniform float uDustOcclude;
      uniform float uFunnelSwirl;
      uniform sampler2D uSandDetail;
      uniform float uSandDetailOn;

      ${DUNE_MATH_GLSL}
      ${dynamicDeformGLSL}

      varying vec3 vWorldPos;
      varying vec3 vVertexNormal;
      varying float vDistFromAnchor;

      // Fast procedural hashes for fine quartz grains & micro-ripples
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

      // Ray-marched analytical self-shadowing across the dune heightfield so
      // even dunes 900m away cast deep, sharp shadows down their slip faces.
      float duneSelfShadow(vec3 worldPos, vec3 sunDir, float camDist) {
        // Reduce steps far away for crisp performance
        float shadow = 1.0;
        float t = 2.6;
        #ifdef LOW_QUALITY
          float maxSteps = 3.0;
        #else
          float maxSteps = camDist < 320.0 ? 6.0 : 4.0;
        #endif
        for (int i = 0; i < 6; i++) {
          if (float(i) >= maxSteps) break;
          vec3 samplePos = worldPos + sunDir * t;
          float terrainH = baseDuneHeight(samplePos.xz);
          float diff = samplePos.y - terrainH;
          if (diff < 0.0) {
            return 0.0;
          }
          shadow = min(shadow, smoothstep(0.0, 0.08 * t + 0.35, diff));
          t *= 2.05;
        }
        return clamp(shadow, 0.0, 1.0);
      }

      void main() {
        vec3 viewVec = cameraPosition - vWorldPos;
        float camDist = length(viewVec);
        vec3 viewDir = viewVec / max(camDist, 0.0001);
        vec3 sunDir = normalize(uSunDir);

        vec2 p = vWorldPos.xz;
        #ifdef LOW_QUALITY
          // Phones: the mesh's own (per-vertex) normal; crests a little softer, far cheaper
          vec3 N = normalize(vVertexNormal);
        #else
          // Analytical high-precision normal per pixel so ridge crests stay razor sharp at ALL distances
          float eps = clamp(0.28 + camDist * 0.0014, 0.28, 1.8);
          float hL = totalDuneHeight(p - vec2(eps, 0.0));
          float hR = totalDuneHeight(p + vec2(eps, 0.0));
          float hD = totalDuneHeight(p - vec2(0.0, eps));
          float hU = totalDuneHeight(p + vec2(0.0, eps));
          vec3 N = normalize(vec3(hL - hR, 2.0 * eps, hD - hU));
        #endif

        // Identify steep leeward slip faces vs windward ripple slopes
        float slope = 1.0 - N.y;
        float leewardMask = smoothstep(0.02, 0.22, dot(N.xz, uWindDir)) * smoothstep(0.06, 0.16, slope);

        // Crest factor (sharp positive curvature at ridgelines)
        #ifdef LOW_QUALITY
          float crestHighlight = 0.0;
        #else
          float hC = totalDuneHeight(p);
          float curvature = max(0.0, (hC * 4.0 - (hL + hR + hD + hU)) / (eps * eps) * 1.4);
          float crestHighlight = clamp(curvature, 0.0, 1.0);
        #endif

        // -----------------------------------------------------------
        // 1. FINE-GRAINED WIND RIPPLES & SLIP-FACE TRICKLE STREAKS
        // -----------------------------------------------------------
        float detailFade = 1.0 - smoothstep(28.0, 145.0, camDist);
        vec2 windPerp = vec2(-uWindDir.y, uWindDir.x);
        float wU = dot(p, uWindDir);
        float wV = dot(p, windPerp);

        // Subtle creeping surface sand motion driven by wind
        float creep = uTime * 0.42;
        float rippleWarp = valueNoise(p * 0.19 + vec2(0.0, uTime * 0.02)) * 2.4
                         + valueNoise(p * 0.55) * 0.65;
        float ripplePhase = wU * 3.15 + rippleWarp - creep * 0.18;
        float rippleSlope = cos(ripplePhase) * 0.65 + cos(ripplePhase * 2.0 + 0.6) * 0.22;

        // Micro secondary ripples
        float microRipple = sin(wU * 9.5 + rippleWarp * 1.8) * 0.28;

        // Steep slip faces have smooth downward-sliding sand streaks instead of wind ripples.
        float slipFlow = valueNoise(vec2(wV * 1.4, wU * 0.35 - uTime * 0.85));
        float slipStreaks = (slipFlow - 0.5) * 0.55;

        float windRippleWeight = (1.0 - leewardMask * 0.88) * detailFade;
        vec3 tangentWind = normalize(vec3(uWindDir.x, 0.0, uWindDir.y));
        vec3 tangentPerp = normalize(vec3(windPerp.x, 0.0, windPerp.y));

        // Perturb surface normal with fine sand ripples & creeping slip streaks
        vec3 detailN = N;
        detailN += tangentWind * (rippleSlope * 0.145 + microRipple * 0.045) * windRippleWeight;
        detailN += tangentPerp * (slipStreaks * 0.11) * leewardMask * detailFade;

        // Baked fine wind ripples up close: two scales so the tiling doesn't show
        if (uSandDetailOn > 0.5) {
          float rippleNear = 1.0 - smoothstep(16.0, 70.0, camDist);
          if (rippleNear > 0.01) {
            vec2 wuv = vec2(wU, wV);
            vec2 t1 = texture2D(uSandDetail, wuv / 2.6 + vec2(-uTime * 0.006, 0.0)).xy * 2.0 - 1.0;
            vec2 t2 = texture2D(uSandDetail, vec2(wU * 0.93 + wV * 0.18, wV - wU * 0.18) / 6.1 + vec2(0.37, 0.11)).xy * 2.0 - 1.0;
            float patchy = valueNoise(p * 0.09);
            vec2 tn = t1 * (0.45 + 0.55 * patchy) + t2 * 0.45;
            float w = rippleNear * (1.0 - leewardMask * 0.85);
            detailN += (tangentWind * tn.x + tangentPerp * tn.y) * 0.55 * w;
          }
        }

        // Funnel inward-draining sand streaks around active sand pump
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
        // 2. CONCENTRIC SEISMIC RIPPLE VISUAL HIGHLIGHT
        // -----------------------------------------------------------
        float rippleGlow = 0.0;
        for (int i = 0; i < ${MAX_RIPPLES}; i++) {
          vec4 rp = uRipples[i];
          if (rp.w < 0.005) continue;
          float d = length(p - rp.xy);
          float delta = d - rp.z;
          if (abs(delta) < 5.5) {
            float ring = exp(-delta * delta * 0.42) * rp.w * smoothstep(55.0, 2.0, rp.z);
            rippleGlow += ring;
            vec2 radial = normalize(p - rp.xy + vec2(0.0001));
            detailN = normalize(detailN + vec3(radial.x, 0.0, radial.y) * sin(delta * 2.4) * ring * 0.25);
          }
        }

        // -----------------------------------------------------------
        // 3. SHADOWS (THREE.JS ENTITY SHADOW MAP + ANALYTICAL DUNE SELF-SHADOW)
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
        // 4. LIGHTING: BLAZING SUN + GOLDEN BOUNCE LIGHT + QUARTZ SPARKLES
        // -----------------------------------------------------------
        float NdotL = dot(detailN, sunDir);
        // Razor-sharp shadow transition along ridge crests
        float directLit = max(NdotL, 0.0) * shadowFactor;
        float sunOcclude = 1.0 - clamp(uDustOcclude * 0.55, 0.0, 0.65);

        // Sand albedo variation: sun-bleached ridges, deeper ochre troughs, churned dark sand in wake/funnel
        float macroTint = valueNoise(p * 0.0075);
        vec3 sandBase = mix(uSandLit * 0.92, uSandLit * 1.07, macroTint);
        sandBase = mix(sandBase, uSandCrest, crestHighlight * 0.1); // faint: a bright crest line read as a white stripe
        // Subtle darkening in newly churned funnel & slip-face streaks
        sandBase = mix(sandBase, sandBase * 0.80, funnelVisual * 0.35 + leewardMask * (1.0 - slipFlow) * 0.09);
        // Bright kicked-up loose sand highlight on seismic ripples
        sandBase = mix(sandBase, uSandCrest * 1.12, clamp(rippleGlow * 0.55, 0.0, 0.45));

        // Oren-Nayar-like broad powdery silica scatter
        float NdotV = max(dot(detailN, viewDir), 0.0);
        float roughScatter = mix(0.85, 1.15, pow(1.0 - NdotV, 1.8));

        // Sunlit direct component
        vec3 sunCol = vec3(1.48, 1.24, 0.90) * sunOcclude;
        vec3 directColor = sandBase * sunCol * directLit * roughScatter;

        // Warm golden bounce light radiating into shadowed dune troughs
        float troughMask = smoothstep(14.0, -14.0, vWorldPos.y);
        float bounceWrap = clamp(0.45 - NdotL * 0.35, 0.15, 0.85);
        vec3 bounceColor = sandBase * uBounceLight * (0.38 + 0.32 * troughMask) * bounceWrap * sunOcclude;

        // Pale dusty-blue sky hemisphere ambient (softly cools deep shadow folds)
        vec3 skyAmbient = sandBase * mix(uSandShadow, uZenithColor * 0.62, detailN.y * 0.5 + 0.5) * 0.36;

        // Broad sunlit velvet rim sheen along sand crests
        vec3 halfVec = normalize(sunDir + viewDir);
        float broadSpec = pow(max(dot(detailN, halfVec), 0.0), 18.0) * 0.14 * shadowFactor * sunOcclude;

        // Quartz micro-grains that glint as the camera moves
        float sparkle = 0.0;
        #ifndef LOW_QUALITY
        if (camDist < 75.0 && shadowFactor > 0.25) {
          float sparkleFade = (1.0 - smoothstep(14.0, 75.0, camDist)) * smoothstep(0.05, 0.45, NdotL);
          // Two layered grain scales so sparkles stay crisp close up and mid-range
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
        #endif

        // Subtle wind-blown blowing sand veil skimming over sharp crests
        float crestWindSheen = crestHighlight * pow(1.0 - NdotV, 2.2) * 0.05 * (0.5 + 0.5 * sin(wU * 0.35 - uTime * 2.2 + wV * 0.12));

        vec3 color = directColor + bounceColor + skyAmbient
                   + vec3(1.0, 0.88, 0.66) * (broadSpec + crestWindSheen)
                   + vec3(1.85, 1.65, 1.30) * sparkle;

        // -----------------------------------------------------------
        // 5. ATMOSPHERIC HAZE, HEAT SHIMMER & SUN-BLEACHED HORIZON
        // -----------------------------------------------------------
        // Subtle shimmering mirage tint on distant sun-baked ridges
        float shimmerWave = sin(vWorldPos.x * 0.18 + vWorldPos.z * 0.14 + uTime * 5.2 + vWorldPos.y * 0.7) * 0.5 + 0.5;
        float distNorm = clamp(camDist / 1380.0, 0.0, 1.0);
        float hazeDensity = 0.00145 + uDustOcclude * 0.00135;
        float heightFog = exp(-max(vWorldPos.y + 18.0, 0.0) * 0.018);
        float fogFactor = 1.0 - exp(-pow(camDist * hazeDensity, 1.38) * (0.72 + 0.45 * heightFog));
        fogFactor = clamp(fogFactor + smoothstep(0.76, 1.0, distNorm), 0.0, 1.0);

        // Match sky horizon color including solar scatter glow
        float sunScatter = pow(max(dot(-viewDir, sunDir), 0.0), 5.0);
        vec3 fogCol = uHorizonColor + vec3(0.28, 0.16, 0.05) * sunScatter * sunOcclude;
        fogCol = mix(fogCol, vec3(0.78, 0.56, 0.33), clamp(uDustOcclude * 0.52, 0.0, 0.6));
        fogCol += vec3(0.04, 0.025, 0.01) * shimmerWave * smoothstep(220.0, 750.0, camDist);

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
    update(
      playerPos: THREE.Vector3,
      time: number,
      dynamicState: DynamicTerrainState,
      dustOcclude: number
    ) {
      // Snap anchor to 1.25m increments so close vertices stay completely rock-solid while walking
      uniforms.uAnchor.value.set(terrainAnchor(playerPos.x), terrainAnchor(playerPos.z))
      uniforms.uTime.value = time
      uniforms.uDustOcclude.value = dustOcclude

      for (let i = 0; i < MAX_WAKE_POINTS; i++) {
        const wp = dynamicState.wakePoints[i]
        wakeUniforms[i].set(wp.x, wp.z, wp.radius, wp.intensity)
      }

      for (let i = 0; i < MAX_RIPPLES; i++) {
        const rp = dynamicState.ripples[i]
        rippleUniforms[i].set(rp.x, rp.z, rp.radius, rp.strength)
      }

      for (let i = 0; i < MAX_CRATERS; i++) {
        const c = dynamicState.craters[i]
        craterPosUniforms[i].set(c.x, c.z, c.radius, c.depth)
        craterDirUniforms[i].set(c.dirX, c.dirZ, c.length, 0)
      }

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
      sandDetail.dispose()
    },
  }
}
