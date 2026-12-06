// The regulars' book: the days the owner sat with each person, kept on the bar only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { BOOK_SIZE, Regulars, SCARF_DAYS, TOGETHER_MS, loadBook, ordinal, regularKey, regularLine } from "../../bar-app/src/core/regulars.ts";

const T = 1_800_000_000_000;
const DAY = 20_000;

test("a day counts after 10 minutes together, once per day", () => {
  const r = new Regulars({});
  assert.equal(r.observe(["fox"], T, DAY), false);
  assert.equal(r.observe(["fox"], T + TOGETHER_MS - 1, DAY), false);
  assert.equal(r.observe(["fox"], T + TOGETHER_MS, DAY), true);
  assert.equal(r.days("fox"), 1);
  assert.equal(r.observe(["fox"], T + 3 * TOGETHER_MS, DAY), false);
  assert.equal(r.days("fox"), 1);
  // The next day, 10 more minutes together make it 2.
  assert.equal(r.observe(["fox"], T + 4 * TOGETHER_MS, DAY + 1), false);
  assert.equal(r.observe(["fox"], T + 5 * TOGETHER_MS, DAY + 1), true);
  assert.equal(r.days("fox"), 2);
});

test("sitting together through midnight earns the new day only after ten more minutes", () => {
  const r = new Regulars({});
  r.observe(["fox"], T, DAY);
  r.observe(["fox"], T + TOGETHER_MS, DAY);
  // Midnight passes, 250 ms later: still one day.
  assert.equal(r.observe(["fox"], T + TOGETHER_MS + 250, DAY + 1), false);
  assert.equal(r.days("fox"), 1);
  assert.equal(r.observe(["fox"], T + 2 * TOGETHER_MS + 250, DAY + 1), true);
  assert.equal(r.days("fox"), 2);
});

test("a day is never counted twice when the clock's day steps back", () => {
  const r = new Regulars({});
  r.observe(["fox"], T, DAY);
  r.observe(["fox"], T + TOGETHER_MS, DAY);
  // The bar's UTC offset changes (travel, daylight saving): its day number goes back one, then forward again.
  r.observe(["fox"], T + 2 * TOGETHER_MS, DAY - 1);
  r.observe(["fox"], T + 3 * TOGETHER_MS, DAY - 1);
  r.observe(["fox"], T + 4 * TOGETHER_MS, DAY);
  r.observe(["fox"], T + 5 * TOGETHER_MS, DAY);
  assert.equal(r.days("fox"), 1);
});

test("leaving the table restarts the 10 minutes; so does an untrusted (empty) table", () => {
  const r = new Regulars({});
  r.observe(["bear"], T, DAY);
  r.observe([], T + 5 * 60000, DAY);
  r.observe(["bear"], T + 6 * 60000, DAY);
  assert.equal(r.observe(["bear"], T + 15 * 60000, DAY), false);
  assert.equal(r.observe(["bear"], T + 16 * 60000, DAY), true);
});

test("the back screen names the regular seen on the most days, from the 2nd day on", () => {
  const r = new Regulars({ [regularKey("fox")]: [5, DAY], [regularKey("frog")]: [2, DAY], [regularKey("bear")]: [1, DAY] });
  assert.deepEqual(r.best(["bear", "frog", "fox"]), { seatId: "fox", days: 5 });
  assert.equal(r.best(["bear"]), null);
  assert.equal(regularLine("fox", 5), "the fox again, 5th day");
  assert.ok(r.days("fox") >= SCARF_DAYS && r.days("frog") < SCARF_DAYS);
});

test("the book keeps the 16 most recent people, as short hashes", () => {
  const r = new Regulars({});
  for (let i = 0; i < BOOK_SIZE + 4; i++) {
    r.observe(["p" + i], T, DAY + i);
    r.observe(["p" + i], T + TOGETHER_MS, DAY + i);
    r.observe([], T + TOGETHER_MS, DAY + i);
  }
  assert.equal(Object.keys(r.book).length, BOOK_SIZE);
  assert.equal(r.days("p0"), 0);
  assert.equal(r.days("p" + (BOOK_SIZE + 3)), 1);
  assert.ok(!JSON.stringify(r.book).includes("p1"));
});

test("a saved book survives junk", () => {
  assert.deepEqual(loadBook(undefined), {});
  assert.deepEqual(loadBook({ a: [3, 9], b: "x", c: [1] }), { a: [3, 9] });
});

test("ordinals", () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 101, 111].map(ordinal), ["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "101st", "111th"]);
});
