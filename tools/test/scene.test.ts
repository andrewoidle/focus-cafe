// The front display's scene: snapshots of whole frames, and the layers the bar draws them from.
// UPDATE_SNAPSHOTS=1 (npm run test:update) rewrites the snapshots after an intended change to the look.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { CAT_MOVE_MS, HEIGHT, WIDTH, catAt, layers, render, skyAt } from "../../bar-app/src/core/scene.ts";
import { COLORS } from "../../bar-app/src/core/palette.ts";
import { SAMPLES, T0 } from "../samples.ts";
import { S, ev, tableWith } from "./helpers.ts";

// ---------- whole frames ----------

const SNAP_DIR = path.join(import.meta.dirname, "__snapshots__");

/** A frame as text: two characters per pixel, its palette index in base 36 ("..": nothing drawn). */
function frameText(frame: Uint8Array): string {
  const rows: string[] = [];
  for (let y = 0; y < HEIGHT; y++) {
    let r = "";
    for (let x = 0; x < WIDTH; x++) {
      const v = frame[y * WIDTH + x];
      r += v === 0 ? ".." : v.toString(36).padStart(2, "0");
    }
    rows.push(r);
  }
  return rows.join("\n") + "\n";
}

test("the snapshot text has room for every palette index", () => {
  assert.ok(COLORS.length <= 36 * 36);
});

for (const [name, { state, t }] of Object.entries(SAMPLES)) {
  test(`renderer snapshot: ${name}`, () => {
    const file = path.join(SNAP_DIR, name + ".txt");
    const text = frameText(render(state, t));
    if (process.env.UPDATE_SNAPSHOTS === "1" || !fs.existsSync(file)) {
      fs.mkdirSync(SNAP_DIR, { recursive: true });
      fs.writeFileSync(file, text);
    }
    assert.equal(text, fs.readFileSync(file, "utf8"));
  });
}

// ---------- layers: the bar caches bitmaps by key, and redraws a layer only when its key changes ----------

test("equal layer keys mean equal pixels, in every sample at every moment (the bar caches bitmaps by key)", () => {
  const drawn = new Map<string, string>();
  for (const { state, t } of Object.values(SAMPLES)) {
    for (let dt = 0; dt < 20000; dt += 250) {
      for (const l of layers(state, t + dt)) {
        if (l.key === "hidden") {
          continue;
        }
        const pixels = l.w + "x" + l.h + ":" + l.draw().join(",");
        const before = drawn.get(l.key);
        if (before === undefined) {
          drawn.set(l.key, pixels);
        } else {
          assert.equal(pixels, before, "key " + l.key);
        }
      }
    }
  }
  assert.ok(drawn.size > 40, "the samples cover many different layers");
});

test("layer keys change only when pixels change (no needless redraws)", () => {
  const state = SAMPLES["full-table"].state;
  // Over 10 s a breathing table changes a handful of layers per second, not every layer every tick.
  let changes = 0;
  let prev = new Map(layers(state, T0).map((l) => [l.id, l.key + l.x + "," + l.y]));
  for (let t = 250; t <= 10000; t += 250) {
    const now = new Map(layers(state, T0 + t).map((l) => [l.id, l.key + l.x + "," + l.y]));
    for (const [id, k] of now) {
      if (prev.get(id) !== k) {
        changes++;
      }
    }
    prev = now;
  }
  assert.ok(changes < 100, `${changes} layer changes in 10 s`);
});

test("an echo never moves: its layer key and position do not change with time", () => {
  const state = SAMPLES["alone-with-echoes"].state;
  const at = (t: number) => layers(state, t).find((l) => l.id === "s1")!;
  const a = at(T0);
  for (let t = 0; t < 20000; t += 250) {
    const b = at(T0 + t);
    assert.equal(b.key, a.key);
    assert.equal(b.x, a.x);
    assert.equal(b.y, a.y);
  }
});

test("an empty seat has no sprite and no mug", () => {
  const ls = layers(SAMPLES.alone.state, T0);
  assert.equal(ls.find((l) => l.id === "s3")!.key, "hidden");
  assert.equal(ls.find((l) => l.id === "m3")!.key, "hidden");
});

test("no steam from a seat whose person is away on a refill", () => {
  const ls = layers(SAMPLES["fidget-nod-refill"].state, T0);
  const mug = ls.find((l) => l.id === "m2")!;
  assert.match(mug.key, /^mug\|0\|-1\|/);
  assert.equal(ls.find((l) => l.id === "s2")!.key, "hidden");
});

