// The table as the bar knows it: who sits where, what each person is doing, and which animation plays.
// It changes only through events (played back by the ReplayScheduler, or the owner's own, applied at once), through
// the server's roster, and through three setters for the owner's own seat, whose timer and pastries the app keeps.
// Times here are the bar's own clock (Date.now()), not the server's.

import type { TableEvent } from "./events.ts";
import { ANIM_MS } from "./sprites.ts";
import type { Anim, AnimType } from "./sprites.ts";
import { SEATS } from "./scene.ts";
import type { EchoView, SceneState, SeatView } from "./scene.ts";
import { coffeeLevel } from "./timer.ts";
import type { FocusTimer } from "./timer.ts";
import type { WireSeat, WireState } from "./wire.ts";

export type PersonState = "sitting" | "focusing" | "on_break" | "gone";

export interface Member {
  seatId: string;
  tzOffsetMin: number | null;
  state: PersonState;
  timer: FocusTimer | null;
  anim: Anim | null;
  /** The last time this person did anything: long stillness makes them sleepy. */
  lastActiveMs: number;
  /** When a leaving person's walk-out ends and the chair empties. */
  removeAtMs: number | null;
  /** Sessions finished today: a pastry each. */
  pastries: number;
}

/** A seat as the server's roster gives it, converted to local time. */
export interface RosterSeat {
  seatId: string;
  state: PersonState;
  /** Null: the person chose not to show their window's time of day. */
  tzOffsetMin: number | null;
  timer: FocusTimer | null;
  /** Sessions this person finished today, as the server counts them. */
  pastries?: number;
}

const WIRE_STATE: Record<WireState, PersonState> = { s: "sitting", f: "focusing", b: "on_break", g: "gone" };

/**
 * A seat of the server's roster, with its timer moved to the bar's clock. Null when what the server sent is not a
 * seat: the bar must never stop over a malformed answer.
 */
export function rosterSeat(w: WireSeat, toLocal: (serverMs: number) => number): RosterSeat | null {
  if (typeof w !== "object" || w === null || typeof w.s !== "string" || WIRE_STATE[w.st] === undefined) {
    return null;
  }
  const { ts, td } = w;
  return {
    seatId: w.s,
    state: WIRE_STATE[w.st],
    tzOffsetMin: typeof w.z === "number" ? w.z : null,
    timer: typeof ts === "number" && typeof td === "number" ? { startMs: toLocal(ts), durationMs: td * 1000, pausedAtMs: null, pausedTotalMs: 0 } : null,
    pastries: typeof w.p === "number" ? w.p : 0,
  };
}

/** No events for this long while sitting: the sprite gets sleepy (breathes slower, eyes closed). */
export const SLEEPY_AFTER_MS = 20 * 60000;
/** Timers that end within this window of each other clink together. */
export const CLINK_WINDOW_MS = 90000;
/** An invite to focus together is forgotten this long after its start. */
export const INVITE_KEEP_MS = 60000;
/** An invite to start further ahead than this is ignored (the server allows 10 minutes). */
export const INVITE_MAX_LEAD_MS = 15 * 60000;
/** A timer or an invite that names no length means the classic 25 minutes. */
const DEFAULT_FOCUS_SEC = 1500;
/** Pastries are counted this far (three at most are drawn). */
const MAX_PASTRIES = 99;
/** Sounds wait in a short queue: more at once would only be noise. */
const SOUND_QUEUE_MAX = 4;

/** Someone's invitation to start a timer together ("50 min, starts in 2 min"). Local times. */
export interface Invite {
  /** The invite event's id (negative: the owner's own, not yet given an id by the server). */
  id: number;
  seatId: string;
  startsAtMs: number;
  durationSec: number;
  /** Who joined, the inviter first. */
  joined: string[];
}

export type Sound = "bell" | "clink";

export class TableModel {
  /** Narration of the last event, for the back screen, and whose event it was ("" for the whole table's). */
  lastCaption = "";
  lastCaptionSeat = "";
  /** The open invitation to focus together, if any. */
  invite: Invite | null = null;
  /** When someone last asked the owner "still with us?" (local ms), 0 if never. */
  ownNudgedAtMs = 0;
  /** Sounds events asked for, oldest first; the app plays them (or not: settings, focus) and empties this. */
  sounds: Sound[] = [];

