import { describe, expect, it } from "vitest";
import {
  clampRomWeaverBrowserThreadRequest,
  collectRomWeaverRunInputPaths,
  createRomWeaverCommand,
  getRomWeaverCommandLabel,
  KNOWN_COMMAND_TYPES,
  KNOWN_PATCH_COMMAND_TYPES,
  normalizeRomWeaverRunRequest,
  readRomWeaverRequestedThreadCount,
  withRomWeaverDefaultThreads,
} from "../../src/wasm/rom-weaver-command.ts";

describe("rom-weaver command boundary helpers", () => {
  it("exports Rust-generated known command discriminants", () => {
    expect(KNOWN_COMMAND_TYPES).toEqual([
      "probe",
      "extract",
      "checksum",
      "identify",
      "ingest",
      "playlist",
      "verify",
      "cheat",
      "compress",
      "trim",
      "patch",
      "weave",
      "save",
      "header",
      "tools",
      "plan-extract-batch",
      "bundle",
    ]);
    expect(KNOWN_PATCH_COMMAND_TYPES).toEqual(["apply", "validate", "create", "undo"]);
  });

  it("collects the ROM and identify database paths", () => {
    const request = normalizeRomWeaverRunRequest(
      createRomWeaverCommand("identify", {
        database: ["/work/nes.pack", "/work/snes.pack"],
        input: "/work/game.nes",
      }),
    );

    expect(collectRomWeaverRunInputPaths(request)).toEqual(["/work/game.nes", "/work/nes.pack", "/work/snes.pack"]);
  });

  it("collects ingest database paths", () => {
    const request = normalizeRomWeaverRunRequest(
      createRomWeaverCommand("ingest", {
        database: ["/work/gba.pack"],
        input: "/work/game.gba",
        output: "/work/output",
      }),
    );

    expect(collectRomWeaverRunInputPaths(request)).toEqual(["/work/game.gba", "/work/gba.pack"]);
  });

  it("collects the parent CHD beside the input for differential CHD commands", () => {
    const extract = createRomWeaverCommand("extract", {
      input: "/work/hack.chd",
      output: "/work/out",
      parent: "/work/game.chd",
    });
    expect(collectRomWeaverRunInputPaths(extract)).toEqual(["/work/hack.chd", "/work/game.chd"]);

    const compress = createRomWeaverCommand("compress", {
      format: "chd",
      input: ["/work/hack.cue"],
      output: "/work/hack.chd",
      parent: "/work/game.chd",
    });
    expect(collectRomWeaverRunInputPaths(compress)).toEqual(["/work/hack.cue", "/work/game.chd"]);

    // The old `tools` spellings report the new labels, as Rust does.
    for (const type of ["verify", "tools-chd-verify"]) {
      const verify = createRomWeaverCommand(type, {
        input: "/work/hack.chd",
        parent: "/work/game.chd",
      });
      expect(getRomWeaverCommandLabel(verify)).toBe("verify");
      expect(collectRomWeaverRunInputPaths(verify)).toEqual(["/work/hack.chd", "/work/game.chd"]);
    }

    for (const type of ["patch-undo", "tools-ppf-undo"]) {
      const undo = createRomWeaverCommand(type, {
        output: "/work/restored.bin",
        patch: "/work/hack.ppf",
        rom: "/work/hack.bin",
      });
      expect(getRomWeaverCommandLabel(undo)).toBe("patch-undo");
      expect(collectRomWeaverRunInputPaths(undo)).toEqual(["/work/hack.bin", "/work/hack.ppf"]);
    }
  });

  it("builds generated save command branches", () => {
    const command = createRomWeaverCommand("save-set", {
      assignments: ["trainer.money=999999"],
      dry_run: true,
      game: "pokemon-emerald",
      input: "/work/game.sav",
    });
    expect(command).toEqual({
      args: {
        args: {
          assignments: ["trainer.money=999999"],
          dry_run: true,
          game: "pokemon-emerald",
          input: "/work/game.sav",
        },
        type: "set",
      },
      type: "save",
    });
    expect(getRomWeaverCommandLabel(command)).toBe("save-set");
    expect(collectRomWeaverRunInputPaths(command)).toEqual(["/work/game.sav"]);
  });

  it("builds playlist commands and collects the disc paths with their thread budget", () => {
    const command = createRomWeaverCommand("playlist", {
      input: ["/work/Game (Disc 1).cue", "/work/Game (Disc 2).cue"],
      output: "/work/Game.m3u",
      threads: 4,
    });

    expect(getRomWeaverCommandLabel(command)).toBe("playlist");
    expect(collectRomWeaverRunInputPaths(command)).toEqual(["/work/Game (Disc 1).cue", "/work/Game (Disc 2).cue"]);
    expect(readRomWeaverRequestedThreadCount(command)).toBe(4);
  });

  it("builds cheat commands and collects only the local ROM path", () => {
    const command = createRomWeaverCommand("cheat", {
      input: "/work/game.nes",
      records: [],
    });

    expect(getRomWeaverCommandLabel(command)).toBe("cheat");
    expect(collectRomWeaverRunInputPaths(command)).toEqual(["/work/game.nes"]);
    expect(readRomWeaverRequestedThreadCount(command)).toBeNull();
  });

  it("builds nested patch commands and preserves patch labels", () => {
    const command = createRomWeaverCommand("patch-apply", {
      input: "/work/original.bin",
      output: "/work/output.bin",
      patches: ["/work/update.bps"],
    });

    expect(command).toEqual({
      args: {
        args: {
          input: "/work/original.bin",
          output: "/work/output.bin",
          patches: ["/work/update.bps"],
        },
        type: "apply",
      },
      type: "patch",
    });
    expect(getRomWeaverCommandLabel(command)).toBe("patch-apply");
  });

  it("normalizes run requests and collects command plus known input paths", () => {
    const request = normalizeRomWeaverRunRequest(
      {
        command: createRomWeaverCommand("patch-apply", {
          input: "/work/original.bin",
          output: "/work/output.bin",
          patches: ["/work/update.bps", "--not-a-path"],
        }),
        output: { dep_trace: true, log_level: "trace" },
      },
      { json: true },
    );

    expect(request.output).toEqual({ dep_trace: true, json: true, log_level: "trace" });
    expect(collectRomWeaverRunInputPaths(request, { knownInputPaths: ["/work/sidecar.bin"] })).toEqual([
      "/work/original.bin",
      "/work/update.bps",
      "/work/sidecar.bin",
    ]);
  });

  it("injects and clamps browser thread defaults only for threaded commands", () => {
    const request = normalizeRomWeaverRunRequest(
      createRomWeaverCommand("compress", {
        input: ["/work/source.bin"],
        output: "/work/archive.zip",
      }),
    );
    const withDefault = withRomWeaverDefaultThreads(request, 12);
    const clamped = clampRomWeaverBrowserThreadRequest(withDefault, {
      autoThreads: 4,
      defaultThreads: 12,
      maxThreads: 8,
    });

    expect(clamped.command.args.threads).toBe(8);
    expect(readRomWeaverRequestedThreadCount(clamped, { maxThreads: 8 })).toBe(8);

    const probeRequest = normalizeRomWeaverRunRequest(createRomWeaverCommand("probe", { source: "/work/archive.zip" }));
    expect(withRomWeaverDefaultThreads(probeRequest, 4)).toBe(probeRequest);
  });

  it("rejects malformed command discriminants with known command details", () => {
    expect(() => normalizeRomWeaverRunRequest({ args: {}, type: "convert" })).toThrow(
      /rom-weaver typed command has unsupported `type` field: convert .*known: "probe".*"patch"/,
    );
    expect(() =>
      normalizeRomWeaverRunRequest({
        args: { args: {}, type: "repair" },
        type: "patch",
      }),
    ).toThrow(/rom-weaver patch command has unsupported nested `type` field: repair .*known: "apply".*"create"/);
  });
});
