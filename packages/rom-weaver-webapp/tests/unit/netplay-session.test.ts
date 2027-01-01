import { describe, expect, it, vi } from "vitest";
import { hostNetplay, joinNetplay, type OpenRoom } from "../../src/public/react/netplay-session.ts";
import { createFakeNetwork } from "./netplay-fake-room.ts";

const roomId = "a".repeat(22);
const stream = {} as MediaStream;
const game = { core: "snes", wii: false };
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

const host = (openRoom: OpenRoom) => {
  const onInput = vi.fn();
  const onStatus = vi.fn();
  return { onInput, onStatus, ...hostNetplay({ game, onInput, onStatus, openRoom, roomId, stream }) };
};
const join = (openRoom: OpenRoom) => {
  const onGame = vi.fn();
  const onStatus = vi.fn();
  return { onGame, onStatus, ...joinNetplay({ onGame, onStatus, openRoom, roomId }) };
};

describe("netplay session", () => {
  it("gives the friend the game and the host the friend's presses", async () => {
    const network = createFakeNetwork();
    const first = host(network.openRoom);
    await settle();
    const second = join(network.openRoom);
    await settle();
    expect(first.onStatus.mock.lastCall).toEqual(["connected"]);
    expect(second.onStatus.mock.lastCall).toEqual(["connected"]);
    expect(second.onGame).toHaveBeenCalledExactlyOnceWith(stream, game);

    second.hold(new Map([[8, 1]]));
    second.hold(new Map([[8, 1]]));
    second.hold(
      new Map([
        [8, 1],
        [3, 1],
      ]),
    );
    second.hold(new Map());
    await settle();
    expect(first.onInput.mock.calls).toEqual([
      [8, 1],
      [3, 1],
      [8, 0],
      [3, 0],
    ]);
  });

  it("sends what was already held when the host appears", async () => {
    const network = createFakeNetwork();
    const second = join(network.openRoom);
    await settle();
    second.hold(new Map([[4, 1]]));
    const first = host(network.openRoom);
    await settle();
    expect(first.onInput.mock.calls).toEqual([[4, 1]]);
  });

  it("lets go of everything when the friend leaves, and takes them back", async () => {
    const network = createFakeNetwork();
    const first = host(network.openRoom);
    await settle();
    const second = join(network.openRoom);
    await settle();
    second.hold(new Map([[7, 1]]));
    await settle();
    second.end();
    expect(first.onInput.mock.lastCall).toEqual([7, 0]);
    expect(first.onStatus.mock.lastCall).toEqual(["lost"]);

    const again = join(network.openRoom);
    await settle();
    expect(first.onStatus.mock.lastCall).toEqual(["connected"]);
    expect(again.onGame).toHaveBeenCalledOnce();
  });

  it("gives a third browser no picture and reads none of its presses", async () => {
    const network = createFakeNetwork();
    const first = host(network.openRoom);
    await settle();
    join(network.openRoom);
    await settle();
    const third = join(network.openRoom);
    await settle();
    expect(third.onGame).not.toHaveBeenCalled();
    network.send(2, 0, [[0, 1]]);
    expect(first.onInput).not.toHaveBeenCalled();
    third.end();
    expect(first.onStatus.mock.lastCall).toEqual(["connected"]);
  });

  it("passes on no input outside the pad", async () => {
    const network = createFakeNetwork();
    const first = host(network.openRoom);
    await settle();
    join(network.openRoom);
    await settle();
    network.send(1, 0, [
      [24, 1],
      [25, 1],
      [0, 1],
    ]);
    expect(first.onInput.mock.calls).toEqual([[0, 1]]);
  });

  it("says why nobody is there", async () => {
    const network = createFakeNetwork();
    const first = host(network.openRoom);
    await settle();
    network.fail(0, "relay-failed");
    expect(first.onStatus.mock.lastCall).toEqual(["offline"]);
    network.fail(0, "peer-connect-failed");
    expect(first.onStatus.mock.lastCall).toEqual(["unreachable"]);
    first.end();

    const second = join(network.openRoom);
    await settle();
    network.fail(0, "room-full");
    expect(second.onStatus.mock.lastCall).toEqual(["full"]);
  });

  it("keeps a working connection's status when another browser fails", async () => {
    const network = createFakeNetwork();
    const first = host(network.openRoom);
    await settle();
    join(network.openRoom);
    await settle();
    network.fail(0, "peer-connect-failed");
    expect(first.onStatus.mock.lastCall).toEqual(["connected"]);
  });

  it("reports a library that does not load", async () => {
    const { onStatus } = join(() => {
      throw new Error("offline");
    });
    await settle();
    expect(onStatus.mock.calls).toEqual([["offline"]]);
  });

  it("leaves a room that opens after the session ended", async () => {
    const network = createFakeNetwork();
    const second = join(network.openRoom);
    second.end();
    await settle();
    expect(network.members).toEqual([]);
    expect(second.onStatus).not.toHaveBeenCalled();
  });

  it.each([undefined, "snes", { core: 4, wii: "yes" }, { core: "constructor" }])(
    "falls back to a generic pad for the details %j",
    async (details) => {
      const network = createFakeNetwork();
      const second = join(network.openRoom);
      await settle();
      network.members[0]?.emit("stream", stream, { metadata: details, peerId: "peer-9" });
      expect(second.onGame).toHaveBeenCalledExactlyOnceWith(stream, { core: "", wii: false });
    },
  );
});
