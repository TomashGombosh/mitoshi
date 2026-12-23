# Mitoshi Cleaner: architecture

Mitoshi is a GNOME Shell extension with a wolf that watches a developer's Ubuntu computer (CPU, memory, disk, leftover development files), advises what to clean, and cleans it after the user submits.

## Decisions

| # | Topic | Decision |
|---|---|---|
| 1 | Audience | Developers on Ubuntu |
| 2 | Structure | A shell extension and a separate command-line engine |
| 3 | What can be deleted | Rebuildable items, plus known permanent items |
| 4 | Administrator cleanups | A small root helper |
| 5 | Distribution | GNOME Extensions website; helper installed separately |
| 6 | Engine | Written in GJS and bundled in the extension. Its rules and cleaners also run on Node.js, for a desktop app |
| 7 | Advice | Fixed rules, plus optional AI |
| 8 | AI data | Totals and names, with home path and username removed |
| 9 | AI providers | Claude, OpenAI, Gemini, OpenRouter |
| 10 | AI interaction | "Explain" buttons only, no chat |
| 11 | Project discovery | The user chooses folders; tool caches are checked automatically |
| 12 | Ubuntu versions | 26.04 LTS (GNOME 50) and 24.04 LTS (GNOME 46) |
| 13 | Releases | One release with all features |
| 14 | Licences | Code: MIT. Artwork: CC BY 4.0 |

## Dependency direction

Keep decisions independent of GNOME, subprocesses and file access. The entry points
supply these operations to the modules that need them. Paths below are relative to
`extension/`, except those that start with `desktop/`.

| Module | Allowed imports |
|---|---|
| `engine/domain/` | Other domain files in the same directory |
| `engine/app/` and `engine/cleaners/` | Files in their own directory and engine domain files |
| `monitor/meters.js`, `mood.js`, `schedule.js` | Each other and engine domain files |
| `panel/advice.js` | Engine domain files |
| `panel/scanner.js` | Panel advice and engine domain files |
| `engine/cli.js` | Engine domain files |
| `desktop/engine/adapters/` | Each other, `node:*` and engine domain files |
| `desktop/engine/systems/` | The adapters above, `node:*` and engine domain files |
| `desktop/engine/main.js`, `cleaners.js` | Anything in `desktop/engine/`, `node:*`, and from the extension only `engine/domain/`, `app/`, `cleaners/` and `cli.js` |

For example, a cleaner receives filesystem operations from `engine/cleaners.js`.
The CLI wires cleaners together in `engine/main.js`. In the Shell, `extension.js`
supplies the engine runner and scan store to the scanner. Keep GIO meter reads
in `monitor/sources.js` and calculations in `monitor/meters.js`.

`desktop/engine/` is a second engine around the same rules, use cases and cleaners. It
runs on Node.js, is not part of the ZIP, and takes the same commands and prints the same
JSON. [Engine operations](engine-operations.md) says what both sets of adapters promise.

Use static imports in the modules above. ESLint checks imports and re-exports
and rejects dynamic imports there. Keep GTK out of the Shell and Shell UI
libraries out of preferences.

Run `npm run lint` to check the repository. Run `node --test tests/architecture.test.mjs`
to check allowed and forbidden examples against the ESLint configuration.
Update the table and those examples together when changing a dependency rule.

## GNOME review notes

The Shell uses asynchronous GIO for settings, meter readings, saved scan results,
the notification rate-limit file and opening links and folders. The engine and GTK
preferences still use synchronous configuration reads in their own processes.

Each class releases what it creates in its own `destroy()`: timers first, then
signals and file monitors, then actors. Pending reads are cancelled rather than checked against an
"enabled" flag. Two things outlive `disable()` on purpose: a cleanup that has
started, in its own process, and a write to the saved scan or of the wolf's new place.

Three entry points load every JavaScript file in the ZIP:

| Entry point | Process | Loads |
|---|---|---|
| `extension.js` | GNOME Shell | `monitor/`, `panel/`, `ui/`, `wolf/` and a few engine files for settings, saved state, the keyring and finding types |
| `prefs.js` | Preferences | `prefs/`, the provider list and schedule, the watch on the settings file, and the engine files for settings, folders and the keyring |
| `engine/main.js` | `gjs -m`, started by the other two | Everything else in `engine/` |