  readonly ownSeatId: string;
  readonly clinkWindowMs: number;
  readonly minuteMs: number;

  /** Seat index -> seat ID. Index 0 is the owner's (or, in the demo, the demo's "you"). */
  private order: (string | null)[] = new Array(SEATS).fill(null);
  private members = new Map<string, Member>();
  /** Recent finished sessions: timers that end within the clink window of each other clink. */
  private finishes: { seatId: string; atMs: number }[] = [];
  private rosterSeen = false;
  /** When each difference between the roster and the table was first seen: see setRoster(). */
  private mismatchSince = new Map<string, number>();

  /** `clinkWindowMs` and `minuteMs` are shorter in the sped-up demo. */
  constructor(ownSeatId: string, ownTzOffsetMin: number | null, nowMs: number, clinkWindowMs: number = CLINK_WINDOW_MS, minuteMs: number = 60000) {
    this.ownSeatId = ownSeatId;
    this.clinkWindowMs = clinkWindowMs;
    this.minuteMs = minuteMs;
    this.order[0] = ownSeatId;
    this.members.set(ownSeatId, newMember(ownSeatId, ownTzOffsetMin, nowMs));
  }

  // ---------- questions ----------

  member(seatId: string): Readonly<Member> | undefined {
    return this.members.get(seatId);
  }

  /** Other people at the table now (not counting the owner, nor anyone already walking out). */
  othersPresent(): number {
    let n = 0;
    for (const m of this.members.values()) {
      if (m.seatId !== this.ownSeatId && m.state !== "gone") {
        n++;
      }
    }
    return n;
  }

  /** People at the table, in seat order. */
  seatIds(): string[] {
    return this.order.filter((s): s is string => s !== null);
  }

  /** The seat's index at the table (0..5), or -1. */
  seatIndex(seatId: string): number {
    return this.order.indexOf(seatId);
  }

  /** Seats someone may nudge: others who have sat still, with no timer, for a long time. */
  sleepySeats(nowMs: number): string[] {
    const out: string[] = [];
    for (const id of this.order) {
      const m = id === null ? undefined : this.members.get(id);
      if (m !== undefined && m.seatId !== this.ownSeatId && this.sleepy(m, nowMs)) {
        out.push(m.seatId);
      }
    }
    return out;
  }

  /** The scene for the renderer. `echoes` fill empty seats with still silhouettes when the owner is alone. */
  scene(nowMs: number, ownTzOffsetMin: number, privateTable: boolean, echoes: string[] = []): SceneState {
    const seats: (SeatView | EchoView | null)[] = [];
    let echo = 0;
    const alone = this.othersPresent() === 0;
    for (let i = 0; i < SEATS; i++) {
      const id = this.order[i];
      const m = id === null ? undefined : this.members.get(id);
      if (m === undefined) {
        if (alone && i > 0 && echo < echoes.length) {
          seats.push({ echo: true, seatId: echoes[echo++] });
        } else {
          seats.push(null);
        }
        continue;
      }
      const inChair = m.state !== "on_break" && m.state !== "gone";
      seats.push({
        seatId: m.seatId,
        tzOffsetMin: m.tzOffsetMin,
        inChair,
        coffee: m.state === "on_break" ? 0 : coffeeLevel(m.timer, nowMs),
        anim: m.anim,
        sleepy: this.sleepy(m, nowMs),
        pastries: m.pastries,
      });
    }
    return { seats, ownTzOffsetMin, privateTable, label: null };
  }

  // ---------- changes ----------

