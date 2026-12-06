import * as THREE from 'three'
import type { AudioEngine } from '../engine/audio'
import type { Input } from '../engine/input'
import type { Renderer } from '../engine/renderer'
import type { SessionRecord } from '../engine/save'
import { CONFIG } from './config'
import {
  BurstWindow,
  clamp,
  clamp01,
  createStats,
  damp,
  hushVignette,
  makeCalibration,
  mapVoice,
  pitchSpanSemitones,
  targetShare,
  updateStats,
  type Calibration,
  type SessionStats,
  type VoiceFrame,
} from './rules'
import type { Voice } from './voice'
import { World } from './world'

export type GameMode = 'attract' | 'calibrating' | 'playing' | 'paused' | 'hush' | 'finale' | 'results'

export type HudState = {
  section: string
  gates: number
  gatesTotal: number
  jelly: number
  jellyTotal: number
  voice: number
  pitch: number
  hint: string
  pod: string | null
  kelp: { active: boolean; count: number; needed: number; open: boolean }
  keyboard: boolean
  phrases: number
}

export type CalibrationView = { line: string; progress: number; level: number }

export type ResultsView = SessionRecord & { gates: number; phrases: number }

export type GameHooks = {
  hud: (state: HudState) => void
  calibration: (view: CalibrationView) => void
  hush: (value: number) => void
  hushText: (text: string | null) => void
  strain: (on: boolean) => void
  pod: (text: string | null) => void
  results: (result: ResultsView) => void
  mode: (mode: GameMode) => void
}

const UP = new THREE.Vector3(0, 1, 0)

/**
 * One dive: voice in, world out. Fixed-step state changes live here; the UI receives small
 * immutable snapshots through hooks and never reaches into the scene.
 */
export class Game {
  readonly camera: THREE.PerspectiveCamera
  readonly world = new World()
  mode: GameMode = 'attract'
  reducedMotion = false
  calibration: Calibration = makeCalibration(-60, -40, 180)
  stats: SessionStats = createStats()
  s = 10
  height = 0
  private heightTarget = 0
  private loud = 0
  private pitch01 = 0.5
  private bank = 0
  private speed = 3
  private time = 0
  private prevS = 10
  private silent = -2
  private hushDisplay = 0
  private hushPhase = 0
  private podTime = 0
  private podActive = false
  private podFired = [false, false, false, false]
  private pulseTimer = 0
  private prevVoiced = false
  private prevStrong = false
  private kelpDone = false
  private readonly kelpWindow = new BurstWindow()
  private section = 0
  private gateCount = 0
  private jellyCount = 0
  private checkpointS = 0
  private strainTime = 0
  private strainOn = false
  private hint = ''
  private hintUntil = 0
  private keyboardMode = false
  private usingKeyboard = false
  private keyboardSemis = 0
  private attractTime = 0
  private attractPulse = 0
  private pausedFrom: GameMode = 'playing'
  private finaleTime = 0
  private whaleTimer = 0
  private phraseIndex = 0
  private readonly keyRates = [0.5, 0.63, 0.75, 1.0, 0.5]
  private lastKelpCount = -1

  constructor(
    private readonly renderer: Renderer,
    private readonly input: Input,
    private readonly voice: Voice,
    private readonly audio: AudioEngine,
    private readonly hooks: GameHooks,
  ) {
    this.camera = new THREE.PerspectiveCamera(75, 1, 0.1, 900)
    this.camera.position.set(0, 2, 10)
    this.camera.lookAt(0, 2, -20)
    this.startAttract()
  }

  // ─── modes ──────────────────────────────────────────────────────────────

  startAttract(): void {
    this.mode = 'attract'
    this.world.resetRun()
    this.world.setWhalesActive(false)
    this.s = 10
    this.prevS = 10
    this.height = 0
    this.heightTarget = 0
    this.hushDisplay = 0
    this.podActive = false
    this.hooks.mode('attract')
    this.hooks.hush(0)
    this.hooks.hushText(null)
    this.hooks.pod(null)
    this.hooks.strain(false)
    this.audio.stopAmbience()
  }

