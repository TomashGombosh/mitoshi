# Mitoshi release checklist

GNOME Extensions rejected version 1 on 15 December 2026: the reviewer considered the
code AI-generated ([review 80031](https://extensions.gnome.org/review/80031)).
Submit again only after the maintainer's own review in
[#50](https://github.com/TomashGombosh/mitoshi/issues/50) and the findings of the safety audit in
[#53](https://github.com/TomashGombosh/mitoshi/issues/53) are closed.

## Build the candidate

Use a clean checkout of the reviewed commit. Install Git, Python 3, GJS,
GNOME Shell, unzip and D-Bus. Run the [development checks](../README.md#development)
before building. The packager validates metadata, includes only tracked runtime
files and attribution, and reads back every ZIP entry to compare its contents.

```sh
archive=$(python3 scripts/package-extension.py)
unzip -l "$archive"
sha256sum "$archive"
```

The ZIP must have `metadata.json`, `extension.js` and `prefs.js` at its root.
Keep the helper, build scripts, tests and development assets outside it.
Keep **Mitoshi Cleaner** and `mitoshi-cleaner@tomashgombosh.github.io` for upgrade
compatibility. The repository and support links use
[TomashGombosh/mitoshi](https://github.com/TomashGombosh/mitoshi).

## Test both desktops

Run the matching command on each Ubuntu installation as a regular user.
CI runs both on every pull request. The script starts separate headless Shells
with a temporary home and a private session bus. It checks the bundled engine and
enables and disables the extension twice, allowing a meter refresh in each cycle.

| Ubuntu | Command |
|---|---|
| 24.04 LTS | `scripts/test-extension.sh 46 "$archive"` |
| 26.04 LTS | `scripts/test-extension.sh 50 "$archive"` |

It then uses the panel with key presses, on files it makes itself, and prints a
line for each check:

- The wolf lets clicks through, moves to each corner as it is saved, and keeps it when a dock appears, the
  primary monitor changes or the screen is unlocked. Light and dark styles both apply.
- Dragged with a mouse or a finger, or moved with the arrow keys, he stays where he is dropped, inside the work area, and
  the place is saved. Esc, a click elsewhere, a dock, a password prompt or locking ends the move and saves nothing.
- Permanent and locked items start unticked. With ticking turned off, or settings that cannot be read, every item does,
  and Submit waits for a tick. Leaving the confirmation removes nothing,
  and confirming removes only the ticked items. A removed worktree's branch stays.
- The panel says how to get the missing helper and opens its page. Explain starts off. Once set
  up, it shows the request first, and Cancel sends nothing.
- Preferences opens. Locking stops a scan but lets a cleanup finish, and what it removed is not
  listed after unlocking. Turning the extension off leaves nothing behind, nor any watch on the settings file.

Record the commit, OS, Shell version and ZIP hash. A headless Shell has no screen, lock
screen, password prompt or keyring. Before submitting, check these by hand from
disposable desktop accounts on both versions:

- [ ] Look at the wolf, menu and every panel screen in light and dark styles, and on a second monitor with another scale.
- [ ] Choose each corner in **Preferences › Wolf**. Move the dock and connect or disconnect a display, and check that he stays clear of the top bar and dock and that clicks reach what is behind him.
- [ ] Choose **Move Mitoshi**, drag him to the middle and drop him, then log out and in: he is still there. Start again and press Esc, then again and lock the screen: he is back each time. On GNOME 46, also try it in an X11 session.
- [ ] Choose a temporary project folder in Preferences and scan it. Lock and unlock the real screen during a scan, then check the log for errors.
- [ ] With the helper installed, cancel its password prompt and check that nothing was removed.
- [ ] Save an Explain key in Preferences, inspect the preview with dummy data and cancel without sending.

## Reviewer notes

- Each class releases its own actors, signals and timers. Disabling cancels reads and stops
  scans. A confirmed cleanup can finish after disable to avoid partial worktree removal.
- `panel/engine.js` runs the bundled GJS engine, `engine/main.js`, asynchronously. Scans fan out to
  cleaner processes. The panel submits IDs and the engine rechecks them before removal.
  See [which process loads each file](architecture.md#gnome-review-notes) and
  [how to follow each flow](architecture.md#follow-and-debug-a-flow).
- `engine/adapters/github.js` calls the GitHub CLI, if it is installed and signed in, for pull request
  state in project folders. Every check does this, also in the background, unless the user turns it off
  under **Preferences › Checking**. Explain is a separate opt-in network feature. Each request
  requires a preview and Send. Review [data handling](architecture.md#ai).
- System cleanup uses `pkexec` with a separately installed root-owned helper.
  Review the [fixed actions and permissions](../helper/README.md).
- The ZIP includes the MIT notice and [CC BY 4.0 artwork credit](../assets/ARTWORK).
  Check the [original artwork and AI disclosure](brand-guidelines.md#attribution)
  with the contributors before attesting to rights.

### Draft note for the next submission

The maintainer checks this against their own review in
[#50](https://github.com/TomashGombosh/mitoshi/issues/50), corrects it and sends it. Add the
commit, the ZIP hash and the result of the manual checks above.

> Changes since version 1 (review 80031):
>
> - Settings and notification state are read asynchronously, and the panel icon is destroyed on
>   disable (EGO-X-004, EGO-L-002).
> - The files reported as unused (EGO-P-007) run in a separate process. `panel/engine.js` and
>   `prefs/system.js` start `gjs -m engine/main.js`, which loads them to scan and clean.
> - Classes cancel their pending work instead of checking a "destroyed" flag. Unneeded guards and
>   exception handling are gone, and links open asynchronously.
> - Locking the screen during a cleanup no longer leaves removed items in the list.
>
> An automated test uses the packaged ZIP in headless GNOME Shell 46 and 50: enable, disable, lock,
> scan, cleanup of temporary files, Preferences and the Explain preview. It does not cover a real
> lock screen, the password prompt or the keyring.
>
> AI tools helped write the code, tests and documentation. Commits made with Claude Code name it as
> co-author. The wolf illustrations were generated with OpenAI's image tools.

## Publish after approval

1. Review the [GNOME review guidelines](https://gjs.guide/extensions/review-guidelines/review-guidelines.html)
   and confirm distribution terms, attribution and the checklist above.
2. Publish a GitHub release from the tested commit with a tag such as `v1.0.0`.
   The [helper workflow](../.github/workflows/helper.yml) tests both Ubuntu versions
   and uploads the Debian package. Verify the release asset and installation instructions.
3. Submit the verified ZIP to [GNOME Extensions](https://extensions.gnome.org/upload/).
   Include the reviewer notes, helper release link and tested versions. Record both
   publication links and any review follow-up in issue #17.
