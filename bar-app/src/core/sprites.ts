// Café critters, generated from a seat ID: the same person is always the same little animal in the same coat.
// A sprite is 7x9 (an animal is 7x7, drawn in its bottom rows), symmetric. Frames are drawn on a 7x10 canvas, one
// row taller, so breathing can lift the head.

import * as P from "./palette.ts";
import { hash32 } from "./hash.ts";

export const SPRITE_W = 7;
export const SPRITE_H = 9;
export const CANVAS_H = 10;

export type Kind = "cat" | "bunny" | "bear" | "frog" | "chick" | "fox";
export const KINDS: Kind[] = ["cat", "bunny", "bear", "frog", "chick", "fox"];

export interface Sprite {
  seatId: string;
  kind: Kind;
  /** Palette index of the fur, and of its darker shade. */
  body: number;
  shade: number;
  /** 7x9 pixels: palette indices, 0 = transparent. */
  pixels: Uint8Array;
  /** The row the eyes are on: breathing lifts the face, everything up to this row. */
  eyeRow: number;
  /** The first row under the face, where a regular's scarf goes. */
  neckRow: number;
  breathMs: number;
  /** Offset into the breathing cycle, so a table never breathes in step. */
  breathPhaseMs: number;
}

// X fur, E eye, B blush, N pink nose, n dark nose, P inside of an ear, W cream, M muzzle, K beak, m frog's smile.
const ART: Record<Kind, string[]> = {
  cat: ["X.....X", "XP...PX", "XXXXXXX", "XEXXXEX", "BXXNXXB", ".XXXXX.", ".XXXXX."],
  bunny: [".X...X.", ".P...P.", ".X...X.", ".XXXXX.", "XEXXXEX", "BXXNXXB", ".XXXXX."],
  bear: ["XX...XX", "XXXXXXX", "XEXXXEX", "XXMMMXX", "BXMnMXB", ".XXXXX.", ".XXXXX."],
  frog: [".XX.XX.", "XWEXEWX", "XXXXXXX", "BXXXXXB", "XmmmmmX", ".XXXXX.", ".XXXXX."],
  chick: ["...X...", "..XXX..", ".XXXXX.", "XEXXXEX", "BXXKXXB", ".XXXXX.", "..XXX.."],
  fox: ["X.....X", "XX...XX", "XXXXXXX", "XEXXXEX", "WWXnXWW", ".WWWWW.", ".XXXXX."],
};

const INK: Record<string, number> = {
  E: P.EYE,
  B: P.BLUSH,
  N: P.NOSE,
  n: P.DARK_NOSE,
  P: P.EAR_PINK,
  W: P.CREAM,
  M: P.MUZZLE,
  K: P.BEAK,
  m: P.FROG_MOUTH,
};

const TOP = SPRITE_H - 7;

export function makeSprite(seatId: string): Sprite {
  const h = hash32(seatId);
  const k = h % KINDS.length;
  const kind = KINDS[k];
  const coat = (h >>> 8) % P.COATS;
  const body = P.SPRITE_BASE + (k * P.COATS + coat) * 2;
  const shade = body + 1;
  const px = new Uint8Array(SPRITE_W * SPRITE_H);
  let eyeRow = TOP + 3;
  let faceRow = 0;
  ART[kind].forEach((row, r) => {
    if (/[EBNnKmM]/.test(row)) {
      faceRow = r;
    }
    for (let c = 0; c < SPRITE_W; c++) {
      const ch = row[c];
      if (ch === ".") {
        continue;
      }
      px[(TOP + r) * SPRITE_W + c] = ch === "X" ? body : INK[ch];
      if (ch === "E") {
        eyeRow = TOP + r;
      }
    }
  });
  return {
    seatId,
    kind,
    body,
    shade,
    pixels: px,
    eyeRow,
    neckRow: TOP + Math.min(faceRow + 1, 6),
    breathMs: 2600 + (h % 9) * 100,
    breathPhaseMs: (h >>> 4) % 3000,
  };
}

/** A few more sprites than a table has seats: echoes and people passing through. */
const SPRITE_CACHE_MAX = 24;
const spriteCache = new Map<string, Sprite>();

/** The sprite of a seat, made once and remembered. */
export function spriteFor(seatId: string): Sprite {
  let s = spriteCache.get(seatId);
  if (s === undefined) {
    if (spriteCache.size > SPRITE_CACHE_MAX) {
      spriteCache.clear();
    }
    s = makeSprite(seatId);
    spriteCache.set(seatId, s);
  }
  return s;
}

/** The poses a sprite can hold for one frame. */
export type Pose = "rest" | "inhale" | "blink" | "raise" | "stretch" | "sleepy" | "echo" | "perk";

