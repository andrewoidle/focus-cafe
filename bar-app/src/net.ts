// Talks to the Focus Cafe server: one seat (registered once, kept in localStorage), one sync every 10 s.
// Plain fetch with a JSON body (NOTES.md: busy-lib's timeout breaks on a bar, `headers: undefined` throws).
// Regular syncs never overlap (due()); only the goodbye on leaving may overlap one. Failures back off, and nothing
// here throws into the app.
import { MAX_UPLOADS, dataToWire, eventFromWire } from "./core/wire.ts";
import type { CodeError, SyncRequest, SyncResponse, WireSeat, WireUpload } from "./core/wire.ts";
import type { TableEvent } from "./core/events.ts";
import { errText, report } from "./bar.ts";

export const SYNC_MS = 10000;
const MORE_MS = 4500;
const MAX_BACKOFF_MS = 60000;

export interface Credentials {
  seatId: string;
  secret: string;
}

export interface SyncResult {
  now: number;
  /** Local time halfway through the request: the moment `now` best describes. */
  localMid: number;
  privateTable: boolean;
  tableTag: string;
  seats: WireSeat[];
  events: TableEvent[];
  codeError?: CodeError;
}

export class Net {
  /** The last sync or registration failed: the app says "reconnecting...". */
  reconnecting = false;
  /** When the server last answered a sync (local ms; the start counts as an answer). */
  lastOkMs = Date.now();
  private busy = false;
  private nextAt = 0;
  private failures = 0;
  private cursor = 0;
  private readonly base: string;

  constructor(serverUrl: string) {
    this.base = serverUrl.replace(/\/+$/, "");
  }

  /** Whether a sync should run now. */
  due(nowMs: number): boolean {
    return !this.busy && nowMs >= this.nextAt;
  }

  /** Registers a new seat. A failure backs off like a failed sync (a server that is down is not asked 4 times a second). */
  async register(): Promise<Credentials | null> {
    this.busy = true;
    try {
      const res = await fetch(this.base + "/v1/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const text = await res.text();
      if (res.status !== 200) {
        report("register", res.status);
        this.fail(Date.now());
        return null;
      }
      const j = JSON.parse(text) as Credentials;
      if (typeof j.seatId === "string" && typeof j.secret === "string") {
        return j;
      }
      this.fail(Date.now());
      return null;
    } catch (e) {
      report("register", errText(e));
      this.fail(Date.now());
      return null;
    } finally {
      this.busy = false;
    }
  }

  /** Creates a private table; the server seats us there. Returns its code. */
  async createTable(creds: Credentials): Promise<string | null> {
    try {
      const res = await fetch(this.base + "/v1/tables", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + creds.seatId + "." + creds.secret },
        body: "{}",
      });
      if (res.status !== 200) {
        report("create table", res.status);
        return null;
      }
      const j = JSON.parse(await res.text()) as { code?: string };
      return typeof j.code === "string" ? j.code : null;
    } catch (e) {
      report("create table", e);
      return null;
    }
  }

  /**
   * One sync: uploads the first events of `outbox`, downloads the table. The events are taken out of the outbox
   * while the request runs and put back unless the server's answer arrived, so a failed sync loses none.
   * Returns null on failure; "unauthorized" when the server no longer knows the seat.
   */
  async sync(creds: Credentials, outbox: TableEvent[], tz: number, hideSky: boolean, code: string): Promise<SyncResult | "unauthorized" | null> {
    this.busy = true;
    const sent = outbox.splice(0, MAX_UPLOADS);
    let taken = false;
    const uploads: WireUpload[] = sent.map((e) => {
      const u: WireUpload = { y: e.type, t: e.t };
      const d = dataToWire(e.data);
      if (d !== undefined) {
        u.d = d;
      }
      return u;
    });
    // The offset goes up rounded to half an hour: enough for the window's sky, and no more is sent.
    const body: SyncRequest = { c: this.cursor, z: Math.round(tz / 30) * 30, k: code, e: uploads };
    if (hideSky) {
      body.h = 1;
    }
    const started = Date.now();
    try {
      const res = await fetch(this.base + "/v1/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + creds.seatId + "." + creds.secret },
        body: JSON.stringify(body),
      });
      const text = await res.text();
      const ended = Date.now();
      if (res.status === 401) {
        // The server does not know this seat (its data was reset): register again at once. Not a lost connection.
        this.cursor = 0;
        this.nextAt = ended;
        return "unauthorized";
      }
      if (res.status === 429) {
        const j = JSON.parse(text) as { retryMs?: number };
        this.nextAt = ended + Math.min(MAX_BACKOFF_MS, (j.retryMs ?? 5000) + 200);
        return null;
      }
      if (res.status !== 200) {
        report("sync " + res.status, text.slice(0, 80));
        this.fail(ended);
        return null;
      }
      const j = JSON.parse(text) as SyncResponse;
      // Read the whole answer before anything moves: a malformed one fails here, and the next sync asks again.
      if (typeof j.now !== "number" || typeof j.c !== "number" || typeof j.tb !== "string" || !Array.isArray(j.seats) || !Array.isArray(j.e)) {
        throw new Error("malformed answer");
      }
      const events: TableEvent[] = [];
      for (const w of j.e) {
        const e = eventFromWire(w);
        // The server never sends a bar its own events; one that did come would unseat the owner.
        if (e !== null && e.seatId !== creds.seatId) {
          events.push(e);
        }
      }
      const r: SyncResult = {
        now: j.now,
        localMid: Math.round((started + ended) / 2),
        privateTable: j.tk === "p",
        tableTag: j.tb,
        seats: j.seats,
        events,
      };
      if (j.ke !== undefined) {
        r.codeError = j.ke;
      }
      taken = true;
      this.cursor = j.c;
      this.failures = 0;
      this.reconnecting = false;
      this.lastOkMs = ended;
      this.nextAt = ended + (j.more ? MORE_MS : SYNC_MS);
      return r;
    } catch (e) {
      report("sync", errText(e));
      this.fail(Date.now());
      return null;
    } finally {
      if (!taken) {
        outbox.unshift(...sent);
      }
      this.busy = false;
    }
  }

  private fail(nowMs: number): void {
    this.failures = Math.min(this.failures + 1, 6);
    this.reconnecting = true;
    this.nextAt = nowMs + Math.min(MAX_BACKOFF_MS, SYNC_MS * this.failures);
  }
}
