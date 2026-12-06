// XPM2 text, the format the bar draws bitmaps from.
import { test } from "node:test";
import assert from "node:assert/strict";
import { HIDDEN_XPM, toXpm } from "../../bar-app/src/core/xpm.ts";
import { COLORS } from "../../bar-app/src/core/palette.ts";
import { layers } from "../../bar-app/src/core/scene.ts";
import { CANVAS_H, SPRITE_W, makeSprite, poseCanvas } from "../../bar-app/src/core/sprites.ts";
import { SAMPLES, T0 } from "../samples.ts";

test("xpm output is valid for the bar: header, size, at most 32 colors, transparent index 0", () => {
  const s = makeSprite("xpm");
  const text = toXpm(SPRITE_W, CANVAS_H, poseCanvas(s, "rest"));
  const lines = text.split("\n");
  assert.equal(lines[0], "! XPM2");
  const [w, h, n, cpp] = lines[1].split(" ").map(Number);
  assert.deepEqual([w, h, cpp], [SPRITE_W, CANVAS_H, 1]);
  assert.ok(n <= 32);
  assert.equal(lines.length, 2 + n + h);
  assert.ok(lines.slice(2, 2 + n).some((l) => l.endsWith(" c none")));
  for (const row of lines.slice(2 + n)) {
    assert.equal(row.length, w);
  }
  const bg = layers(SAMPLES["full-table"].state, T0).find((l) => l.id === "bg")!;
  const bgText = toXpm(bg.w, bg.h, bg.draw());
  assert.ok(Number(bgText.split("\n")[1].split(" ")[2]) <= 32);
  assert.ok(HIDDEN_XPM.startsWith("! XPM2"));
  assert.ok(COLORS.length > 32);
});
