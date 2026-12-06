import { CONFIG, DEFAULT_CONFIG } from './config'

type Mode = 'LIVE' | 'NEXT_ACTION' | 'NEXT_RUN'
type Control = {
  id: string
  type: 'number'
  category: string
  label: string
  description: string
  unit: string
  default: number
  min: number
  max: number
  step: number
  applyMode: Mode
  integrity: 'COSMETIC' | 'GAMEPLAY'
}
type Binding = { control: Control; read(): number; write(value: number): void }

const bindings: Binding[] = []
function number(section: 'voice' | 'hush' | 'gates' | 'kelp', key: string, label: string, min: number, max: number, step: number, unit: string): void {
  const values = CONFIG[section] as unknown as Record<string, number>
  const defaults = DEFAULT_CONFIG[section] as unknown as Record<string, number>
  bindings.push({
    control: Object.freeze({
      id: `${section}.${key}`,
      type: 'number',
      category: section === 'voice' ? 'Voice' : section === 'hush' ? 'The Hush' : section === 'gates' ? 'Sheet music' : 'Kelp wall',
      label,
      description: 'Updates this preview immediately.',
      unit,
      default: defaults[key],
      min,
      max,
      step,
      applyMode: 'LIVE',
      integrity: 'GAMEPLAY',
    }),
    read: () => values[key],
    write: value => {
      values[key] = value
    },
  })
}

number('voice', 'speedBase', 'Silent drift speed', 1, 8, 0.5, 'm/s')
number('voice', 'speedRange', 'Voice speed range', 4, 20, 0.5, 'm/s')
number('voice', 'heightMax', 'Pitch steering height', 2, 14, 0.5, 'm')
number('voice', 'pulseInterval', 'Pulse interval', 0.1, 1, 0.05, 's')
number('voice', 'pulseSpeed', 'Wavefront speed', 10, 60, 1, 'm/s')
number('hush', 'start', 'Hush begins', 1, 5, 0.1, 's')
number('hush', 'full', 'Hush fully closed', 4, 15, 0.5, 's')
number('gates', 'radius', 'Gate radius', 3, 8, 0.5, 'm')
number('kelp', 'bursts', 'Bursts to part', 2, 8, 1, '')
number('kelp', 'window', 'Burst window', 2, 10, 0.5, 's')

const byId = new Map(bindings.map(binding => [binding.control.id, binding]))
let requested = Object.fromEntries(bindings.map(({ control }) => [control.id, control.default]))

function valid(values: Record<string, number>): boolean {
  return values['hush.full'] > values['hush.start'] + 0.9
}

export const tuning = {
  unranked: false,
  controls: Object.freeze(bindings.map(binding => binding.control)),
  read() {
    return {
      requested: { ...requested },
      active: Object.fromEntries(bindings.map(binding => [binding.control.id, binding.read()])),
    }
  },
  apply(patch: unknown): void {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('Invalid patch')
    const entries = Object.entries(patch)
    if (entries.length > bindings.length) throw new Error('Invalid patch')
    for (const [id, value] of entries) {
      const control = byId.get(id)?.control
      if (!control || typeof value !== 'number' || !Number.isFinite(value) || value < control.min || value > control.max) throw new Error('Invalid value')
      const steps = (value - control.min) / control.step
      if (value !== control.default && Math.abs(steps - Math.round(steps)) > 1e-7) throw new Error('Invalid increment')
    }
    const candidate = { ...requested, ...patch } as Record<string, number>
    const nextActive = this.read().active
    for (const [id, value] of entries) nextActive[id] = value
    if (!valid(candidate) || !valid(nextActive)) throw new Error('The Hush must fully close at least 0.9 s after it begins')
    requested = candidate
    for (const [id, value] of entries) {
      const binding = byId.get(id)!
      binding.write(value)
    }
  },
  activate(_boundary: 'jump' | 'dash' | 'run'): void {
    // All voice-game controls are live; the boundary exists for the preview adapter.
    void _boundary
  },
}
