// Two bars and the server, end to end: the real app (bar-app/src/app.ts) against the real server, in memory.
// The bar's own HTTP API (draw, sound) and its localStorage are stand-ins, and time is a clock the test moves.
// What is asserted is what an owner would see: the back screen's lines and which layers are on the front.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp, testConfig } from "../src/app.ts";
import { openDb } from "../src/db.ts";
import type { Db } from "../src/db.ts";
import { sweepPresence } from "../src/cafe.ts";
import { LABEL_H, drawLabel, labelWidth } from "../../bar-app/src/core/frontart.ts";
import { colorsAt } from "../../bar-app/src/core/palette.ts";
import { HIDDEN_XPM, toXpm } from "../../bar-app/src/core/xpm.ts";

// The bar's address is set at build time; the app reads it when its modules load.
(globalThis as Record<string, unknown>).__BUSY_ADDR__ = "bar.test";
const { App } = await import("../../bar-app/src/app.ts");
type AppType = InstanceType<typeof App>;
type Settings = ConstructorParameters<typeof App>[0];
type Input = Parameters<AppType["onInput"]>[0];

const CAFE = "http://cafe.test";
const T0 = Date.UTC(2026, 11, 5, 15, 0, 0);
const TICK_MS = 250;

const clock = { now: T0 };
let server: FastifyInstance;
let db: Db;
/** The bar whose code is running: its draw requests and its storage belong to it. */
let current: Bar;
let serverUp = true;
let errors: string[] = [];

function settings(extra: Partial<Settings> = {}): Settings {
  return {
    tableCode: "",
    demo: false,
    serverUrl: CAFE,
    focusMinutes: 5,
    rhythm: "off",
    shareFidgets: true,
    showSky: true,
    bell: false,
    clink: false,
    brightness: "medium",
    theme: "bluehour",
    ...extra,
  };
}

/** Lets pending promises (a sync's answer, a draw's answer) run to their end. */
async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

class Bar {
  app: AppType;
  /** What the app's storage holds: it survives a restart. */
  store = new Map<string, string>();
  /** The sounds the app asked the bar to play. */
  sounds: string[] = [];
  /** The last text and the last bitmap drawn for each element. */
  private texts = new Map<string, string>();
  private bitmaps = new Map<string, string>();
  private readonly config: Settings;

  constructor(config: Settings = settings()) {
    this.config = config;
    this.app = this.launch();
  }

  /** Starts the app again, as after a BUSY session: same storage, nothing else kept. */
  launch(): AppType {
    current = this;
    this.texts.clear();
    this.bitmaps.clear();
    this.app = new App(this.config, 0, clock.now);
    return this.app;
  }

  drawn(elements: { id: string; type: string; text?: string; data?: string }[]): void {
    for (const el of elements) {
      if (el.type === "text") {
        this.texts.set(el.id, el.text ?? "");
      } else {
        this.bitmaps.set(el.id, el.data ?? "");
      }
    }
  }

  /** The back screen's six lines. */
  back(): string[] {
    return ["b0", "b1", "b2", "b3", "b4", "b5"].map((id) => (this.texts.get(id) ?? "").trim());
  }

  /** Whether a layer of the front display shows something: "s1" is the sprite of seat 1, "m1" its mug. */
  shows(layer: string): boolean {
    const data = this.bitmaps.get(layer);
    return data !== undefined && data !== HIDDEN_XPM;
  }

  /** Whether the café's corner label (front display, top left) reads `text`; "" means no label. */
  corner(text: string): boolean {
    const expected = text === "" ? HIDDEN_XPM : toXpm(labelWidth(text), LABEL_H, drawLabel(text), colorsAt("medium", "bluehour"));
    return this.bitmaps.get("count") === expected;
  }

  /** One input, and the tick that draws what it changed. */
  async input(event: Input): Promise<void> {
    current = this;
    this.app.onInput(event, clock.now);
    if (!this.app.quit) {
      this.app.tick(clock.now);
    }
    await settle();
  }

  press(key: "ok" | "start" | "back", action: "short" | "long" = "short"): Promise<void> {
    return this.input({ key, action });
  }

  turn(delta: 1 | -1): Promise<void> {
    return this.input({ key: "encoder", action: delta === 1 ? "clockwise" : "counterclockwise", delta });
  }
}