/** Draws one pose on the 7x10 canvas. `scarf`: a regular of the owner's wears a striped scarf, its end hanging right. */
export function poseCanvas(s: Sprite, pose: Pose, scarf: boolean = false): Uint8Array {
  const out = new Uint8Array(SPRITE_W * CANVAS_H);
  const lift = pose === "inhale" || pose === "stretch";
  const happy = pose === "raise";
  for (let r = 0; r < SPRITE_H; r++) {
    for (let c = 0; c < SPRITE_W; c++) {
      let v = s.pixels[r * SPRITE_W + c];
      if (v === P.NONE) {
        continue;
      }
      if (pose === "echo") {
        v = P.ECHO;
      } else if (v === P.EYE && (pose === "blink" || happy)) {
        v = s.body;
      } else if (v === P.EYE && pose === "sleepy") {
        v = s.shade;
      }
      if (lift && r <= s.eyeRow) {
        out[r * SPRITE_W + c] = v;
        if (r === s.eyeRow) {
          out[(r + 1) * SPRITE_W + c] = v === P.EYE ? s.body : v;
        }
      } else {
        out[(r + 1) * SPRITE_W + c] = v;
      }
    }
  }
  if (happy) {
    // Smiling eyes: each eye moves up a row, curved like ^ ^.
    for (let c = 0; c < SPRITE_W; c++) {
      if (s.pixels[s.eyeRow * SPRITE_W + c] === P.EYE) {
        out[s.eyeRow * SPRITE_W + c] = P.EYE;
      }
    }
  } else if (pose === "perk") {
    // Someone asked "still with us?": two small ticks above the head.
    out[1 * SPRITE_W + 0] = P.SPARKLE;
    out[1 * SPRITE_W + 6] = P.SPARKLE;
  } else if (pose === "stretch") {
    // Both paws up.
    for (const c of [0, 6]) {
      out[1 * SPRITE_W + c] = s.body;
      out[2 * SPRITE_W + c] = s.body;
    }
  }
  if (scarf && pose !== "echo") {
    // The neck is below the eyes, so breathing never lifts it: it is always one canvas row down.
    const row = s.neckRow + 1;
    for (let c = 0; c < SPRITE_W - 1; c++) {
      if (out[row * SPRITE_W + c] !== P.NONE) {
        out[row * SPRITE_W + c] = c % 2 === 0 ? P.SCARF : P.SCARF_STRIPE;
      }
    }
    for (let r = row; r < Math.min(row + 2, CANVAS_H); r++) {
      out[r * SPRITE_W + SPRITE_W - 1] = P.SCARF;
    }
  }
  return out;
}

/** The kinds of one-shot animation, each caused by a real event (or by the person arriving and leaving). */
export type AnimType = "fidget" | "nod" | "walk_in" | "walk_out" | "clink" | "stretch" | "nudged" | "topup";

export const ANIM_MS: Record<AnimType, number> = {
  fidget: 700,
  nod: 2000,
  walk_in: 1600,
  walk_out: 1600,
  clink: 2400,
  stretch: 2200,
  nudged: 2700,
  topup: 1500,
};

/** A one-shot animation and when it starts (the bar's clock). */
export interface Anim {
  type: AnimType;
  startMs: number;
}

/** Whether the animation is playing at `nowMs`: not before its start, not after its end. */
export function animActive(anim: Anim, nowMs: number): boolean {
  const t = nowMs - anim.startMs;
  return t >= 0 && t < ANIM_MS[anim.type];
}

export interface Frame {
  pose: Pose;
  /** Offset of the sprite from its seat, in pixels. */
  dx: number;
  dy: number;
  /** The sprite is out of sight (gone, or walked off). */
  hidden: boolean;
  /** The mug is lifted (nod, clink). */
  mugRaised: boolean;
  sparkle: number;
}

/**
 * The frame a seat shows at `nowMs`. Breathing is the idle loop; a one-shot animation, while it runs, takes over.
 * The timing math is all here, so the bar, the snapshot tool and the tests agree.
 */
export function frameAt(s: Sprite, nowMs: number, anim: Anim | null, sleepy: boolean): Frame {
  const f: Frame = { pose: "rest", dx: 0, dy: 0, hidden: false, mugRaised: false, sparkle: 0 };
  const period = sleepy ? s.breathMs * 2 : s.breathMs;
  const phase = (nowMs + s.breathPhaseMs) % period;
  f.pose = phase < period * 0.55 ? (sleepy ? "sleepy" : "rest") : "inhale";
  if (anim === null) {
    return f;
  }
  const t = nowMs - anim.startMs;
  if (t < 0 && anim.type === "walk_in") {
    // A walk-in that has not started yet: not here yet (the opening plays the lights first).
    f.hidden = true;
    return f;
  }
  if (!animActive(anim, nowMs)) {
    return f;
  }
  switch (anim.type) {
    case "fidget":
      if (t < 175) {
        f.dx = -1;
      } else if (t < 350) {
        f.dx = 1;
      } else if (t < 525) {
        f.pose = "blink";
      }
      break;
    case "nod":
      f.pose = "raise";
      f.mugRaised = t > 250 && t < 1750;
      break;
    case "clink":
      f.pose = "raise";
      f.mugRaised = t > 200;
      f.sparkle = t > 700 && t < 1900 ? 1 + (Math.floor(t / 300) % 2) : 0;
      break;
    case "stretch":
      f.pose = t < 1800 ? "stretch" : "rest";
      break;
    case "nudged":
      // A soft pulse, three times: "still with us?"
      f.pose = Math.floor(t / 450) % 2 === 0 ? "perk" : "rest";
      break;
    case "topup":
      // Joined a shared timer: the mug is topped up, with a glint.
      f.sparkle = t > 200 && t < 1300 ? 1 + (Math.floor(t / 300) % 2) : 0;
      break;
    case "walk_out": {
      // Steps aside from the chair, then walks off toward the counter (sinks out of view behind the table).
      f.pose = "inhale";
      f.dx = t < 300 ? 0 : 1;
      const sink = Math.floor((t - 300) / 130);
      f.dy = t < 300 ? 0 : Math.min(10, sink + 1);
      f.hidden = f.dy >= 10;
      break;
    }
    case "walk_in": {
      // The reverse: comes back from the counter and sits down.
      const rise = 10 - Math.floor(t / 130);
      f.pose = "inhale";
      f.dx = t < 1300 ? 1 : 0;
      f.dy = Math.max(0, rise);
      f.hidden = f.dy >= 10;
      break;
    }
  }
  return f;
}