`panel/engine.js` starts the engine for scans, cleanups and program readings, and
`prefs/system.js` starts it for folder suggestions. Shexli's import check begins at
`extension.js` and `prefs.js`, so it reports the files that only the engine loads
(EGO-P-007). All 20 that it listed for version 1 are among them: ten in
`engine/adapters/`, two in `engine/app/` and eight in `engine/cleaners/`. The engine
needs each one. `tests/architecture.test.mjs` fails if a shipped file is loaded by
none of the three, or if the Shell loads a cleaner.

## Follow and debug a flow

Read the Shell's log with `journalctl -f -o cat /usr/bin/gnome-shell` and the
preferences' with `journalctl -f -o cat /usr/bin/gjs`. The engine prints JSON and
can be run without the Shell.

**Enable and disable.** `extension.js` creates everything in `enable()` and releases
it in `disable()`, just below. GNOME also calls both when the screen is locked and
unlocked. Run `gnome-extensions disable` and `enable` with the extension's UUID and
watch the log.

**Scan.** `Panel._opened()` or `BackgroundScans.check()` calls `Scanner.scan()`.
`engineLines()` in `panel/engine.js` starts `scan --each` and passes on each line it
prints. In the engine, `scanEachLine()` starts one process for each cleaner in
`engine/cleaners/`. Each line reaches `Advice.add()`, then `Panel._changed()` draws the
list. To see the same lines, run `gjs -m extension/engine/main.js scan --each`. Add a
kind instead of `--each`, such as `scan cache`, to run one cleaner.

**Confirm and remove.** `Panel._confirmScreen()` lists the ticked items. Its Remove
button calls `Panel._clean()`, which forgets the saved scan and starts
`clean --each` with item IDs. `engine/app/clean.js` scans again, skips IDs that no
longer match, and calls the cleaner's `remove()`, which checks the item once more.
To debug it, run `gjs -m extension/engine/main.js clean --each <id>` with an ID from a
scan. This removes the item, so use a disposable account.

**Explain.** `explainButton()` in `ui/explanation.js` calls `previewItem()`, which
builds the request in `panel/explanations.js` and shows it. Only Send calls
`sendExplanation()`, which reads the key and posts that same body from
`panel/provider.js`. Closing the menu cancels it. Run `gjs -m tests/run.js panel` to
follow it with stand-in providers.

## Components

```
GNOME Shell extension            engine (GJS, subprocess)        root helper (separate install)
  wolf, top bar icon, panel  ->    scan  -> findings as JSON  
  live CPU and memory meters       clean <ids>              ->     pkexec: three fixed actions
  preferences, AI "Explain"
```

- The interface passes item IDs to the engine, never file paths.
- The engine rechecks every item immediately before deleting it.
- An item's ID reflects what the user saw, so it stops matching when a worktree gets new commits or ignored files.
- Live meters are read by the extension. Disk and project scans run in the engine when the panel opens, unless the
  last scan is less than five minutes old, and in the background a few times a day. A scan runs every cleaner at the
  same time, each in an engine process of its own, and the panel lists each cleaner's items as soon as it finishes
  (`scan --each`). Until a check reports again, the panel shows what it found last time.
- A background scan runs when the last scan, from the panel too, is 6 hours old. The first waits 10 minutes after the
  extension starts, which is at login and again after the screen is unlocked. None runs while the panel is open,
  cleaning or scanning, on battery, in power saver, or when turned off in the preferences (`backgroundScans` in the
  settings file). It runs at the lowest processor and disk priority (`nice`, `ionice`), and it only scans.
- The last scan is kept in `~/.cache/mitoshi-cleaner/last-scan.json`, readable only by its owner, because GNOME turns
  extensions off while the screen is locked. The panel shows it straight away. Starting a
  cleanup deletes it, so unlocking in the middle of one cannot bring back items that are gone.
- The panel follows a cleanup line by line (`clean --each`). Closing the menu or turning the extension off never stops
  a cleanup half way: a worktree could be left half removed.
- Without the helper installed, its items show how to install it. Everything else works.
- System files are sized without administrator rights, from `snap list --all` and folder listings, one item for each
  of the helper's actions. They never start ticked, because removing them asks for a password. The engine runs the
  helper once for all the ticked ones, so the password is asked for once, and measures what was freed by checking
  again. The helper prints one line of JSON per action; pkexec's exit codes say when the password was not given.

