import { CONFIG } from './config'

/**
 * Octave-safe autocorrelation pitch detector, exactly as specified in the brief. The shortest
 * lag within 95% of the best correlation wins, which avoids choosing a sub-octave. Returns -1
 * when the buffer is too quiet or not periodic enough.
 */
export function detectPitch(buf: Float32Array, sampleRate: number): number {
  let rms = 0
  for (let i = 0; i < buf.length; i += 1) rms += buf[i] * buf[i]
  if (Math.sqrt(rms / buf.length) < 0.01) return -1
  const minLag = Math.floor(sampleRate / 600)
  const maxLag = Math.floor(sampleRate / 70)
  const n = buf.length - maxLag
  const corr = new Float32Array(maxLag + 1)
  let best = 0
  for (let lag = minLag; lag <= maxLag; lag += 1) {
    let c = 0
    let e1 = 0
    let e2 = 0
    for (let i = 0; i < n; i += 1) {
      c += buf[i] * buf[i + lag]
      e1 += buf[i] * buf[i]
      e2 += buf[i + lag] * buf[i + lag]
    }
    corr[lag] = c / (Math.sqrt(e1 * e2) + 1e-9)
    if (corr[lag] > best) best = corr[lag]
  }
  if (best < 0.8) return -1
  for (let lag = minLag; lag <= maxLag; lag += 1) {
    if (corr[lag] >= best * 0.95) return sampleRate / lag
  }
  return -1
}

export function median(values: number[]): number {
  if (values.length === 0) return -1
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}

/** A rolling mono sample window that can hand back exact ranges for phrase extraction. */
class SampleRing {
  private readonly data: Float32Array
  private writeIndex = 0
  written = 0

  constructor(private readonly capacity: number) {
    this.data = new Float32Array(capacity)
  }

  push(chunk: Float32Array): void {
    for (let i = 0; i < chunk.length; i += 1) {
      this.data[this.writeIndex] = chunk[i]
      this.writeIndex = (this.writeIndex + 1) % this.capacity
      this.written += 1
    }
  }

  read(start: number, end: number): Float32Array {
    const from = Math.max(this.written - this.capacity, start)
    const to = Math.min(this.written, end)
    const length = Math.max(0, to - from)
    const out = new Float32Array(length)
    for (let i = 0; i < length; i += 1) {
      const abs = from + i
      const idx = ((abs % this.capacity) + this.capacity) % this.capacity
      out[i] = this.data[idx]
    }
    return out
  }
}

type Phrase = { buffer: AudioBuffer; seconds: number }

/**
 * Keeps the player's longest voiced phrases as in-memory AudioBuffers. Nothing is uploaded and
 * nothing touches localStorage or disk; the six buffers vanish when the tab closes.
 */
export class PhraseRecorder {
  private readonly ring: SampleRing
  private readonly phrases: Phrase[] = []
  private active = false
  private startAbs = 0
  private lastVoicedAbs = 0
  private node?: AudioNode
  private mute?: GainNode
  private processor?: ScriptProcessorNode
  private workletNode?: AudioWorkletNode
  private listeners = new Set<(count: number) => void>()

  constructor(
    private readonly ctx: AudioContext,
    private readonly source: MediaStreamAudioSourceNode,
  ) {
    this.ring = new SampleRing(Math.ceil(ctx.sampleRate * 20))
  }

  async connect(): Promise<void> {
    try {
      if (this.ctx.audioWorklet) {
        const code = `
          class HushTap extends AudioWorkletProcessor {
            constructor() {
              super()
              this.chunks = []
              this.length = 0
            }
            process(inputs) {
              const channel = inputs[0] && inputs[0][0]
              if (channel) {
                this.chunks.push(new Float32Array(channel))
                this.length += channel.length
                if (this.length >= 1024) {
                  const out = new Float32Array(this.length)
                  let offset = 0
                  for (const chunk of this.chunks) { out.set(chunk, offset); offset += chunk.length }
                  this.port.postMessage(out, [out.buffer])
                  this.chunks = []
                  this.length = 0
                }
              }
              return true
            }
          }
          registerProcessor('hush-tap', HushTap)
        `
        const url = URL.createObjectURL(new Blob([code], { type: 'application/javascript' }))
        await this.ctx.audioWorklet.addModule(url)
        URL.revokeObjectURL(url)
        const node = new AudioWorkletNode(this.ctx, 'hush-tap', {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [1],
        })
        node.port.onmessage = event => this.ring.push(event.data as Float32Array)
        this.source.connect(node)
        this.mute = this.ctx.createGain()
        this.mute.gain.value = 0
        node.connect(this.mute)
        this.mute.connect(this.ctx.destination)
        this.workletNode = node
        this.node = node
        return
      }
    } catch (error) {
      console.warn('[thehush] AudioWorklet unavailable, falling back to ScriptProcessor', error)
    }
    const processor = this.ctx.createScriptProcessor(1024, 1, 1)
    processor.onaudioprocess = event => {
      const channel = event.inputBuffer.getChannelData(0)
      this.ring.push(new Float32Array(channel))
    }
    this.source.connect(processor)
    this.mute = this.ctx.createGain()
    this.mute.gain.value = 0
    processor.connect(this.mute)
    this.mute.connect(this.ctx.destination)
    this.processor = processor
    this.node = processor
  }

