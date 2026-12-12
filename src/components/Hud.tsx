import {
  Compass,
  Eye,
  HelpCircle,
  Radio,
  Volume2,
  VolumeX,
  Wind,
} from 'lucide-react'
import { useState } from 'react'
import type { WormPhase } from '../entities/sandWorm'
import type { PlayerInput } from '../player/character'
import { RIDE_TUNING } from '../world/constants'
import type { HudSnapshot } from '../world/desertWorld'

const PHASE_LABELS: Record<WormPhase, string> = {
  patrol: 'Subterranean patrol',
  approaching: 'Attracted to pump',
  breaching: 'Leviathan breaching',
  submerging: 'Submerging',
  stunned: 'Stunned on the surface',
  ridden: 'Riding the worm',
  diving: 'Diving',
}

interface HudProps {
  started: boolean
  hud: HudSnapshot
  onStart: () => void
  onPrimaryAction: () => void
  onToggleMute: () => void
  onFocusWorm: () => void
  onVirtualInput: (partial: Partial<PlayerInput>) => void
}

export function Hud({
  started,
  hud,
  onStart,
  onPrimaryAction,
  onToggleMute,
  onFocusWorm,
  onVirtualInput,
}: HudProps) {
  const [showControls, setShowControls] = useState(false)

  const phaseLabel = PHASE_LABELS[hud.wormPhase]
  const isAlert =
    hud.wormPhase === 'approaching' ||
    hud.wormPhase === 'breaching' ||
    hud.wormPhase === 'stunned'
  const isRiding = hud.wormPhase === 'ridden'
  const ridePercent = Math.round(hud.rideEnergy * 100)
  const rideLow = hud.rideEnergy < RIDE_TUNING.warnThreshold

  const tremorPercent = Math.min(100, Math.round(hud.tremorIntensity * 100))

  // Map relative bearing (-180..180) onto a sleek horizontal radar bar (-90..90 clamped)
  const clampedBearing = Math.max(-85, Math.min(85, hud.wormBearingDeg))
  const radarPosPercent = 50 + (clampedBearing / 85) * 44

  if (!started) {
    return (
      <div className="pointer-events-none fixed inset-0 z-20 flex flex-col items-center justify-between px-6 py-10">
        {/* Soft vignette to frame typography without obscuring the live sunlit dunes */}
        <div className="pointer-events-none fixed inset-0 bg-gradient-to-b from-[#1a1109]/55 via-transparent to-[#1a1109]/75" />

        <div className="relative z-10 flex items-center gap-2.5 rounded-full border border-[#f5d8a8]/20 bg-[#1a110a]/45 px-4 py-1.5 text-[11px] font-medium tracking-[0.26em] text-[#ecd4ae]/90 uppercase backdrop-blur-md">
          <Wind className="h-3.5 w-3.5 text-[#e6ad63]" />
          <span>Interactive 3D Desert World</span>
        </div>

        <div className="relative z-10 flex max-w-xl flex-col items-center text-center">
          <h1 className="text-5xl font-light tracking-[0.34em] text-[#fbf0dc] drop-shadow-[0_6px_32px_rgba(0,0,0,0.55)] sm:text-7xl">
            DUNEFALL
          </h1>
          <p className="mt-4 max-w-md text-sm leading-relaxed tracking-wide text-[#f0dec0]/85 drop-shadow sm:text-base">
            Roam an endless wind-carved dune sea. Plant the sand pump to summon
            the leviathan from below — survive the breach, and it's yours to ride.
          </p>

          <button
            type="button"
            onClick={onStart}
            className="pointer-events-auto mt-8 cursor-pointer rounded-full border border-[#f3c682]/60 bg-[#e4a657]/25 px-9 py-3.5 text-xs font-semibold tracking-[0.28em] text-[#fff3de] uppercase shadow-[0_0_40px_rgba(228,166,87,0.28)] backdrop-blur-md transition duration-300 hover:scale-[1.03] hover:border-[#ffd79a] hover:bg-[#e4a657]/40 active:scale-[0.98]"
          >
            Enter the Dunes
          </button>
        </div>

        <div className="relative z-10 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 rounded-2xl border border-[#f5d8a8]/15 bg-[#160f09]/55 px-5 py-3 text-[11px] tracking-wider text-[#e8d5b7]/80 backdrop-blur-md">
          <span>
            <strong className="text-[#ffd392]">WASD</strong> Move
          </span>
          <span className="opacity-35">•</span>
          <span>
            <strong className="text-[#ffd392]">SHIFT</strong> Sprint &amp; Dune Glide
          </span>
          <span className="opacity-35">•</span>
          <span>
            <strong className="text-[#ffd392]">DRAG / DBL-CLICK</strong> Orbit Camera
          </span>
          <span className="opacity-35">•</span>
          <span>
            <strong className="text-[#ffd392]">E</strong> Plant Sand Pump
          </span>
          <span className="opacity-35">•</span>
          <span>
            <strong className="text-[#ffd392]">F</strong> Track Worm
          </span>
          <span className="opacity-35">•</span>
          <span>
            <strong className="text-[#ffd392]">E</strong> Hook On (stunned worm)
          </span>
        </div>
      </div>
    )
  }

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-4 sm:p-6">
      {/* TOP BAR: Seismic Worm Telemetry + Utility Controls */}
      <div className="flex items-start justify-between gap-4">
        {/* Top-Left: Seismic Compass & Worm Status */}
        <button
          type="button"
          onClick={onFocusWorm}
          title="Click or hold F to look toward the sand worm"
          className="pointer-events-auto group flex w-60 cursor-pointer flex-col gap-2 rounded-2xl border border-[#f5d8a8]/18 bg-[#18100a]/52 px-4 py-3 text-left backdrop-blur-md transition hover:border-[#f5c782]/45 hover:bg-[#18100a]/68 sm:w-68"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span
                className={`h-2 w-2 rounded-full ${
                  isAlert
                    ? 'animate-ping bg-[#ff7e33]'
                    : 'animate-pulse-slow bg-[#e6b36a]'
                }`}
              />
              <span
                className={`text-[10px] font-semibold tracking-[0.22em] uppercase ${
                  isAlert ? 'text-[#ffb473]' : 'text-[#e8cfa5]/85'
                }`}
              >
                {phaseLabel}
              </span>
            </div>
            <span className="font-mono text-xs text-[#f8e4c2]/90">
              {hud.wormDistance}m
            </span>
          </div>

          {/* Relative Bearing Radar Track */}
          <div className="relative h-4 w-full overflow-hidden rounded-full bg-[#2c1e12]/70">
            <div className="absolute inset-y-0 left-1/2 w-px bg-[#f5d8a8]/20" />
            <div
              className="absolute top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center gap-1 transition-all duration-75"
              style={{ left: `${radarPosPercent}%` }}
            >
              <Compass
                className={`h-3.5 w-3.5 ${
                  isAlert ? 'text-[#ff9447]' : 'text-[#ecc180]'
                }`}
              />
            </div>
          </div>

          {/* Seismic tremor meter, or the worm's stamina while riding */}
          {isRiding ? (
            <div className="flex items-center gap-2.5">
              <span className="text-[9px] tracking-[0.2em] text-[#d9bfa0]/70 uppercase">
                Stamina
              </span>
              <div className="h-1 flex-1 overflow-hidden rounded-full bg-[#362518]/80">
                <div
                  className={`h-full rounded-full transition-all duration-100 ${
                    rideLow
                      ? 'animate-pulse bg-gradient-to-r from-[#e5452b] to-[#ff7a2b]'
                      : 'bg-gradient-to-r from-[#b58148] to-[#f1bc70]'
                  }`}
                  style={{ width: `${Math.max(2, ridePercent)}%` }}
                />
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2.5">
              <span className="text-[9px] tracking-[0.2em] text-[#d9bfa0]/70 uppercase">
                Tremor
              </span>
              <div className="h-1 flex-1 overflow-hidden rounded-full bg-[#362518]/80">
                <div
                  className={`h-full rounded-full transition-all duration-100 ${
                    tremorPercent > 65
                      ? 'bg-gradient-to-r from-[#e59245] to-[#ff5e2b]'
                      : 'bg-gradient-to-r from-[#b58148] to-[#f1bc70]'
                  }`}
                  style={{ width: `${Math.max(4, tremorPercent)}%` }}
                />
              </div>
              <Eye className="h-3 w-3 text-[#d9bfa0]/50 transition group-hover:text-[#ffd696]" />
            </div>
          )}
        </button>

        {/* Top-Right: Audio & Controls */}
        <div className="pointer-events-auto flex items-center gap-2">
          {hud.isSliding && (
            <div className="hidden rounded-full border border-[#f5d8a8]/25 bg-[#18100a]/55 px-3 py-1.5 text-[10px] font-medium tracking-[0.22em] text-[#f5cfa0] uppercase backdrop-blur-md sm:block">
              Dune Glide
            </div>
          )}

          {hud.isPointerLocked && (
            <div className="hidden rounded-full border border-[#f5d8a8]/20 bg-[#18100a]/50 px-3 py-1.5 text-[10px] tracking-[0.18em] text-[#e5cfa9]/80 uppercase backdrop-blur-md sm:block">
              ESC to release cursor
            </div>
          )}

          <button
            type="button"
            onClick={onFocusWorm}
            title="Look toward worm (F)"
            className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-[#f5d8a8]/20 bg-[#18100a]/55 text-[#f0dab6] backdrop-blur-md transition hover:border-[#f5c782]/50 hover:bg-[#18100a]/75"
          >
            <Eye className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            title="Toggle desert audio (M)"
            className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-[#f5d8a8]/20 bg-[#18100a]/55 text-[#f0dab6] backdrop-blur-md transition hover:border-[#f5c782]/50 hover:bg-[#18100a]/75"
          >
            {hud.isMuted ? (
              <VolumeX className="h-4 w-4 text-[#d6916a]" />
            ) : (
              <Volume2 className="h-4 w-4" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setShowControls((v) => !v)}
            title="Controls"
            className={`flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border bg-[#18100a]/55 text-[#f0dab6] backdrop-blur-md transition hover:border-[#f5c782]/50 ${
              showControls ? 'border-[#f5c782]/60' : 'border-[#f5d8a8]/20'
            }`}
          >
            <HelpCircle className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Collapsible Controls Popover */}
      {showControls && (
        <div className="pointer-events-auto absolute top-20 right-4 w-68 rounded-2xl border border-[#f5d8a8]/22 bg-[#160f09]/82 p-4 text-xs text-[#ead5b5] shadow-2xl backdrop-blur-lg sm:right-6">
          <div className="mb-2.5 text-[10px] font-semibold tracking-[0.24em] text-[#e6b36a] uppercase">
            Explorer Controls
          </div>
          <div className="space-y-1.5 text-[12px]">
            <div className="flex justify-between">
              <span className="text-[#d6be9c]/75">Move across dunes</span>
              <span className="font-mono text-[#ffe0ad]">W A S D</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#d6be9c]/75">Sprint / Slip-face glide</span>
              <span className="font-mono text-[#ffe0ad]">SHIFT</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#d6be9c]/75">Leap over crests</span>
              <span className="font-mono text-[#ffe0ad]">SPACE</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#d6be9c]/75">Orbit camera</span>
              <span className="font-mono text-[#ffe0ad]">DRAG / DBL-CLICK</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#d6be9c]/75">Zoom distance</span>
              <span className="font-mono text-[#ffe0ad]">SCROLL</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#d6be9c]/75">Plant / Move Sand Pump</span>
              <span className="font-mono text-[#ffe0ad]">E</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#d6be9c]/75">Hook onto a stunned worm</span>
              <span className="font-mono text-[#ffe0ad]">E</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#d6be9c]/75">Steer / spur / rein</span>
              <span className="font-mono text-[#ffe0ad]">A D / W / S</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#d6be9c]/75">Vault off the worm</span>
              <span className="font-mono text-[#ffe0ad]">SPACE</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#d6be9c]/75">Track Sand Worm</span>
              <span className="font-mono text-[#ffe0ad]">HOLD F</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#d6be9c]/75">Mute Audio</span>
              <span className="font-mono text-[#ffe0ad]">M</span>
            </div>
          </div>
        </div>
      )}

      {/* CENTER-TOP: event banner, or breach / stun alerts */}
      <div className="pointer-events-none fixed top-20 left-1/2 flex -translate-x-1/2 flex-col items-center gap-2">
        {hud.wormPhase === 'breaching' && (
          <div className="rounded-full border border-[#ff9947]/45 bg-[#291307]/65 px-5 py-1.5 text-[11px] font-semibold tracking-[0.3em] text-[#ffd4a3] uppercase shadow-[0_0_30px_rgba(255,130,45,0.3)] backdrop-blur-md">
            Breach Detected
          </div>
        )}
        {hud.wormPhase === 'stunned' && (
          <div className="rounded-full border border-[#ffcf7a]/45 bg-[#291a07]/65 px-5 py-1.5 font-mono text-[11px] font-semibold tracking-[0.24em] text-[#ffe2a8] uppercase shadow-[0_0_30px_rgba(255,190,80,0.25)] backdrop-blur-md">
            Stunned · dives in {Math.ceil(hud.stunRemaining)}s
          </div>
        )}
        {isRiding && rideLow && (
          <div className="animate-pulse rounded-full border border-[#ff6a3d]/55 bg-[#2a0f07]/70 px-5 py-1.5 text-[11px] font-semibold tracking-[0.24em] text-[#ffc2a3] uppercase backdrop-blur-md">
            It's going under — vault [Space]
          </div>
        )}
        {hud.banner && (
          <div className="max-w-[90vw] rounded-2xl border border-[#f5d8a8]/25 bg-[#18100a]/70 px-5 py-2 text-center text-[12px] tracking-[0.16em] text-[#f7e6c8] uppercase backdrop-blur-md">
            {hud.banner}
          </div>
        )}
      </div>

      {/* BOTTOM BAR: Sand Pump Action + Touch Controls Fallback */}
      <div className="flex items-end justify-between gap-4">
        {/* Touch D-pad (only visible on small/touch viewports) */}
        <div className="pointer-events-auto grid grid-cols-3 gap-1.5 sm:hidden">
          <div />
          <button
            type="button"
            onPointerDown={() => onVirtualInput({ forward: true })}
            onPointerUp={() => onVirtualInput({ forward: false })}
            onPointerLeave={() => onVirtualInput({ forward: false })}
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#f5d8a8]/20 bg-[#18100a]/60 text-xs text-[#f4dfc0] active:bg-[#e5a858]/35"
          >
            ▲
          </button>
          <div />
          <button
            type="button"
            onPointerDown={() => onVirtualInput({ left: true })}
            onPointerUp={() => onVirtualInput({ left: false })}
            onPointerLeave={() => onVirtualInput({ left: false })}
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#f5d8a8]/20 bg-[#18100a]/60 text-xs text-[#f4dfc0] active:bg-[#e5a858]/35"
          >
            ◀
          </button>
          <button
            type="button"
            onPointerDown={() => onVirtualInput({ backward: true })}
            onPointerUp={() => onVirtualInput({ backward: false })}
            onPointerLeave={() => onVirtualInput({ backward: false })}
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#f5d8a8]/20 bg-[#18100a]/60 text-xs text-[#f4dfc0] active:bg-[#e5a858]/35"
          >
            ▼
          </button>
          <button
            type="button"
            onPointerDown={() => onVirtualInput({ right: true })}
            onPointerUp={() => onVirtualInput({ right: false })}
            onPointerLeave={() => onVirtualInput({ right: false })}
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#f5d8a8]/20 bg-[#18100a]/60 text-xs text-[#f4dfc0] active:bg-[#e5a858]/35"
          >
            ▶
          </button>
        </div>

        {/* Bottom-Center: context action (pump, hook on, vault) */}
        <div className="mx-auto flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={onPrimaryAction}
            disabled={hud.action.kind === 'locked'}
            className={`pointer-events-auto flex cursor-pointer items-center gap-3 rounded-full border px-6 py-3 text-xs font-medium tracking-[0.2em] uppercase shadow-xl backdrop-blur-md transition duration-200 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60 ${
              hud.action.kind === 'mount' || hud.action.kind === 'vault'
                ? 'animate-pulse border-[#ffd27a]/70 bg-[#3a2309]/80 text-[#fff0cf]'
                : hud.pumpStatus === 'active'
                  ? 'border-[#ff9d42]/55 bg-[#291709]/72 text-[#ffe0b5] hover:border-[#ffb86b]'
                  : 'border-[#f5d8a8]/30 bg-[#18100a]/65 text-[#f7e7cc] hover:border-[#f5c782]/65 hover:bg-[#23160c]/75'
            }`}
          >
            <Radio
              className={`h-4 w-4 ${
                hud.pumpStatus === 'active' ? 'animate-pulse text-[#ff9d3b]' : 'text-[#e5b36d]'
              }`}
            />
            <span>
              {hud.action.label}
              {hud.action.key && <strong className="ml-2 text-[#ffd392]">[{hud.action.key}]</strong>}
            </span>
          </button>

          {hud.pumpStatus === 'active' && hud.wormPhase === 'approaching' && (
            <div className="text-[11px] tracking-[0.18em] text-[#ffcf94]/90 uppercase drop-shadow">
              Stand back and watch where it lands — hold F to track
            </div>
          )}
        </div>

        {/* Right spacer on desktop for clean symmetry */}
        <div className="hidden w-10 sm:block" />
      </div>
    </div>
  )
}
