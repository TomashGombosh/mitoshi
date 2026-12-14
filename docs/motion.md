# Wolf motion

In GNOME Shell, open the Mitoshi top-bar menu to switch between Sleeping and Alert or hide the wolf. The menu is a manual preview until monitoring can call `Wolf.setMood()`. The click-through wolf sits above windows at the lower right of the primary work area.

## Browser preview

From the repository root run `python3 -m http.server 8000 --bind 127.0.0.1` and open [the preview](http://127.0.0.1:8000/docs/motion.html). It shares the SVGs and motion scheduler with the extension. Switch to Alert and wait up to 5 seconds for the first blink and 14 seconds for the first ear twitch. Try both backgrounds and reduced motion. Pause resets the pose.

## Checks

Run `node --test tests/motion.test.mjs` with Node 22 or later. The deterministic tests use a virtual clock. They check timing, cancellation and the alignment of SVG components. No Node runtime is needed by the extension.

On GNOME 46 and 50, check both poses at 100% and 200% scaling. Toggle system animations while the eyes are closed or an ear is turning. Hiding, disabling and re-enabling should leave no motion running in the background and no errors in the Shell journal.

## Artwork

The two vector poses are new AI-assisted artwork for Mitoshi Cleaner, distributed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Credit the Mitoshi Cleaner contributors and indicate changes. Code follows the repository MIT license.

Every layer uses the same 512 × 512 viewBox. The ground line is y = 464. Ear pivot coordinates are in the SVG comments and in `extension/wolf/motion.js`. Keep the assembled SVGs in sync with the individual parts. At runtime only the layers are loaded.
