# Root helper

`mitoshi-cleaner-helper` removes the system files Mitoshi cannot remove as you:

| Action | What it runs | What goes |
|---|---|---|
| `snaps` | `snap remove NAME --revision=REV` for each version `snap list --all` marks disabled, of snaps that also have a version in use | Earlier snap versions, kept to go back to |
| `logs` | `journalctl --vacuum-time=2weeks` | Archived system logs older than 2 weeks |
| `packages` | `apt-get clean` | Package files apt downloaded; it downloads them again when needed |

Mitoshi runs it through `pkexec`, which asks for an administrator's password every time:

```bash
pkexec /usr/libexec/mitoshi-cleaner-helper snaps logs packages
```

## Rules

- It accepts only action names, each once. Anything else stops it before it does anything (exit status 2).
- It finds its own targets and uses none of the caller's environment: it sets its own `PATH` and locale.
- It leaves a snap turned off with `snap disable` alone, with all its versions. snap marks the current version of such a
  snap disabled too, and removing it could remove the snap.
- It refuses to run as anyone but root (exit status 3).
- It prints one line of JSON for each action, such as `{"action":"logs","done":true}`, and exits with 1 when one was
  not done. A failed action does not stop the next.
- Its permission, `io.github.tomashgombosh.mitoshi-cleaner.helper`, asks for an administrator's password on every
  run (`auth_admin`, never kept) and allows nothing from a remote or inactive session.
- The engine runs it only when it is a file only root can change, and its permission and `pkexec` are installed.
- Its path, `/usr/libexec/mitoshi-cleaner-helper`, is fixed in the engine's code. No setting or environment variable
  changes it.

## Install

Get `mitoshi-cleaner-helper_*_all.deb` from the
[latest release](https://github.com/TomashGombosh/mitoshi/releases/latest), then open it in App Center or run:

```bash
sudo apt install ./mitoshi-cleaner-helper_*_all.deb
```

It installs `/usr/libexec/mitoshi-cleaner-helper` and
`/usr/share/polkit-1/actions/io.github.tomashgombosh.mitoshi-cleaner.helper.policy`. To remove it:

```bash
sudo apt remove mitoshi-cleaner-helper
```

## Build

```bash
helper/build-deb.sh 1.0.0 dist
```

CI builds the package on every pull request, installs it on Ubuntu 24.04 and 26.04, and runs it as root there. When a
release is published, it attaches the package to the release, versioned from the tag without its leading `v`.
