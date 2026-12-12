import { useCallback, useEffect, useRef, useState } from 'react'
import { Hud } from './components/Hud'
import type { PlayerInput } from './player/character'
import {
  createDesertWorld,
  type DesertWorldController,
  type HudSnapshot,
} from './world/desertWorld'

const INITIAL_HUD: HudSnapshot = {
  wormPhase: 'patrol',
  wormDistance: 220,
  wormBearingDeg: 0,
  tremorIntensity: 0,
  playerNoise: 0,
  pumpStatus: 'carried',
  pumpDistance: 0,
  pumpBearingDeg: 0,
  monolithBearingDeg: 0,
  monolithDistance: 230,
  monolithName: 'SIROCCO SPIRE',
  awakenedMonoliths: 0,
  totalMonoliths: 5,
  timePhase: 'HIGH SUN',
  haboobIntensity: 0,
  cameraHeadingDeg: 0,
  isSliding: false,
  isWindSailing: false,
  isOnSafeRock: false,
  isRidingWorm: false,
  canMountWorm: false,
  contextAction: 'plant_pump',
  contextLabel: 'Plant Sand Pump [E]',
  swallowFlash: 0,
  eventBanner: null,
  isPointerLocked: false,
  isMuted: false,
  volume: 0.85,
  breachCount: 0,
}

export function App() {
  const mountRef = useRef<HTMLDivElement | null>(null)
  const worldRef = useRef<DesertWorldController | null>(null)
  const [started, setStarted] = useState(false)
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD)
  const [webglError, setWebglError] = useState<string | null>(null)
  const lookTouchRef = useRef<{ id: number; x: number; y: number } | null>(null)

  useEffect(() => {
    const el = mountRef.current
    if (!el) return

    let controller: DesertWorldController | null = null
    try {
      controller = createDesertWorld(el, (snapshot) => {
        setHud(snapshot)
      })
      worldRef.current = controller
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Unable to initialize WebGL 3D desert renderer.'
      queueMicrotask(() => setWebglError(message))
    }

    return () => {
      controller?.dispose()
      worldRef.current = null
    }
  }, [])

  const handleStart = useCallback(() => {
    setStarted(true)
    worldRef.current?.startExperience()
  }, [])

  const handlePrimaryAction = useCallback(() => {
    worldRef.current?.performPrimaryAction()
  }, [])

  const handleDismountWorm = useCallback(() => {
    worldRef.current?.dismountWorm()
  }, [])

  const handleToggleMute = useCallback(() => {
    worldRef.current?.toggleMute()
  }, [])

  const handleSetVolume = useCallback((v: number) => {
    worldRef.current?.setVolume(v)
  }, [])

  const handleFocusWorm = useCallback(() => {
    worldRef.current?.focusWormNow()
  }, [])

  const handleVirtualInput = useCallback((partial: Partial<PlayerInput>) => {
    worldRef.current?.setVirtualInput(partial)
  }, [])

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#1b120b]">
      {/* 3D WebGL Viewport with identifier-tracked multi-touch orbit */}
      <div
        ref={mountRef}
        className="h-full w-full cursor-grab touch-none active:cursor-grabbing"
        onTouchStart={(e) => {
          if (!started || lookTouchRef.current) return
          for (let i = 0; i < e.changedTouches.length; i++) {
            const t = e.changedTouches[i]
            if (t.target === mountRef.current || t.target === mountRef.current?.firstChild) {
              lookTouchRef.current = { id: t.identifier, x: t.clientX, y: t.clientY }
              break
            }
          }
        }}
        onTouchMove={(e) => {
          if (!started || !lookTouchRef.current) return
          for (let i = 0; i < e.changedTouches.length; i++) {
            const t = e.changedTouches[i]
            if (t.identifier === lookTouchRef.current.id) {
              const dx = t.clientX - lookTouchRef.current.x
              const dy = t.clientY - lookTouchRef.current.y
              lookTouchRef.current.x = t.clientX
              lookTouchRef.current.y = t.clientY
              worldRef.current?.addTouchLook(dx * 1.4, dy * 1.4)
              break
            }
          }
        }}
        onTouchEnd={(e) => {
          if (!lookTouchRef.current) return
          for (let i = 0; i < e.changedTouches.length; i++) {
            if (e.changedTouches[i].identifier === lookTouchRef.current.id) {
              lookTouchRef.current = null
              break
            }
          }
        }}
        onTouchCancel={(e) => {
          if (!lookTouchRef.current) return
          for (let i = 0; i < e.changedTouches.length; i++) {
            if (e.changedTouches[i].identifier === lookTouchRef.current.id) {
              lookTouchRef.current = null
              break
            }
          }
        }}
      />

      {webglError ? (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#18100a]/90 p-6 text-center">
          <div className="max-w-md rounded-2xl border border-[#f5d8a8]/20 bg-[#24180e] p-6">
            <h2 className="text-lg font-medium tracking-wider text-[#f7e2be]">
              WebGL Renderer Unavailable
            </h2>
            <p className="mt-2 text-sm text-[#e0c7a3]/80">{webglError}</p>
          </div>
        </div>
      ) : (
        <Hud
          started={started}
          hud={hud}
          onStart={handleStart}
          onPrimaryAction={handlePrimaryAction}
          onDismountWorm={handleDismountWorm}
          onToggleMute={handleToggleMute}
          onSetVolume={handleSetVolume}
          onFocusWorm={handleFocusWorm}
          onVirtualInput={handleVirtualInput}
        />
      )}
    </main>
  )
}

export default App
