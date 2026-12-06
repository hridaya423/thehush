/**
 * A real platformer body: acceleration, friction, gravity, coyote time, jump buffering and
 * axis-separated collision against the platform slabs. Positions are at the diver's feet so
 * level heights are easy to read.
 */
import * as THREE from 'three'
import { CONFIG } from './config'
import { clamp, damp, moveTowards, type Aabb } from './rules'

export type MoveInput = { x: number; z: number; jumpPressed: boolean; jumpHeld: boolean; run: boolean }
export type PlayerEvents = { jumped: boolean; landed: boolean; hardLanding: boolean }

export class PlayerBody {
  readonly position = new THREE.Vector3()
  readonly velocity = new THREE.Vector3()
  grounded = false
  coyote = 0
  jumpBuffer = 0
  landingImpact = 0
  lastLandingImpact = 0
  private wasGrounded = false
  private jumpCutDone = false
  /** A jump cannot be cut in its first few frames, so a quick tap still leaves the ground. */
  private jumpHold = 0

  constructor(position = new THREE.Vector3(0, 0.75, 0)) {
    this.position.copy(position)
  }

  get feet(): number { return this.position.y }

  reset(position: THREE.Vector3): void {
    this.position.copy(position)
    this.velocity.set(0, 0, 0)
    this.grounded = true
    this.wasGrounded = true
    this.coyote = 0
    this.jumpBuffer = 0
    this.landingImpact = 0
    this.lastLandingImpact = 0
    this.jumpCutDone = false
    this.jumpHold = 0
  }

  /** Keep the diver from tunnelling through thin slabs while falling at terminal speed. */
  private step(dt: number, input: MoveInput, platforms: readonly Aabb[], events: PlayerEvents): void {
    const p = CONFIG.player
    const wishX = input.x
    const wishZ = input.z
    const wishLen = Math.hypot(wishX, wishZ)
    const wishSpeed = input.run ? p.runSpeed : p.walkSpeed
    const targetX = wishLen > 1e-4 ? (wishX / wishLen) * wishSpeed : 0
    const targetZ = wishLen > 1e-4 ? (wishZ / wishLen) * wishSpeed : 0
    const accel = this.grounded ? p.groundAccel : p.airAccel

    if (wishLen > 1e-4) {
      this.velocity.x = moveTowards(this.velocity.x, targetX, accel * dt)
      this.velocity.z = moveTowards(this.velocity.z, targetZ, accel * dt)
    } else if (this.grounded) {
      this.velocity.x = moveTowards(this.velocity.x, 0, p.friction * dt * p.walkSpeed)
      this.velocity.z = moveTowards(this.velocity.z, 0, p.friction * dt * p.walkSpeed)
    }

    if (input.jumpPressed) this.jumpBuffer = p.jumpBuffer
    this.jumpBuffer = Math.max(0, this.jumpBuffer - dt)
    this.coyote = this.grounded ? p.coyoteTime : Math.max(0, this.coyote - dt)
    if (this.jumpBuffer > 0 && this.coyote > 0) {
      this.velocity.y = p.jumpSpeed
      this.grounded = false
      this.coyote = 0
      this.jumpBuffer = 0
      this.jumpCutDone = false
      this.jumpHold = 0.055
      events.jumped = true
    }

    // Variable-height jump: a tap is a hop, a held key is the full arc. The cut happens once,
    // on release, so a player who lets go at the apex does not get a second hidden impulse.
    this.jumpHold = Math.max(0, this.jumpHold - dt)
    if (!input.jumpHeld && this.jumpHold <= 0 && this.velocity.y > 0 && !this.jumpCutDone) {
      this.velocity.y *= p.jumpCut
      this.jumpCutDone = true
    }
    if (!this.grounded) {
      const gravity = this.velocity.y < 0 ? p.fallGravity : p.gravity
      this.velocity.y = Math.max(-p.maxFall, this.velocity.y - gravity * dt)
    }

    // Horizontal movement, one axis at a time, so sliding along a slab feels natural.
    const moveX = this.velocity.x * dt
    this.position.x += moveX
    this.resolveHorizontal('x', moveX, platforms)
    const moveZ = this.velocity.z * dt
    this.position.z += moveZ
    this.resolveHorizontal('z', moveZ, platforms)

    const previousFeet = this.position.y
    this.position.y += this.velocity.y * dt
    this.wasGrounded = this.grounded
    this.grounded = false

    if (this.velocity.y <= 0) {
      let landing: Aabb | null = null
      for (const platform of platforms) {
        if (!this.overXZ(platform)) continue
        if (previousFeet >= platform.y - 0.09 && this.position.y <= platform.y + 0.02) {
          if (!landing || platform.y > landing.y) landing = platform
        }
      }
      if (landing) {
        this.position.y = landing.y
        this.velocity.y = 0
        this.grounded = true
        if (!this.wasGrounded) {
          events.landed = true
          events.hardLanding = this.landingImpact > 8
          this.lastLandingImpact = this.landingImpact
        }
        this.landingImpact = 0
        this.jumpCutDone = false
      }
    } else {
      // Head bumps on the underside of a higher slab.
      for (const platform of platforms) {
        if (!this.overXZ(platform)) continue
        const underside = platform.y - platform.h
        if (previousFeet + p.height <= underside + 0.03 && this.position.y + p.height >= underside - 0.03) {
          this.position.y = underside - p.height - 0.01
          this.velocity.y = 0
          break
        }
      }
    }

    // Walking off a ledge: keep the coyote window alive for a beat.
    if (this.grounded && this.velocity.y <= 0) {
      let support = false
      for (const platform of platforms) {
        if (this.overXZ(platform) && Math.abs(this.position.y - platform.y) < 0.08) { support = true; break }
      }
      if (!support) {
        this.grounded = false
        this.velocity.y = Math.min(this.velocity.y, -0.2)
      }
    }

    this.landingImpact = Math.max(this.landingImpact, this.grounded ? 0 : -this.velocity.y)
    // Safety net: a fall through a seam should never leave the body under the world forever.
    if (this.position.y < -80) {
      this.position.y = 2
      this.velocity.set(0, 0, 0)
    }
  }

