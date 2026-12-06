/**
 * The level is a seeded string of real, reachable platforms. It is pure data so the grammar can
 * be tested without a renderer: 30 slabs, five checkpoint beacons including the start, six echo
 * pickups and a goal lighthouse. The path turns through the abyss instead of running on rails.
 */
import { CONFIG } from './config'
import { canReach, mulberry32 } from './rules'

export type PlatformKind = 'start' | 'stone' | 'lamp' | 'checkpoint' | 'goal'

export type PlatformSpec = {
  id: number
  x: number
  y: number
  z: number
  w: number
  d: number
  h: number
  kind: PlatformKind
  /** 0 for the start; 1..4 for the four lit checkpoints; null for ordinary stone/goal. */
  checkpoint: number | null
  section: number
}

export type EchoSpec = {
  id: number
  platformId: number
  x: number
  y: number
  z: number
}

export type LevelSpec = {
  platforms: PlatformSpec[]
  echoes: EchoSpec[]
  startId: number
  goalId: number
  /** Includes the start platform at index 0. */
  checkpointIds: number[]
  killY: number
  bounds: number
  sections: string[]
}

export function sectionOf(index: number, count: number): number {
  return Math.min(CONFIG.level.sections.length - 1, Math.floor((index / count) * CONFIG.level.sections.length))
}

export function buildLevel(seed = CONFIG.world.seed, count = CONFIG.world.platformCount): LevelSpec {
  const rng = mulberry32(seed)
  const platforms: PlatformSpec[] = []
  const total = Math.max(12, Math.round(count))
  const start: PlatformSpec = {
    id: 0, x: 0, y: 0, z: 0, w: 7.0, d: 7.0, h: 1.2,
    kind: 'start', checkpoint: 0, section: 0,
  }
  platforms.push(start)
  let angle = 0
  let previous = start

  for (let i = 1; i < total; i += 1) {
    const easy = i < 4
    const gap = easy ? 6.6 + rng() * 0.5 : 8.2 + rng() * 1.5
    const lateral = easy ? (rng() * 2 - 1) * 1.4 : (rng() * 2 - 1) * 2.6
    const rise = easy ? rng() * 0.5 : -2.6 + rng() * 2.8
    const checkpoint = i % CONFIG.level.checkpointEvery === 0 && i < total - 2
      ? Math.floor(i / CONFIG.level.checkpointEvery)
      : null
    const goal = i === total - 1
    const w = goal ? 7.0 : checkpoint !== null ? 5.2 : 2.9 + rng() * 1.0
    const d = goal ? 7.0 : checkpoint !== null ? 5.2 : 2.9 + rng() * 1.0
    const h = 0.9 + rng() * 0.5
    let candidate: PlatformSpec = {
      id: i,
      x: previous.x + Math.sin(angle) * gap + Math.cos(angle) * lateral,
      y: previous.y + rise,
      z: previous.z - Math.cos(angle) * gap + Math.sin(angle) * lateral,
      w, d, h,
      kind: goal ? 'goal' : checkpoint !== null ? 'checkpoint' : i % 5 === 3 ? 'lamp' : 'stone',
      checkpoint: goal ? null : checkpoint,
      section: sectionOf(i, total),
    }
    // Keep the grammar honest: if a turn is too wide, pull the candidate back toward the last
    // platform until it sits inside the tested jump envelope.
    let attempts = 0
    while (!canReach(previous, candidate) && attempts < 8) {
      candidate = {
        ...candidate,
        x: previous.x + (candidate.x - previous.x) * 0.86,
        z: previous.z + (candidate.z - previous.z) * 0.86,
        y: previous.y + (candidate.y - previous.y) * 0.86,
      }
      attempts += 1
    }
    platforms.push(candidate)
    previous = candidate
    angle += (rng() * 2 - 1) * (easy ? 0.08 : 0.2)
  }

  const echoes: EchoSpec[] = CONFIG.level.echoPlatforms
    .filter(id => id > 0 && id < platforms.length - 1)
    .map((platformId, index) => {
      const p = platforms[platformId]
      // Echoes hang just past alternating shelf edges at head height: close enough to read,
      // far enough that collecting one is a deliberate lean over the drop.
      const side = index % 2 === 0 ? 1 : -1
      return {
        id: index,
        platformId,
        x: p.x + side * (p.w / 2 + 1.05),
        y: p.y + 1.95,
        z: p.z + (index % 3 - 1) * 0.35,
      }
    })

  const checkpointIds = platforms.filter(p => p.kind === 'start' || p.kind === 'checkpoint').map(p => p.id)
  return {
    platforms,
    echoes,
    startId: 0,
    goalId: total - 1,
    checkpointIds,
    killY: CONFIG.world.killY,
    bounds: CONFIG.world.bounds,
    sections: [...CONFIG.level.sections],
  }
}

export function platformById(level: LevelSpec, id: number): PlatformSpec {
  return level.platforms[Math.max(0, Math.min(level.platforms.length - 1, id))]
}

export function echoById(level: LevelSpec, id: number): EchoSpec | undefined {
  return level.echoes.find(echo => echo.id === id)
}