  startCalibration(): void {
    this.mode = 'calibrating'
    this.calibration = makeCalibration(-60, -40, 180)
    this.attractTime = 0
    this.hushDisplay = 0
    this.hooks.mode('calibrating')
    this.hooks.hush(0)
    this.hooks.hushText(null)
    this.hooks.strain(false)
    this.hooks.calibration({ line: 'find a comfortable distance from the microphone', progress: 0, level: 0 })
  }

  startKeyboard(): void {
    this.calibration = makeCalibration(-60, -40, 180)
    this.keyboardMode = true
    this.startRun()
  }

  startRun(): void {
    this.mode = 'playing'
    this.stats = createStats()
    this.s = 0
    this.prevS = 0
    this.height = 0
    this.heightTarget = 0
    this.loud = 0
    this.pitch01 = 0.5
    this.bank = 0
    this.speed = CONFIG.voice.speedBase
    this.time = 0
    this.silent = -2
    this.hushDisplay = 0
    this.hushPhase = 0
    this.podTime = 0
    this.podActive = false
    this.podFired = [false, false, false, false]
    this.pulseTimer = 0
    this.prevVoiced = false
    this.prevStrong = false
    this.kelpDone = false
    this.kelpWindow.reset()
    this.section = 0
    this.gateCount = 0
    this.jellyCount = 0
    this.checkpointS = 0
    this.strainTime = 0
    this.strainOn = false
    this.keyboardSemis = 0
    this.usingKeyboard = this.keyboardMode
    this.finaleTime = 0
    this.whaleTimer = 0
    this.phraseIndex = 0
    this.lastKelpCount = -1
    this.world.resetRun()
    this.world.setWhalesActive(false)
    this.world.pulses.clear()
    // One sonar greeting reveals the trench, then fades as the first Hush window opens.
    this.world.pulses.emit(this.world.path.pointAt(34), 0.9, 0.5, false, 0)
    this.hint = 'sing — and the trench will answer'
    this.hintUntil = 9
    this.hooks.mode('playing')
    this.hooks.hush(0)
    this.hooks.hushText(null)
    this.hooks.strain(false)
    this.hooks.pod(null)
    this.audio.duck(false)
    void this.audio.startAmbience()
  }

  pause(): void {
    if (this.mode !== 'playing' && this.mode !== 'finale') return
    this.pausedFrom = this.mode
    this.mode = 'paused'
    this.hooks.mode('paused')
    this.audio.duck(false)
  }

  resume(): void {
    if (this.mode !== 'paused') return
    this.mode = this.pausedFrom
    this.hooks.mode(this.mode)
  }

  restart(): void {
    this.startRun()
  }

  toTitle(): void {
    this.startAttract()
  }

  // ─── fixed step ─────────────────────────────────────────────────────────

  step(dt: number): void {
    this.time += dt
    switch (this.mode) {
      case 'attract':
        this.stepAttract(dt)
        break
      case 'calibrating':
        this.stepCalibration(dt)
        break
      case 'playing':
        this.stepPlaying(dt)
        break
      case 'hush':
        this.stepHush(dt)
        break
      case 'finale':
        this.stepFinale(dt)
        break
      default:
        break
    }
  }

  private stepAttract(dt: number): void {
    this.attractTime += dt
    this.s += dt * 2.2
    if (this.s > this.world.path.length * 0.5) {
      this.s = 8
      this.world.resetRun()
    }
    if (this.attractTime - this.attractPulse > 3.4) {
      this.attractPulse = this.attractTime
      const pitch = 0.5 + Math.sin(this.attractTime * 0.23) * 0.25
      this.world.pulses.emit(this.cameraPoint(), 0.55, pitch, false, this.time)
    }
  }

