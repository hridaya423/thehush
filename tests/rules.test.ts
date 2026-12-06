import { describe, expect, it } from 'vitest'
import { CONFIG } from '../src/game/config'
import {
  BurstWindow,
  buildLayout,
  createStats,
  hushVignette,
  makeCalibration,
  mapVoice,
  pitchSpanSemitones,
  targetShare,
  updateStats,
} from '../src/game/rules'

describe('calibration', () => {
  it('maps the gate and the target to the exact brief values', () => {
    const cal = makeCalibration(-50, -25, 200)
    expect(cal.noiseDb).toBe(-50)
    expect(cal.targetDb).toBe(-19)
    expect(mapVoice(-42, 200, cal)).toMatchObject({ voiced: false, loud01: 0 })
    const atGate = mapVoice(-41.9, 200, cal)
    expect(atGate.voiced).toBe(true)
    expect(atGate.loud01).toBeGreaterThan(0)
    const atTarget = mapVoice(-19, 200, cal)
    expect(atTarget.loud01).toBe(1)
    const shout = mapVoice(0, 200, cal)
    expect(shout.loud01).toBe(1)
  })

  it('converts pitch to semitones and clamps the colour value', () => {
    const cal = makeCalibration(-50, -25, 200)
    expect(mapVoice(-20, 400, cal).semis).toBeCloseTo(12, 6)
    expect(mapVoice(-20, 100, cal).semis).toBeCloseTo(-12, 6)
    expect(mapVoice(-20, 50, cal).pitch01).toBe(0)
    expect(mapVoice(-20, 800, cal).pitch01).toBe(1)
    expect(mapVoice(-20, 400, cal).pitch01).toBe(1) // 12 semitones is past the 14-semitone colour range
  })

  it('raises a too-quiet calibration to a usable level and rejects bad pitch', () => {
    const quiet = makeCalibration(-50, -45, 5)
    expect(quiet.baseDb).toBe(-32)
    expect(quiet.baseHz).toBe(180)
  })
})

describe('the Hush', () => {
  it('stays open until 2.5 s and is fully closed at 9 s', () => {
    expect(hushVignette(0)).toBe(0)
    expect(hushVignette(CONFIG.hush.start)).toBe(0)
    expect(hushVignette(CONFIG.hush.full)).toBe(1)
    expect(hushVignette(30)).toBe(1)
    let previous = -1
    for (let t = 0; t <= 10; t += 0.25) {
      const value = hushVignette(t)
      expect(value).toBeGreaterThanOrEqual(previous)
      previous = value
    }
  })
})

describe('session statistics', () => {
  it('tracks longest note, target time, pitch range and resets the current note on silence', () => {
    const cal = makeCalibration(-50, -25, 200)
    const stats = createStats()
    for (let i = 0; i < 60; i += 1) updateStats(stats, mapVoice(-19, 200 + i, cal), cal.targetDb, 1 / 60)
    expect(stats.longestNote).toBeCloseTo(1, 5)
    expect(stats.voicedTime).toBeCloseTo(1, 5)
    expect(stats.targetTime).toBeCloseTo(1, 5)
    updateStats(stats, mapVoice(-60, 0, cal), cal.targetDb, 1)
    expect(stats.currentNote).toBe(0)
    expect(stats.longestNote).toBeCloseTo(1, 5)
    for (let i = 0; i < 30; i += 1) updateStats(stats, mapVoice(-30, 400, cal), cal.targetDb, 0.1)
    expect(stats.longestNote).toBeCloseTo(3, 5)
    expect(pitchSpanSemitones(stats)).toBeGreaterThan(0.9)
    expect(targetShare(stats)).toBeGreaterThan(0)
    expect(targetShare(stats)).toBeLessThan(100)
  })

  it('returns zero percentages without voiced time', () => {
    const stats = createStats()
    expect(targetShare(stats)).toBe(0)
    expect(pitchSpanSemitones(stats)).toBe(0)
  })
})

describe('BurstWindow', () => {
  it('counts separate bursts in the rolling window and expires old ones', () => {
    const window = new BurstWindow(5, 4)
    window.mark(1)
    window.mark(2)
    window.mark(3)
    window.mark(4)
    expect(window.count(4)).toBe(4)
    expect(window.needed).toBe(4)
    window.mark(7)
    expect(window.count(7)).toBe(4) // 1 falls out at 7 s; 2–4 remain
    expect(window.count(8)).toBe(3)
    expect(window.count(20)).toBe(0)
    window.mark(21)
    window.reset()
    expect(window.count(21)).toBe(0)
  })
})

describe('level layout', () => {
  it('places 24 gates in four sections, 30 jellyfish and a kelp wall', () => {
    const layout = buildLayout(CONFIG.route.designLength)
    expect(layout.gates).toHaveLength(24)
    expect(layout.jelly).toHaveLength(30)
    expect(layout.sections).toHaveLength(4)
    expect(layout.pods).toHaveLength(4)
    expect(layout.gates.filter(g => g.section === 1).every(g => g.y === 0)).toBe(true)
    const up = layout.gates.filter(g => g.section === 2)
    expect(up[0].y).toBe(-8)
    expect(up[up.length - 1].y).toBe(8)
    const down = layout.gates.filter(g => g.section === 3)
    expect(down[0].y).toBe(8)
    expect(down[down.length - 1].y).toBe(-8)
    for (let i = 1; i < layout.gates.length; i += 1) expect(layout.gates[i].s).toBeGreaterThan(layout.gates[i - 1].s)
    expect(layout.basinS).toBeGreaterThan(layout.kelpS)
    expect(layout.finaleS).toBeGreaterThan(layout.basinS)
    expect(layout.pathEnd).toBe(CONFIG.route.designLength)
  })

  it('scales the route without changing the gate count', () => {
    const short = buildLayout(800)
    const long = buildLayout(1600)
    expect(short.gates).toHaveLength(24)
    expect(long.gates[0].s).toBeCloseTo(short.gates[0].s * 2, 5)
    expect(long.finaleS).toBeCloseTo(short.finaleS * 2, 5)
  })
})
