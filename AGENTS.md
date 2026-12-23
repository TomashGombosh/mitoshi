# Repository Guidelines

## Project Structure

- `extension/` contains the GNOME Shell extension. Start with `extension.js` for lifecycle changes and `prefs.js` for GTK preferences. Keep GTK imports out of Shell code and Shell UI imports out of preferences.
- `extension/engine/` runs in a separate GJS process. Put rules in `domain/`, workflows in `app/`, cleanup decisions in `cleaners/`, and system operations in `adapters/`.
- `extension/panel/` coordinates scans and advice. Widgets live in `ui/`, readings in `monitor/`, and the wolf's place and animation in `wolf/`.
- `desktop/engine/` runs the same rules, workflows and cleaners on Node.js and is not in the ZIP. Code for every system goes in `adapters/`, the rest in `systems/`. Both engines keep the promises in `docs/engine-operations.md`.
- `desktop/app/` is the Electron app for macOS and Windows, with its own `package.json`, and is not in the ZIP. Put what decides in `core/`, which runs without Electron; what draws in `pages/`, which runs in a browser sandbox; and windows and system calls in `shell/`. It imports the extension's `panel/advice.js`, `scanner.js`, `explanations.js`, `monitor/meters.js`, `mood.js`, `schedule.js` and `wolf/motion.js` as they are: never copy them. A page never names what to remove.
- `helper/` contains the separately packaged privileged helper. Artwork and design tokens live in `assets/`. See `docs/architecture.md` for deletion safeguards.

## Development Commands

Install GJS, Git, Node.js, and `dpkg-deb`. Preferences tests also need `gir1.2-adw-1`, Xvfb, and xauth.

- `npm ci` installs pinned development dependencies.
- `npm run lint` checks JavaScript and import boundaries with ESLint.
- `npm run validate` checks extension metadata.
- `npm run styles` regenerates both stylesheets after changes to `assets/design-tokens.json` or `assets/panel.template.css`. Commit both outputs.
- `gjs -m extension/engine/main.js scan` lists findings without removing anything. `node desktop/engine/main.js scan` does the same on Node.js.

For local Shell testing, follow the symlink instructions in `README.md`. Log out and back in after code changes. The link runs the checked-out branch.

## Coding Style

Follow `.editorconfig`. Use UTF-8, LF, a final newline, and four spaces for JavaScript. Use two spaces for JSON, YAML, and Markdown. Use ES modules, single quotes, semicolons, camelCase functions, PascalCase classes, and kebab-case filenames.

## Testing

Place GJS tests in `tests/<suite>/*.test.js` using `tests/harness.js`. Run `npm test` for core suites or `gjs -m tests/run.js engine` for one suite. GJS and Node.js both run `tests/engine/`, so take the engine from `tests/engine-under-test.js` there and import nothing from either platform. Run `npm run test:desktop` for the Node.js engine and `npm run test:portable` for its part that works on macOS and Windows. Run `npm run test:ui` for preferences and `node --test tests/motion.test.mjs` for motion.

Place tests of `desktop/app/core/` and `tools/` in `tests/desktop/app/`; `npm run test:portable` runs them. `tests/app/` starts the app itself: run `npm test` in `desktop/app/` after `npm ci` there, and `npm run build` then `npm run test:build` for the built app. Both use a temporary home folder and never the real engine's removals.

`tests/shell/panel.js` uses the packaged extension's panel in a headless GNOME Shell. Run it only through `scripts/test-extension.sh`, as `docs/release.md` describes.

Test removal safeguards with temporary fixtures and stand-ins. A path that must be refused, such as `/`, only goes to a stand-in: see `triedToRemove` in `tests/desktop/stand-ins.js`. Never run tests as root. CI has no numeric coverage threshold.

## Commits and Pull Requests

Follow recent imperative subjects such as `feat: add preferences for project folders`. Use `perf:`, `docs:`, or `chore:` where appropriate. In pull requests, link the issue, summarize behavior changes, and list checks run. Include screenshots for visible changes and identify the GNOME Shell versions tested.
