/**
 * THE HUSH — a sonar platformer. The diver has real weight, real jumps and a tiny lamp. Space
 * leaps and emits a pulse; pulses paint the platform edges. Three pulses, recharging while you
 * stand still, refunded by landings and checkpoints. Falling is never fatal: the dark returns you
 * to the last jellyfish. No microphone, no rails, no fail screen.
 */
import * as THREE from 'three'
import type { AudioEngine } from '../engine/audio'
import type { Input } from '../engine/input'
import type { Renderer } from '../engine/renderer'
import type { RunRecord } from '../engine/save'
import { CONFIG } from './config'
import { buildLevel, type PlatformSpec } from './level'
import { FollowCamera } from './camera'
import { PlayerBody, createDiverMesh, type DiverMesh } from './player'
import { PulseField } from './pulses'
import { World } from './world'
import { addCharges, clamp01, formatTime, spendCharge, tickRecharge, type ChargeState } from './rules'

export type GameMode = 'attract' | 'playing' | 'paused' | 'hush' | 'results'

const TUTORIAL_HINTS = [
  'wasd. the shelves are closer than they look.',
  'press e. a pulse finds the edges.',
  'space leaps. hold for height.',
  'stand still to recharge.',
]

export type HudState = {
  section: string
  platforms: number
  platformsTotal: number
  checkpoints: number
  checkpointsTotal: number
  echoes: number
  echoesTotal: number
  flow: number
  flowNeed: number
  charges: number
  maxCharges: number
  recharge: number
  depth: number
  time: number
  hint: string
  tutorial: number
  keyboard: boolean
}

export type ResultsView = RunRecord & {
  platformsTotal: number
  checkpointsTotal: number
  echoesTotal: number
  bestTimeMs: number | null
}

export type GameHooks = {
  hud: (state: HudState) => void
  hush: (value: number) => void
  hushText: (text: string | null) => void
  toast: (text: string | null) => void
  results: (result: ResultsView) => void
  mode: (mode: GameMode) => void
}

export class Game {
  readonly scene = new THREE.Scene()
  readonly level = buildLevel()
  readonly pulse = new PulseField()
  readonly world: World
  readonly follow: FollowCamera
  readonly body = new PlayerBody()
  readonly diver: DiverMesh
  readonly aabbs = this.level.platforms.map(p => ({ x: p.x, y: p.y, z: p.z, w: p.w, d: p.d, h: p.h }))
  mode: GameMode = 'attract'
  reducedMotion = false
  charges: ChargeState = { charges: CONFIG.sonar.maxCharges, recharge: 0 }
  runTime = 0
  pings = 0
  falls = 0
  checkpointIndex = 0
  checkpointId = 0
  maxPlatform = 0
  echoes = 0
  flow = 0
  jumps = 0
  /** The first descent teaches by doing; later runs skip the lesson. */
  showTutorial = true
  tutorialStep = 4
  private tutorialTravel = 0
  private readonly tutorialOrigin = new THREE.Vector3()
  private elapsed = 0
  private attractTime = 0
  private attractPulse = 0
  private pingCooldown = 0
  private hint = ''
  private hintUntil = 0
  private toastUntil = 0
  private hushTime = 0
  private hushFrom = new THREE.Vector3()
  private pausedFrom: GameMode = 'playing'
  private hudTimer = 0
  private sectionIndex = -1
  private startedAt = Date.now()
  private completed = false

  constructor(
    private readonly renderer: Renderer,
    private readonly input: Input,
    private readonly audio: AudioEngine,
    private readonly hooks: GameHooks,
  ) {
    this.world = new World(this.scene, this.level, this.pulse)
    this.follow = new FollowCamera(1)
    this.diver = createDiverMesh(this.scene)
    this.scene.add(new THREE.HemisphereLight(0x1b3442, 0x000000, 0.14))
    this.scene.add(new THREE.AmbientLight(0x08151c, 0.26))
    const rim = new THREE.DirectionalLight(0x9cc7d6, 0.16)
    rim.position.set(-4, 10, 6)
    this.scene.add(rim)
    this.startAttract()
  }

  // ─── modes ──────────────────────────────────────────────────────────────

