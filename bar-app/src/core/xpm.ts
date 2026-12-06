// XPM2 text for the bar's xpmbitmap element, from a palette-indexed image.
import { COLORS } from "./palette.ts";

const KEYS = "abcdefghijklmnopqrstuvwxyzABCDEF";

/**
 * Encodes an indexed image as XPM2 text for the bar's xpmbitmap element. Lists only the colors used (at most 32);
 * index 0 becomes "none", so it shows what is underneath.
 */
export function toXpm(width: number, height: number, pixels: Uint8Array, colors: string[] = COLORS): string {
  const slot = new Int8Array(COLORS.length).fill(-1);
  const used: number[] = [];
  for (let i = 0; i < pixels.length; i++) {
    const c = pixels[i];
    if (slot[c] < 0) {
      if (used.length === KEYS.length) {
        throw new Error("xpm: more than 32 colors");
      }
      slot[c] = used.length;
      used.push(c);
    }
  }
  const lines: string[] = ["! XPM2", width + " " + height + " " + used.length + " 1"];
  for (let i = 0; i < used.length; i++) {
    lines.push(KEYS[i] + " c " + colors[used[i]]);
  }
  const row: string[] = new Array(width);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      row[x] = KEYS[slot[pixels[y * width + x]]];
    }
    lines.push(row.join(""));
  }
  return lines.join("\n");
}

/** A 1x1 transparent bitmap: how a layer is hidden without a separate delete request. */
export const HIDDEN_XPM = "! XPM2\n1 1 1 1\na c none\na";
