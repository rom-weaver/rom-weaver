/**
 * A two-player room between two browsers. The host sends the picture and sound of its game, and the friend sends the
 * inputs it holds. Trystero introduces the two browsers over public relays. After that, everything goes straight
 * between them. Nothing here needs a server of the app's own, so two networks that refuse a direct connection cannot
 * play together.
 */
import type { JoinRoomConfig, Room } from "trystero";
import { createLogger } from "../../lib/logging.ts";
import { changedInputs, decodeInputs, encodeInputs, type HeldInputs, sameInputs } from "./netplay-input.ts";

/**
 * - `waiting`: nobody else is in the room yet.
 * - `connected`: the two browsers are connected.
 * - `lost`: they were, and the other one is gone. It can come back.
 * - `unreachable`: they found each other, but no direct connection was possible.
 * - `full`: the room has two players already.
 * - `offline`: no relay could be reached.
 */
type NetplayStatus = "waiting" | "connected" | "lost" | "unreachable" | "full" | "offline";

/** What the friend needs to draw the right on-screen pad. It names no game. */
type NetplayGame = { core: string; wii: boolean };

type OpenRoom = (config: JoinRoomConfig, roomId: string) => Room;

type SessionOptions = {
  roomId: string;
  onStatus: (status: NetplayStatus) => void;
  /** Opens the room. Tests pass their own. */
  openRoom?: OpenRoom;
};

const logger = createLogger("netplay");

