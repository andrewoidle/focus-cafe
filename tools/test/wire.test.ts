// The wire format: what crosses between a bar and the server, and what a bar does with an answer it cannot trust.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { EventData } from "../../bar-app/src/core/events.ts";
import { dataFromWire, dataToWire, eventFromWire, normalizeCode } from "../../bar-app/src/core/wire.ts";
import type { WireEvent } from "../../bar-app/src/core/wire.ts";

test("event data survives the trip to the wire and back", () => {
  const data: EventData = { tzOffsetMin: -300, durationSec: 1500, completed: true, toSeatId: "abc", startsAtMs: 123456, inviteId: 7 };
  assert.deepEqual(dataFromWire(dataToWire(data)), data);
  assert.equal(dataToWire(undefined), undefined);
  assert.deepEqual(dataFromWire({ dur: 60 }), { durationSec: 60 });
});

test("a downloaded event becomes a table event", () => {
  assert.deepEqual(eventFromWire({ i: 9, s: "seat", y: "timer_start", t: 1000, d: { dur: 1500 } }), { id: 9, seatId: "seat", type: "timer_start", t: 1000, data: { durationSec: 1500 } });
});

test("a malformed event is dropped, never played", () => {
  const good = { i: 9, s: "seat", y: "fidget", t: 1000 };
  const broken: unknown[] = [
    { ...good, t: undefined },
    { ...good, s: undefined },
    { ...good, i: "9" },
    { ...good, y: "explode" },
    null,
    "fidget",
  ];
  for (const b of broken) {
    assert.equal(eventFromWire(b as WireEvent), null, JSON.stringify(b));
  }
  assert.equal(eventFromWire({ ...good, d: null } as unknown as WireEvent)!.data, undefined, "data: null is no data");
});

test("a typed table code is normalized: upper case, no spaces or dashes, only the code alphabet", () => {
  assert.equal(normalizeCode("abcd efgh"), "ABCDEFGH");
  assert.equal(normalizeCode("ABCD-2345"), "ABCD2345");
  assert.equal(normalizeCode("ABCD234"), "", "too short");
  assert.equal(normalizeCode("ABCD0000"), "", "0 is not in the alphabet (it reads as O)");
});