  private stepCalibration(dt: number): void {
    this.calTime += dt
    const sample = this.voice.read()
    this.voice.observe(false)
    let line = 'find a comfortable distance from the microphone'
    if (this.calTime >= 2 && this.calTime < 4) {
      line = 'stay quiet'
      this.noiseSamples.push(sample.db)
      if (this.calTime >= 4 - dt && this.noiseSamples.length) {
        this.provisionalNoise = this.noiseSamples.reduce((a, b) => a + b, 0) / this.noiseSamples.length
      }
    } else if (this.calTime >= 4 && this.calTime < 7) {
      line = 'say ahh in your normal voice'
      const voiced = sample.db > this.provisionalNoise + CONFIG.voice.noiseGate
      if (voiced) this.baseSamples.push(sample.db)
      if (sample.hz > 0) this.basePitches.push(sample.hz)
      this.loudest = Math.max(this.loudest, sample.db)
      this.voice.observe(voiced)
    } else if (this.calTime >= 7) {
      line = 'listen — that is your voice'
      if (this.calTime >= 10) {
        const noiseDb = this.noiseSamples.length ? this.noiseSamples.reduce((a, b) => a + b, 0) / this.noiseSamples.length : -60
        const baseDb = this.baseSamples.length ? this.baseSamples.reduce((a, b) => a + b, 0) / this.baseSamples.length : this.loudest
        const baseHz = medianOf(this.basePitches)
        this.calibration = makeCalibration(noiseDb, baseDb, baseHz)
        this.keyboardMode = false
        this.startRun()
        return
      }
    }
    const level = clamp01((sample.db + 60) / 60)
    this.hooks.calibration({ line, progress: clamp01(this.calTime / 10), level })
  }

  private calTime = 0
  private noiseSamples: number[] = []
  private baseSamples: number[] = []
  private basePitches: number[] = []
  private provisionalNoise = -60
  private loudest = -90

  private stepPlaying(dt: number): void {
    const raw = this.voice.read()
    const space = this.input.held('jump')
    const bend = (this.input.move.y > 0 ? 1 : 0) - (this.input.move.y < 0 ? 1 : 0)
    let frame: VoiceFrame
    if (space || this.keyboardMode) {
      this.usingKeyboard = true
      if (space) this.keyboardSemis = clamp(this.keyboardSemis + bend * 5 * dt, -7, 7)
      const semis = this.keyboardSemis
      frame = {
        db: this.calibration.targetDb,
        hz: this.calibration.baseHz * Math.pow(2, semis / 12),
        voiced: space,
        loud01: space ? 1 : 0,
        semis,
        pitch01: clamp01(semis / CONFIG.voice.pitchRangeSemis + 0.5),
      }
    } else {
      this.usingKeyboard = false
      frame = mapVoice(raw.db, raw.hz, this.calibration)
    }
    this.voice.observe(frame.voiced)

    // Pod calls are loudspeaker events: ignore the microphone while one is audible.
    if (this.podActive) {
      this.podTime += dt
      if (this.podTime >= 4.2) {
        this.podActive = false
        this.hooks.pod(null)
      }
    }
    const effective: VoiceFrame = this.podActive
      ? { ...frame, voiced: false, loud01: 0 }
      : frame
    if (this.podActive) {
      this.silent = 0
    } else if (effective.voiced) {
      this.silent = 0
    } else {
      this.silent += dt
    }

    const loudTarget = effective.voiced ? effective.loud01 : 0
    this.loud = damp(this.loud, loudTarget, CONFIG.voice.loudSmoothing, dt)
    this.speed = this.podActive ? 4 : CONFIG.voice.speedBase + CONFIG.voice.speedRange * this.loud
    this.s = Math.min(this.world.path.length, this.s + this.speed * dt)

    if (effective.voiced) {
      this.heightTarget = clamp(effective.semis / CONFIG.voice.heightSemis, -1, 1) * CONFIG.voice.heightMax
    }
    this.height = damp(this.height, this.heightTarget, CONFIG.voice.heightSmoothing, dt)
    this.pitch01 = damp(this.pitch01, effective.pitch01, CONFIG.voice.pitchSmoothing, dt)
    const curvature = this.world.path.curvatureAt(this.s)
    const targetBank = clamp(-curvature * 3.2, -0.22, 0.22) * (this.reducedMotion ? 0.35 : 1)
    this.bank = damp(this.bank, targetBank, 3, dt)

    this.updatePulses(effective, dt)
    this.updateStats(effective, dt)
    this.updateStrain(raw, effective, dt)
    this.updateGates()
    this.updateJellyfish()
    this.updatePods()
    this.updateKelp(effective)
    this.updateSection()
    this.updateHush(dt, effective)

    if (this.s >= this.world.layout.basinS && this.mode === 'playing') this.startFinale()
    this.updateHint()
    this.emitHud()
    this.prevS = this.s
    this.prevVoiced = effective.voiced
  }

