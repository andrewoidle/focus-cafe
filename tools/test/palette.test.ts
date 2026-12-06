// The colors: the Cafe brightness and Cafe colors settings change the room and leave the critters and the back screen alone.
import { test } from "node:test";
import assert from "node:assert/strict";
import { COLORS, GRAY_MID, SPRITE_BASE, THEME_NAMES, WALL, WOOD, WOOD_LIGHT, colorsAt, themeColors } from "../../bar-app/src/core/palette.ts";

test("brightness scales the front's colors and keeps the back's grays", () => {
  assert.equal(colorsAt("medium"), COLORS);
  const low = colorsAt("low");
  assert.equal(low[GRAY_MID], COLORS[GRAY_MID]);
  const v = (c: string) => parseInt(c.slice(1, 3), 16);
  assert.ok(v(low[WOOD]) < v(COLORS[WOOD]));
  assert.ok(v(colorsAt("high")[WOOD]) > v(COLORS[WOOD]));
  for (const c of colorsAt("high")) {
    assert.ok(c === "none" || c === "" || /^#[0-9A-F]{6}$/.test(c), c);
  }
});

test("each theme changes only the room, keeps the critters, and keeps the table lighter than the wall", () => {
  const lum = (c: string) => [1, 3, 5].reduce((a, k) => a + parseInt(c.slice(k, k + 2), 16), 0);
  const walls = new Set<string>();
  for (const theme of THEME_NAMES) {
    const c = themeColors(theme);
    assert.equal(c.length, COLORS.length, theme);
    for (let i = SPRITE_BASE; i < c.length; i++) {
      assert.equal(c[i], COLORS[i], `${theme}: coat ${i}`);
    }
    for (const hex of c) {
      assert.ok(hex === "none" || /^#[0-9A-F]{6}$/.test(hex), `${theme}: ${hex}`);
    }
    assert.ok(lum(c[WOOD_LIGHT]) > lum(c[WALL]) * 2, theme);
    assert.equal(colorsAt("low", theme)[GRAY_MID], COLORS[GRAY_MID]);
    walls.add(c[WALL]);
  }
  assert.equal(walls.size, THEME_NAMES.length);
  assert.equal(themeColors("bluehour"), COLORS);
});