## Cleaners

| Cleaner | Kind | Needs helper |
|---|---|---|
| Git worktrees | Permanent | No |
| `node_modules`, build folders | Rebuildable | No |
| Terraform providers | Rebuildable | No |
| Gradle and npm caches | Rebuildable | No |
| Podman images (one item) | Rebuildable; permanent if one exists only on this computer | No |
| Podman volumes | Permanent | No |
| Trash | Permanent | No |
| Android emulators | Permanent | No |
| Earlier versions of snaps in use (one item) | Permanent | Yes |
| System logs older than 2 weeks (one item) | Permanent | Yes |
| Downloaded package files (one item) | Rebuildable | Yes |

Other folders of 5 GiB or more, one or two levels below the home folder, are reported with an "Open folder" button.
Mitoshi never deletes them.

## Safety rules

1. Nothing is deleted without a submit and a confirmation. The command line has neither: it removes the IDs it is
   given.
2. Permanent items, and items that ask for a password, are never ticked for the user. Items that can be made again are,
   unless the user turned that off (`preselect` in the settings file) or the settings cannot be read.
3. Project files are only touched inside the folders the user chose, minus an ignore list. The preferences refuse the
   whole home folder or disk as a project folder. A project file, cache, emulator or Trash folder is left alone when it
   lies in an ignored folder or holds one (`leftAlone()` in `engine/domain/paths.js`). An ignored folder
   counts by the name the user gave it and by where that leads when links are followed.
4. A worktree is offered only if it is merged, has no uncommitted changes, is not in use and holds no folder from the
   ignore list. Ignored files that would go with it (such as `.env.local`) are listed first. Branches and stashes are kept. A worktree with another Git checkout inside is not offered.
5. "In use" means a running process works in the folder or names it; for caches and emulators, also that it holds a
   file there open. Mitoshi's own processes never count: the engine and everything it
   started, including the engines of a scan that runs its checks at the same time.
6. Build folders and dependencies are not offered while in use or recently changed: a file anywhere in the checkout
   changed in the last 24 hours. Each must also be ignored by Git, hold no tracked files and sit beside a matching
   project file.
7. The root helper is root-owned, accepts only action names, finds its own targets and asks for the password on every
   run. Its permission (`auth_admin`) allows only an administrator at the computer itself. The engine runs it only when
   root alone can change it. Its path is fixed in the code: no setting or environment variable changes it.
8. A snap turned off with `snap disable` is left alone, with all its versions. snap marks its current version the same
   way as an earlier one, and removing the only version removes the snap. The engine and the helper both apply this.

## AI

- Explanations are off by default. The panel passes a single finding to `panel/explanations.js`,
  which builds a frozen preview with a sanitized name, category, size and risk.
  Paths, IDs, ignored files, command lines, selection state and file contents stay local.
- Each Send uses the exact previewed body. Provider and model are rechecked before and after
  key lookup. The per-provider key lives in GNOME Keyring and travels in the authentication header.
- `panel/provider.js` uses fixed HTTPS endpoints with redirects disabled. Anthropic uses Messages.
  OpenAI, Gemini and OpenRouter use Chat Completions. Closing the review cancels pending work.
- Responses are bounded and rendered as plain text. The explanation view receives no cleanup
  or selection controls. Tests inject fake provider responses and never call external AI services.

## Moods

The artwork is in `assets/`.

| Pose | Shown when |
|---|---|
| `watch` | Normal operation (default) |
| `rest` | Low usage |
| `guard` | Disk, memory or CPU is high |
| `howl` | Critical |
| `patrol` | Cleanup is running |
| `play` | Cleanup is complete |

`patrol` is shown while the panel cleans, and `play` for a minute after, or until the result is closed. The others come
from readings taken every 5 seconds by the extension:

| Pose | When |
|---|---|
| `howl` | The fullest disk (home or `/`) is 90% used, or less than 5% of memory is available |
| `guard` | The fullest disk is 80% used, less than 15% of memory is available, or the processor has been more than 90% busy for 5 minutes |
| `rest` | The processor has been less than 10% busy for 5 minutes, and nothing is high |
| `watch` | Anything else |

