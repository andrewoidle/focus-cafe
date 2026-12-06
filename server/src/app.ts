// The HTTP API: its settings, its five routes, who is calling (auth) and how often (rate limits). index.ts runs it;
// tests call buildApp() and use inject(), without a port. The café's rules behind the routes are in cafe.ts.
//
//   GET  /health       the host's checks
//   GET  /privacy      the page the catalog description links to
//   POST /v1/register  a new seat
//   POST /v1/sync      the call a bar makes every 10 s: upload, heartbeat, seating, download
//   POST /v1/tables    a new private table
import crypto from "node:crypto";
import net from "node:net";
import Fastify from "fastify";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Db } from "./db.ts";
import { applyUploads, createPrivateTable, currentTable, ensurePublicTable, fetchEvents, freshCursor, joinByCode, markGone, markSeen, randomId, roster } from "./cafe.ts";
import type { TableRow } from "./cafe.ts";
import { EVENT_TYPES } from "../../bar-app/src/core/events.ts";
import type { CodeError, SyncResponse } from "../../bar-app/src/core/wire.ts";
import { MAX_UPLOADS, normalizeCode } from "../../bar-app/src/core/wire.ts";

const VERSION = "0.1.0";

// ---------- settings ----------
//
// Settings come only from environment variables, validated here. See .env.example.

const int = (def: number) => z.coerce.number().int().positive().default(def);

const Schema = z.object({
  PORT: int(8080),
  HOST: z.string().default("0.0.0.0"),
  DATABASE_PATH: z.string().default("./data/table.db"),
  PUBLIC_BASE_URL: z.string().default("http://localhost:8080"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  /**
   * Proxies in front of the server (Caddy: 1; Fly.io: 2, because its X-Forwarded-For ends with the app's own
   * address). The client's address is taken that many hops from the right of X-Forwarded-For, so a client cannot
   * fake its own address to get around the per-address rate limits.
   */
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
  /** A bar that has not synced for this long has left the table. Bars sync every 10 s. */
  PRESENCE_TIMEOUT_MS: int(35000),
  RL_SYNC_MIN_INTERVAL_MS: int(4000),
  RL_REGISTER_PER_HOUR_PER_IP: int(20),
  RL_JOIN_PER_10MIN_PER_SEAT: int(5),
  RL_JOIN_PER_HOUR_PER_IP: int(20),
  RL_CREATE_PER_HOUR_PER_SEAT: int(3),
  RL_FIDGET_MIN_INTERVAL_MS: int(2000),
  RL_NUDGE_SAME_SEAT_MS: int(30 * 60000),
});

export type Config = z.infer<typeof Schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = Schema.safeParse(env);
  if (!parsed.success) {
    throw new Error("Invalid configuration: " + parsed.error.issues.map((i) => i.path.join(".") + ": " + i.message).join("; "));
  }
  return parsed.data;
}

/** Defaults for tests: everything as in production, a database in memory. */
export function testConfig(overrides: Partial<Config> = {}): Config {
  return { ...loadConfig({}), DATABASE_PATH: ":memory:", LOG_LEVEL: "silent", ...overrides };
}

// ---------- the routes ----------

const Empty = z.strictObject({}).optional();

const WireDataSchema = z.strictObject({
  tz: z.number().int().optional(),
  dur: z.number().int().optional(),
  done: z.boolean().optional(),
  to: z.string().max(40).optional(),
  at: z.number().int().optional(),
  inv: z.number().int().optional(),
});

const SyncBody = z.strictObject({
  c: z.number().int().min(0),
  z: z.number().int().min(-720).max(840),
  k: z.string().max(16),
  h: z.literal(1).optional(),
  e: z
    .array(
      z.strictObject({
        y: z.enum(EVENT_TYPES),
        t: z.number().int(),
        d: WireDataSchema.optional(),
      }),
    )
    .max(MAX_UPLOADS),
});

/** Coarse: the window's time of day needs no more than half hours. */
function coarseTz(z: number): number {
  return Math.round(z / 30) * 30;
}