  private overXZ(platform: Aabb): boolean {
    const r = CONFIG.player.radius
    return Math.abs(this.position.x - platform.x) < platform.w / 2 + r - 0.02 &&
      Math.abs(this.position.z - platform.z) < platform.d / 2 + r - 0.02
  }

  private resolveHorizontal(axis: 'x' | 'z', delta: number, platforms: readonly Aabb[]): void {
    const p = CONFIG.player
    for (const platform of platforms) {
      const top = platform.y
      const bottom = platform.y - platform.h
      // A low lip is something to step onto, not a wall. This must happen before the
      // side resolution, otherwise the expanded box pushes the diver away from the lip.
      const rise = top - this.position.y
      if (rise > 0.02 && rise <= p.stepUp && this.overXZ(platform)) {
        this.position.y = top
        this.velocity.y = Math.max(0, this.velocity.y)
        this.grounded = true
        this.coyote = p.coyoteTime
        continue
      }
      // If the feet are above the top, the platform cannot block us.
      if (this.position.y >= top - 0.08) continue
      if (this.position.y + p.height <= bottom + 0.02) continue
      if (!this.overXZ(platform)) continue
      const dx = this.position.x - platform.x
      const dz = this.position.z - platform.z
      if (axis === 'x') {
        const limit = platform.w / 2 + p.radius
        this.position.x = platform.x + Math.sign(dx || -Math.sign(delta)) * limit
        this.velocity.x = 0
      } else {
        const limit = platform.d / 2 + p.radius
        this.position.z = platform.z + Math.sign(dz || -Math.sign(delta)) * limit
        this.velocity.z = 0
      }
    }
    this.tryStepUp(platforms)
  }

  private tryStepUp(platforms: readonly Aabb[]): void {
    const p = CONFIG.player
    if (this.position.y < -1) return
    for (const platform of platforms) {
      const rise = platform.y - this.position.y
      if (rise <= 0.02 || rise > p.stepUp) continue
      if (!this.overXZ(platform)) continue
      // Only step onto a slab if the body would be clear above its top.
      this.position.y = platform.y
      this.velocity.y = Math.max(0, this.velocity.y)
      this.grounded = true
      this.coyote = p.coyoteTime
      return
    }
  }

  update(dt: number, input: MoveInput, platforms: readonly Aabb[]): PlayerEvents {
    const events: PlayerEvents = { jumped: false, landed: false, hardLanding: false }
    if (dt <= 0) return events
    const steps = Math.min(6, Math.max(1, Math.ceil(dt / (1 / 120))))
    const slice = dt / steps
    for (let i = 0; i < steps; i += 1) {
      this.step(slice, i === 0 ? input : { ...input, jumpPressed: false }, platforms, events)
    }
    return events
  }

