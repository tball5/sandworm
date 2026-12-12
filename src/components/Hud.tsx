import {
  Anchor,
  Compass,
  Eye,
  EyeOff,
  HelpCircle,
  Mountain,
  Radio,
  Sparkles,
  Volume2,
  VolumeX,
  Wind,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import type { PlayerInput } from '../player/character'
import type { HudSnapshot } from '../world/desertWorld'

interface HudProps {
  started: boolean
  hud: HudSnapshot
  onStart: () => void
  onPrimaryAction: () => void
  onDismountWorm: () => void
  onToggleMute: () => void
  onSetVolume: (volume: number) => void
  onFocusWorm: () => void
  onVirtualInput: (partial: Partial<PlayerInput>) => void
}

function bearingToPercent(bearingDeg: number): number {
  const clamped = Math.max(-86, Math.min(86, bearingDeg))
  return 50 + (clamped / 86) * 45
}

const CARDINALS = [
  { label: 'N', deg: 0 },
  { label: 'E', deg: 90 },
  { label: 'S', deg: 180 },
  { label: 'W', deg: 270 },
]

export function Hud({
  started,
  hud,
  onStart,
  onPrimaryAction,
  onDismountWorm,
  onToggleMute,
  onSetVolume,
  onFocusWorm,
  onVirtualInput,
}: HudProps) {
  const [showControls, setShowControls] = useState(false)
  const [minimalHud, setMinimalHud] = useState(false)
  const [mobileSprint, setMobileSprint] = useState(false)

  // Allow pressing H to toggle minimal diegetic HUD mode
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!started || e.repeat) return
      if (e.code === 'KeyH') {
        setMinimalHud((v) => !v)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [started])

  const phaseLabel =
    hud.wormPhase === 'ridden'
      ? 'RIDING SHAI-HULUD'
      : hud.wormPhase === 'surface_skim'
        ? hud.canMountWorm
          ? 'FLANK EXPOSED — HOOK NOW'
          : 'SURFACE SKIMMING'
        : hud.wormPhase === 'vertical_ambush'
          ? 'VERTICAL MAW AMBUSH'
          : hud.wormPhase === 'breaching'
            ? 'LEVIATHAN BREACHING'
            : hud.wormPhase === 'submerging'
              ? 'SUBMERGING INTO TRENCH'
              : hud.wormPhase === 'distant_breach'
                ? 'HORIZON BREACH'
                : hud.wormPhase === 'approaching'
                  ? 'HUNTING TREMORS'
                  : 'SUBTERRANEAN PATROL'

  const isAlert =
    hud.wormPhase === 'approaching' ||
    hud.wormPhase === 'breaching' ||
    hud.wormPhase === 'vertical_ambush' ||
    hud.wormPhase === 'surface_skim'

  const tremorPercent = Math.min(100, Math.round(hud.tremorIntensity * 100))
  const noisePercent = Math.min(100, Math.round(hud.playerNoise * 100))

  // Diegetic screen-edge sand grit opacity scales smoothly with tremor + haboob storm
  const gritOpacity = Math.min(
    0.72,
    hud.tremorIntensity * 0.42 + hud.haboobIntensity * 0.48
  )

  if (!started) {
    return (
      <div className="pointer-events-none fixed inset-0 z-20 flex flex-col items-center justify-between px-6 py-10">
        <div className="pointer-events-none fixed inset-0 bg-gradient-to-b from-[#1a1109]/55 via-transparent to-[#1a1109]/80" />

        <div className="relative z-10 flex items-center gap-2.5 rounded-full border border-[#f5d8a8]/20 bg-[#1a110a]/45 px-4 py-1.5 text-[11px] font-medium tracking-[0.26em] text-[#ecd4ae]/90 uppercase backdrop-blur-md">
          <Wind className="h-3.5 w-3.5 text-[#e6ad63]" />
          <span>The Worm-Rider&apos;s Pilgrimage</span>
        </div>

        <div className="relative z-10 flex max-w-xl flex-col items-center text-center">
          <h1 className="text-5xl font-light tracking-[0.34em] text-[#fbf0dc] drop-shadow-[0_6px_32px_rgba(0,0,0,0.55)] sm:text-7xl">
            DUNEFALL
          </h1>
          <p className="mt-4 max-w-md text-sm leading-relaxed tracking-wide text-[#f0dec0]/85 drop-shadow sm:text-base">
            Cross an endless wind-carved erg between safe sandstone sanctuaries.
            Awaken the five horizon monoliths, summon or lure the colossal
            leviathan, and drive maker-hooks into its back to ride across the
            dunes.
          </p>

          <button
            type="button"
            onClick={onStart}
            className="pointer-events-auto mt-8 cursor-pointer rounded-full border border-[#f3c682]/60 bg-[#e4a657]/25 px-9 py-3.5 text-xs font-semibold tracking-[0.28em] text-[#fff3de] uppercase shadow-[0_0_40px_rgba(228,166,87,0.28)] backdrop-blur-md transition duration-300 hover:scale-[1.03] hover:border-[#ffd79a] hover:bg-[#e4a657]/40 active:scale-[0.98]"
          >
            Begin the Pilgrimage
          </button>
        </div>

        <div className="relative z-10 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 rounded-2xl border border-[#f5d8a8]/15 bg-[#160f09]/55 px-5 py-3 text-[11px] tracking-wider text-[#e8d5b7]/80 backdrop-blur-md">
          <span>
            <strong className="text-[#ffd392]">WASD</strong> Move / Steer Worm
          </span>
          <span className="opacity-35">•</span>
          <span>
            <strong className="text-[#ffd392]">SHIFT</strong> Glide / Sprint
          </span>
          <span className="opacity-35">•</span>
          <span>
            <strong className="text-[#ffd392]">SPACE</strong> Leap / Wind-Sail / Vault
          </span>
          <span className="opacity-35">•</span>
          <span>
            <strong className="text-[#ffd392]">E</strong> Pump / Hook Worm / Awaken
          </span>
          <span className="opacity-35">•</span>
          <span>
            <strong className="text-[#ffd392]">H</strong> Minimal HUD
          </span>
        </div>
      </div>
    )
  }

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-4 sm:p-6">
      {/* DIEGETIC SCREEN-EDGE SAND GRIT & TREMOR VIGNETTE */}
      <div
        className="pointer-events-none fixed inset-0 transition-opacity duration-150"
        style={{
          opacity: gritOpacity,
          background:
            'radial-gradient(ellipse at center, transparent 52%, rgba(158, 102, 46, 0.45) 86%, rgba(84, 48, 18, 0.85) 100%)',
        }}
      />

      {/* SWALLOW / SANCTUARY RESPAWN SAND FADE */}
      {hud.swallowFlash > 0.01 && (
        <div
          className="pointer-events-none fixed inset-0 z-30 bg-[#1e1208]"
          style={{ opacity: Math.min(0.95, hud.swallowFlash) }}
        />
      )}

      {/* TOP BAR */}
      <div className="relative z-10 flex items-start justify-between gap-3">
        {/* Top-Left: Seismic Status + Pilgrimage Pips (hidden in Minimal HUD mode) */}
        {!minimalHud ? (
          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={onFocusWorm}
              title="Click or hold F to look toward the sand worm"
              className="pointer-events-auto group flex w-56 cursor-pointer flex-col gap-1.5 rounded-2xl border border-[#f5d8a8]/18 bg-[#18100a]/52 px-3.5 py-2.5 text-left backdrop-blur-md transition hover:border-[#f5c782]/45 hover:bg-[#18100a]/68 sm:w-64"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      hud.isRidingWorm
                        ? 'animate-ping bg-[#72e6ff]'
                        : isAlert
                          ? 'animate-ping bg-[#ff7e33]'
                          : 'animate-pulse-slow bg-[#e6b36a]'
                    }`}
                  />
                  <span
                    className={`text-[10px] font-semibold tracking-[0.2em] uppercase ${
                      hud.isRidingWorm
                        ? 'text-[#9ceeff]'
                        : isAlert
                          ? 'text-[#ffb473]'
                          : 'text-[#e8cfa5]/85'
                    }`}
                  >
                    {phaseLabel}
                  </span>
                </div>
                <span className="font-mono text-xs text-[#f8e4c2]/90">
                  {hud.isRidingWorm ? 'MOUNTED' : `${hud.wormDistance}m`}
                </span>
              </div>

              {/* Dual thin bars: Ground Tremor & Player Footstep Noise */}
              <div className="flex items-center gap-2">
                <span className="w-11 text-[9px] tracking-[0.16em] text-[#d9bfa0]/70 uppercase">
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
              </div>

              <div className="flex items-center gap-2">
                <span className="w-11 text-[9px] tracking-[0.16em] text-[#d9bfa0]/65 uppercase">
                  Noise
                </span>
                <div className="h-1 flex-1 overflow-hidden rounded-full bg-[#362518]/80">
                  <div
                    className={`h-full rounded-full transition-all duration-100 ${
                      hud.isOnSafeRock
                        ? 'bg-[#6dc6a2]'
                        : noisePercent > 52
                          ? 'bg-gradient-to-r from-[#d99d4a] to-[#ff6e30]'
                          : 'bg-[#bfa07a]/70'
                    }`}
                    style={{ width: `${hud.isOnSafeRock ? 4 : Math.max(4, noisePercent)}%` }}
                  />
                </div>
                <Eye className="h-3 w-3 text-[#d9bfa0]/50 transition group-hover:text-[#ffd696]" />
              </div>
            </button>

            {/* Pilgrimage Monolith Pips + Epoch + Safety Chips */}
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="flex items-center gap-1.5 rounded-full border border-[#f5d8a8]/18 bg-[#18100a]/50 px-3 py-1 text-[10px] tracking-[0.18em] text-[#ecd4ae]/90 uppercase backdrop-blur-md">
                <span className="flex items-center gap-1">
                  {Array.from({ length: hud.totalMonoliths }).map((_, i) => (
                    <span
                      key={i}
                      className={`inline-block h-2 w-2 rotate-45 border ${
                        i < hud.awakenedMonoliths
                          ? 'border-[#8beeff] bg-[#78e4ff] shadow-[0_0_8px_rgba(120,228,255,0.8)]'
                          : 'border-[#e8c694]/55 bg-transparent'
                      }`}
                    />
                  ))}
                </span>
                <span className="ml-1 font-mono text-[10px] text-[#f5dec0]/80">
                  {hud.awakenedMonoliths}/{hud.totalMonoliths}
                </span>
              </div>

              <div className="hidden rounded-full border border-[#f5d8a8]/15 bg-[#18100a]/45 px-2.5 py-1 text-[9px] tracking-[0.2em] text-[#e5cfa9]/75 uppercase backdrop-blur-md sm:block">
                {hud.timePhase}
              </div>

              {hud.breachCount > 0 && (
                <div className="hidden rounded-full border border-[#f5d8a8]/15 bg-[#18100a]/45 px-2.5 py-1 text-[9px] tracking-[0.18em] text-[#f2c388]/80 uppercase backdrop-blur-md md:block">
                  {hud.breachCount} {hud.breachCount === 1 ? 'Breach' : 'Breaches'}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="w-10" />
        )}

        {/* TOP-CENTER DIEGETIC WIND-BLOWN COMPASS RIBBON (ALWAYS VISIBLE!) */}
        <div className="pointer-events-none hidden flex-col items-center gap-1 md:flex">
          <div className="relative h-7 w-72 overflow-hidden rounded-full border border-[#f5d8a8]/20 bg-[#18100a]/44 backdrop-blur-md lg:w-88">
            {/* Center reticle notch */}
            <div className="absolute inset-y-1.5 left-1/2 w-px -translate-x-1/2 bg-[#f5d8a8]/30" />

            {/* Sliding cardinal bearings */}
            {CARDINALS.map((c) => {
              let delta = c.deg - hud.cameraHeadingDeg
              while (delta > 180) delta -= 360
              while (delta < -180) delta += 360
              if (Math.abs(delta) > 85) return null
              const pct = 50 + (delta / 86) * 45
              return (
                <span
                  key={c.label}
                  className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 text-[9px] font-medium tracking-widest text-[#e8cfa5]/45"
                  style={{ left: `${pct}%` }}
                >
                  {c.label}
                </span>
              )
            })}

            {/* Nearest unawakened Monolith Horizon Landmark */}
            {hud.monolithBearingDeg !== null && (
              <div
                className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 transition-all duration-75"
                style={{ left: `${bearingToPercent(hud.monolithBearingDeg)}%` }}
                title={hud.monolithName ?? 'Monolith'}
              >
                <span className="block h-2.5 w-2.5 rotate-45 border border-[#8cf0ff] bg-[#7ae4ff]/75 shadow-[0_0_8px_rgba(122,228,255,0.9)]" />
              </div>
            )}

            {/* Active Sand Pump marker */}
            {hud.pumpStatus === 'active' && (
              <div
                className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 transition-all duration-75"
                style={{ left: `${bearingToPercent(hud.pumpBearingDeg)}%` }}
              >
                <span className="block h-2 w-2 rounded-full bg-[#ffad4a] shadow-[0_0_6px_#ff9d3b]" />
              </div>
            )}

            {/* Colossal Sand Worm bearing marker (FIXED right-positive bearing!) */}
            {!hud.isRidingWorm && (
              <div
                className="absolute top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center transition-all duration-75"
                style={{ left: `${bearingToPercent(hud.wormBearingDeg)}%` }}
              >
                <Compass
                  className={`h-3.5 w-3.5 ${
                    isAlert
                      ? 'text-[#ff8533] drop-shadow-[0_0_6px_rgba(255,120,40,0.9)]'
                      : 'text-[#f0c784]'
                  }`}
                />
              </div>
            )}
          </div>

          {/* Subtle status line beneath compass */}
          <div className="flex items-center gap-2 text-[9px] tracking-[0.22em] text-[#f0dab6]/75 uppercase drop-shadow">
            {hud.isOnSafeRock && (
              <span className="flex items-center gap-1 text-[#8ee3c0]">
                <Mountain className="h-2.5 w-2.5" /> Sanctuary Rock
              </span>
            )}
            {hud.haboobIntensity > 0.25 && (
              <span className="text-[#ffbb73]">Haboob Storm</span>
            )}
            {hud.isWindSailing && (
              <span className="text-[#ffe2a3]">Wind-Sail</span>
            )}
            {!hud.isWindSailing && hud.isSliding && (
              <span className="text-[#f5cfa0]">Dune Glide</span>
            )}
            {hud.monolithDistance !== null && !hud.isRidingWorm && (
              <span className="text-[#a5ecff]/85">
                ◆ {hud.monolithName} · {hud.monolithDistance}m
              </span>
            )}
          </div>
        </div>

        {/* Top-Right: Compact Mute + Small Volume Slider + Minimal HUD + Controls */}
        <div className="pointer-events-auto flex items-center gap-1.5 sm:gap-2">
          {hud.isPointerLocked && !minimalHud && (
            <div className="hidden rounded-full border border-[#f5d8a8]/20 bg-[#18100a]/50 px-3 py-1.5 text-[10px] tracking-[0.18em] text-[#e5cfa9]/80 uppercase backdrop-blur-md lg:block">
              ESC to release
            </div>
          )}

          {/* Compact Mute Button + Small Volume Slider Pill */}
          <div className="flex h-9 items-center gap-1.5 rounded-full border border-[#f5d8a8]/20 bg-[#18100a]/55 px-2.5 text-[#f0dab6] backdrop-blur-md transition hover:border-[#f5c782]/45">
            <button
              type="button"
              onClick={onToggleMute}
              title="Mute / Unmute desert audio (M)"
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-[#f0dab6] transition hover:text-[#ffd89b]"
            >
              {hud.isMuted || hud.volume <= 0.001 ? (
                <VolumeX className="h-3.5 w-3.5 text-[#d6916a]" />
              ) : (
                <Volume2 className="h-3.5 w-3.5" />
              )}
            </button>
            <input
              type="range"
              aria-label="Master Volume"
              min={0}
              max={100}
              value={hud.isMuted ? 0 : Math.round(hud.volume * 100)}
              onChange={(e) => onSetVolume(Number(e.target.value) / 100)}
              className="desert-volume-slider w-14 cursor-pointer sm:w-16"
            />
          </div>

          <button
            type="button"
            onClick={() => setMinimalHud((v) => !v)}
            title="Toggle minimal HUD (H)"
            className={`flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border bg-[#18100a]/55 text-[#f0dab6] backdrop-blur-md transition hover:border-[#f5c782]/50 ${
              minimalHud ? 'border-[#f5c782]/60 text-[#ffd696]' : 'border-[#f5d8a8]/20'
            }`}
          >
            {minimalHud ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            onClick={() => setShowControls((v) => !v)}
            title="Controls"
            className={`flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border bg-[#18100a]/55 text-[#f0dab6] backdrop-blur-md transition hover:border-[#f5c782]/50 ${
              showControls ? 'border-[#f5c782]/60' : 'border-[#f5d8a8]/20'
            }`}
          >
            <HelpCircle className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Collapsible Controls Popover */}
      {showControls && (
        <div className="pointer-events-auto absolute top-18 right-4 z-30 w-72 rounded-2xl border border-[#f5d8a8]/22 bg-[#160f09]/86 p-4 text-xs text-[#ead5b5] shadow-2xl backdrop-blur-lg sm:right-6">
          <div className="mb-2.5 text-[10px] font-semibold tracking-[0.24em] text-[#e6b36a] uppercase">
            Pilgrim Controls
          </div>
          <div className="space-y-1.5 text-[12px]">
            <div className="flex justify-between">
              <span className="text-[#d6be9c]/75">Move / Steer Worm</span>
              <span className="font-mono text-[#ffe0ad]">W A S D</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#d6be9c]/75">Sprint / Quiet Glide</span>
              <span className="font-mono text-[#ffe0ad]">SHIFT</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#d6be9c]/75">Leap / Crest Wind-Sail</span>
              <span className="font-mono text-[#ffe0ad]">SPACE</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#d6be9c]/75">Vault Off Worm</span>
              <span className="font-mono text-[#ffe0ad]">SPACE (RIDING)</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#d6be9c]/75">Pump / Hook / Awaken</span>
              <span className="font-mono text-[#ffe0ad]">E</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#d6be9c]/75">Track Sand Worm</span>
              <span className="font-mono text-[#ffe0ad]">HOLD F</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#d6be9c]/75">Minimal HUD / Mute</span>
              <span className="font-mono text-[#ffe0ad]">H / M</span>
            </div>
          </div>
        </div>
      )}

      {/* EVENT / BREACH BANNER */}
      {(hud.eventBanner ||
        hud.wormPhase === 'breaching' ||
        hud.wormPhase === 'vertical_ambush') && (
        <div className="pointer-events-none fixed top-22 left-1/2 z-20 -translate-x-1/2 text-center">
          <div className="rounded-full border border-[#ffaa5c]/45 bg-[#261408]/68 px-5 py-1.5 text-[11px] font-semibold tracking-[0.26em] text-[#ffe1bb] uppercase shadow-[0_0_30px_rgba(255,145,60,0.3)] backdrop-blur-md">
            {hud.eventBanner ??
              (hud.wormPhase === 'vertical_ambush'
                ? 'Vertical Maw Ambush'
                : 'Leviathan Breaching')}
          </div>
        </div>
      )}

      {/* BOTTOM BAR: Contextual Action Pill + Fixed Multi-Touch Mobile Controls */}
      <div className="relative z-10 flex items-end justify-between gap-3">
        {/* Mobile Touch D-Pad (Left) */}
        <div
          className="pointer-events-auto grid grid-cols-3 gap-1.5 touch-none sm:hidden"
          onTouchStart={(e) => e.stopPropagation()}
        >
          <div />
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation()
              onVirtualInput({ forward: true })
            }}
            onPointerUp={() => onVirtualInput({ forward: false })}
            onPointerCancel={() => onVirtualInput({ forward: false })}
            onPointerLeave={() => onVirtualInput({ forward: false })}
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#f5d8a8]/22 bg-[#18100a]/65 text-xs text-[#f4dfc0] active:bg-[#e5a858]/40"
          >
            ▲
          </button>
          <div />
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation()
              onVirtualInput({ left: true })
            }}
            onPointerUp={() => onVirtualInput({ left: false })}
            onPointerCancel={() => onVirtualInput({ left: false })}
            onPointerLeave={() => onVirtualInput({ left: false })}
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#f5d8a8]/22 bg-[#18100a]/65 text-xs text-[#f4dfc0] active:bg-[#e5a858]/40"
          >
            ◀
          </button>
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation()
              onVirtualInput({ backward: true })
            }}
            onPointerUp={() => onVirtualInput({ backward: false })}
            onPointerCancel={() => onVirtualInput({ backward: false })}
            onPointerLeave={() => onVirtualInput({ backward: false })}
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#f5d8a8]/22 bg-[#18100a]/65 text-xs text-[#f4dfc0] active:bg-[#e5a858]/40"
          >
            ▼
          </button>
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation()
              onVirtualInput({ right: true })
            }}
            onPointerUp={() => onVirtualInput({ right: false })}
            onPointerCancel={() => onVirtualInput({ right: false })}
            onPointerLeave={() => onVirtualInput({ right: false })}
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#f5d8a8]/22 bg-[#18100a]/65 text-xs text-[#f4dfc0] active:bg-[#e5a858]/40"
          >
            ▶
          </button>
        </div>

        {/* Bottom-Center: Diegetic Contextual Action Prompt */}
        <div className="mx-auto flex flex-col items-center gap-1.5">
          <button
            type="button"
            onClick={hud.isRidingWorm ? onDismountWorm : onPrimaryAction}
            disabled={
              hud.contextAction === 'safe_rock_no_pump' ||
              hud.wormPhase === 'breaching' ||
              hud.wormPhase === 'vertical_ambush'
            }
            className={`pointer-events-auto flex cursor-pointer items-center gap-2.5 rounded-full border px-5 py-2.5 text-[11px] font-medium tracking-[0.2em] uppercase shadow-xl backdrop-blur-md transition duration-200 active:scale-[0.97] disabled:cursor-default disabled:opacity-65 ${
              hud.contextAction === 'mount_worm'
                ? 'animate-pulse border-[#ffad4d]/85 bg-[#3b1f09]/82 text-[#fff0d4] shadow-[0_0_28px_rgba(255,155,55,0.45)]'
                : hud.contextAction === 'awaken_monolith'
                  ? 'border-[#7deaff]/75 bg-[#0e2633]/80 text-[#dcf9ff] shadow-[0_0_28px_rgba(110,230,255,0.38)]'
                  : hud.contextAction === 'riding_worm'
                    ? 'border-[#8beeff]/60 bg-[#12242e]/78 text-[#ddf7ff]'
                    : hud.pumpStatus === 'active'
                      ? 'border-[#ff9d42]/55 bg-[#291709]/72 text-[#ffe0b5] hover:border-[#ffb86b]'
                      : 'border-[#f5d8a8]/28 bg-[#18100a]/62 text-[#f7e7cc] hover:border-[#f5c782]/60 hover:bg-[#23160c]/75'
            }`}
          >
            {hud.contextAction === 'mount_worm' || hud.contextAction === 'riding_worm' ? (
              <Anchor className="h-4 w-4 text-[#ffc36e]" />
            ) : hud.contextAction === 'awaken_monolith' ? (
              <Sparkles className="h-4 w-4 text-[#80eeff]" />
            ) : hud.contextAction === 'safe_rock_no_pump' ? (
              <Mountain className="h-4 w-4 text-[#8ee3c0]" />
            ) : (
              <Radio
                className={`h-4 w-4 ${
                  hud.pumpStatus === 'active'
                    ? 'animate-pulse text-[#ff9d3b]'
                    : 'text-[#e5b36d]'
                }`}
              />
            )}
            <span>{hud.contextLabel}</span>
          </button>

          {!minimalHud &&
            hud.pumpStatus === 'active' &&
            hud.wormPhase === 'approaching' && (
              <div className="text-[10px] tracking-[0.18em] text-[#ffcf94]/90 uppercase drop-shadow">
                Pump drawing the leviathan — retreat to rock or wait to hook
              </div>
            )}
        </div>

        {/* Mobile Touch Action Buttons (Right): Jump/Vault, Sprint/Glide toggle, Hook/Action */}
        <div
          className="pointer-events-auto flex flex-col items-end gap-1.5 touch-none sm:hidden"
          onTouchStart={(e) => e.stopPropagation()}
        >
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                const next = !mobileSprint
                setMobileSprint(next)
                onVirtualInput({ sprint: next })
              }}
              className={`flex h-11 px-3 items-center justify-center rounded-xl border text-[10px] font-semibold tracking-wider uppercase ${
                mobileSprint
                  ? 'border-[#ffbe6e] bg-[#e5a858]/40 text-[#fff3de]'
                  : 'border-[#f5d8a8]/22 bg-[#18100a]/65 text-[#f4dfc0]'
              }`}
            >
              Glide
            </button>
            <button
              type="button"
              onPointerDown={(e) => {
                e.stopPropagation()
                if (hud.isRidingWorm) {
                  onDismountWorm()
                } else {
                  onVirtualInput({ jump: true })
                }
              }}
              onPointerUp={() => onVirtualInput({ jump: false })}
              onPointerCancel={() => onVirtualInput({ jump: false })}
              onPointerLeave={() => onVirtualInput({ jump: false })}
              className="flex h-11 px-3 items-center justify-center rounded-xl border border-[#f5d8a8]/25 bg-[#18100a]/68 text-[10px] font-semibold tracking-wider text-[#ffe2b3] uppercase active:bg-[#e5a858]/45"
            >
              {hud.isRidingWorm ? 'Vault' : 'Jump'}
            </button>
          </div>
          <button
            type="button"
            onClick={hud.isRidingWorm ? onDismountWorm : onPrimaryAction}
            className={`flex h-11 w-full items-center justify-center rounded-xl border px-3 text-[10px] font-semibold tracking-wider uppercase ${
              hud.canMountWorm
                ? 'border-[#ffad4d] bg-[#d97d28]/45 text-[#fff4de]'
                : 'border-[#f5d8a8]/25 bg-[#18100a]/68 text-[#f4dfc0]'
            }`}
          >
            {hud.canMountWorm
              ? 'Hook Worm'
              : hud.contextAction === 'awaken_monolith'
                ? 'Awaken'
                : 'Pump / E'}
          </button>
        </div>
      </div>
    </div>
  )
}
