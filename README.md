# Focus Cafe

A cozy café table on your [BUSY Bar](https://busy.app), shared with up to five other BUSY Bar owners. Everyone is a
little pixel critter. It breathes while its person is at the table, and everything else it does, that person really
did: a fidget when they touch their bar, a walk to the counter for a refill, a raised mug. This is body doubling: the
quiet feeling of working alongside other people.

![The demo table on the front display: critters pull up chairs, a shared timer counts down and starts, and the minutes left count down in the corner](images/demo.gif)

## Watch the demo first (2 minutes)

A table fills only when other owners have the app open, so Focus Cafe ships with a demo: a recorded table of you and
five regulars, on a loop. It's always labeled DEMO, it sends nothing, and it runs fast: a second stands for a minute,
so a 75-minute session takes 75 seconds. At a real table the corner's minutes change once a minute.

| When | How |
|---|---|
| The first launch | The front display shows **DEMO? OK** in its top left corner for 30 seconds. Press **OK**. |
| Any time later | Press **Back**, then **OK**: "watch the demo" is the menu's first entry. |
| To leave the demo | Press **Back**, then **OK**: "back to the table" is the menu's first entry. |

<img src="images/first-launch@8x.png" width="432" alt="A first launch: one critter, the café cat, and DEMO? OK in the top left corner of the front display">

The offer goes away after 30 seconds, or at any other button: after that, use the menu. The menu itself is on the
back screen, and while it is open the front display's corner says MENU.

**No BUSY Bar?** Install and open the [BUSY Bar Emulator](https://github.com/busy-app/busybar-emulator), clone this
repository, and run in its root (the path is the emulator's command line on macOS):

```sh
~/.busy-emulator/bin/busy-emulator trust bar-app        # once: the emulator asks whether you trust the folder
~/.busy-emulator/bin/busy-emulator dev bar-app --once   # builds, installs and starts the app
```

**On a BUSY Bar:** install Focus Cafe from the app catalog, or from this repository over USB:
`cd bar-app && npm ci && npm run build && npm run app:install`.

To see real people instead of the demo, open the app on two BUSY Bars at the same time: both sit down at the same
public table (allow half a minute for the other critter to walk in). For a table of your own, choose "start your
usual table" in the menu and share its code.

## What you see

<img src="images/alone@8x.png" width="432" alt="One critter and the café cat under morning windows">

**The café is the front display, the one you watch.** Above is a real table before anyone else is in: a quiet
morning with the café cat. As people sit down, each window shows its person's time of day. While your focus timer
runs, your minutes left sit in the top left corner and your mug drains. Timers that end together end in a clink, every
finished session earns a pastry, and a scarf marks a regular: someone you've shared the table with on three days.
**The back screen has the words:** what's going on, the menu, and the controls that matter right now.

The animation shows the demo, and so does every catalog screenshot with more than one critter.

**The one rule:** a critter breathes while its person is really at the table, and does anything else only when that
person did it. The café itself (steam, the string lights, the café cat) moves on its own, because it's atmosphere,
not people. The demo is the only place where people who aren't real appear.

## Controls

| Control | What it does |
|---|---|
| **Wheel** | Turn to pick a focus length, 5 to 180 minutes. The timer is optional: just sitting is fine. |
| **OK** | Start the timer: the minutes left stay in the front display's corner. Press again to pause (they blink), hold to end it early. |
| **Start** | Raise your mug to the table. Hold to go for a refill, hold again to come back. |
| **Back** | The menu, on the back screen: the demo, start together, nudge a sleepy regular, your usual table, how to use. Back again leaves the café. |

## How it works

- Every bar syncs with the server about every 10 seconds: it uploads its own events with their exact times, and
  downloads the table's.
- Each bar plays other people's events back 25 seconds later, with their original timing. A burst of three fidgets
  plays as three fidgets, with their real gaps.
- A new seat joins the public table with the most people present. Seats are sticky, so the same regulars meet again.
- Private tables are joined only by code. The server never seats strangers there.

## What's in this repository

| Folder | What it is |
|---|---|
| [`bar-app/`](bar-app) | The app (TypeScript). This is the folder the BUSY app catalog builds. `bar-app/src/core/` has no dependencies and is shared with the server and the tools. |
| [`server/`](server) | The café's server: Node 24, Fastify, zod, SQLite. Its [README](server/README.md) covers the API, running and hosting. |
| [`sim/`](sim) | Simulated neighbors for development: fake bars that sit at a table and act like people. It refuses to run against production. |
| [`tools/`](tools) | The core's tests, the renderer's sample scenes and the sound generator. |
| [`NOTES.md`](NOTES.md) | The BUSY Bar facts the code is shaped around (heap, draw cost, fetch limits), each with how it was checked. |

Every source file opens with a comment that says what it is for. A good reading order:

1. [`bar-app/src/main.ts`](bar-app/src/main.ts) starts the app and maps the other files.
2. [`bar-app/src/app.ts`](bar-app/src/app.ts) is the app. Its header shows the flow: input, the table model, sync, draw.
3. [`bar-app/src/core/table.ts`](bar-app/src/core/table.ts) holds every rule about who moves when.
   [`tools/test/table.test.ts`](tools/test/table.test.ts) reads as its specification.
4. [`bar-app/src/core/scene.ts`](bar-app/src/core/scene.ts) and [`frontart.ts`](bar-app/src/core/frontart.ts) draw
   the 72x16 scene and its pixel art.
5. [`server/src/app.ts`](server/src/app.ts) has the server's five routes; `/v1/sync` is the call a bar makes every 10
   seconds. The rules behind them (seating, private tables, events, retention) are in
   [`server/src/cafe.ts`](server/src/cafe.ts).

## Tests

```sh
npm test                                   # the core: no dependencies, Node 24
cd server && npm ci && npm run lint && npm test   # the server, and two bars with it end to end
```

The core's test files are named after the file they test (`tools/test/table.test.ts` for `core/table.ts`). The
server's are named after what they cover, through its HTTP routes: `register`, `sync`, `seating`, `privateTables`,
`retention`; `bars.test.ts` runs two real bars against the server end to end. `npm run snapshots` writes PNGs of the
renderer's sample scenes to `tools/snapshots/`.

Everything was built and checked in the BUSY Bar Emulator, on firmware 1.5.1 and 1.3.1. The app has not run on a
physical BUSY Bar yet.

<details>
<summary>Run a full table on your own computer</summary>

You need the BUSY Bar Emulator and Node 24. `busy-emulator` is the emulator's command line
(`~/.busy-emulator/bin/busy-emulator` on macOS).

1. Start the server: `cd server && npm ci && PORT=8787 npm run dev`
2. In a second terminal, let the emulator reach it, install the app, point it at your server, then start it:
   ```sh
   busy-emulator allow-local 8787
   cd bar-app
   busy-emulator build && busy-emulator install
   busy-emulator settings set server_url=http://127.0.0.1:8787
   busy-emulator run
   ```
3. From the repository's root, add five simulated neighbors with sped-up sessions: `npm run sim -- --count 5 --fast`

</details>

## Privacy

No names, accounts, locations or free text. The server keeps a random seat ID, a coarse timezone offset and
fixed-type events, and its logs hold network addresses. Events are deleted after 3 days, and unused seats and
private tables after 30. Who your regulars are stays on your bar. The full policy: [focus-cafe.fly.dev/privacy](https://focus-cafe.fly.dev/privacy).

## License and credits

MIT. The idea and the design decisions are by andrewoidle; the code was written with
[Claude Code](https://claude.com/claude-code). Two of the five color themes use the published palettes of
[Solarized](https://github.com/altercation/solarized) and [Nord](https://www.nordtheme.com)
([notices](bar-app/THIRD-PARTY.md)). The sounds are synthesized by `tools/make-sounds.ts`, and the critters are drawn
in `bar-app/src/core/sprites.ts`.
