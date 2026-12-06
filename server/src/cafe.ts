// The café's rules, on the database: who sits at which table, private tables, who is present, the events a bar
// uploads and downloads, and how long anything is kept. The routes in app.ts and the timers in index.ts call these.
import crypto from "node:crypto";
import type { Db } from "./db.ts";
import type { Config, RateLimiter } from "./app.ts";
import type { EventType } from "../../bar-app/src/core/events.ts";
import { CODE_ALPHABET, CODE_LENGTH, normalizeCode } from "../../bar-app/src/core/wire.ts";
import type { WireData, WireEvent, WireSeat, WireUpload } from "../../bar-app/src/core/wire.ts";

// ---------- ids and codes ----------

const B32 = "abcdefghijklmnopqrstuvwxyz234567";

/** 128 random bits as 26 base32 characters. */
export function randomId(): string {
  const bytes = crypto.randomBytes(16);
  let bits = 0;
  let value = 0;
  let out = "";
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += B32[(value << (5 - bits)) & 31];
  }
  return out;
}

/** A join code: CODE_LENGTH characters of the unambiguous alphabet, drawn without bias. */
function randomCode(): string {
  let out = "";
  while (out.length < CODE_LENGTH) {
    const b = crypto.randomBytes(1)[0];
    // 31 letters: reject bytes past the last whole multiple, so every letter is equally likely.
    if (b < 248) {
      out += CODE_ALPHABET[b % CODE_ALPHABET.length];
    }
  }
  return out;
}

// ---------- seating ----------
//
// Who sits at which table. A new seat joins a public table with room, preferring one where people are at the table
// right now (a small crowd should meet), then one whose members live in a similar timezone (usually active at
// similar hours). Seats are sticky: you keep your table across days, and its regulars come back as echoes.
//
// "Room" counts only regulars active in the last ACTIVE_WINDOW_MS, and present people: a table of regulars who are
// away must not keep a newcomer from people who are here (with 5-50 people online, often nobody, meeting matters
// most). For the same reason, someone arriving at a table where nobody is present moves to a table where people
// are, if it has room; when their regulars are there, they stay. Private tables never get strangers.

const TABLE_SIZE = 6;
/** Regulars active this recently count toward a table's six seats. */
const ACTIVE_WINDOW_MS = 2 * 86400000;

export interface TableRow {
  id: string;
  kind: "public" | "private";
  code: string | null;
}

export function currentTable(db: Db, seatId: string): TableRow | null {
  const row = db
    .prepare("SELECT t.id, t.kind, t.code FROM table_members m JOIN tables t ON t.id = m.table_id WHERE m.seat_id = ?")
    .get(seatId) as TableRow | undefined;
  return row ?? null;
}

function memberCount(db: Db, tableId: string): number {
  return (db.prepare("SELECT COUNT(*) AS n FROM table_members WHERE table_id = ?").get(tableId) as { n: number }).n;
}

/** Moves a seat to a table. A seat that is present leaves the old table and arrives at the new one, as events. */
function moveSeat(db: Db, seatId: string, tableId: string, now: number): void {
  const seat = db.prepare("SELECT present, tz_offset, hide_sky FROM seats WHERE id = ?").get(seatId) as { present: number; tz_offset: number; hide_sky: number };
  const old = currentTable(db, seatId);
  if (old !== null && old.id === tableId) {
    return;
  }
  if (old !== null) {
    if (seat.present) {
      insertEvent(db, old.id, seatId, "leave", now, now, undefined);
    }
    db.prepare("DELETE FROM table_members WHERE seat_id = ?").run(seatId);
  }
  db.prepare("INSERT INTO table_members (table_id, seat_id, joined_at, last_active_at) VALUES (?, ?, ?, ?)").run(tableId, seatId, now, now);
  db.prepare("UPDATE tables SET last_active_at = ? WHERE id = ?").run(now, tableId);
  if (seat.present) {
    insertEvent(db, tableId, seatId, "join", now, now, seat.hide_sky ? undefined : { tz: seat.tz_offset });
  }
}

