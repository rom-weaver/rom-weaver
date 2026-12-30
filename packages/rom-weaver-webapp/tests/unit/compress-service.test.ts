import { describe, expect, it, vi } from "vitest";
import type { WorkflowRuntime } from "../../src/types/workflow-runtime-adapter.ts";
import type { ApplyWorkflowOptions, PublicOutput } from "../../src/types/workflow-runtime-types.ts";
import {
  compressFiles,
  ContainerInputRejectedError,
  extractCompressEntries,
  getCompressFormats,
  getDefaultCompressFormat,
  isOpenableCompressInput,
  listCompressInput,
  validateCompressInputs,
} from "../../src/webapp/compress-service.ts";

const file = (name: string, contents: string | Uint8Array = "rom") => new File([contents], name);
const options = (compression: "zip" | "7z" | "chd" | "pbp" | "rvz" | "z3ds"): ApplyWorkflowOptions => ({
  output: { compression, container: { profile: "low", zipCodec: "deflate" }, outputName: "release" },
  signal: new AbortController().signal,
  workers: { threads: 3 },
});
const formatsOf = async (files: File[], loadRuntime?: () => Promise<WorkflowRuntime>) =>
  getCompressFormats(await validateCompressInputs(files, loadRuntime));
const makeRuntime = () => {
  const cleanup = vi.fn(async () => undefined);
  const output = {
    cleanup,
    dispose: vi.fn(async () => undefined),
    fileName: "release.chd",
    path: "/output/release.chd",
    saveAs: vi.fn(async () => undefined),
    size: 4,
    vfs: { normalizePath: (path: string) => path },
  } as unknown as PublicOutput;
  const create = vi.fn<NonNullable<WorkflowRuntime["compression"]["create"]>>(async () => ({ output }));
  const createSource = vi.fn(async () => ({ ...output }));
  const runtime = { compression: { create }, output: { createSource } } as unknown as WorkflowRuntime;
  return { cleanup, create, createSource, output, runtime };
};

