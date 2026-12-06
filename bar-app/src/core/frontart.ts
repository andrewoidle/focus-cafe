// Pixel art for the front display. Each draw function returns one layer's pixels as palette indices (0 is
// transparent). Nothing here knows who sits where or what time it is: scene.ts decides what shows, where and when.

import * as P from "./palette.ts";

export const WIDTH = 72;
export const HEIGHT = 16;
export const SEATS = 6;
export const SEAT_W = 12;

// ---------- the wall ----------

export type Sky = "morning" | "day" | "evening" | "night";

/** What the wall shows behind one seat. */
export interface WallSeat {
  sky: Sky;
  /** Where the two stars of a night sky sit: two bits, from the person's seat ID. */
  stars: number;
  /** Nobody sits here: an empty chair. */
  empty: boolean;
}

const SKY_COLOR: Record<Sky, number> = {
  morning: P.SKY_MORNING,
  day: P.SKY_DAY,
  evening: P.SKY_EVENING,
  night: P.SKY_NIGHT,
};

// The wall: a plain café window behind each seat (it shows that person's sky) and, between some of them, the café's
// things: a hanging plant, a clock showing the owner's time, a guitar. Kept sparse on purpose.
// F frame, S sky, L sill.
const WINDOW = ["FFFFFF", "FSSSSF", "FSSSSF", "FSSSSF", "FSSSSF", "LLLLLL"];
const WINDOW_X = 2;
const WINDOW_Y = 3;
const WINDOW_W = 6;

// Wall things, 6 wide, drawn from row 2 at the right of a seat (over the gap to the next window).
// w wire hook, l leaf, d leaf shade, p pot, g guitar, o sound hole, n neck. The clock is drawn apart: its hand
// shows the time.
const THINGS: string[][] = [
  ["..w...", ".lppl.", "l.pp.d", "l....l", "d....l", "l.....", "d....."],
  [],
  [],
  ["..n...", "..n...", "..n...", ".ggg..", ".gog..", ".ggg..", "..g..."],
];

const INK: Record<string, number> = {
  w: P.WIRE,
  l: P.LEAF,
  d: P.LEAF_DARK,
  p: P.POT,
  g: P.GUITAR,
  o: P.EYE,
  n: P.WOOD_DARK,
};

/** The wall clock's hour hand: 8 directions from its center (scene.ts picks one for the owner's local hour). */
const HAND: [number, number][] = [
  [0, -1],
  [1, -1],
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
];

/** The wall behind the six seats: a window with each seat's sky, the café's things, and the empty chairs. */
export function drawBackground(seats: WallSeat[], hand: number): Uint8Array {
  const px = new Uint8Array(WIDTH * HEIGHT).fill(P.WALL);
  const put = (x: number, y: number, c: number) => {
    if (x >= 0 && x < WIDTH && y >= 0 && y < HEIGHT) {
      px[y * WIDTH + x] = c;
    }
  };
  for (let x = 3; x < WIDTH; x += 6) {
    put(x, 12, P.WALL_DOT);
  }
  for (let k = 0; k < SEATS; k++) {
    const seat = seats[k];
    const x0 = k * SEAT_W + WINDOW_X;
    const sky = SKY_COLOR[seat.sky];
    WINDOW.forEach((row, r) => {
      for (let c = 0; c < WINDOW_W; c++) {
        const ch = row[c];
        put(x0 + c, WINDOW_Y + r, ch === "F" ? P.FRAME : ch === "L" ? P.WOOD : sky);
      }
    });
    const at = (x: number, y: number, c: number) => {
      // Only on sky: the decorations of the sky never cover the frame.
      if (px[(WINDOW_Y + y) * WIDTH + x0 + x] === sky) {
        put(x0 + x, WINDOW_Y + y, c);
      }
    };
    if (seat.sky === "night") {
      at(1 + (seat.stars & 1), 1, P.STAR);
      at(3 + (seat.stars >> 1), 2, P.STAR);
    } else if (seat.sky === "day") {
      at(2, 1, P.CLOUD);
      at(3, 1, P.CLOUD);
    } else {
      // Morning and evening: a low sun.
      at(2, 3, P.SUN);
      at(3, 3, P.SUN);
    }
    // The café's things on the wall, right of this seat's window.
    const tx = k * SEAT_W + 8;
    if (k === 1) {
      drawClock(put, tx, 2, hand);
    } else if (k < THINGS.length) {
      THINGS[k].forEach((row, r) => {
        for (let c = 0; c < row.length; c++) {
          const ink = INK[row[c]];
          if (ink !== undefined) {
            put(tx + c, 2 + r, ink);
          }
        }
      });
    }
    if (seat.empty) {
      const c0 = k * SEAT_W + 2;
      for (let x = c0; x <= c0 + 4; x++) {
        put(x, 10, P.WOOD_DARK);
      }
      for (let y = 11; y <= 13; y++) {
        put(c0, y, P.WOOD_DARK);
        put(c0 + 4, y, P.WOOD_DARK);
      }
    }
  }
  return px;
}

