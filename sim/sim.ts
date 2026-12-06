// Simulated neighbors: dev-only fake bars that register, sit at a table and behave like people, against a LOCAL
// server. They exist to test the table with company (there is one emulator and no real bar). They are not part of
// the app. On a bar they look like real people (nothing marks them), which is why they refuse to run against
// production (see guard.ts).
//
//   node sim/sim.ts [--url http://127.0.0.1:8787] [--count 5] [--fast] [--code ABCD2345] [--minutes 30] [--seed 1]
//                   [--invite-after 90] [--dev-allow-remote]
//
// --fast shortens timers and breaks (a 25-minute session takes about 2), so a whole cycle fits in a few minutes.
// Fidget rhythm is not sped up: it is the thing being tested. Ctrl-C makes everyone say goodbye.
//
// Social: the first neighbor invites the table to start together (--invite-after, seconds after arriving; 0: never).
// Neighbors who are free join invites they see, start at the shared moment, and answer a nudge by raising a mug.
// The "dozer" never moves on their own, so the bar's owner can nudge them once they are sleepy (20 min still;
// `busy-emulator time advance 21m` gets there at once).
import { refuseReason } from "./guard.ts";
import { rng } from "./random.ts";
import type { EventType } from "../bar-app/src/core/events.ts";
import type { SyncResponse, WireData, WireEvent, WireUpload } from "../bar-app/src/core/wire.ts";

interface Options {
  url: string;
  count: number;
  fast: boolean;
  code: string;
  minutes: number;
  seed: number;
  devAllowRemote: boolean;
  inviteAfter: number;
}

function parseArgs(argv: string[]): Options {
  const o: Options = { url: "http://127.0.0.1:8787", count: 5, fast: false, code: "", minutes: 30, seed: 1, devAllowRemote: false, inviteAfter: 90 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i] ?? "";
    if (a === "--url") {
      o.url = next();
    } else if (a === "--count") {
      o.count = Math.max(1, Math.min(12, Number(next())));
    } else if (a === "--fast") {
      o.fast = true;
    } else if (a === "--code") {
      o.code = next();
    } else if (a === "--minutes") {
      o.minutes = Number(next());
    } else if (a === "--seed") {
      o.seed = Number(next());
    } else if (a === "--invite-after") {
      o.inviteAfter = Number(next());
    } else if (a === "--dev-allow-remote") {
      o.devAllowRemote = true;
    } else {
      throw new Error("unknown option " + a);
    }
  }
  return o;
}

// ---------- personalities ----------

type Kind = "focus25" | "focus50" | "sitter" | "fidgety" | "night" | "dozer";

interface Personality {
  kind: Kind;
  /** Offset from UTC, minutes; null: this computer's. */
  tz: number | null;
  /** Session length (min), or 0 to just sit. */
  session: number;
  breakMin: number;
  /** Mean seconds between fidgets, and how many in a burst. */
  fidgetMeanSec: number;
  burst: [number, number];
  nodChance: number;
  arriveSec: number;
}

/** Night where it is now: the window of this one shows stars. */
function nightTz(): number {
  const utcMin = new Date().getUTCHours() * 60 + new Date().getUTCMinutes();
  let off = Math.round((23 * 60 - utcMin) / 30) * 30;
  while (off > 840) {
    off -= 1440;
  }
  while (off < -720) {
    off += 1440;
  }
  return off;
}

const LOCAL_TZ = -new Date().getTimezoneOffset();

function personalities(count: number): Personality[] {
  const base: Personality[] = [
    { kind: "focus25", tz: null, session: 25, breakMin: 5, fidgetMeanSec: 70, burst: [1, 2], nodChance: 0.3, arriveSec: 2 },
    { kind: "sitter", tz: 60, session: 0, breakMin: 0, fidgetMeanSec: 45, burst: [1, 2], nodChance: 0.5, arriveSec: 8 },
    { kind: "night", tz: nightTz(), session: 50, breakMin: 10, fidgetMeanSec: 110, burst: [1, 1], nodChance: 0.2, arriveSec: 14 },
    { kind: "fidgety", tz: -480, session: 25, breakMin: 5, fidgetMeanSec: 35, burst: [2, 4], nodChance: 0.2, arriveSec: 20 },
    { kind: "dozer", tz: 0, session: 0, breakMin: 0, fidgetMeanSec: 0, burst: [0, 0], nodChance: 0, arriveSec: 26 },
    { kind: "focus50", tz: 330, session: 50, breakMin: 10, fidgetMeanSec: 90, burst: [1, 3], nodChance: 0.25, arriveSec: 40 },
  ];
  const out: Personality[] = [];
  for (let i = 0; i < count; i++) {
    out.push({ ...base[i % base.length], arriveSec: base[i % base.length].arriveSec + Math.floor(i / base.length) * 30 });
  }
  return out;
}

