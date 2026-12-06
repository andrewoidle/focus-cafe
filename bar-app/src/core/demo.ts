// Demo mode: a recorded, scripted table, so anyone alone or offline can see the idea.
// Always labeled DEMO. It sends nothing anywhere and is never mixed with real people.
//
// The script is fed through the real ReplayScheduler the way a server would feed it: every sync returns the events
// that have happened since the last one, and the scheduler plays them a fixed delay later with their real gaps.
// Timers are sped up: a second stands for a minute (a 75-minute session takes 75 seconds), and the screen says so.

import type { EventData, EventType, TableEvent } from "./events.ts";
import { isEcho } from "./scene.ts";
import type { SceneState } from "./scene.ts";
import type { TableModel } from "./table.ts";

export const DEMO_CYCLE_MS = 125000;
export const DEMO_DELAY_MS = 12000;
export const DEMO_SYNC_MS = 10000;
/** The demo's timers are sped up: a second stands for a minute, in the café's corner and in the invite's words. */
export const DEMO_MINUTE_MS = 1000;
/** In the demo, timers are seconds long, so finishing "together" means within a few seconds. */
export const DEMO_CLINK_WINDOW_MS = 6000;

export const DEMO_YOU = "demo-you-11";

// Seat IDs chosen so the six seats are six different animals: a ginger cat (you), a fox, a frog, a bear, a
// bunny and a chick.

/** The demo's regulars, with names for the back screen's narration (real people are never named). */
export const DEMO_NAMES: Record<string, string> = {
  "demo-amber-9": "amber",
  "demo-basil-8": "basil",
  "demo-cocoa-3": "cocoa",
  "demo-dune": "dune",
  "demo-elm-7": "elm",
};

/** The demo's one regular in a scarf (on a real table, someone you've sat with on 3 days: core/regulars.ts). */
export const DEMO_REGULAR = "demo-amber-9";

/** The demo table's scene: always labeled DEMO, its one regular in a scarf. */
export function demoScene(table: TableModel, nowMs: number, ownTzOffsetMin: number): SceneState {
  const scene = table.scene(nowMs, ownTzOffsetMin, false);
  scene.label = "demo";
  for (const v of scene.seats) {
    if (v !== null && !isEcho(v) && v.seatId === DEMO_REGULAR) {
      v.scarf = true;
    }
  }
  return scene;
}

/** Local hour each regular's window shows: one far away at night, one in the morning. */
const SKY_HOURS: Record<string, number> = {
  "demo-amber-9": 18,
  "demo-basil-8": 7,
  "demo-cocoa-3": 23,
  "demo-dune": 12,
  "demo-elm-7": 15,
};

type Line = [number, string, EventType, EventData?];

// [seconds into the cycle, who, what]. An invite's startsAtMs is relative here (ms after the invite, counted from
// when its timers show on screen), and invite_join's inviteId is filled in: see DemoFeed.
const SCRIPT: Line[] = [
  [0, DEMO_YOU, "join"],
  [3, "demo-amber-9", "join"],
  [6, "demo-basil-8", "join"],
  [9, "demo-cocoa-3", "join"],
  // 10 sped-up minutes ahead, the most the server accepts.
  [10, "demo-amber-9", "invite", { startsAtMs: 10000, durationSec: 75 }],
  [12, "demo-dune", "join"],
  [13, DEMO_YOU, "invite_join", { inviteId: 0 }],
  [15, "demo-elm-7", "join"],
  [20, "demo-amber-9", "timer_start", { durationSec: 75 }],
  [20, DEMO_YOU, "timer_start", { durationSec: 75 }],
  [22, "demo-basil-8", "fidget"],
  [22.8, "demo-basil-8", "fidget"],
  [23.4, "demo-basil-8", "fidget"],
  [26, "demo-cocoa-3", "nod"],
  [29, "demo-dune", "timer_start", { durationSec: 50 }],
  [31, "demo-elm-7", "fidget"],
  [35, "demo-basil-8", "break_start"],
  [40, "demo-cocoa-3", "fidget"],
  [44, "demo-amber-9", "fidget"],
  [48, "demo-basil-8", "break_end"],
  [51, "demo-elm-7", "nod"],
  [54, "demo-cocoa-3", "fidget"],
  [54.7, "demo-cocoa-3", "fidget"],
  [58, "demo-dune", "fidget"],
  [62, "demo-basil-8", "nudge", { toSeatId: "demo-cocoa-3" }],
  [66.5, "demo-cocoa-3", "nod"],
  [71, "demo-cocoa-3", "fidget"],
  [79, "demo-dune", "timer_end", { completed: true }],
  [83, "demo-elm-7", "fidget"],
  [86, "demo-basil-8", "nod"],
  [95, DEMO_YOU, "timer_end", { completed: true }],
  [95.5, "demo-amber-9", "timer_end", { completed: true }],
  [100, "demo-cocoa-3", "leave"],
  [104, "demo-dune", "fidget"],
  [108, "demo-elm-7", "nod"],
  [112, "demo-basil-8", "leave"],
  [115, "demo-amber-9", "leave"],
  [117, "demo-dune", "leave"],
  [119, "demo-elm-7", "leave"],
];

