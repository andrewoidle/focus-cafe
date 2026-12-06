// The focus timer: plain arithmetic on a start time, a length and the pauses.
import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_MINUTES, MIN_MINUTES, coffeeLevel, isDone, minutesLeft, nextDuration, remainingMs, startTimer, togglePause } from "../../bar-app/src/core/timer.ts";

const MIN = 60000;

test("a timer counts down, and a pause stops its clock", () => {
  let t = startTimer(0, 25 * MIN);
  assert.equal(minutesLeft(t, 0), 25);
  t = togglePause(t, 10 * MIN);
  assert.equal(remainingMs(t, 20 * MIN), 15 * MIN);
  t = togglePause(t, 20 * MIN);
  assert.equal(remainingMs(t, 25 * MIN), 10 * MIN);
  assert.equal(isDone(t, 34 * MIN), false);
  assert.equal(isDone(t, 35 * MIN), true);
});

test("the mug drains in thirds, and is full when there is no timer", () => {
  const t = startTimer(0, 25 * MIN);
  assert.equal(coffeeLevel(null, 0), 3);
  assert.equal(coffeeLevel(t, 0), 3);
  assert.equal(coffeeLevel(t, 10 * MIN), 2);
  assert.equal(coffeeLevel(t, 20 * MIN), 1);
  assert.equal(coffeeLevel(t, 25 * MIN), 0);
});

test("the wheel changes the length in 5-minute steps, from 5 minutes to 3 hours", () => {
  assert.equal(nextDuration(25, 1), 30);
  assert.equal(nextDuration(25, -1), 20);
  assert.equal(nextDuration(MIN_MINUTES, -1), 5);
  assert.equal(nextDuration(MAX_MINUTES, 1), 180);
});