/** Minutes between two UTC offsets, around the clock. */
function tzDistance(a: number, b: number): number {
  const d = Math.abs(a - b) % 1440;
  return Math.min(d, 1440 - d);
}

interface Candidate {
  id: string;
  active: number;
  present: number;
  avg_tz: number;
}

/** Public tables where someone else already sits (present or away) and that have room for one more. */
function candidates(db: Db, seatId: string, now: number): Candidate[] {
  return db
    .prepare(
      `SELECT t.id,
              SUM(CASE WHEN s.present = 1 OR m.last_active_at > ? THEN 1 ELSE 0 END) AS active,
              SUM(s.present) AS present,
              AVG(s.tz_offset) AS avg_tz
         FROM tables t
         JOIN table_members m ON m.table_id = t.id AND m.seat_id != ?
         JOIN seats s ON s.id = m.seat_id
        WHERE t.kind = 'public'
        GROUP BY t.id
       HAVING active < ?`,
    )
    .all(now - ACTIVE_WINDOW_MS, seatId, TABLE_SIZE) as Candidate[];
}

function score(c: Candidate, tz: number): number {
  return -1000 * c.present + tzDistance(c.avg_tz, tz) - (c.active > 0 ? 1 : 0);
}

/** Picks the public table for a seat: people here now first, then similar timezones. Creates one if all are full. */
function choosePublicTable(db: Db, seatId: string, tz: number, now: number): string {
  let best: string | null = null;
  let bestScore = Infinity;
  for (const c of candidates(db, seatId, now)) {
    const sc = score(c, tz);
    if (sc < bestScore) {
      bestScore = sc;
      best = c.id;
    }
  }
  if (best !== null) {
    return best;
  }
  const id = randomId();
  db.prepare("INSERT INTO tables (id, kind, code, created_at, last_active_at) VALUES (?, 'public', NULL, ?, ?)").run(id, now, now);
  return id;
}

function presentAt(db: Db, tableId: string, seatId: string): number {
  return (
    db
      .prepare("SELECT COUNT(*) AS n FROM table_members m JOIN seats s ON s.id = m.seat_id WHERE m.table_id = ? AND m.seat_id != ? AND s.present = 1")
      .get(tableId, seatId) as { n: number }
  ).n;
}

/**
 * Seats someone at a public table. Someone already at one stays, unless they are arriving (`arriving`) to a table
 * where nobody is present while people are sitting at another one with room: then they join those people.
 */
export function ensurePublicTable(db: Db, seatId: string, tz: number, now: number, arriving = false): TableRow {
  const cur = currentTable(db, seatId);
  if (cur !== null && cur.kind === "public") {
    if (!arriving) {
      return cur;
    }
    const here = presentAt(db, cur.id, seatId);
    if (here > 0 && here < TABLE_SIZE) {
      return cur;
    }
    const company = candidates(db, seatId, now).filter((c) => c.present > 0 && c.id !== cur.id);
    if (company.length > 0) {
      company.sort((a, b) => score(a, tz) - score(b, tz));
      moveSeat(db, seatId, company[0].id, now);
      return { id: company[0].id, kind: "public", code: null };
    }
    if (here === 0) {
      return cur;
    }
    // Six people are at their usual table already (regulars away for more than two days do not count toward its
    // room, so newcomers took the chairs): a table with room, below.
  }
  const id = choosePublicTable(db, seatId, tz, now);
  moveSeat(db, seatId, id, now);
  return { id, kind: "public", code: null };
}

// ---------- private tables ----------
//
// Private tables ("your usual table"): made by one bar, joined by friends with its code. At most six people, never
// merged with public tables, and the server never seats a stranger there: the only way in is the code.

