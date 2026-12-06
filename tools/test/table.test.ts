// The table model's rules: who is at the table, what they are doing, and what is allowed to move.
import { test } from "node:test";
import assert from "node:assert/strict";
import { INVITE_MAX_LEAD_MS, SLEEPY_AFTER_MS, TableModel, durationWords, rosterSeat } from "../../bar-app/src/core/table.ts";
import type { RosterSeat } from "../../bar-app/src/core/table.ts";
import { ANIM_MS } from "../../bar-app/src/core/sprites.ts";
import type { SeatView } from "../../bar-app/src/core/scene.ts";
import type { WireSeat } from "../../bar-app/src/core/wire.ts";
import { S, ev, tableWith } from "./helpers.ts";

/** How long the roster must disagree with the table before the table gives in: the app's ROSTER_GRACE_MS. */
const GRACE = 45000;

function seatOf(t: TableModel, seatId: string, at: number): SeatView {
  return t.scene(at, 0, false).seats[t.seatIndex(seatId)] as SeatView;
}

function roster(seatId: string, extra: Partial<RosterSeat> = {}): RosterSeat {
  return { seatId, state: "sitting", tzOffsetMin: 0, timer: null, ...extra };
}

// ---------- arriving and leaving ----------

test("a table of one, two, three: join, refill, leave", () => {
  const t = new TableModel("me", -300, S);
  assert.equal(t.othersPresent(), 0);
  t.apply(ev("b", "join", S, { tzOffsetMin: 60 }), S, true);
  t.apply(ev("c", "join", S, { tzOffsetMin: 540 }), S, true);
  assert.equal(t.othersPresent(), 2);
  let scene = t.scene(S + 100, -300, false);
  assert.equal((scene.seats[1] as SeatView).seatId, "b");
  assert.equal((scene.seats[2] as SeatView).seatId, "c");
  t.apply(ev("b", "break_start", S + 5000), S + 5000, true);
  scene = t.scene(S + 5100, -300, false);
  const b = scene.seats[1] as SeatView;
  assert.equal(b.inChair, false);
  assert.equal(b.coffee, 0);
  t.apply(ev("c", "leave", S + 6000), S + 6000, true);
  t.tick(S + 6000 + 100);
  assert.ok(t.scene(S + 6100, -300, false).seats[2] !== null, "still walking out");
  t.tick(S + 6000 + 2000);
  assert.equal(t.scene(S + 8000, -300, false).seats[2], null);
  assert.equal(t.othersPresent(), 1);
});

test("only a join pulls up a chair: someone first seen through another event is simply there", () => {
  const t = new TableModel("me", 0, S);
  t.apply(ev("z", "fidget", S), S, true);
  assert.equal(t.othersPresent(), 1);
  assert.equal(t.member("z")!.anim!.type, "fidget", "the fidget plays, not a walk-in");
  assert.deepEqual(t.sounds, [], "no door bell");
  t.apply(ev("y", "join", S), S, true);
  assert.equal(t.member("y")!.anim!.type, "walk_in");
  assert.deepEqual(t.sounds, ["bell"]);
});

test("late events change state without animating", () => {
  const t = new TableModel("me", 0, S);
  t.apply(ev("b", "join", S), S, false);
  t.apply(ev("b", "fidget", S), S, false);
  assert.equal(t.member("b")!.anim, null);
});

test("a full table ignores a 7th person", () => {
  const t = tableWith("a", "b", "c", "d", "e");
  t.apply(ev("f", "join", S), S, true);
  t.setRoster([roster("a"), roster("b"), roster("c"), roster("d"), roster("e"), roster("f")], S, GRACE);
  assert.equal(t.othersPresent(), 5);
  assert.equal(t.member("f"), undefined);
});

test("back before the walk-out ended: same chair, same pastries", () => {
  const t = tableWith("a", "b");
  t.apply(ev("b", "timer_end", S, { completed: true }), S, false);
  const chair = t.seatIndex("b");
  t.apply(ev("b", "leave", S + 1000), S + 1000, true);
  t.apply(ev("b", "join", S + 1500), S + 1500, true);
  t.tick(S + 1000 + ANIM_MS.walk_out + 100);
  assert.equal(t.seatIndex("b"), chair);
  assert.equal(t.member("b")!.pastries, 1);
  assert.equal(t.member("b")!.state, "sitting");
});

