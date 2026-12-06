// Line art for the back screen: a small steaming cup. Its coffee is the owner's focus timer,
// draining as the session goes on, so the time left reads at a glance without a ticking counter.
import * as P from "./palette.ts";
import type { Layer } from "./scene.ts";

export const CUP_W = 18;
export const CUP_H = 22;
/** Rows of coffee in a full cup. */
export const CUP_ROWS = 9;

function drawCup(fill: number, steam: number): Uint8Array {
  const px = new Uint8Array(CUP_W * CUP_H);
  const put = (x: number, y: number, c: number) => {
    px[y * CUP_W + x] = c;
  };
  // Steam: two wisps that sway, only while there is coffee to steam.
  if (steam >= 0) {
    for (let y = 0; y < 7; y++) {
      const sway = (y + steam) % 4 < 2 ? 0 : 1;
      put(5 + sway, y, y < 3 ? P.GRAY_FAINT : P.GRAY_DIM);
      if (y > 1) {
        put(10 - sway, y, y < 4 ? P.GRAY_FAINT : P.GRAY_DIM);
      }
    }
  }
  // The cup: an outline, the coffee filling it from the bottom.
  for (let x = 2; x <= 13; x++) {
    put(x, 8, P.GRAY_MID);
    put(x, 19, P.GRAY_MID);
  }
  for (let y = 8; y <= 19; y++) {
    put(2, y, P.GRAY_MID);
    put(13, y, P.GRAY_MID);
  }
  for (let r = 0; r < fill; r++) {
    for (let x = 3; x <= 12; x++) {
      put(x, 18 - r, P.GRAY_DIM);
    }
  }
  // The handle.
  for (let y = 10; y <= 15; y++) {
    put(16, y, P.GRAY_MID);
  }
  put(14, 10, P.GRAY_MID);
  put(15, 10, P.GRAY_MID);
  put(14, 15, P.GRAY_MID);
  put(15, 15, P.GRAY_MID);
  // The saucer.
  for (let x = 0; x < CUP_W; x++) {
    put(x, 20, P.GRAY_MID);
  }
  for (let x = 2; x < CUP_W - 2; x++) {
    put(x, 21, P.GRAY_FAINT);
  }
  return px;
}

/** Rows of coffee for a share of the session left (1: full). */
export function cupFill(left: number): number {
  return Math.max(0, Math.min(CUP_ROWS, Math.ceil(left * CUP_ROWS)));
}

/** The cup as a back-screen layer; `show` false hides it (menus, help). */
export function cupLayer(show: boolean, fill: number, steam: number, x: number, y: number): Layer {
  if (!show) {
    return { id: "cup", display: "back", x: 0, y: 0, z: 1, w: 1, h: 1, key: "hidden", draw: () => new Uint8Array(1) };
  }
  return {
    id: "cup",
    display: "back",
    x,
    y,
    z: 1,
    w: CUP_W,
    h: CUP_H,
    key: "cup|" + fill + "|" + (fill > 0 ? steam : -1),
    draw: () => drawCup(fill, fill > 0 ? steam : -1),
  };
}
