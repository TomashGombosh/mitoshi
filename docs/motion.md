# Wolf motion

In GNOME Shell the wolf sits above windows, where the user puts him on the main display, and lets clicks through. Readings
choose his pose every 5 seconds; the rules are in [the architecture](architecture.md#moods). **Show Mitoshi** in the
top-bar menu hides him.

`watch`, `rest` and `guard` move: breathing, blinking and an ear twitch. `howl`, `patrol` and `play` are still pictures.

## Browser preview

From the repository root run `python3 -m http.server 8000 --bind 127.0.0.1` and open [the preview](http://127.0.0.1:8000/docs/motion.html). It shares the pictures and motion scheduler with the extension. Wait up to 5 seconds for the first blink and 14 seconds for the first ear twitch. Try both backgrounds and reduced motion. Pause resets the pose.

## Checks

Run `node --test tests/motion.test.mjs` with Node 22 or later. The deterministic tests use a virtual clock. They check timing and cancellation, and that the extension's pictures and ear pivots are those of the painted masters. No Node runtime is needed by the extension.

On GNOME 46 and 50, check every pose at 100% and 200% scaling. Toggle system animations while the eyes are closed or an ear is turning. Hiding, disabling and re-enabling should leave no motion running in the background and no errors in the Shell journal.

## Artwork

The painted wolf is AI-assisted artwork for Mitoshi Cleaner, distributed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Credit the Mitoshi Cleaner contributors and indicate changes. Code follows the repository MIT license.

The masters are in `assets/desktop/`; `extension/wolf/` holds unchanged copies of the parts the extension loads. Every part is a 512 × 512 PNG, shown in a 256 px box. The ground line is y = 500. Ear pivots are in `assets/desktop/pivots.json` and `extension/wolf/motion.js`, which the tests keep equal. Layers stack as base, left ear, right ear, one eye state, then the front part of `rest`.
