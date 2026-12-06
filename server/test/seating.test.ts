// Which public table a bar is seated at: with the people who are here now, and never more than six present.
import { describe, expect, test } from "vitest";
import { runRetention, sweepPresence } from "../src/cafe.ts";
import { DAY, createTable, register, setup, sync, tableOf, tick } from "./helpers.ts";
import type { Seat } from "./helpers.ts";

describe("table assignment", () => {
  test("a newcomer joins the people who are here now; with nobody here, the table in the closest timezone", async () => {
    const ctx = setup();
    // Six in Berlin fill a table, so a seventh in Tokyo gets another one.
    const berlin: Seat[] = [];
    for (let i = 0; i < 6; i++) {
      const s = await register(ctx, "10.4.0." + i);
      await sync(ctx, s, { tz: 60 });
      berlin.push(s);
    }
    const tokyo = await register(ctx, "10.4.1.1");
    await sync(ctx, tokyo, { tz: 540 });
    expect(tableOf(ctx, tokyo)).not.toBe(tableOf(ctx, berlin[0]));
    // Three Berliners move to a private table, so Berlin's table has room again. Then everyone goes quiet.
    const code = await createTable(ctx, berlin[5]);
    tick(ctx);
    for (const s of berlin.slice(3)) {
      await sync(ctx, s, { tz: 60, code });
    }
    tick(ctx, 60000);
    sweepPresence(ctx.db, ctx.clock.now, 35000);
    // Nobody is here: the closest timezone decides.
    const london = await register(ctx, "10.4.2.1");
    await sync(ctx, london, { tz: 0 });
    expect(tableOf(ctx, london)).toBe(tableOf(ctx, berlin[0]));
    tick(ctx, 60000);
    sweepPresence(ctx.db, ctx.clock.now, 35000);
    const perth = await register(ctx, "10.4.2.2");
    await sync(ctx, perth, { tz: 480 });
    expect(tableOf(ctx, perth)).toBe(tableOf(ctx, tokyo));
    // Now someone is here (Perth, at Tokyo's table): people count for more than the timezone.
    const paris = await register(ctx, "10.4.2.3");
    await sync(ctx, paris, { tz: 60 });
    expect(tableOf(ctx, paris)).toBe(tableOf(ctx, tokyo));
  });

  test("a table whose people are away still has room for a newcomer", async () => {
    const ctx = setup();
    // An old table in Berlin whose people are all away.
    const away = await register(ctx);
    await sync(ctx, away, { tz: 60 });
    tick(ctx, 60000);
    sweepPresence(ctx.db, ctx.clock.now, 35000);
    // Then someone in Tokyo is at a table right now... but they share the first table (it has room).
    const here = await register(ctx);
    await sync(ctx, here, { tz: 540 });
    expect(tableOf(ctx, here)).toBe(tableOf(ctx, away));
    const third = await register(ctx);
    await sync(ctx, third, { tz: -300 });
    expect(tableOf(ctx, third)).toBe(tableOf(ctx, here));
  });

  test("a seventh person gets a new table; seats are sticky across days", async () => {
    const ctx = setup();
    const seats: Seat[] = [];
    for (let i = 0; i < 7; i++) {
      const s = await register(ctx, "10.4.0." + i);
      await sync(ctx, s, { ip: "10.4.0." + i });
      seats.push(s);
    }
    expect(tableOf(ctx, seats[6])).not.toBe(tableOf(ctx, seats[0]));
    const before = tableOf(ctx, seats[3]);
    tick(ctx, 2 * DAY);
    sweepPresence(ctx.db, ctx.clock.now, 35000);
    runRetention(ctx.db, ctx.clock.now);
    await sync(ctx, seats[3], { ip: "10.4.0.3" });
    expect(tableOf(ctx, seats[3])).toBe(before);
  });

  test("a table never has more than six people present, even when its regulars all come back", async () => {
    const ctx = setup();
    const regulars: Seat[] = [];
    for (let i = 0; i < 6; i++) {
      const s = await register(ctx, "10.5.0." + i);
      await sync(ctx, s);
      regulars.push(s);
    }
    const table = tableOf(ctx, regulars[0]);
    // Three days away: they no longer count toward the table's room.
    tick(ctx, 3 * DAY);
    sweepPresence(ctx.db, ctx.clock.now, 35000);
    await sync(ctx, regulars[0]);
    for (let i = 0; i < 5; i++) {
      const s = await register(ctx, "10.5.1." + i);
      await sync(ctx, s);
      expect(tableOf(ctx, s)).toBe(table);
    }
    // The other five regulars return to a table where six people already sit.
    for (let i = 1; i < 6; i++) {
      await sync(ctx, regulars[i]);
    }
    const present = ctx.db
      .prepare("SELECT m.table_id AS t, COUNT(*) AS n FROM table_members m JOIN seats s ON s.id = m.seat_id WHERE s.present = 1 GROUP BY m.table_id")
      .all() as { t: string; n: number }[];
    expect(Math.max(...present.map((p) => p.n))).toBeLessThanOrEqual(6);
    expect(present.reduce((sum, p) => sum + p.n, 0)).toBe(11);
  });
});

describe("a small crowd meets", () => {
  test("regulars who are away do not keep a newcomer from the people who are here", async () => {
    const ctx = setup();
    const me = await register(ctx);
    await sync(ctx, me);
    // Five people sat with me earlier and left.
    for (let i = 0; i < 5; i++) {
      const s = await register(ctx, "10.6.0." + i);
      await sync(ctx, s, { ip: "10.6.0." + i });
    }
    tick(ctx, 3 * DAY);
    await sync(ctx, me);
    sweepPresence(ctx.db, ctx.clock.now, 35000);
    tick(ctx);
    await sync(ctx, me);
    // A newcomer arrives: my table has six regulars, but only I am here, and their last visit was 3 days ago.
    const newcomer = await register(ctx, "10.6.1.1");
    await sync(ctx, newcomer, { ip: "10.6.1.1" });
    expect(tableOf(ctx, newcomer)).toBe(tableOf(ctx, me));
  });

  test("someone arriving at an empty table joins the people who are here; with their regulars there, they stay", async () => {
    const ctx = setup();
    // a and b are regulars of one table; c sits alone at another (the first was full when c came).
    const seats: Seat[] = [];
    for (let i = 0; i < 7; i++) {
      const s = await register(ctx, "10.7.0." + i);
      await sync(ctx, s, { ip: "10.7.0." + i });
      seats.push(s);
    }
    const [a, b] = seats;
    const c = seats[6];
    const tableA = tableOf(ctx, a);
    expect(tableOf(ctx, c)).not.toBe(tableA);
    // Next day: c comes back first, alone; then a arrives while nobody of a's table is here: a joins c.
    tick(ctx, DAY);
    sweepPresence(ctx.db, ctx.clock.now, 35000);
    await sync(ctx, c, { ip: "10.7.0.6" });
    tick(ctx, 1000);
    await sync(ctx, a, { ip: "10.7.0.0" });
    expect(tableOf(ctx, a)).toBe(tableOf(ctx, c));
    // b arrives: a regular of theirs (a) is present at c's table now; b's own table is empty, so b joins them too.
    tick(ctx, 1000);
    await sync(ctx, b, { ip: "10.7.0.1" });
    expect(tableOf(ctx, b)).toBe(tableOf(ctx, c));
    // A stays put on later syncs (already present).
    tick(ctx);
    await sync(ctx, a, { ip: "10.7.0.0" });
    expect(tableOf(ctx, a)).toBe(tableOf(ctx, c));
  });
});