  private updatePulses(frame: VoiceFrame, dt: number): void {
    if (this.podActive) {
      this.pulseTimer = CONFIG.voice.pulseInterval
      return
    }
    if (frame.voiced) {
      if (!this.prevVoiced) this.emitPulse(frame)
      this.pulseTimer += dt
      while (this.pulseTimer >= CONFIG.voice.pulseInterval) {
        this.pulseTimer -= CONFIG.voice.pulseInterval
        this.emitPulse(frame)
      }
    } else {
      this.pulseTimer = CONFIG.voice.pulseInterval
    }
  }

  private emitPulse(frame: VoiceFrame): void {
    const strength = Math.pow(clamp01(frame.loud01), 1.25)
    this.world.pulses.emit(this.cameraPoint(), strength, frame.pitch01, false, this.time)
    this.audio.ping(strength, frame.pitch01)
  }

  private updateStats(frame: VoiceFrame, dt: number): void {
    updateStats(this.stats, frame, this.calibration.targetDb, dt)
  }

  private updateStrain(raw: { db: number }, frame: VoiceFrame, dt: number): void {
    const straining = !this.usingKeyboard && frame.voiced && raw.db > this.calibration.targetDb + CONFIG.voice.strainOffset
    this.strainTime = straining ? this.strainTime + dt : 0
    if (!this.strainOn && this.strainTime > CONFIG.voice.strainSeconds) {
      this.strainOn = true
      this.hooks.strain(true)
    } else if (this.strainOn && this.strainTime === 0) {
      this.strainOn = false
      this.hooks.strain(false)
    }
  }

  private updateGates(): void {
    for (const gate of this.world.gates) {
      if (gate.passed) continue
      if (this.prevS < gate.spec.s && this.s >= gate.spec.s) {
        if (Math.abs(this.height - gate.spec.y) <= CONFIG.gates.radius) {
          gate.passed = true
          this.gateCount += 1
          this.stats.gates += 1
          this.world.flareGate(gate.spec.index)
          this.audio.gate()
          this.world.pulses.emit(gate.position, 0.5, 0.5, false, this.time)
        }
      }
    }
  }

  private updateJellyfish(): void {
    const pulses = this.world.pulses.active(this.time)
    if (pulses.length === 0) return
    for (let i = 0; i < this.world.jelly.length; i += 1) {
      const jelly = this.world.jelly[i]
      if (jelly.woken) continue
      const position = jelly.position
      for (const pulse of pulses) {
        if (pulse.strength < CONFIG.jelly.wakeStrength) continue
        const d = position.distanceTo(pulse.origin)
        if (Math.abs(d - pulse.radius) <= CONFIG.jelly.wakeRadius) {
          this.world.wakeJelly(i)
          this.jellyCount += 1
          this.stats.jellyfish = this.jellyCount
          this.checkpointS = jelly.spec.s
          this.audio.wake()
          this.world.pulses.emit(position, 0.5, 0.55, false, this.time)
          break
        }
      }
    }
  }

  private updatePods(): void {
    for (let i = 0; i < this.world.layout.pods.length; i += 1) {
      const pod = this.world.layout.pods[i]
      if (this.podFired[i] || this.s < pod.at) continue
      this.podFired[i] = true
      this.podActive = true
      this.podTime = 0
      const origin = this.world.path.pointAt(pod.origin).add(new THREE.Vector3(0, 7, 0))
      this.world.pulses.emit(origin, 1, 0.4, true, this.time)
      this.audio.pod()
      this.hooks.pod('a call from ahead')
      this.silent = 0
    }
  }

  private updateKelp(frame: VoiceFrame): void {
    if (this.kelpDone) return
    const strong = frame.voiced && frame.loud01 >= CONFIG.kelp.threshold
    const near = this.s > this.world.layout.kelpS - 80
    if (near && strong && !this.prevStrong) {
      const last = this.kelpWindow.count(this.time)
      if (last === 0 || this.time - this.lastKelpCount > CONFIG.kelp.separation) {
        this.kelpWindow.mark(this.time)
        this.lastKelpCount = this.time
      }
    }
    this.prevStrong = strong
    const count = this.kelpWindow.count(this.time)
    if (count >= CONFIG.kelp.bursts) {
      this.kelpDone = true
      this.world.partKelp()
      this.audio.kelp()
      this.hooks.pod('the kelp remembers your voice')
      this.hint = 'the way is open'
      this.hintUntil = this.time + 4
    }
  }

