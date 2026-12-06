> **Historical brief.** This was the original voice-dive concept. The shipped game is now a 3D
> sonar platformer: physical jumps, a limited sonar pulse that reveals platform edges, no
> microphone and no on-rails path. See `docs/SONAR_PLATFORMER.md` and `README.md` for the current
> design. The voice/calibration/therapy mechanics below are superseded and are not implemented.

Uniform arrays are 12 `THREE.Vector4` each, initialised with `w = -1`. Recycle the oldest slot. The marine snow uses the same pulse loop with `ink = 1.0`, so snow only sparkles inside a passing wavefront. Add `EffectComposer` with `UnrealBloomPass` (strength 0.9, radius 0.6, threshold 0.1).

**Microphone.** Request it with automatic gain control OFF, otherwise loudness cannot be measured:

navigator.mediaDevices.getUserMedia({
  audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false }
});

Use an `AnalyserNode` with `fftSize = 2048` and `getFloatTimeDomainData`. Each frame compute `db = 20 * Math.log10(rms)` and the pitch with this function:

function detectPitch(buf, sampleRate) {
  let rms = 0;
  for (let i = 0; i < buf.length; i++) rms += buf[i] * buf[i];
  if (Math.sqrt(rms / buf.length) < 0.01) return -1;
  const minLag = Math.floor(sampleRate / 600);
  const maxLag = Math.floor(sampleRate / 70);
  const n = buf.length - maxLag;
  const corr = new Float32Array(maxLag + 1);
  let best = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let c = 0, e1 = 0, e2 = 0;
    for (let i = 0; i < n; i++) {
      c += buf[i] * buf[i + lag];
      e1 += buf[i] * buf[i];
      e2 += buf[i + lag] * buf[i + lag];
    }
    corr[lag] = c / (Math.sqrt(e1 * e2) + 1e-9);
    if (corr[lag] > best) best = corr[lag];
  }
  if (best < 0.8) return -1;
  for (let lag = minLag; lag <= maxLag; lag++) {
    if (corr[lag] >= best * 0.95) return sampleRate / lag; // shortest strong lag avoids octave errors
  }
  return -1;
}

Smooth pitch with a median of the last 5 valid readings.

**Calibration (10 seconds, on first click).** Black screen, one line of small mono text at a time:

1. "stay quiet" for 2 s. Store `noiseDb` (average).
2. "say ahh in your normal voice" for 3 s. Store `baseDb` (average while voiced) and `baseHz` (median pitch).

Then:

- `voiced = db > noiseDb + 8`
- `targetDb = baseDb + 6`
- `loud01 = clamp((db - (noiseDb + 8)) / (targetDb - (noiseDb + 8)), 0, 1)`
- `semis = 12 * log2(hz / baseHz)`
- `pitch01 = clamp(semis / 14 + 0.5, 0, 1)`

**Controls. There are no hand controls.**

- Forward speed along the path: `3 + 14 * loud01` m/s, smoothed. In silence it decays to a slow drift.
- Height: `clamp(semis / 7, -1, 1) * 9` m above or below the path centre, smoothed. Higher note rises, lower note dives.
- While voiced, emit a sonar pulse from the camera every 0.3 s, plus one immediately at voice onset, with the current `loud01` and `pitch01`.
- Bank the camera slightly into turns. Field of view 75.

**Keyboard fallback for testing and for a dead mic:** hold Space = voiced at target loudness, ArrowUp and ArrowDown bend pitch.

**Done when:** the page is black, I make a sound, a ring of light races away from me and draws the trench in contour lines, and holding a note carries me forward through the whale skeleton. 60 fps on a laptop.

---

## PROMPT 2: the loop

Keep everything from before. Add the game.

**Silence is what hunts you.** Add "the Hush": a black vignette that closes in from the screen edges whenever the player is silent for more than 2.5 s, fully closed at 9 s. Any voiced sound pushes it back out within 1 s. If it closes, fade to black and restart at the last woken jellyfish with the line "you drifted. your last light is still here." No death, no score penalty, no red, no jump scares.

**Jellyfish are permanent light.** Place 30 along the route (a pulsing bell from a half sphere plus thin tendrils). A jellyfish wakes when a pulse with `strength >= 0.8` reaches it, then glows forever with its own emissive colour and bobs gently. Woken jellyfish are checkpoints. Quiet pulses pass over them and leave them asleep.

**The level is the sheet music.** Place ring gates (thin torus, 5 m radius) along the path. Their heights spell the exercise, so reading the gates tells the player what to sing. Build four sections, separated by 8 s of open water:

1. **Long hold:** 8 gates in a straight level line, 1 s apart at full speed. One steady note, held.
2. **Glide up:** 8 gates rising from -8 m to +8 m.
3. **Glide down:** 8 gates falling from +8 m to -8 m.
4. **Kelp wall:** a dense curtain of kelp across the trench with floating text "say it loud: I'm on my way." It parts when the mic hears 4 or more separate voiced bursts at `loud01 >= 0.8` within 5 s.

A gate chimes and flares when the camera passes through it. Missing one costs nothing. Rock and kelp never stop the player; touching a wall just nudges them back toward the centre.

