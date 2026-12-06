# THE HUSH

**Play:** https://thehush-rawwvas8.manus.game/ · **Demo:** https://files.manuscdn.com/user_upload_by_module/session_file/119219134/NAznCsUmsImzctDz.mp4

A 3D sonar platformer in the dark. You are a diver on a chain of drowned shelves. Space leaps;
**E** sends a pulse. The wavefront draws the edges of every platform it touches, and then the dark
takes them back. Three pulses is all you carry. Reach the beacon.

Built with Three.js, TypeScript and Vite. Every model, light and sound is procedural — there are no
image, model or audio assets to download. Keyboard and mouse. English only.

## The loop

1. **Jump.** Real movement: acceleration, gravity, coyote time, jump buffering, variable jump
   height, step-up and head bumps. The route is thirty small islands with three to five metres of
   open black between their edges, so most crossings are one committed leap.
2. **Pulse.** **E**, **F** or a left click sends a pulse; Space is only a leap. The ring travels at
   16 m/s for 3.2 seconds and lights the rim of each platform as it passes — edges first, faces
   only faintly. A short afterglow stays on every edge the wave has touched, so the ping leaves a
   map you can read for a beat instead of a flicker.
3. **Spend carefully.** You carry three pulses. Standing still recharges one every 3.5 seconds.
   Three new shelves in a row return one pulse; a checkpoint jellyfish refills all three. Six
   shelves hide a pale echo that gives one back. The first descent teaches all of this in four
   short, contextual lines, then gets out of the way.
4. **Fall softly.** There is no fail state. The Hush closes, the screen goes black, and the diver
   returns to the last checkpoint jellyfish with *"you slipped. the dark returns you."*
5. **Reach the light.** The last platform carries the beacon: a white jelly, a ring and a shaft of
   light. The results card records time,
   platforms read, pings, falls, jellyfish found and echoes collected, keeps your best crossing and
   draws your recent runs as small bars.

A crossing is designed to last about six to ten minutes. On a phone, a virtual stick moves the
diver, dragging the water looks around, and separate **leap** and **pulse** buttons keep the two
verbs apart.

## Run it

```bash
pnpm install
pnpm dev        # http://localhost:3000
pnpm build      # typecheck + production build + size budget
pnpm test       # pure rules, physics, save, tuning, input and loop tests
pnpm smoke      # built game through title → results in headless Chromium
```

`pnpm smoke` needs Playwright's Chromium (`pnpm exec playwright install chromium`) and writes
screenshots to `shots/`.

## Controls

| Input | Action |
| --- | --- |
| **W A S D** / arrow keys | Move |
| Mouse | Look (click the canvas to capture the pointer) |
| **Space** | Leap; hold for height |
| **E** / **F** / left click | Send a sonar pulse |
| **Shift** | Run |
| **P** / **Escape** | Pause; Escape also closes Settings and Sources |
| **Enter** | Confirm |

A gamepad works with the same actions (A jump, X/RB scan, Start pause). The game pauses itself
when the tab is hidden. The title's control list adapts to touch devices.

## The sonar language

The pulse is the only reliable way to read the level. Each platform is an instanced slab with a
true box-edge rim: the shader computes the distance to the nearest edge from the box half-extents,
so the wavefront traces the outline of the top face rather than glowing the whole slab. A separate
`LineSegments` layer draws the twelve box edges and brightens with the passing wave.

Three charges make the level a resource puzzle, not a memory test. The opening pulse is free, so
the first crossing teaches the language without spending a charge. From there the economy is:

- three carried pulses, one every 3.5 seconds while nearly still;
- one returned after three new shelves in a row, tracked as resonance dots in the HUD;
- all three refilled at a checkpoint jellyfish;
- one from each echo;
- one from the goal — which ends the run anyway.

The HUD shows the charges as three pips, a recharge track, the current section, the platform count,
the crossing timer, checkpoints, echoes and depth. When the lungs are empty the hint changes to
*"empty. stand still — the water gives one back."*

## Level

The course is generated from seed `20261206`: 30 platforms in four sections, with centre-to-centre
gaps of 6.6–9.7 m, edge-to-edge gaps of about 3.0–4.4 m and rises of −2.6 to +0.5 m. Most islands
are 2.9–3.9 m across, so the black between them is wide enough to read as a decision. Reachability
is checked against the actual run speed, jump impulse and gravity with a 25% safety margin.

Checkpoint jellyfish sit at platforms 0, 6, 12, 18 and 24; six echoes hang off the edges of 4, 9,
15, 20, 24 and 27; the beacon is platform 29. Every fifth stone shelf is a self-lit lamp — a
landmark you can steer by without spending a pulse. The same seed always produces the same course.

## Privacy

- There is no microphone. The game never asks for permission and never listens.
- Settings and run history live in `localStorage` under `thehush.save.v3`. A version-2 save keeps
  its settings but discards the old voice-session history.
