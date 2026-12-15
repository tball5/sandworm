import {
  ArrowUp,
  Compass,
  Eye,
  HelpCircle,
  Radio,
  Volume2,
  VolumeX,
  Wind,
} from "lucide-react";
import { useRef, useState } from "react";
import type { WormPhase } from "../entities/sandWorm";
import type { PlayerInput } from "../player/character";
import { RIDE_TUNING } from "../world/constants";
import type { HudSnapshot } from "../world/desertWorld";

const PHASE_LABELS: Record<WormPhase, string> = {
  patrol: "Subterranean patrol",
  listening: "Listening to the pump",
  approaching: "Coming for the pump",
  hunting: "Hunting you",
  breaching: "Leviathan breaching",
  submerging: "Submerging",
  stunned: "Stunned on the surface",
  ridden: "Riding the worm",
  diving: "Diving",
};

interface HudProps {
  started: boolean;
  hud: HudSnapshot;
  onStart: () => void;
  onPrimaryAction: () => void;
  onToggleMute: () => void;
  onFocusWorm: () => void;
  onVirtualInput: (partial: Partial<PlayerInput>) => void;
}

const touchButton =
  "flex h-12 w-12 touch-none items-center justify-center rounded-full border border-[#f5d8a8]/25 bg-[#18100a]/60 text-[8px] leading-tight font-medium tracking-wider text-[#f4dfc0] uppercase backdrop-blur-md select-none active:bg-[#e5a858]/35";