  private updateSection(): void {
    let section = 0
    for (let i = 0; i < this.world.layout.sections.length; i += 1) {
      if (this.s >= this.world.layout.sections[i].start - 20) section = i + 1
    }
    this.section = section
  }

  private updateHush(dt: number, frame: VoiceFrame): void {
    const target = frame.voiced ? 0 : hushVignette(this.silent)
    this.hushDisplay = damp(this.hushDisplay, target, 4.5, dt)
    this.hooks.hush(this.hushDisplay)
    this.audio.duck(frame.voiced)
    if (this.silent >= CONFIG.hush.full) this.beginHush()
  }

  private beginHush(): void {
    this.mode = 'hush'
    this.hushPhase = 0
    this.hooks.mode('hush')
    this.hooks.hush(1)
    this.hooks.hushText(null)
    this.audio.duck(false)
  }

  private stepHush(dt: number): void {
    this.hushPhase += dt
    if (this.hushPhase > 1.15 && this.hooks) this.hooks.hushText('you drifted. your last light is still here.')
    if (this.hushPhase >= CONFIG.hush.hold) {
      this.s = Math.max(0, this.checkpointS - 6)
      this.prevS = this.s
      this.height = 0
      this.heightTarget = 0
      this.silent = -CONFIG.hush.grace
      this.podActive = false
      this.podTime = 0
      this.mode = 'playing'
      this.hooks.hushText(null)
      this.hooks.mode('playing')
      this.hooks.pod(null)
      this.hint = 'your last light is still here'
      this.hintUntil = this.time + 6
      this.emitHud()
    }
  }

  private startFinale(): void {
    this.mode = 'finale'
    this.finaleTime = 0
    this.whaleTimer = 0
    this.phraseIndex = 0
    this.hushDisplay = 0
    this.hooks.mode('finale')
    this.hooks.hush(0)
    this.hooks.hushText(null)
    this.hooks.pod('the pod is here')
    this.world.setWhalesActive(true)
    this.world.update(this.time, 1 / 60, this.camera.position)
    this.audio.pod()
    this.whaleRound()
  }

  private stepFinale(dt: number): void {
    this.finaleTime += dt
    this.whaleTimer += dt
    if (this.whaleTimer >= 4) {
      this.whaleTimer = 0
      this.whaleRound()
    }
    this.hooks.hush(0)
    this.audio.duck(false)
    if (this.finaleTime >= CONFIG.finale.seconds) this.finishRun()
    else this.emitHud()
  }

  private whaleRound(): void {
    const phrases = this.voice.phrases
    for (let i = 0; i < this.world.whales.length; i += 1) {
      const rate = this.keyRates[i % this.keyRates.length]
      const buffer = phrases.length ? phrases[(this.phraseIndex + i) % phrases.length] : undefined
      this.audio.whalePhrase(buffer, rate, -0.8 + (i / 4) * 1.6, i * 0.38)
      const pos = this.world.whalePosition(i)
      this.world.pulses.emit(pos, 0.9, 0.35, true, this.time + i * 0.35)
    }
    this.phraseIndex += 1
  }

  private finishRun(): void {
    this.mode = 'results'
    this.hooks.mode('results')
    this.hooks.pod(null)
    this.hooks.hush(0)
    this.audio.stopAmbience()
    const record: SessionRecord = {
      date: new Date().toISOString(),
      longestNote: this.stats.longestNote,
      targetTime: this.stats.targetTime,
      targetPct: targetShare(this.stats),
      lowHz: this.stats.pitchMin,
      highHz: this.stats.pitchMax,
      semitones: pitchSpanSemitones(this.stats),
      voicedTime: this.stats.voicedTime,
      jellyfish: this.stats.jellyfish,
    }
    this.hooks.results({ ...record, gates: this.stats.gates, phrases: this.voice.phraseCount })
  }

  private updateHint(): void {
    if (this.hintUntil < this.time) this.hint = ''
    if (this.time < 9) this.hint = this.usingKeyboard ? 'space sings · ↑ ↓ bend the note' : 'sing — and the trench will answer'
  }

