/**
 * All sound is synthesized locally: a low, slow abyssal bed plus compact sonar/landing/jump cues.
 * Nothing is recorded, uploaded or fetched except an optional hosted ambience loop configured by
 * VITE_MIRELO_BED_URL (see docs/MIRELO.md).
 */
type Bus = 'bed' | 'sfx'

export class AudioEngine {
  readonly ctx: AudioContext
  private readonly master: GainNode
  private readonly compressor: DynamicsCompressorNode
  private readonly bed: GainNode
  private readonly sfx: GainNode
  private readonly reverb: ConvolverNode
  private readonly wet: GainNode
  private droneStarted = false
  private creakTimer = 0
  private noise: AudioBuffer
  private bedVolume = 0.62
  private sfxVolume = 0.78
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
    this.bed.connect(this.master)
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

  async startAmbience(): Promise<void> {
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
    filter.frequency.value = 150
    filter.Q.value = 0.8
    filter.connect(this.bed)
    const frequencies: Array<[number, OscillatorType, number]> = [
      [41.2, 'sine', 0.22],
      [55, 'triangle', 0.11],
      [82.4, 'sine', 0.05],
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
      lfoGain.gain.value = 0.022
      lfo.connect(lfoGain)
      lfoGain.connect(gain.gain)
      lfo.start()
    }
    const swell = this.ctx.createOscillator()
    const swellGain = this.ctx.createGain()
    swell.frequency.value = 0.035
    swellGain.gain.value = 38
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
    }, 11000 + Math.random() * 9000)
  }

  private creak(): void {
    const t = this.ctx.currentTime
    const src = this.ctx.createBufferSource()
    src.buffer = this.noise
    const filter = this.ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.frequency.setValueAtTime(240 + Math.random() * 180, t)
    filter.frequency.exponentialRampToValueAtTime(80, t + 0.8)
    filter.Q.value = 6
    const gain = this.ctx.createGain()
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.exponentialRampToValueAtTime(0.045, t + 0.12)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.1)
    src.connect(filter)
    filter.connect(gain)
    gain.connect(this.bed)
    src.start(t)
    src.stop(t + 1.2)
  }

  /** The sonar ping: a clean high sweep with a long wet tail. */
  ping(strength: number, tone: number): void {
    if (this.ctx.state !== 'running' || this.muted) return
    const t = this.ctx.currentTime
    const pan = this.ctx.createStereoPanner()
    pan.pan.value = (tone - 0.5) * 0.7
    pan.connect(this.sfx)
    const send = this.ctx.createGain()
    send.gain.value = 0.7
    pan.connect(send)
    send.connect(this.reverb)
    const freq = 880 + 480 * tone
    for (const [mult, vol] of [[1, 0.16], [1.5, 0.045], [2.01, 0.025]] as Array<[number, number]>) {
      const osc = this.ctx.createOscillator()
      const gain = this.ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(freq * mult, t)
      osc.frequency.exponentialRampToValueAtTime(Math.max(90, freq * mult * 0.55), t + 0.7)
      gain.gain.setValueAtTime(0.0001, t)
      gain.gain.exponentialRampToValueAtTime(vol * (0.4 + strength * 0.6), t + 0.012)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.8)
      osc.connect(gain)
      gain.connect(pan)
      osc.start(t)
      osc.stop(t + 0.85)
    }
  }

  jump(): void {
    if (this.ctx.state !== 'running' || this.muted) return
    const t = this.ctx.currentTime
    const osc = this.ctx.createOscillator()
    const gain = this.ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(210, t)
    osc.frequency.exponentialRampToValueAtTime(90, t + 0.18)
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.exponentialRampToValueAtTime(0.06, t + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.22)
    osc.connect(gain)
    gain.connect(this.sfx)
    osc.start(t)
    osc.stop(t + 0.24)
  }

  land(strength: number): void {
    if (this.ctx.state !== 'running' || this.muted) return
    const t = this.ctx.currentTime
    const src = this.ctx.createBufferSource()
    src.buffer = this.noise
    const filter = this.ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.setValueAtTime(420, t)
    filter.frequency.exponentialRampToValueAtTime(110, t + 0.25)
    const gain = this.ctx.createGain()
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.exponentialRampToValueAtTime(0.07 * (0.4 + strength), t + 0.012)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.3)
    src.connect(filter)
    filter.connect(gain)
    gain.connect(this.sfx)
    src.start(t)
    src.stop(t + 0.32)
  }

  splash(): void {
    if (this.ctx.state !== 'running' || this.muted) return
    const t = this.ctx.currentTime
    const src = this.ctx.createBufferSource()
    src.buffer = this.noise
    const filter = this.ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.Q.value = 1.4
    filter.frequency.setValueAtTime(900, t)
    filter.frequency.exponentialRampToValueAtTime(90, t + 1.8)
    const gain = this.ctx.createGain()
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.exponentialRampToValueAtTime(0.09, t + 0.08)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 2)
    src.connect(filter)
    filter.connect(gain)
    gain.connect(this.sfx)
    gain.connect(this.reverb)
    src.start(t)
    src.stop(t + 2.1)
  }

  recharge(): void {
    this.chime([523.3, 784], 0.04, 1.1)
  }

  collect(): void {
    this.chime([659.3, 987.8, 1318.5], 0.06, 1.4)
  }

  wake(): void {
    this.chime([392, 587.3, 784, 1174.7], 0.11, 2.2)
  }

  resonance(): void {
    this.chime([440, 659.3, 880], 0.07, 1.3)
  }

  goal(): void {
    this.chime([523.3, 784, 1046.5, 1568], 0.16, 3.4)
  }

  private chime(notes: number[], spacing: number, decay: number): void {
    if (this.ctx.state !== 'running' || this.muted) return
    const t = this.ctx.currentTime
    notes.forEach((freq, i) => {
      const osc = this.ctx.createOscillator()
      const gain = this.ctx.createGain()
      osc.type = 'triangle'
      osc.frequency.value = freq
      gain.gain.setValueAtTime(0.0001, t + i * spacing)
      gain.gain.exponentialRampToValueAtTime(0.045, t + i * spacing + 0.03)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + i * spacing + decay)
      osc.connect(gain)
      gain.connect(this.sfx)
      gain.connect(this.reverb)
      osc.start(t + i * spacing)
      osc.stop(t + i * spacing + decay + 0.1)
    })
  }

  ui(): void {
    if (this.ctx.state !== 'running' || this.muted) return
    const t = this.ctx.currentTime
    const osc = this.ctx.createOscillator()
    const gain = this.ctx.createGain()
    osc.type = 'sine'
    osc.frequency.value = 620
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

  get level(): number { return this.master.gain.value }
  get bus(): Bus { return 'bed' }
}
