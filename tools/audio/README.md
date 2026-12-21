# Listening checks

Run from the game root with the project dependencies installed. Use wired headphones for the first pass. The **3D headphones** option selects the browser's HRTF for point sources. Disable it to audition equal-power speakers. Music, interface feedback and diffuse field recordings preserve their original stereo image.

```sh
node_modules/.bin/tsx --test tests/audio/*.test.ts
node tools/audio/check-live.mjs
node_modules/.bin/tsx tests/audio/browser.ts
node_modules/.bin/tsx tests/audio/browser.ts --mobile --quick
node tools/audio/audition.mjs spatial
node tools/audio/audition.mjs speakers --speakers
node tools/audio/audition.mjs spatial-probe --probe
node tools/audio/audition.mjs speakers-probe --probe --speakers
RATE=48000 node tools/audio/audition.mjs rate-probe --probe
```

The live check starts a real AudioContext, loads the procedural layers in the worker, switches playback modes and confirms that old emitters retire. The browser test exercises the original cue banks, AudioWorklet recording, pause, mute, playback startup and disposal. Mobile mode exercises the low-memory decoder in an emulated touch browser.

The audition renders a 24-second scripted audio scene to `work/audio-cache/<label>.wav` and writes a matching JSON report. A bus and sedan cross the listener in a street canyon during the first six seconds. A launch, loaded cable and wing deployment follow through second 12. Woodland footsteps transition into evening rain and thunder. An enemy circles over water from second 18.2 until the pause and mute check. This fixture uses live game controls for the mixer and scripted motion for repeatability. It does not measure frame rate or device output latency.

For a comparison against a previous source tree, point `AIR_ROOT` at that tree's `src/audio` folder. The script keeps the same authored recording banks and scenario.

```sh
AIR_ROOT=../previous-build/src/audio node tools/audio/audition.mjs control
```

The probe fires left, right, front, rear and elevated impulses followed by two centered emissions at 44 m and 4 m. It checks relative arrival times, channel levels, front/rear response and the additional 40 m of travel. The reported onset uses a fixed sample threshold and includes browser filtering delay. HRTF response varies by browser and listener anatomy.

All original field recordings are listed in [the audio credits](../../public/audio/credits.txt). Additional vehicle, wing, strand, forest, sole, spray, steam and machinery layers are generated from noise, resonators and pulse trains in `src/audio/textures.ts`. They require no network access.