  private emitHud(): void {
    const count = this.kelpWindow.count(this.time)
    this.hooks.hud({
      section: this.sectionName(),
      gates: this.gateCount,
      gatesTotal: this.world.gates.length,
      jelly: this.jellyCount,
      jellyTotal: this.world.jelly.length,
      voice: this.loud,
      pitch: this.pitch01,
      hint: this.hint,
      pod: this.podActive ? 'a call from ahead' : null,
      kelp: {
        active: this.s > this.world.layout.kelpS - 80 && !this.kelpDone,
        count,
        needed: CONFIG.kelp.bursts,
        open: this.kelpDone,
      },
      keyboard: this.usingKeyboard,
      phrases: this.voice.phraseCount,
    })
  }

  private sectionName(): string {
    if (this.mode === 'finale') return 'the pod'
    if (this.s > this.world.layout.kelpS + 30) return 'the basin'
    if (this.section === 0) return 'the trench'
    const section = this.world.layout.sections[this.section - 1]
    if (this.s > section.end + 20 && this.s < (this.world.layout.sections[this.section]?.start ?? Infinity) - 20) return 'open water'
    return section.name
  }

  // ─── render ─────────────────────────────────────────────────────────────

  render(_alpha: number, frameSeconds: number): void {
    const time = this.time
    this.camera.up.set(0, 1, 0)
    if (this.mode === 'attract' || this.mode === 'calibrating') {
      const point = this.world.path.pointAt(this.s)
      const look = this.world.path.pointAt(this.s + 26)
      this.camera.position.copy(point).add(new THREE.Vector3(0, 2.6 + Math.sin(this.attractTime * 0.18) * 0.5, 0))
      this.camera.lookAt(look.x, look.y + 2.4, look.z)
    } else if (this.mode === 'finale' || (this.mode === 'results' && this.finaleTime > 0)) {
      const basin = this.world.basin
      const a = this.finaleTime * (this.reducedMotion ? 0.025 : 0.055) + 0.4
      this.camera.position.set(basin.x + Math.cos(a) * 13, basin.y + 2.2 + Math.sin(this.time * 0.3) * 1.2, basin.z + Math.sin(a) * 13)
      this.camera.lookAt(
        basin.x + Math.cos(a + 1.4) * 48,
        basin.y + 3 + Math.sin(this.time * 0.17) * 2,
        basin.z + Math.sin(a + 1.4) * 48,
      )
    } else {
      const point = this.world.path.pointAt(this.s)
      const look = this.world.path.pointAt(this.s + 18)
      const bob = this.reducedMotion ? 0 : Math.sin(this.time * 0.9) * 0.12 * clamp01(this.speed / 10)
      this.camera.position.copy(point).add(new THREE.Vector3(0, this.height + bob, 0))
      this.camera.lookAt(look.x, look.y + this.height + 0.8, look.z)
      this.camera.rotateZ(this.bank)
    }
    this.world.update(time, frameSeconds, this.camera.position)
    this.renderer.render(this.world.scene, this.camera)
  }

  // ─── helpers ────────────────────────────────────────────────────────────

  private cameraPoint(): THREE.Vector3 {
    return this.world.path.pointAt(this.s).add(new THREE.Vector3(0, this.height, 0))
  }

  get checkpoint(): number {
    return this.checkpointS
  }

  get phraseCount(): number {
    return this.voice.phraseCount
  }

  get silentFor(): number {
    return this.silent
  }

  /** Debug-only helpers used by the smoke test; they do not change normal play. */
  debugPlace(s: number): void {
    this.s = clamp(s, 0, this.world.path.length)
    this.prevS = this.s
  }

  debugHush(): void {
    if (this.mode !== 'playing') return
    // A pod call deliberately holds the Hush open; the test needs a clean silence window.
    this.podActive = false
    this.podTime = 0
    this.hooks.pod(null)
    this.silent = CONFIG.hush.full
  }

  debugFinish(): void {
    if (this.mode === 'playing') {
      this.s = this.world.layout.finaleS
      this.startFinale()
    }
    if (this.mode === 'finale') this.finaleTime = CONFIG.finale.seconds - 0.1
  }
}

function medianOf(values: number[]): number {
  if (values.length === 0) return -1
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}

void UP
