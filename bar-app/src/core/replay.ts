// The "alive" trick: other people's events are played back with their original relative timing, a fixed delay
// after they happened. A burst of three fidgets plays as three fidgets with their real gaps, not as one jump at
// sync time. Times are on the server's clock; the bar corrects its own clock with the server's `now`.

import { isCosmetic } from "./events.ts";
import type { TableEvent } from "./events.ts";

export interface ReplayOptions {
  /** How long after an event happened it plays. Longer than the sync interval, so a whole burst is in hand. */
  delayMs: number;
  /** At most this many events wait in the buffer (memory is small: NOTES.md). */
  maxBuffer?: number;
  /** An event due more than this long ago changes state but does not animate (a twitch from a minute ago is not company). */
  lateGraceMs?: number;
}

export interface DueEvent {
  event: TableEvent;
  /** Too late to animate: apply its state quietly. */
  late: boolean;
}

const SEEN_MAX = 256;

export class ReplayScheduler {
  readonly delayMs: number;
  readonly maxBuffer: number;
  readonly lateGraceMs: number;
  /** server time - local time. */
  skewMs = 0;
  private clockSet = false;
  private buf: TableEvent[] = [];
  private seen = new Set<number>();
  private seenOrder: number[] = [];

  constructor(opts: ReplayOptions) {
    this.delayMs = opts.delayMs;
    this.maxBuffer = opts.maxBuffer ?? 128;
    this.lateGraceMs = opts.lateGraceMs ?? 15000;
  }

  /** Learns the server's clock from a response. Small jitter is smoothed; a real jump is taken at once. */
  updateClock(serverNowMs: number, localNowMs: number): void {
    const sample = serverNowMs - localNowMs;
    if (!this.clockSet || Math.abs(sample - this.skewMs) > 2000) {
      this.skewMs = sample;
      this.clockSet = true;
    } else {
      this.skewMs = Math.round(this.skewMs * 0.75 + sample * 0.25);
    }
  }

  serverNow(localNowMs: number): number {
    return localNowMs + this.skewMs;
  }

  toLocal(serverMs: number): number {
    return serverMs - this.skewMs;
  }

  /** Adds events from a sync. Duplicates (by id) are ignored; order is by time, then id. */
  ingest(events: TableEvent[]): void {
    for (const e of events) {
      if (this.seen.has(e.id)) {
        continue;
      }
      this.remember(e.id);
      let i = this.buf.length;
      while (i > 0 && (this.buf[i - 1].t > e.t || (this.buf[i - 1].t === e.t && this.buf[i - 1].id > e.id))) {
        i--;
      }
      this.buf.splice(i, 0, e);
    }
    while (this.buf.length > this.maxBuffer) {
      const cosmetic = this.buf.findIndex((e) => isCosmetic(e.type));
      this.buf.splice(cosmetic >= 0 ? cosmetic : 0, 1);
    }
  }

  /** The events whose time has come, oldest first. */
  due(localNowMs: number): DueEvent[] {
    const cutoff = this.serverNow(localNowMs) - this.delayMs;
    const out: DueEvent[] = [];
    while (this.buf.length > 0 && this.buf[0].t <= cutoff) {
      const e = this.buf.shift()!;
      out.push({ event: e, late: cutoff - e.t > this.lateGraceMs });
    }
    return out;
  }

  get pending(): number {
    return this.buf.length;
  }

  clear(): void {
    this.buf = [];
  }

  private remember(id: number): void {
    this.seen.add(id);
    this.seenOrder.push(id);
    if (this.seenOrder.length > SEEN_MAX) {
      this.seen.delete(this.seenOrder.shift()!);
    }
  }
}
