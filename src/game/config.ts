/**
 * All sonar-platformer tuning in one place. Gameplay reads `CONFIG`; the immutable
 * `DEFAULT_CONFIG` is the source for the Tweak reset/save. Values marked in `tuning.ts`
 * are live-editable in the development preview.
 */
export const DEFAULT_CONFIG = {
  world: {
    seed: 20261206,
    platformCount: 30,
    /** Falling below this world height starts the gentle Hush reset. */
    killY: -46,
    /** How far the generated route may wander from the origin. */
    bounds: 180,
  },
  player: {
    radius: 0.38,
    height: 1.35,
    walkSpeed: 6.2,
    runSpeed: 9.4,
    groundAccel: 44,
    airAccel: 19,
    friction: 13,
    gravity: 26,
    jumpSpeed: 11.2,
    /** Releasing jump early cuts upward speed to this fraction. */
    jumpCut: 0.62,
    /** Falling is slightly heavier than rising so landings feel decisive. */
    fallGravity: 31,
    coyoteTime: 0.12,
    jumpBuffer: 0.14,
    maxFall: 32,
    stepUp: 0.22,
  },
  sonar: {
    maxCharges: 3,
    pulseSpeed: 16,
    pulseLife: 3.2,
    cooldown: 0.16,
    /** New shelves in a row needed before the water returns a pulse. */
    chainNeed: 3,
    /** Pulses returned when the resonance chain completes. */
    chainBonus: 1,
    /** Standing still on solid ground recharges one ping this often. */
    rechargeSeconds: 3.5,
    /** A recharge only advances while horizontal speed is below this. */
    rechargeSpeed: 1.2,
    /** Echo pickups restore one charge and glow briefly. */
    echoRadius: 1.6,
  },
  camera: {
    fov: 72,
    distance: 8.2,
    height: 1.4,
    pitch: 0.27,
    minPitch: -0.08,
    maxPitch: 0.82,
    follow: 8,
    align: 1.5,
    alignDelay: 1.2,
    sensitivity: 1,
  },
  level: {
    checkpointEvery: 6,
    echoPlatforms: [4, 9, 15, 20, 24, 27],
    sections: ['the shelf', 'the blue stair', 'the long dark', 'the beacon'],
  },
} as const

type MutableConfig<T> = {
  -readonly [K in keyof T]: T[K] extends number ? number
    : T[K] extends string ? string
    : T[K] extends readonly (infer U)[] ? MutableConfig<U>[]
    : T[K] extends object ? MutableConfig<T[K]>
    : T[K]
}
export const CONFIG = structuredClone(DEFAULT_CONFIG) as unknown as MutableConfig<typeof DEFAULT_CONFIG>
