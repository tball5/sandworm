# DUNEFALL — Interactive 3D Desert World

A third-person 3D desert built with Three.js, custom GLSL shaders and procedural Web Audio.
Plant a sand pump, survive the worm's breach, then hook onto the stunned worm and ride it.
Walk softly on the sand: the worm hears running feet. Rock outposts are safe.

## The loop

1. **Start on a rock outpost.** Rock is silent and the worm can't reach you there.
2. **Sand walk.** On sand the worm hears footsteps. Plain walking fills the Footsteps meter in a
   few seconds; sprinting and hard landings fill it fast, while gliding down a steep dune face is
   soft. Sprint only lasts a few
   seconds before you're winded. Hold C to sand walk: slow, broken sideways slides that leave
   drag marks in the sand and that the worm can't hear. Past the meter's tick it hunts you:
   sand walk to go quiet, or get to rock.
   When it gets close it commits to where you stood and a funnel opens there. Sprint out of it,
   or be swallowed and wake up at the nearest outpost.
3. **Plant the sand pump** (E) on open sand, at least 25 m out from the foot of the rock. The worm listens for about 12 seconds, then
   commits, opens a draining funnel around the pump and breaches: a ~200 m arc into the sky
   that slams back down and buries the pump.
4. **The worm resurfaces stunned** after a U-turn underground, usually within running distance,
   and lumbers toward you. You have about 15 seconds. Glowing grips mark its flank and the HUD
   points to the nearest one.
5. **Hook on from the side** (E when the big prompt appears). Don't walk into the maw: it throws
   you clear and the worm dives, ending the chance.
6. **Ride.** Steer with A / D (the rider leans hard into each turn on the hook lines), spur with
   W, rein in with S. Spurring burns stamina twice as fast. When stamina runs out the worm dives
   and throws you off.
7. **Jump off with the chute.** Space pulls a small chute that lifts you clear of the worm. Glide
   down: A / D steer, W dives faster, S flares to float longer, and Space again cuts it away.

## Features

- **Endless wind-carved dune sea**: player-centered asymmetric dune heightfield with sharp
  ridgelines, slip faces, wind ripples, grain sparkle, horizon self-shadowing and trough bounce light.
- **Footprints and fine ripples**: boot prints pressed into the sand behind you (one per stride,
  fading after ~45 s, none on rock), and a baked wind-ripple detail texture on the dunes up close.
- **Ambient desert motion**: sand ribbons peeling off real dune crests, drifting valley dust and
  airborne grit near the lens.
- **Rock outposts**: flat-topped mesas with a flag, one per ~820 m grid cell, placed
  deterministically across the endless desert. Safe ground, respawn points, landmarks.
- **Sky and light in one palette**: far dunes and rock melt into the sky colour right behind them.
  On computers, objects get soft contact shading where they meet the ground, and the sun glows.
- **Third-person explorer**: grounded movement, slip-face sand gliding, jumping, cloth-simulated
  cloak and scarf, orbit camera with terrain collision and seismic camera shake.
- **The worm**: patrols underground with a rolling sand swell, breaches with sand pouring off its body and
  sun-dimming dust, carves trenches that slowly refill, and can be ridden after a breach.
  Its back is solid: the rider stands on the armour exactly as drawn, measured from the model.
- **Blender-built models**: the worm (armoured body rings, crusted plates, ribbed gullet, jaw petals
  and hooked teeth) and a skinned, hooded rider, built by script in Blender with baked ambient
  occlusion. Compressed to ~0.7 MB together and streamed in after start-up, so the game opens
  instantly with simple stand-in shapes and swaps the models in when they arrive.
- **Procedural audio**: wind, hissing sand, footsteps, pump strikes, subterranean rumble, breach
  and slam, all synthesized live with the Web Audio API.

## Controls

| Action | Keys |
| --- | --- |
| Move | W A S D / arrow keys |
| Sprint (a few seconds), slip-face glide | Shift |
| Sand walk (quiet) | Hold C (touch: the Sand walk toggle) |
| Jump | Space |
| Orbit camera | Click + drag (drag right to look left, up to look down), or double-click for pointer lock |
| Zoom | Scroll wheel |
| Plant / move / retrieve the pump | E |
| Hook onto a stunned worm | E |
| Steer / spur / rein in while riding | A D / W / S |
| Jump off the worm and pull the chute | Space |
| Steer / dive / flare the chute | A D / W / S |
| Cut the chute away | Space |
| Look toward the worm | Hold F |
| Mute | M |