/** UTC offsets that make each regular's window show their sky hour now, rounded to half hours. */
export function demoTimezones(utcMs: number): Record<string, number> {
  const utcMin = Math.floor(utcMs / 60000) % 1440;
  const out: Record<string, number> = {};
  for (const id of Object.keys(SKY_HOURS)) {
    let off = SKY_HOURS[id] * 60 - utcMin;
    off = Math.round(off / 30) * 30;
    while (off > 840) {
      off -= 1440;
    }
    while (off < -720) {
      off += 1440;
    }
    out[id] = off;
  }
  return out;
}

/** The demo's stand-in for a server: each sync returns the script's events that happened since the last sync. */
export class DemoFeed {
  private readonly startMs: number;
  private fedUntil: number;
  private readonly tz: Record<string, number>;

  /** Starts the script `DEMO_DELAY_MS` in the past, so the first chairs are pulled up right away. */
  constructor(nowMs: number, ownTzOffsetMin: number) {
    this.startMs = nowMs - DEMO_DELAY_MS;
    this.fedUntil = this.startMs - 1;
    this.tz = { ...demoTimezones(nowMs), [DEMO_YOU]: ownTzOffsetMin };
  }

  sync(nowMs: number): TableEvent[] {
    const out: TableEvent[] = [];
    const firstCycle = Math.max(0, Math.floor((this.fedUntil - this.startMs) / DEMO_CYCLE_MS));
    const lastCycle = Math.floor((nowMs - this.startMs) / DEMO_CYCLE_MS);
    for (let c = firstCycle; c <= lastCycle; c++) {
      let inviteId = 0;
      for (let i = 0; i < SCRIPT.length; i++) {
        const [sec, seatId, type, data] = SCRIPT[i];
        const id = c * 1000 + i + 1;
        const t = this.startMs + c * DEMO_CYCLE_MS + Math.round(sec * 1000);
        let d = data;
        if (type === "join") {
          d = { ...data, tzOffsetMin: this.tz[seatId] };
        } else if (type === "invite") {
          // Everything in the demo shows DEMO_DELAY_MS late, the timers the invite starts included: the countdown
          // runs to the moment they show.
          d = { ...data, startsAtMs: t + (data?.startsAtMs ?? 0) + DEMO_DELAY_MS };
          inviteId = id;
        } else if (type === "invite_join") {
          d = { inviteId };
        }
        if (t > this.fedUntil && t <= nowMs) {
          out.push({ id, seatId, type, t, data: d });
        }
      }
    }
    this.fedUntil = nowMs;
    return out;
  }
}

/** Every event type the demo shows: used by the tests to keep the demo complete. */
export function scriptTypes(): Set<EventType> {
  return new Set(SCRIPT.map((l) => l[2]));
}

export function scriptLengthSec(): number {
  return SCRIPT[SCRIPT.length - 1][0];
}
