# THE HUSH — sonar platformer rebuild

> **Shipped update (current build).** This file is the original rebuild plan; the game has moved on.
> Space is now **leap only** (hold for height), and **E / F / left click** sends the pulse. The level
> has **30** shelves in four sections (edge gaps ~3.0–4.4 m), checkpoints at 0/6/12/18/24, echoes at
> 4/9/15/20/24/27 and a lamp shelf every fifth stone. A four-step first-descent tutorial, a resonance
> chain (three new shelves → +1 pulse), a free opening pulse, touch controls and the shipped visual
> system are documented in `README.md` and `DESIGN_NOTES.md`. The plan below is kept for history.

The user rejected the on-rails voice tunnel. New vision: a real 3D platformer. Press Space to leap and emit a sonar pulse. The pulse travels through the black water and reveals the edges of nearby platforms. Pings are limited. Navigate the dark, reach the beacon. No fail state: falling returns you to the last checkpoint. Keyboard + mouse, no microphone.

## Core loop
- Third-person diver with gravity, acceleration, coyote time, jump buffering and real platform collision.
- **Space** = jump + sonar ping (if charges remain). **E** = ping without jumping. **WASD/arrows** move; **mouse** looks; **Shift** runs; **P** pauses. *(Superseded: Space is now leap only; E/F/click pulse.)*
- 3 pings maximum. Each ping spends 1. Landing on a platform refunds 1 (max 3). Standing still recharges 1 every 3.5 s. Checkpoint beacons refill all charges. Echo pickups give +1.
- Pulse speed ~16 m/s, life ~3.2 s (~51 m reveal). Platform edges are invisible until a pulse reaches them; platform tops have a faint player-light pool and contour pattern.
- 42 generated platforms, 5 checkpoint beacons including start, 6 echo pickups, goal beacon. Gaps and rises are constrained to the jump envelope.
- Falling below the abyss triggers the Hush: fade to black, line "you slipped. the dark returns you.", respawn at last checkpoint, no penalty beyond a fall count.
- Results: time, platforms reached, pings used, falls, checkpoints, echoes, last 7 runs as bars. All local; no microphone; no tracking.

## Modules
- `src/game/config.ts`: world/player/sonar/camera/level constants.
- `src/game/level.ts`: pure seeded level grammar; PlatformSpec/EchoSpec/LevelSpec; reachability.
- `src/game/rules.ts`: clamp/damp/formatTime, charge model, AABB collision helpers, seeded RNG, jump envelope.
- `src/game/pulses.ts`: existing 12-slot pulse field + `uPulseLife`.
- `src/game/shaders.ts`: platform top material, edge line material, rock rim, snow. All read pulse uniforms and player position.
- `src/game/player.ts`: diver physics + mesh, collision against platform AABBs, jump/coyote/buffer, landing events.
- `src/game/camera.ts`: third-person orbit/follow camera, mouse + Q/R yaw, auto-align for keyboard-only.
- `src/game/world.ts`: platform meshes/edges, beacons, echoes, snow, distant rocks, sonar ring visuals, update/reset.
- `src/game/game.ts`: modes attract/playing/paused/hush/results; input → player/sonar; checkpoints, falls, goal, stats, HUD hooks; debug helpers.
- `src/engine/input.ts`: Space jump, E scan, Shift sprint, P pause, mouse pointer lock, Q/R camera.
- `src/engine/audio.ts`: procedural ambience + ping/jump/land/charge/checkpoint/goal/fall cues; optional Mirelo bed hook.
- `src/engine/save.ts`: v3 save with settings + run history; migrate v2 settings, clear old voice history.
- `src/ui/ui.ts`: title, HUD charges/progress, pause/settings/sources, results. No calibration/mic/voice.
- `src/styles/main.css`: black high-contrast sonar platformer design.
- `tests/rules.test.ts`, `tests/physics.test.ts`, `tests/save.test.ts`, `tests/tuning.test.ts`, `tests/input.test.ts`, `tests/loop.test.ts`.
- `scripts/smoke.mjs`: title → start → jump/ping → checkpoint → fall/respawn → goal → results → sources → phone.

## Level grammar
Start platform at origin, 42 platforms, path generally -Z with lateral turns. Center gap 6–8.2 m; vertical rise ≤1.8 m, drops ≤3 m. Platform sizes 4.2–6.6 m wide/deep, 0.8–1.4 m thick. Checkpoints at indices 8, 16, 24, 32; goal at last. Echoes at 4, 11, 18, 25, 33, 37. Sections: the shelf / the blue stair / the long dark / the beacon.

## Physics envelope
Gravity 26, jump 10.5 (apex ~2.1 m), walk 6.2, run 8.4, player radius 0.38, height 1.35. Collision uses expanded AABBs; vertical landing from above, side blocking, underside clamp. Kill Y = -28.

## UI copy
Title: "a sonar platformer"; "The trench is black. The platforms are there, but you cannot see their edges until a pulse finds them." "Every leap sends a sonar wave. You carry three. Stand still to recharge one. Reach the beacon." Privacy: "No microphone. No account. Nothing leaves this device." Footnote: "A game about listening to the dark. No fail state. No flashing."
HUD: section, platforms, checkpoints, depth, time; three charge glyphs with recharge bar; hint; pause. Toast for checkpoint/echo.
Results: "you reached the light"; time, platforms, pings, falls, checkpoints, echoes; 7 bars; "No microphone. No tracking. Nothing left this device."
