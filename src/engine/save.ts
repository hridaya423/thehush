/**
 * Local-only settings and session history. Everything stays in this browser: the game never
 * uploads voice, phrases or results. Corrupt or foreign data falls back to defaults.
 */
export type Quality = 'low' | 'medium' | 'high'

export type SessionRecord = {
  /** ISO timestamp of when the dive finished. */
  date: string
  longestNote: number
  targetTime: number
  targetPct: number
  lowHz: number
  highHz: number
  semitones: number
  voicedTime: number
  jellyfish: number
}

export type SaveData = {
  version: 2
  bedVolume: number
  sfxVolume: number
  muted: boolean
  quality: Quality
  reducedMotion: boolean
  hasDived: boolean
  /** Newest last. Fourteen are kept; the results card shows the last seven. */
  history: SessionRecord[]
}

export const SAVE_KEY = 'thehush.save.v2'
export const HISTORY_SIZE = 14

export function defaultSave(): SaveData {
  return {
    version: 2,
    bedVolume: 0.65,
    sfxVolume: 0.75,
    muted: false,
    quality: 'high',
    reducedMotion: false,
    hasDived: false,
    history: [],
  }
}

const clamp01 = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fallback)
const finite = (v: unknown, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)
const nonNegative = (v: unknown) => Math.max(0, finite(v))

function parseRecord(raw: unknown): SessionRecord | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Partial<SessionRecord>
  if (typeof r.date !== 'string' || !Number.isFinite(Date.parse(r.date))) return null
  return {
    date: new Date(Date.parse(r.date)).toISOString(),
    longestNote: nonNegative(r.longestNote),
    targetTime: nonNegative(r.targetTime),
    targetPct: Math.min(100, nonNegative(r.targetPct)),
    lowHz: nonNegative(r.lowHz),
    highHz: nonNegative(r.highHz),
    semitones: nonNegative(r.semitones),
    voicedTime: nonNegative(r.voicedTime),
    jellyfish: Math.min(30, Math.round(nonNegative(r.jellyfish))),
  }
}

/** Parse untrusted stored JSON into a valid SaveData (pure; unit tested). */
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
  if (data.version !== 2) return base
  const history = Array.isArray(data.history)
    ? data.history.map(parseRecord).filter((r): r is SessionRecord => !!r).slice(-HISTORY_SIZE)
    : []
  return {
    version: 2,
    bedVolume: clamp01(data.bedVolume, base.bedVolume),
    sfxVolume: clamp01(data.sfxVolume, base.sfxVolume),
    muted: data.muted === true,
    quality: data.quality === 'low' || data.quality === 'medium' || data.quality === 'high' ? data.quality : base.quality,
    reducedMotion: data.reducedMotion === true,
    hasDived: data.hasDived === true,
    history,
  }
}

/** Append a record, keeping only the most recent fourteen sessions. */
export function appendSession(history: SessionRecord[], record: SessionRecord): SessionRecord[] {
  return [...history, record].slice(-HISTORY_SIZE)
}

export class SaveStore {
  data: SaveData

  constructor(private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | undefined = globalThis.localStorage) {
    let raw: string | null = null
    try {
      raw = this.storage?.getItem(SAVE_KEY) ?? null
    } catch {
      raw = null
    }
    this.data = parseSave(raw)
  }

  update(patch: Partial<SaveData>): void {
    // Mutate in place: the UI keeps a reference to this object for live settings.
    Object.assign(this.data, patch)
    try {
      this.storage?.setItem(SAVE_KEY, JSON.stringify(this.data))
    } catch {
      // Private browsing or quota: the game keeps working with in-memory settings.
    }
  }

  addSession(record: SessionRecord): SessionRecord[] {
    this.data.hasDived = true
    this.data.history = appendSession(this.data.history, record)
    try {
      this.storage?.setItem(SAVE_KEY, JSON.stringify(this.data))
    } catch {
      // in-memory only
    }
    return this.data.history
  }
}
