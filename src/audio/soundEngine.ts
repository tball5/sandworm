export interface DesertSoundEngine {
  unlock: () => void
  setMuted: (muted: boolean) => void
  isMuted: () => boolean
  setVolume: (volume: number) => void
  getVolume: () => number
  updateContinuous: (
    time: number,
    playerAltitude: number,
    tremorIntensity: number,
    breachDrama: number,
    isSliding: boolean,
    wormRelBearingRad: number,
    haboobIntensity: number,
    nightFactor: number,
    monolithProximity: number,
    isRiding: boolean
  ) => void
  playFootstep: (intensity: number, isSlide: boolean, isRock: boolean) => void
  playWindSailBoost: () => void
  playPumpPlant: () => void
  playPumpThump: (distance: number, relBearingRad: number) => void
  playBreachErupt: (distance: number, relBearingRad: number, isDistant?: boolean) => void
  playBreachSlam: (distance: number, relBearingRad: number, isDistant?: boolean) => void
  playHookLatch: () => void
  playMonolithAwaken: () => void
  playLightningCrack: (intensity: number, relBearingRad: number) => void
  playSwallowImpact: () => void
  dispose: () => void
}

function createNoiseBuffer(
  ctx: AudioContext,
  seconds: number,
  type: 'pink' | 'brown'
): AudioBuffer {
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
      let b0 = 0,
        b1 = 0,
        b2 = 0,
        b3 = 0,
        b4 = 0,
        b5 = 0,
        b6 = 0
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1
        b0 = 0.99886 * b0 + white * 0.0555179
        b1 = 0.99332 * b1 + white * 0.0750759
        b2 = 0.969 * b2 + white * 0.153852
        b3 = 0.8665 * b3 + white * 0.3104856
        b4 = 0.55 * b4 + white * 0.5329522
        b5 = -0.7616 * b5 - white * 0.016898
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11
        b6 = white * 0.115926
      }
    }
  }
  return buffer
}

function bearingToPan(relBearingRad: number): number {
  return Math.max(-0.92, Math.min(0.92, Math.sin(relBearingRad)))
}

