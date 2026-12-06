// The key a network address is rate-limited under. The limits themselves are tested through the routes that use
// them: register.test.ts, sync.test.ts and privateTables.test.ts.
import { describe, expect, test } from "vitest";
import { addressKey } from "../src/app.ts";

describe("the address a caller is counted under", () => {
  test("an IPv4 address counts as itself, also when it is written as IPv6", () => {
    expect(addressKey("203.0.113.7")).toBe("203.0.113.7");
    expect(addressKey("::ffff:203.0.113.7")).toBe("203.0.113.7");
    expect(addressKey("::ffff:cb00:7107")).toBe("203.0.113.7");
  });

  test("every IPv6 address of one /64 counts as the same caller, however it is written", () => {
    const same = ["2001:db8:1:2::1", "2001:db8:1:2:aaaa:bbbb:cccc:dddd", "2001:0DB8:0001:0002::ffff", "2001:db8:1:2::203.0.113.7"];
    expect(new Set(same.map(addressKey))).toEqual(new Set(["2001:db8:1:2::/64"]));
    expect(addressKey("2001:db8:1:3::1")).toBe("2001:db8:1:3::/64");
    expect(addressKey("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(addressKey("::1")).toBe("0:0:0:0::/64");
  });

  test("anything that is not an address is left as it is", () => {
    expect(addressKey("")).toBe("");
    expect(addressKey("unknown")).toBe("unknown");
  });
});
