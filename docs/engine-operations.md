# Engine operations

The rules, use cases and cleaners in `extension/engine/` never touch the computer
themselves. They receive the operations below from an entry point. Two sets exist:

| | GNOME extension | Node.js |
|---|---|---|
| Entry point | `extension/engine/main.js` | `desktop/engine/main.js` |
| Works on every system | - | `desktop/engine/adapters/` |
| Differs by system | `extension/engine/adapters/` (Ubuntu) | `desktop/engine/systems/` (Linux so far) |
| Given to the cleaners in | `extension/engine/cleaners.js` | `desktop/engine/cleaners.js` |

Both must keep the promises on this page. `tests/engine/` holds the scenarios that both
engines run, and `tests/desktop/linux/comparison.test.js` asks both about the same folders.

An operation that cannot find out must fail. A failure is shown to the user, and what
could not be checked is never offered.

Paths are full paths with `/` between their parts, on Windows too.

## Files and folders (`folders`)

None of these follows a link, except `realPath`.

| Operation | Promise |
|---|---|
| `findFolders(root, names)` | Folders with one of the names, and `.terraform/providers`. Nothing in `.git`, in `.terraform/modules` or inside a match. Returns `{folders, error}`, in any order: what was found counts even when some folders could not be read |
| `isFolder`, `isFile` | What the path itself is. A link is neither |
| `isPlainFolder(base, relative)` | Whether each part below `base` is a folder and no link |
| `exists` | Whether something is there, a broken link included |
| `namesIn` | The names in a folder. Fails when one is not text |
| `readText`, `modifiedTime` | The contents as UTF-8; the last change in microseconds |
| `containsGitEntry` | Whether there is a `.git` anywhere below the folder |
| `changedSince(root, seconds)` | Whether a file changed after that time. Folders and `.git` do not count |
| `realPath` | The path with every link followed. Parts that do not exist stay as they are |
| `removeFolder` | Removes a real folder with all it holds. Fails for anything else, and when something is left |
| `removeFile` | Removes one file |
| `removePaths` | Removes files, links and folders, and goes on past what cannot be removed. The caller looks at what is left |

Every removal:

- takes only full paths. The Node.js engine also refuses a whole disk and paths with `..`
  or a `/` at the end;
- removes a link and never what it leads to;
- leaves alone what is on another device than the path it was given, such as a mounted disk.

## Sizes

| Operation | Promise |
|---|---|
| `sizeBytes(path)` | The space used on disk. Fails when a part cannot be read |
| `readableBytes(path)` | The same, counting what can be read |
| `folderSizes(root, depth)` | `{folders: [{path, sizeBytes}], unreadable}`, with a line naming each part that could not be read |

A file with several names counts once, a link counts for itself, and nothing on another
device counts.

## Git, GitHub and Podman

| Operation | Promise |
|---|---|
| `git` | Runs `git` without optional locks and without the repository's file-watching program. `removeWorktree` is never forced |
| `git.containsCheckout(worktree)` | Whether another checkout is inside, leaving out `node_modules` and `.terraform` |
| `findRepositories(root, {skipUnreadable})` | Checkouts down to four levels, in any order. Hidden folders, `node_modules` and links are not entered |
| `pullRequests(folders)` | What GitHub knows of each repository's branches, asked at the same time. `null` when it cannot be asked |
| `podman` | Images and volumes, and their removal by ID or name |

Programs get their arguments as a list and never through a shell. `GIT_DIR`,
`GIT_WORK_TREE`, `GIT_INDEX_FILE` and `GIT_COMMON_DIR` are taken out of their
environment. The Node.js engine finds programs only in the full paths of `PATH`.

## Identity, settings and time

| Operation | Promise |
|---|---|
| `findingId(kind, ...parts)` | `kind:` and the SHA-256 of the parts as JSON. The same in both engines |
| `loadConfig()` | `{projectFolders, ignore}` as full paths. Fails when the file cannot be read or holds something else |
| `now()` | The time in seconds |

## What differs by system

`desktop/engine/system.js` picks these. A system without them is refused as a whole.

| Operation | Promise |
|---|---|
| `processPaths(engine)` | The folders processes work in, and their arguments |
| `openPaths(engine)` | The files and folders processes hold open |
| `processCommands(engine)` | The arguments of each process |
| `engineProcess()` | The process whose helpers are Mitoshi's own. They never count as using a folder. The name an engine gives itself is believed only from the parent process |
| `programs()` | The programs using the most processor over one second, and the most memory |
| `systemTool()` | Old snaps, logs and package files, and the helper that removes them |
| `places()` | Where the settings file, the last scan and the Trash are |
| `broadFolders()` | Desktop, Documents and Downloads, which are never suggested whole |

## Where the two engines differ

- The Node.js engine takes a path it may not look at for something that is there. GIO
  takes it for missing.
- `rm` holds each folder open while it empties it. Node.js has no such function, so its
  engine looks at each folder right before it goes in. A program that can write there and
  swaps a folder for a link in that very moment could still lead the removal elsewhere.
