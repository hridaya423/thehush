import { describe, expect, it } from 'vitest'
import { CONFIG, DEFAULT_CONFIG } from '../src/game/config'
import { tuning } from '../src/game/tuning'

describe('development tuning', () => {
  it('exposes the platformer controls, not the voice controls', () => {
    const ids = tuning.controls.map(c => c.id)
    expect(ids).toContain('player.jumpSpeed')
    expect(ids).toContain('sonar.rechargeSeconds')
    expect(ids).not.toContain('voice.speedBase')
    expect(tuning.controls.every(c => c.applyMode === 'LIVE')).toBe(true)
  })

  it('applies valid live values', () => {
    tuning.apply({ 'player.jumpSpeed': 11.5 })
    expect(CONFIG.player.jumpSpeed).toBe(11.5)
    expect(tuning.read().active['player.jumpSpeed']).toBe(11.5)
    tuning.apply({ 'player.jumpSpeed': DEFAULT_CONFIG.player.jumpSpeed })
  })

  it('rejects out-of-range values and increments', () => {
    expect(() => tuning.apply({ 'player.jumpSpeed': 99 })).toThrow()
    expect(() => tuning.apply({ 'player.jumpSpeed': 10.53 })).toThrow()
  })

  it('rejects a run speed slower than walking', () => {
    expect(() => tuning.apply({ 'player.runSpeed': 6.2 })).toThrow()
  })
})