// ---------- one fake bar ----------

const SYNC_MS = 10000;

class FakeBar {
  readonly name: string;
  private auth = "";
  private seatId = "";
  private cursor = 0;
  private outbox: WireUpload[] = [];
  private timers: ReturnType<typeof setTimeout>[] = [];
  private syncing = false;
  private gone = false;
  private focusing = false;
  private onBreak = false;
  private readonly invites: boolean;
  private readonly p: Personality;
  private readonly o: Options;
  private readonly rand: () => number;
  private readonly speed: number;

  constructor(name: string, p: Personality, o: Options, seed: number, invites: boolean) {
    this.name = name;
    this.invites = invites;
    this.p = p;
    this.o = o;
    this.rand = rng(seed);
    // Fast mode: 25 min sessions take about 2 (the server's minimum timer is 1 min).
    this.speed = o.fast ? 12 : 1;
  }

  private log(msg: string): void {
    console.log(new Date().toISOString().slice(11, 19) + "  " + this.name.padEnd(10) + msg);
  }

  private later(sec: number, fn: () => void): void {
    this.timers.push(setTimeout(fn, Math.max(0, sec * 1000)));
  }

  private emit(y: EventType, d?: WireData, t?: number): void {
    const u: WireUpload = { y, t: t ?? Date.now() };
    if (d !== undefined) {
      u.d = d;
    }
    this.outbox.push(u);
  }

  async start(): Promise<void> {
    this.later(this.p.arriveSec, () => void this.arrive().catch((e) => this.log("arrive failed: " + e)));
  }

