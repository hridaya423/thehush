import { describe, expect, it } from 'vitest'
import { CONFIG } from '../src/game/config'
import { buildLevel } from '../src/game/level'
import {
  addCharges, canReach, formatTime, jumpReach, landingPlatform, mulberry32,
  spendCharge, tickRecharge, type Aabb,
} from '../src/game/rules'

describe('charge economy', () => {
  it('spends a pulse only when one is carried', () => {
    const state = { charges: 2, recharge: 0.4 }
    expect(spendCharge(state)).toBe(true)
    expect(state.charges).toBe(1)
    expect(state.recharge).toBe(0)
    expect(spendCharge({ charges: 0, recharge: 0 })).toBe(false)
  })

  it('caps added charges at the maximum', () => {
    expect(addCharges({ charges: 2, recharge: 0 }, 4).charges).toBe(CONFIG.sonar.maxCharges)
  })

  it('recharges only while grounded and still', () => {
    const state = { charges: 0, recharge: 0 }
    expect(tickRecharge(state, false, 0, 5)).toBe(false)
    expect(tickRecharge(state, true, 4, 5)).toBe(false)
    expect(state.recharge).toBe(0)
    expect(tickRecharge(state, true, 0, CONFIG.sonar.rechargeSeconds + 0.01)).toBe(true)
    expect(state.charges).toBe(1)
  })

  it('does not charge past full', () => {
    expect(tickRecharge({ charges: 3, recharge: 0 }, true, 0, 10)).toBe(false)
  })
})

describe('jump envelope', () => {
  it('is high enough for a real platformer leap', () => {
    expect(jumpReach().rise).toBeGreaterThan(1.8)
    expect(jumpReach().distance).toBeGreaterThan(3.5)
  })

  it('accepts a nearby step and rejects a distant island', () => {
    const a = { x: 0, y: 0, z: 0, w: 6, d: 6 }
    expect(canReach(a, { x: 0, y: 1.2, z: -5, w: 6, d: 6 })).toBe(true)
    expect(canReach(a, { x: 0, y: 1.2, z: -22, w: 6, d: 6 })).toBe(false)
  })

  it('finds the highest crossed platform', () => {
    const low: Aabb = { x: 0, y: 0, z: 0, w: 4, d: 4, h: 1 }
    const high: Aabb = { x: 0, y: 0.5, z: 0, w: 1, d: 1, h: 0.2 }
    const found = landingPlatform({ x: 0, z: 0, radius: 0.38, previousFeet: 1, feet: -0.1 }, [low, high])
    expect(found).toBe(high)
  })
})

describe('the level grammar', () => {
  const level = buildLevel()

  it('builds a full, deterministic descent', () => {
    expect(level.platforms).toHaveLength(CONFIG.world.platformCount)
    expect(level.startId).toBe(0)
    expect(level.goalId).toBe(level.platforms.length - 1)
    expect(level.platforms[0].kind).toBe('start')
    expect(level.platforms[level.goalId].kind).toBe('goal')
    expect(buildLevel().platforms[12]).toEqual(level.platforms[12])
  })

  it('has five jellyfish checkpoints including the start and six echoes', () => {
    expect(level.checkpointIds).toHaveLength(5)
    expect(level.echoes).toHaveLength(6)
    expect(level.platforms.filter(p => p.kind === 'checkpoint')).toHaveLength(4)
  })

  it('plants self-lit lamp shelves as landmarks between checkpoints', () => {
    const lamps = level.platforms.filter(p => p.kind === 'lamp')
    expect(lamps.length).toBeGreaterThanOrEqual(5)
    expect(lamps.length).toBeLessThanOrEqual(9)
  })

  it('hangs every echo just past a shelf edge, within one lean', () => {
    for (const echo of level.echoes) {
      const p = level.platforms[echo.platformId]
      expect(Math.abs(echo.x - p.x)).toBeGreaterThan(p.w / 2)
      const edgeX = p.x + Math.sign(echo.x - p.x) * (p.w / 2 - 0.38)
      expect(Math.hypot(echo.x - edgeX, echo.y - (p.y + 0.8))).toBeLessThan(CONFIG.sonar.echoRadius + 0.4)
    }
  })

  it('keeps every hop inside the tested jump envelope', () => {
    for (let i = 1; i < level.platforms.length; i += 1) {
      expect(canReach(level.platforms[i - 1], level.platforms[i])).toBe(true)
    }
  })

  it('descends and turns instead of running in a straight tunnel', () => {
    expect(level.platforms[level.goalId].y).toBeLessThan(-10)
    expect(level.platforms.some(p => Math.abs(p.x) > 2)).toBe(true)
    expect(level.platforms.some(p => p.y < -15)).toBe(true)
  })

  it('creates deterministic random streams', () => {
    const a = mulberry32(7)
    const b = mulberry32(7)
    expect([a(), a(), a()]).toEqual([b(), b(), b()])
  })

  it('formats run times without negative seconds', () => {
    expect(formatTime(0)).toBe('0:00')
    expect(formatTime(61.9)).toBe('1:01')
    expect(formatTime(-4)).toBe('0:00')
  })
})
