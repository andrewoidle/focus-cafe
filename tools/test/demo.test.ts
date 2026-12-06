// The demo: its script plays through the real scheduler and table model, shows the whole idea, and is always labeled.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEMO_CYCLE_MS, DEMO_DELAY_MS, DEMO_MINUTE_MS, DEMO_REGULAR, DEMO_SYNC_MS, DEMO_YOU, DEMO_CLINK_WINDOW_MS, DemoFeed, demoScene, demoTimezones, scriptLengthSec, scriptTypes } from "../../bar-app/src/core/demo.ts";
import { ReplayScheduler } from "../../bar-app/src/core/replay.ts";
import { TableModel } from "../../bar-app/src/core/table.ts";
import { layers, skyAt } from "../../bar-app/src/core/scene.ts";
import type { SeatView } from "../../bar-app/src/core/scene.ts";
import { S } from "./helpers.ts";

/** Runs the demo the way the app does (a sync every DEMO_SYNC_MS, a tick every 250 ms) and records what played. */
function playDemo(seconds: number) {
  const start = S;
  const feed = new DemoFeed(start, -300);
  const r = new ReplayScheduler({ delayMs: DEMO_DELAY_MS });
  r.updateClock(start, start);
  const table = new TableModel(DEMO_YOU, -300, start, DEMO_CLINK_WINDOW_MS, DEMO_MINUTE_MS);
  const anims = new Set<string>();
  const states = new Set<string>();
  let maxPresent = 0;
  let nextSync = start;
  const playedAt: { type: string; at: number; t: number }[] = [];
  for (let now = start; now <= start + seconds * 1000; now += 250) {
    if (now >= nextSync) {
      r.ingest(feed.sync(now));
      nextSync = now + DEMO_SYNC_MS;
    }
    for (const d of r.due(now)) {
      table.apply(d.event, now, !d.late);
      playedAt.push({ type: d.event.type, at: now, t: d.event.t });
    }
    table.tick(now);
    for (const id of table.seatIds()) {
      const m = table.member(id)!;
      states.add(m.state);
      if (m.anim !== null) {
        anims.add(m.anim.type);
      }
    }
    maxPresent = Math.max(maxPresent, table.othersPresent());
  }
  return { anims, states, maxPresent, playedAt, table, feed };
}

test("the demo shows the whole idea within about two minutes", () => {
  assert.ok(scriptLengthSec() <= 120);
  const { anims, states, maxPresent } = playDemo(DEMO_CYCLE_MS / 1000 + 15);
  assert.equal(maxPresent, 5, "a full table");
  for (const a of ["walk_in", "walk_out", "fidget", "nod", "clink", "stretch", "nudged", "topup"]) {
    assert.ok(anims.has(a), `demo plays ${a}`);
  }
  for (const s of ["sitting", "focusing", "on_break"]) {
    assert.ok(states.has(s), `demo shows someone ${s}`);
  }
  for (const ty of ["join", "leave", "timer_start", "timer_end", "break_start", "break_end", "fidget", "nod", "nudge", "invite", "invite_join"]) {
    assert.ok(scriptTypes().has(ty as never), `script has ${ty}`);
  }
});

test("the demo starts a timer together: the invite counts down to the moment both timers show", () => {
  // Script second x shows at x s into the demo (the feed starts one delay in the past).
  const { table } = playDemo(11);
  const inv = table.invite!;
  assert.ok(inv !== null, "the invite is open");
  assert.deepEqual(inv.joined, ["demo-amber-9"]);
  assert.ok(inv.startsAtMs - (S + 11000) > 8000, "a countdown of several (sped-up) minutes");
  // At most 10 minutes ahead, like a real invite (the server refuses more): in the demo, 10 s.
  assert.ok(inv.startsAtMs - (S + 10000) <= 10000);
  const { table: later } = playDemo(14);
  assert.deepEqual(later.invite!.joined, ["demo-amber-9", DEMO_YOU]);
  const { playedAt } = playDemo(40);
  const shown = playedAt.filter((p) => p.type === "timer_start").map((p) => p.at);
  assert.equal(shown.length, 3);
  assert.ok(Math.abs(shown[0] - inv.startsAtMs) <= 250, `timers show ${shown[0] - inv.startsAtMs} ms from the countdown's end`);
  assert.ok(Math.abs(shown[1] - inv.startsAtMs) <= 250);
});

test("the demo plays through the scheduler with its real gaps, and loops", () => {
  const { playedAt } = playDemo(DEMO_CYCLE_MS / 1000 * 2 + 20);
  for (const p of playedAt.filter((x) => x.t >= S)) {
    assert.ok(p.at - p.t >= DEMO_DELAY_MS && p.at - p.t < DEMO_DELAY_MS + 300, `played ${p.at - p.t} ms after it happened`);
  }
  // The fidget burst keeps its gaps: 22.0, 22.8, 23.4 s.
  const burst = playedAt.filter((p) => p.type === "fidget").slice(0, 3);
  assert.ok(Math.abs(burst[1].at - burst[0].at - 800) <= 250);
  assert.ok(Math.abs(burst[2].at - burst[1].at - 600) <= 250);
  assert.ok(playedAt.filter((p) => p.type === "join").length >= 10, "a second cycle starts");
});

test("the demo always has a night window and a morning window, whatever the time", () => {
  for (let h = 0; h < 24; h++) {
    const now = Date.UTC(2026, 11, 4, h, 17);
    const tz = demoTimezones(now);
    assert.equal(skyAt(now, tz["demo-cocoa-3"]), "night", `at ${h}:17 UTC`);
    assert.equal(skyAt(now, tz["demo-basil-8"]), "morning", `at ${h}:17 UTC`);
  }
});

test("the DEMO marker is on screen in every frame of demo mode, and the demo's regular wears a scarf", () => {
  const { table } = playDemo(30);
  for (let t = 0; t < 30000; t += 1000) {
    const scene = demoScene(table, S + t, -300);
    const label = layers(scene, S + t).find((l) => l.id === "label")!;
    assert.equal(label.key, "label|DEMO");
  }
  const scene = demoScene(table, S + 30000, -300);
  const regular = scene.seats[table.seatIndex(DEMO_REGULAR)] as SeatView;
  assert.equal(regular.scarf, true);
  assert.equal(scene.seats.filter((v) => v !== null && "scarf" in v && v.scarf === true).length, 1);
});