  startAttract(): void {
    this.mode = 'attract'
    this.attractTime = 0
    this.attractPulse = 0
    this.pulse.clear()
    this.world.reset()
    this.body.reset(this.spawnAt(this.level.startId))
    this.diver.group.visible = false
    this.follow.yaw = 0
    this.follow.pitch = 0.24
    this.follow.snap(this.body)
    this.hooks.mode('attract')
    this.hooks.hush(0)
    this.hooks.hushText(null)
    this.hooks.toast(null)
    this.audio.stopAmbience()
  }

  startRun(): void {
    this.mode = 'playing'
    this.runTime = 0
    this.pings = 0
    this.falls = 0
    this.checkpointIndex = 0
    this.checkpointId = 0
    this.maxPlatform = 0
    this.echoes = 0
    this.flow = 0
    this.jumps = 0
    this.charges = { charges: CONFIG.sonar.maxCharges, recharge: 0 }
    this.pingCooldown = 0
    this.tutorialStep = this.showTutorial ? 0 : 4
    this.tutorialTravel = 0
    this.hint = this.showTutorial ? TUTORIAL_HINTS[0] : 'e: pulse. space: leap (hold for height).'
    this.hintUntil = this.elapsed + 12
    this.toastUntil = 0
    this.hushTime = 0
    this.sectionIndex = -1
    this.completed = false
    this.startedAt = Date.now()
    this.input.consume('jump')
    this.input.consume('scan')
    this.input.takeLook()
    this.pulse.clear()
    this.world.reset()
    this.body.reset(this.spawnAt(this.level.startId))
    this.body.grounded = true
    this.tutorialOrigin.copy(this.body.position)
    // A free opening echo teaches the language without spending one of the three carried pings.
    this.pulse.emit(this.body.position.clone().add(new THREE.Vector3(0, 1, 0)), 0.8, 0.4, this.elapsed)
    this.diver.group.visible = true
    this.follow.snap(this.body)
    this.audio.startAmbience()
    this.hooks.mode('playing')
    this.hooks.hush(0)
    this.hooks.hushText(null)
    this.hooks.toast(this.showTutorial ? 'a free pulse. press e to answer the dark.' : 'the water is listening')
    this.toastUntil = this.elapsed + 2.4
    this.emitHud(true)
    this.world.setActiveCheckpoint(0, true)
  }

  pause(): void {
    if (this.mode !== 'playing') return
    this.pulse.clear()
    this.pausedFrom = this.mode
    this.mode = 'paused'
    this.input.unlockPointer()
    this.hooks.mode('paused')
  }

  resume(): void {
    if (this.mode !== 'paused') return
    this.input.consume('jump')
    this.input.consume('scan')
    this.mode = this.pausedFrom
    this.input.lockPointer()
    this.hooks.mode(this.mode)
  }

  restart(): void { this.startRun() }

  toTitle(): void { this.startAttract() }

  // ─── fixed step ─────────────────────────────────────────────────────────

  step(dt: number): void {
    this.elapsed += dt
    this.pulse.update(this.elapsed)
    this.pingCooldown = Math.max(0, this.pingCooldown - dt)
    switch (this.mode) {
      case 'attract': this.stepAttract(dt); break
      case 'playing': this.stepPlaying(dt); break
      case 'hush': this.stepHush(dt); break
      case 'paused': break
      case 'results': this.stepResults(dt); break
    }
    if (this.mode === 'attract') {
      this.world.update(dt, this.elapsed, this.follow.camera.position)
    } else {
      this.world.update(dt, this.elapsed, this.body.position)
    }
    if (this.toastUntil > 0 && this.elapsed > this.toastUntil) {
      this.toastUntil = 0
      this.hooks.toast(null)
    }
  }

  private stepAttract(dt: number): void {
    this.attractTime += dt
    const a = this.attractTime * 0.12
    const radius = 12
    const camera = this.follow.camera
    camera.position.set(Math.sin(a) * radius, 4.2 + Math.sin(a * 1.7) * 0.7, Math.cos(a) * radius)
    camera.lookAt(0, 1.4, -2)
    if (this.attractTime - this.attractPulse > 3.4) {
      this.attractPulse = this.attractTime
      this.pulse.emit(new THREE.Vector3(0, 1.5, -2), 0.9, 0.35, this.elapsed)
    }
  }

