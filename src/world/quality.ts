/**
 * Render quality. Phones get a lighter version of the same scene: lower resolution,
 * no MSAA, a smaller shadow map, a coarser sand mesh and a cheaper sand shader.
 * On every device the resolution then adapts to keep the frame rate up.
 * Force a tier with ?quality=low or ?quality=high.
 * Computers also get post effects (contact shading, sun glow); ?effects=off turns them off.
 */
export interface QualitySettings {
  low: boolean
  /** Device-pixel-ratio cap, and the floor the adaptive scaler may drop to */
  maxPixelRatio: number
  minPixelRatio: number
  antialias: boolean
  shadowMapSize: number
  /** Sand mesh grid segments per side */
  terrainSegments: number
  /** Contact shading and sun glow (postEffects.ts) */
  postEffects: boolean
}

export function detectQuality(): QualitySettings {
  const params = new URLSearchParams(window.location.search)
  const forced = params.get('quality')
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false
  const smallScreen = Math.min(window.screen.width, window.screen.height) < 900
  const low = forced ? forced === 'low' : coarse && smallScreen
  const dpr = window.devicePixelRatio || 1
  return low
    ? {
        low,
        maxPixelRatio: Math.min(dpr, 1.25),
        minPixelRatio: Math.min(dpr, 0.65),
        antialias: false,
        shadowMapSize: 1024,
        terrainSegments: 160,
        postEffects: false,
      }
    : {
        low,
        maxPixelRatio: Math.min(dpr, 2),
        minPixelRatio: Math.min(dpr, 0.85),
        antialias: true,
        shadowMapSize: 2048,
        terrainSegments: 236,
        // Quest's browser discards the multisampled buffer the effects draw onto twice
        postEffects: params.get('effects') !== 'off' && !/OculusBrowser/.test(navigator.userAgent),
      }
}

/**
 * Lowers the render resolution when frames run slow and raises it back when there is
 * headroom. Call tick() every frame with that frame's real duration in seconds.
 */
export function createResolutionScaler(
  quality: QualitySettings,
  apply: (pixelRatio: number) => void,
  /** Called once if frames stay slow: drop the post effects before losing more sharpness */
  dropEffects: () => void
) {
  let pixelRatio = quality.maxPixelRatio
  let frames = 0
  let elapsed = 0
  let goodWindows = 0
  let slowWindows = 0
  let warmup = 5
  let effectsDropped = false
  return {
    get pixelRatio() {
      return pixelRatio
    },
    tick(frameSeconds: number) {
      // Ignore stalls (tab switches, loading hitches)
      if (frameSeconds > 0.25) return
      warmup -= frameSeconds
      frames++
      elapsed += frameSeconds
      if (elapsed < 1.5) return
      const fps = frames / elapsed
      frames = 0
      elapsed = 0
      // Models and shaders load during the first seconds; slow frames then prove nothing
      slowWindows = fps < 48 && warmup <= 0 ? slowWindows + 1 : 0
      if (slowWindows >= 2 && !effectsDropped) {
        effectsDropped = true
        dropEffects()
        return
      }
      if (fps < 48 && pixelRatio > quality.minPixelRatio + 0.01) {
        pixelRatio = Math.max(quality.minPixelRatio, pixelRatio - (fps < 35 ? 0.25 : 0.12))
        goodWindows = 0
        apply(pixelRatio)
      } else if (fps > 58 && pixelRatio < quality.maxPixelRatio - 0.01) {
        // Climb back slowly, so it doesn't bounce between two settings
        if (++goodWindows >= 3) {
          pixelRatio = Math.min(quality.maxPixelRatio, pixelRatio + 0.1)
          goodWindows = 0
          apply(pixelRatio)
        }
      } else {
        goodWindows = 0
      }
    },
  }
}
