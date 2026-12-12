import * as THREE from 'three'
import { SUN_DIR, WIND_DIR } from './constants'
import {
  type DynamicTerrainState,
  sampleCrestFactor,
  sampleDuneHeight,
} from './duneMath'
import type { EnvironmentState } from './environmentCycle'

export interface DesertMotionSystem {
  group: THREE.Group
  setPixelRatio: (pixelRatio: number) => void
  update: (
    cameraPos: THREE.Vector3,
    playerPos: THREE.Vector3,
    time: number,
    dt: number,
    dynamicState: DynamicTerrainState,
    dustOcclude: number,
    env: EnvironmentState
  ) => void
  dispose: () => void
}

interface CrestRibbonAnchor {
  mesh: THREE.Mesh
  x: number
  z: number
  phase: number
  width: number
  length: number
}

interface ValleyCloud {
  mesh: THREE.Mesh
  offsetX: number
  offsetZ: number
  baseYOffset: number
  speed: number
  scale: number
}

export function createDesertMotionSystem(): DesertMotionSystem {
  const group = new THREE.Group()

  // ---------------------------------------------------------------------
  // 1. CREST-PEELING TRANSLUCENT SAND RIBBONS
  // ---------------------------------------------------------------------
  const ribbonUniforms = {
    uTime: { value: 0 },
    uSunDir: { value: SUN_DIR.clone() },
    uDustOcclude: { value: 0 },
    uSandColor: { value: new THREE.Color('#edd09c') },
    uHaboobIntensity: { value: 0 },
  }

  const ribbonGeo = new THREE.PlaneGeometry(1, 1, 20, 4)
  ribbonGeo.translate(0.5, 0, 0)

  const ribbonMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: ribbonUniforms,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uHaboobIntensity;
      varying vec2 vUv;
      varying vec3 vWorldPos;

      void main() {
        vUv = uv;
        vec3 pos = position;
        float t = pos.x;
        float speed = 3.8 + uHaboobIntensity * 4.5;
        float wave = sin(t * 5.5 - uTime * speed + pos.y * 4.0) * (0.22 + uHaboobIntensity * 0.16) * t;
        float lift = sin(t * 3.14159) * 0.14 - t * t * 0.26;
        pos.z += wave;
        pos.y += lift * 0.45;

        vec4 wp = modelMatrix * vec4(pos, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform float uDustOcclude;
      uniform vec3 uSandColor;
      uniform float uHaboobIntensity;
      varying vec2 vUv;
      varying vec3 vWorldPos;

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
        vec2 flowUv = vec2(vUv.x * 2.6 - uTime * (1.15 + uHaboobIntensity * 1.3), vUv.y * 3.2);
        float n1 = noise(flowUv);
        float n2 = noise(flowUv * 2.3 + vec2(-uTime * 0.9, 1.7));
        float wisp = smoothstep(0.28, 0.85, n1 * 0.65 + n2 * 0.35);

        float alongFade = smoothstep(0.0, 0.14, vUv.x) * (1.0 - smoothstep(0.35, 1.0, vUv.x));
        float edgeFade = pow(max(sin(vUv.y * 3.14159), 0.0), 1.4);

        float camDist = length(cameraPosition - vWorldPos);
        float distFade = smoothstep(5.0, 18.0, camDist) * (1.0 - smoothstep(140.0, 260.0, camDist));

        float alpha = wisp * alongFade * edgeFade * distFade * (0.34 + uHaboobIntensity * 0.24);
        if (alpha < 0.004) discard;

        vec3 viewDir = normalize(vWorldPos - cameraPosition);
        float forwardScatter = pow(max(dot(viewDir, normalize(uSunDir)), 0.0), 3.0);
        vec3 col = mix(uSandColor * 0.95, uSandColor * 1.25, forwardScatter * 0.65);
        col *= (1.0 - uDustOcclude * 0.3);

        gl_FragColor = vec4(col, alpha);
      }
    `,
  })

  const windYaw = Math.atan2(-WIND_DIR.y, WIND_DIR.x)
  const ribbons: CrestRibbonAnchor[] = []
  const RIBBON_COUNT = 34

  const findCrestSpotNear = (cx: number, cz: number, minR: number, maxR: number) => {
    let bestX = cx + (Math.random() - 0.5) * maxR
    let bestZ = cz + (Math.random() - 0.5) * maxR
    let bestScore = -1
    for (let attempt = 0; attempt < 16; attempt++) {
      const angle = Math.random() * Math.PI * 2
      const r = minR + Math.random() * (maxR - minR)
      const x = cx + Math.cos(angle) * r
      const z = cz + Math.sin(angle) * r
      const score = sampleCrestFactor(x, z)
      if (score > bestScore) {
        bestScore = score
        bestX = x
        bestZ = z
      }
    }
    return { x: bestX, z: bestZ }
  }

  for (let i = 0; i < RIBBON_COUNT; i++) {
    const mesh = new THREE.Mesh(ribbonGeo, ribbonMat)
    const length = 14 + Math.random() * 22
    const width = 4.5 + Math.random() * 8.5
    mesh.scale.set(length, width, 1)
    mesh.rotation.order = 'YXZ'
    mesh.rotation.y = windYaw + (Math.random() - 0.5) * 0.16
    mesh.rotation.x = Math.PI * 0.42 + (Math.random() - 0.5) * 0.12
    mesh.rotation.z = -0.14
    mesh.renderOrder = 3
    group.add(mesh)

    const spot = findCrestSpotNear(0, 0, 12, 195)
    ribbons.push({
      mesh,
      x: spot.x,
      z: spot.z,
      phase: Math.random() * 10,
      width,
      length,
    })
  }

  // ---------------------------------------------------------------------
  // 2. DRIFTING VALLEY DUST CLOUDS
  // ---------------------------------------------------------------------
  const cloudUniforms = {
    uTime: { value: 0 },
    uSunDir: { value: SUN_DIR.clone() },
    uDustOcclude: { value: 0 },
    uDustColor: { value: new THREE.Color('#c99459') },
    uHaboobIntensity: { value: 0 },
  }
  const cloudGeo = new THREE.PlaneGeometry(1, 1)
  const cloudMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: cloudUniforms,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec3 center = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        vec3 toCam = normalize(vec3(cameraPosition.x - center.x, 0.0, cameraPosition.z - center.z));
        vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), toCam));
        vec3 up = vec3(0.0, 1.0, 0.0);
        float sx = length(vec3(modelMatrix[0].xyz));
        float sy = length(vec3(modelMatrix[1].xyz));
        vec3 worldPos = center + right * position.x * sx + up * position.y * sy;
        vWorldPos = worldPos;
        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform float uDustOcclude;
      uniform vec3 uDustColor;
      uniform float uHaboobIntensity;
      varying vec2 vUv;
      varying vec3 vWorldPos;

      float hash21(vec2 p) {
        p = fract(p * vec2(234.34, 435.345));
        p += dot(p, p + 34.23);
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
        vec2 centered = (vUv - 0.5) * 2.0;
        float r2 = dot(centered, centered);
        if (r2 > 1.0) discard;
        float radial = pow(1.0 - r2, 1.9);

        float n = noise(vUv * 3.5 + vec2(-uTime * 0.08, uTime * 0.03))
                * 0.65 + noise(vUv * 7.2 - vec2(uTime * 0.14, 0.0)) * 0.35;

        float camDist = length(cameraPosition - vWorldPos);
        float distFade = smoothstep(22.0, 75.0, camDist) * (1.0 - smoothstep(380.0, 620.0, camDist));
        float alpha = radial * smoothstep(0.22, 0.85, n) * distFade * (0.14 + uDustOcclude * 0.09 + uHaboobIntensity * 0.16);
        if (alpha < 0.004) discard;

        vec3 viewDir = normalize(vWorldPos - cameraPosition);
        float sunBoost = pow(max(dot(viewDir, normalize(uSunDir)), 0.0), 3.0);
        vec3 col = mix(uDustColor, uDustColor * 1.28, sunBoost * 0.6);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  })

  const clouds: ValleyCloud[] = []
  const CLOUD_COUNT = 26
  for (let i = 0; i < CLOUD_COUNT; i++) {
    const mesh = new THREE.Mesh(cloudGeo, cloudMat)
    const scale = 55 + Math.random() * 85
    mesh.scale.set(scale, scale * 0.38, 1)
    mesh.renderOrder = 2
    group.add(mesh)
    clouds.push({
      mesh,
      offsetX: (Math.random() - 0.5) * 580,
      offsetZ: (Math.random() - 0.5) * 580,
      baseYOffset: 4 + Math.random() * 14,
      speed: 4.5 + Math.random() * 6.5,
      scale,
    })
  }

  // ---------------------------------------------------------------------
  // 3. AIRBORNE SUNLIT GRIT & NEAR-LENS DRIFTING DUST MOTES
  // ---------------------------------------------------------------------
  const GRIT_COUNT = 2400
  const gritPositions = new Float32Array(GRIT_COUNT * 3)
  const gritSeeds = new Float32Array(GRIT_COUNT * 3)
  const BOX_XZ = 140
  const BOX_Y = 34

  for (let i = 0; i < GRIT_COUNT; i++) {
    gritPositions[i * 3] = Math.random() * BOX_XZ
    gritPositions[i * 3 + 1] = Math.random() * BOX_Y
    gritPositions[i * 3 + 2] = Math.random() * BOX_XZ
    gritSeeds[i * 3] = Math.random()
    gritSeeds[i * 3 + 1] = 0.5 + Math.random()
    gritSeeds[i * 3 + 2] = 0.4 + Math.random() * 1.4
  }

  const gritGeo = new THREE.BufferGeometry()
  gritGeo.setAttribute('position', new THREE.BufferAttribute(gritPositions, 3))
  gritGeo.setAttribute('aSeed', new THREE.BufferAttribute(gritSeeds, 3))

  const gritUniforms = {
    uTime: { value: 0 },
    uCamPos: { value: new THREE.Vector3() },
    uWindDir: { value: WIND_DIR.clone() },
    uSunDir: { value: SUN_DIR.clone() },
    uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) },
    uDustOcclude: { value: 0 },
    uSandColor: { value: new THREE.Color('#edd09c') },
    uHaboobIntensity: { value: 0 },
  }

  const gritMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    uniforms: gritUniforms,
    vertexShader: /* glsl */ `
      attribute vec3 aSeed;
      uniform float uTime;
      uniform vec3 uCamPos;
      uniform vec2 uWindDir;
      uniform float uPixelRatio;
      uniform float uHaboobIntensity;

      varying float vAlpha;
      varying float vGlint;

      void main() {
        vec3 boxSize = vec3(${BOX_XZ.toFixed(1)}, ${BOX_Y.toFixed(1)}, ${BOX_XZ.toFixed(1)});
        float windSpeed = (12.0 + uHaboobIntensity * 20.0) * aSeed.y;
        vec3 drift = vec3(
          uWindDir.x * uTime * windSpeed,
          sin(uTime * 1.3 + aSeed.x * 25.0) * 1.6,
          uWindDir.y * uTime * windSpeed
        );
        vec3 rel = mod(position + drift - uCamPos + boxSize * 0.5, boxSize) - boxSize * 0.5;
        vec3 worldPos = uCamPos + rel;

        vec4 mvPos = viewMatrix * vec4(worldPos, 1.0);
        float dist = max(-mvPos.z, 0.5);

        float edgeFade = smoothstep(70.0, 42.0, length(rel.xz)) * smoothstep(0.8, 3.2, dist);
        vAlpha = edgeFade * (0.28 + 0.36 * aSeed.x);
        vGlint = pow(0.5 + 0.5 * sin(uTime * 4.5 + aSeed.x * 60.0), 4.0);

        float size = (16.0 * aSeed.z * uPixelRatio) / dist;
        gl_PointSize = clamp(size, 1.2, 9.0);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uDustOcclude;
      uniform vec3 uSandColor;
      uniform float uHaboobIntensity;
      varying float vAlpha;
      varying float vGlint;

      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float r2 = dot(c, c);
        if (r2 > 0.25) discard;
        float soft = pow(1.0 - r2 * 4.0, 1.8);
        vec3 col = mix(uSandColor, uSandColor * 1.38, vGlint * 0.55);
        col *= (1.0 - uDustOcclude * 0.22);
        gl_FragColor = vec4(col, soft * vAlpha * (1.0 + uDustOcclude * 0.5 + uHaboobIntensity * 0.8));
      }
    `,
  })

  const gritPoints = new THREE.Points(gritGeo, gritMat)
  gritPoints.frustumCulled = false
  gritPoints.renderOrder = 4
  group.add(gritPoints)

  return {
    group,
    setPixelRatio(pixelRatio) {
      gritUniforms.uPixelRatio.value = pixelRatio
    },
    update(cameraPos, playerPos, time, dt, dynamicState, dustOcclude, env) {
      ribbonUniforms.uTime.value = time
      ribbonUniforms.uDustOcclude.value = dustOcclude
      ribbonUniforms.uSunDir.value.copy(env.sunDir)
      ribbonUniforms.uSandColor.value.copy(env.sandCrest)
      ribbonUniforms.uHaboobIntensity.value = env.haboobIntensity

      cloudUniforms.uTime.value = time
      cloudUniforms.uDustOcclude.value = dustOcclude
      cloudUniforms.uSunDir.value.copy(env.sunDir)
      cloudUniforms.uDustColor.value.copy(env.dustColor)
      cloudUniforms.uHaboobIntensity.value = env.haboobIntensity

      gritUniforms.uTime.value = time
      gritUniforms.uCamPos.value.copy(cameraPos)
      gritUniforms.uDustOcclude.value = dustOcclude
      gritUniforms.uSunDir.value.copy(env.sunDir)
      gritUniforms.uSandColor.value.copy(env.sandCrest)
      gritUniforms.uHaboobIntensity.value = env.haboobIntensity

      for (let i = 0; i < ribbons.length; i++) {
        const rb = ribbons[i]
        const dx = rb.x - playerPos.x
        const dz = rb.z - playerPos.z
        if (dx * dx + dz * dz > 235 * 235) {
          const spot = findCrestSpotNear(playerPos.x, playerPos.z, 35, 210)
          rb.x = spot.x
          rb.z = spot.z
        }
        const h = sampleDuneHeight(rb.x, rb.z, dynamicState)
        rb.mesh.position.set(rb.x, h + 0.35, rb.z)
      }

      const wrapSpan = 580
      const halfSpan = wrapSpan * 0.5
      const windSpeedBoost = 1.0 + env.haboobIntensity * 1.9
      for (let i = 0; i < clouds.length; i++) {
        const cl = clouds[i]
        cl.offsetX += WIND_DIR.x * cl.speed * windSpeedBoost * dt
        cl.offsetZ += WIND_DIR.y * cl.speed * windSpeedBoost * dt
        if (cl.offsetX - playerPos.x > halfSpan) cl.offsetX -= wrapSpan
        if (cl.offsetX - playerPos.x < -halfSpan) cl.offsetX += wrapSpan
        if (cl.offsetZ - playerPos.z > halfSpan) cl.offsetZ -= wrapSpan
        if (cl.offsetZ - playerPos.z < -halfSpan) cl.offsetZ += wrapSpan

        const h = sampleDuneHeight(cl.offsetX, cl.offsetZ, dynamicState)
        cl.mesh.position.set(cl.offsetX, h + cl.baseYOffset, cl.offsetZ)
      }
    },
    dispose() {
      ribbonGeo.dispose()
      ribbonMat.dispose()
      cloudGeo.dispose()
      cloudMat.dispose()
      gritGeo.dispose()
      gritMat.dispose()
    },
  }
}
