// What happens at a table. Every movement of another person's sprite comes from one of these, caused by that person.

/** Every kind of event, in one list: the type below, the server's validation and the bar's own check read it. */
export const EVENT_TYPES = [
  "join",
  "leave",
  "timer_start",
  "timer_end",
  "break_start",
  "break_end",
  "fidget",
  "nod",
  "nudge",
  "invite",
  "invite_join",
] as const;

export type EventType = (typeof EVENT_TYPES)[number];

export interface EventData {
  /** On join: the person's coarse UTC offset, for their window's sky. */
  tzOffsetMin?: number;
  durationSec?: number;
  completed?: boolean;
  toSeatId?: string;
  startsAtMs?: number;
  inviteId?: number;
}

export interface TableEvent {
  /** Server-assigned, increasing: the sync cursor, and how duplicates are recognized. */
  id: number;
  seatId: string;
  type: EventType;
  /** When it happened, on the server's clock (client time corrected for skew). */
  t: number;
  data?: EventData;
}

/** Events that only animate; dropping one under memory pressure loses a twitch, not someone's state. */
export function isCosmetic(type: EventType): boolean {
  return type === "fidget" || type === "nod" || type === "nudge";
}
