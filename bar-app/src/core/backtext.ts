// The app's words. The back screen gets six short lines for every state the app can be in. The café on the front
// gets one small corner label, so an owner who watches the café sees their minutes and knows when the back screen
// has something to read.
// Pure: the app describes its state, this file chooses the words, so every screen is tested without a bar.
// Lines are ASCII and short: the screen is 160 px wide, and its right 12 px belong to the firmware's status bar.

import type { Sky } from "./frontart.ts";
import { DEMO_MINUTE_MS } from "./demo.ts";
import { minutesLeft } from "./timer.ts";
import type { FocusTimer } from "./timer.ts";

/** A header, the state (large on most screens), three lines of detail, and a hint about the controls. */
export type Lines = [string, string, string, string, string, string];

export interface BackText {
  lines: Lines;
  /** The second line is the large state line. False for lists (the menu, the help). */
  big: boolean;
  /** The line drawn brightest (1 to 4), or 0 for none. */
  bright: number;
}

/** How many list rows fit between the header and the hint. */
const ROWS = 4;

export const HELP = [
  "turn: pick a focus length",
  "press: start, pause",
  "hold press: end early",
  "START: raise your mug",
  "hold START: get a refill",
  "any touch: a small fidget",
  "BACK: menu, again: leave",
  "menu: start a timer",
  "together, or nudge a",
  "sleepy regular",
  "3 days with someone:",
  "they get a scarf",
  "focus is optional:",
  "just sitting is fine",
];

/** The treats of a day, in the order they appear on the plate. */
const PASTRY_NAMES = ["a donut", "a cookie", "a croissant"];

/** What the owner is told when a session ends: "a donut for you". `already` is how many they had before. */
export function pastryWords(already: number): string {
  return (PASTRY_NAMES[already] ?? "another treat") + " for you";
}

/**
 * A calm countdown: whole minutes, then 5-second steps for the last minute and a half. In the sped-up demo a second
 * stands for a minute (`minuteMs` 1000), so it counts whole minutes only.
 */
export function countdownWords(ms: number, minuteMs: number = 60000): string {
  if (ms > 90000 || minuteMs !== 60000) {
    return Math.ceil(ms / minuteMs) + " min";
  }
  return Math.max(5, Math.ceil(ms / 5000) * 5) + " s";
}

/** The front's tiny countdown to a shared start: "2m", "45s". */
export function shortCountdown(ms: number, minuteMs: number = 60000): string {
  return countdownWords(ms, minuteMs).replace(" min", "m").replace(" s", "s");
}

/** What is open over the table: the picker's minutes, or one of the back screen's lists and messages. */
export type Overlay = "none" | "picker" | "menu" | "help" | "first_run" | "code" | "nudge";

export interface CornerState {
  overlay: Overlay;
  pickerMinutes: number;
  /** Whole minutes left on the owner's timer, or null with no timer. */
  minutesLeft: number | null;
  paused: boolean;
  /** Until a shared start the table was invited to, or null. */
  startsInMs: number | null;
  /** A minute: 60000, or 1000 in the sped-up demo. */
  minuteMs: number;
}

/** A paused timer's minutes blink: this long shown, this long hidden. */
export const PAUSED_BLINK_MS = 1000;

/**
 * The café's corner label (front display, top left), for an owner who watches the café and not the back screen:
 * "DEMO? OK" while the first launch offers the demo, "MENU" and "HELP" while the back screen shows those, the
 * picker's minutes, the minutes left on the owner's timer (blinking while paused), the countdown to a shared start.
 */
export function cornerLabel(s: CornerState, nowMs: number): string {
  switch (s.overlay) {
    case "first_run":
      return "DEMO? OK";
    case "menu":
      return "MENU";
    case "help":
      return "HELP";
    case "picker":
      return String(s.pickerMinutes);
    case "code":
      return "";
  }
  if (s.minutesLeft !== null && s.minutesLeft > 0) {
    const hidden = s.paused && Math.floor(nowMs / PAUSED_BLINK_MS) % 2 === 1;
    return hidden ? "" : String(s.minutesLeft);
  }
  return s.startsInMs !== null && s.startsInMs > 0 ? shortCountdown(s.startsInMs, s.minuteMs) : "";
}

