// Sample scene states, shared by the renderer's snapshot tests and the PNG snapshot script.
import type { SceneState, SeatView } from "../bar-app/src/core/scene.ts";

/** 2026-12-04 15:00 UTC: day in New York (10:00) and Berlin (16:00), evening in Moscow (18:00), night in Tokyo (00:00). */
export const T0 = Date.UTC(2026, 11, 4, 15, 0, 0);

function seat(seatId: string, tz: number | null, extra: Partial<SeatView> = {}): SeatView {
  return { seatId, tzOffsetMin: tz, inChair: true, coffee: 3, anim: null, sleepy: false, ...extra };
}

const NY = -300;

export const SAMPLES: Record<string, { state: SceneState; t: number }> = {
  alone: {
    state: { seats: [seat("me-0001", NY), null, null, null, null, null], ownTzOffsetMin: NY, privateTable: false },
    // Ten seconds after the cat moved: asleep, as it is most of the time.
    t: T0 + 10000,
  },
  "alone-with-echoes": {
    state: { seats: [seat("me-0001", NY), { echo: true, seatId: "regular-amber" }, null, { echo: true, seatId: "regular-fig" }, null, null], ownTzOffsetMin: NY, privateTable: false },
    t: T0,
  },
  "full-table": {
    state: {
      seats: [
        seat("me-0001", NY, { pastries: 2 }),
        seat("regular-amber", 60),
        seat("regular-basil", -480),
        seat("regular-cocoa", 540, { coffee: 2, pastries: 1 }),
        seat("regular-dune", 0, { coffee: 1 }),
        seat("regular-elm", 330, { pastries: 3 }),
      ],
      ownTzOffsetMin: NY,
      privateTable: false,
    },
    t: T0,
  },
  "full-table-inhale": {
    state: {
      seats: [
        seat("me-0001", NY),
        seat("regular-amber", 60),
        seat("regular-basil", -480),
        seat("regular-cocoa", 540, { coffee: 2 }),
        seat("regular-dune", 0, { coffee: 1 }),
        seat("regular-elm", 330),
      ],
      ownTzOffsetMin: NY,
      privateTable: false,
    },
    t: T0 + 1700,
  },
  "two-people": {
    state: { seats: [seat("me-0001", NY), seat("regular-amber", 60), null, null, null, null], ownTzOffsetMin: NY, privateTable: false },
    t: T0,
  },
  "fidget-nod-refill": {
    state: {
      seats: [
        seat("me-0001", NY, { anim: { type: "nod", startMs: T0 - 800 } }),
        seat("regular-amber", 60, { anim: { type: "fidget", startMs: T0 - 100 } }),
        seat("regular-basil", -480, { inChair: false, coffee: 0 }),
        seat("regular-cocoa", 540, { anim: { type: "clink", startMs: T0 - 800 } }),
        seat("regular-dune", 0, { inChair: false, coffee: 0, anim: { type: "walk_out", startMs: T0 - 700 } }),
        seat("regular-elm", 330, { anim: { type: "stretch", startMs: T0 - 500 } }),
      ],
      ownTzOffsetMin: NY,
      privateTable: false,
    },
    t: T0,
  },
  "sleepy-and-private": {
    state: {
      seats: [seat("me-0001", NY), seat("regular-amber", 60, { sleepy: true }), seat("regular-basil", -480), null, null, null],
      ownTzOffsetMin: NY,
      privateTable: true,
    },
    t: T0,
  },
  demo: {
    state: {
      seats: [
        seat("me-0001", NY, { pastries: 1 }),
        seat("regular-amber", 60, { scarf: true }),
        seat("regular-basil", 180),
        seat("regular-cocoa", 540, { coffee: 2 }),
        seat("regular-dune", 0),
        seat("regular-elm", 330),
      ],
      ownTzOffsetMin: NY,
      privateTable: false,
      label: "demo",
      count: "2m",
    },
    t: T0,
  },
  opening: {
    state: {
      seats: [seat("me-0001", NY, { anim: { type: "walk_in", startMs: T0 + 1000 } }), null, null, null, null, null],
      ownTzOffsetMin: NY,
      privateTable: false,
      lightsOn: 3,
    },
    t: T0,
  },
  "private-nudge": {
    state: {
      seats: [seat("me-0001", NY), seat("regular-amber", 60, { sleepy: true }), null, null, null, null],
      ownTzOffsetMin: NY,
      privateTable: true,
      label: "lock",
      pick: 1,
    },
    t: T0,
  },
  "table-code": {
    state: { seats: [seat("me-0001", NY), null, null, null, null, null], ownTzOffsetMin: NY, privateTable: true, label: "lock", cover: true },
    t: T0,
  },
};
