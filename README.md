# Mitoshi Cleaner · ミトシ

**Find what’s filling your disk and reclaim space from old development files, right from the GNOME top bar.**

Mitoshi is a desktop companion for developers on Ubuntu 24.04 and 26.04. Its wolf changes pose as CPU, memory and disk pressure rise. Open the panel to see what’s using resources and review what you can remove.

[GNOME Extensions listing](https://extensions.gnome.org/extension/12361/mitoshi-cleaner/) · [User guide](https://tomashgombosh.github.io/mitoshi/) · [Report a problem](https://github.com/TomashGombosh/mitoshi/issues)

| Monitor resources | Review cleanup | Confirm removal |
| :---: | :---: | :---: |
| ![Mitoshi’s top-bar panel with CPU, memory and disk meters beside the desktop wolf](docs/screenshots/desktop-overview.png) | ![Cleanup review showing an unchecked permanent worktree and selected rebuildable folders](docs/screenshots/review-cleanup.png) | ![Confirmation showing selected folders and the Remove button](docs/screenshots/confirm-cleanup.png) |

*Screenshots captured in GNOME Shell 50 with example readings and project data.*

## What you can do

- **See what’s using resources.** Check live CPU, memory and disk readings, plus the programs using the most CPU and memory.
- **Find space you can reclaim.** Review rebuildable caches and project folders, merged Git worktrees, unused Podman data, Android emulators and Trash.
- **Choose what gets removed.** Each finding explains what removal does. Permanent items start unchecked, and Mitoshi checks the selected items again before removing them.
- **Ask for an explanation.** Optional AI explanations show what will be sent before you choose Send. They start off.

## Get started

1. Open the [store listing](https://extensions.gnome.org/extension/12361/mitoshi-cleaner/) on GNOME Shell 46 or 50. Select **Install** when it’s available. If the listing is still under review, see [Development](#development) for a local preview.
2. Open Mitoshi’s top-bar menu, choose **Preferences**, then add the project folders you want scanned.
3. Open **Review advice**, check the items you want to remove, and review the confirmation screen.

The [optional system helper](helper/README.md) adds cleanup for selected system files. You can use the rest of Mitoshi without it.

[Panel prototype](https://tomashgombosh.github.io/mitoshi/docs/panel.html) · [Design system](docs/design-system.md) · [Brand guide](docs/brand-guidelines.md) · [Architecture](docs/architecture.md) · [Design brief](docs/design-brief.md)

## Desktop companion

These 256 × 256 previews have [512 × 512 masters and editable layers](assets/desktop/). The wolf's grey coat and ivory markings come from timber wolves.

| Watch · Normal operation | Guard · Rising memory pressure | Rest · Low usage |
| :---: | :---: | :---: |
| ![Seated wolf](assets/desktop/01-watch.png) | ![Standing armored wolf](assets/desktop/02-guard.png) | ![Reclining wolf](assets/desktop/03-rest.png) |
| **Howl · Critical alert** | **Patrol · Cleanup in progress** | **Play · Cleanup complete** |
| ![Howling wolf](assets/desktop/04-howl.png) | ![Wolf stepping forward](assets/desktop/05-patrol.png) | ![Wolf in a play bow](assets/desktop/06-play.png) |

The default pose is Watch. Patrol doubles as the project emblem. A future version could change the gemstone from green to amber to red as memory pressure rises. The pose would also communicate the state without relying on color. All six current images use green gemstones.

## Ubuntu top bar

The wolf head uses a 16 × 16 grid. Use the [symbolic SVG](assets/top-bar/mitoshi-symbolic.svg) for theme-aware rendering or a fixed PNG for a [light panel](assets/top-bar/mitoshi-black.png) or [dark panel](assets/top-bar/mitoshi-white.png).

## Why Mitoshi?

Mitoshi (ミトシ) is a coined name built from the opening sounds of three Japanese verbs.

| Sound | Verb | Role |
| --- | --- | --- |
| Mi | 見守る (*mimamoru*) · watch over | Monitor resource use |
| To | 整える (*totonoeru*) · put in order | Help with cleanup |
| Shi | 知らせる (*shiraseru*) · inform | Notify the user |

## Layout

| Path | Contents |
|---|---|
| `extension/` | What is published to the GNOME Extensions website |
| `extension/engine/` | Command-line engine: `domain/` holds rules, `app/` holds use cases |
| `extension/panel/` | The panel's rules, the scans it shares with background checks, and the runner that reads the engine's lines |
| `desktop/engine/` | The same engine on Node.js, for the desktop app. Not part of the extension |
| `desktop/app/` | The desktop app for macOS and Windows, on Electron: tray icon, panel, preferences and wolf. Not part of the extension |
| `assets/` | Wolf artwork and top-bar icons |
| `helper/` | Root helper and its package, installed separately |
| `tests/` | Tests, run with GJS. Node.js runs `tests/engine/` too, and `tests/desktop/`. `tests/app/` starts the desktop app |
| `scripts/` | Repository checks, and the script that writes the panel's stylesheets |

## Development

Needs `gjs`, `git` and `dpkg-deb`, and Node.js 24 for linting and for the engine in `desktop/`. The preferences tests also need `gir1.2-adw-1` and
`xvfb`. No test needs administrator rights: the helper's tests use stand-ins for snap, journalctl and apt-get.

```bash
npm ci
npm run lint
npm run validate
npm test
npm run test:ui
npm run test:desktop
```

`npm run test:desktop` needs Linux and GJS, because it compares the two engines. `npm run test:portable` runs the part
that works on macOS and Windows too.

### The desktop app

The app for macOS and Windows is in `desktop/app/`, with packages of its own. It is a first version: the engine does
not check macOS or Windows yet, so the panel says so instead of listing anything, and the builds are not signed.

```bash
cd desktop/app
npm ci
npm start           # the app, from the checkout
npm test            # starts it with a stand-in engine and uses its windows
npm run build       # an unsigned build for this system, in dist/
npm run test:build  # starts that build
```

`npm test` opens the app's windows for about half a minute without taking the keyboard. It uses a temporary home
folder, a stand-in engine that removes nothing, and stand-ins for the Keychain and the file chooser.
`npm run test:build` starts the built app twice, also in a temporary home folder, and its panel shows for a moment.
The rules behind the windows are tested without Electron, by `npm run test:portable` in the repository's folder.
[Desktop app](docs/architecture.md#desktop-app) says how it is put together and why it is on Electron.

![The app's panel on macOS: the wolf, the processor, memory and disk readings, the programs using the most, and a button to review advice](docs/screenshots/app-overview.png)

### Styles and trying the extension

The panel's colours come from `assets/design-tokens.json`. After changing them or `assets/panel.template.css`, run
`npm run styles` to write `extension/stylesheet-light.css` and `extension/stylesheet-dark.css`; a test fails until you do.

To try the extension, link it into GNOME from the repository folder:

```bash
mkdir -p ~/.local/share/gnome-shell/extensions
ln -s "$PWD/extension" ~/.local/share/gnome-shell/extensions/mitoshi-cleaner@tomashgombosh.github.io
```

Log out and back in, because GNOME finds new extensions only when it starts. Then enable it:

```bash
gnome-extensions enable mitoshi-cleaner@tomashgombosh.github.io
```

The link runs whichever branch is checked out. After changing the extension's code, log out and back in again.

## Release testing

Run `python3 scripts/package-extension.py` to build and verify the extension ZIP in
`dist/`. Follow the [release checklist](docs/release.md) to test it in an isolated
GNOME Shell session and review the separately packaged helper.

## Watching the computer

Every 5 seconds the extension reads the processor, memory and the fullest of the home and root disks:

- **Guard** when a disk is 80% used, less than 15% of memory is available, or the processor has been more than 90% busy for 5 minutes.
- **Howl** when a disk is 90% used or less than 5% of memory is available. Mitoshi then notifies you, at most once a
  day, and says how much it found to clean when the disk is full.
- **Rest** after 5 quiet minutes, under 10% processor. **Watch** otherwise.

The wolf stays raised until readings have been lower for a minute. The panel in the top-bar menu shows the readings and
the programs using the most processor and memory. It never closes anything.

## Moving the wolf

Mitoshi sits in the bottom right of the main display. If he covers something, choose **Move Mitoshi** in the top-bar
menu and drag him anywhere on that display with the mouse or a finger. You can also move him with the arrow keys and
press Enter. Esc, or a click anywhere else, puts him back.

![Mitoshi being dragged, with a frame around him and a hint at the top of the screen](docs/screenshots/wolf-moving.png)

He stays where you drop him, also after you log in again, and keeps clear of the top bar and the dock. To put him back
in a corner, choose one under **Preferences › Wolf**. Except while you move him, clicks pass through him. To hide him,
turn off **Show Mitoshi** in the top-bar menu.

![The Wolf page in Preferences, which says that he was placed by hand, and the wolf beside it](docs/screenshots/wolf-corner.png)

## Cleaning up

Open Mitoshi's top-bar menu. The panel checks for files to clean each time it opens, unless it checked in the last five
minutes, and fills the list as each check finishes. **Review advice** lists every item with its size, what removing it
means and its risk:

- **Safe**: download caches and downloaded package files, which come back by themselves.
- **Needs rebuilding**: dependency and build folders, and Podman images that can be downloaded again.
- **Permanent**: worktrees, volumes, emulators, the Trash, Podman images built on this computer, old snap versions
  and old system logs. These never start ticked.
- **Manual review**: large folders. Mitoshi only opens them for you.

The first two kinds start ticked, except items that ask for your password. To tick everything yourself, turn off **Tick items
that can be made again** under **Preferences › Checking**.

Locked items say why and cannot be ticked. **Submit** shows exactly what will go, including the ignored files inside a
worktree, and nothing is removed until you confirm. While it cleans, the wolf patrols; when it is done, he plays for a
minute and the panel lists what was freed and what was skipped, with the reason.

## Optional AI explanations

Explain is off by default. In **Preferences → Explain**, choose Anthropic, OpenAI,
Gemini or OpenRouter. Enter a model ID supported by your account and an API key,
then choose **Save and enable**. This feature needs GNOME Keyring, libsecret
(`gir1.2-secret-1`) and libsoup 3 (`gir1.2-soup-3.0`).

OpenRouter starts with `openrouter/free`. To use a specific OpenRouter model,
enter one that returns text through Chat Completions.

In **Review cleanup**, choose **Explain** on one item. Read the request preview
and choose **Send** only if you are comfortable sharing it. The provider receives
the model, instructions and that item's category, shortened name, size and risk.
A name can still identify a private project. Your key authenticates the request
and your provider may charge you. Scans never contact AI providers.

Replies appear as plain text and cannot select or remove items. **Turn off**
keeps the saved key for reuse. **Forget selected provider’s key** deletes it
from the keyring and disables explanations if that provider is active.

## System files

Old snap versions, system logs older than 2 weeks and the package files apt downloaded belong to the system, so only
the optional root helper removes them. Without it they are listed, locked, with a **Get the helper** button. Get
`mitoshi-cleaner-helper_*_all.deb` from the [latest release](https://github.com/TomashGombosh/mitoshi/releases/latest)
and open it in App Center, or install it from a terminal:

```bash
sudo apt install ./mitoshi-cleaner-helper_*_all.deb
```

Then check again. System files never start ticked, because removing them asks for an administrator's password. However
many you tick, the password is asked for once per cleanup. If snap or apt is busy, the result says what could not be
removed. A snap you turned off with `snap disable` is left alone. See [the helper](helper/README.md) for what it does.

## Background checks

Mitoshi also checks in the background every 6 hours while the computer is plugged in, at the lowest priority, so the
panel opens with advice ready, even after the screen was locked. Background checks only look: nothing is removed until
you confirm. Turn them off under **Preferences › Checking**.

If you use the `gh` command and are signed in, every check also asks GitHub for the pull requests of your repositories
that have linked worktrees, in the background too. That is how Mitoshi recognises squash merges. To stop it, turn off
**Ask GitHub about merged pull requests** on the same page.

![The Checking page in Preferences, with background checks, asking GitHub and ticking items turned on](docs/screenshots/checking-preferences.png)

## Choosing folders

Open **Preferences** from Mitoshi's top-bar menu. Add the folders that hold your projects, or pick a suggested one, and
list any folders to leave alone. Changes are saved at once to `~/.config/mitoshi-cleaner/config.json`. Suggestions are
folders that hold Git checkouts; your home folder, Desktop, Documents and Downloads are never suggested whole.

Mitoshi does not offer a project folder, worktree, cache, emulator or Trash that lies in a folder to leave alone, or that
holds one.

## Scanning and cleaning

The engine reads the folders to search from `~/.config/mitoshi-cleaner/config.json`:

```json
{"projectFolders": ["~/code"], "ignore": ["~/code/keep-this"]}
```

The same file holds the other settings:

| Setting | Values | What it does |
|---|---|---|
| `backgroundScans` | `true` (default), `false` | The extension checks in the background |
| `askGitHub` | `true` (default), `false` | Checks ask GitHub about pull requests, through `gh` |
| `preselect` | `true` (default), `false` | Items that can be made again start ticked in the panel |
| `wolfPosition` | `bottom-right` (default), `bottom-left`, `top-right`, `top-left`, or a place such as `{"x": 0.4, "y": 1}` | Where the wolf sits. `x` runs from 0 (left) to 1 (right), `y` from 0 (top) to 1 (bottom) |

```bash
gjs -m extension/engine/main.js scan
gjs -m extension/engine/main.js scan worktree
gjs -m extension/engine/main.js scan --each
gjs -m extension/engine/main.js clean 'REPLACE_WITH_FULL_ID_FROM_SCAN'
gjs -m extension/engine/main.js suggest
gjs -m extension/engine/main.js programs
```

`node desktop/engine/main.js` takes the same commands and prints the same JSON. It works on Linux only so far.

`programs` lists the programs using the most processor over one second, and the most memory. `scan` only reads. It runs every check at the same time, each in an engine of its own, and asks GitHub about all
repositories at once. To run one check alone, name its kind: `worktree`, `leftover`, `cache`, `image`, `volume`,
`emulator`, `trash`, `system` or `folder`. With `--each`, it prints a line of JSON for each check as soon as that check is done;
`clean --each` likewise prints a line before and after each item, then the result. Every item says what removing it
means in `effect`.

For each linked Git worktree it reports the size, the ignored files that removal would delete, and why
it must not be removed, if anything. An unmerged one with no commit and no changed file for 30 days is marked `untouched`, and is
still never removed. With `gh` installed and signed in, each scan asks GitHub for pull requests, so merged ones are
recognised, including squash merges. Without it, or with `"askGitHub": false`, only branches that came in through a
merge commit count as merged.

**Review the ignored files first. The CLI does not ask for a second confirmation.** Pass the entire ID including its prefix, such as `worktree:` for a linked checkout.

`clean` removes only the ids you give it, checking each one again first. It uses `git worktree remove` without
`--force`, so branches and stashes stay, but ignored files in the folder are deleted with it. An id stops working when
the worktree gets new commits or ignored files, so scan again.

It also reports dependency and build folders that can be made again: `node_modules`, `build`, `dist`, `target`,
`.cxx` and `.terraform/providers`. One counts only if Git ignores it, tracks nothing inside it and a matching project
file sits beside it. It is not removed while its checkout is in use or had a file change in the last 24 hours. The
report says how to get each one back.

Without choosing any folders, it also checks:

| Item | What removing it costs | Left alone while |
|---|---|---|
| Gradle and npm download caches | Downloaded again when needed | Gradle runs, or npm is installing |
| Podman images that no container uses, as one item | Downloaded again; marked permanent if one exists only on this computer | |
| Podman volumes that no container uses | Their data, for good | |
| Android emulators | Their apps and data, for good | the emulator runs |
| Trash | Everything in it, for good | |
| Old snap versions, through the helper | Going back to them | |
| System logs older than 2 weeks, through the helper | Reading them, for good | |
| Downloaded package files, through the helper | Downloaded again when needed | |

Other folders of 5 GiB or more are listed so you can look at them. `clean` never removes them.

## Licence

Code: [MIT](LICENSE). Artwork: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [credits and AI disclosure](docs/brand-guidelines.md#attribution).