export function buildApp(config: Config, db: Db, clock: () => number = Date.now): FastifyInstance {
  const limiter = new RateLimiter();
  const app = Fastify({
    logger: config.LOG_LEVEL === "silent" ? false : { level: config.LOG_LEVEL, redact: ["req.headers.authorization"] },
    bodyLimit: 16 * 1024,
    // Trust exactly TRUST_PROXY_HOPS proxies: the client's address is the next one in.
    trustProxy: (_address: string, hop: number) => hop < config.TRUST_PROXY_HOPS,
  });
  app.setErrorHandler((err: unknown, _req: FastifyRequest, reply: FastifyReply) => {
    if (err instanceof HttpError) {
      return reply.code(err.status).send(err.body);
    }
    const status = (err as { statusCode?: number }).statusCode;
    if (typeof status === "number" && status >= 400 && status < 500) {
      return reply.code(status).send({ error: "bad_request" });
    }
    app.log.error({ err }, "unexpected error");
    return reply.code(500).send({ error: "server_error" });
  });
  app.setNotFoundHandler((_req, reply) => reply.code(404).send({ error: "not_found" }));

  app.get("/health", async () => {
    db.prepare("SELECT 1").get();
    return { ok: true, version: VERSION };
  });

  // The privacy page the catalog description links to.
  app.get("/privacy", async (_req, reply) => {
    reply.type("text/html; charset=utf-8");
    return PRIVACY_HTML.replaceAll("{{BASE}}", config.PUBLIC_BASE_URL);
  });

  /** A new seat: a random ID and a secret. The bar keeps both in its localStorage. */
  app.post("/v1/register", async (req) => {
    parse(Empty, req.body);
    const now = clock();
    if (!limiter.allow("register:" + addressKey(req.ip), config.RL_REGISTER_PER_HOUR_PER_IP, 3600000, now)) {
      throw new HttpError(429, { error: "rate_limited" });
    }
    const seatId = randomId();
    const secret = crypto.randomBytes(16).toString("hex");
    db.prepare("INSERT INTO seats (id, secret_hash, created_at, last_seen_at, tz_offset, present) VALUES (?, ?, ?, ?, 0, 0)").run(
      seatId,
      hashSecret(secret),
      now,
      now,
    );
    return { seatId, secret };
  });

  /**
   * Puts the seat at the table its code asks for, or a public one. Join attempts are rate-limited per seat and per
   * network address, so codes cannot be found by guessing.
   */
  function resolveTable(ip: string, seatId: string, rawCode: string, tz: number, now: number): { table: TableRow; ke?: CodeError } {
    const cur = currentTable(db, seatId);
    if (rawCode === "") {
      const arriving = (db.prepare("SELECT present FROM seats WHERE id = ?").get(seatId) as { present: number }).present === 0;
      return { table: ensurePublicTable(db, seatId, tz, now, arriving) };
    }
    const code = normalizeCode(rawCode);
    if (code !== "" && cur !== null && cur.kind === "private" && cur.code === code) {
      return { table: cur };
    }
    const seatOk = limiter.allow("join:seat:" + seatId, config.RL_JOIN_PER_10MIN_PER_SEAT, 600000, now);
    const ipOk = seatOk && limiter.allow("join:ip:" + addressKey(ip), config.RL_JOIN_PER_HOUR_PER_IP, 3600000, now);
    if (!seatOk || !ipOk) {
      return { table: cur ?? ensurePublicTable(db, seatId, tz, now), ke: "limited" };
    }
    const r = joinByCode(db, seatId, code, now);
    if (r === "ok") {
      return { table: currentTable(db, seatId)! };
    }
    return { table: ensurePublicTable(db, seatId, tz, now), ke: r };
  }

  /** One request per poll: upload the bar's events, heartbeat, download the table's events. */
  app.post("/v1/sync", async (req): Promise<SyncResponse> => {
    const seatId = requireSeat(db, req);
    const body = parse(SyncBody, req.body);
    const now = clock();
    // A goodbye has its own spacing: the owner leaves when they leave, not on the sync's beat, so the sync that
    // says so is not refused for following a regular one (and cannot be used to sync more often).
    const leaving = body.e.some((u) => u.y === "leave");
    const wait = limiter.spacing((leaving ? "bye:" : "sync:") + seatId, config.RL_SYNC_MIN_INTERVAL_MS, now);
    if (wait > 0) {
      throw new HttpError(429, { error: "too_soon", retryMs: wait, now });
    }
    const tz = coarseTz(body.z);
    return db.transaction((): SyncResponse => {
      db.prepare("UPDATE seats SET hide_sky = ? WHERE id = ?").run(body.h === 1 ? 1 : 0, seatId);
      const before = currentTable(db, seatId);
      const { table, ke } = resolveTable(req.ip, seatId, body.k, tz, now);
      const arrived = markSeen(db, seatId, table.id, tz, now);
      const left = applyUploads(db, seatId, table.id, body.e, now, limiter, config, arrived ? now : 0);
      if (left) {
        markGone(db, seatId, now, false);
      }
      const maxId = (db.prepare("SELECT MAX(id) AS id FROM events").get() as { id: number | null }).id ?? 0;
      const moved = before === null || before.id !== table.id;
      const cursor = body.c === 0 || moved || body.c > maxId ? freshCursor(db, table.id, now) : body.c;
      const page = fetchEvents(db, table.id, seatId, cursor);
      const res: SyncResponse = {
        now,
        tk: table.kind === "private" ? "p" : "u",
        tb: table.id.slice(0, 8),
        seats: roster(db, table.id, now),
        e: page.events,
        c: page.cursor,
        more: page.more,
      };
      if (ke !== undefined) {
        res.ke = ke;
      }
      return res;
    })();
  });

  /** A new private table; the creator sits there. */
  app.post("/v1/tables", async (req) => {
    const seatId = requireSeat(db, req);
    parse(Empty, req.body);
    const now = clock();
    if (!limiter.allow("create:" + seatId, config.RL_CREATE_PER_HOUR_PER_SEAT, 3600000, now)) {
      throw new HttpError(429, { error: "rate_limited" });
    }
    const code = db.transaction(() => createPrivateTable(db, seatId, now))();
    return { code };
  });

  return app;
}

