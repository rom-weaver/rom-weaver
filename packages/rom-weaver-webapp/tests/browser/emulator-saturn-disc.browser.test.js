import { describe, expect, it } from "vitest";
import { browserRuntime } from "../../src/platform/browser/workflow-runtime.ts";
import { loadEmulatorRom } from "../../src/public/react/components/emulator-load-rom.ts";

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

const buildAudioTrack = () =>
  Uint8Array.from({ length: SECTORS * RAW_SECTOR_BYTES }, (_, index) => (index * 29) & 0xff);

const bins = () => [
  new File([buildDataTrack()], "disc (Track 1).bin"),
  new File([buildAudioTrack()], "disc (Track 2).bin"),
];

const cueFile = () =>
  new File(
    [
      'FILE "disc (Track 1).bin" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n' +
        'FILE "disc (Track 2).bin" BINARY\n  TRACK 02 AUDIO\n    INDEX 01 00:00:00\n',
    ],
    "disc.cue",
  );

const compress = async (request, name) => {
  const { output } = await browserRuntime.compression.create({ ...request, outputName: name });
  try {
    const blob = await browserRuntime.publicOutput.getBlob(output);
    return new File([await blob.arrayBuffer()], name);
  } finally {
    await output.dispose();
  }
};

const toChd = () =>
  compress(
    {
      format: "chd",
      romSpecific: {
        chd: {
          imageFiles: bins().map((bin) => ({ fileName: bin.name, source: bin })),
          mode: "cd",
          sourceMode: "cd",
        },
      },
      source: cueFile(),
    },
    "disc.chd",
  );

const toZip = (files) =>
  compress({ entries: files.map((file) => ({ file, fileName: file.name })), format: "zip" }, "disc.zip");

/** The names and bytes of a ZIP whose entries are stored, read from its central directory. */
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

const sources = {
  "a CHD": async () => ({ file: await toChd(), binCount: 2 }),
  "a ZIP of its cue sheet and BINs": async () => ({ file: await toZip([cueFile(), ...bins()]), binCount: 2 }),
  "a CHD inside a ZIP": async () => ({ file: await toZip([await toChd()]), binCount: 1 }),
};

describe.each(Object.keys(sources))("a Saturn disc with an audio track, from %s", (source) => {
  it("reaches the player as a ZIP of its cue sheet and every track", async () => {
    const { file, binCount } = await sources[source]();
    const loaded = await loadEmulatorRom(file, file.name);
    try {
      expect(loaded.platform).toBe("Sega Saturn");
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