  observe(voiced: boolean): void {
    const sr = this.ctx.sampleRate
    if (voiced) {
      if (!this.active) {
        this.active = true
        this.startAbs = Math.max(0, this.ring.written - Math.floor(CONFIG.recorder.preRoll * sr))
      }
      this.lastVoicedAbs = this.ring.written
      return
    }
    if (!this.active) return
    if (this.ring.written - this.lastVoicedAbs < CONFIG.recorder.postRoll * sr) return
    this.active = false
    const endAbs = Math.min(this.ring.written, this.lastVoicedAbs + Math.floor(CONFIG.recorder.postRoll * sr))
    const raw = this.ring.read(this.startAbs, endAbs)
    const trimmed = trimSilence(raw)
    if (trimmed.length < CONFIG.recorder.minPhrase * sr) return
    const buffer = this.ctx.createBuffer(1, trimmed.length, sr)
    buffer.copyToChannel(new Float32Array(trimmed), 0)
    this.phrases.push({ buffer, seconds: trimmed.length / sr })
    this.phrases.sort((a, b) => b.seconds - a.seconds)
    if (this.phrases.length > CONFIG.recorder.maxPhrases) this.phrases.length = CONFIG.recorder.maxPhrases
    console.info(`[thehush] phrase kept: ${(trimmed.length / sr).toFixed(2)} s (${this.phrases.length} in memory)`)
    for (const listener of this.listeners) listener(this.phrases.length)
  }

  onPhrase(fn: (count: number) => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  get buffers(): AudioBuffer[] {
    return this.phrases.map(p => p.buffer)
  }

  get count(): number {
    return this.phrases.length
  }

  disconnect(): void {
    try {
      this.source.disconnect(this.node!)
      this.node?.disconnect()
      this.mute?.disconnect()
      if (this.processor) this.processor.onaudioprocess = null
    } catch {
      // already disconnected
    }
    void this.workletNode
  }
}

/** Trim near-silence from both ends so the pod sings only the voiced part. */
function trimSilence(samples: Float32Array): Float32Array {
  let peak = 0
  for (let i = 0; i < samples.length; i += 1) peak = Math.max(peak, Math.abs(samples[i]))
  const threshold = Math.max(0.004, peak * 0.08)
  let start = 0
  while (start < samples.length && Math.abs(samples[start]) < threshold) start += 1
  let end = samples.length - 1
  while (end > start && Math.abs(samples[end]) < threshold) end -= 1
  const pad = 64
  start = Math.max(0, start - pad)
  end = Math.min(samples.length - 1, end + pad)
  return samples.slice(start, end + 1)
}

/**
 * Microphone source and analysis. The stream feeds an AnalyserNode and the phrase recorder but
 * is never connected to the speakers, so the game cannot hear itself.
 */
export class Voice {
  readonly ctx: AudioContext
  private stream?: MediaStream
  private analyser?: AnalyserNode
  private source?: MediaStreamAudioSourceNode
  private data = new Float32Array(2048)
  private pitchHistory: number[] = []
  private pitchTick = 0
  private cachedPitch = -1
  private recorder?: PhraseRecorder
  private errorText = ''
  db = -90
  hz = -1

  constructor(ctx: AudioContext) {
    this.ctx = ctx
  }

  get ready(): boolean {
    return !!this.analyser
  }

  get error(): string {
    return this.errorText
  }

  get phraseCount(): number {
    return this.recorder?.count ?? 0
  }

  get phrases(): AudioBuffer[] {
    return this.recorder?.buffers ?? []
  }

  onPhrase(fn: (count: number) => void): () => void {
    return this.recorder?.onPhrase(fn) ?? (() => undefined)
  }

  async start(): Promise<void> {
    if (this.analyser) return
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser has no microphone API.')
    // AGC must be off or loudness cannot be measured; echo cancellation keeps speakers out.
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false },
    })
    this.stream = stream
    this.source = this.ctx.createMediaStreamSource(stream)
    this.analyser = this.ctx.createAnalyser()
    this.analyser.fftSize = 2048
    this.analyser.smoothingTimeConstant = 0
    this.source.connect(this.analyser)
    this.recorder = new PhraseRecorder(this.ctx, this.source)
    await this.recorder.connect()
  }

  /** Sample the current frame. Pitch runs at ~30 Hz and is median-filtered over five valid reads. */
  read(): { db: number; hz: number } {
    if (!this.analyser) return { db: -90, hz: -1 }
    this.analyser.getFloatTimeDomainData(this.data)
    let rms = 0
    for (let i = 0; i < this.data.length; i += 1) rms += this.data[i] * this.data[i]
    this.db = 20 * Math.log10(Math.sqrt(rms / this.data.length) + 1e-9)
    this.pitchTick = (this.pitchTick + 1) % 2
    if (this.pitchTick === 0) {
      const hz = detectPitch(this.data, this.ctx.sampleRate)
      if (hz > 0) {
        this.pitchHistory.push(hz)
        if (this.pitchHistory.length > 5) this.pitchHistory.shift()
        this.cachedPitch = median(this.pitchHistory)
      }
    }
    this.hz = this.cachedPitch
    return { db: this.db, hz: this.cachedPitch }
  }

  observe(voiced: boolean): void {
    this.recorder?.observe(voiced)
  }

  stop(): void {
    this.recorder?.disconnect()
    this.source?.disconnect()
    this.stream?.getTracks().forEach(track => track.stop())
    this.analyser = undefined
    this.source = undefined
    this.stream = undefined
  }
}
