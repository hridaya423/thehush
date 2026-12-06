# THE HUSH

A hands-free, voice-controlled deep-sea dive. Your loudness is the light. A held note is how you
swim. A pitch glide is how you steer. At the end, the pod sings back in your own voice.

Built with Three.js, TypeScript and Vite. Every model, light and sound is procedural — there are no
image, model or audio assets to download. English only. No hand controls are required.

## The loop

1. **Sing.** Loudness draws the trench in sonar contours and sets your speed. Pitch bends your
   height through gates shaped like sheet music.
2. **Keep singing.** Silence closes the Hush. Any voiced sound pushes it back out. If it closes, the
   dive restarts at the last woken jellyfish — no death, no score penalty.
3. **Wake the dark.** Thirty jellyfish wake permanently when a strong pulse reaches them. They are
   your checkpoints.
4. **Part the kelp.** Four separate strong bursts inside five seconds open the wall that says
   *"say it loud: I'm on my way."*
5. **The pod answers.** Five whales circle the basin, singing your six longest phrases back at
   0.5, 0.63, 0.75 and 1.0× speed so they stack into a chord.
6. **Read your numbers.** Longest note, time at target, pitch range, voiced time and jellyfish
   woken, with the last seven sessions as small bars.

A dive is designed to last about five minutes.

## Run it

```bash
pnpm install
pnpm dev        # http://localhost:3000
pnpm build      # typecheck + production build + size budget
pnpm test       # pure rules, save, tuning, loop and input tests
pnpm smoke      # built game through title → results in headless Chromium
```

`pnpm smoke` needs Playwright's Chromium (`pnpm exec playwright install chromium`) and writes
screenshots to `shots/`.

## Controls

**Voice (default).** Allow the microphone, then follow the ten-second calibration: two seconds of
quiet, three seconds of a comfortable "ahh", five seconds of listening. No hands after that.

**Keyboard fallback.** *dive with keyboard* on the title. Hold **Space** to sing at target loudness;
**↑** and **↓** bend the pitch. This is for testing and for a dead microphone. It is not a second
control scheme for normal play.

**Pause.** **P** or **Escape**. Escape also closes Settings and Sources. The game pauses itself
when the tab is hidden.

## Mapping to the therapy

| Therapy idea | In the game |
| --- | --- |
| Loudness is hard to hear | Loudness is the only light and the only speed |
| Sustained "ah" | A held note carries you forward |
| Pitch glides | Pitch is height; the gates spell the glide |
| Functional phrases | The kelp wall asks for the phrase; the pod sings your recorded voice |
| Homework is boring | A five-minute dive with a tension loop and a finale |
| Tremor makes hands unreliable | No hand controls at all; keyboard only as a fallback |

The pitch: around nine in ten people with Parkinson's develop a quiet voice. Loud-voice therapy
works, but it is repetitive and it is hard to hear yourself. THE HUSH makes the drill the game.

## Privacy

- The microphone is read with the Web Audio API and processed on this device.
- Voice audio is never uploaded, never sent to a server, and never written to disk.
- The six longest phrases are `AudioBuffer`s in memory only and disappear when the tab closes.
- Session numbers and settings live in `localStorage` under `thehush.save.v2`.
- There are no analytics, trackers, external fonts, CDNs or network requests after the page loads.

The first screen says this before the microphone prompt. The results card repeats the medical
disclaimer.

## Architecture

| Path | Responsibility |
| --- | --- |
| `src/game/game.ts` | State machine: calibration, playing, Hush, finale, results; voice→world rules |
| `src/game/voice.ts` | `getUserMedia` constraints, `AnalyserNode`, autocorrelation pitch, median-5, phrase recorder |
| `src/game/rules.ts` | Pure calibration mapping, Hush envelope, stats, burst window, level layout |
| `src/game/world.ts` | Procedural trench, skeleton, gates, jellyfish, kelp, whales, sonar pulses |
| `src/game/shaders.ts` | Pulse loop, contour terrain, snow, gates, bones, jellyfish, kelp |
| `src/game/pulses.ts` | Twelve recyclable `Vector4` wavefront slots |
| `src/game/path.ts` | Arc-length Catmull-Rom dive route |
| `src/game/config.ts` | All gameplay constants and defaults |
| `src/game/tuning.ts` | Dev-only live controls for voice, Hush, gates and kelp |
| `src/engine/audio.ts` | Procedural bed and events, limiter, 12 dB duck, optional Mirelo bed |
| `src/engine/renderer.ts` | Renderer, quality presets, sanitize pass, exact bloom recipe |
| `src/engine/save.ts` | Versioned local settings and fourteen-session history |
| `src/engine/loop.ts` | Fixed 60 Hz simulation with interpolated rendering |
| `src/engine/input.ts` | Keyboard/gamepad/touch action state (keyboard fallback) |
| `src/ui/ui.ts`, `src/styles/main.css` | Black high-contrast screens, HUD, settings, sources, results |
| `docs/BRIEF.md` | The original brief this build follows |
| `docs/MIRELO.md` | Optional video-to-SFX integration and why the shipped bed is procedural |

Gameplay state changes only in `step()`; rendering reads it. `rules.ts` has no Three.js or DOM
imports and is unit tested. UI strings are direct English constants in `ui.ts`; there is no runtime
i18n layer.

## Accessibility and comfort

- Hands-free by design; keyboard fallback available.
- High contrast, no red, no flashing. Full-screen brightness changes are ramps of 300 ms or longer.
- No fail state, no jump scares, no score penalty for a missed gate.
- Soft amber strain guard if you push more than 8 dB above your target for half a second:
  *"easy. loud, not strained."*
- Reduce camera motion and low/medium/high graphics in Settings.
- Pause is always one key away.

## Development notes

- The Vite dev server includes the Manus preview tuning bridge (`scripts/manus-tuning/`). It is
  DEV-only; production builds exclude it.
- `window.__game` exposes read-only test handles (`game`, `ui`, `save`, `voice`, `audio`, `renderer`,
  `input`) for the smoke test.
- Build budget: JavaScript is 0.16 MB gzipped; fonts are 1.0 MB. There are no binary game assets.
- Quality presets: low 0.85× / no AA, medium 1× / AA, high 1.35× / AA. Bloom is always on, with
  the brief's exact `0.9 / 0.6 / 0.1` recipe.

## Credits and honesty

Built with [Three.js](https://threejs.org/) (MIT). Type: ManusCC0 (CC0 1.0). All geometry, light
and sound are procedural; no AI-generated images or voices are shipped.

Inspired by loud-voice therapy and the structure of LSVT LOUD. **Not affiliated with or endorsed
by LSVT Global.** Nobody with Parkinson's has tested this build yet. It is a practice companion,
not a medical device, and not a replacement for a speech and language therapist. If you have
Parkinson's, talk to your speech and language therapist before using it.

Sources: [Stanford Medicine — speech therapy in Parkinson's](https://med.stanford.edu/parkinsons/treating-PD/speech-therapy),
[Northwestern Medicine — LSVT LOUD / SPEAK OUT](https://nm.org/conditions-and-care-areas/rehabilitation-services/speech-therapy/Components/specialty-treatments-and-services/LSVT%20LOUD-SPEAK%20OUT),
[ASHA — value of the SLP in Parkinson's (PDF)](https://www.asha.org/siteassets/ebp/value-of-slp-in-treating-people-with-parkinsons-factsheet.pdf).
