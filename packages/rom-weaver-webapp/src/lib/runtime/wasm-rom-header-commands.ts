import type {
  BlankCopierHeader,
  N64ByteOrderTarget,
  RomHeaderInfo,
} from "../../wasm/generated/rom-weaver-rust-types.d.ts";
import { createRomWeaverCommand } from "../../wasm/index.ts";
import { getRomWeaverFailureCode } from "../../workers/rom-weaver/runner-errors.ts";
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

/** A `header` command that rewrites a ROM's header, and the options it takes. */
type RomHeaderEdit =
  | { tool: "remove" }
  | { blank: BlankCopierHeader; tool: "add" }
  | { to: N64ByteOrderTarget; tool: "n64-byte-order" }
  | { tool: "repair" };

type RomHeaderCommandInput = {
  inputPath: string;
  signal?: AbortSignal;
};

/** `ERROR_CODE_NO_ROM_HEADER` in `rom-weaver-core`. */
const NO_ROM_HEADER_CODE = "probe.no_rom_header";

/** The `details.rom_info` object `probe` reports, or null when the run carried none. */
const readRomInfoDetails = (details: unknown): RomHeaderInfo | null => {
  const info = asRecord(asRecord(details)?.rom_info);
  return info && typeof info.system === "string" ? (info as unknown as RomHeaderInfo) : null;
};

/** Never prompts: a second prompt could pick another ROM than the first. */
const runOptions = (input: RomHeaderCommandInput) =>
  toRomWeaverOptions({ interactiveSelectionEnabled: false, knownInputPaths: [input.inputPath], signal: input.signal });

/** Read a staged ROM's internal header with `probe`, or null when it has none that can be read. */
const invokeRomWeaverRomInfoWorker = async (input: RomHeaderCommandInput): Promise<RomHeaderInfo | null> => {
  const command = createRomWeaverCommand("probe", { input: input.inputPath, rom_info: true });
  const result = await runRomWeaverJson(command, runOptions(input));
  if (getRomWeaverFailureCode(result) === NO_ROM_HEADER_CODE) return null;
  ensureRomWeaverSuccess(result, "Reading the ROM header failed");
  const terminal = getTerminalEvent(result);
  return readRomInfoDetails(terminal ? getRomWeaverRunEventDetails(terminal) : undefined);
};

const headerEditArgs = (edit: RomHeaderEdit): Record<string, unknown> => {
  switch (edit.tool) {
    case "add":
      return { blank: edit.blank };
    case "n64-byte-order":
      return { to: edit.to };
    case "remove":
    case "repair":
      return {};
  }
};

/** Write a new ROM with one header tool. The output keeps the input's bytes apart from the edit. */
const invokeRomWeaverRomHeaderEditWorker = async (
  input: RomHeaderCommandInput & {
    edit: RomHeaderEdit;
    /** `extracted_path` of the ROM that `probe` read from an archive. */
    extractedPath?: string;
    outputName: string;
  },
) => {
  const outputFileName = getPathBaseName(input.outputName, "rom.bin");
  return runWithRomWeaverOutputScope(input.inputPath, outputFileName, [input.inputPath], async (outputPath) => {
    const command = createRomWeaverCommand(`header-${input.edit.tool}`, {
      ...headerEditArgs(input.edit),
      ...(input.extractedPath ? { select: [input.extractedPath] } : {}),
      force: true,
      input: input.inputPath,
      output: outputPath,
    } as never);
    const result = await runRomWeaverJson(command, runOptions(input));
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