// ---------- refills ----------

test("away on a refill stays away: a timer starting or ending does not put anyone back in their chair", () => {
  const t = tableWith("a");
  t.apply(ev("a", "break_start", S), S, true);
  t.apply(ev("a", "timer_start", S + 1000, { durationSec: 60 }), S + 1000, true);
  assert.equal(seatOf(t, "a", S + 5000).inChair, false);
  t.apply(ev("a", "break_end", S + 6000), S + 6000, true);
  assert.equal(t.member("a")!.state, "focusing", "back at the table, the timer still running");

  t.apply(ev("a", "break_start", S + 7000), S + 7000, true);
  t.apply(ev("a", "timer_end", S + 8000, { completed: false }), S + 8000, true);
  assert.equal(seatOf(t, "a", S + 9000).inChair, false);
  t.apply(ev("a", "break_end", S + 10000), S + 10000, true);
  assert.equal(t.member("a")!.state, "sitting");
});

test("the owner's own timer does not end their refill either", () => {
  const t = tableWith();
  t.apply(ev("me", "break_start", S), S, true);
  t.setOwnTimer({ startMs: S, durationMs: 60000, pausedAtMs: null, pausedTotalMs: 0 });
  assert.equal(t.member("me")!.state, "on_break");
  t.apply(ev("me", "break_end", S + 5000), S + 5000, true);
  assert.equal(t.member("me")!.state, "focusing");
});

test("a refill already shown is not walked again", () => {
  const t = new TableModel("me", 0, S);
  // The first roster is live: y is already away. Their break_start, still in the replay delay, plays after it.
  t.setRoster([roster("y", { state: "on_break" })], S, GRACE);
  t.apply(ev("y", "break_start", S - 10000), S + 15000, true);
  assert.equal(t.member("y")!.anim, null, "no second walk-out");
  // The same for coming back.
  t.apply(ev("y", "break_end", S + 5000), S + 30000, true);
  assert.equal(t.member("y")!.anim!.type, "walk_in");
  t.apply(ev("y", "break_end", S + 5001), S + 40000, true);
  assert.equal(t.member("y")!.anim!.startMs, S + 30000, "no second walk-in");
});

// ---------- timers and finishing ----------

test("a timer drains the mug and a lone finish stretches", () => {
  const t = new TableModel("me", 0, S);
  t.apply(ev("b", "timer_start", S, { durationSec: 60 }), S, true);
  const coffee = (at: number) => seatOf(t, "b", at).coffee;
  assert.equal(coffee(S), 3);
  assert.equal(coffee(S + 30000), 2);
  assert.equal(coffee(S + 59000), 1);
  t.apply(ev("b", "timer_end", S + 60000, { completed: true }), S + 60000, true);
  assert.equal(t.member("b")!.anim!.type, "stretch");
});

test("timers that end together clink", () => {
  const t = new TableModel("me", 0, S, 6000);
  for (const seat of ["b", "c"]) {
    t.apply(ev(seat, "timer_start", S, { durationSec: 60 }), S, true);
  }
  t.apply(ev("b", "timer_end", S + 60000, { completed: true }), S + 60000, true);
  t.apply(ev("c", "timer_end", S + 62000, { completed: true }), S + 62000, true);
  assert.equal(t.member("b")!.anim!.type, "clink");
  assert.equal(t.member("c")!.anim!.type, "clink");
  assert.match(t.lastCaption, /finished together/);
});

test("finishes further apart than the clink window do not clink", () => {
  const t = new TableModel("me", 0, S, 6000);
  t.apply(ev("a", "join", S), S, false);
  t.apply(ev("b", "join", S), S, false);
  t.apply(ev("a", "timer_end", S, { completed: true }), S, true);
  t.apply(ev("b", "timer_end", S + 6001, { completed: true }), S + 6001, true);
  assert.equal(t.member("b")!.anim!.type, "stretch");
});

test("someone who finished and left does not clink with the next finish", () => {
  const t = tableWith("a", "b");
  t.apply(ev("a", "timer_end", S + 1000, { completed: true }), S + 1000, true);
  t.apply(ev("a", "leave", S + 5000), S + 5000, true);
  t.tick(S + 5000 + ANIM_MS.walk_out + 100);
  t.sounds.length = 0;
  t.apply(ev("b", "timer_end", S + 60000, { completed: true }), S + 60000, true);
  assert.equal(t.member("b")!.anim!.type, "stretch");
  assert.deepEqual(t.sounds, [], "someone else finishing alone: no sound");
});

