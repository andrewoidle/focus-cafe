// Shared by the tests that need a table: a fixed moment, events numbered like the server's, and a table with people.
import type { EventData, EventType, TableEvent } from "../../bar-app/src/core/events.ts";
import { TableModel } from "../../bar-app/src/core/table.ts";

/** The moment the tests start at. Any fixed time would do. */
export const S = 1_800_000_000_000;

let nextId = 1;

/** An event with the next free id. */
export function ev(seatId: string, type: EventType, t: number, data?: EventData): TableEvent {
  return { id: nextId++, seatId, type, t, data };
}

/** A table the owner ("me") shares with the given people, all already sitting. */
export function tableWith(...others: string[]): TableModel {
  const t = new TableModel("me", 0, S);
  for (const id of others) {
    t.apply(ev(id, "join", S), S, false);
  }
  return t;
}