/** "12 min left", "paused, 12 min", or null with no timer. Whole minutes: calm, no ticking seconds. */
export function timerWords(t: FocusTimer | null, nowMs: number): string | null {
  if (t === null) {
    return null;
  }
  return t.pausedAtMs !== null ? "paused, " + minutesLeft(t, nowMs) + " min" : minutesLeft(t, nowMs) + " min left";
}

// ---------- overlays ----------

export function menuText(labels: string[], index: number): BackText {
  const top = Math.max(0, Math.min(index - (ROWS - 1), labels.length - ROWS));
  const lines: Lines = ["menu", "", "", "", "", "turn, press OK. BACK: leave"];
  for (let i = 0; i < ROWS && top + i < labels.length; i++) {
    lines[1 + i] = (top + i === index ? "> " : "  ") + labels[top + i];
  }
  return { lines, big: false, bright: 1 + index - top };
}

/** The last line of the help that can be at the top of the screen. */
export const HELP_LAST_TOP = HELP.length - ROWS;

export function helpText(top: number): BackText {
  const lines: Lines = ["how to use", "", "", "", "", "turn: more   press: close"];
  for (let i = 0; i < ROWS; i++) {
    lines[1 + i] = HELP[top + i] ?? "";
  }
  return { lines, big: false, bright: 0 };
}

/** A table code the way it is read out: "ABCD EFGH". */
export function spacedCode(code: string): string {
  return code.slice(0, 4) + " " + code.slice(4);
}

export function codeText(code: string): BackText {
  return {
    lines: ["your usual table", spacedCode(code), "friends: type it in the", "settings on their bar's", "web page (Apps tab)", "any key: close"],
    big: true,
    bright: 1,
  };
}

/** Choosing whom to nudge: `sleepy` people have sat still a long while. */
export function nudgeText(sleepy: number): BackText {
  return {
    lines: [
      "nudge a sleepy regular",
      "still with us?",
      sleepy === 1 ? "one regular has sat still" : sleepy + " have sat still a while:",
      sleepy === 1 ? "for a while (marked)" : "turn to choose (marked)",
      "",
      "OK: send   BACK: cancel",
    ],
    big: true,
    bright: 1,
  };
}

export function firstRunText(): BackText {
  return {
    lines: ["welcome to the cafe", "watch a demo?", "a 2 min recorded table", "of regulars, labeled DEMO", "", "OK: watch   any other: skip"],
    big: true,
    bright: 1,
  };
}

export function pickerText(minutes: number): BackText {
  return { lines: ["at the cafe table", "focus " + minutes + " min?", "turn: change", "press: start", "", "focus is optional"], big: true, bright: 1 };
}

// ---------- the demo ----------

export interface DemoWords {
  /** The demo's "you" has a timer running. */
  focusing: boolean;
  /** Narration of the last event, with the regular's name: "amber raised a mug to the table". "" before the first. */
  caption: string;
  /** A shared start that has not happened yet, counted in the demo's sped-up minutes. */
  invite: { startsInMs: number; joining: number } | null;
}

export function demoText(v: DemoWords): BackText {
  return {
    lines: [
      "DEMO: a recorded table",
      v.invite !== null ? "together in " + countdownWords(v.invite.startsInMs, DEMO_MINUTE_MS) : v.focusing ? "focusing" : "just sitting",
      v.caption === "" ? "regulars arriving" : v.caption,
      v.invite !== null ? v.invite.joining + " joining" : "timers are sped up",
      "",
      "BACK: menu",
    ],
    big: true,
    bright: 1,
  };
}

// ---------- the table ----------

