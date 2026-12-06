/**
 * The HUSH sound world. Everything is synthesized locally, mixed quietly beneath the player's
 * voice (the bed ducks 12 dB whenever they speak) and fed through a gentle limiter so peaks stay
 * below the brief's -18 dB ceiling. No audio file leaves or enters the device.
 *
 * Mirelo: set VITE_MIRELO_BED_URL to a hosted ambience loop and it will replace the procedural
 * drone through the same quiet bed bus. See docs/MIRELO.md.
 */
type Bus = 'bed' | 'sfx'

export class AudioEngine {
  readonly ctx: AudioContext
  private readonly master: GainNode
  private readonly compressor: DynamicsCompressorNode
  private readonly bed: GainNode
  private readonly sfx: GainNode
  private readonly duckGain: GainNode
  private readonly reverb: ConvolverNode
  private readonly wet: GainNode
  private droneStarted = false
  private creakTimer = 0
  private noise: AudioBuffer
  private bedVolume = 0.7
  private sfxVolume = 0.8
  private muted = false
  private bedLoop?: AudioBufferSourceNode

  constructor() {
    this.ctx = new AudioContext()
    this.master = this.ctx.createGain()
    this.master.gain.value = 0.9
    this.compressor = this.ctx.createDynamicsCompressor()
    this.compressor.threshold.value = -18
    this.compressor.knee.value = 12
    this.compressor.ratio.value = 4
    this.compressor.attack.value = 0.008
    this.compressor.release.value = 0.3
    this.master.connect(this.compressor)
    this.compressor.connect(this.ctx.destination)

    this.bed = this.ctx.createGain()
    this.sfx = this.ctx.createGain()
    this.duckGain = this.ctx.createGain()
    this.bed.connect(this.duckGain)
    this.duckGain.connect(this.master)
    this.sfx.connect(this.master)
    this.setVolumes(this.bedVolume, this.sfxVolume, false)

    this.reverb = this.ctx.createConvolver()
    this.reverb.buffer = this.makeImpulse(3.2)
    this.wet = this.ctx.createGain()
    this.wet.gain.value = 0.32
    this.reverb.connect(this.wet)
    this.wet.connect(this.master)

    this.noise = this.makeNoise(2)
  }

  unlock(): void {
    if (this.ctx.state === 'suspended') void this.ctx.resume()
  }

  setVolumes(bed: number, sfx: number, muted: boolean): void {
    this.bedVolume = bed
    this.sfxVolume = sfx
    this.muted = muted
    const t = this.ctx.currentTime
    this.bed.gain.setTargetAtTime(muted ? 0 : bed * 0.12, t, 0.08)
    this.sfx.gain.setTargetAtTime(muted ? 0 : sfx * 0.5, t, 0.08)
  }

  /** Duck the ambience by 12 dB while the player is voiced. */
  duck(voiced: boolean): void {
    this.duckGain.gain.setTargetAtTime(voiced ? 0.25 : 1, this.ctx.currentTime, 0.12)
  }

  async startAmbience(): Promise<void> {
    // stopAmbience fades the bus to zero for the title; every new dive brings it back.
    this.bed.gain.setTargetAtTime(this.muted ? 0 : this.bedVolume * 0.12, this.ctx.currentTime, 0.4)
    const url = import.meta.env.VITE_MIRELO_BED_URL as string | undefined
    if (url && !this.bedLoop) {
      try {
        const response = await fetch(url)
        const buffer = await this.ctx.decodeAudioData(await response.arrayBuffer())
        const source = this.ctx.createBufferSource()
        source.buffer = buffer
        source.loop = true
        const gain = this.ctx.createGain()
        gain.gain.value = 0.55
        source.connect(gain)
        gain.connect(this.bed)
        source.start()
        this.bedLoop = source
        return
      } catch (error) {
        console.warn('[thehush] Mirelo bed unavailable, using the procedural drone', error)
      }
    }
    if (this.droneStarted) return
    this.droneStarted = true
    const filter = this.ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = 170
    filter.Q.value = 0.8
    filter.connect(this.bed)
    const frequencies: Array<[number, OscillatorType, number]> = [
      [41.2, 'sine', 0.22],
      [55, 'triangle', 0.11],
      [82.4, 'sine', 0.06],
    ]
    for (const [freq, type, amp] of frequencies) {
      const osc = this.ctx.createOscillator()
      const gain = this.ctx.createGain()
      osc.type = type
      osc.frequency.value = freq
      osc.detune.value = (Math.random() - 0.5) * 8
      gain.gain.value = amp
      osc.connect(gain)
      gain.connect(filter)
      osc.start()
      const lfo = this.ctx.createOscillator()
      const lfoGain = this.ctx.createGain()
      lfo.frequency.value = 0.04 + Math.random() * 0.03
      lfoGain.gain.value = 0.025
      lfo.connect(lfoGain)
      lfoGain.connect(gain.gain)
      lfo.start()
    }
    const swell = this.ctx.createOscillator()
    const swellGain = this.ctx.createGain()
    swell.frequency.value = 0.035
    swellGain.gain.value = 45
    swell.connect(swellGain)
    swellGain.connect(filter.frequency)
    swell.start()
    this.scheduleCreak()
  }

