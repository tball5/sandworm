export interface DesertSoundEngine {
  unlock: () => void
  setMuted: (muted: boolean) => void
  isMuted: () => boolean
  updateContinuous: (
    time: number,
    playerAltitude: number,
    tremorIntensity: number,
    breachDrama: number,
    isSliding: boolean
  ) => void
  playFootstep: (intensity: number, isSlide: boolean, isRock?: boolean) => void
  playPumpPlant: () => void
  playPumpThump: (distance: number) => void
  playBreachErupt: (distance: number) => void
  playBreachSlam: (distance: number) => void
  /** Grapnel biting into the worm's armor */
  playHookLatch: () => void
  /** Rushing air when vaulting off or being thrown */
  playVault: () => void
  /** The chute snapping open */
  playChuteOpen: () => void
  dispose: () => void
}

function createNoiseBuffer(ctx: AudioContext, seconds: number, type: 'pink' | 'brown'): AudioBuffer {
  const sampleRate = ctx.sampleRate
  const length = Math.floor(sampleRate * seconds)
  const buffer = ctx.createBuffer(2, length, sampleRate)

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch)
    if (type === 'brown') {
      let lastOut = 0
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1
        lastOut = (lastOut + 0.024 * white) / 1.024
        data[i] = lastOut * 3.2
      }
    } else {
      // Voss-McCartney pink noise approximation
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1
        b0 = 0.99886 * b0 + white * 0.0555179
        b1 = 0.99332 * b1 + white * 0.0750759
        b2 = 0.96900 * b2 + white * 0.1538520
        b3 = 0.86650 * b3 + white * 0.3104856
        b4 = 0.55000 * b4 + white * 0.5329522
        b5 = -0.7616 * b5 - white * 0.0168980
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11
        b6 = white * 0.115926
      }
    }
  }
  return buffer
}

