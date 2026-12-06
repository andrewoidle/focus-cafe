// GET /health and GET /privacy: the two pages that need no seat.
import { describe, expect, test } from "vitest";
import { setup } from "./helpers.ts";

describe("health and privacy", () => {
  test("GET /health answers", async () => {
    const ctx = setup();
    const r = await ctx.app.inject({ method: "GET", url: "/health" });
    expect(r.json()).toMatchObject({ ok: true });
  });

  test("GET /privacy is a page that says what is sent and kept", async () => {
    const ctx = setup();
    const r = await ctx.app.inject({ method: "GET", url: "/privacy" });
    expect(r.statusCode).toBe(200);
    expect(r.body).toContain("No location");
    expect(r.body).toContain("3 days");
  });
});
