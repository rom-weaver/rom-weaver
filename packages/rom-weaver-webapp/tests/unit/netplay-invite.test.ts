import { describe, expect, it } from "vitest";
import { createNetplayInviteUrl, createNetplayRoomId, readNetplayRoomId } from "../../src/lib/netplay-invite.ts";

describe("netplay invite", () => {
  it("makes a different room each time, and reads it back from the link", () => {
    const roomIds = new Set(Array.from({ length: 50 }, createNetplayRoomId));
    expect(roomIds.size).toBe(50);
    for (const roomId of roomIds) {
      const page = "https://rom-weaver.com/es/rom-emulator?rom=a.nes#console-log";
      const url = new URL(createNetplayInviteUrl(roomId, page));
      expect(`${url.origin}${url.pathname}${url.search}`).toBe("https://rom-weaver.com/es/rom-emulator");
      expect(readNetplayRoomId(url.hash)).toBe(roomId);
    }
  });

  it.each(["", "#netplay=", "#netplay=short", `#netplay=${"a".repeat(23)}`, `#netplay=${"a".repeat(21)}/`, "#weave"])(
    "reads no room from %j",
    (hash) => {
      expect(readNetplayRoomId(hash)).toBeNull();
    },
  );
});
