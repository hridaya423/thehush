/**
 * Pure sonar-platformer rules: seeded randomness, reachability, charge arithmetic, collision
 * helpers and formatting. No Three.js and no DOM, so the platform grammar and jump envelope can
 * be unit tested without a browser.
 */
import { CONFIG } from './config'

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))
export const clamp01 = (v: number): number => clamp(v, 0, 1)
export const smoothstep = (a: number, b: number, x: number): number => {
  if (a === b) return x < a ? 0 : 1
  const t = clamp01((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
export const damp = (current: number, target: number, lambda: number, dt: number): number =>
  current + (target - current) * (1 - Math.exp(-lambda * dt))
export const moveTowards = (current: number, target: number, maxDelta: number): number => {
  if (Math.abs(target - current) <= maxDelta) return target
  return current + Math.sign(target - current) * maxDelta
}

/** Deterministic 32-bit PRNG; the level is the same every run. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function formatTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds))
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`
}

export type ChargeState = { charges: number; recharge: number }

/** Spend a ping if one is available. Pure so the HUD economy is testable. */
export function spendCharge(state: ChargeState): boolean {
  if (state.charges <= 0) return false
  state.charges -= 1
  state.recharge = 0
  return true
}

/** Add charges up to the cap; returns the new state. */
export function addCharges(state: ChargeState, amount: number): ChargeState {
  state.charges = clamp(state.charges + amount, 0, CONFIG.sonar.maxCharges)
  if (state.charges >= CONFIG.sonar.maxCharges) state.recharge = 0
  return state
}

/** Advance the standing-still recharge timer. Returns true when a charge was restored. */
export function tickRecharge(state: ChargeState, grounded: boolean, speed: number, dt: number): boolean {
  if (!grounded || speed > CONFIG.sonar.rechargeSpeed || state.charges >= CONFIG.sonar.maxCharges) {
    state.recharge = 0
    return false
  }
  state.recharge += dt
  if (state.recharge < CONFIG.sonar.rechargeSeconds) return false
  state.recharge -= CONFIG.sonar.rechargeSeconds
  state.charges = Math.min(CONFIG.sonar.maxCharges, state.charges + 1)
  return true
}

export type Aabb = {
  /** Centre of the box in x/z, top surface in y. */
  x: number
  y: number
  z: number
  w: number
  d: number
  h: number
}

export function overlapsXZ(a: { x: number; z: number; radius: number }, b: Aabb): boolean {
  return Math.abs(a.x - b.x) <= b.w / 2 + a.radius && Math.abs(a.z - b.z) <= b.d / 2 + a.radius
}

/** True when a vertical span intersects the solid slab of a platform. */
export function overlapsY(feet: number, height: number, p: Aabb): boolean {
  return feet < p.y - 0.02 && feet + height > p.y - p.h + 0.02
}

export type LandingQuery = { x: number; z: number; radius: number; previousFeet: number; feet: number }

/** The highest platform top crossed by a falling player this step, if any. */
export function landingPlatform(query: LandingQuery, platforms: readonly Aabb[]): Aabb | null {
  let best: Aabb | null = null
  for (const p of platforms) {
    if (!overlapsXZ(query, p)) continue
    const crossed = query.previousFeet >= p.y - 0.08 && query.feet <= p.y + 0.02
    if (crossed && (!best || p.y > best.y)) best = p
  }
  return best
}

/** Maximum horizontal centre distance that is comfortable inside the jump envelope. */
export function jumpReach(): { rise: number; distance: number } {
  const apex = (CONFIG.player.jumpSpeed * CONFIG.player.jumpSpeed) / (2 * CONFIG.player.gravity)
  return { rise: apex, distance: CONFIG.player.runSpeed * (2 * CONFIG.player.jumpSpeed / CONFIG.player.gravity) * 0.75 }
}

export function canReach(a: { x: number; y: number; z: number; w: number; d: number }, b: { x: number; y: number; z: number; w: number; d: number }): boolean {
  const centre = Math.hypot(a.x - b.x, a.z - b.z)
  const edge = Math.max(0, centre - (Math.max(a.w, a.d) + Math.max(b.w, b.d)) * 0.25)
  const rise = b.y - a.y
  const envelope = jumpReach()
  return edge <= envelope.distance && rise <= envelope.rise + 0.05 && rise >= -6
}