  private stepPlaying(dt: number): void {
    this.runTime += dt
    const look = this.input.takeLook()
    this.follow.addLook(look.x, look.y)
    const forward = this.input.move.y
    const right = this.input.move.x
    const move = PlayerBody.moveFromInput(forward, right, this.follow.yaw)
    const jumpPressed = this.input.consume('jump')
    const scan = this.input.consume('scan')
    const moveInput = {
      x: move.x,
      z: move.z,
      jumpPressed,
      jumpHeld: this.input.held('jump'),
      run: this.input.held('sprint'),
    }
    if (scan) this.tryPing(false)

    const events = this.body.update(dt, moveInput, this.aabbs)
    if (events.jumped) {
      this.jumps += 1
      this.audio.jump()
    }
    if (events.landed) {
      this.audio.land(events.hardLanding ? 1 : 0.55)
      // Resonance is for discovering new shelves, not for hopping in place on the same one.
      // Three in a row returns a pulse; falling breaks the chain.
      const landedOn = this.platformUnderfoot()
      if (landedOn && landedOn.id > this.maxPlatform) {
        this.flow += 1
        if (this.flow >= CONFIG.sonar.chainNeed) {
          this.flow = 0
          if (this.charges.charges < CONFIG.sonar.maxCharges) addCharges(this.charges, CONFIG.sonar.chainBonus)
          this.audio.resonance()
          this.showToast('resonance. the water returns a pulse.')
          this.emitHud(true)
        }
      }
    }
    const speed = Math.hypot(this.body.velocity.x, this.body.velocity.z)
    if (tickRecharge(this.charges, this.body.grounded, speed, dt)) {
      this.audio.recharge()
      this.showToast('one pulse returned')
      if (this.tutorialStep === 3) this.advanceTutorial(4)
    }
    if (this.tutorialStep === 0) {
      this.tutorialTravel = Math.max(this.tutorialTravel, this.body.position.distanceTo(this.tutorialOrigin))
      if (this.tutorialTravel > 2.6) this.advanceTutorial(1)
    } else if (this.tutorialStep === 1 && this.pings > 0) {
      this.advanceTutorial(2)
    } else if (this.tutorialStep === 2 && this.jumps > 0) {
      this.advanceTutorial(3)
    }

    this.updatePlatformProgress()
    this.updateCheckpoints()
    this.updateEchoes()
    this.updateSection()
    this.updateGoal()

    if (this.body.position.y < this.level.killY && this.mode === 'playing') this.beginHush()
    this.follow.update(dt, this.body)
    this.diver.update(dt, this.body)
    this.hudTimer += dt
    if (this.hudTimer > 0.08) { this.hudTimer = 0; this.emitHud() }
  }

  private stepHush(dt: number): void {
    this.hushTime += dt
    this.diver.update(dt, this.body)
    this.body.velocity.y = Math.max(-2, this.body.velocity.y - 2 * dt)
    this.body.position.y += this.body.velocity.y * dt
    this.follow.update(dt, this.body)
    if (this.hushTime > 1.25) this.respawn()
  }

  private stepResults(dt: number): void {
    this.diver.update(dt, this.body)
    this.follow.update(dt, this.body)
  }

  // ─── sonar ──────────────────────────────────────────────────────────────

  tryPing(force: boolean): boolean {
    if (!force && this.pingCooldown > 0) return false
    if (!force && !spendCharge(this.charges)) {
      this.showToast('empty. stand still — the water gives one back')
      this.audio.ui()
      return false
    }
    this.pingCooldown = CONFIG.sonar.cooldown
    const origin = this.body.position.clone().add(new THREE.Vector3(0, 1.0, 0))
    this.pulse.emit(origin, 1, 0.45, this.elapsed)
    this.world.spawnBurst(this.body.position)
    this.audio.ping(1, 0.55)
    this.pings += 1
    this.hint = 'the pulse draws the edges. the rest is memory.'
    this.hintUntil = this.elapsed + 10
    this.emitHud(true)
    return true
  }