function drawClock(put: (x: number, y: number, c: number) => void, x: number, y: number, hand: number): void {
  const face = [".FFF.", "FcccF", "FcccF", "FcccF", ".FFF."];
  face.forEach((row, r) => {
    for (let c = 0; c < 5; c++) {
      if (row[c] !== ".") {
        put(x + c, y + r, row[c] === "F" ? P.WOOD_DARK : P.MUG);
      }
    }
  });
  put(x + 2, y + 2, P.EYE);
  put(x + 2 + HAND[hand][0], y + 2 + HAND[hand][1], P.EYE);
}

export const TABLE_H = 2;

/** The wooden table, two rows high: rosy for a private table, with a warm notch at the owner's seat. */
export function drawTable(privateTable: boolean): Uint8Array {
  const px = new Uint8Array(WIDTH * TABLE_H);
  for (let x = 0; x < WIDTH; x++) {
    px[x] = privateTable ? P.WOOD_PRIVATE : P.WOOD_LIGHT;
    px[WIDTH + x] = x % 12 === 9 ? P.WOOD_LIGHT : P.WOOD;
  }
  // The owner's seat: a warm notch on the table's edge.
  px[WIDTH + 4] = P.MARKER;
  px[WIDTH + 5] = P.MARKER;
  return px;
}

// ---------- the string lights ----------

export const BULB_COUNT = 8;
export const LIGHTS_H = 3;
const LOOP = 9;

/** String lights: a wire sagging between hooks, with a bulb at the bottom of each loop, in four warm colors. */
export function drawLights(lit: boolean[]): Uint8Array {
  const px = new Uint8Array(WIDTH * LIGHTS_H);
  for (let x = 0; x < WIDTH; x++) {
    const p = x % LOOP;
    px[(p <= 1 || p >= 7 ? 0 : 1) * WIDTH + x] = P.WIRE;
  }
  for (let i = 0; i < BULB_COUNT; i++) {
    const x = i * LOOP + 4;
    px[2 * WIDTH + x] = lit[i] ? P.BULBS[i % 4] : P.BULBS_DIM[i % 4];
  }
  return px;
}

// ---------- mugs ----------

export const MUG_W = 4;
export const MUG_H = 8;

const STEAM_WISPS: [number, number, number][][] = [
  [
    [1, 2, P.STEAM],
    [2, 1, P.STEAM_FAINT],
    [1, 0, P.STEAM_FAINT],
  ],
  [
    [2, 2, P.STEAM],
    [1, 1, P.STEAM_FAINT],
    [2, 0, P.STEAM_FAINT],
  ],
  [
    [1, 2, P.STEAM],
    [1, 1, P.STEAM],
    [2, 0, P.STEAM_FAINT],
  ],
];

/**
 * A mug: its coffee level (0..3), a steam frame (0..2, or -1 for none), lifted for a nod or a clink, and the
 * sparkle of a clink or a top-up (0 for none).
 */
export function drawMug(coffee: number, steam: number, raised: boolean, sparkle: number): Uint8Array {
  const px = new Uint8Array(MUG_W * MUG_H);
  const top = raised ? 3 : 5;
  for (let r = 0; r < 3; r++) {
    const y = top + r;
    px[y * MUG_W] = P.MUG;
    px[y * MUG_W + 2] = P.MUG;
    px[y * MUG_W + 1] = r >= 3 - coffee ? P.COFFEE : P.MUG_EMPTY;
  }
  px[(top + 1) * MUG_W + 3] = P.MUG;
  if (steam >= 0) {
    for (const [x, dy, c] of STEAM_WISPS[steam]) {
      const y = top - 3 + dy;
      if (y >= 0) {
        px[y * MUG_W + x] = c;
      }
    }
  }
  if (sparkle > 0) {
    px[0 * MUG_W + (sparkle === 1 ? 0 : 3)] = P.SPARKLE;
    px[1 * MUG_W + (sparkle === 1 ? 3 : 0)] = P.SPARKLE;
  }
  return px;
}

// ---------- labels and markers ----------

// A 3x5 pixel font for just these characters (M and m are 5 wide, the space is 1). The bar's text elements in its
// tiny font came out too faint over the scene, and pixels are exact at 72x16.
const GLYPHS: Record<string, string[]> = {
  D: ["XX.", "X.X", "X.X", "X.X", "XX."],
  E: ["XXX", "X..", "XX.", "X..", "XXX"],
  H: ["X.X", "X.X", "XXX", "X.X", "X.X"],
  K: ["X.X", "X.X", "XX.", "X.X", "X.X"],
  L: ["X..", "X..", "X..", "X..", "XXX"],
  M: ["X...X", "XX.XX", "X.X.X", "X...X", "X...X"],
  N: ["XX.", "X.X", "X.X", "X.X", "X.X"],
  O: [".X.", "X.X", "X.X", "X.X", ".X."],
  P: ["XX.", "X.X", "XX.", "X..", "X.."],
  U: ["X.X", "X.X", "X.X", "X.X", "XXX"],
  "?": ["XX.", "..X", ".X.", "...", ".X."],
  " ": [".", ".", ".", ".", "."],
  "0": ["XXX", "X.X", "X.X", "X.X", "XXX"],
  "1": [".X.", "XX.", ".X.", ".X.", "XXX"],
  "2": ["XXX", "..X", "XXX", "X..", "XXX"],
  "3": ["XXX", "..X", ".XX", "..X", "XXX"],
  "4": ["X.X", "X.X", "XXX", "..X", "..X"],
  "5": ["XXX", "X..", "XXX", "..X", "XXX"],
  "6": ["XXX", "X..", "XXX", "X.X", "XXX"],
  "7": ["XXX", "..X", ".X.", ".X.", ".X."],
  "8": ["XXX", "X.X", "XXX", "X.X", "XXX"],
  "9": ["XXX", "X.X", "XXX", "..X", "XXX"],
  m: [".....", "XXXX.", "X.X.X", "X.X.X", "X.X.X"],
  s: ["...", ".XX", "XX.", "..X", "XX."],
};

