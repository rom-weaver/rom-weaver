import {
  invokeRomWeaverRomHeaderEditWorker,
  invokeRomWeaverRomInfoWorker,
} from "../../lib/runtime/wasm-command-runtime.ts";
import type { RomHeaderEdit } from "../../lib/runtime/wasm-rom-header-commands.ts";
import { readRuntimeOutputBlob } from "../../storage/vfs/runtime-output.ts";
import type { BrowserSourceRef } from "../../types/source.ts";

const { browserRuntime } = await import("./workflow-runtime.ts");

type BrowserRomHeaderInput = {
  fileName: string;
  signal?: AbortSignal;
  source: BrowserSourceRef;
};

const stageRomHeaderInput = (input: BrowserRomHeaderInput) =>
  browserRuntime.workerIo.stageSource({
    fallbackFileName: input.fileName || "rom.bin",
    pathPrefix: "rom-header-input",
    scope: "checksum",
    source: input.source,
  });

/** Read a ROM's internal header: title, region, cartridge type, save type and checksum. */
const readRomHeader = async (input: BrowserRomHeaderInput) => {
  const staged = await stageRomHeaderInput(input);
  try {
    return await invokeRomWeaverRomInfoWorker({ inputPath: staged.filePath, signal: input.signal });
  } finally {
    await staged.cleanup().catch(() => undefined);
  }
};

/** Write a copy of a ROM with one header edit, as a file ready to download. */
const editRomHeader = async (
  input: BrowserRomHeaderInput & { edit: RomHeaderEdit; extractedPath?: string; outputName: string },
) => {
  const staged = await stageRomHeaderInput(input);
  try {
    const result = await invokeRomWeaverRomHeaderEditWorker({
      edit: input.edit,
      extractedPath: input.extractedPath,
      inputPath: staged.filePath,
      outputName: input.outputName,
      signal: input.signal,
    });
    const output = await browserRuntime.workerIo.createWorkerOutput(
      result,
      input.outputName,
      "The ROM header edit did not return a ROM",
    );
    try {
      const blob = await readRuntimeOutputBlob(output);
      return {
        file: new File([blob], input.outputName, { type: "application/octet-stream" }),
        warnings: result.warnings,
      };
    } finally {
      await output.dispose();
    }
  } finally {
    await staged.cleanup().catch(() => undefined);
  }
};

export { editRomHeader, readRomHeader };
