// POST /v1/sync, the call a bar makes every 10 s: what it accepts, what it stores, and what the others at the table get back.
import { describe, expect, test } from "vitest";
import { PAGE_SIZE, sweepPresence } from "../src/cafe.ts";
import { T0, createTable, register, setup, sync, tableOf, tick } from "./helpers.ts";

describe("validation", () => {
  test("unknown fields, wrong types and oversized uploads are refused", async () => {
    const ctx = setup();
    const s = await register(ctx);
    const bad = [
      { c: 0, z: 0, k: "", e: [], extra: 1 },
      { c: 0, z: 0, k: "", e: [{ y: "fidget", t: T0, d: { name: "x" } }] },
      { c: 0, z: 0, k: "", e: [{ y: "dance", t: T0 }] },
      { c: "0", z: 0, k: "", e: [] },
      { c: 0, z: 0, k: "", e: Array.from({ length: 51 }, () => ({ y: "fidget", t: T0 })) },
    ];
    for (const payload of bad) {
      const r = await ctx.app.inject({ method: "POST", url: "/v1/sync", headers: { authorization: s.auth }, payload });
      expect(r.statusCode, JSON.stringify(payload).slice(0, 60)).toBe(400);
    }
    const big = await ctx.app.inject({
      method: "POST",
      url: "/v1/sync",
      headers: { authorization: s.auth, "content-type": "application/json" },
      payload: JSON.stringify({ c: 0, z: 0, k: "x".repeat(20000), e: [] }),
    });
    expect(big.statusCode).toBe(413);
  });

  test("syncing faster than every 4 s is refused with the time to wait", async () => {
    const ctx = setup();
    const s = await register(ctx);
    expect((await sync(ctx, s)).status).toBe(200);
    tick(ctx, 1000);
    const r = await sync(ctx, s);
    expect(r.status).toBe(429);
    expect((r.body as unknown as { retryMs: number }).retryMs).toBe(3000);
  });

  test("events far from the server's clock are thrown away", async () => {
    const ctx = setup();
    const a = await register(ctx);
    const b = await register(ctx);
    await sync(ctx, a);
    await sync(ctx, b);
    tick(ctx);
    await sync(ctx, a, { events: [{ y: "nod", t: T0 - 3600000 }, { y: "nod", t: ctx.clock.now }] });
    tick(ctx);
    const r = await sync(ctx, b);
    expect(r.body.e.filter((e) => e.y === "nod")).toHaveLength(1);
  });
});

