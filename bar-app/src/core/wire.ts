// The sync protocol between the bar and the server, shared by both. Keys are short: a response is parsed in the
// bar's small heap, where a 40 KiB response already ran out of memory (NOTES.md). Responses stay under ~8 KiB.
// This file and events.ts are the two the server's image is built with: they import nothing else.

import { EVENT_TYPES } from "./events.ts";
import type { EventData, EventType, TableEvent } from "./events.ts";

/** At most this many of the bar's own events go up in one sync. */
export const MAX_UPLOADS = 50;

/** Event data on the wire. */
export interface WireData {
  /** tzOffsetMin, on join. */
  tz?: number;
  /** durationSec, on timer_start and invite. */
  dur?: number;
  /** completed, on timer_end. */
  done?: boolean;
  /** toSeatId, on nudge. */
  to?: string;
  /** startsAtMs, on invite. */
  at?: number;
  /** inviteId, on invite_join. */
  inv?: number;
}

/** One of the bar's own events, uploaded. The seat is the authenticated one. */
export interface WireUpload {
  y: EventType;
  t: number;
  d?: WireData;
}

export interface SyncRequest {
  /** Cursor: the last event id received (0 at first). */
  c: number;
  /** The bar's UTC offset in minutes (coarse: the window's sky). */
  z: number;
  /** Private table code, or "" for a public table. */
  k: string;
  /** The bar's own events since the last sync (at most MAX_UPLOADS). */
  e: WireUpload[];
  /** 1: the owner chose not to show their window's time of day; the others see a neutral window. */
  h?: 1;
}

/** Someone else's event, downloaded. */
export interface WireEvent {
  i: number;
  s: string;
  y: EventType;
  t: number;
  d?: WireData;
}

export type WireState = "s" | "f" | "b" | "g";

export interface WireSeat {
  s: string;
  /** sitting, focusing, on a break, gone (sat here earlier today: an echo). */
  st: WireState;
  /** UTC offset (min), or null when the person hides their window's time of day. */
  z: number | null;
  /** Timer start (server ms) and duration (s), or null when just sitting. */
  ts: number | null;
  td: number | null;
  /** Sessions finished today (the person's own day), when more than 0: a pastry each. */
  p?: number;
}

export type CodeError = "invalid" | "full" | "limited";

export interface SyncResponse {
  now: number;
  /** Table kind: "u" public, "p" private (your usual table). */
  tk: "u" | "p";
  /** A short tag of the table: when it changes, the bar has moved to another table and starts its view afresh. */
  tb: string;
  seats: WireSeat[];
  e: WireEvent[];
  c: number;
  more: boolean;
  /** Why the table code was not taken. */
  ke?: CodeError;
}

export function dataToWire(d: EventData | undefined): WireData | undefined {
  if (d === undefined) {
    return undefined;
  }
  const w: WireData = {};
  if (d.tzOffsetMin !== undefined) {
    w.tz = d.tzOffsetMin;
  }
  if (d.durationSec !== undefined) {
    w.dur = d.durationSec;
  }
  if (d.completed !== undefined) {
    w.done = d.completed;
  }
  if (d.toSeatId !== undefined) {
    w.to = d.toSeatId;
  }
  if (d.startsAtMs !== undefined) {
    w.at = d.startsAtMs;
  }
  if (d.inviteId !== undefined) {
    w.inv = d.inviteId;
  }
  return w;
}

export function dataFromWire(w: WireData | null | undefined): EventData | undefined {
  if (w === undefined || w === null) {
    return undefined;
  }
  const d: EventData = {};
  if (w.tz !== undefined) {
    d.tzOffsetMin = w.tz;
  }
  if (w.dur !== undefined) {
    d.durationSec = w.dur;
  }
  if (w.done !== undefined) {
    d.completed = w.done;
  }
  if (w.to !== undefined) {
    d.toSeatId = w.to;
  }
  if (w.at !== undefined) {
    d.startsAtMs = w.at;
  }
  if (w.inv !== undefined) {
    d.inviteId = w.inv;
  }
  return d;
}

/**
 * A downloaded event, checked: null when it is not one the bar can play. The server validates what it stores, but
 * the bar is the side nobody can restart from afar, so one malformed event must never stop the table.
 */
export function eventFromWire(w: WireEvent): TableEvent | null {
  if (typeof w !== "object" || w === null || typeof w.i !== "number" || typeof w.s !== "string" || typeof w.t !== "number" || EVENT_TYPES.indexOf(w.y) < 0) {
    return null;
  }
  return { id: w.i, seatId: w.s, type: w.y, t: w.t, data: dataFromWire(w.d) };
}

/** Unambiguous letters and digits for join codes: no 0/O, 1/I/L. */
export const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 8;

/** Normalizes a code someone typed: upper case, no spaces or dashes. "" when it cannot be a code. */
export function normalizeCode(input: string): string {
  const c = input.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (c.length !== CODE_LENGTH) {
    return "";
  }
  for (const ch of c) {
    if (!CODE_ALPHABET.includes(ch)) {
      return "";
    }
  }
  return c;
}