  /** Camera-facing movement basis. `yaw` follows the follow camera's orbit. */
  static moveFromInput(forward: number, right: number, yaw: number): { x: number; z: number } {
    const fx = -Math.sin(yaw)
    const fz = -Math.cos(yaw)
    const rx = Math.cos(yaw)
    const rz = -Math.sin(yaw)
    return { x: fx * forward + rx * right, z: fz * forward + rz * right }
  }
}

export type DiverMesh = { group: THREE.Group; lamp: THREE.PointLight; update(dt: number, body: PlayerBody): void }

export function createDiverMesh(scene: THREE.Scene): DiverMesh {
  const group = new THREE.Group()
  group.name = 'diver'

  const suit = new THREE.MeshStandardMaterial({ color: 0x11161c, roughness: 0.45, metalness: 0.3 })
  const trim = new THREE.MeshStandardMaterial({ color: 0xd7e4ea, roughness: 0.3, metalness: 0.4 })
  const visor = new THREE.MeshStandardMaterial({ color: 0x62e6ff, emissive: 0x2ac7e6, emissiveIntensity: 2.4, roughness: 0.1 })

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.25, 0.42, 4, 8), suit)
  torso.position.y = 0.84
  torso.castShadow = true
  group.add(torso)

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 12), suit)
  head.position.y = 1.25
  group.add(head)
  const glass = new THREE.Mesh(new THREE.SphereGeometry(0.205, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), visor)
  glass.position.set(0, 1.27, -0.05)
  glass.rotation.x = Math.PI * 0.5
  group.add(glass)

  const tank = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.34, 3, 6), trim)
  tank.position.set(0, 0.92, 0.22)
  group.add(tank)

  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.36, 3, 6), suit)
    arm.position.set(side * 0.3, 0.86, 0)
    arm.rotation.z = side * 0.28
    group.add(arm)
    const fin = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.45, 4), trim)
    fin.position.set(side * 0.12, 0.18, 0.06)
    fin.rotation.x = 0.22
    group.add(fin)
  }

  const lamp = new THREE.PointLight(0xd9f8ff, 5.5, 22, 1.6)
  lamp.position.set(0, 1.1, -0.3)
  group.add(lamp)
  const lampMesh = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }))
  lampMesh.position.set(0, 1.08, -0.28)
  group.add(lampMesh)

  scene.add(group)
  let squash = 0
  let seenImpact = 0
  return {
    group,
    lamp,
    update(dt, body) {
      group.position.copy(body.position)
      // Squash on touchdown, stretch on the way up: the cheapest way to make a capsule feel alive.
      if (body.grounded && body.lastLandingImpact > 0 && body.lastLandingImpact !== seenImpact) {
        seenImpact = body.lastLandingImpact
        squash = clamp(body.lastLandingImpact * 0.016, 0.05, 0.24)
      }
      squash = Math.max(0, squash - dt * 1.9)
      const stretch = body.grounded ? 0 : clamp(body.velocity.y * 0.006, -0.05, 0.09)
      const sx = 1 + squash * 0.55 - stretch * 0.5
      const sy = 1 - squash + stretch
      group.scale.x = damp(group.scale.x, sx, 18, dt)
      group.scale.z = damp(group.scale.z, sx, 18, dt)
      group.scale.y = damp(group.scale.y, sy, 18, dt)
      const speed = Math.hypot(body.velocity.x, body.velocity.z)
      if (speed > 0.3) {
        const target = Math.atan2(-body.velocity.x, -body.velocity.z)
        group.rotation.y = damp(group.rotation.y, target, 10, dt)
      }
      const bob = body.grounded ? Math.sin(performance.now() * 0.004) * 0.02 : 0.04
      torso.position.y = 0.84 + bob
      head.position.y = 1.25 + bob
      glass.position.y = 1.27 + bob
      lamp.position.y = 1.1 + bob
      lampMesh.position.y = 1.08 + bob
      group.rotation.x = damp(group.rotation.x, body.grounded ? 0 : clamp(body.velocity.y * 0.012, -0.18, 0.18), 6, dt)
    },
  }
}
