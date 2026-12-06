// The critters: one animal and coat per seat ID, their poses, their animations and the regulars' scarf.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ANIM_MS, CANVAS_H, KINDS, SPRITE_W, frameAt, makeSprite, poseCanvas } from "../../bar-app/src/core/sprites.ts";
import { COLORS, SCARF } from "../../bar-app/src/core/palette.ts";
import { S } from "./helpers.ts";

test("sprites are deterministic: the same seat is always the same animal in the same coat", () => {
  const a1 = makeSprite("seat-a");
  const a2 = makeSprite("seat-a");
  assert.deepEqual(a1.pixels, a2.pixels);
  assert.equal(a1.kind, a2.kind);
  assert.equal(a1.body, a2.body);
  assert.equal(a1.breathMs, a2.breathMs);
});

test("seats spread over all six animals and their coats", () => {
  const kinds = new Set<string>();
  const looks = new Set<string>();
  for (let i = 0; i < 60; i++) {
    const s = makeSprite("seat-" + i);
    kinds.add(s.kind);
    looks.add(s.kind + "|" + s.body);
  }
  assert.deepEqual([...kinds].sort(), ["bear", "bunny", "cat", "chick", "fox", "frog"]);
  assert.ok(looks.size >= 15, `only ${looks.size} looks of 18`);
});

test("critters are symmetric, have two eyes, and use few colors", () => {
  for (let i = 0; i < 30; i++) {
    const s = makeSprite("mirror-" + i);
    const colors = new Set<number>();
    let eyes = 0;
    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < SPRITE_W; c++) {
        const v = s.pixels[r * SPRITE_W + c];
        assert.equal(v, s.pixels[r * SPRITE_W + (SPRITE_W - 1 - c)], `${s.kind} row ${r} col ${c}`);
        colors.add(v);
        if (r === s.eyeRow && v === 20) {
          eyes++;
        }
      }
    }
    assert.equal(eyes, 2, s.kind);
    assert.ok(colors.size <= 7, s.kind);
  }
});

test("breathing alternates rest and inhale, each seat on its own period", () => {
  const s = makeSprite("breather");
  const poses = new Set<string>();
  for (let t = 0; t < s.breathMs; t += 100) {
    poses.add(frameAt(s, S + t, null, false).pose);
  }
  assert.deepEqual([...poses].sort(), ["inhale", "rest"]);
  assert.ok(s.breathMs >= 2600 && s.breathMs <= 3400);
});

test("one-shot animations end and give back the breathing loop", () => {
  const s = makeSprite("anim");
  for (const type of Object.keys(ANIM_MS) as (keyof typeof ANIM_MS)[]) {
    const anim = { type, startMs: S };
    const after = frameAt(s, S + ANIM_MS[type] + 1, anim, false);
    assert.equal(after.dx, 0, type);
    assert.equal(after.dy, 0, type);
    assert.equal(after.hidden, false, type);
    assert.equal(after.mugRaised, false, type);
  }
  assert.equal(frameAt(s, S + 100, { type: "fidget", startMs: S }, false).dx, -1);
  assert.equal(frameAt(s, S + 1000, { type: "nod", startMs: S }, false).mugRaised, true);
  assert.equal(frameAt(s, S + 1590, { type: "walk_out", startMs: S }, false).hidden, true);
});

test("a nudge is a soft pulse: the critter perks up and settles again", () => {
  const s = makeSprite("me");
  const poses = new Set([0, 500, 1000].map((dt) => frameAt(s, S + dt, { type: "nudged", startMs: S }, false).pose));
  assert.ok(poses.has("perk") && poses.has("rest"));
});

test("every kind wears the scarf under its face; echoes never do", () => {
  assert.ok(COLORS[SCARF].startsWith("#"));
  const seen = new Set<string>();
  for (let i = 0; seen.size < KINDS.length && i < 500; i++) {
    const s = makeSprite("seat-" + i);
    if (seen.has(s.kind)) {
      continue;
    }
    seen.add(s.kind);
    for (const pose of ["rest", "inhale", "raise", "sleepy", "stretch"] as const) {
      const plain = poseCanvas(s, pose);
      const scarf = poseCanvas(s, pose, true);
      const changed: number[] = [];
      for (let p = 0; p < SPRITE_W * CANVAS_H; p++) {
        if (plain[p] !== scarf[p]) {
          changed.push(Math.floor(p / SPRITE_W));
        }
      }
      assert.ok(scarf.includes(SCARF), s.kind + " " + pose);
      assert.ok(changed.every((r) => r > s.eyeRow + 1), s.kind + " " + pose + ": the scarf stays off the face");
    }
    assert.deepEqual(poseCanvas(s, "echo", true), poseCanvas(s, "echo"));
  }
  assert.equal(seen.size, KINDS.length);
});
