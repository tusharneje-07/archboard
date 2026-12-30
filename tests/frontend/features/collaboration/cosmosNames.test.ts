import { describe, expect, it } from "vite-plus/test";

import { extractClientIp, resolveDevIdentity } from "../../../../api/collaboration/dev-ws-server";
import {
  COSMOS_OBJECT_NAMES,
  cosmosNameForSeed,
  normalizeIpAddress,
} from "../../../../src/features/collaboration/cosmosNames";

describe("cosmosNames", () => {
  it("normalizes forwarded and IPv6-mapped IP addresses", () => {
    expect(normalizeIpAddress("203.0.113.9, 10.0.0.1")).toBe("203.0.113.9");
    expect(normalizeIpAddress("::ffff:192.168.1.10")).toBe("192.168.1.10");
    expect(normalizeIpAddress("::1")).toBe("127.0.0.1");
    expect(normalizeIpAddress("[2001:db8::1]")).toBe("2001:db8::1");
    expect(normalizeIpAddress("")).toBe("127.0.0.1");
  });

  it("assigns deterministic cosmos object names per seed", () => {
    const first = cosmosNameForSeed("ip-abc123");
    const second = cosmosNameForSeed("ip-abc123");
    expect(first).toBe(second);
    expect(COSMOS_OBJECT_NAMES).toContain(first);
  });
});

describe("guest collaborator identity", () => {
  it("prefers proxy headers for client IP", () => {
    expect(
      extractClientIp({
        headers: {
          "cf-connecting-ip": "198.51.100.4",
          "x-forwarded-for": "203.0.113.9, 10.0.0.1",
        },
        socket: { remoteAddress: "127.0.0.1" },
      }),
    ).toBe("198.51.100.4");

    expect(
      extractClientIp({
        headers: { "x-forwarded-for": "203.0.113.9, 10.0.0.1" },
        socket: { remoteAddress: "127.0.0.1" },
      }),
    ).toBe("203.0.113.9");

    expect(
      extractClientIp({
        headers: {},
        socket: { remoteAddress: "::ffff:10.0.0.2" },
      }),
    ).toBe("10.0.0.2");
  });

  it("assigns unique guest IDs without a seed and stable cosmos identities for the same seed", () => {
    const first = resolveDevIdentity();
    const second = resolveDevIdentity();
    expect(first.userId).toMatch(/^guest-[a-f0-9]{12}$/);
    expect(second.userId).toMatch(/^guest-[a-f0-9]{12}$/);
    expect(first.userId).not.toBe(second.userId);
    expect(first.email).toBe("");
    expect(COSMOS_OBJECT_NAMES).toContain(first.name);

    const alice = resolveDevIdentity("tab-session-alice");
    const aliceReconnect = resolveDevIdentity("tab-session-alice");
    const bob = resolveDevIdentity("tab-session-bob");
    expect(aliceReconnect).toEqual(alice);
    expect(alice.userId).not.toBe(bob.userId);
  });
});
