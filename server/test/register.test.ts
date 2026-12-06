// Getting a seat (POST /v1/register), proving it is yours on later calls, and the per-address limit behind a proxy.
import { describe, expect, test } from "vitest";
import { register, setup } from "./helpers.ts";

describe("auth", () => {
  test("register gives a 26-character seat ID and a secret", async () => {
    const ctx = setup();
    const s = await register(ctx);
    expect(s.id).toMatch(/^[a-z2-7]{26}$/);
  });

  test("sync without, or with a wrong, token is refused", async () => {
    const ctx = setup();
    const s = await register(ctx);
    for (const auth of [undefined, "Bearer nonsense", "Bearer " + s.id + ".wrong", "Bearer nobody.secret", s.auth.replace("Bearer ", "Basic ")]) {
      const r = await ctx.app.inject({
        method: "POST",
        url: "/v1/sync",
        headers: auth === undefined ? {} : { authorization: auth },
        payload: { c: 0, z: 0, k: "", e: [] },
      });
      expect(r.statusCode, String(auth)).toBe(401);
    }
  });

  test("register is rate-limited per network address", async () => {
    const ctx = setup({ RL_REGISTER_PER_HOUR_PER_IP: 3 });
    for (let i = 0; i < 3; i++) {
      await register(ctx, "10.9.9.9");
    }
    const r = await ctx.app.inject({ method: "POST", url: "/v1/register", payload: {}, remoteAddress: "10.9.9.9" });
    expect(r.statusCode).toBe(429);
    await register(ctx, "10.9.9.10");
  });

  test("an IPv6 caller cannot step around the limit by changing its address inside its own /64", async () => {
    const ctx = setup({ RL_REGISTER_PER_HOUR_PER_IP: 2 });
    const statuses: number[] = [];
    for (let i = 1; i <= 4; i++) {
      const r = await ctx.app.inject({ method: "POST", url: "/v1/register", payload: {}, remoteAddress: "2001:db8:1:2::" + i });
      statuses.push(r.statusCode);
    }
    expect(statuses).toEqual([200, 200, 429, 429]);
    await register(ctx, "2001:db8:1:3::1");
  });
});

describe("behind a proxy", () => {
  test("on Fly.io the last address is the app's own: two hops find the client", async () => {
    const ctx = setup({ TRUST_PROXY_HOPS: 2, RL_REGISTER_PER_HOUR_PER_IP: 2 });
    const register = (client: string, fake = "") =>
      ctx.app.inject({
        method: "POST",
        url: "/v1/register",
        payload: {},
        remoteAddress: "172.19.5.129",
        headers: { "x-forwarded-for": fake + client + ", 66.241.124.10" },
      });
    // Many different clients are not limited together...
    for (let i = 0; i < 6; i++) {
      expect((await register("198.51.100." + i)).statusCode).toBe(200);
    }
    // ...and one client is limited whatever it puts first.
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) {
      statuses.push((await register("203.0.113.7", "1.2.3." + i + ", ")).statusCode);
    }
    expect(statuses).toEqual([200, 200, 429, 429]);
  });

  test("a client cannot fake its address with X-Forwarded-For when one proxy hop is trusted", async () => {
    const ctx = setup({ TRUST_PROXY_HOPS: 1, RL_REGISTER_PER_HOUR_PER_IP: 2 });
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) {
      // The client puts a different fake address first each time; the proxy appends the real one.
      const r = await ctx.app.inject({
        method: "POST",
        url: "/v1/register",
        payload: {},
        remoteAddress: "10.0.0.250",
        headers: { "x-forwarded-for": "1.2.3." + i + ", 203.0.113.7" },
      });
      statuses.push(r.statusCode);
    }
    expect(statuses).toEqual([200, 200, 429, 429]);
  });
});