describe("tables of one, two, three", () => {
  test("alone: only my seat, no events", async () => {
    const ctx = setup();
    const a = await register(ctx);
    const r = await sync(ctx, a);
    expect(r.body.tk).toBe("u");
    expect(r.body.seats.map((s) => s.s)).toEqual([a.id]);
    expect(r.body.e).toEqual([]);
  });

  test("two and three people meet at the same table and see each other arrive", async () => {
    const ctx = setup();
    const a = await register(ctx);
    const b = await register(ctx);
    const c = await register(ctx);
    await sync(ctx, a);
    tick(ctx);
    const rb = await sync(ctx, b);
    expect(tableOf(ctx, b)).toBe(tableOf(ctx, a));
    expect(rb.body.seats.map((s) => s.s).sort()).toEqual([a.id, b.id].sort());
    expect(rb.body.e.some((e) => e.s === a.id && e.y === "join")).toBe(true);
    tick(ctx);
    await sync(ctx, c);
    tick(ctx);
    const ra = await sync(ctx, a);
    expect(ra.body.e.filter((e) => e.y === "join").map((e) => e.s).sort()).toEqual([b.id, c.id].sort());
    expect(ra.body.seats).toHaveLength(3);
  });

  test("my own events are not sent back to me, other people's are, with their real times", async () => {
    const ctx = setup();
    const a = await register(ctx);
    const b = await register(ctx);
    await sync(ctx, a);
    await sync(ctx, b);
    tick(ctx);
    const t = ctx.clock.now;
    const ra = await sync(ctx, a, { events: [{ y: "fidget", t: t - 4000 }, { y: "nod", t: t - 1500 }] });
    expect(ra.body.e.filter((e) => e.s === a.id)).toEqual([]);
    tick(ctx);
    const rb = await sync(ctx, b);
    const mine = rb.body.e.filter((e) => e.s === a.id && e.y !== "join");
    expect(mine.map((e) => [e.y, e.t])).toEqual([
      ["fidget", t - 4000],
      ["nod", t - 1500],
    ]);
  });

  test("fidgets are capped at one per 2 s on the server too", async () => {
    const ctx = setup();
    const a = await register(ctx);
    const b = await register(ctx);
    await sync(ctx, a);
    await sync(ctx, b);
    tick(ctx);
    const t = ctx.clock.now;
    const burst = Array.from({ length: 10 }, (_, i) => ({ y: "fidget" as const, t: t - 4000 + i * 400 }));
    await sync(ctx, a, { events: burst });
    tick(ctx);
    const rb = await sync(ctx, b);
    expect(rb.body.e.filter((e) => e.y === "fidget").length).toBe(2);
  });

  test("a nudge reaches someone at my table, at most once per 30 minutes; never someone at another table", async () => {
    const ctx = setup();
    const a = await register(ctx);
    const b = await register(ctx);
    const far = await register(ctx);
    await sync(ctx, a, { code: "" });
    await sync(ctx, b);
    tick(ctx);
    const code = await createTable(ctx, far);
    await sync(ctx, far, { code });
    tick(ctx);
    const t = ctx.clock.now;
    await sync(ctx, a, { events: [{ y: "nudge", t, d: { to: b.id } }, { y: "nudge", t: t + 1, d: { to: b.id } }, { y: "nudge", t, d: { to: far.id } }] });
    tick(ctx);
    let nudges = (await sync(ctx, b)).body.e.filter((e) => e.y === "nudge");
    expect(nudges.map((e) => [e.s, e.d?.to])).toEqual([[a.id, b.id]]);
    ctx.clock.now += 31 * 60000;
    await sync(ctx, a, { events: [{ y: "nudge", t: ctx.clock.now, d: { to: b.id } }] });
    tick(ctx);
    nudges = (await sync(ctx, b)).body.e.filter((e) => e.y === "nudge");
    expect(nudges).toHaveLength(1);
  });

  test("start together: joining an open invite works; a started, own or unknown invite cannot be joined", async () => {
    const ctx = setup();
    const a = await register(ctx);
    const b = await register(ctx);
    const c = await register(ctx);
    for (const s of [a, b, c]) {
      await sync(ctx, s);
    }
    tick(ctx);
    const at = ctx.clock.now + 120000;
    await sync(ctx, a, { events: [{ y: "invite", t: ctx.clock.now, d: { at, dur: 3000 } }, { y: "invite", t: ctx.clock.now, d: { at: ctx.clock.now + 3600000, dur: 3000 } }] });
    tick(ctx);
    const invites = (await sync(ctx, b)).body.e.filter((e) => e.y === "invite");
    expect(invites).toHaveLength(1);
    const inv = invites[0].i;
    tick(ctx);
    await sync(ctx, b, { events: [{ y: "invite_join", t: ctx.clock.now, d: { inv } }, { y: "invite_join", t: ctx.clock.now, d: { inv: 999999 } }] });
    await sync(ctx, a, { events: [{ y: "invite_join", t: ctx.clock.now, d: { inv } }] });
    ctx.clock.now = at + 1000;
    await sync(ctx, c, { events: [{ y: "invite_join", t: ctx.clock.now, d: { inv } }] });
    const joins = ctx.db.prepare("SELECT seat_id, data FROM events WHERE type = 'invite_join'").all() as { seat_id: string; data: string }[];
    expect(joins.map((e) => [e.seat_id, JSON.parse(e.data).inv])).toEqual([[b.id, inv]]);
  });

  test("someone who hides their window's time of day shows a neutral window: no offset in the roster or the join", async () => {
    const ctx = setup();
    const a = await register(ctx);
    const b = await register(ctx);
    await sync(ctx, a);
    tick(ctx);
    await sync(ctx, b, { tz: 330, hideSky: true });
    tick(ctx);
    const r = await sync(ctx, a);
    expect(r.body.seats.find((s) => s.s === b.id)!.z).toBeNull();
    expect(r.body.seats.find((s) => s.s === a.id)!.z).toBe(-300);
    const join = r.body.e.find((e) => e.s === b.id && e.y === "join")!;
    expect(join.d).toBeUndefined();
    expect(JSON.stringify(r.body)).not.toContain("330");
  });

  test("the roster counts each person's finished sessions today, by their own clock: a pastry each", async () => {
    const ctx = setup();
    const a = await register(ctx);
    const b = await register(ctx);
    // T0 is 15:00 UTC, 10:00 in New York (-300): a's day began at 05:00 UTC.
    await sync(ctx, a, { tz: -300 });
    await sync(ctx, b);
    tick(ctx);
    const t = ctx.clock.now;
    await sync(ctx, a, {
      tz: -300,
      events: [
        { y: "timer_end", t: t - 4000, d: { done: true } },
        { y: "timer_end", t: t - 3000, d: { done: false } },
        { y: "timer_end", t: t - 2000, d: { done: true } },
      ],
    });
    // One from yesterday (New York time), stored directly: uploads that old are refused.
    ctx.db
      .prepare("INSERT INTO events (table_id, seat_id, type, t, received_at, data) VALUES (?, ?, 'timer_end', ?, ?, ?)")
      .run(tableOf(ctx, a), a.id, Date.UTC(2026, 11, 5, 4, 30), Date.UTC(2026, 11, 5, 4, 30), '{"done":true}');
    tick(ctx);
    const r = await sync(ctx, b);
    expect(r.body.seats.find((s) => s.s === a.id)!.p).toBe(2);
    expect(r.body.seats.find((s) => s.s === b.id)!.p).toBeUndefined();
  });

  test("a timer shows in the roster, and a refill too", async () => {
    const ctx = setup();
    const a = await register(ctx);
    const b = await register(ctx);
    await sync(ctx, a);
    await sync(ctx, b);
    tick(ctx);
    await sync(ctx, a, { events: [{ y: "timer_start", t: ctx.clock.now, d: { dur: 1500 } }] });
    tick(ctx);
    let seatA = (await sync(ctx, b)).body.seats.find((s) => s.s === a.id)!;
    expect(seatA).toMatchObject({ st: "f", td: 1500 });
    tick(ctx);
    await sync(ctx, a, { events: [{ y: "break_start", t: ctx.clock.now }] });
    tick(ctx);
    seatA = (await sync(ctx, b)).body.seats.find((s) => s.s === a.id)!;
    expect(seatA.st).toBe("b");
  });

  test("a bar that goes quiet leaves; the others see it walk out, and it stays as an echo", async () => {
    const ctx = setup();
    const a = await register(ctx);
    const b = await register(ctx);
    await sync(ctx, a);
    await sync(ctx, b);
    tick(ctx, 40000);
    await sync(ctx, b);
    sweepPresence(ctx.db, ctx.clock.now, 35000);
    tick(ctx);
    const r = await sync(ctx, b);
    expect(r.body.e.some((e) => e.s === a.id && e.y === "leave")).toBe(true);
    expect(r.body.seats.find((s) => s.s === a.id)!.st).toBe("g");
  });

  test("timezones are coarse: rounded to half hours", async () => {
    const ctx = setup();
    const a = await register(ctx);
    const r = await sync(ctx, a, { tz: 337 });
    expect(r.body.seats[0].z).toBe(330);
  });
});

