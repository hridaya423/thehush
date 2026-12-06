/**
 * All gameplay tuning in one place. Gameplay reads `CONFIG`; the immutable `DEFAULT_CONFIG`
 * is the source for Tweak reset/save. Values marked in `tuning.ts` are live-editable.
 */
export const DEFAULT_CONFIG = {
  route: {
    /** Nominal design length in metres. The real spline is scaled to this layout. */
    designLength: 1250,
  },
  voice: {
    /** A sonar pulse every 0.3 s while voiced, plus one on voice onset. */
    pulseInterval: 0.3,
    /** Metres per second a sonar wavefront travels. */
    pulseSpeed: 30,
    /** voiced = db > noiseDb + noiseGate. */
    noiseGate: 8,
    /** targetDb = baseDb + targetOffset. */
    targetOffset: 6,
    /** Above target + strainOffset for strainSeconds shows the soft amber guard. */
    strainOffset: 8,
    strainSeconds: 0.5,
    /** pitch01 spans +/- pitchRangeSemis/2 semitones around the calibrated note. */
    pitchRangeSemis: 14,
    /** Height spans +/- heightMax metres at +/- heightSemis semitones. */
    heightSemis: 7,
    heightMax: 9,
    /** Forward speed = speedBase + speedRange * loud01. */
    speedBase: 3,
    speedRange: 14,
    loudSmoothing: 4.5,
    heightSmoothing: 2.6,
    pitchSmoothing: 9,
  },
  hush: {
    /** Seconds of silence before the vignette begins to close. */
    start: 2.5,
    /** Seconds of silence at which the screen is fully closed. */
    full: 9,
    /** Seconds the black / checkpoint line is held before fading back in. */
    hold: 4,
    /** Extra silent seconds granted after a drift reset so it cannot loop instantly. */
    grace: 4,
  },
  gates: {
    radius: 5,
    perSection: 8,
  },
  jelly: {
    count: 30,
    /** A pulse must carry at least this strength to wake a jellyfish. */
    wakeStrength: 0.8,
    /** Wavefront distance tolerance in metres. */
    wakeRadius: 4,
  },
  kelp: {
    bursts: 4,
    window: 5,
    threshold: 0.8,
    /** Minimum seconds between counted bursts. */
    separation: 0.18,
    partSeconds: 3,
  },
  finale: {
    seconds: 20,
    whales: 5,
  },
  recorder: {
    maxPhrases: 6,
    minPhrase: 0.35,
    preRoll: 0.25,
    postRoll: 0.3,
  },
  audio: {
    /** 12 dB duck of the bed while the player is voiced. */
    duck: 0.25,
  },
} as const

type MutableConfig<T> = {
  -readonly [K in keyof T]: T[K] extends number ? number : T[K] extends object ? MutableConfig<T[K]> : T[K]
}
export const CONFIG: MutableConfig<typeof DEFAULT_CONFIG> = structuredClone(DEFAULT_CONFIG)