export function createPrivateTable(db: Db, seatId: string, now: number): string {
  let code = randomCode();
  while (db.prepare("SELECT 1 FROM tables WHERE code = ?").get(code) !== undefined) {
    code = randomCode();
  }
  const id = randomId();
  db.prepare("INSERT INTO tables (id, kind, code, created_at, last_active_at) VALUES (?, 'private', ?, ?, ?)").run(id, code, now, now);
  moveSeat(db, seatId, id, now);
  return code;
}

type JoinResult = "ok" | "invalid" | "full";

export function joinByCode(db: Db, seatId: string, input: string, now: number): JoinResult {
  const code = normalizeCode(input);
  if (code === "") {
    return "invalid";
  }
  const table = db.prepare("SELECT id FROM tables WHERE kind = 'private' AND code = ?").get(code) as { id: string } | undefined;
  if (table === undefined) {
    return "invalid";
  }
  const cur = currentTable(db, seatId);
  if (cur !== null && cur.id === table.id) {
    return "ok";
  }
  if (memberCount(db, table.id) >= TABLE_SIZE) {
    return "full";
  }
  moveSeat(db, seatId, table.id, now);
  return "ok";
}

// ---------- presence ----------
//
// A bar that syncs is at the table; one that stops syncing leaves after PRESENCE_TIMEOUT_MS.
// Arriving and leaving are events like any other, so other bars play the walk-in and walk-out.

/** Records a sync. A seat that was away arrives at its table (a join event): returns whether it just arrived. */
export function markSeen(db: Db, seatId: string, tableId: string, tz: number, now: number): boolean {
  const seat = db.prepare("SELECT present, hide_sky FROM seats WHERE id = ?").get(seatId) as { present: number; hide_sky: number };
  db.prepare("UPDATE seats SET last_seen_at = ?, tz_offset = ?, present = 1 WHERE id = ?").run(now, tz, seatId);
  db.prepare("UPDATE table_members SET last_active_at = ? WHERE seat_id = ?").run(now, seatId);
  db.prepare("UPDATE tables SET last_active_at = ? WHERE id = ?").run(now, tableId);
  if (!seat.present) {
    insertEvent(db, tableId, seatId, "join", now, now, seat.hide_sky ? undefined : { tz });
  }
  return !seat.present;
}

/** Marks a seat as gone (it said goodbye, or went quiet). */
export function markGone(db: Db, seatId: string, now: number, withEvent: boolean): void {
  const table = currentTable(db, seatId);
  db.prepare("UPDATE seats SET present = 0, state = 'sitting', timer_start = NULL, timer_duration = NULL WHERE id = ?").run(seatId);
  if (withEvent && table !== null) {
    insertEvent(db, table.id, seatId, "leave", now, now, undefined);
  }
}

/** Seats that stopped syncing leave their table. Runs every few seconds. */
export function sweepPresence(db: Db, now: number, timeoutMs: number): number {
  const quiet = db.prepare("SELECT id FROM seats WHERE present = 1 AND last_seen_at < ?").all(now - timeoutMs) as { id: string }[];
  db.transaction(() => {
    for (const s of quiet) {
      markGone(db, s.id, now, true);
    }
  })();
  return quiet.length;
}

// ---------- events ----------
//
// What a bar uploads, how it changes the person's state, and what the others download.

/** At most this many events per download: a response must stay small for the bar (NOTES.md, Memory). */
export const PAGE_SIZE = 50;
/** An uploaded event whose time is further than this from the server's is thrown away. */
const MAX_CLOCK_DRIFT_MS = 5 * 60000;
/** A new cursor starts this far back, so a bar sees the last moment of the table, not its whole history. */
const FRESH_WINDOW_MS = 60000;
/** People who sat at the table this recently, and have gone, come back as echoes. */
const ECHO_WINDOW_MS = 12 * 3600000;