  /** Applies one event at local time `nowMs`. `animate` false applies the state quietly (late or catch-up events). */
  apply(e: TableEvent, nowMs: number, animate: boolean, toLocal: (serverMs: number) => number = (t) => t): void {
    const m = this.arrive(e, nowMs, animate);
    if (m === null) {
      return;
    }
    m.lastActiveMs = nowMs;
    switch (e.type) {
      case "join":
        break;
      case "leave":
        m.state = "gone";
        m.timer = null;
        if (animate) {
          this.play(m, "walk_out", nowMs);
          m.removeAtMs = nowMs + ANIM_MS.walk_out;
        } else {
          m.removeAtMs = nowMs;
        }
        this.caption(e.seatId, "left the table");
        break;
      case "timer_start":
        // Away on a refill stays away: only break_end brings someone back to their chair.
        if (m.state !== "on_break") {
          m.state = "focusing";
        }
        m.timer = {
          startMs: toLocal(e.t),
          durationMs: (e.data?.durationSec ?? DEFAULT_FOCUS_SEC) * 1000,
          pausedAtMs: null,
          pausedTotalMs: 0,
        };
        this.caption(e.seatId, "started focusing");
        break;
      case "timer_end":
        if (m.state !== "on_break") {
          m.state = "sitting";
        }
        m.timer = null;
        if (e.data?.completed) {
          m.pastries = Math.min(m.pastries + 1, MAX_PASTRIES);
          this.finished(m, nowMs, animate);
        }
        break;
      case "break_start":
        if (m.state === "on_break") {
          // Already shown away (the roster said so first): no second walk-out.
          break;
        }
        m.state = "on_break";
        if (animate) {
          this.play(m, "walk_out", nowMs);
        }
        this.caption(e.seatId, "went for a refill");
        break;
      case "break_end":
        if (m.state !== "on_break") {
          break;
        }
        m.state = m.timer !== null ? "focusing" : "sitting";
        if (animate) {
          this.play(m, "walk_in", nowMs);
        }
        this.caption(e.seatId, "came back with a fresh cup");
        break;
      case "fidget":
        if (animate && !this.busy(m, nowMs)) {
          this.play(m, "fidget", nowMs);
        }
        break;
      case "nod":
        if (animate) {
          this.play(m, "nod", nowMs);
        }
        this.caption(e.seatId, "raised a mug to the table");
        break;
      case "nudge":
        this.nudged(e, nowMs, animate);
        break;
      case "invite":
        this.invited(e, nowMs, toLocal);
        break;
      case "invite_join": {
        const inv = this.invite;
        // The owner's own invite has a local id; the others answer with the id the server gave it.
        if (inv !== null && (inv.id === e.data?.inviteId || (inv.seatId === this.ownSeatId && inv.id < 0)) && inv.joined.indexOf(e.seatId) < 0) {
          inv.joined.push(e.seatId);
          if (animate) {
            this.play(m, "topup", nowMs);
          }
          this.caption(e.seatId, "joined in: mug topped up");
        }
        break;
      }
      default:
        break;
    }
  }

  /** Called every tick: empties chairs whose walk-out has finished, forgets an invite long started. */
  tick(nowMs: number): void {
    if (this.invite !== null && nowMs > this.invite.startsAtMs + INVITE_KEEP_MS) {
      this.invite = null;
    }
    for (const m of this.members.values()) {
      if (m.removeAtMs !== null && nowMs >= m.removeAtMs) {
        this.members.delete(m.seatId);
        const i = this.order.indexOf(m.seatId);
        if (i > 0) {
          this.order[i] = null;
        }
      }
    }
  }

  /**
   * Reconciles with the server's roster. The first roster seats everyone already there, quietly (they were sitting
   * before we arrived). After that, events drive the table; the roster only fixes a difference that outlasts the
   * replay delay (a missed event), so it never cuts a walk-out short or seats someone before their walk-in plays.
   */
  setRoster(seats: RosterSeat[], nowMs: number, graceMs: number): void {
    const present = new Map<string, RosterSeat>();
    for (const s of seats) {
      if (s.seatId !== this.ownSeatId && s.state !== "gone") {
        present.set(s.seatId, s);
      }
    }
    if (!this.rosterSeen) {
      this.rosterSeen = true;
      for (const s of present.values()) {
        this.seatQuietly(s, nowMs);
      }
      return;
    }
    const seen = new Set<string>();
    for (const s of present.values()) {
      const m = this.members.get(s.seatId);
      const pastries = s.pastries ?? 0;
      const differs = m === undefined || m.state !== s.state || m.pastries !== pastries;
      // "+": the roster has someone the table does not, or in another state. The key names what the roster says,
      // so the grace period starts again when the roster itself changes.
      const key = "+" + s.seatId + "|" + s.state + "|" + pastries;
      seen.add(key);
      this.settle(key, differs, nowMs, graceMs, () => this.seatQuietly(s, nowMs));
    }
    for (const m of this.members.values()) {
      if (m.seatId === this.ownSeatId || present.has(m.seatId) || m.state === "gone") {
        continue;
      }
      // "-": the table has someone the roster does not.
      const key = "-" + m.seatId;
      seen.add(key);
      this.settle(key, true, nowMs, graceMs, () => {
        m.state = "gone";
        m.removeAtMs = nowMs;
      });
    }
    for (const key of [...this.mismatchSince.keys()]) {
      if (!seen.has(key)) {
        this.mismatchSince.delete(key);
      }
    }
  }

