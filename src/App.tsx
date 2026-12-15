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
  // Fingers on the 3D view (not on HUD controls): one drags the camera, two pinch to zoom
  const touchesRef = useRef(new Map<number, { x: number; y: number }>())
  const pinchRef = useRef<number | null>(null)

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

  const pinchDistance = () => {
    const [a, b] = [...touchesRef.current.values()]
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0
  }

  const endViewTouch = useCallback((e: TouchEvent) => {
    for (let i = 0; i < e.changedTouches.length; i++) touchesRef.current.delete(e.changedTouches[i].identifier)
    // Dropping to one finger goes back to dragging, from where that finger is now
    pinchRef.current = touchesRef.current.size >= 2 ? pinchDistance() : null
  }, [])

  const handleVirtualInput = useCallback((partial: Partial<PlayerInput>) => {
    worldRef.current?.setVirtualInput(partial)
  }, [])

  return (
    <main className="relative h-dvh w-screen overflow-hidden bg-[#1b120b]">
      {/* 3D WebGL Viewport */}
      <div
        ref={mountRef}
        className="h-full w-full cursor-grab touch-none active:cursor-grabbing"
        onTouchStart={(e) => {
          // Only fingers that land on the 3D view count; the joystick and buttons
          // track their own, so moving and looking work at the same time.
          if (!started) return
          for (let i = 0; i < e.changedTouches.length; i++) {
            const t = e.changedTouches[i]
            if (t.target === mountRef.current || t.target === mountRef.current?.firstChild) {
              touchesRef.current.set(t.identifier, { x: t.clientX, y: t.clientY })
            }
          }
          if (touchesRef.current.size >= 2) pinchRef.current = pinchDistance()
        }}
        onTouchMove={(e) => {
          if (!started) return
          const touches = touchesRef.current
          let moved: { dx: number; dy: number } | null = null
          for (let i = 0; i < e.changedTouches.length; i++) {
            const t = e.changedTouches[i]
            const prev = touches.get(t.identifier)
            if (!prev) continue
            moved = { dx: t.clientX - prev.x, dy: t.clientY - prev.y }
            touches.set(t.identifier, { x: t.clientX, y: t.clientY })
          }
          if (!moved) return
          if (touches.size >= 2 && pinchRef.current !== null) {
            const d = pinchDistance()
            worldRef.current?.addTouchZoom(d - pinchRef.current)
            pinchRef.current = d
          } else if (touches.size === 1) {
            worldRef.current?.addTouchLook(moved.dx * 1.4, moved.dy * 1.4)
          }
        }}
        onTouchEnd={endViewTouch}
        onTouchCancel={endViewTouch}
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
