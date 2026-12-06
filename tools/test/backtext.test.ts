// The app's words, state by state: what the owner reads on the back screen and which controls the hint names, and
// the café's corner label on the front.
import { test } from "node:test";
import assert from "node:assert/strict";
import { HELP, PAUSED_BLINK_MS, codeText, cornerLabel, countdownWords, demoText, helpText, menuText, pastryWords, shortCountdown, tableText, timerWords } from "../../bar-app/src/core/backtext.ts";
import type { CornerState, TableWords } from "../../bar-app/src/core/backtext.ts";
import { drawLabel, labelWidth } from "../../bar-app/src/core/frontart.ts";
import { startTimer, togglePause } from "../../bar-app/src/core/timer.ts";

/** Alone at a public table in the morning, nothing going on. */
function words(extra: Partial<TableWords> = {}): TableWords {
  return {
    privateTable: false,
    others: 0,
    echoes: 0,
    sky: "morning",
    timer: null,
    paused: false,
    onBreak: false,
    refillMinutes: null,
    notice: "",
    reconnecting: false,
    codeRefused: false,
    regular: "",
    nudged: false,
    invite: null,
    ...extra,
  };
}

const lines = (extra: Partial<TableWords> = {}) => tableText(words(extra)).lines;

test("alone: a quiet morning, first one in, and the hint names the timer and the demo", () => {
  assert.deepEqual(lines(), ["quiet morning,", "first one in", "nobody else here yet", "", "", "turn: timer  BACK: menu, demo"]);
  assert.equal(lines({ sky: "night" })[0], "quiet night,");
  assert.deepEqual(lines({ privateTable: true }).slice(0, 2), ["at your usual table", "just you so far"]);
});

test("alone with a timer: the hint follows the timer (running, paused), not the menu", () => {
  assert.deepEqual(lines({ timer: "25 min left" }), ["at the cafe table", "25 min left", "nobody else here yet", "", "", "press: pause  hold: end"]);
  assert.equal(lines({ timer: "paused, 25 min", paused: true })[5], "press: go on  hold: end");
});

test("on a refill the screen says so and says how to come back, alone or not", () => {
  for (const others of [0, 3]) {
    const l = lines({ onBreak: true, others });
    assert.equal(l[1], "getting a refill");
    assert.equal(l[5], "hold START: back at the table");
  }
  assert.equal(lines({ onBreak: true, refillMinutes: 4 })[1], "refill, 4 min", "a rhythm's refill counts down");
  assert.equal(lines({ onBreak: true, timer: "12 min left" })[1], "12 min left", "a running timer stays in view");
});

test("with company: how many, the regular seen most, and the timer hint", () => {
  assert.deepEqual(lines({ others: 2, regular: "the fox again, 5th day" }), ["at the cafe table", "just sitting", "2 regulars here", "the fox again, 5th day", "", "turn: focus timer"]);
  assert.equal(lines({ others: 1 })[2], "1 regular here");
});

test("silhouettes are explained: regulars who were here earlier", () => {
  assert.equal(lines({ echoes: 1 })[2], "1 regular was here earlier");
  assert.equal(lines({ echoes: 3 })[2], "3 regulars were here earlier");
});

test("\"first one in\" only when the bar knows it", () => {
  assert.equal(lines()[1], "first one in");
  assert.equal(lines({ echoes: 1 })[1], "just you for now");
  assert.equal(lines({ reconnecting: true })[1], "just you for now");
});

test("without the server the screen does not claim to know who is here", () => {
  for (const others of [0, 2]) {
    const l = lines({ reconnecting: true, others, regular: "the fox again, 5th day" });
    assert.equal(l[2], "can't reach the cafe");
    assert.equal(l[3], "reconnecting...");
  }
});

test("a refused table code stays on screen until the setting changes", () => {
  assert.equal(lines({ codeRefused: true })[3], "table code refused: see settings");
});

test("a message of the moment takes the third line", () => {
  assert.equal(lines({ notice: "a donut for you", others: 2 })[2], "a donut for you");
});

test("an invite: asked to join, then waiting for the shared start", () => {
  const invite = { startsInMs: 100000, duration: "50 min", joining: 2, joined: false };
  assert.deepEqual(lines({ others: 1, invite }), ["at the cafe table", "focus together?", "50 min, starts in 2 min", "2 joining", "", "OK: join   or just sit"]);
  assert.deepEqual(lines({ others: 1, invite: { ...invite, joined: true } }).slice(1, 3), ["together in 2 min", "50 min focus, 2 joining"]);
  assert.equal(lines({ others: 1, invite, timer: "10 min left" })[1], "10 min left", "with a timer of one's own, the invite does not interrupt");
});

test("a nudge asks: still with us?", () => {
  assert.deepEqual(lines({ others: 1, nudged: true }).slice(2, 6), ["a regular asks:", "still with us?", "", "any touch: raise your mug"]);
});

test("the menu shows four rows around the cursor and draws the selected row brightest", () => {
  const labels = ["watch the demo", "start your usual table", "how to use", "leave the cafe", "a fifth", "a sixth"];
  const first = menuText(labels, 0);
  assert.equal(first.lines[1], "> watch the demo");
  assert.equal(first.bright, 1);
  const third = menuText(labels, 2);
  assert.equal(third.lines[third.bright], "> how to use");
  const last = menuText(labels, 5);
  assert.equal(last.lines[last.bright], "> a sixth");
  assert.equal(last.lines[1], "  how to use", "the list scrolled");
  assert.equal(menuText(["only", "two"], 1).bright, 2);
});

