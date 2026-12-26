import type { SaveConvertCommand } from "../../wasm/generated/rom-weaver-rust-types.d.ts";
import { createRomWeaverCommand } from "../../wasm/index.ts";
import { getRomWeaverRunEventDetails } from "../../workers/rom-weaver/rom-weaver-run-events.ts";
import { toRomWeaverOptions } from "./run-options.ts";
import { runWithRomWeaverOutputScope } from "./run-output-paths.ts";
import { ensureRomWeaverSuccess, getRunResultWarnings, getTerminalEvent } from "./run-result-parsing.ts";
import { runRomWeaverJson } from "./wasm-command-shared.ts";

type RuntimeSaveConvertInput = Omit<SaveConvertCommand, "force" | "output"> & { signal?: AbortSignal };

/** `suffix` follows the output's base name, such as `.sav` or `-2.mpk`. */
type ConvertedSaveOutput = { path: string; size: number; suffix: string };

const isConvertedOutput = (value: unknown): value is ConvertedSaveOutput => {
  const output = value as Partial<ConvertedSaveOutput> | null;
  return typeof output?.path === "string" && typeof output.suffix === "string" && typeof output.size === "number";
};

const readConvertedOutputs = (details: unknown): ConvertedSaveOutput[] => {
  const outputs = (details as { save_convert?: { outputs?: unknown } } | null | undefined)?.save_convert?.outputs;
  const valid = Array.isArray(outputs) ? outputs.filter(isConvertedOutput) : [];
  if (!valid.length) throw new Error("Save conversion did not report an output file");
  return valid;
};

/** Converts staged saves. The caller MUST call `cleanup` once it has read the outputs. */
const invokeRomWeaverSaveConvertWorker = ({ signal, ...args }: RuntimeSaveConvertInput) => {
  const paths = [...args.input, args.template, args.rom].filter((path): path is string => Boolean(path));
  return runWithRomWeaverOutputScope(paths[0] ?? "", "converted-save", paths, async (output) => {
    const result = await runRomWeaverJson(
      createRomWeaverCommand("save-convert", { ...args, output, force: true }),
      toRomWeaverOptions({ knownInputPaths: paths, signal, invalidateMountCacheBeforeRun: true }),
    );
    ensureRomWeaverSuccess(result, "Save convert failed");
    const terminal = getTerminalEvent(result);
    return {
      outputs: readConvertedOutputs(terminal ? getRomWeaverRunEventDetails(terminal) : undefined),
      warnings: getRunResultWarnings(result),
    };
  });
};

export type { RuntimeSaveConvertInput };
export { invokeRomWeaverSaveConvertWorker };
