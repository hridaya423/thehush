import { CONFIG, DEFAULT_CONFIG } from './config'

type Mode = 'LIVE' | 'NEXT_ACTION' | 'NEXT_RUN'
type Section = 'player' | 'sonar' | 'camera'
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
const categories: Record<Section, string> = { player: 'Diver physics', sonar: 'Sonar economy', camera: 'Camera' }

function number(section: Section, key: string, label: string, min: number, max: number, step: number, unit: string): void {
  const values = CONFIG[section] as unknown as Record<string, number>
  const defaults = DEFAULT_CONFIG[section] as unknown as Record<string, number>
  bindings.push({
    control: Object.freeze({
      id: `${section}.${key}`,
      type: 'number',
      category: categories[section],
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
    write: value => { values[key] = value },
  })
}

number('player', 'walkSpeed', 'Walk speed', 3, 9, 0.1, 'm/s')
number('player', 'runSpeed', 'Run speed', 5, 13, 0.1, 'm/s')
number('player', 'jumpSpeed', 'Jump impulse', 6, 16, 0.1, 'm/s')
number('player', 'gravity', 'Gravity', 12, 45, 0.5, 'm/s²')
number('player', 'stepUp', 'Step-up height', 0, 0.6, 0.02, 'm')
number('player', 'jumpCut', 'Jump release cut', 0.1, 1, 0.05, '×')
number('sonar', 'maxCharges', 'Carried pulses', 1, 6, 1, '')
number('sonar', 'pulseSpeed', 'Wavefront speed', 8, 32, 0.5, 'm/s')
number('sonar', 'pulseLife', 'Wavefront life', 1.5, 6, 0.1, 's')
number('sonar', 'chainNeed', 'Resonance chain', 1, 6, 1, 'shelves')
number('sonar', 'rechargeSeconds', 'Still recharge', 1, 8, 0.1, 's')
number('camera', 'distance', 'Follow distance', 4, 12, 0.1, 'm')
number('camera', 'height', 'Follow height', 0, 3, 0.1, 'm')
number('camera', 'follow', 'Follow smoothing', 2, 16, 0.5, '')

const byId = new Map(bindings.map(binding => [binding.control.id, binding]))
let requested = Object.fromEntries(bindings.map(({ control }) => [control.id, control.default]))

function valid(values: Record<string, number>): boolean {
  return values['player.runSpeed'] >= values['player.walkSpeed'] + 0.5 && values['sonar.pulseLife'] > 0.5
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
    if (!valid(candidate) || !valid(nextActive)) throw new Error('Run speed must exceed walk speed and pulses need a life above 0.5 s')
    requested = candidate
    for (const [id, value] of entries) byId.get(id)!.write(value)
  },
  activate(_boundary: 'jump' | 'dash' | 'run'): void {
    void _boundary
  },
}
