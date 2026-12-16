# Mitoshi release checklist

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
The script starts a separate headless Shell with temporary settings and a
private session bus. It checks the bundled engine and enables and disables
the extension twice, allowing a meter refresh in each cycle.

| Ubuntu | Command |
|---|---|
| 24.04 LTS | `scripts/test-extension.sh 46 "$archive"` |
| 26.04 LTS | `scripts/test-extension.sh 50 "$archive"` |

Record the commit, OS, Shell version and ZIP hash. Before submitting, use
disposable desktop accounts on both versions for the interactive checks.

- [ ] Open the menu, change monitors, switch light and dark styles, and check click-through on the wolf.
- [ ] Choose a temporary project folder, scan it, lock and unlock during a scan, then check for duplicate actors and errors.
- [ ] Confirm permanent items start unchecked. Cancel confirmation, then test removal only on disposable fixtures.
- [ ] Check the missing-helper hint and cancel a password prompt with the helper installed.
- [ ] Verify Explain starts off. Inspect the preview with dummy data and cancel without sending.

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