- There are no accounts, analytics, trackers, external fonts or CDNs.
- One optional network request exists: if a Mirelo ambience loop is configured at build time, the
  game fetches that audio file once. Without it, every sound is synthesized in the browser.

The title screen and the Sources panel both say this. The Sources panel also carries the line
*"Not a medical device. THE HUSH is a game about attention and the dark, not a diagnosis,
treatment or substitute for care."*

## Architecture

| Path | Responsibility |
| --- | --- |
| `src/game/game.ts` | Modes attract/playing/paused/hush/results; sonar economy, checkpoints, echoes, goal, results, debug hooks |
| `src/game/player.ts` | Pure `PlayerBody` physics (acceleration, gravity, coyote time, jump buffer, step-up, substeps) and the diver mesh |
| `src/game/level.ts` | Seeded 30-platform grammar, lamp/checkpoint/echo/goal placement, reachability |
| `src/game/rules.ts` | Pure charge spending, recharge, resonance chain, platform landing rules |
| `src/game/camera.ts` | Third-person follow camera with mouse look, auto-align and reduced-motion mode |
| `src/game/world.ts` | Instanced slabs and edges, five checkpoint jellies, beacon, echoes, background jellies, rocks, snow, burst pool |
| `src/game/shaders.ts` | Sonar GLSL: platform rim, box edges, terrain, snow, beacon, echo and jelly materials |
| `src/game/pulses.ts` | Four recyclable `Vector4` wavefront slots |
| `src/game/config.ts` | All gameplay constants and defaults |
| `src/game/tuning.ts` | Dev-only live controls for twelve platformer values |
| `src/engine/audio.ts` | Procedural bed and events (ping, jump, land, splash, recharge, collect, wake, goal, UI), limiter, optional Mirelo bed |
| `src/engine/renderer.ts` | Renderer, quality presets, sanitize pass, exact bloom recipe |
| `src/engine/save.ts` | Versioned local settings and fourteen-run history |
| `src/engine/loop.ts` | Fixed 60 Hz simulation with interpolated rendering |
| `src/engine/input.ts` | Keyboard/mouse/gamepad/touch action state |
| `src/ui/ui.ts`, `src/styles/main.css` | Black high-contrast screens, HUD, settings, sources, results |
| `docs/SONAR_PLATFORMER.md` | Design plan and contract for the rewrite |
| `docs/MIRELO.md` | Optional video-to-SFX integration and why the shipped bed is procedural |

Gameplay state changes only in `step()`; rendering reads it. `rules.ts`, the physics in
`player.ts` and `level.ts` have no Three.js or DOM imports and are unit tested. UI strings are
direct English constants in `ui.ts`; there is no runtime i18n layer.

## Tests

`pnpm test` runs 57 tests:

- `rules.test.ts` — spending, recharge, resonance chains, lamp and echo placement, landing rules;
- `physics.test.ts` — held vs tapped jump height, coyote time, jump buffer, step-up, head bumps, slopes;
- `save.test.ts` — v3 schema, v2 settings migration, history trimming;
- `tuning.test.ts` — live tuning bounds and defaults;
- `input.test.ts` — keyboard/mouse/touch action mapping, including left click → scan;
- `loop.test.ts` — fixed-step accumulation and interpolation.

`pnpm smoke` drives the production build through the title, a jump and two pings, a checkpoint
refill, a scripted fall into the Hush and exact respawn line, the goal and results, the sources
panel, a restart and pause/settings/resume, plus a phone-sized layout pass.

## Accessibility and comfort

- No fail state, no jump scares, no score penalty for a fall.
- High contrast, no red, no flashing. Full-screen brightness changes are ramps of 300 ms or longer.
- Reduce camera motion, mouse sensitivity, invert Y, ambience/effects volume and mute in Settings.
- Low/medium/high graphics presets.
- Pause is always one key away; the game pauses when the tab is hidden.

## Development notes

- The Vite dev server includes the Manus preview tuning bridge (`scripts/manus-tuning/`). It is
  DEV-only; production builds exclude it.
- `window.__game` exposes test handles (`game`, `ui`, `save`, `audio`, `renderer`, `input`,
  `setPaused`) for the smoke test.
- Debug hooks on the game: `debugTeleport(id)`, `debugPing()`, `debugFinish()`, `debugFall()`.
- Build budget: JavaScript is 0.16 MB gzipped; fonts are 0.11 MB. There are no binary game assets.
- Quality presets: low 0.85× / no AA, medium 1× / AA, high 1.35× / AA. Bloom is always on at
  `0.62 / 0.48 / 0.18`.

## Credits and honesty

Built with [Three.js](https://threejs.org/) (MIT). Type: ManusCC0 (CC0 1.0). All geometry, light
and sound are procedural; no AI-generated images or voices are shipped.

THE HUSH is a game, not a medical device and not a substitute for care. It makes no claim about
any health condition, and no clinical population has tested this build.