/** Thumb stick: drag from the middle; reports x (right) and y (up), each -1..1. */
function Joystick({ onChange }: { onChange: (x: number, y: number) => void }) {
  const baseRef = useRef<HTMLDivElement>(null);
  const knobRef = useRef<HTMLDivElement>(null);
  const pointerId = useRef<number | null>(null);
  const RANGE = 38;
  const move = (clientX: number, clientY: number) => {
    const base = baseRef.current;
    if (!base) return;
    const rect = base.getBoundingClientRect();
    let dx = clientX - (rect.left + rect.width / 2);
    let dy = clientY - (rect.top + rect.height / 2);
    const len = Math.hypot(dx, dy);
    if (len > RANGE) {
      dx *= RANGE / len;
      dy *= RANGE / len;
    }
    // Moved directly (not through React state) so dragging doesn't re-render the HUD
    if (knobRef.current)
      knobRef.current.style.transform = `translate(${dx}px, ${dy}px)`;
    onChange(dx / RANGE, -dy / RANGE);
  };
  const release = (e: React.PointerEvent) => {
    if (e.pointerId !== pointerId.current) return;
    pointerId.current = null;
    if (knobRef.current)
      knobRef.current.style.transform = "translate(0px, 0px)";
    onChange(0, 0);
  };
  return (
    <div
      ref={baseRef}
      onPointerDown={(e) => {
        if (pointerId.current !== null) return;
        pointerId.current = e.pointerId;
        e.currentTarget.setPointerCapture(e.pointerId);
        move(e.clientX, e.clientY);
      }}
      onPointerMove={(e) => {
        if (e.pointerId === pointerId.current) move(e.clientX, e.clientY);
      }}
      onPointerUp={release}
      onPointerCancel={release}
      className="pointer-events-auto relative hidden h-28 w-28 shrink-0 touch-none items-center justify-center rounded-full border border-[#f5d8a8]/25 bg-[#18100a]/45 backdrop-blur-md select-none pointer-coarse:flex"
    >
      <div className="absolute h-16 w-16 rounded-full border border-[#f5d8a8]/10" />
      <div
        ref={knobRef}
        className="h-12 w-12 rounded-full border border-[#ffd9a0]/50 bg-[#e5a858]/35 shadow-[0_0_18px_rgba(229,168,88,0.35)]"
      />
    </div>
  );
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
  const [showControls, setShowControls] = useState(false);
  const [touchSandWalk, setTouchSandWalk] = useState(false);
  // Touch screens get touch wording in the help and prompts
  const [isTouch] = useState(
    () => window.matchMedia?.("(pointer: coarse)").matches ?? false,
  );

  const phaseLabel = PHASE_LABELS[hud.wormPhase];
  const isAlert =
    hud.wormPhase === "approaching" ||
    hud.wormPhase === "hunting" ||
    hud.wormPhase === "breaching" ||
    hud.wormPhase === "stunned";
  const noisePercent = Math.round(hud.noise * 100);
  const isLoud = !hud.isOnRock && hud.noise >= hud.hearNoise;
  const canHook = hud.action.kind === "mount";
  const isRiding = hud.wormPhase === "ridden";
  const ridePercent = Math.round(hud.rideEnergy * 100);
  const rideLow = hud.rideEnergy < RIDE_TUNING.warnThreshold;

  const tremorPercent = Math.min(100, Math.round(hud.tremorIntensity * 100));

  // Map relative bearing (-180..180) onto a sleek horizontal radar bar (-90..90 clamped)
  const clampedBearing = Math.max(-85, Math.min(85, hud.wormBearingDeg));
  const radarPosPercent = 50 + (clampedBearing / 85) * 44;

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
            the leviathan from below — survive the breach, and it&apos;s yours
            to ride. Walk softly on the sand: it hears running feet. Rock
            outposts are safe.
          </p>

          <button
            type="button"
            onClick={onStart}
            className="pointer-events-auto mt-8 cursor-pointer rounded-full border border-[#f3c682]/60 bg-[#e4a657]/25 px-9 py-3.5 text-xs font-semibold tracking-[0.28em] text-[#fff3de] uppercase shadow-[0_0_40px_rgba(228,166,87,0.28)] backdrop-blur-md transition duration-300 hover:scale-[1.03] hover:border-[#ffd79a] hover:bg-[#e4a657]/40 active:scale-[0.98]"
          >
            Enter the Dunes
          </button>
        </div>

        {isTouch ? (
          <div className="relative z-10 flex max-w-sm flex-wrap items-center justify-center gap-x-3 gap-y-1.5 rounded-2xl border border-[#f5d8a8]/15 bg-[#160f09]/55 px-4 py-2.5 text-[10px] tracking-wider text-[#e8d5b7]/80 backdrop-blur-md">
            <span>
              <strong className="text-[#ffd392]">Joystick</strong> move
            </span>
            <span>
              <strong className="text-[#ffd392]">Drag</strong> look
            </span>
            <span>
              <strong className="text-[#ffd392]">Pinch</strong> zoom
            </span>
            <span>
              <strong className="text-[#ffd392]">Run</strong> short and loud
            </span>
            <span>
              <strong className="text-[#ffd392]">Sand walk</strong> quiet
            </span>
            <span>
              <strong className="text-[#ffd392]">Eye</strong> find the worm
            </span>
          </div>
        ) : (
          <div className="relative z-10 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 rounded-2xl border border-[#f5d8a8]/15 bg-[#160f09]/55 px-5 py-3 text-[11px] tracking-wider text-[#e8d5b7]/80 backdrop-blur-md">
            <span>
              <strong className="text-[#ffd392]">WASD</strong> Move
            </span>
            <span className="opacity-35">•</span>
            <span>
              <strong className="text-[#ffd392]">SHIFT</strong> Sprint (short,
              loud)
            </span>
            <span className="opacity-35">•</span>
            <span>
              <strong className="text-[#ffd392]">HOLD C</strong> Sand walk
              (quiet)
            </span>
            <span className="opacity-35">•</span>
            <span>
              <strong className="text-[#ffd392]">DRAG / DBL-CLICK</strong> Orbit
              Camera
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
              <strong className="text-[#ffd392]">E</strong> Hook On (stunned
              worm)
            </span>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-6 pointer-coarse:p-2.5 pointer-coarse:pb-[max(0.625rem,env(safe-area-inset-bottom))]">
      {/* TOP BAR: Seismic Worm Telemetry + Utility Controls */}
      <div className="flex items-start justify-between gap-4">
        {/* Top-Left: Seismic Compass & Worm Status */}
        <button
          type="button"
          onClick={onFocusWorm}
          title="Click or hold F to look toward the sand worm"
          className="pointer-events-auto group flex w-60 cursor-pointer flex-col gap-2 rounded-2xl border border-[#f5d8a8]/18 bg-[#18100a]/52 px-4 py-3 text-left backdrop-blur-md transition hover:border-[#f5c782]/45 hover:bg-[#18100a]/68 sm:w-68 pointer-coarse:w-48 pointer-coarse:gap-1.5 pointer-coarse:rounded-xl pointer-coarse:px-3 pointer-coarse:py-2"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  isAlert
                    ? "animate-ping bg-[#ff7e33]"
                    : "animate-pulse-slow bg-[#e6b36a]"
                }`}
              />
              <span
                className={`truncate text-[10px] font-semibold tracking-[0.22em] uppercase pointer-coarse:text-[8.5px] pointer-coarse:tracking-[0.12em] ${
                  isAlert ? "text-[#ffb473]" : "text-[#e8cfa5]/85"
                }`}
              >
                {phaseLabel}
              </span>
            </div>
            <span className="shrink-0 font-mono text-xs text-[#f8e4c2]/90 pointer-coarse:text-[10px]">
              {hud.wormDistance}m
            </span>
          </div>

          {/* Relative Bearing Radar Track */}
          <div className="relative h-4 w-full overflow-hidden rounded-full bg-[#2c1e12]/70 pointer-coarse:h-3">
            <div className="absolute inset-y-0 left-1/2 w-px bg-[#f5d8a8]/20" />
            <div
              className="absolute top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center gap-1 transition-all duration-75"
              style={{ left: `${radarPosPercent}%` }}
            >
              <Compass
                className={`h-3.5 w-3.5 ${
                  isAlert ? "text-[#ff9447]" : "text-[#ecc180]"
                }`}
              />
            </div>
          </div>

          {/* Seismic tremor meter, or the worm's stamina while riding */}
          {isRiding ? (
            <div className="flex items-center gap-2.5">
              <span className="text-[9px] tracking-[0.2em] text-[#d9bfa0]/70 uppercase pointer-coarse:text-[7.5px] pointer-coarse:tracking-[0.12em]">
                Stamina
              </span>
              <div className="h-1 flex-1 overflow-hidden rounded-full bg-[#362518]/80">
                <div
                  className={`h-full rounded-full transition-all duration-100 ${
                    rideLow
                      ? "animate-pulse bg-gradient-to-r from-[#e5452b] to-[#ff7a2b]"
                      : "bg-gradient-to-r from-[#b58148] to-[#f1bc70]"
                  }`}
                  style={{ width: `${Math.max(2, ridePercent)}%` }}
                />
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2.5">
              <span className="text-[9px] tracking-[0.2em] text-[#d9bfa0]/70 uppercase pointer-coarse:text-[7.5px] pointer-coarse:tracking-[0.12em]">
                Tremor
              </span>
              <div className="h-1 flex-1 overflow-hidden rounded-full bg-[#362518]/80">
                <div
                  className={`h-full rounded-full transition-all duration-100 ${
                    tremorPercent > 65
                      ? "bg-gradient-to-r from-[#e59245] to-[#ff5e2b]"
                      : "bg-gradient-to-r from-[#b58148] to-[#f1bc70]"
                  }`}
                  style={{ width: `${Math.max(4, tremorPercent)}%` }}
                />
              </div>
              <Eye className="h-3 w-3 text-[#d9bfa0]/50 transition group-hover:text-[#ffd696]" />
            </div>
          )}

          {/* Footstep noise: what the worm can hear. Hidden while riding. */}
          {!isRiding && (
            <div className="flex items-center gap-2.5">
              <span className="text-[9px] tracking-[0.2em] text-[#d9bfa0]/70 uppercase pointer-coarse:text-[7.5px] pointer-coarse:tracking-[0.12em]">
                Footsteps
              </span>
              <div className="relative h-1 flex-1 overflow-visible rounded-full bg-[#362518]/80">
                <div
                  className={`h-full rounded-full transition-all duration-100 ${
                    isLoud
                      ? "bg-gradient-to-r from-[#e5452b] to-[#ff7a2b]"
                      : "bg-gradient-to-r from-[#7f9a8a] to-[#d8c89a]"
                  }`}
                  style={{ width: `${Math.max(2, noisePercent)}%` }}
                />
                {/* Hearing threshold */}
                <div
                  className="absolute -top-1 h-3 w-px bg-[#ffb07a]"
                  style={{ left: `${hud.hearNoise * 100}%` }}
                />
              </div>
              <span
                className={`w-12 text-right text-[9px] tracking-[0.14em] uppercase pointer-coarse:w-9 pointer-coarse:text-[7.5px] ${
                  isLoud ? "text-[#ff9a6b]" : "text-[#d9bfa0]/70"
                }`}
              >
                {hud.isOnRock ? "Rock" : isLoud ? "Loud" : "Quiet"}
              </span>
            </div>
          )}

          {/* Sprint stamina: only shown while it isn't full */}
          {!isRiding && (hud.sprintStamina < 0.999 || hud.isWinded) && (
            <div className="flex items-center gap-2.5">
              <span className="text-[9px] tracking-[0.2em] text-[#d9bfa0]/70 uppercase pointer-coarse:text-[7.5px] pointer-coarse:tracking-[0.12em]">
                Sprint
              </span>
              <div className="relative h-1 flex-1 overflow-hidden rounded-full bg-[#362518]/80">
                <div
                  className={`h-full rounded-full transition-all duration-100 ${
                    hud.isWinded
                      ? "bg-[#9a6a4a]"
                      : "bg-gradient-to-r from-[#c9a46a] to-[#f3d79c]"
                  }`}
                  style={{ width: `${Math.round(hud.sprintStamina * 100)}%` }}
                />
              </div>
              <span
                className={`w-12 text-right text-[9px] tracking-[0.14em] uppercase pointer-coarse:w-9 pointer-coarse:text-[7.5px] ${
                  hud.isWinded ? "text-[#ff9a6b]" : "text-[#d9bfa0]/70"
                }`}
              >
                {hud.isWinded ? "Winded" : "Breath"}
              </span>
            </div>
          )}
        </button>

        {/* Top-Right: Audio & Controls */}
        <div className="pointer-events-auto flex items-center gap-2 pointer-coarse:gap-1.5">
          {hud.isSandWalking && (
            <div className="rounded-full border border-[#f5d8a8]/25 bg-[#18100a]/55 px-3 py-1.5 text-[10px] pointer-coarse:px-2 pointer-coarse:py-1 pointer-coarse:text-[8px] font-medium tracking-[0.22em] text-[#f5cfa0] uppercase backdrop-blur-md">
              Sand walk
            </div>
          )}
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
            className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border pointer-coarse:h-8 pointer-coarse:w-8 border-[#f5d8a8]/20 bg-[#18100a]/55 text-[#f0dab6] backdrop-blur-md transition hover:border-[#f5c782]/50 hover:bg-[#18100a]/75"
          >
            <Eye className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            title="Toggle desert audio (M)"
            className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border pointer-coarse:h-8 pointer-coarse:w-8 border-[#f5d8a8]/20 bg-[#18100a]/55 text-[#f0dab6] backdrop-blur-md transition hover:border-[#f5c782]/50 hover:bg-[#18100a]/75"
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
            className={`flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border bg-[#18100a]/55 pointer-coarse:h-8 pointer-coarse:w-8 text-[#f0dab6] backdrop-blur-md transition hover:border-[#f5c782]/50 ${
              showControls ? "border-[#f5c782]/60" : "border-[#f5d8a8]/20"
            }`}
          >
            <HelpCircle className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Collapsible Controls Popover */}
      {showControls && (
        <div className="pointer-events-auto absolute top-20 right-4 z-40 w-68 rounded-2xl border border-[#f5d8a8]/22 bg-[#160f09]/82 p-4 text-xs text-[#ead5b5] shadow-2xl backdrop-blur-lg sm:right-6 pointer-coarse:top-14 pointer-coarse:right-2.5 pointer-coarse:max-h-[calc(100dvh-4.5rem)] pointer-coarse:w-[min(17rem,calc(100vw-1.25rem))] pointer-coarse:overflow-y-auto pointer-coarse:p-3">
          <div className="mb-2.5 text-[10px] font-semibold tracking-[0.24em] text-[#e6b36a] uppercase">
            Explorer Controls
          </div>
          <div className="space-y-1.5 text-[12px] pointer-coarse:space-y-1 pointer-coarse:text-[11px]">
            <div className="flex justify-between">
              <span className="text-[#d6be9c]/75">Move across dunes</span>
              <span className="shrink-0 font-mono text-[#ffe0ad]">
                {isTouch ? "JOYSTICK" : "W A S D"}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#d6be9c]/75">
                Sprint (a few seconds) / Slip-face glide
              </span>
              <span className="shrink-0 font-mono text-[#ffe0ad]">
                {isTouch ? "RUN" : "SHIFT"}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#d6be9c]/75">Sand walk (quiet)</span>
              <span className="shrink-0 font-mono text-[#ffe0ad]">
                {isTouch ? "SAND WALK" : "HOLD C"}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#d6be9c]/75">Leap over crests</span>
              <span className="shrink-0 font-mono text-[#ffe0ad]">
                {isTouch ? "JUMP" : "SPACE"}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#d6be9c]/75">Orbit camera</span>
              <span className="shrink-0 font-mono text-[#ffe0ad]">
                {isTouch ? "DRAG VIEW" : "DRAG / DBL-CLICK"}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#d6be9c]/75">Zoom distance</span>
              <span className="shrink-0 font-mono text-[#ffe0ad]">
                {isTouch ? "PINCH" : "SCROLL"}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#d6be9c]/75">Plant / Move Sand Pump</span>
              <span className="shrink-0 font-mono text-[#ffe0ad]">
                {isTouch ? "BUTTON" : "E"}
              </span>
            </div>
            <div className="mt-3 mb-1 text-[10px] font-semibold tracking-[0.24em] text-[#e6b36a] uppercase">
              Sand walk
            </div>
            {isTouch ? (
              <p className="text-[10.5px] leading-snug text-[#d6be9c]/80">
                Walking fills the{" "}
                <strong className="text-[#ffe0ad]">Footsteps</strong> meter;
                past the tick the worm hunts you. Tap{" "}
                <strong className="text-[#ffe0ad]">Sand walk</strong> for quiet
                sideways slides, or glide down steep faces. Run lasts a few
                seconds. Rock is safe.
              </p>
            ) : (
              <p className="text-[11px] leading-relaxed text-[#d6be9c]/80">
                On sand the worm hears footsteps. Plain walking fills the{" "}
                <strong className="text-[#ffe0ad]">Footsteps</strong> meter in a
                few seconds; sprinting and hard landings fill it fast. Past the
                tick it hunts you. Gliding down a steep dune face is soft. Hold{" "}
                <strong className="text-[#ffe0ad]">C</strong> to sand walk:
                slow, broken sideways slides that leave drag marks and that it
                can&apos;t hear. Sprint only lasts a few seconds, then
                you&apos;re winded until your breath comes back. If a funnel
                opens under you, sprint out of it. Rock is silent and safe.
              </p>
            )}
            <div className="mt-3 mb-1 text-[10px] font-semibold tracking-[0.24em] text-[#e6b36a] uppercase">
              Riding
            </div>
            <p className="mb-1.5 text-[11px] leading-relaxed text-[#d6be9c]/80 pointer-coarse:text-[10.5px] pointer-coarse:leading-snug">
              {isTouch
                ? "After a breach the worm comes up stunned. Run to a glowing grip on its side and tap Hook on."
                : "After a breach the worm resurfaces stunned and can\u2019t hunt you, so sprint. Come in from the side (not the head) to a glowing grip; press E when the big prompt appears."}
            </p>
            <div className="flex justify-between">
              <span className="text-[#d6be9c]/75">
                Hook onto a stunned worm
              </span>
              <span className="shrink-0 font-mono text-[#ffe0ad]">
                {isTouch ? "BUTTON" : "E"}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#d6be9c]/75">Steer / spur / rein</span>
              <span className="shrink-0 font-mono text-[#ffe0ad]">
                {isTouch ? "JOYSTICK" : "A D / W / S"}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#d6be9c]/75">
                {isTouch
                  ? "Jump off the side"
                  : "Jump off the side (hold A for left)"}
              </span>
              <span className="shrink-0 font-mono text-[#ffe0ad]">
                {isTouch ? "BUTTON" : "SPACE"}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#d6be9c]/75">Track Sand Worm</span>
              <span className="shrink-0 font-mono text-[#ffe0ad]">
                {isTouch ? "EYE" : "HOLD F"}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#d6be9c]/75">Mute Audio</span>
              <span className="shrink-0 font-mono text-[#ffe0ad]">
                {isTouch ? "SPEAKER" : "M"}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Swallowed: sand-colored fade */}
      {hud.flash > 0 && (
        <div
          className="pointer-events-none fixed inset-0 z-30 bg-[#2a1a0e]"
          style={{ opacity: Math.min(1, hud.flash * 1.4) }}
        />
      )}

      {/* Large hook-on prompt in the middle of the screen when in reach */}
      {canHook && (
        <div className="pointer-events-none fixed top-[64%] left-1/2 z-30 -translate-x-1/2 -translate-y-1/2">
          <div className="animate-pulse rounded-2xl border-2 border-[#ffd27a]/80 bg-[#3a2309]/75 px-8 py-4 text-center shadow-[0_0_50px_rgba(255,200,100,0.45)] backdrop-blur-md">
            <div className="text-2xl font-semibold tracking-[0.3em] text-[#fff3d6] pointer-coarse:text-lg">
              {isTouch ? "TAP HOOK ON" : "PRESS E"}
            </div>
            <div className="mt-1 text-[11px] tracking-[0.24em] text-[#ffe0a8] uppercase pointer-coarse:text-[9px]">
              {isTouch ? "the button below" : "to hook on (or tap the button)"}
            </div>
          </div>
        </div>
      )}

      {/* CENTER-TOP: event banner, or breach / stun alerts */}
      <div className="pointer-events-none fixed top-36 left-1/2 flex w-max max-w-[92vw] -translate-x-1/2 flex-col items-center gap-2 md:top-20 pointer-coarse:top-[7.5rem] pointer-coarse:gap-1.5 pointer-coarse:landscape:top-[6.5rem]">
        {hud.wormPhase === "breaching" && (
          <div className="rounded-full border border-[#ff9947]/45 bg-[#291307]/65 px-5 py-1.5 pointer-coarse:px-3 pointer-coarse:py-1 text-[11px] pointer-coarse:text-[9px] pointer-coarse:tracking-[0.12em] font-semibold tracking-[0.3em] text-[#ffd4a3] uppercase shadow-[0_0_30px_rgba(255,130,45,0.3)] backdrop-blur-md">
            Breach Detected
          </div>
        )}
        {hud.wormPhase === "listening" && (
          <div className="rounded-full border border-[#f5d8a8]/30 bg-[#18100a]/60 px-5 py-1.5 pointer-coarse:px-3 pointer-coarse:py-1 font-mono text-[11px] pointer-coarse:text-[9px] pointer-coarse:tracking-[0.12em] tracking-[0.22em] text-[#f3dcb6] uppercase backdrop-blur-md">
            It&apos;s listening · commits in {Math.ceil(hud.lureRemaining)}s
          </div>
        )}
        {hud.wormPhase === "hunting" && (
          <div
            className={`rounded-full border px-5 py-1.5 pointer-coarse:px-3 pointer-coarse:py-1 text-[11px] pointer-coarse:text-[9px] pointer-coarse:tracking-[0.12em] font-semibold tracking-[0.24em] uppercase backdrop-blur-md ${
              hud.huntCommitted
                ? "animate-pulse border-[#ff5a3d]/70 bg-[#3a0d06]/80 text-[#ffd0c0]"
                : "border-[#ff8a4d]/50 bg-[#2a1207]/70 text-[#ffcfae]"
            }`}
          >
            {hud.huntCommitted
              ? "Funnel opening — sprint out of it now!"
              : "It hears you — sand walk [C] or reach rock"}
          </div>
        )}
        {hud.wormPhase === "stunned" && (
          <div className="flex flex-col items-center gap-1.5 rounded-2xl border border-[#ffcf7a]/45 bg-[#291a07]/70 px-5 py-2 shadow-[0_0_30px_rgba(255,190,80,0.25)] backdrop-blur-md">
            <div className="font-mono text-[11px] font-semibold tracking-[0.24em] text-[#ffe2a8] uppercase">
              Stunned · dives in {Math.ceil(hud.stunRemaining)}s
            </div>
            {!canHook && hud.gripDistance >= 0 && (
              <div className="flex items-center gap-2 text-[11px] tracking-[0.18em] text-[#fff0cf] uppercase">
                <ArrowUp
                  className="h-4 w-4 text-[#ffc36b] transition-transform duration-100"
                  style={{ transform: `rotate(${hud.gripBearingDeg}deg)` }}
                />
                Nearest grip {hud.gripDistance}m · come in from the side
              </div>
            )}
          </div>
        )}
        {isRiding && rideLow && (
          <div className="animate-pulse rounded-full border border-[#ff6a3d]/55 bg-[#2a0f07]/70 px-5 py-1.5 pointer-coarse:px-3 pointer-coarse:py-1 text-[11px] pointer-coarse:text-[9px] pointer-coarse:tracking-[0.12em] font-semibold tracking-[0.24em] text-[#ffc2a3] uppercase backdrop-blur-md">
            It's going under — jump off [Space]
          </div>
        )}
        {hud.banner && !canHook && (
          <div className="max-w-[90vw] rounded-2xl border border-[#f5d8a8]/25 bg-[#18100a]/70 px-5 py-2 text-center text-[12px] tracking-[0.16em] text-[#f7e6c8] uppercase backdrop-blur-md pointer-coarse:max-w-[min(92vw,26rem)] pointer-coarse:rounded-xl pointer-coarse:px-3 pointer-coarse:py-1.5 pointer-coarse:text-[9.5px] pointer-coarse:leading-snug pointer-coarse:tracking-[0.06em]">
            {hud.banner}
          </div>
        )}
      </div>

      {/* BOTTOM BAR: joystick, context action, touch buttons. On an upright phone the
          action button gets its own row above the joystick and buttons. */}
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        {/* Touch joystick (touch screens only) */}
        <Joystick
          onChange={(x, y) =>
            onVirtualInput({
              stickX: x,
              stickY: y,
              // Riding steers and jumps off with the direction keys, so mirror the stick onto them
              left: x < -0.4,
              right: x > 0.4,
              forward: y > 0.4,
              backward: y < -0.4,
            })
          }
        />

        {/* Bottom-Center: context action (pump, hook on, vault) */}
        <div className="mx-auto flex flex-col items-center gap-2 pointer-coarse:portrait:order-first pointer-coarse:portrait:w-full">
          <button
            type="button"
            onClick={onPrimaryAction}
            disabled={
              hud.action.kind === "locked" ||
              hud.action.kind === "no_sand" ||
              hud.action.kind === "reach_grip"
            }
            className={`pointer-events-auto flex cursor-pointer items-center gap-3 rounded-full border px-6 py-3 text-xs font-medium tracking-[0.2em] uppercase pointer-coarse:gap-2 pointer-coarse:px-4 pointer-coarse:py-2 pointer-coarse:text-[10px] pointer-coarse:tracking-[0.1em] shadow-xl backdrop-blur-md transition duration-200 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60 ${
              hud.action.kind === "mount" || hud.action.kind === "vault"
                ? "animate-pulse border-[#ffd27a]/70 bg-[#3a2309]/80 text-[#fff0cf]"
                : hud.pumpStatus === "active"
                  ? "border-[#ff9d42]/55 bg-[#291709]/72 text-[#ffe0b5] hover:border-[#ffb86b]"
                  : "border-[#f5d8a8]/30 bg-[#18100a]/65 text-[#f7e7cc] hover:border-[#f5c782]/65 hover:bg-[#23160c]/75"
            }`}
          >
            <Radio
              className={`h-4 w-4 ${
                hud.pumpStatus === "active"
                  ? "animate-pulse text-[#ff9d3b]"
                  : "text-[#e5b36d]"
              }`}
            />
            <span>
              {hud.action.label}
              {hud.action.key && (
                <strong className="ml-2 text-[#ffd392]">
                  [{hud.action.key}]
                </strong>
              )}
            </span>
          </button>

          {hud.pumpStatus === "active" &&
            (hud.wormPhase === "approaching" ||
              hud.wormPhase === "listening") && (
              <div className="text-[11px] tracking-[0.18em] text-[#ffcf94]/90 uppercase drop-shadow pointer-coarse:text-[9px] pointer-coarse:tracking-[0.08em]">
                Stand back and watch where it lands — hold F to track
              </div>
            )}
        </div>

        {/* Touch buttons: run, sand walk, jump (touch screens only) */}
        <div className="pointer-events-auto hidden flex-col items-end gap-1.5 pointer-coarse:flex">
          <button
            type="button"
            onPointerDown={() => onVirtualInput({ jump: true })}
            onPointerUp={() => onVirtualInput({ jump: false })}
            onPointerCancel={() => onVirtualInput({ jump: false })}
            onPointerLeave={() => onVirtualInput({ jump: false })}
            className={touchButton}
          >
            Jump
          </button>
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => {
                const on = !touchSandWalk;
                setTouchSandWalk(on);
                onVirtualInput({ sandWalk: on });
              }}
              className={`${touchButton} ${touchSandWalk ? "border-[#ffd27a]/70 bg-[#e5a858]/40 text-[#fff0cf]" : ""}`}
            >
              Sand
              <br />
              walk
            </button>
            <button
              type="button"
              onPointerDown={() => onVirtualInput({ sprint: true })}
              onPointerUp={() => onVirtualInput({ sprint: false })}
              onPointerCancel={() => onVirtualInput({ sprint: false })}
              onPointerLeave={() => onVirtualInput({ sprint: false })}
              className={touchButton}
            >
              Run
            </button>
          </div>
        </div>
        {/* Right spacer on desktop for clean symmetry */}
        <div className="hidden w-10 pointer-fine:sm:block" />
      </div>
    </div>
  );
}