// ---------- sitting still, and the nudge ----------

test("someone sitting still for a long time gets sleepy; any event wakes them", () => {
  const t = new TableModel("me", 0, S);
  t.apply(ev("b", "join", S), S, true);
  const sleepy = (at: number) => seatOf(t, "b", at).sleepy;
  assert.equal(sleepy(S + 60000), false);
  assert.equal(sleepy(S + 21 * 60000), true);
  t.apply(ev("b", "fidget", S + 21 * 60000), S + 21 * 60000, true);
  assert.equal(sleepy(S + 21 * 60000 + 1000), false);
});

test("only people sitting still for a long time, with no timer, can be nudged", () => {
  const t = tableWith("a", "b", "c");
  t.apply(ev("b", "timer_start", S, { durationSec: 3000 }), S, false);
  const later = S + SLEEPY_AFTER_MS + 1000;
  t.apply(ev("c", "fidget", later - 5000), later - 5000, true);
  assert.deepEqual(t.sleepySeats(later), ["a"]);
  assert.deepEqual(t.sleepySeats(S + 60000), []);
});

test("a nudge makes the target pulse on every bar; on the target's own bar it asks: still with us?", () => {
  const now = S + SLEEPY_AFTER_MS + 1000;
  const other = tableWith("a", "b");
  other.apply(ev("a", "nudge", now, { toSeatId: "b" }), now, true);
  assert.equal(other.member("b")!.anim!.type, "nudged");
  assert.equal(other.ownNudgedAtMs, 0);
  // The nudger did something; the sleepy one did not (they stay sleepy until they answer).
  assert.deepEqual(other.sleepySeats(now + 1), ["b"]);

  const mine = tableWith("a");
  mine.apply(ev("a", "nudge", now, { toSeatId: "me" }), now, true);
  assert.equal(mine.ownNudgedAtMs, now);
  assert.equal(mine.member("me")!.anim!.type, "nudged");
  assert.match(mine.lastCaption, /still with us/);
});

test("a nudge to someone not at the table does nothing", () => {
  const t = tableWith("a");
  t.apply(ev("a", "nudge", S + 1000, { toSeatId: "zz" }), S + 1000, true);
  assert.equal(t.member("a")!.anim, null);
});

// ---------- starting together ----------

test("an invite opens a shared timer; joining tops up the mug; it is forgotten after it starts", () => {
  const t = tableWith("a", "b");
  const at = S + 120000;
  const invite = ev("a", "invite", S, { startsAtMs: at, durationSec: 3000 });
  t.apply(invite, S + 25000, true);
  assert.deepEqual(t.invite, { id: invite.id, seatId: "a", startsAtMs: at, durationSec: 3000, joined: ["a"] });
  assert.match(t.lastCaption, /asks: 50 min together/);
  t.apply(ev("b", "invite_join", S + 5000, { inviteId: invite.id }), S + 30000, true);
  t.apply(ev("b", "invite_join", S + 6000, { inviteId: invite.id }), S + 31000, true);
  t.apply(ev("me", "invite_join", S + 7000, { inviteId: 999 }), S + 32000, true);
  assert.deepEqual(t.invite!.joined, ["a", "b"]);
  assert.equal(t.member("b")!.anim!.type, "topup");
  t.tick(at + 61000);
  assert.equal(t.invite, null);
});

test("an invite that already started is not shown (it arrived late)", () => {
  const t = tableWith("a");
  t.apply(ev("a", "invite", S, { startsAtMs: S + 20000, durationSec: 1500 }), S + 25000, false);
  assert.equal(t.invite, null);
});

test("an invite to start absurdly far ahead is ignored", () => {
  const t = tableWith("a");
  t.apply(ev("a", "invite", S, { startsAtMs: S + INVITE_MAX_LEAD_MS + 1000, durationSec: 1500 }), S, true);
  assert.equal(t.invite, null);
});

test("the owner's own invite (no server id yet) collects the others' joins", () => {
  const t = tableWith("a");
  t.apply({ id: -3, seatId: "me", type: "invite", t: S, data: { startsAtMs: S + 120000, durationSec: 1500 } }, S, true);
  t.apply(ev("a", "invite_join", S + 30000, { inviteId: 4242 }), S + 55000, true);
  assert.deepEqual(t.invite!.joined, ["me", "a"]);
});