/** Width in pixels of a label: one pixel of margin around the glyphs, one between them. */
export function labelWidth(text: string): number {
  let w = 1;
  for (const ch of text) {
    w += (GLYPHS[ch] ?? GLYPHS["0"])[0].length + 1;
  }
  return w;
}

export const LABEL_W = 19;
export const LABEL_H = 7;

// A tiny padlock for "your usual table", top right, over the lights.
const LOCK = [".X.", "X.X", "XXX", "XXX"];
export const LOCK_W = 3;
export const LOCK_H = 4;

export function drawLock(): Uint8Array {
  const px = new Uint8Array(LOCK_W * LOCK_H);
  for (let r = 0; r < LOCK_H; r++) {
    for (let c = 0; c < LOCK_W; c++) {
      if (LOCK[r][c] === "X") {
        px[r * LOCK_W + c] = P.MARKER;
      }
    }
  }
  return px;
}

/** A bright line under a seat being chosen (to nudge). */
export const PICK_W = 8;

export function drawPick(): Uint8Array {
  return new Uint8Array(PICK_W).fill(P.SPARKLE);
}

/** A small label in the pixel font: DEMO, and the corner label (minutes, a countdown, MENU). */
export function drawLabel(text: string): Uint8Array {
  const w = labelWidth(text);
  const px = new Uint8Array(w * LABEL_H).fill(P.ESPRESSO);
  let x = 1;
  for (const ch of text) {
    const g = GLYPHS[ch] ?? GLYPHS["0"];
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < g[r].length; c++) {
        if (g[r][c] === "X") {
          px[(r + 1) * w + x + c] = P.MARKER;
        }
      }
    }
    x += g[0].length + 1;
  }
  return px;
}

/** Covers the whole display (dark), behind a table code. */
export function drawCover(): Uint8Array {
  return new Uint8Array(WIDTH * HEIGHT).fill(P.ESPRESSO);
}

// ---------- the café cat ----------

// The café's own cat, asleep and looking up. C cream, S its dark ears and tail, E an eye.
const CAT_SLEEP = ["S.S...", "CCC...", "CCCCCC", "CCCCCS"];
const CAT_AWAKE = ["S.S..S", "ECE..S", "CCCCCS", "CCCCC."];

export const CAT_W = 6;
export const CAT_H = 4;

export function drawCat(awake: boolean): Uint8Array {
  const art = awake ? CAT_AWAKE : CAT_SLEEP;
  const px = new Uint8Array(CAT_W * CAT_H);
  art.forEach((row, r) => {
    for (let c = 0; c < CAT_W; c++) {
      const ch = row[c];
      px[r * CAT_W + c] = ch === "C" ? P.CAFE_CAT : ch === "S" ? P.CAFE_CAT_SHADE : ch === "E" ? P.CAT_EYE : P.NONE;
    }
  });
  return px;
}

// ---------- pastries ----------

// Donut (pink icing), cookie (with a chip), croissant, each 2x2, side by side on a little cream plate on the table,
// in front of the person. The donut comes first: pink reads over every coat.
const PASTRY_ART: [string[], Record<string, number>][] = [
  [["II", "DD"], { I: P.ICING, D: P.DOUGH }],
  [["KK", "Kk"], { K: P.COOKIE, k: P.CHIP }],
  [[".C", "CD"], { C: P.CROISSANT, D: P.CROISSANT_DARK }],
];
export const PASTRIES_SHOWN = 3;
export const PLATE_W = 6;
export const PLATE_H = 3;

export function drawPastries(n: number): Uint8Array {
  const px = new Uint8Array(PLATE_W * PLATE_H);
  const shown = Math.min(n, PASTRIES_SHOWN);
  for (let i = 0; i < shown; i++) {
    const [art, ink] = PASTRY_ART[i];
    art.forEach((row, r) => {
      for (let c = 0; c < 2; c++) {
        px[r * PLATE_W + i * 2 + c] = ink[row[c]] ?? P.NONE;
      }
    });
  }
  for (let x = 0; x < PLATE_W; x++) {
    px[2 * PLATE_W + x] = P.MUG;
  }
  return px;
}
