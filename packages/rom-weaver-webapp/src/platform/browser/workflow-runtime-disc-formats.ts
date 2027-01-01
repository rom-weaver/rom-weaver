import { COMPRESSION_DEFAULTS } from "../../lib/compression/compression-metadata.ts";
import { ROM_SPECIFIC_COMPRESSION_FORMAT_REGISTRY } from "../../lib/compression/container-format-registry.ts";
import { invokeRomWeaverCompressionCreateWorker } from "../../lib/runtime/wasm-command-runtime.ts";
import type { RomSpecificRuntimeAdapter } from "../../lib/runtime/workflow-runtime-core.ts";
import type { RuntimeWorkerIo } from "../../types/workflow-runtime-adapter.ts";
import { withCodecLevel } from "./workflow-runtime-helpers.ts";

type ImageCreateRequest = Parameters<NonNullable<RomSpecificRuntimeAdapter["createCso"]>>[0];

type ImageCreateFormat = Pick<
  Parameters<typeof invokeRomWeaverCompressionCreateWorker>[0],
  "codecs" | "levelProfile" | "rvzBlockSize"
> & { format: "cso" | "rvz" | "zso" };

/** Creates one compressed image from one staged ISO. */
const runImageCreate = (
  workerIo: RuntimeWorkerIo,
  { source, fileName, outputName, threads, logLevel, onLog, onProgress, signal }: ImageCreateRequest,
  { format, ...codecOptions }: ImageCreateFormat,
) => {
  const registration = ROM_SPECIFIC_COMPRESSION_FORMAT_REGISTRY[format];
  return workerIo.runPathWorkerToOutput({
    failureMessage: `${format.toUpperCase()} compression worker did not return browser output`,
    fallbackFileName: fileName || "input.iso",
    outputName,
    pathPrefix: registration.pathPrefix.create,
    run: async (workerSource) => {
      const result = await invokeRomWeaverCompressionCreateWorker(
        {
          ...codecOptions,
          format,
          inputPaths: [workerSource.filePath],
          invalidateMountCacheBeforeRun: true,
          knownInputPaths: [workerSource.filePath],
          logLevel,
          outputFileName: outputName || `output.${format}`,
          signal,
          threads,
        },
        onProgress,
        onLog,
      );
      return outputName ? { ...result, fileName: outputName } : result;
    },
    scope: registration.scope,
    source,
    trace: { logLevel, onLog },
  });
};

/** CSO and ZSO creation, with the format's fixed codec at the requested compression level. */
const createBlockImage =
  (workerIo: RuntimeWorkerIo, format: "cso" | "zso"): NonNullable<RomSpecificRuntimeAdapter["createCso"]> =>
  (request) =>
    runImageCreate(workerIo, request, { format, levelProfile: request.compressionProfile });

const Z3DS_ROM_SPECIFIC_FORMAT = ROM_SPECIFIC_COMPRESSION_FORMAT_REGISTRY.z3ds;

const createBrowserDiscFormatsRuntime = (
  workerIo: RuntimeWorkerIo,
): Pick<RomSpecificRuntimeAdapter, "createCso" | "createRvz" | "createZ3ds" | "createZso"> => ({
  createCso: createBlockImage(workerIo, "cso"),
  createZso: createBlockImage(workerIo, "zso"),
  createRvz: async (request) =>
    runImageCreate(workerIo, request, {
      format: "rvz",
      codecs: withCodecLevel(request.codec || COMPRESSION_DEFAULTS.rvzCodec, request.compressionLevel),
      rvzBlockSize: request.blockSize,
    }),
  createZ3ds: async ({
    source,
    fileName,
    outputName,
    threads,
    compressionLevel,
    logLevel,
    onLog,
    onProgress,
    signal,
  }) =>
    workerIo.runPathWorkerToOutput({
      failureMessage: "Z3DS compression worker did not return browser output",
      fallbackFileName: fileName || "input.3ds",
      outputName,
      pathPrefix: Z3DS_ROM_SPECIFIC_FORMAT.pathPrefix.create,
      run: async (workerSource) => {
        const outputFileName = outputName || "output.z3ds";
        const codecs = withCodecLevel(COMPRESSION_DEFAULTS.z3dsCodec, compressionLevel);
        const result = await invokeRomWeaverCompressionCreateWorker(
          {
            codecs,
            format: "z3ds",
            inputPaths: [workerSource.filePath],
            invalidateMountCacheBeforeRun: true,
            knownInputPaths: [workerSource.filePath],
            logLevel,
            outputFileName,
            signal,
            threads,
          },
          onProgress,
          onLog,
        );
        return outputName ? { ...result, fileName: outputName } : result;
      },
      scope: Z3DS_ROM_SPECIFIC_FORMAT.scope,
      source,
      trace: { logLevel, onLog },
    }),
});

export { createBrowserDiscFormatsRuntime };
