// The café scene on the 72x16 front display, as layers: what shows, where and when.
//
// The bar's CPU is slow (NOTES.md: about 55 ms to touch all 1,152 pixels), so the scene is never re-rendered
// whole. It is a list of layers; each has a `key` naming exactly what it shows, and the bar re-sends a layer only
// when its key changes. `render()` composites the same layers into one frame, for tests and PNG snapshots.
//
// Layout: rows 0-2 a string of lights, then six 12 px seats. Each seat has a window (its person's sky), the sprite
// sitting behind the table, and a mug with steam. Rows 14-15 are the wooden table, drawn above the sprites. The
// café's own things (a plant, a clock, a guitar, the cat) and the labels go around them. The pixels of everything
// but the critters are in frontart.ts; the critters are in sprites.ts.

import * as P from "./palette.ts";
import { hash32 } from "./hash.ts";
import * as art from "./frontart.ts";
import { HEIGHT, SEATS, SEAT_W, WIDTH } from "./frontart.ts";
import type { Sky, WallSeat } from "./frontart.ts";
import { CANVAS_H, SPRITE_W, animActive, frameAt, poseCanvas, spriteFor } from "./sprites.ts";
import type { Anim, Frame } from "./sprites.ts";

export { HEIGHT, SEATS, SEAT_W, WIDTH } from "./frontart.ts";
export type { Sky } from "./frontart.ts";

/** Where things sit inside a 12 px seat, and the table's top row. */
const SPRITE_X = 1;
const SPRITE_Y = 4;
const MUG_X = 8;
const MUG_Y = 6;
const TABLE_Y = 14;
const CAT_X = 2;
const CAT_Y = 6;

export interface SeatView {
  seatId: string;
  /** The person's offset from UTC, in minutes, for their window's sky. Null hides it (a neutral day sky). */
  tzOffsetMin: number | null;
  /** In their chair: false while on a refill trip (the mug stays, empty). */
  inChair: boolean;
  /** Coffee left, 0..3. */
  coffee: number;
  anim: Anim | null;
  sleepy: boolean;
  /** Sessions finished today: a pastry each on the table in front of them (three at most show). */
  pastries?: number;
  /** One of the owner's regulars (remembered on the owner's bar only): wears a scarf. */
  scarf?: boolean;
}

export interface EchoView {
  echo: true;
  seatId: string;
}

export interface SceneState {
  /** Six seats, left to right; seat 0 is always the owner's. null is an empty chair. */
  seats: (SeatView | EchoView | null)[];
  /** The owner's offset from UTC, for empty seats' windows. */
  ownTzOffsetMin: number;
  privateTable: boolean;
  /** "demo" draws the DEMO marker, which stays on screen the whole time demo mode runs; "lock" marks a private table. */
  label?: "demo" | "lock" | null;
  /** A seat being chosen (to nudge): a bright line under it. */
  pick?: number | null;
  /** The corner label, top left: the owner's minutes ("25"), a countdown ("2m"), or a hint ("MENU"). See cornerLabel(). */
  count?: string | null;
  /** Bulbs lit, while the café opens (the lights come on one by one); all of them when absent. */
  lightsOn?: number;
  /** Covers the table (dark), for showing a table code on the front. */
  cover?: boolean;
}

export interface Layer {
  id: string;
  /** The front display unless "back". */
  display?: "back";
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  /** Names what the layer shows: equal keys mean equal pixels. "hidden" means draw nothing. */
  key: string;
  /** Builds the pixels (palette indices; 0 is transparent). Called only when the key is new. */
  draw: () => Uint8Array;
}

export function isEcho(v: SeatView | EchoView | null): v is EchoView {
  return v !== null && "echo" in v;
}

// ---------- what depends on the time ----------

export function skyAt(utcMs: number, tzOffsetMin: number | null): Sky {
  if (tzOffsetMin === null) {
    return "day";
  }
  const localMin = Math.floor(utcMs / 60000) + tzOffsetMin;
  const hour = Math.floor((((localMin % 1440) + 1440) % 1440) / 60);
  if (hour >= 6 && hour < 9) {
    return "morning";
  }
  if (hour >= 9 && hour < 17) {
    return "day";
  }
  if (hour >= 17 && hour < 20) {
    return "evening";
  }
  return "night";
}

/** The wall clock's hour hand, one of 8 directions, for the owner's local hour. */
export function clockHand(utcMs: number, tzOffsetMin: number): number {
  const minutes = (((Math.floor(utcMs / 60000) + tzOffsetMin) % 720) + 720) % 720;
  return Math.round(minutes / 90) % 8;
}

/** A slow, barely visible flicker: each bulb dims for a moment now and then, on its own long period. */
export function bulbLit(i: number, utcMs: number): boolean {
  const period = 23000 + i * 3700;
  const t = (utcMs + i * 9137) % period;
  return t > 700;
}

