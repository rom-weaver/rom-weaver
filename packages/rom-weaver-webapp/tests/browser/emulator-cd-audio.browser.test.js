import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { browserRuntime } from "../../src/platform/browser/workflow-runtime.ts";
import { loadEmulatorRom } from "../../src/public/react/components/emulator-load-rom.ts";
import { disposeEntry, getEmulatorSessionState } from "../../src/public/react/emulator-session-store.ts";
import { EmulatorTestView } from "../../src/public/react/emulator-test-view.tsx";
import { installPatcherTestHooks, mount, selectFileInput } from "./patcher-test-shared.js";

installPatcherTestHooks();

// A made-up two-track disc, extracted and bundled here by the real engine.
const RAW_SECTOR_BYTES = 2352;
const SECTORS = 40;

const buildDataTrack = () => {
  const bytes = new Uint8Array(SECTORS * RAW_SECTOR_BYTES);
  for (let lba = 0; lba < SECTORS; lba += 1) {
    const sector = bytes.subarray(lba * RAW_SECTOR_BYTES, (lba + 1) * RAW_SECTOR_BYTES);
    sector.fill(0xff, 1, 11);
    sector[15] = 1;
  }
  bytes.set(new TextEncoder().encode("SEGA SEGASATURN "), 16);
  return bytes;
};

const buildPlayStationTrack = () => {
  const bytes = buildDataTrack();
  bytes.fill(0, 16, 32);
  for (let lba = 0; lba < SECTORS; lba += 1) bytes[lba * RAW_SECTOR_BYTES + 15] = 2;
  const data = bytes.subarray(16 * RAW_SECTOR_BYTES + 24, 16 * RAW_SECTOR_BYTES + 24 + 2048);
  data.set([1, ...new TextEncoder().encode("CD001"), 1]);
  data.set(new TextEncoder().encode("PLAYSTATION"), 8);
  new DataView(data.buffer, data.byteOffset).setUint32(80, SECTORS, true);
  return bytes;
};

const buildAudioTrack = () =>
  Uint8Array.from({ length: SECTORS * RAW_SECTOR_BYTES }, (_, index) => (index * 29) & 0xff);

const bins = (buildData) => [
  new File([buildData()], "disc (Track 1).bin"),
  new File([buildAudioTrack()], "disc (Track 2).bin"),
];

const cueFile = (mode) =>
  new File(
    [
      `FILE "disc (Track 1).bin" BINARY\n  TRACK 01 ${mode}\n    INDEX 01 00:00:00\n` +
        'FILE "disc (Track 2).bin" BINARY\n  TRACK 02 AUDIO\n    INDEX 01 00:00:00\n',
    ],
    "disc.cue",
  );

const saturn = { buildData: buildDataTrack, mode: "MODE1/2352" };
const playStation = { buildData: buildPlayStationTrack, mode: "MODE2/2352" };

const compress = async (request, name) => {
  const { output } = await browserRuntime.compression.create({ ...request, outputName: name });
  try {
    const blob = await browserRuntime.publicOutput.getBlob(output);
    return new File([await blob.arrayBuffer()], name);
  } finally {
    await output.dispose();
  }
};

const toChd = ({ buildData, mode }) =>
  compress(
    {
      format: "chd",
      romSpecific: {
        chd: {
          imageFiles: bins(buildData).map((bin) => ({ fileName: bin.name, source: bin })),
          mode: "cd",
          sourceMode: "cd",
        },
      },
      source: cueFile(mode),
    },
    "disc.chd",
  );

const toZip = (files) =>
  compress({ entries: files.map((file) => ({ file, fileName: file.name })), format: "zip" }, "disc.zip");

