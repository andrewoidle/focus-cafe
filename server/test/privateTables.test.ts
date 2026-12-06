// Private tables ("your usual table"): started with POST /v1/tables, joined only with the code, never by strangers.
import { describe, expect, test } from "vitest";
import { createTable, register, setup, sync, tableOf, tick } from "./helpers.ts";

describe("private tables", () => {
  test("a code is 8 unambiguous characters", async () => {
    const ctx = setup();
    const a = await register(ctx);
    const code = await createTable(ctx, a);
    expect(code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{8}$/);
  });

  test("friends with the code sit together; strangers never do", async () => {
    const ctx = setup();
    const a = await register(ctx);
    await sync(ctx, a);
    const code = await createTable(ctx, a);
    tick(ctx);
    const ra = await sync(ctx, a, { code });
    expect(ra.body.tk).toBe("p");
    const friend = await register(ctx);
    const rf = await sync(ctx, friend, { code: code.slice(0, 4) + "-" + code.slice(4).toLowerCase() });
    expect(rf.body.tk).toBe("p");
    expect(tableOf(ctx, friend)).toBe(tableOf(ctx, a));
    // Twenty strangers arrive while the private table has room and people present.
    for (let i = 0; i < 20; i++) {
      const s = await register(ctx, "10.1.0." + i);
      const r = await sync(ctx, s, { ip: "10.1.0." + i });
      expect(r.body.tk).toBe("u");
      expect(tableOf(ctx, s)).not.toBe(tableOf(ctx, a));
    }
    tick(ctx);
    const after = await sync(ctx, a, { code });
    expect(after.body.seats.map((s) => s.s).sort()).toEqual([a.id, friend.id].sort());
  });

  test("a private table holds six; the seventh is told it is full and sits at a public table", async () => {
    const ctx = setup();
    const owner = await register(ctx);
    const code = await createTable(ctx, owner);
    for (let i = 0; i < 5; i++) {
      const s = await register(ctx, "10.2.0." + i);
      expect((await sync(ctx, s, { code, ip: "10.2.0." + i })).body.tk).toBe("p");
    }
    const seventh = await register(ctx, "10.2.0.99");
    const r = await sync(ctx, seventh, { code, ip: "10.2.0.99" });
    expect(r.body.ke).toBe("full");
    expect(r.body.tk).toBe("u");
  });

  test("an empty code takes you back to a public table", async () => {
    const ctx = setup();
    const a = await register(ctx);
    const code = await createTable(ctx, a);
    await sync(ctx, a, { code });
    tick(ctx);
    const r = await sync(ctx, a, { code: "" });
    expect(r.body.tk).toBe("u");
  });

  test("guessing codes is rate-limited per seat", async () => {
    const ctx = setup();
    const a = await register(ctx);
    const owner = await register(ctx);
    const code = await createTable(ctx, owner);
    const answers: (string | undefined)[] = [];
    for (let i = 0; i < 7; i++) {
      answers.push((await sync(ctx, a, { code: "ABCDEFG" + "23456789"[i] })).body.ke);
      tick(ctx);
    }
    expect(answers.slice(0, 5)).toEqual(["invalid", "invalid", "invalid", "invalid", "invalid"]);
    expect(answers.slice(5)).toEqual(["limited", "limited"]);
    // Even the right code is refused while limited.
    expect((await sync(ctx, a, { code })).body.ke).toBe("limited");
    expect(tableOf(ctx, a)).not.toBe(tableOf(ctx, owner));
  });

  test("guessing codes is rate-limited per network address, across many seats", async () => {
    const ctx = setup({ RL_JOIN_PER_HOUR_PER_IP: 8 });
    let limited = 0;
    for (let i = 0; i < 12; i++) {
      const s = await register(ctx, "10.3.0." + i);
      const r = await sync(ctx, s, { code: "ZZZZZZZ" + "23456789"[i % 8], ip: "10.66.66.66" });
      if (r.body.ke === "limited") {
        limited++;
      }
    }
    expect(limited).toBe(4);
  });

  test("starting private tables is rate-limited per seat, and needs a seat", async () => {
    const ctx = setup();
    const a = await register(ctx);
    for (let i = 0; i < 3; i++) {
      await createTable(ctx, a);
    }
    const fourth = await ctx.app.inject({ method: "POST", url: "/v1/tables", headers: { authorization: a.auth }, payload: {} });
    expect(fourth.statusCode).toBe(429);
    const nobody = await ctx.app.inject({ method: "POST", url: "/v1/tables", payload: {} });
    expect(nobody.statusCode).toBe(401);
  });

  test("a wrong code is reported, and the bar sits at a public table", async () => {
    const ctx = setup();
    const a = await register(ctx);
    const r = await sync(ctx, a, { code: "NOPE2345" });
    expect(r.body.ke).toBe("invalid");
    expect(r.body.tk).toBe("u");
  });
});