/** Event types a bar may upload. Joins are made by the server, when a bar first syncs. */
const UPLOADABLE = new Set<EventType>(["leave", "timer_start", "timer_end", "break_start", "break_end", "fidget", "nod", "nudge", "invite", "invite_join"]);

function insertEvent(db: Db, tableId: string, seatId: string, type: EventType, t: number, now: number, data: WireData | undefined): number {
  const r = db
    .prepare("INSERT INTO events (table_id, seat_id, type, t, received_at, data) VALUES (?, ?, ?, ?, ?, ?)")
    .run(tableId, seatId, type, t, now, data === undefined ? null : JSON.stringify(data));
  return Number(r.lastInsertRowid);
}

interface SeatState {
  state: "sitting" | "focusing" | "on_break";
  timer_start: number | null;
  timer_duration: number | null;
}

/**
 * Stores the bar's own events and applies them to its state. Returns whether the seat said goodbye.
 * `notBefore`: a bar that just arrived shows what it did before this sync after its arrival, so the others see it
 * walk in first (its join event carries the time of the sync).
 */
export function applyUploads(
  db: Db,
  seatId: string,
  tableId: string,
  uploads: WireUpload[],
  now: number,
  limiter: RateLimiter,
  config: Config,
  notBefore = 0,
): boolean {
  const seat = db.prepare("SELECT state, timer_start, timer_duration FROM seats WHERE id = ?").get(seatId) as SeatState;
  let left = false;
  const sorted = [...uploads].sort((a, b) => a.t - b.t);
  for (const u of sorted) {
    if (!UPLOADABLE.has(u.y) || Math.abs(u.t - now) > MAX_CLOCK_DRIFT_MS) {
      continue;
    }
    const t = Math.max(u.t, notBefore);
    if (u.y === "fidget" && limiter.spacing("fidget:" + seatId, config.RL_FIDGET_MIN_INTERVAL_MS, u.t) > 0) {
      continue;
    }
    let data: WireData | undefined;
    switch (u.y) {
      case "timer_start": {
        const dur = u.d?.dur;
        if (dur === undefined || dur < 60 || dur > 4 * 3600) {
          continue;
        }
        data = { dur };
        // Away on a refill stays away: only break_end brings someone back to their chair (as on the bar).
        if (seat.state !== "on_break") {
          seat.state = "focusing";
        }
        seat.timer_start = t;
        seat.timer_duration = dur;
        break;
      }
      case "timer_end":
        data = { done: u.d?.done === true };
        if (seat.state !== "on_break") {
          seat.state = "sitting";
        }
        seat.timer_start = null;
        seat.timer_duration = null;
        break;
      case "break_start":
        seat.state = "on_break";
        break;
      case "break_end":
        seat.state = seat.timer_start !== null ? "focusing" : "sitting";
        break;
      case "nudge": {
        const to = u.d?.to;
        if (to === undefined || to === seatId || !sameTable(db, tableId, to)) {
          continue;
        }
        if (limiter.spacing("nudge:" + seatId + ">" + to, config.RL_NUDGE_SAME_SEAT_MS, now) > 0) {
          continue;
        }
        data = { to };
        break;
      }
      case "invite": {
        const at = u.d?.at;
        const dur = u.d?.dur;
        if (at === undefined || dur === undefined || at < now || at > now + 10 * 60000 || dur < 60 || dur > 4 * 3600) {
          continue;
        }
        data = { at, dur };
        break;
      }
      case "invite_join": {
        // Only an invite of this table, by someone else, that has not started yet.
        const inv = u.d?.inv;
        const invite =
          inv === undefined
            ? undefined
            : (db.prepare("SELECT seat_id, data FROM events WHERE id = ? AND table_id = ? AND type = 'invite'").get(inv, tableId) as
                | { seat_id: string; data: string }
                | undefined);
        if (invite === undefined || invite.seat_id === seatId || (JSON.parse(invite.data) as WireData).at! < u.t) {
          continue;
        }
        data = { inv };
        break;
      }
      case "leave":
        left = true;
        seat.state = "sitting";
        seat.timer_start = null;
        seat.timer_duration = null;
        break;
      default:
        break;
    }
    insertEvent(db, tableId, seatId, u.y, t, now, data);
  }
  db.prepare("UPDATE seats SET state = ?, timer_start = ?, timer_duration = ? WHERE id = ?").run(seat.state, seat.timer_start, seat.timer_duration, seatId);
  return left;
}