describe("leaving, refills and arriving", () => {
  test("a goodbye right after a sync is taken at once, with its time; a second sync that soon is still refused", async () => {
    const ctx = setup();
    const a = await register(ctx);
    const b = await register(ctx, "10.0.0.2");
    await sync(ctx, a);
    await sync(ctx, b);
    tick(ctx, 1000);
    expect((await sync(ctx, a)).status).toBe(429);
    const left = ctx.clock.now;
    const bye = await sync(ctx, a, { events: [{ y: "timer_end", t: left - 10, d: { done: true } }, { y: "leave", t: left }] });
    expect(bye.status).toBe(200);
    expect((ctx.db.prepare("SELECT present FROM seats WHERE id = ?").get(a.id) as { present: number }).present).toBe(0);
    tick(ctx);
    const seen = (await sync(ctx, b)).body.e.filter((e) => e.s === a.id);
    expect(seen.map((e) => e.y)).toEqual(["timer_end", "leave"]);
    expect(seen[1].t).toBe(left);
  });

  test("away on a refill stays away: a timer starting or ending does not bring anyone back", async () => {
    const ctx = setup();
    const a = await register(ctx);
    const b = await register(ctx, "10.0.0.2");
    await sync(ctx, a);
    const state = async () => {
      tick(ctx);
      return (await sync(ctx, b)).body.seats.find((s) => s.s === a.id)!.st;
    };
    tick(ctx);
    await sync(ctx, a, { events: [{ y: "break_start", t: ctx.clock.now }, { y: "timer_start", t: ctx.clock.now + 1, d: { dur: 1500 } }] });
    expect(await state()).toBe("b");
    tick(ctx);
    await sync(ctx, a, { events: [{ y: "timer_end", t: ctx.clock.now, d: { done: false } }] });
    expect(await state()).toBe("b");
    tick(ctx);
    await sync(ctx, a, { events: [{ y: "break_end", t: ctx.clock.now }] });
    expect(await state()).toBe("s");
  });

  test("what a bar did just before it arrived is shown after its arrival, so the others see it walk in first", async () => {
    const ctx = setup();
    const a = await register(ctx);
    const b = await register(ctx, "10.0.0.2");
    await sync(ctx, b);
    tick(ctx);
    // a's bar started a timer two seconds before its first sync got through.
    await sync(ctx, a, { events: [{ y: "timer_start", t: ctx.clock.now - 2000, d: { dur: 1500 } }] });
    const arrived = ctx.clock.now;
    tick(ctx);
    const seen = (await sync(ctx, b)).body.e.filter((e) => e.s === a.id);
    expect(seen.map((e) => e.y)).toEqual(["join", "timer_start"]);
    expect(seen[1].t).toBeGreaterThanOrEqual(seen[0].t);
    expect(seen[0].t).toBe(arrived);
  });
});

