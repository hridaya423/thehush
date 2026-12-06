import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { PlayerBody } from '../src/game/player'
import type { Aabb } from '../src/game/rules'

const platform = (x: number, y: number, z: number, w = 6, d = 6, h = 1): Aabb => ({ x, y, z, w, d, h })
const idle = { x: 0, z: 0, jumpPressed: false, jumpHeld: false, run: false }

describe('diver physics', () => {
  it('rests on a platform without falling through it', () => {
    const body = new PlayerBody(new THREE.Vector3(0, 0, 0))
    for (let i = 0; i < 60; i += 1) body.update(1 / 60, idle, [platform(0, 0, 0)])
    expect(body.grounded).toBe(true)
    expect(body.position.y).toBeCloseTo(0, 2)
  })

  it('walks off a ledge and falls', () => {
    const body = new PlayerBody(new THREE.Vector3(0, 0, 0))
    body.update(1 / 60, idle, [platform(0, 0, 0)])
    for (let i = 0; i < 90; i += 1) body.update(1 / 60, { ...idle, x: 1 }, [platform(0, 0, 0)])
    expect(body.grounded).toBe(false)
    expect(body.position.y).toBeLessThan(-3)
  })

  const jumpApex = (holdFrames: number): number => {
    const body = new PlayerBody(new THREE.Vector3(0, 0, 0))
    body.update(1 / 60, idle, [platform(0, 0, 0)])
    let apex = 0
    for (let i = 0; i < 120; i += 1) {
      const held = i <= holdFrames
      body.update(1 / 60, { ...idle, jumpPressed: i === 0, jumpHeld: held }, [platform(0, 0, 0)])
      apex = Math.max(apex, body.position.y)
    }
    return apex
  }

  it('jumps to a believable apex when jump is held', () => {
    const apex = jumpApex(120)
    expect(apex).toBeGreaterThan(1.6)
    expect(apex).toBeLessThan(2.6)
  })

  it('cuts a tapped jump short but still clears a low step', () => {
    const tap = jumpApex(2)
    const hold = jumpApex(120)
    expect(tap).toBeGreaterThan(0.55)
    expect(tap).toBeLessThan(hold * 0.6)
  })

  it('does not walk through a tall wall', () => {
    const body = new PlayerBody(new THREE.Vector3(0, 0, 0))
    const wall = platform(1.5, 3, 0, 1, 6, 3)
    for (let i = 0; i < 120; i += 1) body.update(1 / 60, { ...idle, x: 1, run: true }, [platform(0, 0, 0), wall])
    expect(body.position.x).toBeLessThan(1.2)
  })

  it('steps up a low ledge but not a high one', () => {
    const low = new PlayerBody(new THREE.Vector3(0, 0, 0))
    for (let i = 0; i < 60; i += 1) low.update(1 / 60, { ...idle, x: 1 }, [platform(0, 0, 0, 30, 30), platform(1.1, 0.18, 0, 30, 30, 0.18)])
    expect(low.position.y).toBeCloseTo(0.18, 2)
    const high = new PlayerBody(new THREE.Vector3(0, 0, 0))
    for (let i = 0; i < 60; i += 1) high.update(1 / 60, { ...idle, x: 1 }, [platform(0, 0, 0, 30, 30), platform(1.1, 0.8, 0, 2, 4, 0.8)])
    expect(high.position.y).toBeLessThan(0.2)
  })

  it('lands on a thin slab at terminal speed instead of tunnelling', () => {
    const body = new PlayerBody(new THREE.Vector3(0, 12, 0))
    body.velocity.y = -30
    for (let i = 0; i < 120; i += 1) body.update(1 / 30, idle, [platform(0, 1, 0, 8, 8, 0.08)])
    expect(body.position.y).toBeCloseTo(1, 1)
    expect(body.grounded).toBe(true)
  })
})