/** The names and bytes of a stored ZIP, read from its central directory. */
const readStoredZip = async (blob) => {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const entries = new Map();
  for (let offset = 0; offset + 46 <= bytes.length; offset += 1) {
    if (view.getUint32(offset, true) !== 0x02014b50) continue;
    const size = view.getUint32(offset + 24, true);
    const nameLength = view.getUint16(offset + 28, true);
    const header = view.getUint32(offset + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
    const start = header + 30 + view.getUint16(header + 26, true) + view.getUint16(header + 28, true);
    expect(view.getUint16(offset + 10, true)).toBe(0);
    entries.set(name, bytes.subarray(start, start + size));
  }
  return entries;
};

const fromCueAndBins = async ({ buildData, mode }) => ({
  file: await toZip([cueFile(mode), ...bins(buildData)]),
  binCount: 2,
});
const fromZippedChd = async (disc) => ({ file: await toZip([await toChd(disc)]), binCount: 1 });

// A PlayStation CHD on its own goes to the core as it is. So only Saturn bundles one.
const cases = [
  ["Sega Saturn", "a CHD", async () => ({ file: await toChd(saturn), binCount: 2 })],
  ["Sega Saturn", "a ZIP of its cue sheet and BINs", () => fromCueAndBins(saturn)],
  ["Sega Saturn", "a CHD inside a ZIP", () => fromZippedChd(saturn)],
  ["Sony PlayStation", "a ZIP of its cue sheet and BINs", () => fromCueAndBins(playStation)],
  ["Sony PlayStation", "a CHD inside a ZIP", () => fromZippedChd(playStation)],
];

describe.each(cases)("a %s disc with an audio track, from %s", (platform, _source, build) => {
  it("reaches the player as a ZIP of its cue sheet and every track", async () => {
    const { file, binCount } = await build();
    const loaded = await loadEmulatorRom(file, file.name);
    try {
      expect(loaded.platform).toBe(platform);
      expect(loaded.fileName).toBe("disc.zip");

      const entries = await readStoredZip(loaded.blob);
      const names = [...entries.keys()];
      const cues = names.filter((name) => name.endsWith(".cue"));
      const tracks = names.filter((name) => name.endsWith(".bin"));
      expect(cues).toHaveLength(1);
      expect(tracks).toHaveLength(binCount);
      const sheet = new TextDecoder().decode(entries.get(cues[0]));
      expect(sheet).toContain("TRACK 02 AUDIO");
      for (const track of tracks) expect(sheet).toContain(`FILE "${track}" BINARY`);
      expect(tracks.reduce((total, name) => total + entries.get(name).length, 0)).toBe(2 * SECTORS * RAW_SECTOR_BYTES);
    } finally {
      await loaded.release?.();
    }
  }, 60_000);
});

const COOKED_SECTOR_BYTES = 2048;

/** A one-track disc of 2048-byte sectors, which a CD CHD keeps as MODE1/2048. */
const toCookedSaturnChd = () => {
  const bytes = new Uint8Array(SECTORS * COOKED_SECTOR_BYTES);
  bytes.set(new TextEncoder().encode("SEGA SEGASATURN "));
  const bin = new File([bytes], "disc.bin");
  return compress(
    {
      format: "chd",
      romSpecific: { chd: { imageFiles: [{ fileName: bin.name, source: bin }], mode: "cd", sourceMode: "cd" } },
      source: new File(['FILE "disc.bin" BINARY\n  TRACK 01 MODE1/2048\n    INDEX 01 00:00:00\n'], "disc.cue"),
    },
    "disc.chd",
  );
};

/** A PSP image, known by the `PSP_GAME` folder in its root, as `chdman createdvd` would store it. */
const toPspDvdChd = () => {
  const bytes = new Uint8Array(SECTORS * COOKED_SECTOR_BYTES);
  const view = new DataView(bytes.buffer);
  const text = (offset, value) => bytes.set(new TextEncoder().encode(value), offset);
  const directory = (offset, name) => {
    bytes[offset] = 33 + name.length + ((name.length + 1) % 2);
    view.setUint32(offset + 2, 20, true);
    view.setUint32(offset + 10, COOKED_SECTOR_BYTES, true);
    bytes[offset + 25] = 2;
    bytes[offset + 32] = name.length;
    text(offset + 33, name);
  };
  const descriptor = 16 * COOKED_SECTOR_BYTES;
  text(descriptor, "\u0001CD001\u0001");
  text(descriptor + 8, "PSP GAME");
  view.setUint32(descriptor + 80, SECTORS, true);
  view.setUint16(descriptor + 128, COOKED_SECTOR_BYTES, true);
  directory(descriptor + 156, "\0");
  directory(20 * COOKED_SECTOR_BYTES, "PSP_GAME");
  return compress(
    { format: "chd", romSpecific: { chd: { mode: "dvd", sourceMode: "dvd" } }, source: new File([bytes], "disc.iso") },
    "disc.chd",
  );
};

it.each([
  ["a DVD CHD of a PSP game", toPspDvdChd, "Sony Playstation Portable"],
  ["a CD CHD of one MODE1/2048 track", toCookedSaturnChd, "Sega Saturn"],
])(
  "%s reaches the player as an ISO",
  async (_label, build, platform) => {
    const file = await build();
    const loaded = await loadEmulatorRom(file, file.name);
    try {
      expect(loaded.platform).toBe(platform);
      expect(loaded.fileName).toMatch(/\.iso$/);
      expect(loaded.blob.size).toBe(SECTORS * COOKED_SECTOR_BYTES);
    } finally {
      await loaded.release?.();
    }
  },
  60_000,
);

it("the Emulator page splits a CHD on its own into tracks without asking", async () => {
  mount(createElement(EmulatorTestView));
  const input = () => document.getElementById("emulator-test-file-input");
  await expect.poll(input).not.toBeNull();
  selectFileInput(input(), await toChd(saturn));
  const dialog = () => document.querySelector(".select-modal");
  const entry = () => getEmulatorSessionState().entries[0];
  try {
    await expect.poll(() => Boolean(entry() || dialog()), { timeout: 30_000 }).toBe(true);
    expect(dialog()).toBeNull();
    expect(entry().fileName).toBe("disc.zip");
  } finally {
    for (const { id } of getEmulatorSessionState().entries) disposeEntry(id);
  }
}, 60_000);

const TRACK_NAMES = ["Game (Track 1).bin", "Game (Track 2).bin"];
const sheetNaming = (prefix) =>
  `FILE "${prefix}${TRACK_NAMES[0]}" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n` +
  `FILE "${prefix}${TRACK_NAMES[1]}" BINARY\n  TRACK 02 AUDIO\n    INDEX 01 00:00:00\n`;

describe.each([
  ["by Windows paths", "C:\\rips\\", "", ""],
  ["from another folder", "", "sheet/", "tracks/"],
])("a Saturn disc whose cue sheet names its tracks %s", (_label, prefix, cueFolder, trackFolder) => {
  it("reaches the player with every track intact under the names in the sheet", async () => {
    const tracks = [buildDataTrack(), buildAudioTrack()];
    const file = await toZip([
      new File([sheetNaming(prefix)], `${cueFolder}disc.cue`),
      ...tracks.map((bytes, index) => new File([bytes], `${trackFolder}${TRACK_NAMES[index]}`)),
    ]);
    const loaded = await loadEmulatorRom(file, file.name);
    try {
      expect(loaded.fileName).toBe("disc.zip");
      const entries = await readStoredZip(loaded.blob);
      const cue = [...entries.keys()].find((name) => name.endsWith(".cue"));
      const sheet = new TextDecoder().decode(entries.get(cue));
      const named = [...sheet.matchAll(/^FILE "(.+)" BINARY$/gm)].map((match) => match[1]);
      // The other entry is the playlist that lists the sheet.
      const files = [...entries.keys()].filter((name) => !name.endsWith(".m3u"));
      expect(new Set(files)).toEqual(new Set([cue, ...named]));
      expect(named).toHaveLength(tracks.length);
      for (const [index, name] of named.entries()) {
        // `toEqual` on arrays this long takes minutes to report a difference.
        expect(entries.get(name).length).toBe(tracks[index].length);
        expect(entries.get(name).every((byte, offset) => byte === tracks[index][offset])).toBe(true);
      }
    } finally {
      await loaded.release?.();
    }
  }, 60_000);
});
