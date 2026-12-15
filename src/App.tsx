import { type TouchEvent, useCallback, useEffect, useRef, useState } from 'react'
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
  pumpStatus: 'carried',
  action: { kind: 'plant_pump', label: 'Plant sand pump', key: 'E' },
  stunRemaining: 0,
  rideEnergy: 1,
  lureRemaining: 0,
  gripDistance: -1,
  gripBearingDeg: 0,
  noise: 0,
  sprintStamina: 1,
  isWinded: false,
  isSandWalking: false,
  hearNoise: 0.7,
  isOnRock: true,
  huntCommitted: false,
  flash: 0,
  banner: null,
  isSliding: false,
  isPointerLocked: false,
  isMuted: false,
  breachCount: 0,
  rideCount: 0,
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

  const handleToggleMute = useCallback(() => {
    worldRef.current?.toggleMute()
  }, [])

  const handleFocusWorm = useCallback(() => {
    worldRef.current?.focusWormNow()
  }, [])

  const endLookTouch = useCallback((e: TouchEvent) => {
    const look = lookTouchRef.current
    if (!look) return
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === look.id) {
        lookTouchRef.current = null
        return
      }
    }
  }, [])

  const handleVirtualInput = useCallback((partial: Partial<PlayerInput>) => {
    worldRef.current?.setVirtualInput(partial)
  }, [])

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#1b120b]">
      {/* 3D WebGL Viewport */}
      <div
        ref={mountRef}
        className="h-full w-full cursor-grab touch-none active:cursor-grabbing"
        onTouchStart={(e) => {
          // Track one look-finger by identifier so a second finger on the D-pad
          // doesn't hijack or reset the camera drag.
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
          const look = lookTouchRef.current
          if (!started || !look) return
          for (let i = 0; i < e.changedTouches.length; i++) {
            const t = e.changedTouches[i]
            if (t.identifier === look.id) {
              worldRef.current?.addTouchLook((t.clientX - look.x) * 1.4, (t.clientY - look.y) * 1.4)
              look.x = t.clientX
              look.y = t.clientY
              break
            }
          }
        }}
        onTouchEnd={endLookTouch}
        onTouchCancel={endLookTouch}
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
          onToggleMute={handleToggleMute}
          onFocusWorm={handleFocusWorm}
          onVirtualInput={handleVirtualInput}
        />
      )}
    </main>
  )
}

export default App