/** Which of the three steam frames a seat's mug shows now; seats are out of step. */
export function steamFrame(seatId: string, utcMs: number): number {
  const h = hash32(seatId);
  return Math.floor((utcMs + (h % 1300)) / 1300) % 3;
}

// The café's own cat: atmosphere, like the steam and the lights, never a person. It naps on an empty chair, looks
// up now and then, and every few minutes moves to another one. It also moves when someone takes its chair, but
// not because somebody else came or went. With every chair taken, it is out.
export const CAT_MOVE_MS = 300000;
const CAT_LOOK_MS = 47000;
/** How long it stays awake after moving, and each time it looks up. */
const CAT_ARRIVES_MS = 2500;
const CAT_LOOKS_MS = 3000;

/** Where the cat is (a seat index) and whether it is awake, or null when every chair is taken. */
export function catAt(state: SceneState, utcMs: number): { seat: number; awake: boolean } | null {
  // Its favorite chair for these five minutes comes from the time alone; if that one is taken, the next free one.
  const favorite = hash32("cafe-cat-" + Math.floor(utcMs / CAT_MOVE_MS)) % (SEATS - 1);
  for (let i = 0; i < SEATS - 1; i++) {
    const seat = 1 + ((favorite + i) % (SEATS - 1));
    if (state.seats[seat] === null) {
      return { seat, awake: utcMs % CAT_MOVE_MS < CAT_ARRIVES_MS || utcMs % CAT_LOOK_MS < CAT_LOOKS_MS };
    }
  }
  return null;
}

/** What the wall shows behind seat `k`: an empty or echoed seat's window shows the owner's own sky. */
function wallSeat(state: SceneState, k: number, utcMs: number): WallSeat {
  const v = state.seats[k];
  const sky = v === null || isEcho(v) ? skyAt(utcMs, state.ownTzOffsetMin) : skyAt(utcMs, v.tzOffsetMin);
  const h = hash32(v === null ? "seat" + k : v.seatId);
  return { sky, stars: (h % 2) | (((h >>> 3) % 2) << 1), empty: v === null };
}

// ---------- layers ----------

/** The scene's layers at `utcMs`. Cheap: no pixels are made here, only keys. */
export function layers(state: SceneState, utcMs: number): Layer[] {
  const out: Layer[] = [];
  const wall: WallSeat[] = [];
  for (let k = 0; k < SEATS; k++) {
    wall.push(wallSeat(state, k, utcMs));
  }
  const hand = clockHand(utcMs, state.ownTzOffsetMin);
  out.push({
    id: "bg",
    x: 0,
    y: 0,
    z: 0,
    w: WIDTH,
    h: HEIGHT,
    // Exactly what drawBackground reads: each seat's sky, its stars when they show, whether its chair is empty.
    key: "bg|" + wall.map((s) => s.sky[0] + (s.sky === "night" ? s.stars : "") + (s.empty ? "_" : "")).join(",") + "|" + hand,
    draw: () => art.drawBackground(wall, hand),
  });
  const lit: boolean[] = [];
  const on = state.lightsOn ?? art.BULB_COUNT;
  for (let i = 0; i < art.BULB_COUNT; i++) {
    lit.push(i < on && bulbLit(i, utcMs));
  }
  out.push({
    id: "lights",
    x: 0,
    y: 0,
    z: 1,
    w: WIDTH,
    h: art.LIGHTS_H,
    key: "lights|" + lit.map((b) => (b ? 1 : 0)).join(""),
    draw: () => art.drawLights(lit),
  });
  out.push({
    id: "table",
    x: 0,
    y: TABLE_Y,
    z: 5,
    w: WIDTH,
    h: art.TABLE_H,
    key: "table|" + (state.privateTable ? "p" : "o"),
    draw: () => art.drawTable(state.privateTable),
  });
  out.push(state.cover === true ? { id: "cover", x: 0, y: 0, z: 8, w: WIDTH, h: HEIGHT, key: "cover", draw: art.drawCover } : hiddenLayer("cover", 8));
  if (state.label === "demo") {
    out.push({ id: "label", x: WIDTH - art.LABEL_W, y: 0, z: 7, w: art.LABEL_W, h: art.LABEL_H, key: "label|DEMO", draw: () => art.drawLabel("DEMO") });
  } else if (state.label === "lock") {
    out.push({ id: "label", x: WIDTH - art.LOCK_W - 1, y: 0, z: 7, w: art.LOCK_W, h: art.LOCK_H, key: "label|lock", draw: art.drawLock });
  } else {
    out.push(hiddenLayer("label", 7));
  }
  const count = state.count ?? "";
  out.push(
    count !== ""
      ? { id: "count", x: 0, y: 0, z: 7, w: art.labelWidth(count), h: art.LABEL_H, key: "count|" + count, draw: () => art.drawLabel(count) }
      : hiddenLayer("count", 7),
  );
  const pick = state.pick ?? null;
  out.push(
    pick !== null && pick >= 0 && pick < SEATS
      ? { id: "pickseat", x: pick * SEAT_W + 2, y: HEIGHT - 1, z: 6, w: art.PICK_W, h: 1, key: "pick", draw: art.drawPick }
      : hiddenLayer("pickseat", 6),
  );
  const cat = catAt(state, utcMs);
  out.push(
    cat !== null
      ? { id: "cat", x: cat.seat * SEAT_W + CAT_X, y: CAT_Y, z: 2, w: art.CAT_W, h: art.CAT_H, key: "cat|" + (cat.awake ? 1 : 0), draw: () => art.drawCat(cat.awake) }
      : hiddenLayer("cat", 2),
  );
  for (let k = 0; k < SEATS; k++) {
    seatLayers(state.seats[k], k, utcMs, out);
  }
  return out;
}