test("the help scrolls four lines at a time and highlights none", () => {
  const h = helpText(HELP.length - 4);
  assert.equal(h.lines[4], HELP[HELP.length - 1]);
  assert.equal(h.bright, 0);
});

test("the demo says it is a demo, narrates the last event, and counts down a shared start", () => {
  assert.deepEqual(demoText({ focusing: false, caption: "", invite: null }).lines.slice(0, 4), ["DEMO: a recorded table", "just sitting", "regulars arriving", "timers are sped up"]);
  assert.deepEqual(demoText({ focusing: true, caption: "you joined in: mug topped up", invite: { startsInMs: 10000, joining: 2 } }).lines.slice(1, 4), [
    "together in 10 min",
    "you joined in: mug topped up",
    "2 joining",
  ]);
});

test("small words: countdowns, the timer, pastries, the code", () => {
  assert.equal(countdownWords(119000), "2 min");
  assert.equal(countdownWords(62000), "65 s");
  assert.equal(countdownWords(1000), "5 s");
  assert.equal(shortCountdown(119000), "2m");
  assert.equal(shortCountdown(42000), "45s");
  // The sped-up demo, where a second stands for a minute: its minutes, never seconds.
  assert.equal(countdownWords(9200, 1000), "10 min");
  assert.equal(countdownWords(400, 1000), "1 min");
  assert.equal(shortCountdown(9200, 1000), "10m");
  const t = startTimer(0, 25 * 60000);
  assert.equal(timerWords(null, 0), null);
  assert.equal(timerWords(t, 60000), "24 min left");
  assert.equal(timerWords(togglePause(t, 60000), 600000), "paused, 24 min");
  assert.deepEqual([0, 1, 2, 3].map(pastryWords), ["a donut for you", "a cookie for you", "a croissant for you", "another treat for you"]);
  assert.equal(codeText("ABCD2345").lines[1], "ABCD 2345");
});

test("every line is ASCII and short enough for the back screen", () => {
  const all = [
    ...HELP,
    ...lines(),
    ...lines({ others: 5, timer: "paused, 180 min", paused: true, regular: "the bunny again, 123rd day" }),
    ...lines({ echoes: 4, codeRefused: true }),
    ...lines({ onBreak: true, refillMinutes: 15 }),
    ...lines({ others: 5, invite: { startsInMs: 600000, duration: "180 min", joining: 6, joined: false } }),
    ...demoText({ focusing: true, caption: "amber asks: 180 min together?", invite: null }).lines,
  ];
  for (const l of all) {
    assert.match(l, /^[\x20-\x7e]*$/, l);
    assert.ok(l.length <= 32, l);
  }
});

/** Sitting at the table with nothing open and no timer. */
function corner(extra: Partial<CornerState> = {}): CornerState {
  return { overlay: "none", pickerMinutes: 25, minutesLeft: null, paused: false, startsInMs: null, minuteMs: 60000, ...extra };
}

test("the café's corner shows the owner's minutes: while picking, and for as long as the timer runs", () => {
  assert.equal(cornerLabel(corner(), 0), "");
  assert.equal(cornerLabel(corner({ overlay: "picker", pickerMinutes: 50 }), 0), "50");
  assert.equal(cornerLabel(corner({ minutesLeft: 25 }), 0), "25");
  assert.equal(cornerLabel(corner({ minutesLeft: 1 }), 0), "1");
  // Run out, and its end not played yet (the demo's recording): nothing, never a zero.
  assert.equal(cornerLabel(corner({ minutesLeft: 0 }), 0), "");
});

test("a paused timer's minutes blink in the corner", () => {
  const paused = corner({ minutesLeft: 24, paused: true });
  assert.equal(cornerLabel(paused, 10 * PAUSED_BLINK_MS), "24");
  assert.equal(cornerLabel(paused, 11 * PAUSED_BLINK_MS), "");
  assert.equal(cornerLabel(paused, 12 * PAUSED_BLINK_MS), "24");
});

test("the corner counts down to a shared start, and the owner's own running timer comes first", () => {
  assert.equal(cornerLabel(corner({ startsInMs: 42000 }), 0), "45s");
  assert.equal(cornerLabel(corner({ startsInMs: 0 }), 0), "");
  assert.equal(cornerLabel(corner({ startsInMs: 9200, minuteMs: 1000 }), 0), "10m");
  assert.equal(cornerLabel(corner({ startsInMs: 42000, minutesLeft: 10 }), 0), "10");
});

test("the corner says when the back screen has something to read, in letters the pixel font has", () => {
  assert.equal(cornerLabel(corner({ overlay: "first_run" }), 0), "DEMO? OK");
  assert.equal(cornerLabel(corner({ overlay: "menu", minutesLeft: 25 }), 0), "MENU");
  assert.equal(cornerLabel(corner({ overlay: "help" }), 0), "HELP");
  assert.equal(cornerLabel(corner({ overlay: "code", minutesLeft: 25 }), 0), "");
  // A character the font lacks would be drawn as a zero.
  for (const ch of "DEMO? KNUHLP") {
    assert.notDeepEqual(drawLabel(ch), drawLabel("0"), ch);
  }
  assert.equal(labelWidth("DEMO? OK"), 33);
});