describe("compress service", () => {
  it.each(["zip", "7z"] as const)(
    "preserves every %s entry name and byte source with a renamed output",
    async (format) => {
      const inputs = [
        file("game.zip", "archive"),
        file("fix.bps", "patch"),
        file("disc.cue", 'FILE "track.bin" BINARY\r\n'),
      ];
      const { create, output, runtime } = makeRuntime();
      const requested = options(format);
      const input = inputs[0];
      if (!input) throw new Error("Compression input fixture is missing");
      const read = vi.spyOn(input, "arrayBuffer");

      await expect(compressFiles(inputs, requested, runtime)).resolves.toBe(output);

      const request = create.mock.calls[0]?.[0] as unknown as Parameters<
        NonNullable<WorkflowRuntime["compression"]["create"]>
      >[0];
      expect(request.entries?.map((entry) => entry.filename)).toEqual(inputs.map(({ name }) => name));
      expect(request.entries?.map((entry) => entry.file)).toEqual(inputs);
      expect(request.options).toMatchObject({
        outputName: `release.${format}`,
        signal: requested.signal,
        threads: 3,
        zipCodec: "deflate",
        compressionProfile: "low",
      });
      expect(read).not.toHaveBeenCalled();
      expect(output.dispose).not.toHaveBeenCalled();
    },
  );

  it("preserves a single archive member's name when the archive has another name", async () => {
    const source = file("fix.bps");
    const { create, runtime } = makeRuntime();
    await compressFiles([source], options("zip"), runtime);
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        entries: [expect.objectContaining({ file: source, filename: "fix.bps" })],
        options: expect.objectContaining({ outputName: "release.zip" }),
      }),
    );
  });

  it("filters formats for raw inputs, compressed inputs, and multi-file sets", async () => {
    expect(await formatsOf([file("game.iso", new Uint8Array(2048))])).toEqual(["zip", "7z", "chd", "cso", "zso"]);
    expect(await formatsOf([file("game.iso", "not-sector-aligned")])).toEqual(["zip", "7z"]);
    for (const name of ["game.gcm", "game.wbfs"]) {
      expect(await formatsOf([file(name, new Uint8Array(2048))])).toEqual(["zip", "7z", "rvz"]);
    }
    expect(await formatsOf([file("game.3ds")])).toEqual(["zip", "7z", "z3ds"]);
    for (const name of ["game.gba", "disc.chd", "game.rvz", "disc.gdi", "game.z3ds"]) {
      expect(await formatsOf([file(name)])).toEqual(["zip", "7z"]);
    }
    expect(await formatsOf([file("a.bin"), file("b.ips")])).toEqual(["zip", "7z"]);
  });

  it("offers RVZ for a bare .iso only when the engine probe recognises a GameCube or Wii disc", async () => {
    const probeWith = (probe: Record<string, string>) => async () =>
      ({ compression: { probe: async () => ({ entries: [], ...probe }) } }) as unknown as WorkflowRuntime;
    const dvd = file("dvd.iso", new Uint8Array(2048 * 4));
    const plainDvd = ["zip", "7z", "chd", "cso", "zso"];
    const gamecube = file("game.iso", new Uint8Array(2048 * 4));
    // A plain DVD ISO, with or without a verdict, is not an RVZ candidate.
    expect(await formatsOf([dvd], probeWith({ discFormat: "DVD" }))).toEqual(plainDvd);
    expect(await formatsOf([dvd], probeWith({ recommendedFormat: "chd" }))).toEqual(plainDvd);
    expect(await formatsOf([dvd], async () => Promise.reject(new Error("no worker")))).toEqual(plainDvd);
    // No GameCube or Wii software reads CSO or ZSO, so that verdict leaves them out.
    expect(await formatsOf([gamecube], probeWith({ discFormat: "DVD", recommendedFormat: "rvz" }))).toEqual([
      "zip",
      "7z",
      "chd",
      "rvz",
    ]);
    // A trimmed GameCube image need not be sector aligned, but the probe still vouches for it.
    const trimmed = file("trimmed.iso", new Uint8Array(2048 * 4 + 4));
    expect(await formatsOf([trimmed], probeWith({ recommendedFormat: "rvz" }))).toEqual(["zip", "7z", "rvz"]);
  });

  it("never offers CHD for an Xbox XISO the probe recognises, even with disc-sized, sector-aligned bytes", async () => {
    const probeWith = (probe: Record<string, string>) => async () =>
      ({ compression: { probe: async () => ({ entries: [], ...probe }) } }) as unknown as WorkflowRuntime;
    const disc = file("game.iso", new Uint8Array(2048));
    expect(await formatsOf([disc], probeWith({ discFormat: "DVD", platform: "Microsoft Xbox" }))).toEqual([
      "zip",
      "7z",
    ]);
    expect(await formatsOf([file("game.xiso.iso", new Uint8Array(2048))])).toEqual(["zip", "7z"]);
  });

  it("does not offer Z3DS for a .bin or .iso the probe recognises as a 3DS image", async () => {
    // The run has no way to name a Z3DS output from a `.bin` or `.iso` extension and would throw.
    const probeWith = (probe: Record<string, string>) => async () =>
      ({ compression: { probe: async () => ({ entries: [], ...probe }) } }) as unknown as WorkflowRuntime;
    const formats = (name: string) =>
      formatsOf([file(name, new Uint8Array(2048 * 4))], probeWith({ recommendedFormat: "z3ds" }));
    expect(await formats("game.bin")).toEqual(["zip", "7z"]);
    expect(await formats("game.iso")).toEqual(["zip", "7z", "chd", "cso", "zso"]);
    expect(await formats("game.3ds")).toEqual(["zip", "7z", "z3ds"]);
  });

  it("probes a file once for staging and the run, and probes again when the file set changed", async () => {
    const { runtime } = makeRuntime();
    const probe = vi.fn(async () => ({ entries: [], recommendedFormat: "rvz" }));
    Object.assign(runtime.compression, { probe });
    const staged = file("game.iso", new Uint8Array(2048 * 4));
    const validated = await validateCompressInputs([staged], async () => runtime);
    expect(getCompressFormats(validated)).toContain("rvz");
    await compressFiles([staged], options("rvz"), runtime, validated);
    expect(probe).toHaveBeenCalledTimes(1);

    // The same name with different bytes is another file: it is validated and probed again, and its
    // verdict (no longer a GameCube disc) decides the format.
    probe.mockResolvedValue({ entries: [], recommendedFormat: "chd" } as never);
    const replaced = file("game.iso", new Uint8Array(2048 * 4));
    await expect(compressFiles([replaced], options("rvz"), runtime, validated)).rejects.toThrow(
      "does not support this file set",
    );
    expect(probe).toHaveBeenCalledTimes(2);
  });

  it.each([
    {
      format: "rvz" as const,
      fileName: "dvd.iso",
      engineCode: "disc.not_gamecube_wii",
      engineMessage:
        "`dvd.iso` is not a GameCube or Wii disc image; rvz create only supports GameCube and Wii disc images [disc.not_gamecube_wii]",
      probe: async () => ({ entries: [], recommendedFormat: "rvz" }),
    },
    {
      format: "z3ds" as const,
      fileName: "game.3ds",
      engineCode: "container.not_3ds",
      engineMessage: "`game.3ds` is not a 3DS image [container.not_3ds]",
      probe: undefined,
    },
  ])(
    "reports a rejected $format input in plain words",
    async ({ format, fileName, engineCode, engineMessage, probe }) => {
      const { cleanup, create, runtime } = makeRuntime();
      create.mockRejectedValue(
        Object.assign(new Error(engineMessage), { code: "UNSUPPORTED_FORMAT", details: { engineCode } }),
      );
      if (probe) Object.assign(runtime.compression, { probe });
      const failure = await compressFiles([file(fileName, new Uint8Array(2048))], options(format), runtime).catch(
        (error: unknown) => error,
      );
      expect(failure).toBeInstanceOf(ContainerInputRejectedError);
      expect((failure as ContainerInputRejectedError).format).toBe(format);
      expect((failure as ContainerInputRejectedError).fileName).toBe(fileName);
      expect((failure as Error).message).not.toContain(engineCode);
      expect((failure as Error).cause).toBeInstanceOf(Error);
      expect(cleanup).not.toHaveBeenCalled();
    },
  );

  it("leaves other RVZ and non-RVZ failures untouched", async () => {
    const { create, runtime } = makeRuntime();
    Object.assign(runtime.compression, { probe: async () => ({ entries: [], recommendedFormat: "rvz" }) });
    create.mockRejectedValue(new Error("out of memory"));
    await expect(compressFiles([file("game.iso", new Uint8Array(2048))], options("rvz"), runtime)).rejects.toThrow(
      "out of memory",
    );
    create.mockRejectedValue(new Error("disc format error: Unknown disc format"));
    await expect(compressFiles([file("game.iso", new Uint8Array(2048))], options("chd"), runtime)).rejects.toThrow(
      "Unknown disc format",
    );
    create.mockRejectedValue(new Error("out of memory"));
    await expect(compressFiles([file("game.3ds", new Uint8Array(2048))], options("z3ds"), runtime)).rejects.toThrow(
      "out of memory",
    );
  });

  it("offers CHD for a single .bin only when its header shows a CD image, not by sector-aligned size", async () => {
    // 524,288 bytes is a whole number of 2048-byte sectors, like a cartridge ROM dump.
    const cart = file("cart.bin", new Uint8Array(524_288));
    const runtimeWith = (discFormat?: string) => async () =>
      ({
        compression: { probe: async () => ({ entries: [], ...(discFormat ? { discFormat } : {}) }) },
      }) as unknown as WorkflowRuntime;
    expect(await formatsOf([cart], runtimeWith())).toEqual(["zip", "7z"]);
    expect(await formatsOf([cart])).toEqual(["zip", "7z"]);
    expect(await formatsOf([cart], async () => Promise.reject(new Error("no worker")))).toEqual(["zip", "7z"]);
    // Header evidence (sync header or ISO9660 descriptor) from the engine probe offers CHD.
    expect(await formatsOf([cart], runtimeWith("CD"))).toEqual(["zip", "7z", "chd"]);
    // A non-CD medium, such as a GameCube DVD dump named `.bin`, is not CD evidence.
    expect(await formatsOf([cart], runtimeWith("DVD"))).toEqual(["zip", "7z"]);
    // Evidence still needs whole sectors.
    const unaligned = file("odd.bin", new Uint8Array(524_289));
    expect(await formatsOf([unaligned], runtimeWith("CD"))).toEqual(["zip", "7z"]);
  });

  it("compresses a single CD .bin to CHD on the runtime's header evidence", async () => {
    const bytes = new Uint8Array(2352 * 20);
    bytes.fill(255, 1, 11);
    const source = file("disc.bin", bytes);
    const { create, runtime } = makeRuntime();
    Object.assign(runtime.compression, { probe: async () => ({ entries: [], discFormat: "CD", chdCreateMode: "cd" }) });
    await compressFiles([source], options("chd"), runtime);
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        source,
        format: "chd",
        romSpecific: {
          chd: expect.objectContaining({ mode: "cd", compressionCodecs: expect.stringContaining("cdlz") }),
        },
      }),
    );
  });

  it("keeps CD codecs, output metadata, and lazy bytes consistent for a small ISO", async () => {
    const source = file("disc.iso", new Uint8Array(2048));
    const read = vi.spyOn(source, "arrayBuffer");
    const { create, cleanup, runtime } = makeRuntime();
    // The engine probe reports the create mode native `chd` auto-inference picks from the bytes.
    Object.assign(runtime.compression, { probe: async () => ({ entries: [], chdCreateMode: "cd" }) });
    expect((await validateCompressInputs([source], async () => runtime)).source.metadata).toMatchObject({ mode: "cd" });
    const output = await compressFiles([source], options("chd"), runtime);
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        source,
        format: "chd",
        outputName: "release.chd",
        romSpecific: { chd: expect.objectContaining({ mode: "cd", compressionCodecs: expect.stringContaining("cd") }) },
      }),
    );
    expect(read).not.toHaveBeenCalled();
    expect(cleanup).not.toHaveBeenCalled();
    await output.dispose();
    expect(cleanup).toHaveBeenCalledOnce();
  });

  it("compresses only a complete CUE group and supplies each track unchanged", async () => {
    const cue = file("disc.cue", 'FILE "track.bin" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n');
    const track = file("track.bin", new Uint8Array(2352));
    const { create, runtime } = makeRuntime();
    expect(await formatsOf([cue])).toEqual(["zip", "7z"]);
    expect(await formatsOf([cue, track, file("extra.bin")])).toEqual(["zip", "7z"]);
    await expect(compressFiles([cue], options("chd"), runtime)).rejects.toThrow("missing track: track.bin");
    await expect(compressFiles([cue, track, file("extra.bin")], options("chd"), runtime)).rejects.toThrow(
      "unreferenced file",
    );
    expect(await formatsOf([cue, track])).toEqual(["zip", "7z", "chd"]);
    await compressFiles([cue, track], options("chd"), runtime);
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        source: cue,
        romSpecific: {
          chd: expect.objectContaining({ imageFiles: [{ fileName: "track.bin", source: track }], mode: "cd" }),
        },
      }),
    );
  });

  it("rejects duplicate paths and cancellation before starting compression", async () => {
    const { create, runtime } = makeRuntime();
    await expect(compressFiles([file("same.bin"), file("same.bin")], options("zip"), runtime)).rejects.toThrow(
      "Duplicate archive entry path",
    );
    const abort = new AbortController();
    abort.abort();
    await expect(
      compressFiles([file("game.bin")], { ...options("zip"), signal: abort.signal }, runtime),
    ).rejects.toThrow("cancelled");
    expect(create).not.toHaveBeenCalled();
  });

  it("matches CUE track references without folders or letter case", async () => {
    const cue = file(
      "disc.cue",
      'FILE "tracks/TRACK1.BIN" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n' +
        'FILE "tracks\\\\TRACK2.BIN" BINARY\n  TRACK 02 AUDIO\n    INDEX 01 00:00:00\n',
    );
    const track1 = file("track1.bin", new Uint8Array(2352));
    const track2 = file("track2.bin", new Uint8Array(2352));
    const { create, runtime } = makeRuntime();
    expect(await formatsOf([cue, track2, track1])).toEqual(["zip", "7z", "chd"]);
    await compressFiles([cue, track2, track1], options("chd"), runtime);
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        source: cue,
        romSpecific: {
          chd: expect.objectContaining({
            imageFiles: [
              { fileName: "track2.bin", source: track2 },
              { fileName: "track1.bin", source: track1 },
            ],
          }),
        },
      }),
    );
  });

  it("rejects ambiguous CUE track names while allowing the files in an archive", async () => {
    const cue = file("disc.cue", 'FILE "track.bin" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n');
    const lower = file("track.bin");
    const upper = file("TRACK.BIN");
    const { runtime } = makeRuntime();
    expect(await formatsOf([cue, lower, upper])).toEqual(["zip", "7z"]);
    await expect(compressFiles([cue, lower, upper], options("chd"), runtime)).rejects.toThrow("ambiguous track names");
    await expect(compressFiles([cue, lower, upper], options("zip"), runtime)).resolves.toBeDefined();
    const repeated = file("disc.cue", 'FILE "a/track.bin" BINARY\nFILE "b/TRACK.BIN" BINARY\n');
    await expect(compressFiles([repeated, lower], options("chd"), runtime)).rejects.toThrow("ambiguous track names");
  });

  it("cleans the built disc output if conversion to a public output fails", async () => {
    const { cleanup, createSource, runtime } = makeRuntime();
    createSource.mockRejectedValue(new Error("conversion failed"));
    await expect(compressFiles([file("game.iso", new Uint8Array(2048))], options("chd"), runtime)).rejects.toThrow(
      "conversion failed",
    );
    expect(cleanup).toHaveBeenCalledOnce();
  });

  describe("archive inputs", () => {
    const extracted = (path: string, stored: File | null) =>
      ({
        dispose: vi.fn(async () => undefined),
        fileName: path.split("/").pop(),
        path: `/extract/${path}`,
        relativePath: path,
        size: stored?.size ?? 0,
        vfs: { getFile: vi.fn(async () => stored) },
      }) as unknown as PublicOutput;
    // One extract call writes every stored entry it is asked for, plus any listed companions.
    const extractRuntime = (stored: Record<string, File | null>, companions: string[] = []) => {
      const outputs: PublicOutput[] = [];
      const extract = vi.fn(async ({ entries }: { entries: string[] }) => {
        const written = [...entries, ...companions].map((path) =>
          extracted(path, path in stored ? (stored[path] ?? null) : file(path, "x")),
        );
        outputs.push(...written);
        return { entries: [], output: written[0], outputs: written };
      });
      return { extract, outputs, runtime: { compression: { extract } } as unknown as WorkflowRuntime };
    };

    it("opens archives and compressed disc images but not plain files", () => {
      expect(
        ["game.zip", "disc.chd", "disc.RVZ", "game.7z"].map((name) => isOpenableCompressInput(file(name))),
      ).toEqual([true, true, true, true]);
      expect(["game.iso", "fix.bps", "track.bin"].map((name) => isOpenableCompressInput(file(name)))).toEqual([
        false,
        false,
        false,
      ]);
    });

    it("lists entries without extracting and leaves out directories", async () => {
      const probe = vi.fn(async () => ({
        entries: [
          { filename: "Game/", fileType: "directory" },
          { filename: "Game" },
          { filename: "Game/game.iso", size: 4096 },
          { filename: "Game/game.cue" },
        ],
      }));
      const extract = vi.fn();
      const runtime = { compression: { extract, probe } } as unknown as WorkflowRuntime;

      await expect(listCompressInput(file("game.zip"), runtime)).resolves.toEqual({
        entries: [{ path: "Game/game.iso", size: 4096 }, { path: "Game/game.cue" }],
      });
      expect(extract).not.toHaveBeenCalled();
    });

    it("lists an archive with tens of thousands of files without freezing the tab", async () => {
      const folders = Array.from({ length: 100 }, (_, index) => `set/part-${index}`);
      const files = Array.from({ length: 20_000 }, (_, index) => `${folders[index % 100]}/file-${index}.bin`);
      const probe = async () => ({ entries: ["set", ...folders, ...files].map((filename) => ({ filename })) });
      const runtime = { compression: { probe } } as unknown as WorkflowRuntime;

      const startedAt = performance.now();
      const listing = await listCompressInput(file("set.7z"), runtime);
      // Comparing every entry with every other one takes several seconds here; one pass takes milliseconds.
      expect(performance.now() - startedAt).toBeLessThan(1500);
      expect(listing.entries).toEqual(files.map((path) => ({ path })));
    });

    it("falls back to extracting everything when a container cannot be listed", async () => {
      const probe = vi.fn(async () => {
        throw new Error("xiso probe is not supported yet");
      });
      const output = extracted("game.iso", file("game.iso", "iso!"));
      const extract = vi.fn(async () => ({ entries: [], output, outputs: [output] }));
      const runtime = { compression: { extract, probe } } as unknown as WorkflowRuntime;

      const listing = await listCompressInput(file("game.xiso"), runtime);
      expect(extract).toHaveBeenCalledWith(expect.objectContaining({ entries: [], extractAll: true }));
      expect(listing.entries).toEqual([{ path: "game.iso", size: 4 }]);
      expect(listing.extracted?.map((entry) => entry.file.name)).toEqual(["game.iso"]);
      expect(output.dispose).not.toHaveBeenCalled();
    });

    it("rethrows the listing error when the fallback cannot extract either", async () => {
      const probe = vi.fn(async () => {
        throw new Error("Truncated ZIP file header");
      });
      const runtime = { compression: { probe } } as unknown as WorkflowRuntime;

      await expect(listCompressInput(file("broken.zip"), runtime)).rejects.toThrow("Truncated ZIP file header");
    });

    it("extracts every picked entry in one pass and disposes companion files", async () => {
      const { extract, outputs, runtime } = extractRuntime(
        { "disc/disc.cue": file("x", "cue"), "disc/readme.txt": file("y", "note") },
        ["disc/disc.bin"],
      );
      const signal = new AbortController().signal;
      const onProgress = vi.fn();
      const entries = await extractCompressEntries(file("disc.7z"), ["disc/disc.cue", "disc/readme.txt"], runtime, {
        onProgress,
        signal,
      });

      expect(extract).toHaveBeenCalledOnce();
      expect(extract).toHaveBeenCalledWith(
        expect.objectContaining({
          entries: ["disc/disc.cue", "disc/readme.txt"],
          options: expect.objectContaining({ extractSelected: true, onProgress, signal }),
        }),
      );
      expect(entries.map((entry) => [entry.path, entry.file.name, entry.file.size])).toEqual([
        ["disc/disc.cue", "disc.cue", 3],
        ["disc/readme.txt", "readme.txt", 4],
      ]);
      expect(await entries[1]?.file.text()).toBe("note");
      const companion = outputs.find((output) => output.fileName === "disc.bin");
      expect(companion?.dispose).toHaveBeenCalledOnce();
      expect(entries.every((entry) => vi.mocked(entry.output.dispose).mock.calls.length === 0)).toBe(true);
    });

    it("points a picked cue's folder references at the staged track names and keeps other bytes", async () => {
      const cueBytes = new Uint8Array([
        ...new TextEncoder().encode('TITLE "Caf'),
        0xe9,
        ...new TextEncoder().encode('"\r\nFILE "tracks\\track 01.bin" BINARY\r\nFILE "../other.bin" BINARY\r\n'),
      ]);
      const { runtime } = extractRuntime({
        "Disc/game.cue": new File([cueBytes], "game.cue"),
        "Disc/tracks/track 01.bin": file("t", "bin"),
      });
      const entries = await extractCompressEntries(
        file("disc.zip"),
        ["Disc/game.cue", "Disc/tracks/track 01.bin"],
        runtime,
      );

      const cue = entries[0]?.file;
      if (!cue) throw new Error("The cue entry is missing");
      const rewritten = new Uint8Array(await cue.arrayBuffer());
      expect(entries.map((entry) => entry.file.name)).toEqual(["game.cue", "track 01.bin"]);
      expect(rewritten[10]).toBe(0xe9);
      expect(new TextDecoder("latin1").decode(rewritten.slice(12))).toBe(
        '\r\nFILE "track 01.bin" BINARY\r\nFILE "../other.bin" BINARY\r\n',
      );
    });

    it("leaves a cue whose references already match unchanged", async () => {
      const cue = file("game.cue", 'FILE "game.bin" BINARY\n');
      const { runtime } = extractRuntime({ "game.cue": cue, "game.bin": file("b", "bin") });
      const entries = await extractCompressEntries(file("disc.zip"), ["game.cue", "game.bin"], runtime);

      expect(await entries[0]?.file.text()).toBe('FILE "game.bin" BINARY\n');
    });

    it("rewrites archived GDI folder references while preserving track layout", async () => {
      const text = '2\r\n1 0 4 2352 "tracks/track 01.bin" 0\r\n2 45000 4 2352 track02.bin 128\r\n';
      const { runtime } = extractRuntime({
        "Disc/game.gdi": file("game.gdi", text),
        "Disc/tracks/track 01.bin": file("t", new Uint8Array(2352)),
        "Disc/track02.bin": file("t", new Uint8Array(2352)),
      });
      const entries = await extractCompressEntries(
        file("disc.zip"),
        ["Disc/game.gdi", "Disc/tracks/track 01.bin", "Disc/track02.bin"],
        runtime,
      );
      expect(await entries[0]?.file.text()).toBe(text.replace('"tracks/track 01.bin"', '"track 01.bin"'));
      expect(await formatsOf(entries.map((entry) => entry.file))).toEqual(["zip", "7z", "chd"]);
    });

    it.each(["zip", "7z"] as const)("preserves case-distinct GDI tracks when repacking as %s", async (format) => {
      const text = "2\n1 0 4 2352 A.bin 0\n2 45000 4 2352 a.bin 0\n";
      const { runtime } = extractRuntime({
        "disc.gdi": file("disc.gdi", text),
        "A.bin": file("A.bin", new Uint8Array([1])),
        "a.bin": file("a.bin", new Uint8Array([2])),
      });
      const entries = await extractCompressEntries(file("disc.zip"), ["disc.gdi", "A.bin", "a.bin"], runtime);
      const compression = makeRuntime();
      await compressFiles(
        entries.map((entry) => entry.file),
        options(format),
        compression.runtime,
      );
      const files = compression.create.mock.calls[0]?.[0].entries?.map((entry) => entry.file);
      expect(await files?.[0]?.text()).toBe(text);
      const upper = files?.[1];
      const lower = files?.[2];
      if (!(upper && lower)) throw new Error("Both track files must reach archive compression");
      expect(new Uint8Array(await upper.arrayBuffer())).toEqual(new Uint8Array([1]));
      expect(new Uint8Array(await lower.arrayBuffer())).toEqual(new Uint8Array([2]));
    });

    it.each(["cue", "gdi"])("rewrites %s letter-case mismatches only when unambiguous", async (extension) => {
      const text = extension === "gdi" ? "1\n1 0 4 2352 TRACK.BIN 0\n" : 'FILE "TRACK.BIN" BINARY\n';
      const sheet = `disc.${extension}`;
      for (const names of [["Track.bin"], ["Track.bin", "track.bin"]]) {
        const { runtime } = extractRuntime({
          [sheet]: file(sheet, text),
          ...Object.fromEntries(names.map((name) => [name, file(name)])),
        });
        const entries = await extractCompressEntries(file("disc.zip"), [sheet, ...names], runtime);
        expect(await entries[0]?.file.text()).toBe(
          names.length === 1 ? text.replace(/"?TRACK.BIN"?/, '"Track.bin"') : text,
        );
      }
    });

    it("selects names with wildcard characters literally", async () => {
      const { extract, runtime } = extractRuntime({});
      extract.mockImplementationOnce(async () => {
        const output = extracted("game[1] (v1.0?).iso", file("g", "iso"));
        return { entries: [], output, outputs: [output] };
      });
      const entries = await extractCompressEntries(file("set.zip"), ["game[1] (v1.0?).iso"], runtime);

      expect(extract.mock.calls[0]?.[0].entries).toEqual(["game[[]1] (v1.0[?]).iso"]);
      expect(entries.map((entry) => entry.file.name)).toEqual(["game[1] (v1.0?).iso"]);
    });

    it("names entries that share a base name after their folders so they compress together", async () => {
      const { runtime } = extractRuntime({
        "Disc 1/readme.txt": file("a", "one"),
        "Disc 2/readme.txt": file("b", "two"),
        "Disc 1/game.cue": file("c", "cue"),
      });
      const entries = await extractCompressEntries(
        file("set.zip"),
        ["Disc 1/readme.txt", "Disc 2/readme.txt", "Disc 1/game.cue"],
        runtime,
      );

      expect(entries.map((entry) => entry.file.name)).toEqual([
        "Disc 1 - readme.txt",
        "Disc 2 - readme.txt",
        "game.cue",
      ]);
      await expect(formatsOf(entries.slice(0, 2).map((entry) => entry.file))).resolves.toEqual(["zip", "7z"]);
    });

    it("disposes every extracted file when a picked entry is missing or unreadable", async () => {
      const { outputs, runtime } = extractRuntime({ "a.bin": file("a", "a"), "b.bin": null });

      await expect(extractCompressEntries(file("pair.zip"), ["a.bin", "b.bin"], runtime)).rejects.toThrow(
        "Extracted file is not available: b.bin",
      );
      expect(outputs).toHaveLength(2);
      for (const output of outputs) expect(output.dispose).toHaveBeenCalledOnce();

      const empty = { compression: { extract: vi.fn(async () => ({ entries: [], outputs: [] })) } };
      await expect(
        extractCompressEntries(file("pair.zip"), ["c.bin"], empty as unknown as WorkflowRuntime),
      ).rejects.toThrow("Extraction returned no file for c.bin");
    });

    it("disposes the extracted files when the signal aborts during extraction", async () => {
      const abort = new AbortController();
      const { extract, outputs, runtime } = extractRuntime({ "a.bin": file("a", "a") });
      extract.mockImplementationOnce(async ({ entries }) => {
        abort.abort();
        const written = entries.map((path) => extracted(path, file(path, "a")));
        outputs.push(...written);
        return { entries: [], output: written[0], outputs: written };
      });

      await expect(extractCompressEntries(file("a.zip"), ["a.bin"], runtime, { signal: abort.signal })).rejects.toThrow(
        "Opening cancelled",
      );
      expect(outputs[0]?.dispose).toHaveBeenCalledOnce();
    });
  });
});