const ROOM_CONFIG: JoinRoomConfig = {
  appId: "rom-weaver.com/netplay",
  // A new identity for each room, so nothing is stored and two rooms cannot be linked.
  identity: "none",
  maxUsers: 2,
  relayConfig: { warnOnRelayFailure: false },
  rtcConfig: { iceServers: [{ urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"] }] },
};
const INPUT_ACTION = "pad";
const MAX_VIDEO_BITRATE = 4_000_000;
const MAX_FRAME_RATE = 60;

const traceFailure = (what: string) => (reason: unknown) =>
  logger.trace(`Netplay could not ${what}`, { message: String(reason) });

/** Only a room that is used loads the library. */
const openPublicRoom = async (roomId: string, openRoom?: OpenRoom): Promise<Room> => {
  const open = openRoom ?? (await import("trystero")).joinRoom;
  return open(ROOM_CONFIG, roomId);
};

const connectionOf = (room: Room, peerId: string): RTCPeerConnection | null =>
  room.getPeers()[peerId]?.connection ?? null;

/** A game needs its frame rate more than its sharpness. */
const favorSmoothVideo = async (connection: RTCPeerConnection | null) => {
  for (const sender of connection?.getSenders() ?? []) {
    if (sender.track?.kind !== "video") continue;
    const parameters = sender.getParameters();
    for (const encoding of parameters.encodings ?? []) {
      encoding.maxBitrate = MAX_VIDEO_BITRATE;
      encoding.maxFramerate = MAX_FRAME_RATE;
    }
    await sender.setParameters(Object.assign(parameters, { degradationPreference: "maintain-framerate" }));
  }
};

/** Shows each frame as soon as it arrives. Browsers otherwise hold some back to even out the delay. */
const favorLowDelay = (connection: RTCPeerConnection | null) => {
  for (const receiver of connection?.getReceivers() ?? []) {
    Object.assign(receiver, { jitterBufferTarget: 0, playoutDelayHint: 0 });
  }
};

/** Holds the room for a session that can end before the room is open. */
const startRoom = ({ roomId, onStatus, openRoom }: SessionOptions, begin: (room: Room) => void) => {
  let ended = false;
  let room: Room | undefined;
  const report = (status: NetplayStatus) => {
    if (!ended) onStatus(status);
  };
  const leave = (opened: Room) => void opened.leave().catch(traceFailure("leave the room"));
  openPublicRoom(roomId, openRoom).then(
    (opened) => {
      if (ended) {
        leave(opened);
        return;
      }
      room = opened;
      begin(opened);
    },
    (reason: unknown) => {
      traceFailure("open a room")(reason);
      report("offline");
    },
  );
  return {
    end: () => {
      if (ended) return;
      ended = true;
      if (room) leave(room);
    },
    report,
  };
};

type HostOptions = SessionOptions & {
  game: NetplayGame;
  stream: MediaStream;
  /** One input of the friend changed. */
  onInput: (input: number, value: number) => void;
};

/** Opens a room for one friend. `end` closes it and lets go of everything the friend held. */
const hostNetplay = ({ game, onInput, stream, ...options }: HostOptions): { end: () => void } => {
  let friend: string | undefined;
  let held: HeldInputs = new Map();
  const hold = (next: HeldInputs) => {
    for (const [input, value] of changedInputs(held, next)) onInput(input, value);
    held = next;
  };
  const session = startRoom(options, (room) => {
    room.onError(({ code, message }) => {
      logger.trace("Netplay room reported a problem", { code, message });
      if (friend) return;
      if (code === "peer-connect-failed") session.report("unreachable");
      if (code === "relay-failed") session.report("offline");
    });
    room.onPeerJoin(({ peerId }) => {
      // The room's own limit only advises. A third browser gets no picture, and its inputs are not read.
      if (friend) return;
      friend = peerId;
      session.report("connected");
      room
        .addStream(stream, { metadata: game, target: peerId })
        .then(() => favorSmoothVideo(connectionOf(room, peerId)))
        .catch(traceFailure("send the game"));
    });
    room.onPeerLeave(({ peerId }) => {
      if (peerId !== friend) return;
      friend = undefined;
      hold(new Map());
      session.report("lost");
    });
    room.makeAction(INPUT_ACTION).onMessage((message, { peerId }) => {
      if (peerId === friend) hold(decodeInputs(message));
    });
  });
  return {
    end: () => {
      session.end();
      friend = undefined;
      hold(new Map());
    },
  };
};

/** The game's details come from the other browser. Without good ones the pad is a generic one. */
const readGame = (metadata: unknown): NetplayGame => {
  const { core, wii } = (typeof metadata === "object" && metadata ? metadata : {}) as Record<string, unknown>;
  // Cores are looked up in plain objects, where a name such as `constructor` would find something.
  return { core: typeof core === "string" && !(core in Object.prototype) ? core : "", wii: wii === true };
};

type JoinOptions = SessionOptions & { onGame: (stream: MediaStream, game: NetplayGame) => void };

/** Joins a friend's room as player two. */
const joinNetplay = ({ onGame, ...options }: JoinOptions): { end: () => void; hold: (next: HeldInputs) => void } => {
  let host: string | undefined;
  let held: HeldInputs = new Map();
  let send: (() => void) | undefined;
  const session = startRoom(options, (room) => {
    const action = room.makeAction(INPUT_ACTION);
    send = () => {
      if (!host) return;
      action.send(encodeInputs(held), { target: host }).catch(traceFailure("send an input"));
    };
    room.onError(({ code, message }) => {
      logger.trace("Netplay room reported a problem", { code, message });
      if (host) return;
      if (code === "peer-connect-failed") session.report("unreachable");
      if (code === "relay-failed") session.report("offline");
      if (code === "room-full") session.report("full");
    });
    // Only the host sends a picture, so the picture tells which browser the host is.
    room.onPeerStream((stream, { metadata, peerId }) => {
      host = peerId;
      favorLowDelay(connectionOf(room, peerId));
      onGame(stream, readGame(metadata));
      session.report("connected");
      send?.();
    });
    room.onPeerLeave(({ peerId }) => {
      if (peerId !== host) return;
      host = undefined;
      session.report("lost");
    });
  });
  return {
    end: session.end,
    hold: (next) => {
      if (sameInputs(held, next)) return;
      held = next;
      send?.();
    },
  };
};

export type { NetplayGame, NetplayStatus, OpenRoom };
export { hostNetplay, joinNetplay };