function sameTable(db: Db, tableId: string, seatId: string): boolean {
  return db.prepare("SELECT 1 FROM table_members WHERE table_id = ? AND seat_id = ?").get(tableId, seatId) !== undefined;
}

/** Where a bar without a cursor (or with one from another table) starts: the last minute of this table. */
export function freshCursor(db: Db, tableId: string, now: number): number {
  const row = db.prepare("SELECT MAX(id) AS id FROM events WHERE table_id = ? AND received_at < ?").get(tableId, now - FRESH_WINDOW_MS) as {
    id: number | null;
  };
  if (row.id !== null) {
    return row.id;
  }
  const before = db.prepare("SELECT MIN(id) AS id FROM events WHERE table_id = ?").get(tableId) as { id: number | null };
  return before.id === null ? 0 : before.id - 1;
}

/** Other people's events after the cursor, at most PAGE_SIZE. The cursor moves past the bar's own events too. */
export function fetchEvents(db: Db, tableId: string, seatId: string, cursor: number): { events: WireEvent[]; cursor: number; more: boolean } {
  const rows = db
    .prepare("SELECT id, seat_id, type, t, data FROM events WHERE table_id = ? AND id > ? ORDER BY id LIMIT ?")
    .all(tableId, cursor, PAGE_SIZE + 1) as { id: number; seat_id: string; type: EventType; t: number; data: string | null }[];
  const more = rows.length > PAGE_SIZE;
  const page = more ? rows.slice(0, PAGE_SIZE) : rows;
  const events: WireEvent[] = [];
  for (const r of page) {
    if (r.seat_id === seatId) {
      continue;
    }
    const e: WireEvent = { i: r.id, s: r.seat_id, y: r.type, t: r.t };
    if (r.data !== null) {
      e.d = JSON.parse(r.data) as WireData;
    }
    events.push(e);
  }
  return { events, cursor: page.length > 0 ? page[page.length - 1].id : cursor, more };
}

/** Who is at the table now, and who sat here earlier today (echoes). */
export function roster(db: Db, tableId: string, now: number): WireSeat[] {
  const rows = db
    .prepare(
      `SELECT s.id, s.present, s.state, s.tz_offset, s.hide_sky, s.timer_start, s.timer_duration, s.last_seen_at
         FROM table_members m JOIN seats s ON s.id = m.seat_id
        WHERE m.table_id = ? AND (s.present = 1 OR s.last_seen_at > ?)
        ORDER BY m.joined_at`,
    )
    .all(tableId, now - ECHO_WINDOW_MS) as {
    id: string;
    present: number;
    state: SeatState["state"];
    tz_offset: number;
    hide_sky: number;
    timer_start: number | null;
    timer_duration: number | null;
  }[];
  const finished = db.prepare("SELECT COUNT(*) AS n FROM events WHERE seat_id = ? AND type = 'timer_end' AND t >= ? AND data = '{\"done\":true}'");
  return rows.map((r) => {
    const seat: WireSeat = {
      s: r.id,
      st: r.present ? (r.state === "focusing" ? "f" : r.state === "on_break" ? "b" : "s") : "g",
      z: r.hide_sky ? null : r.tz_offset,
      ts: r.present ? r.timer_start : null,
      td: r.present ? r.timer_duration : null,
    };
    if (r.present) {
      const n = (finished.get(r.id, startOfLocalDay(now, r.tz_offset)) as { n: number }).n;
      if (n > 0) {
        seat.p = n;
      }
    }
    return seat;
  });
}

