/**
 * Pure gameplay rules: calibration mapping, the Hush envelope, session statistics, strong-burst
 * detection and the sheet-music level layout. No Three.js and no DOM, so all of it is unit tested.
 */
import { CONFIG } from './config'

export type Calibration = {
  noiseDb: number
  baseDb: number
  baseHz: number
  targetDb: number
}

export type VoiceFrame = {
  db: number
  hz: number
  voiced: boolean
  /** 0 = at the noise gate, 1 = at target loudness. Never above 1: shouting is not rewarded. */
  loud01: number
  /** Semitones relative to the calibrated note. */
  semis: number
  /** 0..1, 0.5 = calibrated note, used for pitch colour. */
  pitch01: number
}

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))
export const clamp01 = (v: number): number => clamp(v, 0, 1)
export const smoothstep = (a: number, b: number, x: number): number => {
  if (a === b) return x < a ? 0 : 1
  const t = clamp01((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
export const damp = (current: number, target: number, lambda: number, dt: number): number =>
  current + (target - current) * (1 - Math.exp(-lambda * dt))

/** Build a stable calibration. A too-quiet "ahh" is raised to a usable 18 dB above noise. */
export function makeCalibration(noiseDb: number, baseDb: number, baseHz: number): Calibration {
  const noise = Number.isFinite(noiseDb) ? noiseDb : -60
  let base = Number.isFinite(baseDb) ? baseDb : noise + 24
  if (base < noise + CONFIG.voice.noiseGate + 4) base = noise + 18
  const hz = Number.isFinite(baseHz) && baseHz > 40 && baseHz < 1000 ? baseHz : 180
  return { noiseDb: noise, baseDb: base, baseHz: hz, targetDb: base + CONFIG.voice.targetOffset }
}

/**
 * The exact mapping from the brief:
 *   voiced  = db > noiseDb + 8
 *   loud01  = clamp((db - gate) / (target - gate), 0, 1)
 *   semis   = 12 * log2(hz / baseHz)
 *   pitch01 = clamp(semis / 14 + 0.5, 0, 1)
 */
export function mapVoice(db: number, hz: number, cal: Calibration): VoiceFrame {
  const gate = cal.noiseDb + CONFIG.voice.noiseGate
  const target = Math.max(cal.targetDb, gate + 1)
  const voiced = Number.isFinite(db) && db > gate
  const loud01 = clamp01((db - gate) / (target - gate))
  const validHz = Number.isFinite(hz) && hz > 40 && hz < 1000
  const semis = validHz ? 12 * Math.log2(hz / cal.baseHz) : 0
  const pitch01 = clamp01(semis / CONFIG.voice.pitchRangeSemis + 0.5)
  return { db, hz: validHz ? hz : 0, voiced, loud01, semis, pitch01 }
}

/** 0 until 2.5 s of silence, then a slow smoothstep to fully closed at 9 s. */
export function hushVignette(silence: number): number {
  return smoothstep(CONFIG.hush.start, CONFIG.hush.full, silence)
}

export type SessionStats = {
  longestNote: number
  currentNote: number
  voicedTime: number
  targetTime: number
  pitchMin: number
  pitchMax: number
  jellyfish: number
  gates: number
}

export function createStats(): SessionStats {
  return { longestNote: 0, currentNote: 0, voicedTime: 0, targetTime: 0, pitchMin: 0, pitchMax: 0, jellyfish: 0, gates: 0 }
}

/** Advance session metrics. `targetDb` is the calibrated target, never above it for pulse strength. */
export function updateStats(stats: SessionStats, frame: VoiceFrame, targetDb: number, dt: number): SessionStats {
  if (!frame.voiced) {
    stats.currentNote = 0
    return stats
  }
  stats.voicedTime += dt
  stats.currentNote += dt
  stats.longestNote = Math.max(stats.longestNote, stats.currentNote)
  if (frame.db >= targetDb) stats.targetTime += dt
  if (frame.hz > 0) {
    stats.pitchMin = stats.pitchMin > 0 ? Math.min(stats.pitchMin, frame.hz) : frame.hz
    stats.pitchMax = stats.pitchMax > 0 ? Math.max(stats.pitchMax, frame.hz) : frame.hz
  }
  return stats
}

export function targetShare(stats: SessionStats): number {
  return stats.voicedTime > 0 ? clamp01(stats.targetTime / stats.voicedTime) * 100 : 0
}

export function pitchSpanSemitones(stats: SessionStats): number {
  if (stats.pitchMin <= 0 || stats.pitchMax <= 0 || stats.pitchMax <= stats.pitchMin) return 0
  return 12 * Math.log2(stats.pitchMax / stats.pitchMin)
}

/** Counts separate strong voiced bursts inside a rolling window. */
export class BurstWindow {
  private times: number[] = []
  constructor(
    private readonly windowSeconds = CONFIG.kelp.window,
    private readonly max = CONFIG.kelp.bursts,
  ) {}

  mark(time: number): void {
    this.prune(time)
    this.times.push(time)
  }

  prune(time: number): void {
    this.times = this.times.filter(t => time - t <= this.windowSeconds)
  }

  count(time: number): number {
    this.prune(time)
    return this.times.length
  }

  get needed(): number {
    return this.max
  }

  reset(): void {
    this.times = []
  }
}

export type GateSpec = {
  index: number
  section: number
  /** Distance along the path in metres. */
  s: number
  /** Height relative to the path centre, in metres. */
  y: number
}

export type JellySpec = { index: number; s: number; lateral: number; y: number }

export type SectionSpec = {
  index: number
  name: string
  /** Start of the exercise (first gate / kelp). */
  start: number
  end: number
  gateStart: number
  gateEnd: number
}

export type LevelLayout = {
  length: number
  gates: GateSpec[]
  jelly: JellySpec[]
  sections: SectionSpec[]
  /** Pod-call trigger distance and the point its amber wave starts from. */
  pods: Array<{ at: number; origin: number; section: number }>
  skeleton: { start: number; end: number }
  kelpS: number
  basinS: number
  finaleS: number
  pathEnd: number
}

/**
 * The level is sheet music. Section 1 is eight level gates 17 m apart (1 s at full speed);
 * section 2 rises -8 m to +8 m; section 3 falls +8 m to -8 m; section 4 is the kelp wall.
 * Sections are separated by 136 m of open water, exactly 8 s at 17 m/s.
 */
export function buildLayout(length: number): LevelLayout {
  const scale = length / CONFIG.route.designLength
  const S = (v: number) => v * scale
  const open = 8 * 17 // 136 m of open water at full speed
  const s1 = 90
  const s2 = s1 + 7 * 17 + open
  const s3 = s2 + 7 * 15 + open
  const s4 = s3 + 7 * 15 + open
  const kelp = s4 + 33
  const gates: GateSpec[] = []
  const addSection = (section: number, start: number, step: number, height: (i: number) => number) => {
    for (let i = 0; i < CONFIG.gates.perSection; i += 1) {
      gates.push({ index: gates.length, section, s: S(start + i * step), y: height(i) })
    }
  }
  addSection(1, s1, 17, () => 0)
  addSection(2, s2, 15, i => -8 + (16 * i) / (CONFIG.gates.perSection - 1))
  addSection(3, s3, 15, i => 8 - (16 * i) / (CONFIG.gates.perSection - 1))

  const jelly: JellySpec[] = []
  for (let i = 0; i < CONFIG.jelly.count; i += 1) {
    jelly.push({
      index: i,
      s: S(24 + (i * 1000) / (CONFIG.jelly.count - 1)),
      lateral: (i % 2 === 0 ? -1 : 1) * (7 + ((i * 37) % 9)),
      y: ((i * 53) % 15) - 6,
    })
  }

  const sectionOf = (i: number, start: number, end: number, name: string): SectionSpec => ({
    index: i,
    name,
    start: S(start),
    end: S(end),
    gateStart: S(start),
    gateEnd: S(end),
  })

  return {
    length,
    gates,
    jelly,
    sections: [
      sectionOf(1, s1, s1 + 7 * 17, 'long hold'),
      sectionOf(2, s2, s2 + 7 * 15, 'glide up'),
      sectionOf(3, s3, s3 + 7 * 15, 'glide down'),
      sectionOf(4, kelp - 20, kelp + 30, 'the kelp wall'),
    ],
    pods: [
      { at: S(s1 - 80), origin: S(s1), section: 1 },
      { at: S(s2 - 100), origin: S(s2), section: 2 },
      { at: S(s3 - 100), origin: S(s3), section: 3 },
      { at: S(s4 - 100), origin: S(kelp), section: 4 },
    ],
    skeleton: { start: S(235), end: S(335) },
    kelpS: S(kelp),
    basinS: S(960),
    finaleS: S(1080),
    pathEnd: length,
  }
}