test("of two open invites the one that starts first stays, with its joins", () => {
  const t = tableWith("a", "b");
  const first = ev("a", "invite", S, { startsAtMs: S + 120000, durationSec: 1500 });
  t.apply(first, S, true);
  t.apply(ev("me", "invite_join", S + 5000, { inviteId: first.id }), S + 5000, true);
  // b's invite crosses a's: sent before b saw it, and it would start later.
  t.apply(ev("b", "invite", S + 10000, { startsAtMs: S + 180000, durationSec: 3000 }), S + 10000, true);
  assert.equal(t.invite!.seatId, "a");
  assert.deepEqual(t.invite!.joined, ["a", "me"]);
  // One that starts sooner replaces it, on every bar alike.
  t.apply(ev("b", "invite", S + 11000, { startsAtMs: S + 60000, durationSec: 3000 }), S + 11000, true);
  assert.equal(t.invite!.seatId, "b");
});

test("durations read as minutes, also in the sped-up demo, where a second stands for a minute", () => {
  assert.equal(durationWords(3000), "50 min");
  assert.equal(durationWords(75, 1000), "75 min");
  assert.equal(durationWords(72), "72 s");
});

// ---------- sounds ----------

test("sounds: a bell when someone pulls up a chair, a clink when timers end together or mine ends", () => {
  const t = tableWith("a", "b");
  t.apply(ev("c", "join", S), S, true);
  assert.deepEqual(t.sounds, ["bell"]);
  t.sounds.length = 0;
  t.apply(ev("a", "timer_end", S, { completed: true }), S + 1000, true);
  assert.deepEqual(t.sounds, [], "someone else finishing alone: no sound");
  t.apply(ev("b", "timer_end", S, { completed: true }), S + 2000, true);
  assert.deepEqual(t.sounds, ["clink"]);
  const solo = tableWith();
  solo.apply(ev("me", "timer_end", S, { completed: true }), S, true);
  assert.deepEqual(solo.sounds, ["clink"]);
  const quiet = tableWith();
  quiet.apply(ev("z", "join", S), S, false);
  assert.deepEqual(quiet.sounds, [], "catch-up events make no sound");
});

// ---------- the roster: what the server says the table is ----------

test("a roster seat's timer is moved to the bar's clock", () => {
  const skew = 5000;
  const w: WireSeat = { s: "seat", st: "f", z: 60, ts: 100000, td: 1500, p: 2 };
  assert.deepEqual(rosterSeat(w, (t) => t - skew), {
    seatId: "seat",
    state: "focusing",
    tzOffsetMin: 60,
    timer: { startMs: 95000, durationMs: 1500000, pausedAtMs: null, pausedTotalMs: 0 },
    pastries: 2,
  });
  const hidden = rosterSeat({ s: "seat", st: "g", z: null, ts: null, td: null }, (t) => t)!;
  assert.deepEqual([hidden.state, hidden.tzOffsetMin, hidden.timer, hidden.pastries], ["gone", null, null, 0]);
});

test("a roster seat that is not one is dropped", () => {
  assert.equal(rosterSeat({ s: "seat", st: "x" } as unknown as WireSeat, (t) => t), null);
  assert.equal(rosterSeat({ st: "s" } as unknown as WireSeat, (t) => t), null);
  assert.equal(rosterSeat(null as unknown as WireSeat, (t) => t), null);
});

test("the first roster seats people already there, quietly, with their timers", () => {
  const t = new TableModel("me", 0, S);
  const timer = { startMs: S - 600000, durationMs: 1500000, pausedAtMs: null, pausedTotalMs: 0 };
  t.setRoster([roster("me"), roster("b", { state: "focusing", tzOffsetMin: 60, timer }), roster("c", { state: "on_break" })], S, GRACE);
  assert.equal(t.othersPresent(), 2);
  assert.equal(t.member("b")!.anim, null, "no walk-in for someone already sitting");
  assert.equal(seatOf(t, "b", S).coffee, 2);
  assert.equal(seatOf(t, "c", S).inChair, false);
});