/** Midnight of the person's own day, in server ms (their offset is coarse: half hours). */
function startOfLocalDay(now: number, tzOffsetMin: number): number {
  const off = tzOffsetMin * 60000;
  return Math.floor((now + off) / 86400000) * 86400000 - off;
}

// ---------- retention ----------
//
// Keep little, for not long. Runs hourly.
//   events older than 3 days; members quiet for 14 days leave their table; seats unseen for 30 days are deleted;
//   private tables unused for 30 days are deleted; empty public tables go, and near-empty ones merge.

const DAY = 86400000;
const EVENT_DAYS = 3;
const MEMBER_DAYS = 14;
const SEAT_DAYS = 30;
const PRIVATE_TABLE_DAYS = 30;
/** A ceiling on the events table whatever anyone uploads: at about 200 bytes a row, about 200 MB. */
const MAX_EVENTS = 1000000;

interface RetentionReport {
  events: number;
  members: number;
  seats: number;
  privateTables: number;
  emptyTables: number;
  merged: number;
}

/** Deletes the oldest events beyond the ceiling. Real use is a few thousand events a day, so this never touches it. */
export function capEvents(db: Db, max: number = MAX_EVENTS): number {
  return db.prepare("DELETE FROM events WHERE id <= (SELECT MAX(id) FROM events) - ?").run(max).changes;
}

export function runRetention(db: Db, now: number): RetentionReport {
  return db.transaction((): RetentionReport => {
    const events = db.prepare("DELETE FROM events WHERE received_at < ?").run(now - EVENT_DAYS * DAY).changes;
    const members = db
      .prepare(
        `DELETE FROM table_members WHERE last_active_at < ?
           AND seat_id IN (SELECT id FROM seats WHERE present = 0)
           AND table_id IN (SELECT id FROM tables WHERE kind = 'public')`,
      )
      .run(now - MEMBER_DAYS * DAY).changes;
    const seats = db.prepare("DELETE FROM seats WHERE last_seen_at < ? AND present = 0").run(now - SEAT_DAYS * DAY).changes;
    const privateTables = db.prepare("DELETE FROM tables WHERE kind = 'private' AND last_active_at < ?").run(now - PRIVATE_TABLE_DAYS * DAY).changes;
    const merged = mergeNearEmpty(db, now);
    const emptyTables = db.prepare("DELETE FROM tables WHERE kind = 'public' AND id NOT IN (SELECT table_id FROM table_members)").run().changes;
    return { events, members, seats, privateTables, emptyTables, merged };
  })();
}

/** A public table with one member, nobody there right now, moves that member to a table with company. */
function mergeNearEmpty(db: Db, now: number): number {
  const lonely = db
    .prepare(
      `SELECT m.table_id, m.seat_id, s.tz_offset
         FROM table_members m JOIN seats s ON s.id = m.seat_id JOIN tables t ON t.id = m.table_id
        WHERE t.kind = 'public' AND s.present = 0
          AND (SELECT COUNT(*) FROM table_members x WHERE x.table_id = m.table_id) = 1`,
    )
    .all() as { table_id: string; seat_id: string; tz_offset: number }[];
  let merged = 0;
  for (const l of lonely) {
    const target = choosePublicTable(db, l.seat_id, l.tz_offset, now);
    const size = (db.prepare("SELECT COUNT(*) AS n FROM table_members WHERE table_id = ?").get(target) as { n: number }).n;
    if (target !== l.table_id && size > 0 && size < TABLE_SIZE) {
      moveSeat(db, l.seat_id, target, now);
      merged++;
    } else if (size === 0 && target !== l.table_id) {
      // choosePublicTable made a new empty table: nobody to merge with. Take it back.
      db.prepare("DELETE FROM tables WHERE id = ?").run(target);
    }
  }
  return merged;
}
