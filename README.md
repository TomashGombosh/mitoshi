# Mitoshi Cleaner · ミトシ

*Your silent guardian of memory.*

Mitoshi is a planned Ubuntu desktop widget for monitoring RAM and storage, helping with cleanup, and alerting you when resources run low. It is at an early stage: the repository holds the artwork, design notes and a project skeleton that does not clean anything yet.

It is built as a GNOME Shell extension for developers on Ubuntu 24.04 and 26.04: see the [architecture](docs/architecture.md) and [design brief](docs/design-brief.md).

## Desktop companion

Each transparent 256 × 256 PNG shows a different pose. The wolf's grey coat and ivory markings come from timber wolves. The crimson armor, gold trim, and emeralds draw on Blood Elf art from World of Warcraft.

| Watch · Normal operation | Guard · Rising memory pressure | Rest · Low usage |
| :---: | :---: | :---: |
| ![Seated wolf](assets/desktop/01-watch.png) | ![Standing armored wolf](assets/desktop/02-guard.png) | ![Reclining wolf](assets/desktop/03-rest.png) |
| **Howl · Critical alert** | **Patrol · Cleanup in progress** | **Play · Cleanup complete** |
| ![Howling wolf](assets/desktop/04-howl.png) | ![Wolf stepping forward](assets/desktop/05-patrol.png) | ![Wolf in a play bow](assets/desktop/06-play.png) |

The proposed default pose is Watch. Patrol doubles as the project emblem. A future version could change the gemstone from green to amber to red as memory pressure rises. The pose would also communicate the state without relying on color. All six current images use green gemstones.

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
| `assets/` | Wolf artwork and top-bar icons |
| `helper/` | Root helper, installed separately |
| `tests/` | Tests, run with GJS |
| `scripts/` | Repository checks |

## Development

Needs `gjs` and `git`, and Node.js for linting only.

```bash
npm ci
npm run lint
npm run validate
npm test
```

## Scanning and cleaning

The engine reads the folders to search from `~/.config/mitoshi-cleaner/config.json`:

```json
{"projectFolders": ["~/code"], "ignore": ["~/code/keep-this"]}
```

```bash
gjs -m extension/engine/main.js scan
gjs -m extension/engine/main.js clean <id from the scan>...
```

`scan` only reads. For each linked Git worktree it reports the size, the ignored files that removal would delete, and why
it must not be removed, if anything. With `gh` installed and signed in, merged pull requests are recognised, including
squash merges. Without it, only branches that came in through a merge commit count as merged.

`clean` removes only the ids you give it, checking each one again first. It uses `git worktree remove` without
`--force`, so branches and stashes stay, but ignored files in the folder are deleted with it. An id stops working when
the worktree gets new commits or ignored files, so scan again.

It also reports dependency and build folders that can be made again: `node_modules`, `build`, `dist`, `target`,
`.cxx` and `.terraform/providers`. One counts only if Git ignores it, tracks nothing inside it and a matching project
file sits beside it. It is not removed while its checkout is in use or had a file change in the last 24 hours. The
report says how to get each one back.

## Licence

Code: [MIT](LICENSE). Artwork will be published under CC BY 4.0.
