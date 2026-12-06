// Regulars: the people the owner keeps sitting with. Counted on the owner's bar only and never sent anywhere: a
// day counts once someone has shared the table with the owner for 10 minutes. From the third day they wear a scarf
// (on this bar only), and the back screen says "the fox again, 5th day".
//
// The book keeps a short hash of each seat ID, not the ID itself, and only the 16 most recent people.

import { hash32 } from "./hash.ts";
import type { Kind } from "./sprites.ts";

export const TOGETHER_MS = 10 * 60000;
/** From this many days the back screen says "the fox again"; from SCARF_DAYS the person wears a scarf. */
export const AGAIN_DAYS = 2;
export const SCARF_DAYS = 3;
export const BOOK_SIZE = 16;

/** Short seat hash -> [days together, the last of those days (days since 1970, the owner's local time)]. */
export type RegularBook = Record<string, [number, number]>;

export function regularKey(seatId: string): string {
  return hash32(seatId).toString(36);
}

export class Regulars {
  readonly book: RegularBook;
  /** When each person now at the table sat down with the owner (local ms), this run only. */
  private since = new Map<string, number>();
  /** The day `since` belongs to. */
  private day = -1;

  constructor(book: RegularBook) {
    this.book = book;
  }

  /** Days the owner has shared the table with this person, 0 if never. */
  days(seatId: string): number {
    return this.book[regularKey(seatId)]?.[0] ?? 0;
  }

  /**
   * Call every tick with the other people at the table now. Returns true when the book changed (save it).
   * Pass an empty list while the owner is away or the table can't be trusted (offline): it restarts the 10 minutes.
   */
  observe(present: string[], nowMs: number, day: number): boolean {
    if (day !== this.day) {
      // A new day: the ten minutes start again.
      this.day = day;
      this.since.clear();
    }
    let changed = false;
    const keys = new Set<string>();
    for (const id of present) {
      const k = regularKey(id);
      keys.add(k);
      const since = this.since.get(k);
      if (since === undefined) {
        this.since.set(k, nowMs);
        continue;
      }
      const entry = this.book[k];
      // "<": a day number that steps back (the bar's UTC offset changed) is never counted a second time.
      if (nowMs - since >= TOGETHER_MS && (entry === undefined || entry[1] < day)) {
        this.book[k] = [(entry?.[0] ?? 0) + 1, day];
        changed = true;
      }
    }
    for (const k of [...this.since.keys()]) {
      if (!keys.has(k)) {
        this.since.delete(k);
      }
    }
    if (changed) {
      this.trim();
    }
    return changed;
  }

  /** The regular at the table seen on the most days (AGAIN_DAYS or more), for the back screen. */
  best(present: string[]): { seatId: string; days: number } | null {
    let out: { seatId: string; days: number } | null = null;
    for (const id of present) {
      const d = this.days(id);
      if (d >= AGAIN_DAYS && (out === null || d > out.days)) {
        out = { seatId: id, days: d };
      }
    }
    return out;
  }

  /** Keeps the most recent people, more days first among equals. */
  private trim(): void {
    const keys = Object.keys(this.book);
    if (keys.length <= BOOK_SIZE) {
      return;
    }
    keys.sort((a, b) => this.book[b][1] - this.book[a][1] || this.book[b][0] - this.book[a][0]);
    for (const k of keys.slice(BOOK_SIZE)) {
      delete this.book[k];
    }
  }
}

/** "the fox again, 5th day" */
export function regularLine(kind: Kind, days: number): string {
  return "the " + kind + " again, " + ordinal(days) + " day";
}

export function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) {
    return n + "th";
  }
  const ends = ["th", "st", "nd", "rd"];
  return n + (ends[n % 10] ?? "th");
}

/** Reads a saved book, keeping only well-formed entries. */
export function loadBook(raw: unknown): RegularBook {
  const out: RegularBook = {};
  if (raw === null || typeof raw !== "object") {
    return out;
  }
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (Array.isArray(v) && typeof v[0] === "number" && typeof v[1] === "number") {
      out[k] = [v[0], v[1]];
    }
  }
  return out;
}
