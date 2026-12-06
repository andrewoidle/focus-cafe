// The simulator: its guard, which keeps it away from production, and its repeatable random numbers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { refuseReason } from "../../sim/guard.ts";
import { rng } from "../../sim/random.ts";

test("the sim runs against local servers", () => {
  for (const url of ["http://127.0.0.1:8787", "http://localhost:8080", "http://[::1]:8787/"]) {
    assert.equal(refuseReason(url, false), null, url);
  }
});

test("the sim refuses any other server unless the dev flag is given", () => {
  assert.match(refuseReason("https://example.com", false)!, /not this computer/);
  assert.match(refuseReason("http://192.168.1.20:8787", false)!, /not this computer/);
  assert.equal(refuseReason("https://staging.example.com", true), null);
});

test("the sim never runs against production, whatever the flags", () => {
  const urls = [
    "https://focus-cafe.fly.dev",
    "http://focus-cafe.fly.dev/",
    "https://FOCUS-CAFE.fly.dev:443",
    "https://cafe-table.fly.dev",
    "https://x.focus-cafe.fly.dev",
    "https://focus-cafe.fly.dev.",
    "https://focus-cafe.fly.dev%2e",
  ];
  for (const url of urls) {
    assert.match(refuseReason(url, true)!, /production/, url);
    assert.match(refuseReason(url, false)!, /production/, url);
  }
  assert.match(refuseReason("nonsense", false)!, /not a URL/);
});

test("the sim's random numbers are uniform from the first draw, even for small seeds", () => {
  for (const seed of [1, 1001, 1004, 2003]) {
    const r = rng(seed);
    const first = Array.from({ length: 10 }, () => r());
    assert.ok(Math.max(...first) > 0.3, `seed ${seed}: first draws ${first.map((x) => x.toFixed(2)).join(",")}`);
    let sum = 0;
    for (let i = 0; i < 5000; i++) {
      sum += r();
    }
    assert.ok(Math.abs(sum / 5000 - 0.5) < 0.03, `seed ${seed}: mean ${sum / 5000}`);
  }
});
