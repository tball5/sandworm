import * as THREE from 'three'
import { SUN_DIR, WORLD_COLORS } from './constants'
import { DISPLAY_COLOR_GLSL, HAZE_GLSL } from './displayColor'

export interface SkyAtmosphere {
  mesh: THREE.Mesh
  uniforms: {
    uTime: { value: number }
    uSunDir: { value: THREE.Vector3 }
    uZenithColor: { value: THREE.Color }
    uMidColor: { value: THREE.Color }
    uHorizonColor: { value: THREE.Color }
    uSunColor: { value: THREE.Color }
    uDustOcclude: { value: number }
  }
  update: (cameraPos: THREE.Vector3, time: number, dustOcclude: number) => void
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

      varying vec3 vDir;

      ${DISPLAY_COLOR_GLSL}
      ${HAZE_GLSL}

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
        // Below the horizon the sky keeps its horizon colour, which distant dunes fade into
        dir.y = max(dir.y, 0.0);
        float h = clamp(dir.y, 0.0, 1.0);

        // Pale dusty blue zenith -> bleached desert mid-sky -> warm amber/ochre horizon
        vec3 sky = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.24, h));
        sky = mix(sky, uZenithColor, smoothstep(0.18, 0.78, h));

        // Subtle warm glow band near horizon in the solar hemisphere
        float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
        float horizonGlow = pow(1.0 - h, 4.2) * (0.45 + 0.55 * pow(sunDot, 2.0));
        sky += vec3(0.32, 0.16, 0.04) * horizonGlow;

        // High-altitude thin drifting dust veils / desert cirrus streaks
        if (dir.y > 0.02) {
          vec2 skyUV = dir.xz / (dir.y + 0.18);
          vec2 windDrift = vec2(uTime * 0.014, uTime * 0.008);
          float veil = fbm(skyUV * 0.65 - windDrift);
          float streaks = fbm(vec2(skyUV.x * 1.4 + skyUV.y * 0.5, skyUV.y * 0.45) - windDrift * 1.4);
          float dustVeil = smoothstep(0.42, 0.85, veil * 0.6 + streaks * 0.4) * smoothstep(0.02, 0.28, h) * (1.0 - smoothstep(0.55, 0.95, h));
          vec3 veilColor = mix(uHorizonColor * 1.08, uSunColor, pow(sunDot, 3.0) * 0.65);
          sky = mix(sky, veilColor, dustVeil * 0.24);
        }

        // Blazing sun disc + atmospheric Mie scatter halo
        float sunDisc = smoothstep(0.9991, 0.9995, sunDot);
        float sunVisibility = sunVisibilityIn(uDustOcclude);
        sky += sunHalo(sunDot) * sunVisibility;
        sky = mix(sky, vec3(1.55, 1.42, 1.18), sunDisc * sunVisibility);

        // Breach dust-cloud sky dimming & ochre air wash
        sky = dustWash(sky, uDustOcclude, 1.0 - smoothstep(0.2, 0.9, h) * 0.4);

        // The disc is far brighter than the sky, which is what makes it glow with post effects
        gl_FragColor = vec4(paintDisplay(sky) * (1.0 + 2.5 * sunDisc * sunVisibility), 1.0);
      }
    `,
  })

  const mesh = new THREE.Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.renderOrder = -10

  return {
    mesh,
    uniforms,
    update(cameraPos: THREE.Vector3, time: number, dustOcclude: number) {
      mesh.position.copy(cameraPos)
      uniforms.uTime.value = time
      uniforms.uDustOcclude.value = dustOcclude
    },
    dispose() {
      geometry.dispose()
      material.dispose()
    },
  }
}
