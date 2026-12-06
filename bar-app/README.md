# Focus Cafe: the app

This folder is the BUSY Bar app, as the BUSY app catalog builds it. What the app is, how to watch its demo and how
the project fits together are in the [repository's README](../README.md). The text the catalog shows is
[`CATALOG.md`](CATALOG.md).

## Build and run

Node 24 (`.nvmrc`).

```sh
npm ci
npm run typecheck
npm run build         # dist/app.andrewoidle.focuscafe.tgz
npm run app:install   # on a BUSY Bar connected over USB
```

Or open this folder in the [BUSY Bar Emulator](https://github.com/busy-app/busybar-emulator): no BUSY Bar needed.
The first launch offers the demo.

## Where things are

| Path | What it is |
|---|---|
| `src/main.ts` | Starts and stops the app, and reads its settings. |
| `src/app.ts` | The app: the owner's controls, the table and the demo, the menu, the sync with the server. |
| `src/core/` | Plain TypeScript with no BUSY Bar APIs, shared with the server and the tests: the table model, replay, the scene and its pixel art, the back screen's words, the wire format, the demo. |
| `src/display.ts`, `src/net.ts`, `src/bar.ts` | The displays, the Focus Cafe server, and the bar's own HTTP API. |
| `src/appmeta/` | The manifest, the settings and the icons. |
| `catalog.json`, `screenshots/` | The catalog's listing and its pictures. |

MIT: see [LICENSE](LICENSE).
