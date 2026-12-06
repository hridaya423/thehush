/**
 * All sonar-platformer tuning in one place. Gameplay reads `CONFIG`; the immutable
 * `DEFAULT_CONFIG` is the source for the Tweak reset/save. Values marked in `tuning.ts`
 * are live-editable in the development preview.
 */
export const DEFAULT_CONFIG = {
  world: {
    seed: 20261206,
    platformCount: 42,
    /** Falling below this world height starts the gentle Hush reset. */
    killY: -46,
    /** How far the generated route may wander from the origin. */
    bounds: 180,
  },
  player: {
    radius: 0.38,
    height: 1.35,
    walkSpeed: 6.2,
    runSpeed: 8.4,
    groundAccel: 44,
    airAccel: 19,
    friction: 13,
    gravity: 26,
    jumpSpeed: 10.5,
    coyoteTime: 0.12,
    jumpBuffer: 0.14,
    maxFall: 32,
    stepUp: 0.22,
  },
  sonar: {
    maxCharges: 3,
    pulseSpeed: 14,
    pulseLife: 3.2,
    cooldown: 0.16,
    /** A safe landing returns one spent ping. */
    landingRefund: 1,
    /** Standing still on solid ground recharges one ping this often. */
    rechargeSeconds: 3.5,
    /** A recharge only advances while horizontal speed is below this. */
    rechargeSpeed: 1.2,
    /** Echo pickups restore one charge and glow briefly. */
    echoRadius: 1.6,
  },
  camera: {
    fov: 72,
    distance: 7.4,
    height: 1.3,
    pitch: 0.27,
    minPitch: -0.08,
    maxPitch: 0.82,
    follow: 8,
    align: 1.5,
    alignDelay: 1.2,
    sensitivity: 1,
  },
  level: {
    checkpointEvery: 8,
    echoPlatforms: [4, 11, 18, 25, 33, 37],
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
