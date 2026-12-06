# THE HUSH — implementation notes

Original brief: `docs/BRIEF.md` (copied from the task attachment).

## Built so far
- `src/game/config.ts` — voice/hush/gate/kelp/finale tuning.
- `src/game/rules.ts` — calibration mapping, Hush envelope, stats, BurstWindow, level layout.
- `src/game/path.ts` — arc-length Catmull-Rom dive route.
- `src/game/pulses.ts` — 12 Vector4 pulse slots (w=-1, oldest recycled).
- `src/game/shaders.ts` — terrain contours, marine snow (ink=1), gates, rim, jellyfish, kelp.
- `src/game/world.ts` — procedural trench, skeleton, 30 jellyfish, 24 gates, kelp, 5 whales, basin.
- `src/game/voice.ts` — exact getUserMedia constraints, fftSize 2048, autocorrelation pitch, median-5, in-memory phrase recorder (AudioWorklet/ScriptProcessor).
- `src/engine/audio.ts` — procedural bed, pings, chimes, wake, kelp, pod, whale phrase playback, 12 dB duck, limiter.
- `src/engine/save.ts` — settings + 14 session history records.
- `src/engine/renderer.ts` — EffectComposer + sanitize + UnrealBloom (0.9/0.6/0.1) + OutputPass.
- `src/game/game.ts` — full state machine: attract, 10s calibration, voice controls, Hush/checkpoint, gates, jelly wake, pods, kelp bursts, finale, results, pause, keyboard fallback.

## Remaining
- `src/ui/ui.ts` — title/privacy/sources, calibration, HUD, pause/settings, results + 7-session bars.
- `src/main.ts` — wiring, mic permission, hooks, loop, quality/volume settings.
- `src/styles/main.css` — black/high-contrast mono design, hush/strain vignettes, no flashing.
- `index.html` meta/favicon.
- Tests for rules/save/tuning; smoke test rewrite.
- Typecheck, build, visual iteration, favicon/OG, checkpoint.

## Key constants to keep
- Speed 3 + 14*loud01 m/s; height ±9 m at ±7 semis; FOV 75.
- Hush: starts 2.5s, full 9s, respawn at last woken jellyfish with "you drifted. your last light is still here."
- Jelly wake strength >= 0.8; 30 jellyfish.
- 4 sections: 8 level gates 17 m apart; 8 rising -8→+8; 8 falling +8→-8; kelp wall 4 bursts >=0.8 in 5s.
- Finale: 5 whales, playbackRate 0.5/0.63/0.75/1.0, amber pulses, 20s.
- Results: longest note, target time + %, pitch range Hz + semitones, voiced time, jellyfish/30.
- Privacy line and medical disclaimer exactly as briefed.
