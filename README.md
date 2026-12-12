# DUNEFALL — Interactive 3D Desert World

A third-person 3D desert built with Three.js, custom GLSL shaders and procedural Web Audio.
Plant a sand pump, survive the worm's breach, then hook onto the stunned worm and ride it.

## The loop

1. **Plant the sand pump** (E) anywhere on open sand. Its rhythmic thumping draws the worm in.
2. **Stand back.** The worm accelerates toward the pump, opens a draining sand funnel, then
   breaches: a ~200 m arc into the sky that slams back down and buries the pump.
3. **The worm resurfaces stunned** after a U-turn underground, usually within running distance,
   and lumbers toward you. You have about 15 seconds.
4. **Hook on from the flank** (E when the prompt appears). Don't walk into the maw: it throws
   you clear and the worm dives, ending the chance.
5. **Ride.** Steer with A / D, spur with W, rein in with S. Spurring burns stamina twice as fast.
   When stamina runs out the worm dives and throws you off; vault off first with Space.

## Features

- **Endless wind-carved dune sea**: player-centered asymmetric dune heightfield with sharp
  ridgelines, slip faces, wind ripples, grain sparkle, horizon self-shadowing and trough bounce light.
- **Ambient desert motion**: sand ribbons peeling off real dune crests, drifting valley dust and
  airborne grit near the lens.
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
| `src/entities/sandWorm.ts` | Worm model and state machine (patrol → breach → stunned → ridden → diving) |
| `src/entities/sandPump.ts` | The thumper |
| `src/player/character.ts` | Explorer movement, animation and riding pose |
| `src/player/thirdPersonCamera.ts` | Orbit / riding camera, shake, terrain collision |
| `src/world/duneMath.ts` | Height field shared by CPU code and terrain shaders |
| `src/world/constants.ts` | World colors and gameplay tuning (`WORM_TUNING`, `RIDE_TUNING`) |
| `src/components/Hud.tsx` | React HUD |