// ---------- errors and bodies ----------

class HttpError extends Error {
  readonly status: number;
  readonly body: Record<string, unknown>;

  constructor(status: number, body: Record<string, unknown>) {
    super(String(body.error));
    this.status = status;
    this.body = body;
  }
}

/** Parses a body with zod; anything unknown or oversized is a 400. */
function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body);
  if (!r.success) {
    throw new HttpError(400, { error: "bad_request" });
  }
  return r.data;
}

// ---------- who is calling ----------
//
// Seats authenticate with "Authorization: Bearer <seatId>.<secret>".
//
// The secret is 128 random bits, so a plain SHA-256 is enough to store it: there is nothing to brute-force that a
// slow hash would protect (that is for passwords people choose). The comparison is constant-time.

function hashSecret(secret: string): Buffer {
  return crypto.createHash("sha256").update(secret).digest();
}

const DUMMY_HASH = hashSecret("no such seat");

/** The seat the request authenticates as, or null. */
function authenticate(db: Db, header: string | undefined): string | null {
  if (header === undefined || !header.startsWith("Bearer ")) {
    return null;
  }
  const token = header.slice(7);
  const dot = token.indexOf(".");
  if (dot <= 0 || token.length > 120) {
    return null;
  }
  const seatId = token.slice(0, dot);
  const secret = token.slice(dot + 1);
  const row = db.prepare("SELECT secret_hash FROM seats WHERE id = ?").get(seatId) as { secret_hash: Buffer } | undefined;
  // Compare even when the seat does not exist, so the answer takes the same time either way.
  const ok = crypto.timingSafeEqual(hashSecret(secret), row?.secret_hash ?? DUMMY_HASH);
  return ok && row !== undefined ? seatId : null;
}

/** The authenticated seat, or a 401. */
function requireSeat(db: Db, req: FastifyRequest): string {
  const seatId = authenticate(db, req.headers.authorization);
  if (seatId === null) {
    throw new HttpError(401, { error: "unauthorized" });
  }
  return seatId;
}

// ---------- how often ----------
//
// In-memory rate limits. The server runs as a single instance, so memory is the right place for them.

export class RateLimiter {
  private windows = new Map<string, { start: number; count: number }>();
  private lastAt = new Map<string, number>();
  private sweptAt = 0;

  /** At most `limit` calls per `windowMs` for this key. Returns false when over. */
  allow(key: string, limit: number, windowMs: number, now: number): boolean {
    this.sweep(now);
    const w = this.windows.get(key);
    if (w === undefined || now - w.start >= windowMs) {
      this.windows.set(key, { start: now, count: 1 });
      return true;
    }
    if (w.count >= limit) {
      return false;
    }
    w.count++;
    return true;
  }

  /** At least `ms` between two calls for this key. Returns the wait left, or 0 when allowed (and records the call). */
  spacing(key: string, ms: number, now: number): number {
    this.sweep(now);
    const last = this.lastAt.get(key);
    if (last !== undefined && now - last < ms) {
      return ms - (now - last);
    }
    this.lastAt.set(key, now);
    return 0;
  }

  /** Forgets entries older than an hour, so memory stays bounded. */
  private sweep(now: number): void {
    if (now - this.sweptAt < 60000) {
      return;
    }
    this.sweptAt = now;
    for (const [k, w] of this.windows) {
      if (now - w.start > 3600000) {
        this.windows.delete(k);
      }
    }
    for (const [k, t] of this.lastAt) {
      if (now - t > 3600000) {
        this.lastAt.delete(k);
      }
    }
  }
}