it("offers and creates CHD only for a complete GDI group", async () => {
  const gdi = file("disc.gdi", '2\n1 0 4 2352 "track 01.bin" 0\n2 45000 4 2352 track02.bin 0\n');
  const firstTrack = file("track 01.bin", new Uint8Array(2352));
  const tracks = [firstTrack, file("track02.bin", new Uint8Array(2352))];
  const { create, runtime } = makeRuntime();
  expect(await formatsOf([gdi, ...tracks])).toEqual(["zip", "7z", "chd"]);
  expect((await validateCompressInputs([gdi, ...tracks])).source.metadata).toMatchObject({ mode: "gd" });
  expect(await formatsOf([gdi, firstTrack])).toEqual(["zip", "7z"]);
  expect(await formatsOf([gdi, ...tracks, file("extra.bin")])).toEqual(["zip", "7z"]);
  await expect(compressFiles([gdi, firstTrack], options("chd"), runtime)).rejects.toThrow("missing track");
  await compressFiles([gdi, ...tracks], options("chd"), runtime);
  expect(create).toHaveBeenCalledWith(
    expect.objectContaining({
      source: gdi,
      fileName: "disc.gdi",
      romSpecific: {
        chd: expect.objectContaining({
          mode: "gd",
          imageFiles: tracks.map((source) => ({ fileName: source.name, source })),
        }),
      },
    }),
  );
});

