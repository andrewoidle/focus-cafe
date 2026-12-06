# Focus Cafe's server

Seats, tables and events for Focus Cafe, the café body-doubling app for BUSY Bar. Node 24, TypeScript (strict, ESM),
Fastify, zod, SQLite (better-sqlite3, WAL). It stores a random seat ID and a coarse timezone offset (half hours)
until the seat has gone unused for 30 days, and fixed-type events for 3 days. No names, no locations. The privacy
page it serves is at `/privacy`.

| File | What it is |
|---|---|
| `src/index.ts` | Starts the server and its two timers (presence every 5 s, retention hourly), and stops them cleanly. |
| `src/app.ts` | The HTTP API: settings, the five routes, authentication, rate limits, the privacy page. |
| `src/cafe.ts` | The café's rules on the database: seating, private tables, presence, events, retention. |
| `src/db.ts` | Opens SQLite and applies `src/migrations/`. |

## Run it locally

```sh
nvm use 24                 # .nvmrc says 24
npm install
npm run dev                # http://localhost:8080, restarts on change, database in ./data/
npm test                   # vitest, through fastify.inject(): no port needed
npm run build && npm start # compiled to dist/, as in production
```

Settings come from environment variables only; `.env.example` lists them all with their defaults. `npm run dev`
reads `.env` if there is one.

### With the BUSY Bar Emulator

An app in the emulator cannot reach this computer until you allow the port. With Focus Cafe installed in the
emulator:

```sh
PORT=8787 npm run dev
~/.busy-emulator/bin/busy-emulator allow-local 8787
~/.busy-emulator/bin/busy-emulator settings set server_url=http://127.0.0.1:8787 --restart
```

## API

All `/v1` calls except register send `Authorization: Bearer <seatId>.<secret>`. Bodies are JSON with no unknown
fields; responses are small JSON with a plain `Content-Length`, no compression and no chunking (a BUSY Bar on
firmware 1.3.1 crashes on chunked or gzipped answers, and a 40 KiB answer ran its heap out of memory: see
`../NOTES.md`).

| Call | Does |
|---|---|
| `GET /health` | `{ ok, version }` |
| `GET /privacy` | the privacy page |
| `POST /v1/register` | `{ seatId, secret }`: a new seat |
| `POST /v1/sync` | uploads the bar's events, heartbeat, seats the bar (its table code `k`, or a public table), downloads the table's events after a cursor (at most 50, `more: true` for the rest), the roster and the server's `now` |
| `POST /v1/tables` | creates a private table and seats the caller there: `{ code }` |

A bar joins a private table by sending its code as `k` with every sync, and goes back to a public table by sending
`k: ""`. A refused code comes back as `ke` (`invalid`, `full` or `limited`).

The wire format (short keys) is defined once, in `../bar-app/src/core/wire.ts`, shared with the bar. A sync body
may carry `h: 1`: the owner hides their window's time of day, so the roster sends `z: null` and the join event no
offset (the offset is still kept, coarse, for seating).

Social events are checked before they are stored: a `nudge` must go to someone else at the same table, at most once
per 30 minutes per person; an `invite` must start within 10 minutes; an `invite_join` must name an invite of the same
table, by someone else, that has not started yet.

Rate limits (in memory: the server is a single instance): register per address, one sync per 4 s per seat (a
goodbye has its own 4 s, so leaving is never refused for following a sync), one fidget per 2 s, one nudge per
person per 30 min, join-code attempts per seat (5 / 10 min) and per address (20 / hour), private tables created per
seat (3 / hour). The client's address comes from `X-Forwarded-For`, `TRUST_PROXY_HOPS` from the right (2 on Fly.io).
An IPv6 /64 counts as one address (`addressKey()` in `src/app.ts`): one connection holds a whole /64.
The events table has a ceiling of a million rows, whatever anyone uploads.

Table assignment: a new seat joins the public table with the most people present (then the closest timezone),
among tables with room. Room counts present people and regulars active in the last 2 days, so absent regulars do
not keep newcomers apart. Seats are sticky, but someone arriving at a table where nobody is present joins a table
where people are, if it has room, and someone whose usual table already has six people present gets another one.
Private tables are joined only by code.

Jobs: a presence sweep every 5 s (a bar silent for 35 s leaves the table, as a `leave` event) and retention every
hour (events after 3 days; quiet members after 14 days; seats after 30 days; unused private tables after 30 days;
lonely public tables merge).

## Docker

Build from the repository's root, since the image needs two files of the bar app:

```sh
docker build -f server/Dockerfile -t focus-cafe-server .
docker run -p 8080:8080 -v focus-cafe-data:/data focus-cafe-server
```

Two stages: the build stage compiles TypeScript, the runtime stage is `node:24-slim` running as the `node` user, with
the SQLite file on the `/data` volume.

## Hosting

The public server is https://focus-cafe.fly.dev: one small always-on machine on Fly.io (region `iad`) with a volume
for the SQLite file. `fly.toml` is its configuration.

What a host must give a BUSY Bar (measured: `../NOTES.md`, Network):

- an answer within 5 s, so no free tier that sleeps;
- HTTPS with a certificate the bar accepts (Let's Encrypt works);
- the final `https://` address as the app's server URL, since the bar does not follow redirects;
- a persistent disk, and a single instance (the rate limits are in memory).

To run your own on Fly.io, from the repository's root:

```sh
fly apps create <name>
fly volumes create table_data --size 1 --region iad --app <name>
fly deploy . --config server/fly.toml --dockerfile server/Dockerfile --ha=false
curl https://<name>.fly.dev/health
```

Set `app` and `PUBLIC_BASE_URL` in `fly.toml` to your name first, then put `https://<name>.fly.dev` in the app's
**Cafe server** setting. A Fly.io trial account stops its machines after 5 minutes, so the account needs a card.
