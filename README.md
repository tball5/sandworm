# DUNEFALL — Interactive 3D Desert World

A third-person 3D desert built with Three.js, custom GLSL shaders and procedural Web Audio.
Plant a sand pump, survive the worm's breach, then hook onto the stunned worm and ride it.
Walk softly on the sand: the worm hears running feet. Rock outposts are safe.

## The loop

1. **Start on a rock outpost.** Rock is silent and the worm can't reach you there.
2. **Sand walk.** On sand the worm hears footsteps. Walking is quiet; sprinting, sliding and hard
   landings fill the Footsteps meter. Past the tick it hunts you: stop running or get to rock.
   When it gets close it commits to where you stood and a funnel opens there. Sprint out of it,
   or be swallowed and wake up at the nearest outpost.
3. **Plant the sand pump** (E) on open sand. The worm listens for about 12 seconds, then
   commits, opens a draining funnel around the pump and breaches: a ~200 m arc into the sky
   that slams back down and buries the pump.
4. **The worm resurfaces stunned** after a U-turn underground, usually within running distance,
   and lumbers toward you. You have about 15 seconds. Glowing grips mark its flank and the HUD
   points to the nearest one.
5. **Hook on from the side** (E when the big prompt appears). Don't walk into the maw: it throws
   you clear and the worm dives, ending the chance.
6. **Ride.** Steer with A / D, spur with W, rein in with S. Spurring burns stamina twice as fast.
   When stamina runs out the worm dives and throws you off; vault off first with Space.

## Features

- **Endless wind-carved dune sea**: player-centered asymmetric dune heightfield with sharp
  ridgelines, slip faces, wind ripples, grain sparkle, horizon self-shadowing and trough bounce light.
- **Ambient desert motion**: sand ribbons peeling off real dune crests, drifting valley dust and
  airborne grit near the lens.
- **Rock outposts**: flat-topped mesas with a flag, one per ~820 m grid cell, placed
  deterministically across the endless desert. Safe ground, respawn points, landmarks.
- **Third-person explorer**: grounded movement, slip-face sand gliding, jumping, cloth-simulated
  cloak and scarf, orbit camera with terrain collision and seismic camera shake.
- **The worm**: patrols underground with a rolling sand swell, breaches with sand curtains and
  sun-dimming dust, carves trenches that slowly refill, and can be ridden after a breach.
- **Procedural audio**: wind, hissing sand, footsteps, pump strikes, subterranean rumble, breach
  and slam, all synthesized live with the Web Audio API.

## Controls

| Action | Keys |
| --- | --- |
| Move | W A S D / arrow keys |
| Sprint, slip-face glide | Shift |
| Jump | Space |
| Orbit camera | Click + drag, or double-click for pointer lock |
| Zoom | Scroll wheel |
| Plant / move / retrieve the pump | E |
| Hook onto a stunned worm | E |
| Steer / spur / rein in while riding | A D / W / S |
| Vault off the worm | Space |
| Look toward the worm | Hold F |
| Mute | M |

On touch screens, drag to look, use the on-screen D-pad to move, and the action button at the
bottom for the pump, hooking on and vaulting off.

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

### Code map

| Path | What it does |
| --- | --- |
| `src/world/desertWorld.ts` | Renderer, input, main loop, primary-action rules, HUD snapshot |
| `src/entities/sandWorm.ts` | Worm model and state machine (patrol / listening / hunting → breach → stunned → ridden → diving) |
| `src/entities/sandPump.ts` | The thumper |
| `src/player/character.ts` | Explorer movement, animation and riding pose |
| `src/player/thirdPersonCamera.ts` | Orbit / riding camera, shake, terrain collision |
| `src/world/duneMath.ts` | Height field shared by CPU code and terrain shaders |
| `src/world/outposts.ts` | Rock outpost placement, visuals, and the dunes + rock ground query |
| `src/world/constants.ts` | World colors and gameplay tuning (`WORM_TUNING`, `RIDE_TUNING`) |
| `src/components/Hud.tsx` | React HUD |