describe("paging", () => {
  test("at most 50 events per response, with more: true, then the rest", async () => {
    const ctx = setup();
    const a = await register(ctx);
    const b = await register(ctx);
    await sync(ctx, a);
    await sync(ctx, b);
    // 120 nods from a, uploaded over three syncs.
    for (let round = 0; round < 3; round++) {
      tick(ctx);
      const t = ctx.clock.now;
      await sync(ctx, a, { events: Array.from({ length: 40 }, (_, i) => ({ y: "nod" as const, t: t - 4000 + i * 50 })) });
    }
    tick(ctx);
    let r = await sync(ctx, b);
    expect(r.body.e).toHaveLength(PAGE_SIZE);
    expect(r.body.more).toBe(true);
    // Small for the bar: well under 8 KiB.
    expect(Buffer.byteLength(r.raw)).toBeLessThan(8 * 1024);
    let total = r.body.e.filter((e) => e.y === "nod").length;
    while (r.body.more) {
      tick(ctx);
      r = await sync(ctx, b);
      total += r.body.e.filter((e) => e.y === "nod").length;
    }
    expect(total).toBe(120);
  });

  test("responses have a plain Content-Length, no compression, no chunking (the bar needs that: NOTES.md)", async () => {
    const ctx = setup();
    const a = await register(ctx);
    const r = await sync(ctx, a);
    expect(r.headers["content-length"]).toBe(String(Buffer.byteLength(r.raw)));
    expect(r.headers["content-encoding"]).toBeUndefined();
    expect(r.headers["transfer-encoding"]).toBeUndefined();
  });
});