test("later rosters fix drift only after the grace period, so replayed walk-ins and walk-outs are not cut short", () => {
  const t = new TableModel("me", 0, S);
  t.setRoster([], S, GRACE);
  // The roster says b arrived; b's join event is still waiting in the replay delay.
  t.setRoster([roster("b")], S + 10000, GRACE);
  assert.equal(t.othersPresent(), 0, "not seated before the walk-in plays");
  t.apply(ev("b", "join", S), S + 25000, true);
  assert.equal(t.member("b")!.anim!.type, "walk_in");
  // A missed leave: b is gone from the roster but no event came. Fixed after the grace period.
  t.setRoster([], S + 60000, GRACE);
  t.setRoster([], S + 90000, GRACE);
  assert.equal(t.othersPresent(), 1);
  t.setRoster([], S + 110000, GRACE);
  t.tick(S + 110001);
  assert.equal(t.othersPresent(), 0);
});

test("a missed state change is fixed after the grace period, and the grace period starts again when the roster changes", () => {
  const t = tableWith("b");
  t.setRoster([roster("b")], S, GRACE);
  const focusing = [roster("b", { state: "focusing", timer: { startMs: S, durationMs: 1500000, pausedAtMs: null, pausedTotalMs: 0 } })];
  const away = [roster("b", { state: "on_break" })];
  // b's timer_start never arrives. The roster says "focusing" for 40 s, then "on a refill".
  for (let at = S + 10000; at <= S + 40000; at += 10000) {
    t.setRoster(focusing, at, GRACE);
  }
  t.setRoster(away, S + 50000, GRACE);
  t.setRoster(away, S + 60000, GRACE);
  assert.equal(t.member("b")!.state, "sitting", "the refill is only 10 s old: its own walk-out may still be on its way");
  t.setRoster(away, S + 96000, GRACE);
  assert.equal(t.member("b")!.state, "on_break");
});

// ---------- pastries ----------

test("a pastry for each session finished, none for one ended early", () => {
  const t = tableWith("a");
  for (let i = 0; i < 4; i++) {
    t.apply(ev("a", "timer_end", S + i, { completed: true }), S + i, false);
  }
  t.apply(ev("a", "timer_end", S + 9, { completed: false }), S + 9, false);
  assert.equal(t.member("a")!.pastries, 4);
  t.setRoster([roster("b", { pastries: 2 })], S, 1000);
  assert.equal(t.member("b")!.pastries, 2, "someone already here brings their pastries");
});

test("pastries follow the server's count: someone who comes back has theirs again after the grace period", () => {
  const t = new TableModel("me", 0, S);
  t.setRoster([], S, GRACE);
  // y finished two sessions earlier today, left, and now comes back: the join knows nothing of the pastries.
  t.apply(ev("y", "join", S + 1000), S + 1000, true);
  assert.equal(t.member("y")!.pastries, 0);
  const says = [roster("y", { pastries: 2 })];
  t.setRoster(says, S + 10000, GRACE);
  t.setRoster(says, S + 40000, GRACE);
  assert.equal(t.member("y")!.pastries, 0, "not before the grace period: a replayed finish may still be on its way");
  t.setRoster(says, S + 60000, GRACE);
  assert.equal(t.member("y")!.pastries, 2);
});

test("a finish the first roster already counted is not counted twice for long", () => {
  const t = new TableModel("me", 0, S);
  // b finished 10 s before this bar opened: the live roster has the pastry, and the replay brings the finish again.
  const says = [roster("b", { pastries: 2 })];
  t.setRoster(says, S, GRACE);
  t.apply(ev("b", "timer_end", S - 10000, { completed: true }), S + 15000, true);
  assert.equal(t.member("b")!.pastries, 3);
  for (let at = S + 20000; at <= S + 70000; at += 10000) {
    t.setRoster(says, at, GRACE);
  }
  assert.equal(t.member("b")!.pastries, 2);
});

// ---------- echoes ----------

test("echoes fill empty chairs only when the owner is alone, and never for the owner's own seat", () => {
  const t = new TableModel("me", 0, S);
  let scene = t.scene(S, 0, false, ["old-1", "old-2"]);
  assert.deepEqual(scene.seats[1], { echo: true, seatId: "old-1" });
  t.apply(ev("b", "join", S), S, true);
  scene = t.scene(S, 0, false, ["old-1", "old-2"]);
  assert.equal(scene.seats.filter((s) => s !== null && "echo" in s).length, 0);
});