export interface TableWords {
  privateTable: boolean;
  /** Other people at the table now. */
  others: number;
  /** Silhouettes on the front: people who sat here earlier and have gone (shown only when alone). */
  echoes: number;
  /** The owner's window, for "quiet morning". */
  sky: Sky;
  /** timerWords(): the owner's timer, or null. */
  timer: string | null;
  paused: boolean;
  /** Away for a refill. In a repeating rhythm the refill ends by itself: `refillMinutes` is what is left of it. */
  onBreak: boolean;
  refillMinutes: number | null;
  /** A message of the moment ("a donut for you"): it takes the third line while it lasts. */
  notice: string;
  /** The server did not answer the last sync. */
  reconnecting: boolean;
  /** The table code in the settings was refused: the owner sits at a public table. */
  codeRefused: boolean;
  /** regularLine(): "the fox again, 5th day", or "". */
  regular: string;
  /** Someone asked the owner "still with us?" and no touch has answered yet. */
  nudged: boolean;
  /** An invitation to start together that has not started yet. */
  invite: { startsInMs: number; duration: string; joining: number; joined: boolean } | null;
}

const QUIET: Record<Sky, string> = { morning: "quiet morning,", day: "quiet day,", evening: "quiet evening,", night: "quiet night," };

export function tableText(v: TableWords): BackText {
  const where = v.privateTable ? "at your usual table" : "at the cafe table";
  const status = v.reconnecting ? "reconnecting..." : v.codeRefused ? "table code refused: see settings" : "";
  let lines: Lines;
  if (v.nudged) {
    lines = [where, v.timer ?? "just sitting", "a regular asks:", "still with us?", "", "any touch: raise your mug"];
  } else if (v.invite !== null && v.invite.joined) {
    lines = [where, "together in " + countdownWords(v.invite.startsInMs), v.invite.duration + " focus, " + v.invite.joining + " joining", status, "", "the timer starts by itself"];
  } else if (v.invite !== null && v.timer === null) {
    lines = [where, "focus together?", v.invite.duration + ", starts in " + countdownWords(v.invite.startsInMs), v.invite.joining + " joining", "", "OK: join   or just sit"];
  } else {
    lines = [quietOr(where, v), doing(v), company(v), status !== "" ? status : v.regular, "", hint(v)];
  }
  return { lines, big: true, bright: 1 };
}

/** Alone at a public table with nothing going on, the header is the hour: "quiet morning,". */
function quietOr(where: string, v: TableWords): string {
  return v.others === 0 && !v.privateTable && v.timer === null && !v.onBreak ? QUIET[v.sky] : where;
}

/** The large line: what the owner is doing. */
function doing(v: TableWords): string {
  if (v.timer !== null) {
    return v.timer;
  }
  if (v.onBreak) {
    return v.refillMinutes !== null ? "refill, " + v.refillMinutes + " min" : "getting a refill";
  }
  if (v.others > 0) {
    return "just sitting";
  }
  if (v.privateTable) {
    return "just you so far";
  }
  // "First one in" only when the bar knows it: nobody sat here earlier today, and the server answers.
  return v.echoes > 0 || v.reconnecting ? "just you for now" : "first one in";
}

/** Who else is here, as far as the bar knows. Without the server it does not know, and says so. */
function company(v: TableWords): string {
  if (v.notice !== "") {
    return v.notice;
  }
  if (v.reconnecting) {
    return "can't reach the cafe";
  }
  if (v.others > 0) {
    return v.others + (v.others === 1 ? " regular here" : " regulars here");
  }
  if (v.echoes > 0) {
    return v.echoes === 1 ? "1 regular was here earlier" : v.echoes + " regulars were here earlier";
  }
  return "nobody else here yet";
}

/** The controls that matter in this state. */
function hint(v: TableWords): string {
  if (v.onBreak) {
    return "hold START: back at the table";
  }
  if (v.timer !== null) {
    return v.paused ? "press: go on  hold: end" : "press: pause  hold: end";
  }
  return v.others === 0 ? "turn: timer  BACK: menu, demo" : "turn: focus timer";
}