/** Lets `ms` pass for these bars: four ticks a second each, and the server's presence sweep every 5 s. */
async function run(ms: number, ...bars: Bar[]): Promise<void> {
  for (let t = 0; t < ms; t += TICK_MS) {
    clock.now += TICK_MS;
    for (const bar of bars) {
      if (!bar.app.quit) {
        current = bar;
        bar.app.tick(clock.now);
        await settle();
      }
    }
    if (clock.now % 5000 === 0) {
      sweepPresence(db, clock.now, 35000);
    }
  }
}

/** A new bar that has skipped the first-run offer of the demo and sat down. */
async function seated(config: Settings = settings()): Promise<Bar> {
  const bar = new Bar(config);
  await run(1000, bar);
  await bar.press("start");
  await run(4000, bar);
  return bar;
}

beforeEach(() => {
  clock.now = T0;
  serverUp = true;
  errors = [];
  db = openDb(":memory:");
  server = buildApp(testConfig(), db, () => clock.now);
  vi.spyOn(Date, "now").mockImplementation(() => clock.now);
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    errors.push(args.join(" "));
  });
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => current.store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      current.store.set(key, value);
    },
  });
  vi.stubGlobal("fetch", async (url: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}) => {
    const answer = (status: number, body: string) => ({ status, text: async () => body });
    if (url.startsWith("http://bar.test/api")) {
      if (url.endsWith("/display/draw")) {
        current.drawn((JSON.parse(init.body ?? "{}") as { elements: { id: string; type: string }[] }).elements);
      }
      if (url.endsWith("/audio/play")) {
        current.sounds.push((JSON.parse(init.body ?? "{}") as { path: string }).path);
      }
      return answer(200, "{}");
    }
    if (!serverUp) {
      throw new Error("socket error");
    }
    const r = await server.inject({ method: "POST", url: url.slice(CAFE.length), headers: init.headers, payload: init.body, remoteAddress: "10.0.0.1" });
    return answer(r.statusCode, r.body);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("two bars at one table", () => {
  test("they meet: each sees the other arrive, and says so on the back screen", async () => {
    const a = await seated();
    expect(a.back().slice(0, 3)).toEqual(["quiet day,", "first one in", "nobody else here yet"]);
    const b = await seated();
    await run(40000, a, b);
    expect(a.back()[2]).toBe("1 regular here");
    expect(b.back()[2]).toBe("1 regular here");
    expect(a.shows("s1")).toBe(true);
    expect(b.shows("s1")).toBe(true);
    expect(errors).toEqual([]);
  });

  test("a timer started on one bar drains the mug on the other 25 seconds later", async () => {
    const a = await seated();
    const b = await seated();
    await run(15000, a, b);
    await a.turn(1);
    await a.press("ok");
    expect(a.back()[1]).toBe("5 min left");
    expect(a.back()[5]).toBe("press: pause  hold: end");
    const state = () => (db.prepare("SELECT state FROM seats ORDER BY created_at").all() as { state: string }[])[0].state;
    await run(12000, a, b);
    expect(state()).toBe("focusing");
    await a.press("ok");
    expect(a.back()[1]).toBe("paused, 5 min");
    expect(a.back()[5]).toBe("press: go on  hold: end");
    await a.press("ok", "long");
    expect(a.back()[2]).toBe("timer ended early");
    await run(12000, a, b);
    expect(state()).toBe("sitting");
    expect(errors).toEqual([]);
  });

  test("away on a refill stays away, on both bars, even when a timer starts meanwhile", async () => {
    const a = await seated();
    const b = await seated();
    await run(30000, a, b);
    await a.press("start", "long");
    await run(2000, a, b);
    expect(a.back()[1]).toBe("getting a refill");
    expect(a.back()[5]).toBe("hold START: back at the table");
    await a.turn(1);
    await a.press("ok");
    await run(40000, a, b);
    expect(a.shows("s0")).toBe(false);
    expect(a.back()[1]).toBe("5 min left");
    expect(a.back()[5]).toBe("hold START: back at the table");
    expect(b.shows("s1")).toBe(false);
    await a.press("start", "long");
    await run(40000, a, b);
    expect(a.shows("s0")).toBe(true);
    expect(b.shows("s1")).toBe(true);
    expect(errors).toEqual([]);
  });

  test("leaving says goodbye at once, even right after a sync", async () => {
    const a = await seated();
    const b = await seated();
    await run(30000, a, b);
    // Wait for a's next sync, then leave within the 4 seconds in which a second sync would be refused.
    const syncs = () => (db.prepare("SELECT last_seen_at AS t FROM seats ORDER BY created_at").all() as { t: number }[])[0].t;
    const before = syncs();
    while (syncs() === before) {
      await run(TICK_MS, a, b);
    }
    await run(1000, a, b);
    await a.press("back");
    expect(a.back()[0]).toBe("menu");
    await a.press("back");
    expect(a.app.quit).toBe(true);
    const present = (db.prepare("SELECT present FROM seats ORDER BY created_at").all() as { present: number }[]).map((s) => s.present);
    expect(present).toEqual([0, 1]);
    // b plays the walk-out 25 s after it happened, not after the 35 s presence timeout as well. What stays is a's
    // silhouette (someone who was here earlier), with no mug.
    await run(20000, b);
    expect(b.back()[2]).toBe("1 regular here");
    await run(10000, b);
    expect(b.back().slice(1, 3)).toEqual(["just you for now", "1 regular was here earlier"]);
    expect(b.shows("m1")).toBe(false);
    expect(errors).toEqual([]);
  });
});

describe("one bar", () => {
  test("a timer that ran out while the app was closed still gets its pastry", async () => {
    const a = await seated();
    await a.turn(1);
    await a.press("ok");
    await run(20000, a);
    // A BUSY session quits the app without a goodbye. Six minutes later the owner opens it again.
    clock.now += 6 * 60000;
    sweepPresence(db, clock.now, 35000);
    a.launch();
    await run(6000, a);
    expect(a.back()[2]).toBe("a donut for you");
    expect(a.shows("p0")).toBe(true);
    expect(JSON.parse(a.store.get("focuscafe.v1")!)).toMatchObject({ timer: null, pastries: 1 });
    expect(errors).toEqual([]);
  });

  test("a timer still running after a restart is told to the table again", async () => {
    const a = await seated();
    await a.turn(1);
    await a.press("ok");
    await run(20000, a);
    clock.now += 2 * 60000;
    sweepPresence(db, clock.now, 35000);
    const seat = () => db.prepare("SELECT state, timer_duration AS left FROM seats").get() as { state: string; left: number | null };
    expect(seat().state).toBe("sitting");
    a.launch();
    await run(12000, a);
    expect(a.back()[1]).toBe("3 min left");
    expect(seat().state).toBe("focusing");
    expect(seat().left).toBeGreaterThan(150);
    expect(seat().left).toBeLessThan(170);
    expect(errors).toEqual([]);
  });

  test("the menu runs the entry it shows, the help scrolls, and Back twice leaves", async () => {
    const a = await seated();
    await a.press("back");
    expect(a.back().slice(0, 5)).toEqual(["menu", "> watch the demo", "start your usual table", "how to use", "leave the cafe"]);
    await a.turn(1);
    await a.turn(1);
    expect(a.back()[3]).toBe("> how to use");
    await a.press("ok");
    expect(a.back()[0]).toBe("how to use");
    await a.turn(1);
    expect(a.back()[1]).toBe("press: start, pause");
    await a.press("ok");
    expect(a.back()[1]).toBe("first one in");
    await a.press("back");
    await a.press("back");
    expect(a.app.quit).toBe(true);
    expect(errors).toEqual([]);
  });

  test("your usual table: started from the menu, its code shows on both screens", async () => {
    const a = await seated();
    await run(8000, a);
    await a.press("back");
    await a.turn(1);
    await a.press("ok");
    await run(1000, a);
    const code = (db.prepare("SELECT code FROM tables WHERE kind = 'private'").get() as { code: string }).code;
    expect(a.back().slice(0, 2)).toEqual(["your usual table", code.slice(0, 4) + " " + code.slice(4)]);
    await a.press("ok");
    await run(12000, a);
    expect(a.back().slice(0, 2)).toEqual(["at your usual table", "just you so far"]);
    expect(a.shows("label")).toBe(true);
    expect(errors).toEqual([]);
  });

  test("without the server it says so, keeps running, and recovers", async () => {
    const a = await seated();
    await run(12000, a);
    serverUp = false;
    await run(25000, a);
    expect(a.back().slice(2, 4)).toEqual(["can't reach the cafe", "reconnecting..."]);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.every((e) => e.startsWith("focus-cafe: sync: socket error"))).toBe(true);
    serverUp = true;
    await run(65000, a);
    expect(a.back().slice(2, 4)).toEqual(["nobody else here yet", ""]);
  });

  test("the demo plays a full cycle with DEMO on both screens, and sends nothing", async () => {
    const a = new Bar(settings({ demo: true }));
    const captions = new Set<string>();
    const corner = new Set<number>();
    const together = new Set<string>();
    let countdown = false;
    for (let s = 0; s < 130; s++) {
      await run(1000, a);
      expect(a.back()[0]).toBe("DEMO: a recorded table");
      expect(a.shows("label")).toBe(true);
      captions.add(a.back()[2]);
      if (a.back()[1].startsWith("together in")) {
        together.add(a.back()[1]);
      }
      countdown = countdown || a.corner("10m");
      for (let m = 0; m <= 80; m++) {
        if (a.corner(String(m))) {
          corner.add(m);
        }
      }
    }
    // The recording's "you" focuses for 75 sped-up minutes: the corner counts all of them down, and never shows a zero.
    expect(Math.max(...corner)).toBe(75);
    expect(Math.min(...corner)).toBe(1);
    expect(corner.size).toBe(75);
    expect(captions.has("amber asks: 75 min together?")).toBe(true);
    // The shared start counts down in the demo's minutes too, on both screens: never seconds.
    expect(countdown).toBe(true);
    expect([...together].every((l) => / min$/.test(l))).toBe(true);
    expect(together.has("together in 10 min")).toBe(true);
    expect(captions.has("mugs clink: finished together!")).toBe(true);
    expect(captions.has("you joined in: mug topped up")).toBe(true);
    expect((db.prepare("SELECT COUNT(*) AS n FROM seats").get() as { n: number }).n).toBe(0);
    expect(errors).toEqual([]);
  });

  test("the demo starts from the first launch's offer and from the menu, and the menu leads back to the table", async () => {
    const a = new Bar();
    await run(1000, a);
    expect(a.back()[1]).toBe("watch a demo?");
    expect(a.corner("DEMO? OK")).toBe(true);
    await a.press("ok");
    await run(1000, a);
    expect(a.back()[0]).toBe("DEMO: a recorded table");
    expect(a.shows("label")).toBe(true);
    expect(a.corner("")).toBe(true);
    await a.press("back");
    expect(a.back().slice(0, 2)).toEqual(["menu", "> back to the table"]);
    expect(a.corner("MENU")).toBe(true);
    await a.press("ok");
    await run(12000, a);
    expect(a.back()[1]).toBe("first one in");
    expect(a.shows("label")).toBe(false);
    expect(a.corner("")).toBe(true);
    await a.press("back");
    expect(a.back().slice(0, 2)).toEqual(["menu", "> watch the demo"]);
    await a.press("ok");
    await run(1000, a);
    expect(a.back()[0]).toBe("DEMO: a recorded table");
    expect(errors).toEqual([]);
  });

  test("the demo's sounds stay off while the owner's own timer runs", async () => {
    const a = await seated(settings({ bell: true, clink: true }));
    await a.turn(1);
    await a.press("ok");
    expect(a.back()[1]).toBe("5 min left");
    await a.press("back");
    await a.press("ok");
    await run(130000, a);
    expect(a.back()[0]).toBe("DEMO: a recorded table");
    expect(a.sounds).toEqual([]);
    // The same demo does ring for an owner with no timer of their own.
    const b = new Bar(settings({ demo: true, bell: true, clink: true }));
    await run(130000, b);
    expect(b.sounds.length).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  });

  test("the café's corner shows the owner's minutes: picked, running, blinking while paused, gone at the end", async () => {
    const a = await seated();
    expect(a.corner("")).toBe(true);
    await a.turn(1);
    expect(a.corner("5")).toBe(true);
    await a.press("ok");
    expect(a.back()[1]).toBe("5 min left");
    expect(a.corner("5")).toBe(true);
    await run(61000, a);
    expect(a.back()[1]).toBe("4 min left");
    expect(a.corner("4")).toBe(true);
    await a.press("ok");
    expect(a.back()[1]).toBe("paused, 4 min");
    const seen = new Set<string>();
    for (let i = 0; i < 8; i++) {
      await run(250, a);
      seen.add(a.corner("4") ? "4" : a.corner("") ? "" : "?");
    }
    expect([...seen].sort()).toEqual(["", "4"]);
    await a.press("ok", "long");
    await run(250, a);
    expect(a.corner("")).toBe(true);
    expect(errors).toEqual([]);
  });
});