  stopAmbience(): void {
    const t = this.ctx.currentTime
    this.bed.gain.setTargetAtTime(0, t, 1.2)
    this.bedLoop?.stop(t + 6)
    this.bedLoop = undefined
    this.droneStarted = false
  }

  private scheduleCreak(): void {
    window.clearTimeout(this.creakTimer)
    this.creakTimer = window.setTimeout(() => {
      if (!this.droneStarted) return
      this.creak()
      this.scheduleCreak()
    }, 9000 + Math.random() * 8000)
  }

  private creak(): void {
    const t = this.ctx.currentTime
    const src = this.ctx.createBufferSource()
    src.buffer = this.noise
    const filter = this.ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.frequency.setValueAtTime(260 + Math.random() * 200, t)
    filter.frequency.exponentialRampToValueAtTime(90, t + 0.8)
    filter.Q.value = 6
    const gain = this.ctx.createGain()
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.exponentialRampToValueAtTime(0.05, t + 0.12)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.1)
    src.connect(filter)
    filter.connect(gain)
    gain.connect(this.bed)
    src.start(t)
    src.stop(t + 1.2)
  }

  /** A sonar ping from the player's lips: quiet, pitched by the note, panned by pitch. */
  ping(strength: number, pitch01: number): void {
    if (this.ctx.state !== 'running' || this.muted) return
    const t = this.ctx.currentTime
    const pan = this.ctx.createStereoPanner()
    pan.pan.value = (pitch01 - 0.5) * 0.9
    pan.connect(this.sfx)
    const send = this.ctx.createGain()
    send.gain.value = 0.6
    pan.connect(send)
    send.connect(this.reverb)
    const freq = 520 + 820 * pitch01
    for (const [mult, vol] of [[1, 0.16], [1.5, 0.05], [2.02, 0.03]] as Array<[number, number]>) {
      const osc = this.ctx.createOscillator()
      const gain = this.ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(freq * mult, t)
      osc.frequency.exponentialRampToValueAtTime(Math.max(80, freq * mult * 0.82), t + 0.7)
      gain.gain.setValueAtTime(0.0001, t)
      gain.gain.exponentialRampToValueAtTime(vol * (0.35 + strength * 0.65), t + 0.012)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.8)
      osc.connect(gain)
      gain.connect(pan)
      osc.start(t)
      osc.stop(t + 0.85)
    }
  }

  gate(): void {
    const t = this.ctx.currentTime
    const notes = [784, 1174.7, 1568]
    notes.forEach((freq, i) => {
      const osc = this.ctx.createOscillator()
      const gain = this.ctx.createGain()
      osc.type = 'sine'
      osc.frequency.value = freq
      gain.gain.setValueAtTime(0.0001, t + i * 0.07)
      gain.gain.exponentialRampToValueAtTime(0.06, t + i * 0.07 + 0.015)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.07 + 0.9)
      osc.connect(gain)
      gain.connect(this.sfx)
      gain.connect(this.reverb)
      osc.start(t + i * 0.07)
      osc.stop(t + i * 0.07 + 1)
    })
  }

  wake(): void {
    const t = this.ctx.currentTime
    const notes = [392, 587.3, 784, 1174.7]
    notes.forEach((freq, i) => {
      const osc = this.ctx.createOscillator()
      const gain = this.ctx.createGain()
      osc.type = 'triangle'
      osc.frequency.value = freq
      gain.gain.setValueAtTime(0.0001, t + i * 0.12)
      gain.gain.exponentialRampToValueAtTime(0.05, t + i * 0.12 + 0.03)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.12 + 2.2)
      osc.connect(gain)
      gain.connect(this.sfx)
      gain.connect(this.reverb)
      osc.start(t + i * 0.12)
      osc.stop(t + i * 0.12 + 2.3)
    })
  }

  kelp(): void {
    const t = this.ctx.currentTime
    const src = this.ctx.createBufferSource()
    src.buffer = this.noise
    const filter = this.ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.Q.value = 1.2
    filter.frequency.setValueAtTime(180, t)
    filter.frequency.exponentialRampToValueAtTime(1300, t + 2.2)
    const gain = this.ctx.createGain()
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.exponentialRampToValueAtTime(0.08, t + 0.8)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 3)
    src.connect(filter)
    filter.connect(gain)
    gain.connect(this.sfx)
    gain.connect(this.reverb)
    src.start(t)
    src.stop(t + 3.1)
  }

  /** A distant pod call: a slow low moan that travels from ahead. */
  pod(): void {
    const t = this.ctx.currentTime
    const filter = this.ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = 420
    filter.connect(this.sfx)
    const send = this.ctx.createGain()
    send.gain.value = 0.7
    filter.connect(send)
    send.connect(this.reverb)
    for (const [freq, vol] of [[98, 0.12], [146.8, 0.05], [196, 0.025]] as Array<[number, number]>) {
      const osc = this.ctx.createOscillator()
      const gain = this.ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(freq * 1.08, t)
      osc.frequency.exponentialRampToValueAtTime(freq * 0.82, t + 3.8)
      gain.gain.setValueAtTime(0.0001, t)
      gain.gain.exponentialRampToValueAtTime(vol, t + 0.9)
      gain.gain.setValueAtTime(vol, t + 2.4)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 4.4)
      osc.connect(gain)
      gain.connect(filter)
      osc.start(t)
      osc.stop(t + 4.5)
    }
  }

  /** Sing one recorded phrase through a whale-sized lowpass and a wide stereo field. */
  whalePhrase(buffer: AudioBuffer | undefined, rate: number, pan: number, when = 0): void {
    const t = this.ctx.currentTime + when
    const panner = this.ctx.createStereoPanner()
    panner.pan.value = Math.max(-1, Math.min(1, pan))
    const filter = this.ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = 780
    filter.Q.value = 0.7
    const gain = this.ctx.createGain()
    gain.gain.value = 0.16
    filter.connect(gain)
    gain.connect(panner)
    panner.connect(this.sfx)
    const send = this.ctx.createGain()
    send.gain.value = 0.8
    panner.connect(send)
    send.connect(this.reverb)
    if (buffer) {
      const src = this.ctx.createBufferSource()
      src.buffer = buffer
      src.playbackRate.value = rate
      src.connect(filter)
      src.start(t)
    } else {
      const osc = this.ctx.createOscillator()
      const env = this.ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(140 * rate, t)
      osc.frequency.exponentialRampToValueAtTime(90 * rate, t + 2.2)
      env.gain.setValueAtTime(0.0001, t)
      env.gain.exponentialRampToValueAtTime(0.12, t + 0.25)
      env.gain.exponentialRampToValueAtTime(0.0001, t + 2.8)
      osc.connect(env)
      env.connect(filter)
      osc.start(t)
      osc.stop(t + 2.9)
    }
  }

  ui(): void {
    if (this.ctx.state !== 'running' || this.muted) return
    const t = this.ctx.currentTime
    const osc = this.ctx.createOscillator()
    const gain = this.ctx.createGain()
    osc.type = 'sine'
    osc.frequency.value = 720
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.exponentialRampToValueAtTime(0.018, t + 0.008)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.09)
    osc.connect(gain)
    gain.connect(this.sfx)
    osc.start(t)
    osc.stop(t + 0.1)
  }

  private makeImpulse(seconds: number): AudioBuffer {
    const rate = this.ctx.sampleRate
    const length = Math.floor(rate * seconds)
    const buffer = this.ctx.createBuffer(2, length, rate)
    for (let channel = 0; channel < 2; channel += 1) {
      const data = buffer.getChannelData(channel)
      for (let i = 0; i < length; i += 1) {
        const decay = Math.pow(1 - i / length, 3.2)
        data[i] = (Math.random() * 2 - 1) * decay * 0.6
      }
    }
    return buffer
  }

  private makeNoise(seconds: number): AudioBuffer {
    const rate = this.ctx.sampleRate
    const buffer = this.ctx.createBuffer(1, Math.floor(rate * seconds), rate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1
    return buffer
  }

  get level(): number {
    return this.master.gain.value
  }

  get bus(): Bus {
    return 'bed'
  }
}