export function createDesertSoundEngine(): DesertSoundEngine {
  let ctx: AudioContext | null = null
  let masterGain: GainNode | null = null
  let pinkBuffer: AudioBuffer | null = null
  let brownBuffer: AudioBuffer | null = null

  // Continuous ambient nodes
  let windFilter: BiquadFilterNode | null = null
  let windGain: GainNode | null = null
  let hissFilter: BiquadFilterNode | null = null
  let hissGain: GainNode | null = null
  let rumbleFilter: BiquadFilterNode | null = null
  let rumbleGain: GainNode | null = null
  let subOsc1: OscillatorNode | null = null
  let subOsc2: OscillatorNode | null = null
  let subOscGain: GainNode | null = null
  let slideGain: GainNode | null = null

  let muted = false
  let initialized = false

  const init = () => {
    if (initialized) return
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return

    ctx = new AudioCtx()
    masterGain = ctx.createGain()
    masterGain.gain.value = muted ? 0 : 0.82
    // Breach + slam + rumble stack well past 0 dBFS; a gentle limiter stops clipping
    const limiter = ctx.createDynamicsCompressor()
    limiter.threshold.value = -10
    limiter.knee.value = 8
    limiter.ratio.value = 6
    limiter.attack.value = 0.004
    limiter.release.value = 0.25
    masterGain.connect(limiter)
    limiter.connect(ctx.destination)

    pinkBuffer = createNoiseBuffer(ctx, 4.0, 'pink')
    brownBuffer = createNoiseBuffer(ctx, 4.0, 'brown')

    // 1. Constant low-mid desert sirocco wind
    const windSrc = ctx.createBufferSource()
    windSrc.buffer = brownBuffer
    windSrc.loop = true
    windFilter = ctx.createBiquadFilter()
    windFilter.type = 'bandpass'
    windFilter.frequency.value = 240
    windFilter.Q.value = 1.4
    windGain = ctx.createGain()
    windGain.gain.value = 0.18
    windSrc.connect(windFilter)
    windFilter.connect(windGain)
    windGain.connect(masterGain)
    windSrc.start()

    // 2. High-band hissing quartz sand blowing over dune crests
    const hissSrc = ctx.createBufferSource()
    hissSrc.buffer = pinkBuffer
    hissSrc.loop = true
    hissFilter = ctx.createBiquadFilter()
    hissFilter.type = 'bandpass'
    hissFilter.frequency.value = 3400
    hissFilter.Q.value = 0.85
    hissGain = ctx.createGain()
    hissGain.gain.value = 0.06
    hissSrc.connect(hissFilter)
    hissFilter.connect(hissGain)
    hissGain.connect(masterGain)
    hissSrc.start()

    // 3. Continuous subterranean worm shifting-earth rumble
    const rumbleSrc = ctx.createBufferSource()
    rumbleSrc.buffer = brownBuffer
    rumbleSrc.loop = true
    rumbleFilter = ctx.createBiquadFilter()
    rumbleFilter.type = 'lowpass'
    rumbleFilter.frequency.value = 95
    rumbleGain = ctx.createGain()
    rumbleGain.gain.value = 0.001
    rumbleSrc.connect(rumbleFilter)
    rumbleFilter.connect(rumbleGain)
    rumbleGain.connect(masterGain)
    rumbleSrc.start()

    // Deep sub-bass seismic oscillators for visceral subterranean weight
    subOsc1 = ctx.createOscillator()
    subOsc1.type = 'sine'
    subOsc1.frequency.value = 36
    subOsc2 = ctx.createOscillator()
    subOsc2.type = 'triangle'
    subOsc2.frequency.value = 51
    const subFilter = ctx.createBiquadFilter()
    subFilter.type = 'lowpass'
    subFilter.frequency.value = 72
    subOscGain = ctx.createGain()
    subOscGain.gain.value = 0.0001
    subOsc1.connect(subFilter)
    subOsc2.connect(subFilter)
    subFilter.connect(subOscGain)
    subOscGain.connect(masterGain)
    subOsc1.start()
    subOsc2.start()

    // 4. Continuous sand-glide surf loop (fades in smoothly when sliding down dunes)
    const slideSrc = ctx.createBufferSource()
    slideSrc.buffer = pinkBuffer
    slideSrc.loop = true
    const slideFilter = ctx.createBiquadFilter()
    slideFilter.type = 'bandpass'
    slideFilter.frequency.value = 1450
    slideFilter.Q.value = 0.7
    slideGain = ctx.createGain()
    slideGain.gain.value = 0.0001
    slideSrc.connect(slideFilter)
    slideFilter.connect(slideGain)
    slideGain.connect(masterGain)
    slideSrc.start()

    initialized = true
  }

  return {
    unlock() {
      init()
      if (ctx && ctx.state === 'suspended') {
        void ctx.resume()
      }
    },

    setMuted(m) {
      muted = m
      if (masterGain && ctx) {
        masterGain.gain.setTargetAtTime(muted ? 0 : 0.82, ctx.currentTime, 0.06)
      }
    },

    isMuted() {
      return muted
    },

    updateContinuous(time, playerAltitude, tremorIntensity, breachDrama, isSliding) {
      if (!initialized || !ctx || ctx.state !== 'running') return
      const now = ctx.currentTime

      // Organic sweeping desert wind gusts modulated by ridge altitude
      const altFactor = Math.max(0, Math.min(1, (playerAltitude + 15) / 42))
      const gust =
        0.5 +
        0.32 * Math.sin(time * 0.37) +
        0.18 * Math.sin(time * 0.93 + 1.4)

      if (windFilter && windGain) {
        windFilter.frequency.setTargetAtTime(
          165 + gust * 185 + altFactor * 140 + breachDrama * 110,
          now,
          0.12
        )
        windGain.gain.setTargetAtTime(
          0.15 + gust * 0.14 + altFactor * 0.1 + breachDrama * 0.16,
          now,
          0.12
        )
      }

      if (hissFilter && hissGain) {
        hissFilter.frequency.setTargetAtTime(2800 + gust * 1500 + altFactor * 800, now, 0.12)
        hissGain.gain.setTargetAtTime(
          0.035 + gust * 0.055 + altFactor * 0.045 + breachDrama * 0.11,
          now,
          0.12
        )
      }

      // Subterranean worm rumble swells smoothly into shifting-earth roar
      const rumbleAmt = Math.min(1.0, tremorIntensity + breachDrama * 0.55)
      if (rumbleFilter && rumbleGain) {
        rumbleFilter.frequency.setTargetAtTime(75 + rumbleAmt * 210, now, 0.1)
        rumbleGain.gain.setTargetAtTime(rumbleAmt * rumbleAmt * 0.65, now, 0.1)
      }
      if (subOscGain && subOsc1 && subOsc2) {
        subOscGain.gain.setTargetAtTime(rumbleAmt * 0.38, now, 0.12)
        subOsc1.frequency.setTargetAtTime(32 + rumbleAmt * 12, now, 0.15)
        subOsc2.frequency.setTargetAtTime(46 + rumbleAmt * 18, now, 0.15)
      }

      if (slideGain) {
        slideGain.gain.setTargetAtTime(isSliding ? 0.14 : 0.0001, now, 0.08)
      }
    },

    playFootstep(intensity, isSlide, isRock = false) {
      if (!initialized || !ctx || !masterGain || !pinkBuffer || ctx.state !== 'running') return
      const now = ctx.currentTime
      const src = ctx.createBufferSource()
      src.buffer = pinkBuffer
      const filter = ctx.createBiquadFilter()
      filter.type = 'bandpass'
      // Rock: a drier, higher scuff
      filter.frequency.value = isRock ? 2600 + Math.random() * 600 : isSlide ? 1650 : 950 + Math.random() * 450
      filter.Q.value = isRock ? 2.2 : 1.1

      const g = ctx.createGain()
      const dur = isSlide ? 0.22 : isRock ? 0.06 : 0.11
      const peak = (isSlide ? 0.07 : 0.095) * Math.min(intensity, 1.2)
      g.gain.setValueAtTime(0.001, now)
      g.gain.linearRampToValueAtTime(peak, now + 0.015)
      g.gain.exponentialRampToValueAtTime(0.0008, now + dur)

      src.connect(filter)
      filter.connect(g)
      g.connect(masterGain)
      src.start(now, Math.random() * 2.5, dur + 0.02)
    },

    playPumpPlant() {
      if (!initialized || !ctx || !masterGain || !pinkBuffer || ctx.state !== 'running') return
      const now = ctx.currentTime
      // Heavy metallic clank locking into sand
      const osc = ctx.createOscillator()
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(220, now)
      osc.frequency.exponentialRampToValueAtTime(62, now + 0.16)
      const g = ctx.createGain()
      g.gain.setValueAtTime(0.28, now)
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.22)
      osc.connect(g)
      g.connect(masterGain)
      osc.start(now)
      osc.stop(now + 0.24)
    },

    playPumpThump(distance) {
      if (!initialized || !ctx || !masterGain || !pinkBuffer || ctx.state !== 'running') return
      const atten = Math.max(0.04, 1.0 / (1.0 + distance * 0.018))
      const now = ctx.currentTime

      // 1. Deep heavy seismic sub-bass thump
      const sub = ctx.createOscillator()
      sub.type = 'sine'
      sub.frequency.setValueAtTime(98, now)
      sub.frequency.exponentialRampToValueAtTime(27, now + 0.34)
      const subG = ctx.createGain()
      subG.gain.setValueAtTime(0.68 * atten, now)
      subG.gain.exponentialRampToValueAtTime(0.001, now + 0.48)
      sub.connect(subG)
      subG.connect(masterGain)
      sub.start(now)
      sub.stop(now + 0.5)

      // 2. Heavy weathered steel mechanical hammer strike transient
      const clang = ctx.createBufferSource()
      clang.buffer = pinkBuffer
      const clangFilter = ctx.createBiquadFilter()
      clangFilter.type = 'bandpass'
      clangFilter.frequency.value = Math.max(240, 720 - distance * 2.4)
      clangFilter.Q.value = 3.2
      const clangG = ctx.createGain()
      clangG.gain.setValueAtTime(0.32 * atten, now)
      clangG.gain.exponentialRampToValueAtTime(0.001, now + 0.16)
      clang.connect(clangFilter)
      clangFilter.connect(clangG)
      clangG.connect(masterGain)
      clang.start(now, Math.random() * 2, 0.2)

      // 3. Pneumatic pressure release hiss
      if (distance < 95) {
        const hiss = ctx.createBufferSource()
        hiss.buffer = pinkBuffer
        const hissFilt = ctx.createBiquadFilter()
        hissFilt.type = 'highpass'
        hissFilt.frequency.value = 2100
        const hissG = ctx.createGain()
        hissG.gain.setValueAtTime(0.001, now + 0.08)
        hissG.gain.linearRampToValueAtTime(0.08 * atten, now + 0.12)
        hissG.gain.exponentialRampToValueAtTime(0.001, now + 0.42)
        hiss.connect(hissFilt)
        hissFilt.connect(hissG)
        hissG.connect(masterGain)
        hiss.start(now + 0.08, Math.random() * 2, 0.36)
      }
    },

    playBreachErupt(distance) {
      if (!initialized || !ctx || !masterGain || !brownBuffer || !pinkBuffer || ctx.state !== 'running') return
      const atten = Math.max(0.28, Math.min(1.0, 1.35 / (1.0 + distance * 0.0055)))
      const now = ctx.currentTime

      // Thunderous subterranean eruption explosion
      const burst = ctx.createBufferSource()
      burst.buffer = brownBuffer
      const filt = ctx.createBiquadFilter()
      filt.type = 'lowpass'
      filt.frequency.setValueAtTime(480, now)
      filt.frequency.exponentialRampToValueAtTime(110, now + 3.2)
      const g = ctx.createGain()
      g.gain.setValueAtTime(0.01, now)
      g.gain.linearRampToValueAtTime(0.95 * atten, now + 0.18)
      g.gain.exponentialRampToValueAtTime(0.002, now + 3.6)
      burst.connect(filt)
      filt.connect(g)
      g.connect(masterGain)
      burst.start(now, 0, 3.7)

      // Cavernous low leviathan resonant roar
      const roar = ctx.createOscillator()
      roar.type = 'sawtooth'
      roar.frequency.setValueAtTime(84, now)
      roar.frequency.exponentialRampToValueAtTime(34, now + 2.8)
      const roarFilt = ctx.createBiquadFilter()
      roarFilt.type = 'lowpass'
      roarFilt.frequency.value = 185
      roarFilt.Q.value = 3.5
      const roarG = ctx.createGain()
      roarG.gain.setValueAtTime(0.001, now)
      roarG.gain.linearRampToValueAtTime(0.42 * atten, now + 0.3)
      roarG.gain.exponentialRampToValueAtTime(0.001, now + 3.1)
      roar.connect(roarFilt)
      roarFilt.connect(roarG)
      roarG.connect(masterGain)
      roar.start(now)
      roar.stop(now + 3.2)

      // Cascading tons of sand pouring off the rising body
      const cascade = ctx.createBufferSource()
      cascade.buffer = pinkBuffer
      const casFilt = ctx.createBiquadFilter()
      casFilt.type = 'bandpass'
      casFilt.frequency.value = 1100
      casFilt.Q.value = 0.6
      const casG = ctx.createGain()
      casG.gain.setValueAtTime(0.001, now + 0.2)
      casG.gain.linearRampToValueAtTime(0.38 * atten, now + 0.85)
      casG.gain.exponentialRampToValueAtTime(0.002, now + 4.0)
      cascade.connect(casFilt)
      casFilt.connect(casG)
      casG.connect(masterGain)
      cascade.start(now + 0.2, 0, 3.9)
    },

    playBreachSlam(distance) {
      if (!initialized || !ctx || !masterGain || !brownBuffer || !pinkBuffer || ctx.state !== 'running') return
      const atten = Math.max(0.3, Math.min(1.0, 1.4 / (1.0 + distance * 0.005)))
      const now = ctx.currentTime

      // Deafening seismic impact boom
      const boom = ctx.createOscillator()
      boom.type = 'sine'
      boom.frequency.setValueAtTime(74, now)
      boom.frequency.exponentialRampToValueAtTime(19, now + 1.35)
      const boomG = ctx.createGain()
      boomG.gain.setValueAtTime(0.95 * atten, now)
      boomG.gain.exponentialRampToValueAtTime(0.001, now + 1.85)
      boom.connect(boomG)
      boomG.connect(masterGain)
      boom.start(now)
      boom.stop(now + 1.9)

      // Rolling tidal wave of displaced desert sand
      const wave = ctx.createBufferSource()
      wave.buffer = brownBuffer
      const waveFilt = ctx.createBiquadFilter()
      waveFilt.type = 'lowpass'
      waveFilt.frequency.setValueAtTime(620, now)
      waveFilt.frequency.exponentialRampToValueAtTime(90, now + 3.4)
      const waveG = ctx.createGain()
      waveG.gain.setValueAtTime(0.9 * atten, now)
      waveG.gain.exponentialRampToValueAtTime(0.002, now + 3.5)
      wave.connect(waveFilt)
      waveFilt.connect(waveG)
      waveG.connect(masterGain)
      wave.start(now, 0, 3.6)
    },

    playHookLatch() {
      if (!initialized || !ctx || !masterGain || !pinkBuffer || ctx.state !== 'running') return
      const now = ctx.currentTime
      // Two quick metallic bites followed by a short grinding scrape
      for (let k = 0; k < 2; k++) {
        const t = now + k * 0.09
        const osc = ctx.createOscillator()
        osc.type = 'square'
        osc.frequency.setValueAtTime(520 - k * 140, t)
        osc.frequency.exponentialRampToValueAtTime(90, t + 0.12)
        const g = ctx.createGain()
        g.gain.setValueAtTime(0.12, t)
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.14)
        osc.connect(g)
        g.connect(masterGain)
        osc.start(t)
        osc.stop(t + 0.16)
      }
      const scrape = ctx.createBufferSource()
      scrape.buffer = pinkBuffer
      const filt = ctx.createBiquadFilter()
      filt.type = 'bandpass'
      filt.frequency.setValueAtTime(1400, now + 0.15)
      filt.frequency.exponentialRampToValueAtTime(380, now + 0.6)
      filt.Q.value = 3.5
      const sg = ctx.createGain()
      sg.gain.setValueAtTime(0.001, now + 0.15)
      sg.gain.linearRampToValueAtTime(0.16, now + 0.2)
      sg.gain.exponentialRampToValueAtTime(0.001, now + 0.65)
      scrape.connect(filt)
      filt.connect(sg)
      sg.connect(masterGain)
      scrape.start(now + 0.15, Math.random() * 2, 0.55)
    },

    playVault() {
      if (!initialized || !ctx || !masterGain || !pinkBuffer || ctx.state !== 'running') return
      const now = ctx.currentTime
      const src = ctx.createBufferSource()
      src.buffer = pinkBuffer
      const filt = ctx.createBiquadFilter()
      filt.type = 'bandpass'
      filt.frequency.setValueAtTime(380, now)
      filt.frequency.exponentialRampToValueAtTime(2200, now + 0.35)
      filt.frequency.exponentialRampToValueAtTime(600, now + 1.1)
      filt.Q.value = 0.9
      const g = ctx.createGain()
      g.gain.setValueAtTime(0.001, now)
      g.gain.linearRampToValueAtTime(0.32, now + 0.12)
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.2)
      src.connect(filt)
      filt.connect(g)
      g.connect(masterGain)
      src.start(now, Math.random() * 2, 1.25)
    },

    playChuteOpen() {
      if (!initialized || !ctx || !masterGain || !pinkBuffer || ctx.state !== 'running') return
      const now = ctx.currentTime
      // Cloth rush, then a hard snap as the canopy fills
      const rush = ctx.createBufferSource()
      rush.buffer = pinkBuffer
      const rf = ctx.createBiquadFilter()
      rf.type = 'bandpass'
      rf.frequency.setValueAtTime(900, now)
      rf.frequency.exponentialRampToValueAtTime(2600, now + 0.3)
      rf.Q.value = 0.7
      const rg = ctx.createGain()
      rg.gain.setValueAtTime(0.001, now)
      rg.gain.linearRampToValueAtTime(0.2, now + 0.25)
      rg.gain.exponentialRampToValueAtTime(0.001, now + 0.5)
      rush.connect(rf)
      rf.connect(rg)
      rg.connect(masterGain)
      rush.start(now, Math.random() * 2, 0.6)
      const snap = ctx.createBufferSource()
      snap.buffer = pinkBuffer
      const sf = ctx.createBiquadFilter()
      sf.type = 'lowpass'
      sf.frequency.value = 700
      const sg = ctx.createGain()
      const t = now + 0.38
      sg.gain.setValueAtTime(0.001, t)
      sg.gain.linearRampToValueAtTime(0.55, t + 0.015)
      sg.gain.exponentialRampToValueAtTime(0.001, t + 0.35)
      snap.connect(sf)
      sf.connect(sg)
      sg.connect(masterGain)
      snap.start(t, Math.random() * 2, 0.4)
    },

    dispose() {
      if (ctx) {
        void ctx.close()
        ctx = null
      }
      initialized = false
    },
  }
}
