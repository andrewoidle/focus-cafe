// Shared by the server's tests: a server in memory whose clock the test moves, and the calls a bar makes.
import { expect } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp, testConfig } from "../src/app.ts";
import type { Config } from "../src/app.ts";
import { openDb } from "../src/db.ts";
import type { Db } from "../src/db.ts";
import type { SyncResponse, WireUpload } from "../../bar-app/src/core/wire.ts";

/** When every test starts: 15:00 UTC, 10:00 in New York. */
export const T0 = Date.UTC(2026, 11, 5, 15, 0, 0);
export const DAY = 86400000;

export interface Ctx {
  app: FastifyInstance;
  db: Db;
  clock: { now: number };
}

export function setup(overrides: Partial<Config> = {}): Ctx {
  const db = openDb(":memory:");
  const clock = { now: T0 };
  const app = buildApp(testConfig(overrides), db, () => clock.now);
  return { app, db, clock };
}

export interface Seat {
  id: string;
  auth: string;
  cursor: number;
}

export async function register(ctx: Ctx, ip = "10.0.0.1"): Promise<Seat> {
  const r = await ctx.app.inject({ method: "POST", url: "/v1/register", payload: {}, remoteAddress: ip });
  expect(r.statusCode).toBe(200);
  const j = r.json() as { seatId: string; secret: string };
  return { id: j.seatId, auth: "Bearer " + j.seatId + "." + j.secret, cursor: 0 };
}

export async function sync(
  ctx: Ctx,
  seat: Seat,
  opts: { events?: WireUpload[]; code?: string; tz?: number; ip?: string; hideSky?: boolean } = {},
): Promise<{ status: number; body: SyncResponse; raw: string; headers: Record<string, unknown> }> {
  const r = await ctx.app.inject({
    method: "POST",
    url: "/v1/sync",
    headers: { authorization: seat.auth },
    remoteAddress: opts.ip ?? "10.0.0.1",
    payload: { c: seat.cursor, z: opts.tz ?? -300, k: opts.code ?? "", e: opts.events ?? [], ...(opts.hideSky ? { h: 1 } : {}) },
  });
  const body = r.json() as SyncResponse;
  if (r.statusCode === 200) {
    seat.cursor = body.c;
  }
  return { status: r.statusCode, body, raw: r.body, headers: r.headers };
}

/** Moves the clock past the sync spacing (4 s). */
export function tick(ctx: Ctx, ms = 5000): void {
  ctx.clock.now += ms;
}

export function tableOf(ctx: Ctx, seat: Seat): string | undefined {
  return (ctx.db.prepare("SELECT table_id FROM table_members WHERE seat_id = ?").get(seat.id) as { table_id: string } | undefined)?.table_id;
}

/** Starts a private table and returns its code. */
export async function createTable(ctx: Ctx, seat: Seat): Promise<string> {
  const r = await ctx.app.inject({ method: "POST", url: "/v1/tables", headers: { authorization: seat.auth }, payload: {} });
  expect(r.statusCode).toBe(200);
  return (r.json() as { code: string }).code;
}
