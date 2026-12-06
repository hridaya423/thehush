/**
 * Third-person orbit camera. Mouse look takes priority; if the player moves without touching
 * the mouse for a moment, the camera quietly settles behind their direction of travel so the
 * game is fully playable with keyboard only.
 */
import * as THREE from 'three'
import { CONFIG } from './config'
import { clamp, damp } from './rules'
import type { PlayerBody } from './player'

export class FollowCamera {
  readonly camera: THREE.PerspectiveCamera
  yaw = 0
  pitch = CONFIG.camera.pitch
  distance = CONFIG.camera.distance
  private manualFor = 0
  private currentTarget = new THREE.Vector3()
  private ahead = new THREE.Vector3()
  private desired = new THREE.Vector3()
  private initialized = false

  constructor(aspect = 1) {
    this.camera = new THREE.PerspectiveCamera(CONFIG.camera.fov, aspect, 0.08, 700)
    this.camera.position.set(0, 4, 8)
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect
    this.camera.updateProjectionMatrix()
  }

  addLook(dx: number, dy: number): void {
    const s = 0.0024 * CONFIG.camera.sensitivity
    this.yaw -= dx * s
    this.pitch = clamp(this.pitch + dy * s, CONFIG.camera.minPitch, CONFIG.camera.maxPitch)
    if (Math.abs(dx) + Math.abs(dy) > 0.5) this.manualFor = 0
  }

  /** Q/R keyboard orbit for pointer-lock-free keyboard play. */
  rotate(dx: number, dy: number): void {
    this.yaw -= dx
    this.pitch = clamp(this.pitch + dy, CONFIG.camera.minPitch, CONFIG.camera.maxPitch)
    this.manualFor = 0
  }

  snap(body: PlayerBody): void {
    this.ahead.set(0, 0, 0)
    this.currentTarget.copy(body.position).add(new THREE.Vector3(0, 1.1, 0))
    this.place(this.currentTarget, 0, true)
    this.initialized = true
  }

  update(dt: number, body: PlayerBody): void {
    this.manualFor += dt
    const speed = Math.hypot(body.velocity.x, body.velocity.z)
    if (this.manualFor > CONFIG.camera.alignDelay && speed > 1.2) {
      const targetYaw = Math.atan2(-body.velocity.x, -body.velocity.z)
      let diff = targetYaw - this.yaw
      while (diff > Math.PI) diff -= Math.PI * 2
      while (diff < -Math.PI) diff += Math.PI * 2
      this.yaw += diff * (1 - Math.exp(-CONFIG.camera.align * dt))
    }
    // Lead the diver slightly so jumps and landings are already in frame instead of arriving late.
    const leadX = clamp(body.velocity.x * 0.22, -2.4, 2.4)
    const leadZ = clamp(body.velocity.z * 0.22, -2.4, 2.4)
    const leadY = clamp(body.velocity.y * 0.055, -0.7, 1.1)
    this.ahead.x = damp(this.ahead.x, leadX, 3.4, dt)
    this.ahead.y = damp(this.ahead.y, leadY, 4.2, dt)
    this.ahead.z = damp(this.ahead.z, leadZ, 3.4, dt)
    const target = body.position.clone().add(this.ahead).add(new THREE.Vector3(0, 1.08, 0))
    if (!this.initialized) {
      this.snap(body)
      return
    }
    this.currentTarget.x = damp(this.currentTarget.x, target.x, CONFIG.camera.follow, dt)
    this.currentTarget.y = damp(this.currentTarget.y, target.y, CONFIG.camera.follow * 0.8, dt)
    this.currentTarget.z = damp(this.currentTarget.z, target.z, CONFIG.camera.follow, dt)
    this.place(this.currentTarget, dt, false)
  }

  private place(target: THREE.Vector3, dt: number, instant: boolean): void {
    const cos = Math.cos(this.pitch)
    const offset = new THREE.Vector3(
      Math.sin(this.yaw) * cos * this.distance,
      Math.sin(this.pitch) * this.distance + CONFIG.camera.height,
      Math.cos(this.yaw) * cos * this.distance,
    )
    this.desired.copy(target).add(offset)
    if (instant) this.camera.position.copy(this.desired)
    else {
      const k = 1 - Math.exp(-12 * dt)
      this.camera.position.lerp(this.desired, k)
    }
    this.camera.lookAt(target.x, target.y + 0.1, target.z)
  }
}
