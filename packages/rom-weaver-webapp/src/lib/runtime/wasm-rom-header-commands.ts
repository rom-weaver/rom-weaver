import type {
  BlankCopierHeader,
  N64ByteOrderTarget,
  RomHeaderInfo,
} from "../../wasm/generated/rom-weaver-rust-types.d.ts";
import { createRomWeaverCommand } from "../../wasm/index.ts";
import { getRomWeaverRunEventDetails } from "../../workers/rom-weaver/rom-weaver-run-events.ts";
import { getPathBaseName } from "../path-utils.ts";
import { toRomWeaverOptions } from "./run-options.ts";
import { runWithRomWeaverOutputScope } from "./run-output-paths.ts";
import {
  asRecord,
  ensureRomWeaverSuccess,
  getEmittedFileDetails,
  getRunResultTiming,
  getRunResultWarnings,
  getTerminalEvent,
} from "./run-result-parsing.ts";
import { runRomWeaverJson } from "./wasm-command-shared.ts";

/** A `tools` command that rewrites a ROM's header, and the options it takes. */
type RomHeaderEdit =
  | { tool: "header-remove" }
  | { blank: BlankCopierHeader; tool: "header-add" }
  | { to: N64ByteOrderTarget; tool: "n64-byte-order" }
  | { tool: "repair-checksum" };

type RomHeaderCommandInput = {
  inputPath: string;
  signal?: AbortSignal;
};

/** The `details.rom_info` object `rom info` reports, or null when the run carried none. */
const readRomInfoDetails = (details: unknown): RomHeaderInfo | null => {
  const info = asRecord(asRecord(details)?.rom_info);
  return info && typeof info.system === "string" ? (info as unknown as RomHeaderInfo) : null;
};

/** Read a staged ROM's internal header with `rom info`. */
const invokeRomWeaverRomInfoWorker = async (input: RomHeaderCommandInput): Promise<RomHeaderInfo> => {
  const command = createRomWeaverCommand("rom-info", { input: input.inputPath, no_extract: true });
  const result = await runRomWeaverJson(
    command,
    toRomWeaverOptions({ knownInputPaths: [input.inputPath], signal: input.signal }),
  );
  ensureRomWeaverSuccess(result, "Reading the ROM header failed");
  const terminal = getTerminalEvent(result);
  const info = readRomInfoDetails(terminal ? getRomWeaverRunEventDetails(terminal) : undefined);
  if (!info) throw new Error("Reading the ROM header returned no header fields");
  return info;
};

const headerEditArgs = (edit: RomHeaderEdit): Record<string, unknown> => {
  switch (edit.tool) {
    case "header-add":
      return { blank: edit.blank };
    case "n64-byte-order":
      return { to: edit.to };
    case "header-remove":
    case "repair-checksum":
      return {};
  }
};

/** Write a new ROM with one header tool. The output keeps the input's bytes apart from the edit. */
const invokeRomWeaverRomHeaderEditWorker = async (
  input: RomHeaderCommandInput & { edit: RomHeaderEdit; outputName: string },
) => {
  const outputFileName = getPathBaseName(input.outputName, "rom.bin");
  return runWithRomWeaverOutputScope(input.inputPath, outputFileName, [input.inputPath], async (outputPath) => {
    const command = createRomWeaverCommand(`tools-${input.edit.tool}`, {
      ...headerEditArgs(input.edit),
      force: true,
      input: input.inputPath,
      no_extract: true,
      output: outputPath,
    } as never);
    const result = await runRomWeaverJson(
      command,
      toRomWeaverOptions({ knownInputPaths: [input.inputPath], signal: input.signal }),
    );
    ensureRomWeaverSuccess(result, "The ROM header edit failed");
    const emitted = getEmittedFileDetails(result);
    return {
      fileName: outputFileName,
      filePath: emitted?.path || outputPath,
      size: emitted?.sizeBytes,
      timing: getRunResultTiming(result),
      warnings: getRunResultWarnings(result),
    };
  });
};

export { invokeRomWeaverRomHeaderEditWorker, invokeRomWeaverRomInfoWorker };
export type { RomHeaderEdit };
