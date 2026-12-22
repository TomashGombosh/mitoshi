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

- The wolf lets clicks through and follows the primary monitor. Light and dark styles both apply.
- Permanent and locked items start unticked. Leaving the confirmation removes nothing,
  and confirming removes only the ticked items. A removed worktree's branch stays.
- The panel says how to get the missing helper. Explain starts off.
- Preferences opens. Locking stops a scan, unlocking brings back one wolf, and turning
  the extension off leaves nothing behind.

Record the commit, OS, Shell version and ZIP hash. A headless Shell has no screen, lock
screen, password prompt or keyring. Before submitting, check these by hand from
disposable desktop accounts on both versions:

- [ ] Look at the wolf, menu and every panel screen in light and dark styles, and on a second monitor with another scale.
- [ ] Choose a temporary project folder in Preferences and scan it. Lock and unlock the real screen during a scan, then check the log for errors.
- [ ] With the helper installed, cancel its password prompt and check that nothing was removed.
- [ ] Turn on Explain, inspect the preview with dummy data and cancel without sending.

## Reviewer notes

- `extension.js` owns actors, signals and timers. It cancels meter reads and stops scans
  on disable. A confirmed cleanup can finish after disable to avoid partial worktree removal.
- `panel/engine.js` runs the bundled GJS engine asynchronously. Scans fan out to cleaner
  processes. The panel submits IDs and the engine rechecks them before removal.
- `engine/adapters/github.js` can call the signed-in GitHub CLI for pull request
  state in project folders. Explain is a separate opt-in network feature. Each request
  requires a preview and Send. Review [data handling](architecture.md#ai).
- System cleanup uses `pkexec` with a separately installed root-owned helper.
  Review the [fixed actions and permissions](../helper/README.md).
- The ZIP includes the MIT notice and [CC BY 4.0 artwork credit](../assets/ARTWORK).
  Check the [original artwork and AI disclosure](brand-guidelines.md#attribution)
  with the contributors before attesting to rights.

## Publish after approval

1. Review the [GNOME review guidelines](https://gjs.guide/extensions/review-guidelines/review-guidelines.html)
   and confirm distribution terms, attribution and the checklist above.
2. Publish a GitHub release from the tested commit with a tag such as `v1.0.0`.
   The [helper workflow](../.github/workflows/helper.yml) tests both Ubuntu versions
   and uploads the Debian package. Verify the release asset and installation instructions.
3. Submit the verified ZIP to [GNOME Extensions](https://extensions.gnome.org/upload/).
   Include the reviewer notes, helper release link and tested versions. Record both
   publication links and any review follow-up in issue #17.