On touch screens the left thumb joystick moves you (push it further to go faster), one finger
drags the view, two fingers pinch to zoom, and the Run, Sand walk and Jump buttons sit on the
right. The action button at the bottom plants the pump and hooks you on.

### Phones and performance

Phones and other touch devices with a small screen get a lighter render: a lower pixel ratio, no
MSAA, a smaller shadow map, a coarser dune mesh, a cheaper sand shader (no sparkle or crest
highlight, shorter self-shadow) and fewer wind particles. On every device the game also watches
its frame rate and lowers or raises the render resolution to stay smooth. Add `?quality=low` or
`?quality=high` to the URL to force a tier.

Computers also run the post effects (contact shading and sun glow). If frames stay slow after the
first few seconds they switch off for the rest of the visit, before the resolution drops much.
Add `?effects=off` to the URL to play without them.

## Development

```bash
npm install
npm run dev      # dev server
npm test         # unit tests (vitest)
npm run lint     # oxlint
npm run build    # type-check and production build
```

Pushes to `main` lint, test, build and deploy to GitHub Pages
(`.github/workflows/deploy.yml`).

### 3D models

The worm and rider in `public/models/` are generated by the Blender scripts in `tools/blender/`
(no hand-made assets). To rebuild them you need Blender's Python module:

```bash
python3 -m venv .venv-blender && .venv-blender/bin/pip install bpy pillow
BLENDER_PY=.venv-blender/bin/python tools/blender/build.sh
```

`build.sh` runs `build_worm.py` and `build_rider.py` (the sand ripple, rock and worm hide textures in `public/textures/`
come from `textures.py`), then compresses the files with
`gltf-transform` (meshopt + WebP). `tools/blender/preview.html` (open it through `npm run dev` at
`/sandworm/tools/blender/preview.html?file=worm` or `?file=rider`) shows a model on its own.

### Code map

| Path | What it does |
| --- | --- |
| `src/world/desertWorld.ts` | Renderer, input, main loop, primary-action rules, HUD snapshot |
| `src/entities/sandWorm.ts` | Worm model and state machine (patrol / listening / hunting → breach → stunned → ridden → diving) |
| `src/entities/wormBack.ts` | Solid surface of the worm's back, for the rider to stand on |
| `src/entities/wormSkin.ts` | Creased hide and caked sand on the worm's materials |
| `src/entities/wormSand.ts` | Sand curtains off the body and the splash at eruption and slam |
| `src/entities/sandPump.ts` | The thumper |
| `src/player/character.ts` | Explorer movement, animation and riding pose |
| `src/player/canopy.ts` | Rectangular parachute wing |
| `src/player/thirdPersonCamera.ts` | Orbit / riding camera, shake, terrain collision |
| `src/world/duneMath.ts` | Height field shared by CPU code and terrain shaders |
| `src/world/outposts.ts` | Rock outpost placement, visuals, and the dunes + rock ground query |
| `src/assets/models.ts` | Loads the Blender models (meshopt-compressed .glb) |
| `src/world/footprints.ts` | Boot prints left in the sand |
| `src/world/rockMaterial.ts` | Outpost stone: cracks, strata and distance haze |
| `src/world/displayColor.ts` | Shared sky glow and haze, and the screen-colour / scene-colour conversion |
| `src/world/postEffects.ts` | Contact shading and sun glow (computers only) |
| `src/world/environmentMap.ts` | Desert sky/sun environment map that lights the PBR models |
| `tools/blender/` | Blender scripts that build the worm and rider models |
| `src/world/warmUp.ts` | Builds every shader during the title screen, so the breach doesn't stutter |
| `src/world/constants.ts` | World colors and gameplay tuning (`WORM_TUNING`, `RIDE_TUNING`) |
| `src/components/Hud.tsx` | React HUD |