  // ─── world events ───────────────────────────────────────────────────────

  private updatePlatformProgress(): void {
    const p = this.platformUnderfoot()
    if (p && p.id > this.maxPlatform) this.maxPlatform = p.id
  }

  private platformUnderfoot(): PlatformSpec | null {
    if (!this.body.grounded) return null
    for (const p of this.level.platforms) {
      if (Math.abs(this.body.position.x - p.x) <= p.w / 2 + 0.4 &&
          Math.abs(this.body.position.z - p.z) <= p.d / 2 + 0.4 &&
          Math.abs(this.body.position.y - p.y) < 0.12) return p
    }
    return null
  }

  private updateCheckpoints(): void {
    for (const p of this.level.platforms) {
      if (p.checkpoint === null || p.checkpoint <= this.checkpointIndex) continue
      const dx = this.body.position.x - p.x
      const dz = this.body.position.z - p.z
      if (Math.hypot(dx, dz) > Math.max(p.w, p.d) / 2 + 0.8) continue
      if (Math.abs(this.body.position.y - p.y) > 2.2) continue
      this.checkpointIndex = p.checkpoint
      this.checkpointId = p.id
      this.charges = { charges: CONFIG.sonar.maxCharges, recharge: 0 }
      this.world.setActiveCheckpoint(p.checkpoint, true)
      this.audio.wake()
      this.showToast('checkpoint. the jellyfish fills your lungs.')
      this.emitHud(true)
    }
  }

  private updateEchoes(): void {
    for (const echo of this.level.echoes) {
      if (this.world.echoes.find(e => e.id === echo.id)?.collected) continue
      const dx = this.body.position.x - echo.x
      const dy = this.body.position.y + 0.8 - echo.y
      const dz = this.body.position.z - echo.z
      if (Math.hypot(dx, dy, dz) > CONFIG.sonar.echoRadius + 0.4) continue
      this.echoes += 1
      this.world.setEchoCollected(echo.id)
      addCharges(this.charges, 1)
      this.audio.collect()
      this.showToast('an echo. +1 pulse.')
      this.emitHud(true)
    }
  }

  private updateSection(): void {
    const p = this.platformUnderfoot()
    const section = p ? p.section : this.sectionIndex
    if (section !== this.sectionIndex && section >= 0) {
      this.sectionIndex = section
      if (this.mode === 'playing') this.showToast(this.level.sections[section])
    }
  }

  private updateGoal(): void {
    const goal = this.level.platforms[this.level.goalId]
    const dx = this.body.position.x - goal.x
    const dz = this.body.position.z - goal.z
    if (Math.hypot(dx, dz) < Math.max(goal.w, goal.d) / 2 + 0.6 &&
        this.body.position.y > goal.y - 0.4 && this.body.position.y < goal.y + 2.5) {
      this.finishRun()
    }
  }

  private beginHush(): void {
    this.mode = 'hush'
    this.hushTime = 0
    this.falls += 1
    this.flow = 0
    this.hushFrom.copy(this.body.position)
    this.audio.splash()
    this.input.unlockPointer()
    this.hooks.mode('hush')
    this.hooks.hush(1)
    this.hooks.hushText('you slipped. the dark returns you.')
    this.showToast(null)
  }

  private respawn(): void {
    const checkpoint = this.level.platforms[this.checkpointId]
    this.input.consume('jump')
    this.input.consume('scan')
    this.body.reset(this.spawnAt(checkpoint.id))
    this.body.grounded = true
    this.follow.snap(this.body)
    this.pulse.clear()
    this.charges = { charges: CONFIG.sonar.maxCharges, recharge: 0 }
    this.flow = 0
    this.hushTime = 0
    this.mode = 'playing'
    this.world.setActiveCheckpoint(this.checkpointIndex, false)
    this.world.spawnBurst(this.body.position)
    this.pulse.emit(this.body.position.clone().add(new THREE.Vector3(0, 1, 0)), 0.7, 0.4, this.elapsed)
    this.hooks.mode('playing')
    this.hooks.hush(0)
    this.hooks.hushText(null)
    this.showToast('the dark returns you to the last light')
    this.emitHud(true)
    this.input.lockPointer()
  }

