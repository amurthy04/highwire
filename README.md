# Highwire

Highwire is a third-person web-swinging game set in New York and New Jersey. The repository includes the playable world, character models, sound, and precomputed lighting. See [coverage](docs/Coverage.md) for the limits of the geographic data and [credits](public/credits.txt) for sources and rights.

## Play from GitHub

Install Node.js 22.12 or newer and use a browser with WebGL 2 and graphics acceleration. The checkout includes about 1.4 GB of game assets. No separate map download or GPU cluster is required.

```sh
git clone --depth 1 https://github.com/amurthy04/highwire.git
cd highwire
npm ci
npm run build
npm start
```

Open [Highwire on this computer](http://127.0.0.1:49271/) and hold **W + Shift** to leave the starting roof. Press **H** for controls. Stop the server with **Ctrl + C**.

For development, use `npm run dev`. Run `npm run check` and `npm test` to check the source and tests.

## Play on an Apple silicon Mac

You can play directly from the checkout using the steps above. To make an offline app after building, install Go 1.24 or later and run `sh tools/mac/build.sh package`. The ZIP is written to `work/mac/Highwire-Mac.zip`.

Extract the Mac ZIP in Finder and open **Highwire.app** inside the Highwire folder. The app runs on Apple silicon with macOS 13 or later. It opens [the game](http://127.0.0.1:49271/) in Chrome if installed, otherwise Safari. Use a browser with WebGL 2 and graphics acceleration. Close all game tabs to stop the launcher.

The app includes the game, local server, map, character models, audio and lighting. Play works offline. The executable has an ad hoc signature. The app has no Apple Developer ID signature or notarization. If macOS blocks it, leave security settings enabled and follow [Start Here](tools/mac/internal/packageapp/Start-Here.txt) for the Node.js fallback. For a source checkout, see [build instructions](tools/mac/README.md).

## First flight

1. Face the avenue on the starting roof. Hold **W + Shift**. Keep Shift held while the first line goes out.
2. Hold **G** to reel in. Hold **S** to let line out for a longer swing when you have room below. For an inverted pull, hold **Shift + G** and tap **T** before the low point. Keep G held while the second hand closes and the hips come up over the shoulders. Release G to open up.
3. Let go of Shift on the way up to coast. Tap **Space** on a loaded web for a kick. Watch for **Kick now** near the bottom. Push early to carry speed forward, or just as you start rising to gain height for a flip. Keep Shift down to catch again. Already coasting with Shift down? Tap Space to reach for a new hold and kick once the line takes weight. Hold **C + Shift** for a dive with an assisted catch. Release C to hook early. C alone is a free dive. **G** in free air deploys the wings.
4. To change sides, keep **Shift** held on a regular swing outside combat and tap **E**. Watch the free hand. It casts the second strand while the first still holds you. When turning around a corner, keep Shift down to let the free hand try again as the wall clears. If the switch fails, aim toward a taller wall on the free side. During a fight, E uses the snare.
5. For a single unassisted arc, turn on **Esc → Settings → Gameplay → Manual swing physics**. Cast higher up and leave room underneath. You decide when to release. Holding the line will let you swing back. Forward input pumps at the bottom. Lose too much height and you will touch down. Switch it off to restore automatic chains and low-clearance assistance.

## Moves to try

- **Backflip and twist.** In free air, tap **T** with no direction for a backflip. Add **W** for a front flip, **A** or **D** for a roll, or a diagonal for a twist. Hold T to chain moves. Change the direction as each rotation finishes.
- **Point launch.** Aim near a roof edge, rooftop fixture, lamp or signal and tap **Z** to pull toward it. Tap **Space** on approach to queue the push. Tap **T** on the way in for a trick off the surface. Time a press in the landing ring for extra lift. With neither action queued you can stay on a ledge.
- **Running vault.** Run straight toward a low bench, bin or railing with a clear landing. Tap **Space** as the hand touches for extra lift. Hold **Z** while moving to slow to a walk.
- **Kinetic launch.** Hold **R** to build power, then release. After 100 XP, a wall on each side can give you a two-web slingshot. Completed air tricks shorten the cooldown.
- **Wall run.** Run into a clear wall and keep moving to climb. Use **G** on the wall for a controlled grip. Steer up or down, or press **Space** to push away. Tap **T** to flip off a clear wall. A diagonal adds a twist.
- **Air dodge.** Press **A + X** or **D + X** to roll out of a dive or a swing. Keep **Shift** held to look for a fresh catch on the exit. With no side input, X favors the clearer side.
- **Controller.** Hold **RT** to chain webs. Pull **LT** to dive. On a line, hold **LB** to reel or pull the stick back to pay out. **Y** switches webs outside combat. **B** dodges. **LB + RB** pulls to a point. Press **A** to launch or click the left stick for a trick.

**Y** starts a runaway van rescue on Fifth Avenue. Chase with **W + Shift**. Stay close and tap **B** when the catch window opens. Time all three for the bonus, or hold B for assistance. When the van slows, release the web and stay nearby. Press Y again to retry after a miss.

## The city

- **J** opens missions and time trials. The eight campaign chapters start at Park Avenue. Hold **F** to close distance and strike, tap **X** to dodge an incoming hit and follow immediately with F to counter. **E** snares, **Q** pulses and **Tab** changes targets.
- On the sidewalk, hold **Z** with movement to walk. Approach a pedestrian and press **B** to greet or **N** to pose for a picture. Use B near a smoking vehicle to help. The nearest emergency takes priority.
- **M** opens the map. **L** faces the objective, **V** recenters the camera, **Home** returns to Midtown, **U** shows progression, **P** opens photo mode and **H** lists controls. Drag to look around or use the arrows.

## Saves and picture quality

Progress stays in this browser profile at the launcher address. Use **Esc → Settings → Export save** before switching profiles. **Load save** asks before replacing progress and keeps your display and sound choices. If using the optional Park Avenue recording save, importing it skips the opening chapter.

Automatic starts at Cinematic on recognized Apple silicon Macs and adjusts resolution after sustained slow frames. Use Cinematic to lock the highest detail and adjust render scale if you have headroom. Graphics presets, weather, motion blur, lens settings, camera movement, swing toggle, controller vibration and sound are configurable. A preset change can reload the game. Progress is saved first.

## Files

- [Coverage](docs/Coverage.md) describes the surveyed, inferred and procedural parts of the world.
- [Production notes](docs/Production.md) describe the game systems, references, known limits and reproduction steps.
- [GPU costs and checks](docs/GPU/README.md) list each job, input evidence and validation.
- [Credits and data licenses](public/credits.txt) cover the supplied project and its source assets.
- The source is in `src`, tests are in `tests`, and `public` contains game assets. The build generates `dist` locally.