- A raised pose stays until readings have been lower for a minute, so the wolf does not flicker at a limit.
- A busy processor alone never makes him howl.
- Only starting to howl notifies, at most once a day. When it last did is kept in
  `~/.local/state/mitoshi-cleaner/state.json`, so logging in again does not repeat it. When the disk is full, the
  notice says how much the last scan found to clean.
- A reading that cannot be taken is shown as unknown and raises nothing.
- The panel shows the readings and the programs using the most processor and memory. Processes of one program
  count together. Programs are measured only while the panel is open, by the engine's `programs` command, because
  reading every process takes longer than a frame. Nothing is ever closed.

A failed check has no pose yet.

## Where the wolf sits

He sits in the main display's work area, in the bottom right unless `wolfPosition` in the settings file says otherwise.
It holds a corner's name, or the share of the free space left of him and above him, from 0 to 1. The corners are the
four extremes. `wolfPlace()` in `engine/domain/settings.js` turns that into pixels, again whenever the dock, the top bar
or the displays change, so he can never leave the work area.

Clicks pass through him, so he cannot be dragged as he is. **Move Mitoshi** starts a `WolfMove` (`wolf/move.js`): a
transparent cover over the whole screen takes all input through `Main.pushModal`, as an open menu does. It ends, and
gives the input back, when he is dropped, on Esc or a press elsewhere, when a password prompt or the lock screen takes
the input, when the work area changes, and when the extension is turned off. Only a drop or Enter saves. GNOME Shell's
own `ui/dnd.js` does not fit: it moves an actor back unless another actor accepts the drop, and takes it out of the layer
that lets clicks through.

`WolfPlace` (`wolf/place.js`) keeps him in his place and saves a drop with asynchronous GIO, keeping the other settings.
If the file cannot be read or written, it stays as it is, he goes back and a notification says why. Preferences save the
setting from their own process. Each side watches the file with `monitor/settings.js`, so he moves at once and an open
Wolf page follows a drag. The first save on a new computer also creates the folder, which GLib notices only within about
4 seconds. A file that cannot be read leaves him where he is.

## Animation

Built by a separate agent. The core work (engine, cleaners, helper, AI) does not depend on it.

The boundary: the core decides which pose applies and passes its name (`watch`, `rest`, `guard`, `howl`, `patrol`, `play`). The animation code draws and moves that pose, and reads no scan data.

The first release has three: breathing, blinking and an ear twitch, each on `watch`, `rest` and `guard`.

- Driven from JavaScript with GNOME Shell's animation system. Desktop art is still PNG images; parts are stacked as separate actors.
- Movement is occasional, to keep CPU use low.
- Animation stops when animations are turned off in Ubuntu's settings or the wolf is hidden.
- Every timer is removed when the extension is disabled.

## Build order (internal, one release)

1. Engine that only scans.
2. Cleaners that need no password, tested on throwaway folders and repositories.
3. Panel and pose selection. The wolf's animations are built in parallel.
4. Root helper.
5. AI.
6. Testing on both Ubuntu versions, then submission.

## Defaults

Confirmed by the owner.

- **Merged check:** uses the `gh` command when present. Without it, a branch counts as merged only if it came into the default branch through a merge commit, which misses squash and fast-forward merges. Every check asks GitHub, also in the background, so that the notice's total and the panel agree. `askGitHub` in the settings file turns it off for all of them.
- **Settings file:** chosen folders and the ignore list live in `~/.config/mitoshi-cleaner/config.json`, so the command line works without the extension.
- **Folder suggestions:** up to eight folders that hold Git checkouts. Home, Desktop, Documents and Downloads are never suggested whole.
- **Old worktrees:** an unmerged worktree with no commit and no changed file for 30 days is marked `untouched`. It is
  still never offered for removal, because unmerged work could be lost.
- **Helper packaging:** a `.deb` on GitHub Releases, built and attached by CI when a release is published.

## Risks

- **Website review:** reviewers reject extensions that look AI-generated, and the developer must be able to explain the code. An extension that deletes files and starts processes is likely to be read closely.
- **One large release:** problems in review or on 24.04 delay everything. GitHub Releases is the fallback.
- **Two GNOME versions:** some interface code may differ between 46 and 50.
- **Names sent to AI:** branch and folder names can reveal confidential work.