/**
 * The key a network address is counted under. An IPv6 customer usually holds a whole /64 (2^64 addresses), so every
 * address of one /64 counts as the same caller: otherwise one connection could step around every per-address limit.
 * An IPv4 address counts as itself, also when it is written as IPv6 ("::ffff:203.0.113.7").
 */
export function addressKey(ip: string): string {
  if (!net.isIPv6(ip)) {
    return ip;
  }
  const g = ipv6Groups(ip);
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) {
    return [g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255].join(".");
  }
  return g.slice(0, 4).map((x) => x.toString(16)).join(":") + "::/64";
}

/** The eight 16-bit groups of an IPv6 address that net.isIPv6() accepted. */
function ipv6Groups(ip: string): number[] {
  // A zone ("%eth0") is not part of the address, and a dotted IPv4 ending stands for the last two groups.
  let text = ip.split("%")[0];
  const v4 = /^(.*:)(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(text);
  if (v4 !== null) {
    const [a, b, c, d] = v4.slice(2).map(Number);
    text = v4[1] + ((a << 8) | b).toString(16) + ":" + ((c << 8) | d).toString(16);
  }
  // "::" stands for as many zero groups as it takes to make eight.
  const [head, tail] = text.split("::");
  const before = head === "" ? [] : head.split(":");
  const after = tail === undefined || tail === "" ? [] : tail.split(":");
  const zeros = tail === undefined ? [] : new Array<string>(8 - before.length - after.length).fill("0");
  return [...before, ...zeros, ...after].map((x) => parseInt(x, 16));
}

// ---------- the privacy page ----------

// Its text must say what the code really stores: see cafe.ts (retention) and migrations/.
const PRIVACY_HTML = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Focus Cafe: privacy</title>
<style>body{font:16px/1.55 system-ui,sans-serif;max-width:40rem;margin:2rem auto;padding:0 1rem;color:#2a1c14;background:#f6efe4}h1,h2{font-weight:600}code{background:#eadfcd;padding:0 .2em}</style>
</head><body>
<h1>Focus Cafe: privacy</h1>
<p>Focus Cafe is a BUSY Bar app that seats you at a small café table with a few other BUSY Bar owners. This page says
what it sends to its server, <code>{{BASE}}</code>, and what the server keeps. The server is run by andrewoidle, the
app's author, on Fly.io in the United States.</p>
<h2>What your bar sends</h2>
<ul>
<li>A random seat ID and secret, made by the server the first time the app runs. They identify your bar's seat,
not you. There is no account, no name, no email.</li>
<li>Your bar's UTC offset, rounded to half an hour, so the window behind your seat shows your time of day. With
"Show my window's time of day" off, the others see a neutral window; the offset is still sent, and used to seat you
with people who keep similar hours. No location.</li>
<li>What you do at the table, as fixed event types with a time: arrived, left, started or ended a focus timer
(and its length), went for or came back from a refill, a fidget (a button touch), a raised mug, a nudge to someone
at your table, an invite to start a timer together and joining one. No free text.</li>
<li>The code of a private table, if you entered one.</li>
</ul>
<p>The app syncs about every 10 seconds while it runs, and not at all when it is closed. Demo mode sends nothing.</p>
<h2>What the server keeps</h2>
<ul>
<li>Events: 3 days, then deleted.</li>
<li>Your seat: its random ID, a hash of its secret, your rounded UTC offset, whether you hide your window, what you
are doing now (sitting, a focus timer with its start and length, or away for a refill), its table, and when it was
made and last seen. Deleted when it has not been used for 30 days.</li>
<li>Private tables: deleted after 30 days without use.</li>
<li>The server's logs hold request paths, times and network addresses, for operating the service. Addresses are
also held in memory for up to an hour, to limit abuse. Neither is shared.</li>
</ul>
<h2>What the others see</h2>
<p>Nothing is sold or shared. The other people at your table see only what the app shows: a pixel critter, its
window's time of day (unless you hide it), when it moves, how far along its focus timer is, and a pastry for each
session it finished today. Their bars receive your seat ID, so that each bar can recognize the regulars it has sat
with; that memory stays on that bar and is never sent anywhere.</p>
<p>Source code and questions: <a href="https://github.com/andrewoidle/focus-cafe">github.com/andrewoidle/focus-cafe</a>
(open an issue).</p>
</body></html>
`;
