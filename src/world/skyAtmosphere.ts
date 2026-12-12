import * as THREE from 'three'
import { SUN_DIR, WORLD_COLORS } from './constants'
import type { EnvironmentState } from './environmentCycle'

export interface SkyAtmosphere {
  mesh: THREE.Mesh
  update: (
    cameraPos: THREE.Vector3,
    time: number,
    dustOcclude: number,
    env: EnvironmentState
  ) => void
  dispose: () => void
}

export function createSkyAtmosphere(): SkyAtmosphere {
  const uniforms = {
    uTime: { value: 0 },
    uSunDir: { value: SUN_DIR.clone() },
    uZenithColor: { value: WORLD_COLORS.skyZenith.clone() },
    uMidColor: { value: WORLD_COLORS.skyMid.clone() },
    uHorizonColor: { value: WORLD_COLORS.skyHorizon.clone() },
    uSunColor: { value: WORLD_COLORS.sunColor.clone() },
    uDustOcclude: { value: 0 },
    uNightFactor: { value: 0 },
    uHaboobIntensity: { value: 0 },
    uHaboobWallDist: { value: 0 },
    uHaboobDir: { value: new THREE.Vector2(-0.86, -0.51) },
    uLightningFlash: { value: 0 },
  }

  const geometry = new THREE.SphereGeometry(2800, 48, 32)
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uZenithColor;
      uniform vec3 uMidColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uSunColor;
      uniform float uDustOcclude;
      uniform float uNightFactor;
      uniform float uHaboobIntensity;
      uniform float uHaboobWallDist;
      uniform vec2 uHaboobDir;
      uniform float uLightningFlash;

      varying vec3 vDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise2D(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float amp = 0.5;
        for (int i = 0; i < 4; i++) {
          v += amp * noise2D(p);
          p = p * 2.07 + vec2(13.1, 7.7);
          amp *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vDir);
        float h = clamp(dir.y, 0.0, 1.0);

        // Horizon -> mid-sky -> zenith gradient driven by EnvironmentCycle
        vec3 sky = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.24, h));
        sky = mix(sky, uZenithColor, smoothstep(0.18, 0.78, h));

        float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
        float horizonGlow = pow(1.0 - h, 4.2) * (0.45 + 0.55 * pow(sunDot, 2.0));
        vec3 glowCol = mix(vec3(0.32, 0.16, 0.04), vec3(0.06, 0.10, 0.20), uNightFactor);
        sky += glowCol * horizonGlow;

        // Desert night starfield (fades in smoothly during dusk -> deep indigo night!)
        if (uNightFactor > 0.12 && dir.y > 0.03) {
          vec2 starUv = dir.xz / (dir.y + 0.22) * 95.0;
          vec2 cell = floor(starUv);
          vec2 f = fract(starUv) - 0.5;
          float rnd = hash21(cell);
          if (rnd > 0.968) {
            float d = length(f);
            float twinkle = 0.72 + 0.28 * sin(uTime * 3.1 + rnd * 90.0);
            float star = smoothstep(0.18, 0.0, d) * twinkle * smoothstep(0.04, 0.35, h);
            float clearSky = 1.0 - clamp(uHaboobIntensity * 0.85 + uDustOcclude * 0.7, 0.0, 0.95);
            sky += vec3(0.86, 0.91, 1.0) * star * smoothstep(0.12, 0.75, uNightFactor) * clearSky;
          }
        }

        // High-altitude drifting dust veils / desert cirrus streaks
        if (dir.y > 0.02) {
          vec2 skyUV = dir.xz / (dir.y + 0.18);
          vec2 windDrift = vec2(uTime * 0.014, uTime * 0.008);
          float veil = fbm(skyUV * 0.65 - windDrift);
          float streaks = fbm(vec2(skyUV.x * 1.4 + skyUV.y * 0.5, skyUV.y * 0.45) - windDrift * 1.4);
          float dustVeil = smoothstep(0.42, 0.85, veil * 0.6 + streaks * 0.4) * smoothstep(0.02, 0.28, h) * (1.0 - smoothstep(0.55, 0.95, h));
          vec3 veilColor = mix(uHorizonColor * 1.08, uSunColor, pow(sunDot, 3.0) * 0.65);
          sky = mix(sky, veilColor, dustVeil * mix(0.24, 0.16, uNightFactor));
        }

        // Blazing sun disc (day/dusk) OR crisp pale-silver moon disc (night)
        float sunHalo = pow(sunDot, 12.0) * mix(0.48, 0.28, uNightFactor) + pow(sunDot, 72.0) * mix(0.95, 0.55, uNightFactor);
        float sunDisc = smoothstep(0.9985, 0.99945, sunDot);
        float sunVisibility = 1.0 - clamp(uDustOcclude * 0.62 + uHaboobIntensity * 0.55, 0.0, 0.86);
        sky += uSunColor * sunHalo * sunVisibility;
        vec3 discCol = mix(vec3(1.55, 1.42, 1.18), vec3(1.25, 1.38, 1.62), uNightFactor);
        sky = mix(sky, discCol, sunDisc * sunVisibility);

        // APPROACHING HABOOB ROLLING DUST WALL + INTERNAL STATIC LIGHTNING!
        if (uHaboobWallDist > 0.01) {
          vec2 horizDir = normalize(dir.xz + vec2(0.0001));
          float stormAlign = dot(horizDir, normalize(uHaboobDir));
          float stormArc = smoothstep(-0.35, 0.72, stormAlign);
          float wallTop = (0.14 + uHaboobWallDist * 0.34) * (0.55 + 0.45 * stormArc);
          float billow = fbm(vec2(atan(dir.z, dir.x) * 3.8 + uTime * 0.05, dir.y * 5.2 - uTime * 0.08));
          float wallEdge = wallTop + (billow - 0.5) * 0.16;
          float wallMask = smoothstep(wallEdge, wallEdge - 0.16, dir.y) * smoothstep(-0.08, 0.04, dir.y);
          wallMask *= clamp(uHaboobWallDist * 1.15, 0.0, 1.0) * (0.45 + 0.55 * stormArc);

          vec3 wallDark = mix(vec3(0.42, 0.24, 0.13), vec3(0.07, 0.08, 0.14), uNightFactor);
          vec3 wallCrest = mix(vec3(0.74, 0.46, 0.24), vec3(0.18, 0.21, 0.31), uNightFactor);
          vec3 wallCol = mix(wallDark, wallCrest, billow);

          // Internal static lightning veins flaring inside the rolling dust wall!
          float boltNoise = smoothstep(0.62, 0.88, fbm(vec2(atan(dir.z, dir.x) * 9.0, dir.y * 12.0 + floor(uTime * 4.0) * 3.7)));
          wallCol += vec3(0.78, 0.88, 1.25) * uLightningFlash * (0.35 + 1.35 * boltNoise) * stormArc;

          sky = mix(sky, wallCol, clamp(wallMask * 0.92, 0.0, 0.94));
        }

        // Breach dust-cloud & storm air wash
        vec3 dustWash = mix(vec3(0.76, 0.54, 0.32), vec3(0.14, 0.17, 0.26), uNightFactor);
        float totalDust = clamp(uDustOcclude * 0.48 + uHaboobIntensity * 0.36, 0.0, 0.65);
        sky = mix(sky, dustWash, totalDust * (1.0 - smoothstep(0.2, 0.9, h) * 0.4));

        // Lower hemisphere matches horizon haze seamlessly
        if (dir.y < 0.0) {
          sky = mix(uHorizonColor, uHorizonColor * 0.62, smoothstep(0.0, -0.35, dir.y));
        }

        gl_FragColor = vec4(sky, 1.0);
      }
    `,
  })

  const mesh = new THREE.Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.renderOrder = -10

  return {
    mesh,
    update(cameraPos, time, dustOcclude, env) {
      mesh.position.copy(cameraPos)
      uniforms.uTime.value = time
      uniforms.uDustOcclude.value = dustOcclude
      uniforms.uSunDir.value.copy(env.sunDir)
      uniforms.uZenithColor.value.copy(env.skyZenith)
      uniforms.uMidColor.value.copy(env.skyMid)
      uniforms.uHorizonColor.value.copy(env.skyHorizon)
      uniforms.uSunColor.value.copy(env.sunColor)
      uniforms.uNightFactor.value = env.nightFactor
      uniforms.uHaboobIntensity.value = env.haboobIntensity
      uniforms.uHaboobWallDist.value = env.haboobWallDist
      uniforms.uHaboobDir.value.copy(env.haboobDir)
      uniforms.uLightningFlash.value = env.lightningFlash
    },
    dispose() {
      geometry.dispose()
      material.dispose()
    },
  }
}
