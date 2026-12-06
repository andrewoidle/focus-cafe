// What the server forgets, and when: events after 3 days, quiet members, seats and private tables later, and a
// ceiling on the events table.
import { describe, expect, test } from "vitest";
import { capEvents, runRetention, sweepPresence } from "../src/cafe.ts";
import { DAY, T0, createTable, register, setup, sync, tableOf, tick } from "./helpers.ts";
import type { Seat } from "./helpers.ts";

describe("retention", () => {
  test("old events, quiet members, old seats and unused private tables go", async () => {
    const ctx = setup();
    const a = await register(ctx);
    const b = await register(ctx);
    await sync(ctx, a);
    await sync(ctx, b, { events: [{ y: "nod", t: T0 }] });
    const code = await createTable(ctx, b);
    expect(code).toBeTruthy();
    const count = (sql: string) => (ctx.db.prepare(sql).get() as { n: number }).n;
    expect(count("SELECT COUNT(*) AS n FROM events")).toBeGreaterThan(0);

    tick(ctx, 4 * DAY);
    sweepPresence(ctx.db, ctx.clock.now, 35000);
    let report = runRetention(ctx.db, ctx.clock.now);
    expect(report.events).toBeGreaterThan(0);
    expect(count("SELECT COUNT(*) AS n FROM events WHERE received_at < " + (ctx.clock.now - 3 * DAY))).toBe(0);

    tick(ctx, 27 * DAY);
    report = runRetention(ctx.db, ctx.clock.now);
    expect(report.seats).toBe(2);
    expect(report.privateTables).toBe(1);
    expect(count("SELECT COUNT(*) AS n FROM seats")).toBe(0);
    expect(count("SELECT COUNT(*) AS n FROM tables")).toBe(0);
  });

  test("a lonely public table merges into one with company", async () => {
    const ctx = setup();
    const seats: Seat[] = [];
    for (let i = 0; i < 7; i++) {
      const s = await register(ctx, "10.5.0." + i);
      await sync(ctx, s, { ip: "10.5.0." + i });
      seats.push(s);
    }
    const lonelyTable = tableOf(ctx, seats[6]);
    // Two of the first table drift away for good.
    tick(ctx, 15 * DAY);
    for (const i of [0, 1, 2, 3, 6]) {
      tick(ctx, 1000);
      await sync(ctx, seats[i], { ip: "10.5.0." + i });
    }
    tick(ctx, 60000);
    sweepPresence(ctx.db, ctx.clock.now, 35000);
    const report = runRetention(ctx.db, ctx.clock.now);
    expect(report.members).toBe(2);
    expect(report.merged).toBe(1);
    expect(tableOf(ctx, seats[6])).not.toBe(lonelyTable);
    expect(tableOf(ctx, seats[6])).toBe(tableOf(ctx, seats[0]));
  });
});

describe("limits that hold whatever anyone uploads", () => {
  test("the events table has a ceiling: the oldest rows go first", async () => {
    const ctx = setup();
    const a = await register(ctx);
    await sync(ctx, a);
    for (let i = 0; i < 30; i++) {
      ctx.db.prepare("INSERT INTO events (table_id, seat_id, type, t, received_at, data) VALUES (?, ?, 'nod', ?, ?, NULL)").run(tableOf(ctx, a), a.id, T0 + i, T0 + i);
    }
    const before = (ctx.db.prepare("SELECT MAX(id) AS id FROM events").get() as { id: number }).id;
    expect(capEvents(ctx.db, 10)).toBeGreaterThan(0);
    const left = ctx.db.prepare("SELECT MIN(id) AS lo, MAX(id) AS hi, COUNT(*) AS n FROM events").get() as { lo: number; hi: number; n: number };
    expect(left).toEqual({ lo: before - 9, hi: before, n: 10 });
    expect(capEvents(ctx.db, 10)).toBe(0);
  });

  test("retention keeps what is still young: a 2-day-old event, a seat seen 29 days ago, someone present", async () => {
    const ctx = setup();
    const a = await register(ctx);
    const b = await register(ctx, "10.0.0.2");
    await sync(ctx, a, { events: [{ y: "nod", t: T0 }] });
    await sync(ctx, b);
    tick(ctx, 2 * DAY);
    await sync(ctx, b);
    runRetention(ctx.db, ctx.clock.now);
    expect((ctx.db.prepare("SELECT COUNT(*) AS n FROM events WHERE type = 'nod'").get() as { n: number }).n).toBe(1);
    sweepPresence(ctx.db, ctx.clock.now + 60000, 35000);
    tick(ctx, 27 * DAY);
    runRetention(ctx.db, ctx.clock.now);
    expect((ctx.db.prepare("SELECT COUNT(*) AS n FROM seats").get() as { n: number }).n).toBe(2);
    // A seat that retention removed is told so: its next sync is unauthorized, and the bar registers again.
    tick(ctx, 5 * DAY);
    runRetention(ctx.db, ctx.clock.now);
    expect((await sync(ctx, a)).status).toBe(401);
  });
});