  /**
   * The owner's timer lives in the app (it survives a restart and can pause); this copy is what gets drawn.
   * A running timer means focusing, except on a refill: away stays away until break_end.
   */
  setOwnTimer(timer: FocusTimer | null): void {
    const me = this.members.get(this.ownSeatId);
    if (me !== undefined) {
      me.timer = timer;
      if (timer !== null && me.state !== "on_break") {
        me.state = "focusing";
      }
    }
  }

  /** The owner's pastries today, as their own bar counts them. */
  setOwnPastries(n: number): void {
    const me = this.members.get(this.ownSeatId);
    if (me !== undefined) {
      me.pastries = n;
    }
  }

  /** Keeps someone out of sight until `atMs`, then walks them in (the café's opening). */
  walkInAt(seatId: string, atMs: number): void {
    const m = this.members.get(seatId);
    if (m !== undefined) {
      this.play(m, "walk_in", atMs);
    }
  }

  // ---------- helpers ----------

  /**
   * Makes sure the event's sender has a chair, and returns them. Null when the event needs nothing more: a goodbye
   * from someone who is not here, a full table, or a join (which is only the arrival).
   */
  private arrive(e: TableEvent, nowMs: number, animate: boolean): Member | null {
    let m = this.members.get(e.seatId);
    if (m !== undefined && m.state !== "gone") {
      return m;
    }
    if (e.type === "leave") {
      return null;
    }
    const tz = e.data?.tzOffsetMin ?? m?.tzOffsetMin ?? null;
    if (m !== undefined) {
      // Back before their walk-out finished: same chair, same pastries.
      Object.assign(m, newMember(e.seatId, tz, nowMs), { pastries: m.pastries });
    } else if (this.freeSeatIndex() < 0) {
      return null;
    } else {
      m = this.seat(e.seatId, tz, nowMs);
    }
    if (e.type !== "join") {
      // First seen through something else they did (they sat down before this bar looked): they are simply
      // there. Only a join pulls up a chair.
      return m;
    }
    if (animate) {
      this.play(m, "walk_in", nowMs);
      if (e.seatId !== this.ownSeatId) {
        this.sound("bell");
      }
    }
    this.caption(e.seatId, "pulled up a chair");
    return null;
  }

  /** An invitation to start together. Two can cross (each sent before the other was seen): the earlier start wins. */
  private invited(e: TableEvent, nowMs: number, toLocal: (serverMs: number) => number): void {
    if (e.data?.startsAtMs === undefined) {
      return;
    }
    const startsAtMs = toLocal(e.data.startsAtMs);
    if (startsAtMs <= nowMs || startsAtMs > nowMs + INVITE_MAX_LEAD_MS) {
      return;
    }
    const open = this.invite !== null && this.invite.startsAtMs > nowMs ? this.invite : null;
    // Every bar must settle on the same one, whatever order they arrived in: the earlier start, then the seat ID.
    if (open !== null && (open.startsAtMs < startsAtMs || (open.startsAtMs === startsAtMs && open.seatId <= e.seatId))) {
      return;
    }
    const sec = e.data.durationSec ?? DEFAULT_FOCUS_SEC;
    this.invite = { id: e.id, seatId: e.seatId, startsAtMs, durationSec: sec, joined: [e.seatId] };
    this.caption(e.seatId, "asks: " + durationWords(sec, this.minuteMs) + " together?");
  }

  /** Someone checked on a sleepy regular: the target's sprite pulses on every bar, the target's own included. */
  private nudged(e: TableEvent, nowMs: number, animate: boolean): void {
    const to = e.data?.toSeatId;
    const target = to === undefined ? undefined : this.members.get(to);
    if (target === undefined || target.state === "gone") {
      return;
    }
    if (animate && !this.busy(target, nowMs)) {
      this.play(target, "nudged", nowMs);
    }
    if (to === this.ownSeatId) {
      this.ownNudgedAtMs = nowMs;
      this.caption(e.seatId, "asks: still with us?");
    } else {
      this.caption(e.seatId, "checked on a sleepy regular");
    }
  }

