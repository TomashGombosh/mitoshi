# Repository Guidelines

## Project Structure

- `extension/` contains the GNOME Shell extension. Start with `extension.js` for lifecycle changes and `prefs.js` for GTK preferences. Keep GTK imports out of Shell code and Shell UI imports out of preferences.
- `extension/engine/` runs in a separate GJS process. Put rules in `domain/`, workflows in `app/`, cleanup decisions in `cleaners/`, and system operations in `adapters/`.
- `extension/panel/` coordinates scans and advice. Widgets live in `ui/`, readings in `monitor/`, and the wolf's place and animation in `wolf/`.
- `helper/` contains the separately packaged privileged helper. Artwork and design tokens live in `assets/`. See `docs/architecture.md` for deletion safeguards.

## Development Commands

Install GJS, Git, Node.js, and `dpkg-deb`. Preferences tests also need `gir1.2-adw-1`, Xvfb, and xauth.

- `npm ci` installs pinned development dependencies.
- `npm run lint` checks JavaScript and import boundaries with ESLint.
- `npm run validate` checks extension metadata.
- `npm run styles` regenerates both stylesheets after changes to `assets/design-tokens.json` or `assets/panel.template.css`. Commit both outputs.
- `gjs -m extension/engine/main.js scan` lists findings without removing anything.

For local Shell testing, follow the symlink instructions in `README.md`. Log out and back in after code changes. The link runs the checked-out branch.

## Coding Style

Follow `.editorconfig`. Use UTF-8, LF, a final newline, and four spaces for JavaScript. Use two spaces for JSON, YAML, and Markdown. Use ES modules, single quotes, semicolons, camelCase functions, PascalCase classes, and kebab-case filenames.

## Testing

Place GJS tests in `tests/<suite>/*.test.js` using `tests/harness.js`. Run `npm test` for core suites or `gjs -m tests/run.js engine` for one suite. Run `npm run test:ui` for preferences and `node --test tests/motion.test.mjs` for motion.

`tests/shell/panel.js` uses the packaged extension's panel in a headless GNOME Shell. Run it only through `scripts/test-extension.sh`, as `docs/release.md` describes.

Test removal safeguards with temporary fixtures and stand-ins. Never run tests as root. CI has no numeric coverage threshold.

## Commits and Pull Requests

Follow recent imperative subjects such as `feat: add preferences for project folders`. Use `perf:`, `docs:`, or `chore:` where appropriate. In pull requests, link the issue, summarize behavior changes, and list checks run. Include screenshots for visible changes and identify the GNOME Shell versions tested.
