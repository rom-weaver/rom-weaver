import { beforeEach, describe, expect, it, vi } from "vitest";
import { RomWeaverError } from "../../src/lib/errors.ts";
import { StagedRomSourceController } from "../../src/lib/workflow/staged-rom-source.ts";
import type { SharedRomSourceState, SharedRomSourceSession } from "../../src/lib/workflow/staged-source-types.ts";
import type { InputAsset } from "../../src/lib/input/input-assets.ts";

const prep = vi.hoisted(() => ({
  getBinarySourceSize: vi.fn((source: { size?: number }) => source.size),
  prepareInputAssets: vi.fn(),
  prepareMultipleDirectInputAssets: vi.fn(),
}));

vi.mock("../../src/lib/input/input-preparation-service.ts", () => prep);

type State = SharedRomSourceState;
const makeAsset = (fileName: string, size = 10, extras: Partial<InputAsset> = {}): InputAsset => ({
  file: { _cleanup: vi.fn(async () => undefined), fileName, fileSize: size } as never,
  fileName,
  id: `asset-${fileName}`,
  kind: "rom",
  patchable: true,
  size,
  ...extras,
});

const makeController = (options: Partial<ConstructorParameters<typeof StagedRomSourceController<State>>[0]> = {}) => {
  const releaseSources = vi.fn(async () => undefined);
  const emitProgress = vi.fn();
  const trace = vi.fn();
  const controller = new StagedRomSourceController<{ name: string; size?: number }, State>({
    emitProgress,
    getExecutionOptions: () => ({ workers: { threads: 2 } }),
    getSourceId: (role, index) => `${role}-${index}`,
    id: "deep",
    runtime: { name: "browser", noteIoBatch: vi.fn(), workerIo: { releaseSources } } as never,
    trace,
    workflow: "apply",
    ...options,
  });
  return { controller, emitProgress, releaseSources, trace };
};

beforeEach(() => {
  prep.getBinarySourceSize.mockClear();
  prep.prepareInputAssets.mockReset();
  prep.prepareMultipleDirectInputAssets.mockReset();
});

