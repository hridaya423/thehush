import { describe, expect, it } from 'vitest'
import {
  SAVE_KEY, SaveStore, appendRun, defaultSave, parseSave, type RunRecord,
} from '../src/engine/save'

const record = (over: Partial<RunRecord> = {}): RunRecord => ({
  date: 1765000000000,
  timeMs: 80000,
  platforms: 42,
  checkpoints: 5,
  echoes: 6,
  pings: 22,
  falls: 2,
  completed: true,
  ...over,
})

describe('save parsing', () => {
  it('falls back to defaults for missing or corrupt data', () => {
    expect(parseSave(null)).toEqual(defaultSave())
    expect(parseSave('{oops')).toEqual(defaultSave())
    expect(parseSave('[]')).toEqual(defaultSave())
  })

  it('migrates the voice-era settings but starts a new run history', () => {
    const old = JSON.stringify({
      version: 2, bedVolume: 0.2, sfxVolume: 0.9, muted: true, quality: 'low',
      reducedMotion: true, hasDived: true,
      history: [{ date: '2026-01-01T00:00:00Z', longestNote: 12 }],
    })
    const save = parseSave(old)
    expect(save.version).toBe(3)
    expect(save.bedVolume).toBe(0.2)
    expect(save.quality).toBe('low')
    expect(save.hasPlayed).toBe(true)
    expect(save.history).toEqual([])
    expect(save.bestTimeMs).toBeNull()
  })

  it('sanitizes a version-3 history', () => {
    const save = parseSave(JSON.stringify({
      version: 3,
      history: [record({ timeMs: 55000 }), { bad: true }, record({ timeMs: -4, completed: false })],
      bestTimeMs: 55000,
    }))
    expect(save.history).toHaveLength(2)
    expect(save.history[1].timeMs).toBe(0)
    expect(save.bestTimeMs).toBe(55000)
  })

  it('keeps only the newest fourteen runs', () => {
    const runs = Array.from({ length: 20 }, (_, i) => record({ date: 1765000000000 + i }))
    expect(appendRun(runs, record({ date: 1765000009999 }))).toHaveLength(14)
  })
})

describe('save store', () => {
  it('persists settings and records best completed time', () => {
    const map = new Map<string, string>()
    const storage = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) }
    const store = new SaveStore(storage)
    store.update({ bedVolume: 0.3, quality: 'medium' })
    expect(store.data.bedVolume).toBe(0.3)
    store.addRun(record({ timeMs: 90000 }))
    store.addRun(record({ timeMs: 70000 }))
    expect(store.data.bestTimeMs).toBe(70000)
    expect(store.data.history).toHaveLength(2)
    expect(store.data.hasPlayed).toBe(true)
    const reloaded = new SaveStore(storage)
    expect(reloaded.data.bestTimeMs).toBe(70000)
    expect(reloaded.data.quality).toBe('medium')
    expect(map.has(SAVE_KEY)).toBe(true)
  })

  it('does not count an unfinished run as a best time', () => {
    const store = new SaveStore(undefined)
    store.addRun(record({ completed: false, timeMs: 1000 }))
    expect(store.data.bestTimeMs).toBeNull()
    expect(store.data.bestPlatforms).toBe(42)
  })
})
