# Optional Mirelo audio bed

## What ships

The shipped game is fully procedural. `src/engine/audio.ts` synthesizes a low drone, distant
creaks, sonar pings, jumps, landings, splashes, recharge ticks, echo collects, jellyfish wakes and
the lighthouse goal with the Web Audio API. No Mirelo key, no generated audio files and no external
network requests are required. The ambience bus sits at roughly −22 dB at the default volume; there
is no voice track and no ducking.

This is a deliberate choice for the build: Prompt 4 of the brief asks for five silent 10-second
clips to be sent to Mirelo video-to-SFX. That requires a Mirelo API key and a hosted video URL for
each clip, neither of which is available in this environment. The integration point is implemented
and documented here instead of shipping a broken or unlicensed substitute.

## Using a Mirelo bed

1. Capture five silent 10-second clips from the game at 1280×720 or 1920×1080:
   - a pulse wavefront crossing a chain of platforms,
   - a running jump and landing,
   - a checkpoint jellyfish waking,
   - an echo being collected,
   - the lighthouse goal and results fade.
   Use OBS, or Playwright with `recordVideo` and the game's debug helpers
   (`window.__game.game.debugTeleport(...)`, `debugPing()`, `debugFinish()`).
2. Send each clip to Mirelo video-to-SFX. The brief's endpoint and body are:

   ```bash
   curl -X POST https://api.mirelo.ai/v3/video-to-sfx/generations \
     -H "Authorization: Bearer $MIRELO_API_KEY" \
     -H "Content-Type: application/json" \
     -d '{
       "model": "REPLACE_WITH_CURRENT_MODEL",
       "duration_ms": 10000,
       "input": { "video": { "type": "url", "url": "https://your-host/clip-01.mp4" } }
     }'
   ```

   Model names, status endpoints and response fields change; check
   <https://mirelo.ai/api-docs> for the current contract before using it.
3. Download the resulting audio, host it over HTTPS, and set the Vite environment variable before
   building:

   ```bash
   VITE_MIRELO_BED_URL=https://your-host/thehush-bed.ogg pnpm build
   ```

   `AudioEngine.startAmbience()` fetches and decodes that URL once, loops it through the same quiet
   bed bus, and falls back to the procedural drone if the fetch or decode fails. The file is fetched
   from the host, not uploaded by the game.
4. Per-event Mirelo sounds can be added the same way: add URLs to a small manifest, decode them at
   startup, and route them through the existing `sfx` bus. Keep event gains at or below the current
   procedural levels.

## Privacy

Only silent gameplay clips are sent to Mirelo. THE HUSH has no microphone and no voice input at
all; never include account or session data in a clip.

## Licensing

Check Mirelo's current terms for generated audio, attribution and commercial use before shipping
a Mirelo-derived bed. The procedural audio has no such dependency and remains the default.