describe("PlayStation 1 PBP inputs", () => {
  const mode2Cue = (track: string) => `FILE "${track}" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n`;
  const audioCue = (data: string, audio: string) =>
    `FILE "${data}" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n` +
    `FILE "${audio}" BINARY\n  TRACK 02 AUDIO\n    INDEX 01 00:00:00\n`;
  const discFiles = (name: string, extraAudio = false): File[] => {
    const data = file(`${name}.bin`, new Uint8Array(2352));
    if (!extraAudio) return [file(`${name}.cue`, mode2Cue(`${name}.bin`)), data];
    const audio = file(`${name}-audio.bin`, new Uint8Array(2352));
    return [file(`${name}.cue`, audioCue(`${name}.bin`, `${name}-audio.bin`)), data, audio];
  };

  it("offers PBP beside CHD for one complete MODE2/2352 CUE disc and keeps CHD as the default", async () => {
    const files = discFiles("disc1");
    const validated = await validateCompressInputs(files);
    expect(getCompressFormats(validated)).toEqual(["zip", "7z", "chd", "pbp"]);
    expect(getDefaultCompressFormat(validated, { allowSpecial: true, fallback: "zip" })).toBe("chd");
  });

  it("offers PBP without CHD for two to five complete MODE2/2352 CUE discs and keeps the archive fallback", async () => {
    for (const count of [2, 5]) {
      const files = Array.from({ length: count }, (_, index) => discFiles(`disc${index + 1}`)).flat();
      const validated = await validateCompressInputs(files);
      expect(getCompressFormats(validated)).toEqual(["zip", "7z", "pbp"]);
      expect(getDefaultCompressFormat(validated, { allowSpecial: true, fallback: "7z" })).toBe("7z");
      expect(validated.sheetProblem).toBeTruthy();
    }
  });

  it.each([
    { label: "six discs", build: () => Array.from({ length: 6 }, (_, index) => discFiles(`disc${index + 1}`)).flat() },
    {
      label: "a missing track",
      build: () => [
        file("disc1.cue", mode2Cue("missing.bin")),
        file("disc2.cue", mode2Cue("disc2.bin")),
        file("disc2.bin", new Uint8Array(2352)),
      ],
    },
    {
      label: "a MODE1/2352 disc",
      build: () => [
        ...discFiles("disc1"),
        file("disc2.cue", 'FILE "disc2.bin" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n'),
        file("disc2.bin", new Uint8Array(2352)),
      ],
    },
    {
      label: "a GDI disc",
      build: () => [
        ...discFiles("disc1"),
        file("disc2.gdi", '1\n1 0 4 2352 "disc2.bin" 0\n'),
        file("disc2.bin", new Uint8Array(2352)),
      ],
    },
    {
      label: "a Dreamcast high-density CUE disc",
      build: () => [
        ...discFiles("disc1"),
        file(
          "disc2.cue",
          'REM HIGH-DENSITY AREA\nFILE "disc2.bin" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n',
        ),
        file("disc2.bin", new Uint8Array(2352)),
      ],
    },
    {
      label: "an unreferenced extra track",
      build: () => [...discFiles("disc1"), ...discFiles("disc2"), file("extra.bin", new Uint8Array(2352))],
    },
  ])("does not offer PBP for $label", async ({ build }) => {
    expect(await formatsOf(build())).not.toContain("pbp");
  });

  it("does not offer PBP for a second data track", async () => {
    const files = [
      file(
        "disc1.cue",
        'FILE "disc1.bin" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n' +
          'FILE "disc1-2.bin" BINARY\n  TRACK 02 MODE2/2352\n    INDEX 01 00:00:00\n',
      ),
      file("disc1.bin", new Uint8Array(2352)),
      file("disc1-2.bin", new Uint8Array(2352)),
    ];
    expect(await formatsOf(files)).not.toContain("pbp");
  });

  it("offers PBP beside CHD for a bare PlayStation 1 .bin of whole 2352-byte sectors", async () => {
    const mode2Header = () => {
      const sector = new Uint8Array(2352 * 4);
      sector[0] = 0x00;
      sector.fill(0xff, 1, 11);
      sector[11] = 0x00;
      sector[15] = 0x02;
      return sector;
    };
    const runtimeWith = (probe: Record<string, string>) => async () =>
      ({ compression: { probe: async () => ({ entries: [], ...probe }) } }) as unknown as WorkflowRuntime;
    const source = file("game.bin", mode2Header());
    const validated = await validateCompressInputs([source], runtimeWith({ platform: "Sony PlayStation" }));
    expect(getCompressFormats(validated)).toEqual(["zip", "7z", "chd", "pbp"]);
    expect(getDefaultCompressFormat(validated, { allowSpecial: true, fallback: "zip" })).toBe("chd");
    expect(
      await formatsOf([file("odd.bin", new Uint8Array(2353))], runtimeWith({ platform: "Sony PlayStation" })),
    ).toEqual(["zip", "7z"]);
    expect(
      await formatsOf([file("game.bin", new Uint8Array(2352 * 4))], runtimeWith({ platform: "Sony PlayStation" })),
    ).toEqual(["zip", "7z", "chd"]);
    expect(await formatsOf([file("game.bin", mode2Header())], runtimeWith({ platform: "Sony PlayStation 2" }))).toEqual(
      ["zip", "7z"],
    );
  });

  it("names the CUE the engine rejects with disc.not_ps1", async () => {
    for (const files of [discFiles("disc1"), [...discFiles("disc1"), ...discFiles("disc2")]]) {
      const { create, runtime } = makeRuntime();
      create.mockRejectedValue(
        Object.assign(new Error("`disc1.cue` is not a PlayStation 1 disc [disc.not_ps1]"), {
          code: "UNSUPPORTED_FORMAT",
          details: { engineCode: "disc.not_ps1" },
        }),
      );
      const failure = await compressFiles(files, options("pbp"), runtime).catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(ContainerInputRejectedError);
      expect((failure as ContainerInputRejectedError).format).toBe("pbp");
      expect((failure as ContainerInputRejectedError).fileName).toBe("disc1.cue");
    }
    const { create, runtime } = makeRuntime();
    create.mockRejectedValue(
      Object.assign(new Error("`disc2.cue` is not a PlayStation 1 disc [disc.not_ps1]"), {
        code: "UNSUPPORTED_FORMAT",
        details: { engineCode: "disc.not_ps1" },
      }),
    );
    const failure = await compressFiles([...discFiles("disc1"), ...discFiles("disc2")], options("pbp"), runtime).catch(
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(ContainerInputRejectedError);
    expect((failure as ContainerInputRejectedError).fileName).toBe("disc2.cue");
  });

  it("matches staged folder and suffix names when naming the rejected CUE", async () => {
    const folderFiles = [
      file("disc1/game.cue", mode2Cue("track.bin")),
      file("disc1/track.bin", new Uint8Array(2352)),
      file("disc2/game.cue", mode2Cue("track.bin")),
      file("disc2/track.bin", new Uint8Array(2352)),
    ];
    const folderRun = makeRuntime();
    folderRun.create.mockRejectedValue(
      Object.assign(new Error("`/input/disc-2/disc2_game.cue` is not a PlayStation 1 disc [disc.not_ps1]"), {
        code: "UNSUPPORTED_FORMAT",
        details: { engineCode: "disc.not_ps1" },
      }),
    );
    const folderFailure = await compressFiles(folderFiles, options("pbp"), folderRun.runtime).catch(
      (error: unknown) => error,
    );
    expect(folderFailure).toBeInstanceOf(ContainerInputRejectedError);
    expect((folderFailure as ContainerInputRejectedError).fileName).toBe("disc2/game.cue");

    const suffixFiles = [
      file("disc.cue", mode2Cue("track1.bin")),
      file("track1.bin", new Uint8Array(2352)),
      file("Bonus disc.cue", mode2Cue("track2.bin")),
      file("track2.bin", new Uint8Array(2352)),
    ];
    const suffixRun = makeRuntime();
    suffixRun.create.mockRejectedValue(
      Object.assign(new Error("`Bonus disc.cue` is not a PlayStation 1 disc [disc.not_ps1]"), {
        code: "UNSUPPORTED_FORMAT",
        details: { engineCode: "disc.not_ps1" },
      }),
    );
    const suffixFailure = await compressFiles(suffixFiles, options("pbp"), suffixRun.runtime).catch(
      (error: unknown) => error,
    );
    expect(suffixFailure).toBeInstanceOf(ContainerInputRejectedError);
    expect((suffixFailure as ContainerInputRejectedError).fileName).toBe("Bonus disc.cue");

    const collisionFiles = [
      file("disc_1/game.cue", mode2Cue("track.bin")),
      file("disc_1/track.bin", new Uint8Array(2352)),
      file("disc?1/game.cue", mode2Cue("track.bin")),
      file("disc?1/track.bin", new Uint8Array(2352)),
    ];
    const collisionRun = makeRuntime();
    collisionRun.create.mockRejectedValue(
      Object.assign(new Error("`/input/disc_1_game-2.cue` is not a PlayStation 1 disc [disc.not_ps1]"), {
        code: "UNSUPPORTED_FORMAT",
        details: { engineCode: "disc.not_ps1" },
      }),
    );
    const collisionFailure = await compressFiles(collisionFiles, options("pbp"), collisionRun.runtime).catch(
      (error: unknown) => error,
    );
    expect(collisionFailure).toBeInstanceOf(ContainerInputRejectedError);
    expect((collisionFailure as ContainerInputRejectedError).fileName).toBe("disc?1/game.cue");

    const controlAfterValid = [
      file("disc_1/game.cue", mode2Cue("track.bin")),
      file("disc_1/track.bin", new Uint8Array(2352)),
      file("disc\t1/game.cue", mode2Cue("track.bin")),
      file("disc\t1/track.bin", new Uint8Array(2352)),
    ];
    const controlRun = makeRuntime();
    controlRun.create.mockRejectedValue(
      Object.assign(new Error("`/input/disc_1_game-2.cue` is not a PlayStation 1 disc [disc.not_ps1]"), {
        code: "UNSUPPORTED_FORMAT",
        details: { engineCode: "disc.not_ps1" },
      }),
    );
    const controlFailure = await compressFiles(controlAfterValid, options("pbp"), controlRun.runtime).catch(
      (error: unknown) => error,
    );
    expect(controlFailure).toBeInstanceOf(ContainerInputRejectedError);
    expect((controlFailure as ContainerInputRejectedError).fileName).toBe("disc\t1/game.cue");
  });

  it("groups folder-disambiguated discs and a shared track file into separate PBP disc assets", async () => {
    const folderFiles = [
      file("disc1/game.cue", mode2Cue("track.bin")),
      file("disc1/track.bin", new Uint8Array(2352)),
      file("disc2/game.cue", mode2Cue("track.bin")),
      file("disc2/track.bin", new Uint8Array(2352)),
    ];
    expect(await formatsOf(folderFiles)).toEqual(["zip", "7z", "pbp"]);
    const folderRun = makeRuntime();
    await compressFiles(folderFiles, options("pbp"), folderRun.runtime);
    const folderRequest = folderRun.create.mock.calls[0]?.[0] as {
      romSpecific?: { pbp?: { discs?: Array<{ fileName: string; imageFiles: Array<{ fileName: string }> }> } };
    };
    expect(folderRequest.romSpecific?.pbp?.discs?.map((entry) => entry.fileName)).toEqual([
      "disc1/game.cue",
      "disc2/game.cue",
    ]);
    expect(
      folderRequest.romSpecific?.pbp?.discs?.map((entry) => entry.imageFiles.map((file) => file.fileName)),
    ).toEqual([["disc1/track.bin"], ["disc2/track.bin"]]);

    const shared = file("track.bin", new Uint8Array(2352));
    const sharedFiles = [file("disc1.cue", mode2Cue("track.bin")), shared, file("disc2.cue", mode2Cue("track.bin"))];
    expect(await formatsOf(sharedFiles)).toEqual(["zip", "7z", "pbp"]);
    const sharedRun = makeRuntime();
    await compressFiles(sharedFiles, options("pbp"), sharedRun.runtime);
    const sharedRequest = sharedRun.create.mock.calls[0]?.[0] as {
      romSpecific?: { pbp?: { discs?: Array<{ fileName: string; imageFiles: Array<{ fileName: string }> }> } };
    };
    expect(sharedRequest.romSpecific?.pbp?.discs?.map((entry) => entry.fileName)).toEqual(["disc1.cue", "disc2.cue"]);
    expect(
      sharedRequest.romSpecific?.pbp?.discs?.map((entry) => entry.imageFiles.map((file) => file.fileName)),
    ).toEqual([["track.bin"], ["track.bin"]]);
  });

  it("passes every disc in staged order to the PBP runtime", async () => {
    // Keep disc2's cue and tracks first in staged order.
    const staged = [...discFiles("disc2", true), ...discFiles("disc1")];
    const { create, runtime } = makeRuntime();
    await compressFiles(staged, options("pbp"), runtime);
    const request = create.mock.calls[0]?.[0] as {
      format: string;
      romSpecific?: { pbp?: { discs?: Array<{ fileName: string; imageFiles: Array<{ fileName: string }> }> } };
    };
    expect(request.format).toBe("pbp");
    expect(request.romSpecific?.pbp?.discs?.map((entry) => entry.fileName)).toEqual(["disc2.cue", "disc1.cue"]);
    expect(request.romSpecific?.pbp?.discs?.[0]?.imageFiles.map((entry) => entry.fileName)).toEqual([
      "disc2.bin",
      "disc2-audio.bin",
    ]);
    expect(request.romSpecific?.pbp?.discs?.[1]?.imageFiles.map((entry) => entry.fileName)).toEqual(["disc1.bin"]);
  });
});

describe("getDefaultCompressFormat", () => {
  const probeRuntime = (result: Record<string, unknown>) => async () =>
    ({
      compression: { probe: vi.fn(async () => result) },
    }) as unknown as WorkflowRuntime;

  it.each([
    {
      label: "disc ISO via engine probe",
      files: [file("disc.iso", new Uint8Array(2048))],
      probe: { chdCreateMode: "dvd", recommendedFormat: "chd" },
      expected: "chd",
    },
    {
      label: "GameCube/Wii ISO via engine verdict",
      files: [file("game.iso", new Uint8Array(2048))],
      probe: { recommendedFormat: "rvz" },
      expected: "rvz",
    },
    {
      label: "Xbox ISO",
      files: [file("xbox.iso", new Uint8Array(2048))],
      probe: { platform: "Xbox" },
      expected: "zip",
    },
    {
      label: "complete CUE sheet",
      files: [
        file("disc.cue", 'FILE "track01.bin" BINARY\n  TRACK 01 MODE1/2352\n'),
        file("track01.bin", new Uint8Array(2352)),
      ],
      expected: "chd",
    },
    {
      label: "incomplete CUE sheet",
      files: [file("disc.cue", 'FILE "missing.bin" BINARY\n  TRACK 01 MODE1/2352\n')],
      expected: "zip",
    },
    { label: "3DS ROM", files: [file("game.3ds", new Uint8Array(64))], expected: "z3ds" },
    { label: "GameCube GCM", files: [file("game.gcm", new Uint8Array(2048))], expected: "rvz" },
    {
      label: "CD BIN with engine evidence",
      files: [file("track.bin", new Uint8Array(2352))],
      probe: { discFormat: "CD" },
      expected: "chd",
    },
    { label: "cartridge BIN without disc evidence", files: [file("cart.bin", new Uint8Array(2352))], expected: "zip" },
    { label: "plain ROM", files: [file("game.sfc")], expected: "zip" },
  ])("defaults $label to $expected when special formats are allowed", async ({ files, probe, expected }) => {
    const validated = await validateCompressInputs(files, probe ? probeRuntime(probe) : undefined);
    expect(getDefaultCompressFormat(validated, { allowSpecial: true, fallback: "zip" })).toBe(expected);
  });

  it("uses the archive fallback when special formats are disallowed", async () => {
    const validated = await validateCompressInputs([file("disc.iso", new Uint8Array(2048))]);
    expect(getDefaultCompressFormat(validated, { allowSpecial: false, fallback: "7z" })).toBe("7z");
  });
});
