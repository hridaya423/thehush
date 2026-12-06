/**
 * Local-only settings and run history. No microphone, no account, no upload. Version 3 keeps the
 * old settings if a version-2 save exists, but deliberately discards the old voice-session
 * history: those numbers describe a different game.
 */
export type Quality = 'low' | 'medium' | 'high'

export type RunRecord = {
  date: number
  timeMs: number
  platforms: number
  checkpoints: number
  echoes: number
  pings: number
  falls: number
  completed: boolean
}

export type SaveData = {
  version: 3
  bedVolume: number
  sfxVolume: number
  muted: boolean
  quality: Quality
  reducedMotion: boolean
  invertY: boolean
  sensitivity: number
  hasPlayed: boolean
  bestTimeMs: number | null
  bestPlatforms: number
  completed: boolean
  history: RunRecord[]
}

export const SAVE_KEY = 'thehush.save.v3'
export const HISTORY_SIZE = 14

export function defaultSave(): SaveData {
  return {
    version: 3,
    bedVolume: 0.62,
    sfxVolume: 0.78,
    muted: false,
    quality: 'high',
    reducedMotion: false,
    invertY: false,
    sensitivity: 1,
    hasPlayed: false,
    bestTimeMs: null,
    bestPlatforms: 0,
    completed: false,
    history: [],
  }
}

const finite = (v: unknown, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)
const clamp01 = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fallback)
const nonNegative = (v: unknown) => Math.max(0, finite(v))

function parseRecord(raw: unknown): RunRecord | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Partial<RunRecord>
  const date = typeof r.date === 'number' && Number.isFinite(r.date) ? r.date : 0
  if (!date) return null
  return {
    date,
    timeMs: nonNegative(r.timeMs),
    platforms: Math.min(1000, Math.round(nonNegative(r.platforms))),
    checkpoints: Math.min(1000, Math.round(nonNegative(r.checkpoints))),
    echoes: Math.min(1000, Math.round(nonNegative(r.echoes))),
    pings: Math.min(100000, Math.round(nonNegative(r.pings))),
    falls: Math.min(100000, Math.round(nonNegative(r.falls))),
    completed: r.completed === true,
  }
}

/** Parse untrusted stored JSON into a valid SaveData. Pure and unit tested. */
export function parseSave(raw: string | null): SaveData {
  const base = defaultSave()
  if (!raw) return base
  let data: Record<string, unknown>
  try {
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return base
    data = parsed as Record<string, unknown>
  } catch {
    return base
  }
  // Version 2 was the voice game. Keep the player's comfort settings, start a new shelf of runs.
  if (data.version !== 3 && data.version !== 2) return base
  const history = data.version === 3 && Array.isArray(data.history)
    ? data.history.map(parseRecord).filter((r): r is RunRecord => !!r).slice(-HISTORY_SIZE)
    : []
  const bestTime = typeof data.bestTimeMs === 'number' && Number.isFinite(data.bestTimeMs) && data.bestTimeMs > 0
    ? data.bestTimeMs
    : null
  return {
    version: 3,
    bedVolume: clamp01(data.bedVolume, base.bedVolume),
    sfxVolume: clamp01(data.sfxVolume, base.sfxVolume),
    muted: data.muted === true,
    quality: data.quality === 'low' || data.quality === 'medium' || data.quality === 'high' ? data.quality : base.quality,
    reducedMotion: data.reducedMotion === true,
    invertY: data.invertY === true,
    sensitivity: Math.min(2, Math.max(0.3, finite(data.sensitivity, 1))),
    hasPlayed: data.hasPlayed === true || data.hasDived === true,
    bestTimeMs: data.version === 3 ? bestTime : null,
    bestPlatforms: data.version === 3 ? Math.round(nonNegative(data.bestPlatforms)) : 0,
    completed: data.version === 3 && data.completed === true,
    history,
  }
}

export function appendRun(history: RunRecord[], record: RunRecord): RunRecord[] {
  return [...history, record].slice(-HISTORY_SIZE)
}

export class SaveStore {
  data: SaveData

  constructor(private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | undefined = globalThis.localStorage) {
    let raw: string | null = null
    try {
      raw = this.storage?.getItem(SAVE_KEY) ?? null
      if (!raw) raw = this.storage?.getItem('thehush.save.v2') ?? null
    } catch {
      raw = null
    }
    this.data = parseSave(raw)
  }

  update(patch: Partial<SaveData>): void {
    Object.assign(this.data, patch)
    this.persist()
  }

  addRun(record: RunRecord): RunRecord[] {
    this.data.hasPlayed = true
    this.data.history = appendRun(this.data.history, record)
    this.data.bestPlatforms = Math.max(this.data.bestPlatforms, record.platforms)
    if (record.completed) {
      this.data.completed = true
      if (this.data.bestTimeMs === null || record.timeMs < this.data.bestTimeMs) this.data.bestTimeMs = record.timeMs
    }
    this.persist()
    return this.data.history
  }

  private persist(): void {
    try {
      this.storage?.setItem(SAVE_KEY, JSON.stringify(this.data))
    } catch {
      // Private browsing or quota: the game keeps working with in-memory settings.
    }
  }
}
