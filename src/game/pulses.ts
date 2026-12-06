import * as THREE from 'three'
import { clamp01 } from './rules'

export const PULSE_SLOTS = 12
const PULSE_LIFE = 10

export type PulseUniforms = {
  uPulseA: { value: THREE.Vector4[] }
  uPulseB: { value: THREE.Vector4[] }
  uTime: { value: number }
  uPulseSpeed: { value: number }
}

export type ActivePulse = {
  origin: THREE.Vector3
  age: number
  radius: number
  strength: number
  pitch: number
  amber: boolean
}

/**
 * Twelve live wavefronts, exactly as the brief asks: two arrays of 12 Vector4, both initialised
 * with w = -1. A = (origin.xyz, birth), B = (strength, pitch01, amber, active). The oldest slot
 * is recycled when all twelve are in flight. Terrain, snow, gates, kelp and creatures all read
 * these same uniforms, which is why one voice lights the entire trench.
 */
export class PulseField {
  readonly A: THREE.Vector4[]
  readonly B: THREE.Vector4[]
  readonly uniforms: PulseUniforms
  private cursor = 0

  constructor() {
    this.A = Array.from({ length: PULSE_SLOTS }, () => new THREE.Vector4(0, 0, 0, -1))
    this.B = Array.from({ length: PULSE_SLOTS }, () => new THREE.Vector4(0, 0, 0, -1))
    this.uniforms = {
      uPulseA: { value: this.A },
      uPulseB: { value: this.B },
      uTime: { value: 0 },
      uPulseSpeed: { value: 30 },
    }
  }

  /** Emit a pulse. Returns the slot used. */
  emit(origin: THREE.Vector3, strength: number, pitch01: number, amber: boolean, time: number): number {
    let slot = this.A.findIndex(p => p.w < 0)
    if (slot < 0) {
      // Recycle the oldest live slot rather than the round-robin cursor: deterministic and fair.
      slot = 0
      for (let i = 1; i < PULSE_SLOTS; i += 1) if (this.A[i].w < this.A[slot].w) slot = i
    }
    this.cursor = (slot + 1) % PULSE_SLOTS
    this.A[slot].set(origin.x, origin.y, origin.z, time)
    this.B[slot].set(clamp01(strength), clamp01(pitch01), amber ? 1 : 0, 1)
    return slot
  }

  update(time: number): void {
    this.uniforms.uTime.value = time
    for (let i = 0; i < PULSE_SLOTS; i += 1) {
      if (this.A[i].w >= 0 && time - this.A[i].w > PULSE_LIFE) {
        this.A[i].w = -1
        this.B[i].w = -1
      }
    }
  }

  clear(): void {
    for (let i = 0; i < PULSE_SLOTS; i += 1) {
      this.A[i].w = -1
      this.B[i].w = -1
    }
  }

  active(time: number): ActivePulse[] {
    const out: ActivePulse[] = []
    for (let i = 0; i < PULSE_SLOTS; i += 1) {
      if (this.A[i].w < 0 || this.B[i].w < 0) continue
      const age = time - this.A[i].w
      if (age < 0 || age > PULSE_LIFE) continue
      out.push({
        origin: new THREE.Vector3(this.A[i].x, this.A[i].y, this.A[i].z),
        age,
        radius: age * this.uniforms.uPulseSpeed.value,
        strength: this.B[i].x,
        pitch: this.B[i].y,
        amber: this.B[i].z > 0.5,
      })
    }
    return out
  }

  get nextCursor(): number {
    return this.cursor
  }
}