describe("StagedRomSourceController stage construction", () => {
  it("creates a source with a normalized file name, size, and stable id", () => {
    const { controller } = makeController();
    const stage = controller.createInitialSource("input", { name: "/drop/game.bin", size: 25 }, 1);
    expect(stage.state).toMatchObject({
      fileName: "game.bin",
      id: "input-1",
      order: 1,
      role: "input",
      size: 25,
      sourceSize: 25,
      status: "loading",
    });
    expect(stage.internalCandidates).toEqual(new Map());
    expect(controller.createInitialSource("input", { name: "game.bin" }, 0, { id: "explicit" }).state.id).toBe(
      "explicit",
    );
  });

  it("clones selection candidates and warning text for a request", () => {
    const { controller } = makeController();
    const state = controller.createInitialSource("input", { name: "game.bin" }, 0).state;
    const candidate = {
      breadcrumbs: ["archive.zip"],
      fileName: "game.bin",
      id: "candidate",
      kind: "rom",
      patchable: true,
      selectable: true,
      size: 3,
      type: "file",
    } as never;
    state.candidates = [candidate];
    state.warnings = [{ message: "choose a ROM", role: "input" }];
    const request = controller.createSelectionRequest(state);
    expect(request).toEqual({
      candidates: [candidate],
      role: "input",
      sourceName: "game.bin",
      warnings: ["choose a ROM"],
    });
    expect(request.candidates[0]).not.toBe(candidate);
    expect((request.candidates[0] as never as { breadcrumbs: string[] }).breadcrumbs).not.toBe(candidate.breadcrumbs);
  });

  it("stages one prepared asset, emits preparation progress, and auto-selects it", async () => {
    const asset = makeAsset("game.bin", 99, {
      preparation: {
        decompressionTimeMs: 4,
        parentCompressions: [{ depth: 0, fileName: "game.zip", kind: "zip", outputSize: 99, sourceSize: 200 }],
        sourceSize: 200,
        wasDecompressed: true,
      },
    });
    prep.prepareInputAssets.mockImplementation(async (_source, options) => {
      options.onProgress({
        current: 1,
        details: { nested: true },
        hasProgress: true,
        label: "Extracting game.zip",
        percent: 50,
        total: 2,
      });
      return [asset];
    });
    const { controller, emitProgress, trace } = makeController();
    const stage = await controller.stageSource(
      controller.createInitialSource("input", { name: "game.zip", size: 200 }, 0),
    );

    expect(stage.state.status).toBe("ready");
    expect(stage.state.selectedCandidateId).toMatch(/^deep:input:1$/);
    expect(stage.state.fileName).toBe("game.bin");
    expect(stage.state.size).toBe(99);
    expect(stage.state.sourceSize).toBe(200);
    expect(stage.state.wasDecompressed).toBe(true);
    expect(stage.state.decompressionTimeMs).toBe(4);
    expect(stage.state.parentCompressions).toEqual(asset.preparation?.parentCompressions);
    expect(emitProgress).toHaveBeenCalledWith(
      expect.objectContaining({ stage: "decompress", percent: 50, role: "input" }),
    );
    expect(trace).toHaveBeenCalledWith("source.stage.start", expect.any(Object));
    expect(trace).toHaveBeenCalledWith("source.stage.finish", expect.objectContaining({ status: "ready" }));
  });

  it("keeps multiple prepared ROM candidates pending until the selected candidate is prepared", async () => {
    const first = makeAsset("first.bin", 10);
    const second = makeAsset("second.bin", 20);
    prep.prepareInputAssets.mockResolvedValueOnce([first, second]).mockResolvedValueOnce([second]);
    const selection = vi.fn(async ({ candidates }: { candidates: Array<{ id: string }> }) => ({
      id: candidates[1]?.id,
    }));
    const { controller } = makeController({ selectFile: selection });
    const stage = await controller.stageSource(controller.createInitialSource("input", { name: "weave.zip" }, 0));

    expect(stage.state.status).toBe("needsSelection");
    expect(stage.state.candidates).toHaveLength(2);
    expect(selection).not.toHaveBeenCalled();
    expect(await controller.maybeResolveBlockingStageSelection(stage)).toBe(true);
    expect(selection).toHaveBeenCalledTimes(1);
    expect(stage.state.status).toBe("ready");
    expect(stage.state.fileName).toBe("second.bin");
    expect(stage.selectedArchiveEntry).toBe("second.bin");
  });

  describe("when one archive holds several ROMs", () => {
    const cleanupOf = (asset: InputAsset) => (asset.file as unknown as { _cleanup: ReturnType<typeof vi.fn> })._cleanup;
    const pickAt =
      (index: number) =>
      async ({ candidates }: { candidates: Array<{ id: string }> }) => ({ id: candidates[index]?.id as string });
    const stageAndPick = async (assets: InputAsset[], index: number, options = {}) => {
      prep.prepareInputAssets.mockResolvedValue(assets);
      const { controller, releaseSources } = makeController({ selectFile: pickAt(index), ...options });
      const session = await controller.stageSession("input", [{ name: "collection.zip" }]);
      await controller.maybeResolveBlockingSessionSelection(session);
      return { controller, releaseSources, session, stage: session.view };
    };

    it("uses the picked ROM already unpacked, with the archive's patches, and releases the others", async () => {
      const patches = [{ file: { fileName: "english.ips" }, parentCompressions: [] }] as never;
      const assets = [makeAsset("usa.nes", 10, { sidecarPatches: patches }), makeAsset("europe.nes", 20)];
      const { stage } = await stageAndPick(assets, 1);

      // A second preparation would ask at the outer archive, which lists only the inner archives.
      expect(prep.prepareInputAssets).toHaveBeenCalledOnce();
      expect(stage.state).toMatchObject({ fileName: "europe.nes", size: 20, status: "ready" });
      expect(stage.preparedInputAssets?.map((asset) => asset.file)).toEqual([assets[1]?.file]);
      expect(stage.preparedInputAssets?.[0]?.sidecarPatches).toEqual(patches);
      expect(cleanupOf(assets[0] as InputAsset)).toHaveBeenCalledOnce();
      expect(cleanupOf(assets[1] as InputAsset)).not.toHaveBeenCalled();
    });

    it("keeps the picked ROM for a tool that releases prepared files on every pick", async () => {
      const assets = [makeAsset("usa.nes"), makeAsset("europe.nes")];
      const { stage } = await stageAndPick(assets, 0, { releasePreparedOnSelection: "always" });
      expect(prep.prepareInputAssets).toHaveBeenCalledOnce();
      expect(stage.preparedInputAssets?.map((asset) => asset.file)).toEqual([assets[0]?.file]);
      expect(cleanupOf(assets[0] as InputAsset)).not.toHaveBeenCalled();
      expect(cleanupOf(assets[1] as InputAsset)).toHaveBeenCalledOnce();
    });

    it("tells apart ROMs of the same name from two inner archives", async () => {
      const assets = [makeAsset("game.nes", 10), makeAsset("game.nes", 20)];
      const { stage } = await stageAndPick(assets, 0);
      expect(new Set(stage.state.candidates.map((candidate) => candidate.id)).size).toBe(2);
      expect(stage.preparedInputAssets?.map((asset) => asset.file)).toEqual([assets[0]?.file]);
    });

    it("keeps the rest of a disc when one of its tracks is picked", async () => {
      const assets = [
        makeAsset("track 1.bin", 40, { groupId: "disc", kind: "track" }),
        makeAsset("disc.cue", 5, { groupId: "disc", kind: "cue", patchable: false }),
        makeAsset("other.nes", 10),
      ];
      const { stage } = await stageAndPick(assets, 0);
      expect(stage.preparedInputAssets?.map((asset) => asset.fileName)).toEqual(["track 1.bin", "disc.cue"]);
      expect(cleanupOf(assets[2] as InputAsset)).toHaveBeenCalledOnce();
    });

    it("shows only the archives around the picked ROM", async () => {
      const level = (fileName: string, depth: number) => ({ depth, fileName, kind: "zip" });
      const preparation = { parentCompressions: [level("collection.zip", 0)], wasDecompressed: true };
      const assets = [
        makeAsset("usa.nes", 10, { archiveChain: [level("collection.zip", 0), level("usa.zip", 1)], preparation }),
        makeAsset("europe.nes", 20, { archiveChain: [level("collection.zip", 0), level("eu.zip", 1)], preparation }),
      ];
      const { stage } = await stageAndPick(assets, 1);
      expect(stage.state.parentCompressions?.map((entry) => entry.fileName)).toEqual(["collection.zip", "eu.zip"]);
      expect(stage.state.wasDecompressed).toBe(true);
    });

    it("releases every unpacked ROM when the pick is cancelled", async () => {
      const assets = [makeAsset("usa.nes"), makeAsset("europe.nes")];
      const { controller, releaseSources, session, stage } = await stageAndPick(assets, 9);
      expect(stage.state.status).toBe("needsSelection");
      expect(stage.preparedInputAssets).toBeUndefined();
      await controller.releaseSession(session);
      for (const asset of assets) expect(cleanupOf(asset)).toHaveBeenCalledOnce();
      expect(releaseSources).toHaveBeenCalledWith(expect.arrayContaining(assets.map((asset) => asset.file)));
    });
  });

  it("maps grouped candidates and leaves a stage pending when preparation yields ambiguity", async () => {
    const request = {
      candidates: [
        {
          candidateIds: ["rom", "track"],
          id: "disc",
          kind: "cue-disc",
          label: "disc.cue",
          patchable: true,
          selectable: true,
          type: "group",
          warnings: [],
        },
        { fileName: "rom.bin", id: "rom", kind: "rom", patchable: true, selectable: true, type: "file" },
        {
          fileName: "track.bin",
          id: "track",
          kind: "track",
          parentCandidateId: "disc",
          patchable: false,
          selectable: false,
          type: "file",
        },
      ],
      role: "input",
      sourceName: "disc.cue",
      warnings: [],
    } as never;
    prep.prepareInputAssets.mockImplementationOnce(async (_source, options) => {
      options.onCandidatesFound(request);
      return [];
    });
    const { controller } = makeController();
    const stage = await controller.stageSource(controller.createInitialSource("input", { name: "disc.cue" }, 0));
    expect(stage.state.status).toBe("needsSelection");
    const group = stage.state.candidates.find((candidate) => candidate.type === "group") as never as {
      candidateIds: string[];
      id: string;
    };
    expect(group.candidateIds).toHaveLength(2);
    expect(stage.internalCandidates.get(group.id)?.archiveEntry).toBe("disc.cue");
  });

  it("surfaces a warning when preparation fails without a candidate request", async () => {
    prep.prepareInputAssets
      .mockRejectedValueOnce(new Error("cannot read source"))
      .mockResolvedValueOnce([makeAsset("bad.bin")]);
    const { controller } = makeController();
    const stage = await controller.stageSource(controller.createInitialSource("input", { name: "bad.bin" }, 0));
    expect(stage.state.warnings).toEqual([expect.objectContaining({ message: "cannot read source", role: "input" })]);
    expect(stage.state.status).toBe("ready");
  });

  it.each([
    ["the engine cannot read the archive", "ARCHIVE_READ_FAILED", { kind: "validation" }],
    ["the engine rejects the file without its own code", "INVALID_INPUT", { kind: "validation" }],
    ["the user cancels", "CANCELLED", { kind: "cancelled" }],
  ])("prepares a source once when %s", async (_reason, code, fields) => {
    const failure = Object.assign(new Error("preparation failed"), { code, ...fields });
    prep.prepareInputAssets.mockReset().mockRejectedValue(failure);
    const { controller } = makeController();
    await expect(controller.stageSource(controller.createInitialSource("input", { name: "bad.zip" }, 0))).rejects.toBe(
      failure,
    );
    expect(prep.prepareInputAssets).toHaveBeenCalledOnce();
  });

  it.each([
    ["a worker crashed", { code: "WORKER_FAILED" }],
    ["storage could not be read", { code: "INVALID_INPUT", kind: "io" }],
    [
      "the archive file could not be opened",
      { code: "COMPRESSION_FAILED", details: { engineCode: "archive.storage_failed" }, kind: "validation" },
    ],
  ])("tries a source again when %s", async (_reason, fields) => {
    prep.prepareInputAssets
      .mockReset()
      .mockRejectedValueOnce(Object.assign(new Error("preparation failed"), fields))
      .mockResolvedValueOnce([makeAsset("game.bin")]);
    const { controller } = makeController();
    const stage = await controller.stageSource(controller.createInitialSource("input", { name: "game.zip" }, 0));
    expect(stage.state.status).toBe("ready");
    expect(prep.prepareInputAssets).toHaveBeenCalledTimes(2);
  });
});

