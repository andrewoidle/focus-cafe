// The replay scheduler: other people's events play a fixed delay after they happened, in order, with their real gaps.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ReplayScheduler } from "../../bar-app/src/core/replay.ts";
import type { EventType, TableEvent } from "../../bar-app/src/core/events.ts";
import { S } from "./helpers.ts";

/** An event with a chosen id: the scheduler orders by time and recognizes duplicates by id. */
function ev(id: number, t: number, type: EventType = "fidget", seatId = "a"): TableEvent {
  return { id, seatId, type, t };
}

/** Steps the scheduler every 50 ms from `from` to `to` (local time) and records when each event played. */
function run(r: ReplayScheduler, from: number, to: number): { id: number; at: number; late: boolean }[] {
  const out: { id: number; at: number; late: boolean }[] = [];
  for (let now = from; now <= to; now += 50) {
    for (const d of r.due(now)) {
      out.push({ id: d.event.id, at: now, late: d.late });
    }
  }
  return out;
}

test("plays events a fixed delay after they happened, keeping their original gaps", () => {
  const r = new ReplayScheduler({ delayMs: 25000 });
  r.updateClock(S + 10000, S + 10000);
  // A burst of three fidgets, then one more 4 s later, all arriving in one sync.
  r.ingest([ev(1, S), ev(2, S + 700), ev(3, S + 1200), ev(4, S + 5200)]);
  const played = run(r, S + 10000, S + 40000);
  assert.deepEqual(
    played.map((p) => p.id),
    [1, 2, 3, 4],
  );
  assert.equal(played[0].at, S + 25000);
  assert.equal(played[1].at - played[0].at, 700);
  assert.equal(played[2].at - played[0].at, 1200);
  assert.equal(played[3].at - played[0].at, 5200);
});

test("orders events by time even when they arrive out of order, across syncs", () => {
  const r = new ReplayScheduler({ delayMs: 20000 });
  r.updateClock(S, S);
  r.ingest([ev(5, S + 3000), ev(2, S + 1000)]);
  r.ingest([ev(3, S + 2000)]);
  assert.deepEqual(
    run(r, S, S + 30000).map((p) => p.id),
    [2, 3, 5],
  );
});

test("corrects for clock skew: plays on the server's clock, not the bar's", () => {
  const r = new ReplayScheduler({ delayMs: 20000 });
  // The bar's clock is 90 s behind the server's.
  const localNow = S - 90000;
  r.updateClock(S, localNow);
  assert.equal(r.skewMs, 90000);
  r.ingest([ev(1, S - 5000)]);
  const played = run(r, localNow, localNow + 30000);
  assert.equal(played.length, 1);
  assert.equal(played[0].at, localNow + 15000);
  // Small jitter is smoothed, a real jump is taken at once.
  r.updateClock(S + 1000 + 400, localNow + 1000);
  assert.ok(r.skewMs > 90000 && r.skewMs < 90400);
  r.updateClock(S + 2000 + 60000, localNow + 2000);
  assert.equal(r.skewMs, 150000);
});

test("ignores duplicates", () => {
  const r = new ReplayScheduler({ delayMs: 10000 });
  r.updateClock(S, S);
  r.ingest([ev(1, S), ev(2, S + 100)]);
  r.ingest([ev(1, S), ev(2, S + 100), ev(3, S + 200)]);
  assert.deepEqual(
    run(r, S, S + 20000).map((p) => p.id),
    [1, 2, 3],
  );
  // Still ignored after they have played.
  r.ingest([ev(2, S + 100)]);
  assert.equal(r.pending, 0);
});

test("late events play at once, marked late (state only) when too late to animate", () => {
  const r = new ReplayScheduler({ delayMs: 25000, lateGraceMs: 15000 });
  r.updateClock(S + 60000, S + 60000);
  r.ingest([ev(1, S + 30000), ev(2, S + 5000)]);
  const played = run(r, S + 60000, S + 60000);
  assert.deepEqual(
    played.map((p) => [p.id, p.late]),
    [
      [2, true],
      [1, false],
    ],
  );
});

test("the buffer stays bounded, dropping twitches before state changes", () => {
  const r = new ReplayScheduler({ delayMs: 25000, maxBuffer: 10 });
  r.updateClock(S, S);
  const events: TableEvent[] = [];
  for (let i = 0; i < 40; i++) {
    events.push(ev(i + 1, S + i * 10, i % 10 === 0 ? "break_start" : "fidget"));
  }
  r.ingest(events);
  assert.equal(r.pending, 10);
  const played = run(r, S, S + 30000);
  const kept = played.map((p) => p.id);
  // All four state changes survive.
  for (const id of [1, 11, 21, 31]) {
    assert.ok(kept.includes(id), `state event ${id} kept`);
  }
});

test("when only state changes are left, the buffer drops the oldest", () => {
  const r = new ReplayScheduler({ delayMs: 25000, maxBuffer: 3 });
  r.updateClock(S, S);
  r.ingest([1, 2, 3, 4, 5].map((id) => ev(id, S + id * 10, "break_start")));
  assert.deepEqual(
    run(r, S, S + 30000).map((p) => p.id),
    [3, 4, 5],
  );
});

test("the duplicate memory is bounded: it remembers the last 256 ids, and an older duplicate would play again", () => {
  const r = new ReplayScheduler({ delayMs: 1 });
  r.updateClock(S, S);
  for (let i = 0; i < 2000; i++) {
    r.ingest([ev(i, S + i)]);
    r.due(S + i + 10);
  }
  assert.equal(r.pending, 0);
  r.ingest([ev(1999, S)]);
  assert.equal(r.pending, 0, "a recent id is still known");
  r.ingest([ev(0, S + 5000)]);
  assert.equal(r.pending, 1, "the first id was forgotten long ago");
});