  private async arrive(): Promise<void> {
    const r = await fetch(this.o.url + "/v1/register", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    if (r.status !== 200) {
      this.log("register refused: " + r.status);
      return;
    }
    const j = (await r.json()) as { seatId: string; secret: string };
    this.auth = "Bearer " + j.seatId + "." + j.secret;
    this.seatId = j.seatId;
    this.log("pulls up a chair (" + this.p.kind + ", seat " + j.seatId.slice(0, 6) + ")");
    await this.sync();
    const jitter = this.rand() * 2000;
    this.timers.push(setInterval(() => void this.sync(), SYNC_MS + jitter) as unknown as ReturnType<typeof setTimeout>);
    if (this.p.fidgetMeanSec > 0) {
      this.planFidget();
    }
    if (this.invites && this.o.inviteAfter > 0) {
      this.later(this.o.inviteAfter, () => this.invite());
    } else if (this.p.session > 0) {
      this.later(5 + this.rand() * 20, () => this.startSession());
    }
    if (this.p.nodChance > 0) {
      this.planNod();
    }
  }

  /** Invites the table to a timer together, starting in 2 minutes (1 in fast mode). */
  private invite(): void {
    if (this.gone || this.focusing || this.onBreak) {
      return;
    }
    const lead = this.o.fast ? 60000 : 120000;
    const at = Date.now() + lead;
    const sec = Math.max(60, Math.round((this.p.session * 60) / this.speed));
    this.emit("invite", { at, dur: sec });
    this.log("asks the table: " + sec + " s together, starting in " + lead / 1000 + " s");
    this.later(lead / 1000, () => this.startSession(sec, at));
  }

  /** Reacts to other people's events the way a person at the table might. */
  private react(e: WireEvent): void {
    if (e.y === "invite" && e.d?.at !== undefined && e.d.dur !== undefined && !this.focusing && !this.onBreak && this.p.kind !== "dozer") {
      if (this.rand() < 0.75) {
        const at = e.d.at;
        const dur = e.d.dur;
        this.later(3 + this.rand() * 8, () => {
          if (!this.focusing && !this.gone && at > Date.now()) {
            this.emit("invite_join", { inv: e.i });
            this.log("joins the shared timer (" + dur + " s)");
            this.later((at - Date.now()) / 1000, () => this.startSession(dur, at));
          }
        });
      } else {
        this.log("would rather just sit");
      }
    } else if (e.y === "nudge" && e.d?.to === this.seatId) {
      this.later(2 + this.rand() * 4, () => {
        this.emit("nod");
        this.log("was nudged: raises a mug, still here");
      });
    }
  }

  private planFidget(): void {
    // Irregular: exponential gaps around the mean, then a burst of 1..n touches 2-3.5 s apart (the bar allows one
    // fidget per 2 s).
    const gap = -Math.log(1 - this.rand()) * this.p.fidgetMeanSec;
    this.later(gap, () => {
      if (!this.onBreak && !this.gone) {
        const [lo, hi] = this.p.burst;
        const n = lo + Math.floor(this.rand() * (hi - lo + 1));
        let at = 0;
        for (let i = 0; i < n; i++) {
          this.later(at, () => {
            if (!this.onBreak && !this.gone) {
              this.emit("fidget");
            }
          });
          at += 2.2 + this.rand() * 1.3;
        }
        this.log("fidgets x" + n);
      }
      this.planFidget();
    });
  }

  private planNod(): void {
    this.later(60 + this.rand() * 180, () => {
      if (!this.onBreak && !this.gone && this.rand() < this.p.nodChance) {
        this.emit("nod");
        this.log("raises a mug");
      }
      this.planNod();
    });
  }

  private startSession(fixedSec?: number, at?: number): void {
    if (this.gone || (fixedSec === undefined && this.focusing)) {
      return;
    }
    const sec = fixedSec ?? Math.max(60, Math.round((this.p.session * 60) / this.speed));
    this.focusing = true;
    this.emit("timer_start", { dur: sec }, at);
    this.log("starts focusing, " + sec + " s" + (at !== undefined ? " (together)" : ""));
    this.later(sec, () => {
      this.focusing = false;
      this.emit("timer_end", { done: true });
      this.log("finishes");
      if (this.p.session > 0) {
        this.later(3 + this.rand() * 10, () => this.takeBreak());
      }
    });
  }

  private takeBreak(): void {
    if (this.gone) {
      return;
    }
    const sec = Math.max(20, Math.round((this.p.breakMin * 60) / this.speed));
    this.onBreak = true;
    this.emit("break_start");
    this.log("gets a refill, " + sec + " s");
    this.later(sec, () => {
      this.onBreak = false;
      this.emit("break_end");
      this.log("back with a fresh cup");
      if (this.p.session > 0) {
        this.later(5 + this.rand() * 15, () => this.startSession());
      }
    });
  }

  async sync(): Promise<void> {
    if (this.syncing || this.auth === "") {
      return;
    }
    this.syncing = true;
    const e = this.outbox.splice(0, 50);
    try {
      const r = await fetch(this.o.url + "/v1/sync", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: this.auth },
        body: JSON.stringify({ c: this.cursor, z: this.p.tz ?? LOCAL_TZ, k: this.o.code, e }),
      });
      if (r.status === 200) {
        const j = (await r.json()) as SyncResponse;
        this.cursor = j.c;
        for (const ev of j.e) {
          this.react(ev);
        }
        if (j.ke !== undefined) {
          this.log("table code refused: " + j.ke);
        }
      } else {
        this.outbox.unshift(...e);
        this.log("sync " + r.status);
      }
    } catch (err) {
      this.outbox.unshift(...e);
      this.log("sync failed: " + String(err));
    } finally {
      this.syncing = false;
    }
  }

  async leave(): Promise<void> {
    if (this.gone) {
      return;
    }
    this.gone = true;
    for (const t of this.timers) {
      clearTimeout(t);
      clearInterval(t);
    }
    if (this.auth !== "") {
      if (this.focusing) {
        this.emit("timer_end", { done: false });
      }
      this.emit("leave");
      // Wait out the server's sync spacing, so the goodbye is not refused as too soon.
      await new Promise((r) => setTimeout(r, 4500));
      await this.sync();
      this.log("leaves the table");
    }
  }
}

// ---------- main ----------

async function main(): Promise<void> {
  const o = parseArgs(process.argv.slice(2));
  const why = refuseReason(o.url, o.devAllowRemote);
  if (why !== null) {
    console.error("sim: " + why);
    process.exit(2);
  }
  o.url = o.url.replace(/\/+$/, "");
  const health = await fetch(o.url + "/health").catch(() => null);
  if (health === null || !health.ok) {
    console.error("sim: no server answers at " + o.url + "/health. Start it: cd server && PORT=8787 npm run dev");
    process.exit(1);
  }
  const names = ["fern", "otto", "mika", "juno", "pip", "wren", "ash", "bo", "cleo", "dax", "eli", "fay"];
  const bars = personalities(o.count).map((p, i) => new FakeBar(names[i], p, o, o.seed * 1000 + i + 1, i === 0));
  console.log(
    "sim: " + bars.length + " neighbors at " + o.url + (o.code ? " (table " + o.code + ")" : "") + (o.fast ? ", fast" : "") + ", for " + o.minutes + " min. Ctrl-C to end.",
  );
  for (const b of bars) {
    await b.start();
  }
  let ending = false;
  const end = async () => {
    if (ending) {
      return;
    }
    ending = true;
    console.log("sim: everyone says goodbye...");
    await Promise.all(bars.map((b) => b.leave()));
    process.exit(0);
  };
  process.on("SIGINT", () => void end());
  process.on("SIGTERM", () => void end());
  setTimeout(() => void end(), o.minutes * 60000);
}

await main();