describe("StagedRomSourceController sessions and metadata", () => {
  it("stages a single source session and rejects an empty source list", async () => {
    prep.prepareInputAssets.mockResolvedValue([makeAsset("game.bin", 4)]);
    const { controller } = makeController({ getSessionId: (role) => `${role}-session` });
    await expect(controller.stageSession("input", [])).rejects.toMatchObject({ code: "INVALID_INPUT" });
    const session = await controller.stageSession("input", [{ name: "game.bin", size: 4 }]);
    expect(session.synthetic).toBe(false);
    expect(session.stages).toHaveLength(1);
    expect(session.view.state.status).toBe("ready");
  });

  it("builds a direct multi-file cohesive disc view without prompting", async () => {
    const cue = makeAsset("disc.cue", 5, { kind: "cue", patchable: false, groupId: "disc" });
    const track = makeAsset("track.bin", 40, { kind: "track", groupId: "disc" });
    prep.prepareMultipleDirectInputAssets.mockResolvedValue([cue, track]);
    const selection = vi.fn();
    const { controller } = makeController({ getSessionId: (role) => `${role}-session`, selectFile: selection });
    const session = await controller.stageSession("input", [
      { name: "disc.cue", size: 5 },
      { name: "track.bin", size: 40 },
    ]);
    expect(session.synthetic).toBe(false);
    expect(session.view.state.status).toBe("ready");
    expect(session.view.state.selectedCandidateId).toBeDefined();
    expect(selection).not.toHaveBeenCalled();
    expect(session.view.state.size).toBe(45);
  });

  it("stages several sources independently and builds a synthetic session", async () => {
    prep.prepareMultipleDirectInputAssets.mockResolvedValue(undefined);
    prep.prepareInputAssets.mockImplementation(async (source: { name: string }) => [makeAsset(source.name)]);
    const { controller, releaseSources } = makeController({ getSessionId: (role) => `${role}-session` });
    const session = await controller.stageSession("input", [
      { name: "one.bin", size: 1 },
      { name: "two.bin", size: 2 },
    ]);
    expect(session.synthetic).toBe(true);
    expect(session.stages).toHaveLength(2);
    expect(session.view.state.id).toBe("input-session");
    expect(session.view.state.status).toBe("needsSelection");
    expect(session.view.state.sourceSize).toBe(3);
    expect(releaseSources).not.toHaveBeenCalled();
  });

  it("syncs a synthetic view from its selected owner and copies ROM identity fields", () => {
    const { controller } = makeController();
    const owner = controller.createInitialSource("input", { name: "game.bin", size: 10 }, 0);
    owner.state.status = "ready";
    owner.state.selectedCandidateId = "public-choice";
    owner.state.fileName = "selected.bin";
    owner.state.size = 10;
    owner.state.sourceSize = 20;
    owner.state.checksums = { crc32: "abc" };
    owner.state.identification = { title: "Selected" };
    owner.parentCompressions = [{ depth: 0, fileName: "archive.zip", kind: "zip" }];
    owner.state.parentCompressions = owner.parentCompressions;
    const view = controller.createInitialSource("input", { name: "view" }, 0, { id: "view" });
    view.internalCandidates.set("public-choice", { candidate: { id: "owner-choice", type: "file" } as never, owner });
    view.state.selectedCandidateId = "public-choice";
    const session: SharedRomSourceSession<{ name: string; size?: number }, State> = {
      role: "input",
      sources: [{ name: "game.bin", size: 20 }],
      stages: [owner],
      synthetic: true,
      view,
    };
    controller.syncSessionView(session);
    expect(view.state).toMatchObject({
      checksums: { crc32: "abc" },
      fileName: "selected.bin",
      identification: { title: "Selected" },
      size: 10,
      sourceSize: 20,
      status: "ready",
    });
    expect(view.parentCompressions).toEqual(owner.parentCompressions);
    expect(controller.getSelectedOwner(session)).toBe(owner);
    expect(controller.getSelectedOwner(undefined)).toBeUndefined();
  });

  it("releases prepared files and runtime sources for a session", async () => {
    const cleanup = vi.fn(async () => undefined);
    const prepared = makeAsset("prepared.bin");
    prepared.file._cleanup = cleanup;
    const { controller, releaseSources } = makeController();
    const stage = controller.createInitialSource("input", { name: "source.bin" }, 0);
    stage.preparedInputAssets = [prepared];
    const session = {
      role: "input",
      sources: [{ name: "source.bin" }],
      stages: [stage],
      synthetic: false,
      view: stage,
    } as SharedRomSourceSession<{ name: string }, State>;
    await controller.releaseSession(session);
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(releaseSources).toHaveBeenCalledWith(expect.arrayContaining([prepared.file, session.sources[0]]));
    await controller.releaseSession(undefined);
    expect(releaseSources).toHaveBeenCalledTimes(1);
  });

  it("rejects an unknown candidate and resets identity when returning to selection", () => {
    const { controller } = makeController();
    const stage = controller.createInitialSource("input", { name: "game.bin" }, 0);
    expect(() => controller.setSelectedCandidate(stage, "missing")).toThrow("Selection candidate was not found");
    stage.state.status = "ready";
    stage.state.selectedCandidateId = "picked";
    stage.state.checksums = { crc32: "bad" };
    stage.state.identification = { title: "old" };
    stage.state.parentCompressions = [{ depth: 0, fileName: "x", kind: "zip" }];
    controller.resetStageForSelection(stage);
    expect(stage.state).toMatchObject({
      checksums: undefined,
      identification: undefined,
      selectedCandidateId: undefined,
      status: "needsSelection",
    });
    expect(stage.parentCompressions).toEqual([]);
  });
});