  private finishRun(): void {
    if (this.mode !== 'playing') return
    this.mode = 'results'
    this.completed = true
    this.body.velocity.set(0, 0, 0)
    this.input.unlockPointer()
    this.world.flashGoal()
    this.audio.goal()
    const result = this.result()
    this.hooks.results(result)
    this.hooks.mode('results')
    this.emitHud(true)
  }

  private result(): ResultsView {
    return {
      date: Date.now(),
      timeMs: Math.round(this.runTime * 1000),
      platforms: Math.min(this.maxPlatform + 1, this.level.platforms.length),
      platformsTotal: this.level.platforms.length,
      checkpoints: this.checkpointIndex + 1,
      checkpointsTotal: this.level.checkpointIds.length,
      echoes: this.echoes,
      echoesTotal: this.level.echoes.length,
      pings: this.pings,
      falls: this.falls,
      completed: this.completed,
      bestTimeMs: null,
    }
  }

  private spawnAt(id: number): THREE.Vector3 {
    const p = this.level.platforms[Math.max(0, Math.min(this.level.platforms.length - 1, id))]
    return new THREE.Vector3(p.x, p.y + 0.02, p.z)
  }

  private showToast(text: string | null): void {
    this.hooks.toast(text)
    this.toastUntil = text ? this.elapsed + 2.6 : 0
  }

  private advanceTutorial(step: number): void {
    this.tutorialStep = step
    if (step < 4) {
      this.hint = TUTORIAL_HINTS[step]
      this.hintUntil = this.elapsed + 12
    } else {
      this.hint = 'the dark is open. follow the pulse.'
      this.hintUntil = this.elapsed + 6
    }
    this.emitHud(true)
  }

  private currentHint(): string {
    if (this.charges.charges <= 0) return 'empty. stand still — the water gives one back.'
    if (this.tutorialStep < 4) return TUTORIAL_HINTS[this.tutorialStep]
    if (this.elapsed < this.hintUntil) return this.hint
    if (this.checkpointIndex > 0) return 'follow the edges. the jellyfish will catch you.'
    return 'e: pulse. space: leap (hold). shift: run.'
  }

  emitHud(force = false): void {
    if (!force && this.mode === 'paused') return
    const p = this.platformUnderfoot()
    this.hooks.hud({
      section: this.level.sections[Math.max(0, this.sectionIndex)],
      platforms: Math.min(this.maxPlatform + 1, this.level.platforms.length),
      platformsTotal: this.level.platforms.length,
      checkpoints: this.checkpointIndex + 1,
      checkpointsTotal: this.level.checkpointIds.length,
      echoes: this.echoes,
      echoesTotal: this.level.echoes.length,
      flow: this.flow,
      flowNeed: CONFIG.sonar.chainNeed,
      charges: this.charges.charges,
      maxCharges: CONFIG.sonar.maxCharges,
      recharge: clamp01(this.charges.recharge / CONFIG.sonar.rechargeSeconds),
      depth: Math.max(0, -this.body.position.y),
      time: this.runTime,
      hint: this.currentHint(),
      tutorial: this.tutorialStep < 4 ? this.tutorialStep + 1 : 0,
      keyboard: this.input.method === 'keyboard',
    })
    void p
  }

  render(_alpha: number, _frameSeconds: number): void {
    this.renderer.render(this.scene, this.follow.camera)
  }

  // ─── read-only/test helpers ─────────────────────────────────────────────

  get playerPosition(): THREE.Vector3 { return this.body.position }
  get startedAtMs(): number { return this.startedAt }
  get timeLabel(): string { return formatTime(this.runTime) }

  debugTeleport(id: number): void {
    this.body.reset(this.spawnAt(id))
    this.body.grounded = true
    this.follow.snap(this.body)
    this.maxPlatform = Math.max(this.maxPlatform, id)
    this.emitHud(true)
  }

  debugPing(): void { this.tryPing(true) }
  debugFinish(): void { this.finishRun() }
  debugFall(): void { this.beginHush() }
}
