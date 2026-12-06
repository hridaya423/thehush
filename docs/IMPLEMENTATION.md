# THE HUSH — implementation notes

Current design: `docs/SONAR_PLATFORMER.md`. `docs/BRIEF.md` is the original voice-dive brief and is
kept only as history; its voice, calibration and kelp-gate mechanics are not in this build.

## Shape of the build

> **Shipped update:** Space is leap only (hold for height); E/F/left click sends the pulse. See
> `README.md` and `DESIGN_NOTES.md` for the 30-shelf level, tutorial and current tuning.

A third-person 3D platformer. The diver has mass, acceleration, gravity and a real jump. Space does
two things at once — leap and emit a sonar pulse. The pulse is a travelling wavefront in a shader
uniform; as it passes a platform, the platform's box-edge rim lights and then fades. Three charges,
recharged by standing still, by first-time landings, by checkpoint jellyfish and by echoes. Falling
plays the Hush, fades to black and respawns at the last checkpoint. The goal is a lighthouse; the
results card records the crossing and keeps a local history.

No microphone, no calibration, no voice analysis, no therapy framing, no on-rails path.

## Modules

- `src/game/config.ts` — all constants: movement, sonar economy, level grammar, camera, render,
  audio. Twelve of them are exposed through the DEV tuning panel.
- `src/game/rules.ts` — pure rules: charge spending, recharge tick, landing refund, `canReach`,
  seeded `mulberry32`, time formatting. No Three.js or DOM.
- `src/game/level.ts` — seeded 42-platform grammar, checkpoint/echo/goal placement, section names.
  Pure; no Three.js.
- `src/game/player.ts` — `PlayerBody` pure physics (walk/run acceleration, gravity, coyote time,
  jump buffer, step-up, head bump, terminal velocity, substeps) plus the procedural diver mesh.
- `src/game/pulses.ts` — four `Vector4` pulse slots (`xyz` origin, `w` start time), oldest
  recycled; `active(time)` for tests.
- `src/game/shaders.ts` — sonar GLSL. The platform material is instanced; the rim is
  `min` of the pairwise maximum face distances from the box half-extents, so only true box edges
  glow. Edge `LineSegments`, terrain, snow, beacon, echo and jelly materials also sample pulses.
- `src/game/world.ts` — instanced slabs and edge lines, five checkpoint jellies (including the
  start), lighthouse goal, six echo octahedra, background jellies, rocks, snow, landing burst pool.
- `src/game/camera.ts` — third-person follow with mouse look, collision-free boom, auto-align and a
  reduced-motion mode.
- `src/game/game.ts` — modes `attract | playing | paused | hush | results`; sonar economy,
  checkpoint refills, echo pickups, goal detection, Hush/respawn, results, debug hooks.
- `src/game/tuning.ts` — DEV-only live bindings for twelve platformer values.
- `src/engine/input.ts` — one action state from keyboard, pointer lock, gamepad and touch.
  Actions: `jump`, `sprint`, `scan`, `pause`, `confirm`, `back`, `interact`.
- `src/engine/audio.ts` — procedural bed and events: ping, jump, land, splash, recharge, collect,
  wake, goal, UI. No voice processing and no ducking.
- `src/engine/save.ts` — `thehush.save.v3`: settings, best time, best platforms, completed flag,
  fourteen-run history. A v2 save migrates settings and discards the old voice-session history.
- `src/engine/renderer.ts` — EffectComposer → RenderPass → SanitizeShader (NaN→0, clamp 12) →
  UnrealBloomPass(0.62, 0.48, 0.18) → OutputPass.
- `src/engine/loop.ts` — fixed 60 Hz simulation, interpolated render.
- `src/ui/ui.ts` — title, HUD with charge pips/recharge track, pause, settings, sources, results
  with recent-run bars. `src/styles/main.css` — black/high-contrast mono design.
- `src/main.ts` — wiring, pointer lock, pause handling, `input.endFrame()` after render,
  `window.__game = { game, ui, save, audio, renderer, input, setPaused }`.

Deleted from the voice build: `src/game/voice.ts`, `src/game/path.ts`.

## Key constants

- Walk 6.2 m/s, run 8.4 m/s, gravity 26 m/s², jump 10.5 m/s (apex ≈ 2.1 m), radius 0.38,
  height 1.35, step-up 0.22, terminal 32 m/s, kill plane −46 m.
- Sonar: speed 14 m/s, life 3.2 s, three charges, recharge 3.5 s below 1.2 m/s, cooldown 0.16 s,
  landing refund 1, free opening pulse.
- Level: seed 20261206, 42 platforms, checkpoints 0/8/16/24/32, echoes 4/11/18/25/33/37, goal 41,
  gaps 5.1–6.8 m, rise −2.4 to +0.8 m, reachability margin 0.75.
- Camera: third-person boom, mouse sensitivity 0.3–2, invert Y, reduced-motion option.
- Save: version 3, key `thehush.save.v3`, history 14 records (last seven drawn as bars).

## State machine

`attract` → `startRun()` → `playing`. Space calls `jump()` and `ping()`; E/F/left click calls
`ping()` only. `ping()` spends a charge unless forced (opening pulse), spawns a pulse at the diver
and plays the ping sound. Landing on a platform with `id > maxPlatform` refunds a charge and updates
the checkpoint if it is a jelly platform. `debugFall()` / leaving the course enters `hush`, fades,
then respawns at the checkpoint with all charges. Reaching the goal enters `results`, appends a run
record and saves. Pause freezes simulation and releases pointer lock.

## Tests and QA

`pnpm test` — 54 tests: rules, physics, save, tuning, input (left click → scan), fixed loop.
`pnpm smoke` — production build through title, jump + two pings, checkpoint refill, scripted Hush
and exact respawn line, goal and results, sources copy, restart, pause/settings/resume, phone
layout. Screenshots land in `shots/` (gitignored). Visual QA also uses Playwright with SwiftShader
(`artifacts/check.mjs`, `jump.mjs`, `traverse.mjs`, `mobile.mjs`, `mobile-inspect.mjs`).

## Known limits

- Touch input exists in `input.ts`, but no on-screen joystick/buttons are drawn; the phone layout
  is a responsive HUD, not a complete touch control scheme.
- The game is English-only; UI strings are constants in `ui.ts`.
- No online services, accounts or remote saves. The only optional network request is the Mirelo bed
  documented in `docs/MIRELO.md`.
