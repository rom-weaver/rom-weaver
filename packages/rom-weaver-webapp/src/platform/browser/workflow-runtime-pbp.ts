import { ROM_SPECIFIC_COMPRESSION_FORMAT_REGISTRY } from "../../lib/compression/container-format-registry.ts";
import { createRomWeaverOutputScope } from "../../lib/runtime/run-output-paths.ts";
import { invokeRomWeaverCompressionCreateWorker } from "../../lib/runtime/wasm-command-runtime.ts";
import type { RomSpecificRuntimeAdapter } from "../../lib/runtime/workflow-runtime-core.ts";
import type { RuntimeWorkerIo } from "../../types/workflow-runtime-adapter.ts";
import { hydrateCueSidecars, isolateStagedCue, pointSheetAtStagedTracks } from "./workflow-runtime-chd.ts";
import { joinPath } from "./workflow-runtime-helpers.ts";

const PBP_ROM_SPECIFIC_FORMAT = ROM_SPECIFIC_COMPRESSION_FORMAT_REGISTRY.pbp;

type PbpCreateInput = Parameters<NonNullable<RomSpecificRuntimeAdapter["createPbp"]>>[0];
type PbpDiscInput = NonNullable<PbpCreateInput["discs"]>[number];
type PbpTraceContext = Pick<PbpCreateInput, "logLevel" | "onLog">;
type StagedSource = Awaited<ReturnType<RuntimeWorkerIo["stageSource"]>>;

type StagePbpDiscInput = {
  workerIo: RuntimeWorkerIo;
  disc: PbpDiscInput;
  index: number;
  isolatedRoot: string;
  trace: PbpTraceContext;
};

const stagePbpDisc = async ({
  workerIo,
  disc,
  index,
  isolatedRoot,
  trace,
}: StagePbpDiscInput): Promise<{ cleanups: Array<() => Promise<void>>; cuePath: string; knownPaths: string[] }> => {
  const stagedSheet = await workerIo.stageSource({
    fallbackFileName: disc.fileName || `disc-${index + 1}.cue`,
    pathPrefix: `${PBP_ROM_SPECIFIC_FORMAT.pathPrefix.create}-${index + 1}`,
    scope: PBP_ROM_SPECIFIC_FORMAT.scope,
    source: disc.sheet,
    trace,
  });
  let stagedTracks: StagedSource[] = [];
  try {
    stagedTracks = disc.imageFiles.length
      ? await workerIo.stageSources(
          disc.imageFiles.map((entry, trackIndex) => ({
            fallbackFileName: entry.fileName || `disc-${index + 1}-track-${trackIndex + 1}.bin`,
            pathPrefix: `${PBP_ROM_SPECIFIC_FORMAT.pathPrefix.sidecar}-${index + 1}-${trackIndex + 1}`,
            scope: PBP_ROM_SPECIFIC_FORMAT.scope,
            source: entry.source,
            trace,
          })),
        )
      : [];
  } catch (error) {
    await stagedSheet.cleanup().catch(() => undefined);
    throw error;
  }
  const cleanups = [stagedSheet.cleanup, ...stagedTracks.map((entry) => entry.cleanup)];
  const knownPaths = [stagedSheet.filePath, ...stagedTracks.map((entry) => entry.filePath)];
  try {
    if (stagedTracks.length > 0) {
      await pointSheetAtStagedTracks(stagedSheet.filePath, stagedTracks, disc.imageFiles);
    }
    const cuePath = /\.cue$/i.test(stagedSheet.filePath)
      ? await isolateStagedCue(stagedSheet.filePath, joinPath(isolatedRoot, `disc-${index + 1}`), trace)
      : stagedSheet.filePath;
    if (!knownPaths.includes(cuePath)) knownPaths.push(cuePath);
    if (/\.cue$/i.test(cuePath)) {
      await hydrateCueSidecars(cuePath, knownPaths, trace);
    }
    return { cleanups, cuePath, knownPaths };
  } catch (error) {
    await Promise.all(cleanups.map((cleanup) => cleanup().catch(() => undefined)));
    throw error;
  }
};

const stagePbpDiscInputs = async ({
  cleanups,
  discInputs,
  isolatedRoot,
  trace,
  workerIo,
}: {
  cleanups: Array<() => Promise<void>>;
  discInputs: PbpDiscInput[];
  isolatedRoot: string;
  trace: PbpTraceContext;
  workerIo: RuntimeWorkerIo;
}) => {
  const inputPaths: string[] = [];
  const knownInputPaths: string[] = [];
  for (let index = 0; index < discInputs.length; index += 1) {
    const disc = discInputs[index];
    if (!disc) continue;
    const staged = await stagePbpDisc({ workerIo, disc, index, isolatedRoot, trace });
    cleanups.push(...staged.cleanups);
    inputPaths.push(staged.cuePath);
    for (const path of staged.knownPaths) {
      if (!knownInputPaths.includes(path)) knownInputPaths.push(path);
    }
  }
  return { inputPaths, knownInputPaths };
};

const cleanupPbpRun = async (
  outputScope: ReturnType<typeof createRomWeaverOutputScope>,
  cleanups: Array<() => Promise<void>>,
) => {
  await outputScope.cleanup().catch(() => undefined);
  for (const cleanup of cleanups) await cleanup().catch(() => undefined);
};

const createBrowserPbpRuntime = (workerIo: RuntimeWorkerIo): Pick<RomSpecificRuntimeAdapter, "createPbp"> => ({
  createPbp: async ({
    source,
    fileName,
    outputName,
    compressionProfile,
    discs,
    imageFiles,
    threads,
    logLevel,
    onLog,
    onProgress,
    signal,
  }) => {
    const trace: PbpTraceContext = { logLevel, onLog };
    const discInputs: PbpDiscInput[] = discs?.length
      ? discs
      : [{ fileName: fileName || "disc.cue", imageFiles: imageFiles ?? [], sheet: source }];
    const outputScope = createRomWeaverOutputScope();
    const cleanups: Array<() => Promise<void>> = [];
    try {
      const staged = await stagePbpDiscInputs({
        cleanups,
        discInputs,
        isolatedRoot: outputScope.rootPath,
        trace,
        workerIo,
      });
      const outputFileName = outputName || "output.pbp";
      const result = await invokeRomWeaverCompressionCreateWorker(
        {
          format: "pbp",
          inputPaths: staged.inputPaths,
          invalidateMountCacheBeforeRun: true,
          knownInputPaths: staged.knownInputPaths,
          levelProfile: compressionProfile,
          logLevel,
          outputFileName,
          signal,
          threads,
        },
        onProgress,
        onLog,
      );
      return workerIo.createWorkerOutput(
        outputName ? { ...result, fileName: outputName } : result,
        outputFileName,
        "PBP compression worker did not return browser output",
      );
    } finally {
      await cleanupPbpRun(outputScope, cleanups);
    }
  },
});

export { createBrowserPbpRuntime };
