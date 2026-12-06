# Optional Mirelo audio bed

## What ships

The shipped game is fully procedural. `src/engine/audio.ts` synthesizes a low drone, distant
creaks, sonar pings, gate chimes, jellyfish wakes, the kelp parting, pod calls and whale phrases
with the Web Audio API. No Mirelo key, no generated audio files and no external network requests
are required. The ambience bus is set at roughly −22 dB at the default volume and ducks by 12 dB
(×0.25) whenever the player is voiced, so it stays under the player's voice.

This is a deliberate choice for the build: Prompt 4 of the brief asks for five silent 10-second
clips to be sent to Mirelo video-to-SFX. That requires a Mirelo API key and a hosted video URL for
each clip, neither of which is available in this environment. The integration point is implemented
and documented here instead of shipping a broken or unlicensed substitute.

## Using a Mirelo bed

1. Capture five silent 10-second clips from the game at 1280×720 or 1920×1080:
   - a sonar pulse crossing the trench,
   - swimming through the whale skeleton,
   - a jellyfish waking,
   - the kelp wall parting,
   - the finale basin.
   Use OBS, or Playwright with `recordVideo` and the game's debug helpers
   (`window.__game.game.debugPlace(...)`, `debugFinish()`).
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
   procedural levels and preserve the 12 dB duck on the bed.

## Privacy

Only silent gameplay clips are sent to Mirelo. Never send microphone input, recorded phrases or
session data. The player's voice stays in the browser; this is a hard constraint of the game.

## Licensing

Check Mirelo's current terms for generated audio, attribution and commercial use before shipping
a Mirelo-derived bed. The procedural audio has no such dependency and remains the default.