describe("StagedRomSourceController selection recovery", () => {
  it("keeps ambiguous direct multi-file assets pending for user selection", async () => {
    const first = makeAsset("one.bin", 10);
    const second = makeAsset("two.bin", 20);
    const request = {
      candidates: [
        { fileName: "one.bin", id: "one", kind: "rom", patchable: true, selectable: true, type: "file" },
        { fileName: "two.bin", id: "two", kind: "rom", patchable: true, selectable: true, type: "file" },
      ],
      role: "input",
      sourceName: "drop",
      warnings: [],
    } as never;
    prep.prepareMultipleDirectInputAssets.mockImplementation(async (_sources, options) => {
      options.onCandidatesFound(request);
      return [first, second];
    });
    const { controller } = makeController({ getSessionId: (role) => `${role}-session` });

    const session = await controller.stageSession("input", [
      { name: "one.bin", size: 10 },
      { name: "two.bin", size: 20 },
    ]);

    expect(session.synthetic).toBe(false);
    expect(session.view.state.status).toBe("needsSelection");
    expect(session.view.state.candidates).toHaveLength(2);
  });

  it("auto-resolves a synthetic session when one candidate is available", () => {
    const { controller } = makeController({ getSessionId: (role) => `${role}-session` });
    const owner = controller.createInitialSource("input", { name: "game.bin", size: 4 }, 0);
    const publicId = "deep:input:owner";
    owner.state.candidates = [
      { fileName: "game.bin", id: publicId, kind: "rom", patchable: true, selectable: true, type: "file" },
    ] as never;
    owner.state.selectedCandidateId = publicId;
    owner.state.status = "ready";
    owner.internalCandidates.set(publicId, { candidate: { id: "owner" }, owner });
    const session = controller.buildSyntheticSession("input", [{ name: "game.bin", size: 4 }], [owner]);

    expect(session.view.state.status).toBe("ready");
    expect(session.view.state.selectedCandidateId).toBe(publicId);
    expect(controller.getSelectedOwner(session)).toBe(owner);
  });

  it("retries a selected synthetic owner once and copies its identity to the view", async () => {
    const selection = vi.fn(async () => ({ id: "deep:input:choice" }));
    const { controller } = makeController({ selectFile: selection });
    const owner = controller.createInitialSource("input", { name: "game.bin", size: 4 }, 0);
    owner.state.candidates = [
      { fileName: "game.bin", id: "deep:input:choice", kind: "rom", patchable: true, selectable: true, type: "file" },
    ] as never;
    owner.state.status = "needsSelection";
    owner.internalCandidates.set("deep:input:choice", {
      candidate: { fileName: "game.bin", id: "owner", selectable: true, type: "file" },
      owner,
    });
    owner.preparedInputAssets = [makeAsset("game.bin", 4)];
    const view = controller.createInitialSource("input", { name: "view.bin" }, 0, { id: "view" });
    view.state.status = "needsSelection";
    view.state.candidates = owner.state.candidates;
    view.internalCandidates.set("deep:input:choice", { owner, candidate: { id: "owner" } });
    const session = { role: "input", sources: [owner.source], stages: [owner], synthetic: true, view } as never;

    await expect(controller.maybeResolveBlockingSessionSelection(session)).resolves.toBe(true);
    expect(selection).toHaveBeenCalledOnce();
    expect(view.state.status).toBe("ready");
    expect(view.state.selectedCandidateId).toBe("deep:input:choice");
    expect(controller.getSelectedOwner(session)).toBe(owner);
  });

  it("stops after repeated selection attempts and maps preparation failures", async () => {
    const { controller } = makeController();
    const repeated = controller.createInitialSource("input", { name: "repeat.zip" }, 0);
    const retry = (
      controller as unknown as {
        maybeResolveBlockingSessionSelectionWithRetryGuard: (session: unknown, keys: Set<string>) => Promise<boolean>;
      }
    ).maybeResolveBlockingSessionSelectionWithRetryGuard;
    repeated.state.fileName = "repeat.zip";
    await expect(
      retry({ view: repeated }, new Set(Array.from({ length: 12 }, (_, index) => `key-${index}`))),
    ).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });

    const failing = controller.createInitialSource("input", { name: "bad.bin" }, 0);
    prep.prepareInputAssets.mockRejectedValueOnce(new RomWeaverError("INVALID_INPUT", "cannot prepare"));
    await expect(controller.prepareSelectedSource(failing)).rejects.toThrow("cannot prepare");
    expect(failing.state.status).toBe("loading");
  });

  it("converts a cancelled selection into a selection-skipped error", async () => {
    const cancelled = Object.assign(new Error("Interactive selection was cancelled"), {
      code: "CANCELLED",
      details: { engineCode: "selection.cancelled" },
    });
    const { controller } = makeController();
    const stage = controller.createInitialSource("input", { name: "cancelled.zip" }, 0);
    prep.prepareInputAssets.mockRejectedValueOnce(cancelled);
    await expect(controller.stageSource(stage)).rejects.toMatchObject({ code: "WORKFLOW_SELECTION_SKIPPED" });
  });
});
