# DUNEFALL — Interactive 3D Desert World

An interactive, continuous 3rd-person 3D desert world built with Three.js, custom GLSL shaders, and procedural Web Audio.

## Features

- **Endless Wind-Carved Dune Sea**: Infinite player-centered asymmetric dune heightfield with razor-sharp ridgelines, smooth windward slopes, steep slip faces, fine wind ripples, quartz grain sparkles, analytical horizon self-shadowing, and golden trough bounce light.
- **Continuous Desert Motion**: Crest-peeling translucent sand ribbons anchored to real dune ridges, drifting valley dust clouds, sunlit airborne grit near the lens, and creeping slip-face sand streaks.
- **3rd-Person Desert Explorer & Camera**: Grounded dune movement with wind-billowing cloak/scarf physics, steep slip-face dune gliding, leap, smooth orbit camera (drag or pointer-lock), zoom, terrain-safe collision, and weighty trauma-based seismic camera shake.
- **Weathered Mechanical Sand Pump**: Plant and activate anywhere on the dunes; pounds rhythmically into the sand with concentric seismic ripples, dust puffs, and heavy mechanical audio.
- **Colossal Subterranean & Breaching Sand Worm**: Patrols beneath the dunes with a massive rolling sand swell, collapsing crests, and trailing dust plumes. Summoned by the sand pump, it accelerates toward the device, opens a widening draining sand funnel, and erupts skyward—an ancient segmented leviathan with armored plates, a flaring tooth-ringed circular maw, heavy sand curtains, sun-dimming dust clouds, and a deafening impact slam that buries the pump and leaves a churning trench.
- **Procedural Web Audio Soundscape**: Reactive desert wind, hissing sand, footsteps, rhythmic pump strikes, building subterranean rumble, and thunderous breach & slam audio synthesized live with the Web Audio API.

## Local Development

```bash
npm install
npm run dev
```

Build for production:

```bash
npm run build
```

## Controls

- **W A S D / Arrow Keys**: Move across the dunes
- **Shift**: Sprint & dune-glide down steep slip faces
- **Space**: Jump
- **Click + Drag** (or **Double-Click** for Pointer Lock): Orbit 3rd-person camera
- **Scroll Wheel**: Zoom camera distance
- **E**: Plant / relocate / retrieve the Sand Pump
- **Hold F**: Track the Sand Worm
- **M**: Mute / unmute procedural audio