/** One seat's three layers: the sprite ("s"), the mug ("m") and the pastries ("p"). */
function seatLayers(v: SeatView | EchoView | null, k: number, utcMs: number, out: Layer[]): void {
  const x0 = k * SEAT_W;
  if (v === null) {
    out.push(hiddenLayer("s" + k, 2));
    out.push(hiddenLayer("m" + k, 3));
    out.push(hiddenLayer("p" + k, 6));
    return;
  }
  const s = spriteFor(v.seatId);
  if (isEcho(v)) {
    // An echo: someone who sat here earlier today. Dim, and it never moves.
    out.push({
      id: "s" + k,
      x: x0 + SPRITE_X,
      y: SPRITE_Y,
      z: 2,
      w: SPRITE_W,
      h: CANVAS_H,
      key: "echo|" + v.seatId,
      draw: () => poseCanvas(s, "echo"),
    });
    out.push(hiddenLayer("m" + k, 3));
    out.push(hiddenLayer("p" + k, 6));
    return;
  }
  const pastries = Math.min(v.pastries ?? 0, art.PASTRIES_SHOWN);
  out.push(
    pastries > 0
      ? { id: "p" + k, x: x0 + 1, y: TABLE_Y - 2, z: 6, w: art.PLATE_W, h: art.PLATE_H, key: "pastry|" + pastries, draw: () => art.drawPastries(pastries) }
      : hiddenLayer("p" + k, 6),
  );
  // Out of the chair, the sprite shows only while it walks.
  const walking = v.anim !== null && (v.anim.type === "walk_out" || v.anim.type === "walk_in") && animActive(v.anim, utcMs);
  const f: Frame =
    v.inChair || walking
      ? frameAt(s, utcMs, v.anim, v.sleepy)
      : { pose: "rest", dx: 0, dy: 0, hidden: true, mugRaised: false, sparkle: 0 };
  if (f.hidden) {
    out.push(hiddenLayer("s" + k, 2));
  } else {
    out.push({
      id: "s" + k,
      x: x0 + SPRITE_X + f.dx,
      y: SPRITE_Y + f.dy,
      z: 2,
      w: SPRITE_W,
      h: CANVAS_H,
      key: "spr|" + v.seatId + "|" + f.pose + (v.scarf === true ? "|s" : ""),
      draw: () => poseCanvas(s, f.pose, v.scarf === true),
    });
  }
  // Steam only while the person is at the table and has coffee.
  const steaming = v.inChair && !f.hidden && v.coffee > 0;
  const steam = steaming ? steamFrame(v.seatId, utcMs) : -1;
  out.push({
    id: "m" + k,
    x: x0 + MUG_X,
    y: MUG_Y,
    z: 3,
    w: art.MUG_W,
    h: art.MUG_H,
    key: "mug|" + v.coffee + "|" + steam + "|" + (f.mugRaised ? 1 : 0) + "|" + f.sparkle,
    draw: () => art.drawMug(v.coffee, steam, f.mugRaised, f.sparkle),
  });
}

function hiddenLayer(id: string, z: number): Layer {
  return { id, x: 0, y: 0, z, w: 1, h: 1, key: "hidden", draw: () => new Uint8Array(1) };
}

/** Composites the layers into one 72x16 frame of palette indices. For tests and PNG snapshots. */
export function render(state: SceneState, utcMs: number): Uint8Array {
  const frame = new Uint8Array(WIDTH * HEIGHT);
  const ls = layers(state, utcMs).sort((a, b) => a.z - b.z);
  for (const l of ls) {
    if (l.key === "hidden") {
      continue;
    }
    const px = l.draw();
    for (let y = 0; y < l.h; y++) {
      const fy = l.y + y;
      if (fy < 0 || fy >= HEIGHT) {
        continue;
      }
      for (let x = 0; x < l.w; x++) {
        const fx = l.x + x;
        const c = px[y * l.w + x];
        if (c !== P.NONE && fx >= 0 && fx < WIDTH) {
          frame[fy * WIDTH + fx] = c;
        }
      }
    }
  }
  return frame;
}
