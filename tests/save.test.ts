import { describe, expect, it } from 'vitest'
import { appendSession, defaultSave, HISTORY_SIZE, parseSave, SaveStore, type SessionRecord } from '../src/engine/save'

const record = (date: string, overrides: Partial<SessionRecord> = {}): SessionRecord => ({
  date,
  longestNote: 4,
  targetTime: 10,
  targetPct: 50,
  lowHz: 150,
  highHz: 300,
  semitones: 12,
  voicedTime: 20,
  jellyfish: 12,
  ...overrides,
})

describe('parseSave', () => {
  it('returns defaults for missing or foreign data', () => {
    expect(parseSave(null)).toEqual(defaultSave())
    expect(parseSave('not json')).toEqual(defaultSave())
    expect(parseSave(JSON.stringify({ version: 1, bedVolume: 0.1 }))).toEqual(defaultSave())
  })

  it('sanitizes numbers and keeps valid history only', () => {
    const parsed = parseSave(
      JSON.stringify({
        version: 2,
        bedVolume: 3,
        sfxVolume: -2,
        muted: 'yes',
        quality: 'ultra',
        reducedMotion: true,
        hasDived: true,
        history: [
          record('2026-01-01T10:00:00.000Z'),
          { date: 'nope' },
          record('2026-01-02T10:00:00.000Z', { jellyfish: 99, targetPct: 1000 }),
        ],
      }),
    )
    expect(parsed.bedVolume).toBe(1)
    expect(parsed.sfxVolume).toBe(0)
    expect(parsed.muted).toBe(false)
    expect(parsed.quality).toBe('high')
    expect(parsed.reducedMotion).toBe(true)
    expect(parsed.history).toHaveLength(2)
    expect(parsed.history[1].jellyfish).toBe(30)
    expect(parsed.history[1].targetPct).toBe(100)
  })
})

describe('appendSession', () => {
  it('keeps the most recent fourteen records', () => {
    let history: SessionRecord[] = []
    for (let i = 0; i < HISTORY_SIZE + 3; i += 1) history = appendSession(history, record(`2026-01-${String(i + 1).padStart(2, '0')}T00:00:00.000Z`))
    expect(history).toHaveLength(HISTORY_SIZE)
    expect(history[history.length - 1].date).toContain('17')
  })
})

describe('SaveStore', () => {
  it('persists settings and history, and mutates the settings object in place', () => {
    let stored: string | null = null
    const storage = { getItem: () => stored, setItem: (_key: string, value: string) => { stored = value } }
    const store = new SaveStore(storage)
    const reference = store.data
    store.update({ bedVolume: 0.2, quality: 'low' })
    expect(reference.bedVolume).toBe(0.2)
    expect(reference.quality).toBe('low')
    store.addSession(record('2026-02-01T00:00:00.000Z'))
    expect(store.data.hasDived).toBe(true)
    expect(store.data.history).toHaveLength(1)
    const reloaded = new SaveStore(storage)
    expect(reloaded.data.bedVolume).toBe(0.2)
    expect(reloaded.data.quality).toBe('low')
    expect(reloaded.data.history[0].jellyfish).toBe(12)
  })

  it('survives a storage that throws', () => {
    const storage = { getItem: () => { throw new Error('blocked') }, setItem: () => { throw new Error('blocked') } }
    const store = new SaveStore(storage)
    expect(() => store.update({ muted: true })).not.toThrow()
    expect(store.data.muted).toBe(true)
  })
})
