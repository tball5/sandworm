import * as THREE from 'three'

export interface SandTrailSystem {
  readonly texture: THREE.Texture
  readonly anchor: THREE.Vector2
  readonly span: number
  stampFootprint: (x: number, z: number, yaw: number, strength?: number) => void
  stampGlide: (x: number, z: number, radius: number, strength?: number) => void
  stampImpact: (x: number, z: number, radius: number, strength?: number) => void
  update: (
    renderer: THREE.WebGLRenderer,
    playerPos: THREE.Vector3,
    dt: number,
    haboobIntensity: number
  ) => void
  dispose: () => void
}

const TEX_SIZE = 512
const WORLD_SPAN = 96.0 // 96m x 96m around player -> ~18.7cm per texel!
const MAX_STAMPS = 8

export function createSandTrailSystem(): SandTrailSystem {
  const rtOpts: THREE.RenderTargetOptions = {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
    wrapS: THREE.ClampToEdgeWrapping,
    wrapT: THREE.ClampToEdgeWrapping,
    depthBuffer: false,
    stencilBuffer: false,
  }

  let rtRead = new THREE.WebGLRenderTarget(TEX_SIZE, TEX_SIZE, rtOpts)
  let rtWrite = new THREE.WebGLRenderTarget(TEX_SIZE, TEX_SIZE, rtOpts)

  const anchor = new THREE.Vector2(0, 0)
  let initialized = false

  // Stamp queue packed into vec4 arrays:
  // pos: (worldX, worldZ, radius, depthStrength)
  // dir: (cosYaw, sinYaw, elongation, kind)
  const stampPos: THREE.Vector4[] = []
  const stampDir: THREE.Vector4[] = []
  for (let i = 0; i < MAX_STAMPS; i++) {
    stampPos.push(new THREE.Vector4(0, 0, 0.4, 0))
    stampDir.push(new THREE.Vector4(1, 0, 1, 0))
  }
  let stampCount = 0

  const uniforms = {
    uPrevTex: { value: rtRead.texture as THREE.Texture },
    uUvShift: { value: new THREE.Vector2(0, 0) },
    uAnchor: { value: anchor.clone() },
    uSpan: { value: WORLD_SPAN },
    uErode: { value: 0.996 },
    uInit: { value: 1.0 },
    uStampCount: { value: 0 },
    uStampPos: { value: stampPos },
    uStampDir: { value: stampDir },
  }

  const quadMat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uPrevTex;
      uniform vec2 uUvShift;
      uniform vec2 uAnchor;
      uniform float uSpan;
      uniform float uErode;
      uniform float uInit;
      uniform int uStampCount;
      uniform vec4 uStampPos[${MAX_STAMPS}];
      uniform vec4 uStampDir[${MAX_STAMPS}];

      varying vec2 vUv;

      void main() {
        if (uInit > 0.5) {
          gl_FragColor = vec4(0.5, 0.0, 0.0, 1.0);
          return;
        }

        // Reproject previous height/churn trail into the newly snapped player window
        vec2 prevUv = vUv + uUvShift;
        float hDelta = 0.0;
        float churn = 0.0;
        if (prevUv.x > 0.01 && prevUv.x < 0.99 && prevUv.y > 0.01 && prevUv.y < 0.99) {
          vec4 prev = texture2D(uPrevTex, prevUv);
          hDelta = (prev.r - 0.5) * uErode;
          churn = prev.g * uErode;
        }

        // World XZ of this texel
        vec2 worldXZ = uAnchor + (vUv - 0.5) * uSpan;

        for (int i = 0; i < ${MAX_STAMPS}; i++) {
          if (i >= uStampCount) break;
          vec4 sp = uStampPos[i];
          vec4 sd = uStampDir[i];
          vec2 rel = worldXZ - sp.xy;
          float r = max(sp.z, 0.15);

          // Rotate into stamp-local frame for elongated boot prints
          vec2 loc = vec2(
            rel.x * sd.x + rel.y * sd.y,
            -rel.x * sd.y + rel.y * sd.x
          );
          loc.x /= max(sd.z, 0.5);

          float d = length(loc) / r;
          if (d < 2.2) {
            // Recessed center footprint/trench + displaced raised sand rim around edges
            float indent = -exp(-d * d * 2.6) * sp.w;
            float rim = exp(-pow(d - 1.18, 2.0) * 6.5) * sp.w * 0.42;
            float stampVal = indent + rim;

            // Blend strongly into existing trail without exploding past [-0.48, +0.48]
            hDelta = clamp(mix(hDelta, stampVal, 0.68) + stampVal * 0.25, -0.48, 0.48);
            churn = max(churn, exp(-d * d * 1.4) * clamp(sp.w * 2.8, 0.0, 1.0));
          }
        }

        gl_FragColor = vec4(clamp(0.5 + hDelta, 0.0, 1.0), clamp(churn, 0.0, 1.0), 0.0, 1.0);
      }
    `,
  })

  const quadGeo = new THREE.PlaneGeometry(2, 2)
  const quadMesh = new THREE.Mesh(quadGeo, quadMat)
  const rtScene = new THREE.Scene()
  rtScene.add(quadMesh)
  const rtCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)

  const enqueueStamp = (
    x: number,
    z: number,
    radius: number,
    strength: number,
    cosY: number,
    sinY: number,
    elongation: number,
    kind: number
  ) => {
    if (stampCount >= MAX_STAMPS) return
    stampPos[stampCount].set(x, z, radius, strength)
    stampDir[stampCount].set(cosY, sinY, elongation, kind)
    stampCount++
  }

  return {
    get texture() {
      return rtRead.texture
    },
    anchor,
    span: WORLD_SPAN,

    stampFootprint(x, z, yaw, strength = 0.22) {
      enqueueStamp(x, z, 0.34, strength, Math.sin(yaw), Math.cos(yaw), 1.65, 0)
    },

    stampGlide(x, z, radius, strength = 0.30) {
      enqueueStamp(x, z, radius, strength, 1, 0, 1.0, 1)
    },

    stampImpact(x, z, radius, strength = 0.36) {
      enqueueStamp(x, z, radius, strength, 1, 0, 1.0, 2)
    },

    update(renderer, playerPos, dt, haboobIntensity) {
      const prevTarget = renderer.getRenderTarget()
      const texelSize = WORLD_SPAN / TEX_SIZE
      const newX = Math.round(playerPos.x / texelSize) * texelSize
      const newZ = Math.round(playerPos.z / texelSize) * texelSize

      if (!initialized) {
        anchor.set(newX, newZ)
        uniforms.uInit.value = 1.0
        renderer.setRenderTarget(rtRead)
        renderer.render(rtScene, rtCamera)
        renderer.setRenderTarget(rtWrite)
        renderer.render(rtScene, rtCamera)
        renderer.setRenderTarget(prevTarget)
        uniforms.uInit.value = 0.0
        initialized = true
        stampCount = 0
        return
      }

      const shiftX = (newX - anchor.x) / WORLD_SPAN
      const shiftZ = (newZ - anchor.y) / WORLD_SPAN
      anchor.set(newX, newZ)

      // Wind gradually erodes footprints back into ripples (faster during a haboob sandstorm!)
      const erodeRate = 0.042 + haboobIntensity * 0.14
      uniforms.uPrevTex.value = rtRead.texture
      uniforms.uUvShift.value.set(shiftX, shiftZ)
      uniforms.uAnchor.value.copy(anchor)
      uniforms.uErode.value = Math.exp(-erodeRate * Math.min(dt, 0.05))
      uniforms.uStampCount.value = stampCount

      renderer.setRenderTarget(rtWrite)
      renderer.render(rtScene, rtCamera)
      renderer.setRenderTarget(prevTarget)

      // Swap ping-pong buffers
      const tmp = rtRead
      rtRead = rtWrite
      rtWrite = tmp
      stampCount = 0
    },

    dispose() {
      rtRead.dispose()
      rtWrite.dispose()
      quadGeo.dispose()
      quadMat.dispose()
    },
  }
}
