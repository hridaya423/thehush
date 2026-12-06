import { afterEach, describe, expect, it } from 'vitest'
import { CONFIG, DEFAULT_CONFIG } from '../src/game/config'
import { tuning } from '../src/game/tuning'

afterEach(() => {
  tuning.apply({
    'voice.speedBase': DEFAULT_CONFIG.voice.speedBase,
    'voice.speedRange': DEFAULT_CONFIG.voice.speedRange,
    'voice.heightMax': DEFAULT_CONFIG.voice.heightMax,
    'voice.pulseInterval': DEFAULT_CONFIG.voice.pulseInterval,
    'voice.pulseSpeed': DEFAULT_CONFIG.voice.pulseSpeed,
    'hush.start': DEFAULT_CONFIG.hush.start,
    'hush.full': DEFAULT_CONFIG.hush.full,
    'gates.radius': DEFAULT_CONFIG.gates.radius,
    'kelp.bursts': DEFAULT_CONFIG.kelp.bursts,
    'kelp.window': DEFAULT_CONFIG.kelp.window,
  })
})

describe('live tuning', () => {
  it('exposes ten gameplay controls with defaults and valid ranges', () => {
    expect(tuning.controls).toHaveLength(10)
    for (const control of tuning.controls) {
      expect(control.default).toBeGreaterThanOrEqual(control.min)
      expect(control.default).toBeLessThanOrEqual(control.max)
      expect(control.integrity).toBe('GAMEPLAY')
    }
    expect(tuning.read().active['voice.speedBase']).toBe(DEFAULT_CONFIG.voice.speedBase)
  })

  it('applies valid values immediately and reflects them in config', () => {
    tuning.apply({ 'voice.speedBase': 4.5, 'gates.radius': 6 })
    expect(CONFIG.voice.speedBase).toBe(4.5)
    expect(CONFIG.gates.radius).toBe(6)
    expect(tuning.read().active['voice.speedBase']).toBe(4.5)
  })

  it('rejects out-of-range, off-step and inverted Hush values', () => {
    expect(() => tuning.apply({ 'voice.speedBase': 100 })).toThrow()
    expect(() => tuning.apply({ 'voice.speedBase': 2.2 })).toThrow()
    expect(() => tuning.apply({ 'hush.start': 8, 'hush.full': 6 })).toThrow()
    expect(() => tuning.apply({ nope: 1 })).toThrow()
  })
})