  /** A session ran to its end: a stretch alone, or mugs clink with everyone still here who just finished too. */
  private finished(m: Member, nowMs: number, animate: boolean): void {
    this.finishes = this.finishes.filter((f) => nowMs - f.atMs < this.clinkWindowMs && f.seatId !== m.seatId);
    const together: Member[] = [];
    for (const f of this.finishes) {
      const other = this.members.get(f.seatId);
      if (other !== undefined && other.state !== "gone") {
        together.push(other);
      }
    }
    this.finishes.push({ seatId: m.seatId, atMs: nowMs });
    if (!animate) {
      return;
    }
    if (together.length > 0) {
      // Finished together: everyone who just finished raises their mug at once. Cheers.
      for (const other of together) {
        this.play(other, "clink", nowMs);
      }
      this.play(m, "clink", nowMs);
      this.caption("", "mugs clink: finished together!");
      this.sound("clink");
    } else {
      this.play(m, "stretch", nowMs);
      this.caption(m.seatId, "finished and stretched");
      if (m.seatId === this.ownSeatId) {
        this.sound("clink");
      }
    }
  }

  /** Applies a difference the roster showed for longer than `graceMs`, and forgets one that went away. */
  private settle(key: string, differs: boolean, nowMs: number, graceMs: number, fix: () => void): void {
    if (!differs) {
      this.mismatchSince.delete(key);
      return;
    }
    const since = this.mismatchSince.get(key);
    if (since === undefined) {
      this.mismatchSince.set(key, nowMs);
    } else if (nowMs - since > graceMs) {
      fix();
      this.mismatchSince.delete(key);
    }
  }

  /** Puts someone at the table as the roster describes them, with no animation. */
  private seatQuietly(s: RosterSeat, nowMs: number): void {
    let m = this.members.get(s.seatId);
    if (m === undefined) {
      if (this.freeSeatIndex() < 0) {
        return;
      }
      m = this.seat(s.seatId, s.tzOffsetMin, nowMs);
    }
    m.state = s.state;
    m.tzOffsetMin = s.tzOffsetMin;
    m.removeAtMs = null;
    m.timer = s.timer;
    m.pastries = s.pastries ?? 0;
  }

  private seat(seatId: string, tz: number | null, nowMs: number): Member {
    const m = newMember(seatId, tz, nowMs);
    this.members.set(seatId, m);
    this.order[this.freeSeatIndex()] = seatId;
    return m;
  }

  private freeSeatIndex(): number {
    for (let i = 1; i < SEATS; i++) {
      if (this.order[i] === null) {
        return i;
      }
    }
    return -1;
  }

  /** No events for a long while, and no timer: asleep (breathes slower, eyes closed, may be nudged). */
  private sleepy(m: Member, nowMs: number): boolean {
    return m.state === "sitting" && nowMs - m.lastActiveMs > SLEEPY_AFTER_MS;
  }

  /** In the middle of an animation that a fidget or a nudge must not cut short (a fidget itself may be). */
  private busy(m: Member, nowMs: number): boolean {
    return m.anim !== null && m.anim.type !== "fidget" && nowMs - m.anim.startMs < ANIM_MS[m.anim.type];
  }

  private play(m: Member, type: AnimType, startMs: number): void {
    m.anim = { type, startMs };
  }

  private sound(s: Sound): void {
    if (this.sounds.length < SOUND_QUEUE_MAX) {
      this.sounds.push(s);
    }
  }

  private caption(seatId: string, text: string): void {
    this.lastCaption = (seatId === this.ownSeatId ? "you " : "") + text;
    this.lastCaptionSeat = seatId;
  }
}

/** "50 min". In the sped-up demo a second stands for a minute (`minuteMs` 1000), so its 75 s read "75 min". */
export function durationWords(sec: number, minuteMs: number = 60000): string {
  const ms = sec * 1000;
  return ms % minuteMs === 0 ? ms / minuteMs + " min" : sec + " s";
}

function newMember(seatId: string, tz: number | null, nowMs: number): Member {
  return {
    seatId,
    tzOffsetMin: tz,
    state: "sitting",
    timer: null,
    anim: null,
    lastActiveMs: nowMs,
    removeAtMs: null,
    pastries: 0,
  };
}
