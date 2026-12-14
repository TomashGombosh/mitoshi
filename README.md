# mitoshi-cleaner

Mitoshi wolf to watch over the RAM, ROM of the ubuntu.

A GNOME Shell extension for developers on Ubuntu 24.04 and 26.04. It is at an early stage: it does not clean anything yet.

- [Architecture](docs/architecture.md)
- [Design brief](docs/design-brief.md)

## Layout

| Path | Contents |
|---|---|
| `extension/` | What is published to the GNOME Extensions website |
| `extension/engine/` | Command-line engine: `domain/` holds rules, `app/` holds use cases |
| `helper/` | Root helper, installed separately |
| `tests/` | Tests, run with GJS |
| `scripts/` | Repository checks |

## Development

Needs `gjs`, and Node.js for linting only.

```bash
npm ci
npm run lint
npm run validate
npm test
```

## Licence

Code: [MIT](LICENSE). Artwork will be published under CC BY 4.0.