// ---------- the room ----------

test("skies follow the person's local hour", () => {
  assert.equal(skyAt(Date.UTC(2026, 0, 1, 12), 0), "day");
  assert.equal(skyAt(Date.UTC(2026, 0, 1, 12), -300), "morning");
  assert.equal(skyAt(Date.UTC(2026, 0, 1, 12), 360), "evening");
  assert.equal(skyAt(Date.UTC(2026, 0, 1, 12), 540), "night");
  assert.equal(skyAt(Date.UTC(2026, 0, 1, 12), null), "day");
});

test("a private table shows a lock; a seat being chosen is marked", () => {
  const t = tableWith("a");
  const scene = { ...t.scene(S, 0, true), label: "lock" as const, pick: 1 };
  const ls = layers(scene, S);
  assert.equal(ls.find((l) => l.id === "label")!.key, "label|lock");
  const pick = ls.find((l) => l.id === "pickseat")!;
  assert.equal(pick.key, "pick");
  assert.equal(pick.x, 12 + 2);
  const plain = layers(t.scene(S, 0, false), S);
  assert.equal(plain.find((l) => l.id === "label")!.key, "hidden");
  assert.equal(plain.find((l) => l.id === "pickseat")!.key, "hidden");
});

test("the café opens: lights come on one by one, and someone whose walk-in has not started is not seen", () => {
  const t = tableWith();
  t.walkInAt("me", S + 2000);
  const scene = { ...t.scene(S, 0, false), lightsOn: 0 };
  const ls = layers(scene, S);
  assert.equal(ls.find((l) => l.id === "s0")!.key, "hidden");
  assert.match(ls.find((l) => l.id === "m0")!.key, /\|-1\|/, "no steam before they sit");
  assert.equal(ls.find((l) => l.id === "lights")!.key, "lights|00000000");
  const later = layers({ ...t.scene(S + 4000, 0, false) }, S + 4000);
  assert.notEqual(later.find((l) => l.id === "s0")!.key, "hidden");
});

test("up to three pastries show in front of the person", () => {
  const t = tableWith("a");
  for (let i = 0; i < 4; i++) {
    t.apply(ev("a", "timer_end", S + i, { completed: true }), S + i, false);
  }
  const ls = layers(t.scene(S, 0, false), S);
  assert.equal(ls.find((l) => l.id === "p1")!.key, "pastry|3");
  assert.equal(ls.find((l) => l.id === "p0")!.key, "hidden");
});

// ---------- the café cat ----------

test("the café cat naps on an empty chair, never on a person's, and is out when every chair is taken", () => {
  const seen = new Set<number>();
  const alone = tableWith();
  for (let i = 0; i < 40; i++) {
    const t = S + i * CAT_MOVE_MS;
    const cat = catAt(alone.scene(t, 0, false), t)!;
    assert.ok(cat.seat >= 1 && cat.seat <= 5);
    seen.add(cat.seat);
  }
  assert.ok(seen.size >= 3, "it moves between chairs");
  const full = tableWith("a", "b", "c", "d", "e");
  assert.equal(catAt(full.scene(S, 0, false), S), null);
  assert.equal(layers(full.scene(S, 0, false), S).find((l) => l.id === "cat")!.key, "hidden");
  const some = tableWith("a", "b");
  const cat = catAt(some.scene(S, 0, false), S)!;
  assert.ok(cat.seat >= 3, "only on an empty chair");
});

test("the cat keeps its chair when others come and go, and moves over only when someone takes it", () => {
  const t = tableWith();
  const at = S + 1000;
  const chair = catAt(t.scene(at, 0, false), at)!.seat;
  // Seats fill in order from chair 1: stop just before the cat's chair.
  for (let k = 1; k < chair; k++) {
    t.apply(ev("p" + k, "join", at), at, false);
    assert.equal(catAt(t.scene(at, 0, false), at)!.seat, chair);
  }
  t.apply(ev("taker", "join", at), at, false);
  assert.equal(t.seatIndex("taker"), chair);
  assert.notEqual(catAt(t.scene(at, 0, false), at)!.seat, chair);
});

test("the cat mostly sleeps, and looks up now and then", () => {
  const t0 = tableWith();
  let awake = 0;
  for (let t = 0; t < CAT_MOVE_MS; t += 1000) {
    if (catAt(t0.scene(S + t, 0, false), S + t)!.awake) {
      awake++;
    }
  }
  assert.ok(awake > 5 && awake < 40, `awake ${awake} s of 300`);
});
