/**
 * Four recyclable sonar wavefronts. Four is enough for the three carried pings plus the one
 * that may still be travelling when the first charge recharges. All sonar materials share these
 * uniforms, so a single ping lights every platform edge in the same instant.
 */
import * as THREE from 'three'
import { clamp01 } from './rules'

export const PULSE_SLOTS = 4
export const PULSE_LIFE = 3.2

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
  tone: number
}

export class PulseField {
  readonly A: THREE.Vector4[]
  readonly B: THREE.Vector4[]
  readonly uniforms: PulseUniforms

  constructor() {
    this.A = Array.from({ length: PULSE_SLOTS }, () => new THREE.Vector4(0, 0, 0, -1))
    this.B = Array.from({ length: PULSE_SLOTS }, () => new THREE.Vector4(0, 0, 0, -1))
    this.uniforms = {
      uPulseA: { value: this.A },
      uPulseB: { value: this.B },
      uTime: { value: 0 },
      uPulseSpeed: { value: 14 },
    }
  }

  emit(origin: THREE.Vector3, strength: number, tone: number, time: number): number {
    let slot = this.A.findIndex(p => p.w < 0)
    if (slot < 0) {
      slot = 0
      for (let i = 1; i < PULSE_SLOTS; i += 1) if (this.A[i].w < this.A[slot].w) slot = i
    }
    this.A[slot].set(origin.x, origin.y, origin.z, time)
    this.B[slot].set(clamp01(strength), clamp01(tone), 1, 1)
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

  activeSlots(time: number): (ActivePulse | null)[] {
    const out: (ActivePulse | null)[] = []
    for (let i = 0; i < PULSE_SLOTS; i += 1) {
      if (this.A[i].w < 0 || this.B[i].w < 0) {
        out.push(null)
        continue
      }
      const age = time - this.A[i].w
      if (age < 0 || age > PULSE_LIFE) {
        out.push(null)
        continue
      }
      out.push({
        origin: new THREE.Vector3(this.A[i].x, this.A[i].y, this.A[i].z),
        age,
        radius: age * this.uniforms.uPulseSpeed.value,
        strength: this.B[i].x,
        tone: this.B[i].y,
      })
    }
    return out
  }
}
