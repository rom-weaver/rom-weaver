import type { Room, RoomError } from "trystero";
import type { OpenRoom } from "../../src/public/react/netplay-session.ts";

type Listener = (...values: never[]) => unknown;
type Member = { emit: (event: string, ...values: unknown[]) => void; peerId: string };

/** Stands in for Trystero: everyone who opens the same room meets there at once. */
const createFakeNetwork = () => {
  const members: Member[] = [];
  let nextId = 0;
  const openRoom: OpenRoom = () => {
    nextId += 1;
    const listeners = new Map<string, Listener[]>();
    const member: Member = {
      emit: (event, ...values) => {
        for (const listener of listeners.get(event) ?? []) listener(...(values as never[]));
      },
      peerId: `peer-${nextId}`,
    };
    const on = (event: string) => (listener: Listener) => {
      listeners.set(event, [...(listeners.get(event) ?? []), listener]);
      return () => undefined;
    };
    const find = (peerId: unknown) => members.find((other) => other.peerId === peerId);
    members.push(member);
    // Never before the caller has its room, like a real network.
    setTimeout(() => {
      for (const other of members) {
        if (other === member) continue;
        other.emit("join", { peerId: member.peerId });
        member.emit("join", { peerId: other.peerId });
      }
    }, 0);
    return {
      addStream: async (stream: unknown, { metadata, target }: { metadata: unknown; target: unknown }) => {
        find(target)?.emit("stream", stream, { metadata, peerId: member.peerId });
      },
      getPeers: () => ({}),
      leave: async () => {
        members.splice(members.indexOf(member), 1);
        for (const other of members) other.emit("leave", { peerId: member.peerId });
      },
      makeAction: (name: string) => ({
        onMessage: on(`action:${name}`),
        send: async (data: unknown, { target }: { target: unknown }) => {
          find(target)?.emit(`action:${name}`, structuredClone(data), { peerId: member.peerId });
        },
      }),
      onError: on("error"),
      onPeerJoin: on("join"),
      onPeerLeave: on("leave"),
      onPeerStream: on("stream"),
    } as unknown as Room;
  };
  return {
    /** Reports a problem to the member who joined at `index`. */
    fail: (index: number, code: RoomError["code"]) => members[index]?.emit("error", { code, message: code }),
    members,
    openRoom,
    /** Sends any message as the member who joined at `from`. */
    send: (from: number, to: number, data: unknown) =>
      members[to]?.emit("action:pad", data, { peerId: members[from]?.peerId }),
  };
};

export { createFakeNetwork };