**Do not reward shouting.** If `db > targetDb + 8` for more than 0.5 s, tint the screen edge soft amber and show "easy. loud, not strained." Pulses get no stronger above target.

**Done when:** I can play start to end with only my voice, the dark closes when I stop, and jellyfish I woke stay lit behind me.

---

## PROMPT 3: the pod, the ending, the proof

**Record the player.** With a `MediaRecorder` or an `AudioWorklet`, keep the player's 6 longest voiced phrases as in-memory `AudioBuffer`s. Never upload them, never write them to disk, drop them when the tab closes.

**The pod answers.** Before each of the four sections, a distant pod call arrives from ahead: an amber sonar pulse (`uPulseB.z = 1`) that sweeps toward the camera and briefly lights the gates of the coming section, so the player sees the shape they are about to sing. While a pod call is audible, ignore mic input (this also stops the speakers triggering the game).

**Finale.** After the kelp wall the trench opens into a huge dark basin. Five whales (elongated noise-shaped capsules with flukes, 15 to 25 m long) circle the player. They sing with the player's own recorded phrases, played back at `playbackRate` 0.5, 0.63, 0.75 and 1.0 so they stack into a chord, each one firing amber pulses from that whale's position. The whole basin lights up from their calls. Hold for 20 s, then fade.

**Results card.** White mono text on black, big numbers:

- longest held note, in seconds
- time at or above target loudness, in seconds and as a percentage of voiced time
- pitch range, lowest to highest in Hz and in semitones
- total voiced time
- jellyfish woken, out of 30

Save each session's numbers with a date in `localStorage` and show the last 7 as small bars under each number.

**Responsibility.** First screen, before the mic prompt: "This game listens to your voice to play. Sound is processed on this device and never leaves it." Footer on the results card: "A practice companion. Not a medical device and not a replacement for a speech and language therapist." Add a pause key (P). No flashing: cap full-screen brightness changes to slow ramps of 300 ms or longer.

---

## PROMPT 4: sound, with Mirelo

Record five silent 10 s clips from the game: (1) a sonar pulse crossing the trench, (2) swimming through the whale skeleton, (3) a jellyfish waking, (4) the kelp wall parting, (5) the finale basin. Send each to Mirelo video-to-SFX (`POST https://api.mirelo.ai/v3/video-to-sfx/generations`, bearer key, body `{"model": ..., "duration_ms": 10000, "input": {"video": {"type": "url", "url": ...}}}`; check https://mirelo.ai/api-docs for the exact fields). Use the results as the ambience bed and the event sounds. Keep all game audio below -18 dB so it does not fight the player's voice, and duck it by 12 dB while the player is voiced.

---

## The pitch (30 seconds)

"Around nine in ten people with Parkinson's develop a quiet voice. The treatment works, and it is brutal: an hour of loud 'ahh' drills, four days a week for a month, plus homework. People quit because it is boring and because they cannot hear that they are quiet. So we made the drill the game. Your loudness is the light. A held note is how you swim. A pitch glide is how you steer. No hands, because tremor. And at the end, the pod sings back in your own voice."

## How it maps to the judging sheet

| Criterion | Weight | What to point at |
| --- | --- | --- |
| Fun and playability | 30% | Sing, see, swim, breathe, the dark closes. A 10 s loop with real tension and no hands. |
| Purpose embedded | 30% | Loudness = light. Sustained note = propulsion. Pitch glide = steering. Phrase = gate. Remove the therapy and no game is left. |
| Player fit and benefit | 15% | Hands-free for tremor, high contrast, 5-minute sessions, results card with the numbers a therapist tracks. |
| Originality and craft | 15% | Silence is the threat, the level is sheet music, the ending is a choir of you. |
| Reliability and responsibility | 10% | Audio never leaves the device, strain guard, no fail state, no flashing, keyboard fallback, honest "not a medical device" line. |

## Demo script (90 seconds)

1. Hands up, visibly off the keyboard. Screen is black.
2. Whisper. A weak ring, almost nothing. "This is what a quiet voice gets you."
3. One full "ahh". The trench draws itself and you fly through the ribs.
4. Glide up through the rising gates.
5. Ask the whole room to sing one note with you. The entire trench lights.
6. Cut to the finale: your own voice comes back as a chord. Say nothing over it.
7. Results card. One sentence on who it is for.

## Check before you say it on stage

- "Up to 89% of people with Parkinson's have speech or voice changes" and "16 one-hour sessions, four a week for four weeks" are confirmed by the sources below.
- That the drills are sustained "ah", pitch glides and functional phrases is from my memory of the LSVT LOUD protocol, not from a page I read today. Confirm on lsvtglobal.com.
- Do not say "LSVT" as if endorsed. Say "inspired by loud-voice therapy".
- Nobody with Parkinson's has tested this. Say so if asked.

Sources: https://med.stanford.edu/parkinsons/treating-PD/speech-therapy · https://nm.org/conditions-and-care-areas/rehabilitation-services/speech-therapy/Components/specialty-treatments-and-services/LSVT%20LOUD-SPEAK%20OUT · https://www.ASHA.org/siteassets/ebp/value-of-slp-in-treating-people-with-parkinsons-factsheet.pdf