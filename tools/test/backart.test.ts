// The back screen's cup: the owner's focus timer as coffee that drains.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CUP_ROWS, cupFill, cupLayer } from "../../bar-app/src/core/backart.ts";
import { toXpm } from "../../bar-app/src/core/xpm.ts";

test("the back screen's cup drains with the timer and is drawn in grays only", () => {
  assert.equal(cupFill(1), CUP_ROWS);
  assert.equal(cupFill(0.5), 5);
  assert.equal(cupFill(0), 0);
  const l = cupLayer(true, 4, 1, 126, 6);
  assert.equal(l.display, "back");
  const xpm = toXpm(l.w, l.h, l.draw());
  for (const line of xpm.split("\n").filter((x) => / c #/.test(x))) {
    const hex = line.split(" c #")[1];
    assert.ok(hex.slice(0, 2) === hex.slice(2, 4) && hex.slice(2, 4) === hex.slice(4, 6), "gray: " + hex);
  }
  assert.ok(cupLayer(true, 0, 1, 0, 0).key.endsWith("|-1"), "an empty cup does not steam");
  assert.equal(cupLayer(false, 4, 1, 0, 0).key, "hidden");
});