export function createDesertSoundEngine(): DesertSoundEngine {
  let ctx: AudioContext | null = null
  let masterBus: GainNode | null = null
  let masterCompressor: DynamicsCompressorNode | null = null
  let masterGain: GainNode | null = null
  let pinkBuffer: AudioBuffer | null = null
  let brownBuffer: AudioBuffer | null = null

  // Continuous ambient + spatial worm nodes
  let windFilter: BiquadFilterNode | null = null
  let windGain: GainNode | null = null
  let hissFilter: BiquadFilterNode | null = null
  let hissGain: GainNode | null = null
  let rumbleFilter: BiquadFilterNode | null = null
  let rumbleGain: GainNode | null = null
  let rumblePanner: StereoPannerNode | null = null
  let subOsc1: OscillatorNode | null = null
  let subOsc2: OscillatorNode | null = null
  let subOscGain: GainNode | null = null
  let slideGain: GainNode | null = null

  // Sparse reactive procedural score: deep bowed desert drone
  let droneFilter: BiquadFilterNode | null = null
  let droneGain: GainNode | null = null

  let muted = false
  let volume = 0.85
  let initialized = false

  const connectPanned = (node: AudioNode, relBearingRad: number) => {
    if (!ctx || !masterBus) return
    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner()
      panner.pan.value = bearingToPan(relBearingRad)
      node.connect(panner)
      panner.connect(masterBus)
    } else {
      node.connect(masterBus)
    }
  }

  /** Warm distant harmonic brass swell (D Phrygian / fifths) for awe moments */
  const playBrassSwell = (
    freqs: number[],
    peakGain: number,
    attack: number,
    duration: number,
    relBearingRad = 0
  ) => {
    if (!initialized || !ctx || !masterBus || ctx.state !== 'running') return
    const now = ctx.currentTime
    const bus = ctx.createGain()
    bus.gain.setValueAtTime(0.0005, now)
    bus.gain.linearRampToValueAtTime(peakGain, now + attack)
    bus.gain.exponentialRampToValueAtTime(0.0005, now + duration)

    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.setValueAtTime(220, now)
    filter.frequency.exponentialRampToValueAtTime(980, now + attack * 0.9)
    filter.frequency.exponentialRampToValueAtTime(240, now + duration)
    filter.Q.value = 1.4

    filter.connect(bus)
    connectPanned(bus, relBearingRad)

    for (let i = 0; i < freqs.length; i++) {
      const osc = ctx.createOscillator()
      osc.type = i === 0 ? 'sawtooth' : 'triangle'
      osc.frequency.setValueAtTime(freqs[i], now)
      osc.detune.value = (i % 2 === 0 ? -5 : 5)
      osc.connect(filter)
      osc.start(now)
      osc.stop(now + duration + 0.08)
    }
  }

  const init = () => {
    if (initialized) return
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return

    ctx = new AudioCtx()

    // Master bus -> DynamicsCompressorNode limiter -> masterGain -> speakers (ZERO CLIPPING!)
    masterBus = ctx.createGain()
    masterBus.gain.value = 1.0

    masterCompressor = ctx.createDynamicsCompressor()
    masterCompressor.threshold.value = -10
    masterCompressor.knee.value = 14
    masterCompressor.ratio.value = 8
    masterCompressor.attack.value = 0.004
    masterCompressor.release.value = 0.18

    masterGain = ctx.createGain()
    masterGain.gain.value = muted ? 0 : volume

    masterBus.connect(masterCompressor)
    masterCompressor.connect(masterGain)
    masterGain.connect(ctx.destination)

    pinkBuffer = createNoiseBuffer(ctx, 4.0, 'pink')
    brownBuffer = createNoiseBuffer(ctx, 4.0, 'brown')

    // 1. Desert sirocco wind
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
    windGain.connect(masterBus)
    windSrc.start()

    // 2. Blowing quartz crest hiss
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
    hissGain.connect(masterBus)
    hissSrc.start()

    // 3. Spatially-panned subterranean worm rumble + sub-bass oscillators
    const rumbleSrc = ctx.createBufferSource()
    rumbleSrc.buffer = brownBuffer
    rumbleSrc.loop = true
    rumbleFilter = ctx.createBiquadFilter()
    rumbleFilter.type = 'lowpass'
    rumbleFilter.frequency.value = 95
    rumbleGain = ctx.createGain()
    rumbleGain.gain.value = 0.001

    if (typeof ctx.createStereoPanner === 'function') {
      rumblePanner = ctx.createStereoPanner()
      rumbleSrc.connect(rumbleFilter)
      rumbleFilter.connect(rumbleGain)
      rumbleGain.connect(rumblePanner)
      rumblePanner.connect(masterBus)
    } else {
      rumbleSrc.connect(rumbleFilter)
      rumbleFilter.connect(rumbleGain)
      rumbleGain.connect(masterBus)
    }
    rumbleSrc.start()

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
    subOscGain.connect(rumblePanner ?? masterBus)
    subOsc1.start()
    subOsc2.start()

    // 4. Continuous sand-glide surf loop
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
    slideGain.connect(masterBus)
    slideSrc.start()

    // 5. Sparse reactive procedural score: deep bowed D2 + A2 desert drone
    const droneOsc1 = ctx.createOscillator()
    droneOsc1.type = 'sawtooth'
    droneOsc1.frequency.value = 73.42 // D2
    const droneOsc2 = ctx.createOscillator()
    droneOsc2.type = 'sawtooth'
    droneOsc2.frequency.value = 110.0 // A2 (open desert fifth)
    droneOsc2.detune.value = 4
    const droneOsc3 = ctx.createOscillator()
    droneOsc3.type = 'triangle'
    droneOsc3.frequency.value = 146.83 // D3
    droneOsc3.detune.value = -5

    droneFilter = ctx.createBiquadFilter()
    droneFilter.type = 'lowpass'
    droneFilter.frequency.value = 190
    droneFilter.Q.value = 1.6

    droneGain = ctx.createGain()
    droneGain.gain.value = 0.0001

    droneOsc1.connect(droneFilter)
    droneOsc2.connect(droneFilter)
    droneOsc3.connect(droneFilter)
    droneFilter.connect(droneGain)
    droneGain.connect(masterBus)
    droneOsc1.start()
    droneOsc2.start()
    droneOsc3.start()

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
        masterGain.gain.setTargetAtTime(muted ? 0 : volume, ctx.currentTime, 0.06)
      }
    },

    isMuted() {
      return muted
    },

    setVolume(v) {
      volume = Math.max(0, Math.min(1, v))
      if (volume > 0 && muted) {
        muted = false
      } else if (volume === 0) {
        muted = true
      }
      if (masterGain && ctx) {
        masterGain.gain.setTargetAtTime(muted ? 0 : volume, ctx.currentTime, 0.04)
      }
    },

    getVolume() {
      return volume
    },

    updateContinuous(
      time,
      playerAltitude,
      tremorIntensity,
      breachDrama,
      isSliding,
      wormRelBearingRad,
      haboobIntensity,
      nightFactor,
      monolithProximity,
      isRiding
    ) {
      if (!initialized || !ctx || ctx.state !== 'running') return
      const now = ctx.currentTime

      const altFactor = Math.max(0, Math.min(1, (playerAltitude + 15) / 42))
      const gust =
        0.5 + 0.32 * Math.sin(time * 0.37) + 0.18 * Math.sin(time * 0.93 + 1.4)

      if (windFilter && windGain) {
        windFilter.frequency.setTargetAtTime(
          165 +
            gust * 185 +
            altFactor * 140 +
            breachDrama * 110 +
            haboobIntensity * 290 +
            (isRiding ? 180 : 0),
          now,
          0.12
        )
        windGain.gain.setTargetAtTime(
          0.15 +
            gust * 0.14 +
            altFactor * 0.1 +
            breachDrama * 0.15 +
            haboobIntensity * 0.24 +
            (isRiding ? 0.16 : 0),
          now,
          0.12
        )
      }

      if (hissFilter && hissGain) {
        hissFilter.frequency.setTargetAtTime(
          2800 + gust * 1500 + altFactor * 800 + haboobIntensity * 900,
          now,
          0.12
        )
        hissGain.gain.setTargetAtTime(
          0.035 +
            gust * 0.055 +
            altFactor * 0.045 +
            breachDrama * 0.1 +
            haboobIntensity * 0.14,
          now,
          0.12
        )
      }

      // Spatialized subterranean worm rumble panned smoothly to worm's relative bearing!
      const rumbleAmt = Math.min(1.0, tremorIntensity + breachDrama * 0.55)
      if (rumblePanner) {
        rumblePanner.pan.setTargetAtTime(
          isRiding ? 0 : bearingToPan(wormRelBearingRad),
          now,
          0.08
        )
      }
      if (rumbleFilter && rumbleGain) {
        rumbleFilter.frequency.setTargetAtTime(75 + rumbleAmt * 215, now, 0.1)
        rumbleGain.gain.setTargetAtTime(rumbleAmt * rumbleAmt * 0.62, now, 0.1)
      }
      if (subOscGain && subOsc1 && subOsc2) {
        subOscGain.gain.setTargetAtTime(rumbleAmt * 0.36, now, 0.12)
        subOsc1.frequency.setTargetAtTime(32 + rumbleAmt * 12, now, 0.15)
        subOsc2.frequency.setTargetAtTime(46 + rumbleAmt * 18, now, 0.15)
      }

      if (slideGain) {
        slideGain.gain.setTargetAtTime(isSliding || isRiding ? 0.15 : 0.0001, now, 0.08)
      }

      // Sparse bowed desert drone breathes gently with awe, altitude, night & monolith shrines
      if (droneGain && droneFilter) {
        const breath = 0.55 + 0.45 * Math.sin(time * 0.19)
        const scoreLevel =
          (0.018 +
            altFactor * 0.016 +
            nightFactor * 0.022 +
            monolithProximity * 0.045 +
            (isRiding ? 0.045 : 0)) *
          breath
        droneGain.gain.setTargetAtTime(scoreLevel, now, 0.35)
        droneFilter.frequency.setTargetAtTime(
          165 + monolithProximity * 280 + (isRiding ? 210 : 0) + nightFactor * 70,
          now,
          0.35
        )
      }
    },

    playFootstep(intensity, isSlide, isRock) {
      if (!initialized || !ctx || !masterBus || !pinkBuffer || ctx.state !== 'running') return
      const now = ctx.currentTime
      const src = ctx.createBufferSource()
      src.buffer = pinkBuffer
      const filter = ctx.createBiquadFilter()
      filter.type = 'bandpass'
      filter.frequency.value = isRock
        ? 520 + Math.random() * 240
        : isSlide
          ? 1650
          : 950 + Math.random() * 450
      filter.Q.value = isRock ? 2.4 : 1.1

      const g = ctx.createGain()
      const dur = isSlide ? 0.22 : isRock ? 0.07 : 0.11
      const peak = (isSlide ? 0.07 : isRock ? 0.08 : 0.095) * Math.min(intensity, 1.2)
      g.gain.setValueAtTime(0.001, now)
      g.gain.linearRampToValueAtTime(peak, now + 0.012)
      g.gain.exponentialRampToValueAtTime(0.0008, now + dur)

      src.connect(filter)
      filter.connect(g)
      g.connect(masterBus)
      src.start(now, Math.random() * 2.5, dur + 0.02)
    },

    playWindSailBoost() {
      if (!initialized || !ctx || !masterBus || !pinkBuffer || ctx.state !== 'running') return
      const now = ctx.currentTime
      const src = ctx.createBufferSource()
      src.buffer = pinkBuffer
      const filt = ctx.createBiquadFilter()
      filt.type = 'bandpass'
      filt.frequency.setValueAtTime(650, now)
      filt.frequency.exponentialRampToValueAtTime(2400, now + 0.35)
      filt.frequency.exponentialRampToValueAtTime(900, now + 0.9)
      filt.Q.value = 1.6
      const g = ctx.createGain()
      g.gain.setValueAtTime(0.001, now)
      g.gain.linearRampToValueAtTime(0.24, now + 0.14)
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.95)
      src.connect(filt)
      filt.connect(g)
      g.connect(masterBus)
      src.start(now, Math.random() * 2, 1.0)
    },

    playPumpPlant() {
      if (!initialized || !ctx || !masterBus || ctx.state !== 'running') return
      const now = ctx.currentTime
      const osc = ctx.createOscillator()
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(220, now)
      osc.frequency.exponentialRampToValueAtTime(62, now + 0.16)
      const g = ctx.createGain()
      g.gain.setValueAtTime(0.28, now)
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.22)
      osc.connect(g)
      g.connect(masterBus)
      osc.start(now)
      osc.stop(now + 0.24)
    },

    playPumpThump(distance, relBearingRad) {
      if (!initialized || !ctx || !masterBus || !pinkBuffer || ctx.state !== 'running') return
      const atten = Math.max(0.04, 1.0 / (1.0 + distance * 0.018))
      const now = ctx.currentTime

      const sub = ctx.createOscillator()
      sub.type = 'sine'
      sub.frequency.setValueAtTime(98, now)
      sub.frequency.exponentialRampToValueAtTime(27, now + 0.34)
      const subG = ctx.createGain()
      subG.gain.setValueAtTime(0.65 * atten, now)
      subG.gain.exponentialRampToValueAtTime(0.001, now + 0.48)
      sub.connect(subG)
      connectPanned(subG, relBearingRad)
      sub.start(now)
      sub.stop(now + 0.5)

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
      connectPanned(clangG, relBearingRad)
      clang.start(now, Math.random() * 2, 0.2)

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
        connectPanned(hissG, relBearingRad)
        hiss.start(now + 0.08, Math.random() * 2, 0.36)
      }
    },

    playBreachErupt(distance, relBearingRad, isDistant = false) {
      if (
        !initialized ||
        !ctx ||
        !masterBus ||
        !brownBuffer ||
        !pinkBuffer ||
        ctx.state !== 'running'
      ) {
        return
      }
      const atten = isDistant
        ? Math.max(0.12, Math.min(0.35, 160 / Math.max(distance, 200)))
        : Math.max(0.28, Math.min(1.0, 1.35 / (1.0 + distance * 0.0055)))
      const now = ctx.currentTime

      const burst = ctx.createBufferSource()
      burst.buffer = brownBuffer
      const filt = ctx.createBiquadFilter()
      filt.type = 'lowpass'
      filt.frequency.setValueAtTime(isDistant ? 260 : 480, now)
      filt.frequency.exponentialRampToValueAtTime(95, now + 3.2)
      const g = ctx.createGain()
      g.gain.setValueAtTime(0.01, now)
      g.gain.linearRampToValueAtTime(0.92 * atten, now + 0.18)
      g.gain.exponentialRampToValueAtTime(0.002, now + 3.6)
      burst.connect(filt)
      filt.connect(g)
      connectPanned(g, relBearingRad)
      burst.start(now, 0, 3.7)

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
      roarG.gain.linearRampToValueAtTime(0.4 * atten, now + 0.3)
      roarG.gain.exponentialRampToValueAtTime(0.001, now + 3.1)
      roar.connect(roarFilt)
      roarFilt.connect(roarG)
      connectPanned(roarG, relBearingRad)
      roar.start(now)
      roar.stop(now + 3.2)

      if (!isDistant) {
        const cascade = ctx.createBufferSource()
        cascade.buffer = pinkBuffer
        const casFilt = ctx.createBiquadFilter()
        casFilt.type = 'bandpass'
        casFilt.frequency.value = 1100
        casFilt.Q.value = 0.6
        const casG = ctx.createGain()
        casG.gain.setValueAtTime(0.001, now + 0.2)
        casG.gain.linearRampToValueAtTime(0.36 * atten, now + 0.85)
        casG.gain.exponentialRampToValueAtTime(0.002, now + 4.0)
        cascade.connect(casFilt)
        casFilt.connect(casG)
        connectPanned(casG, relBearingRad)
        cascade.start(now + 0.2, 0, 3.9)

        // Distant harmonic brass swell on colossal breach!
        playBrassSwell([73.42, 110.0, 146.83, 220.0], 0.14 * atten, 1.1, 4.4, relBearingRad)
      }
    },

    playBreachSlam(distance, relBearingRad, isDistant = false) {
      if (!initialized || !ctx || !masterBus || !brownBuffer || ctx.state !== 'running') return
      const atten = isDistant
        ? Math.max(0.1, Math.min(0.3, 150 / Math.max(distance, 220)))
        : Math.max(0.3, Math.min(1.0, 1.4 / (1.0 + distance * 0.005)))
      const now = ctx.currentTime

      const boom = ctx.createOscillator()
      boom.type = 'sine'
      boom.frequency.setValueAtTime(74, now)
      boom.frequency.exponentialRampToValueAtTime(19, now + 1.35)
      const boomG = ctx.createGain()
      boomG.gain.setValueAtTime(0.9 * atten, now)
      boomG.gain.exponentialRampToValueAtTime(0.001, now + 1.85)
      boom.connect(boomG)
      connectPanned(boomG, relBearingRad)
      boom.start(now)
      boom.stop(now + 1.9)

      const wave = ctx.createBufferSource()
      wave.buffer = brownBuffer
      const waveFilt = ctx.createBiquadFilter()
      waveFilt.type = 'lowpass'
      waveFilt.frequency.setValueAtTime(isDistant ? 260 : 620, now)
      waveFilt.frequency.exponentialRampToValueAtTime(90, now + 3.4)
      const waveG = ctx.createGain()
      waveG.gain.setValueAtTime(0.85 * atten, now)
      waveG.gain.exponentialRampToValueAtTime(0.002, now + 3.5)
      wave.connect(waveFilt)
      waveFilt.connect(waveG)
      connectPanned(waveG, relBearingRad)
      wave.start(now, 0, 3.6)
    },

    playHookLatch() {
      if (!initialized || !ctx || !masterBus || !pinkBuffer || ctx.state !== 'running') return
      const now = ctx.currentTime
      // Twin metallic maker-hook clanks + heroic brass swell!
      for (const offset of [0, 0.09]) {
        const osc = ctx.createOscillator()
        osc.type = 'triangle'
        osc.frequency.setValueAtTime(520 - offset * 600, now + offset)
        osc.frequency.exponentialRampToValueAtTime(140, now + offset + 0.14)
        const g = ctx.createGain()
        g.gain.setValueAtTime(0.32, now + offset)
        g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.18)
        osc.connect(g)
        g.connect(masterBus)
        osc.start(now + offset)
        osc.stop(now + offset + 0.2)
      }
      playBrassSwell([110.0, 146.83, 220.0, 293.66], 0.16, 0.55, 3.4, 0)
    },

    playMonolithAwaken() {
      if (!initialized || !ctx || !masterBus || ctx.state !== 'running') return
      const now = ctx.currentTime
      // Luminous desert harmonic bell + monumental brass swell
      const bellFreqs = [293.66, 440.0, 587.33, 659.25] // D4, A4, D5, E5
      bellFreqs.forEach((f, idx) => {
        const osc = ctx!.createOscillator()
        osc.type = 'sine'
        osc.frequency.setValueAtTime(f, now + idx * 0.08)
        const g = ctx!.createGain()
        g.gain.setValueAtTime(0.001, now + idx * 0.08)
        g.gain.linearRampToValueAtTime(0.14, now + idx * 0.08 + 0.06)
        g.gain.exponentialRampToValueAtTime(0.0005, now + idx * 0.08 + 3.8)
        osc.connect(g)
        g.connect(masterBus!)
        osc.start(now + idx * 0.08)
        osc.stop(now + idx * 0.08 + 4.0)
      })
      playBrassSwell([73.42, 110.0, 164.81, 220.0, 293.66], 0.19, 1.0, 5.4, 0)
    },

    playLightningCrack(intensity, relBearingRad) {
      if (!initialized || !ctx || !masterBus || !brownBuffer || !pinkBuffer || ctx.state !== 'running') return
      const now = ctx.currentTime
      // Static crackle transient
      const snap = ctx.createBufferSource()
      snap.buffer = pinkBuffer
      const snapFilt = ctx.createBiquadFilter()
      snapFilt.type = 'highpass'
      snapFilt.frequency.value = 1800
      const snapG = ctx.createGain()
      snapG.gain.setValueAtTime(0.16 * intensity, now)
      snapG.gain.exponentialRampToValueAtTime(0.001, now + 0.14)
      snap.connect(snapFilt)
      snapFilt.connect(snapG)
      connectPanned(snapG, relBearingRad)
      snap.start(now, Math.random() * 2, 0.16)

      // Distant rolling dry-storm thunder
      const thunder = ctx.createBufferSource()
      thunder.buffer = brownBuffer
      const tFilt = ctx.createBiquadFilter()
      tFilt.type = 'lowpass'
      tFilt.frequency.setValueAtTime(210, now + 0.25)
      tFilt.frequency.exponentialRampToValueAtTime(55, now + 2.8)
      const tG = ctx.createGain()
      tG.gain.setValueAtTime(0.001, now + 0.2)
      tG.gain.linearRampToValueAtTime(0.45 * intensity, now + 0.45)
      tG.gain.exponentialRampToValueAtTime(0.002, now + 3.1)
      thunder.connect(tFilt)
      tFilt.connect(tG)
      connectPanned(tG, relBearingRad)
      thunder.start(now + 0.2, 0, 3.0)
    },

    playSwallowImpact() {
      if (!initialized || !ctx || !masterBus || !brownBuffer || ctx.state !== 'running') return
      const now = ctx.currentTime
      const boom = ctx.createOscillator()
      boom.type = 'sine'
      boom.frequency.setValueAtTime(88, now)
      boom.frequency.exponentialRampToValueAtTime(20, now + 0.9)
      const g = ctx.createGain()
      g.gain.setValueAtTime(0.85, now)
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.2)
      boom.connect(g)
      g.connect(masterBus)
      boom.start(now)
      boom.stop(now + 1.25)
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
