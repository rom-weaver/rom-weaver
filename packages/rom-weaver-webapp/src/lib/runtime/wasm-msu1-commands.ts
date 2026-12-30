import type { LogLevel } from "../../types/logging.ts";
import { createRomWeaverCommand } from "../../wasm/index.ts";
import type { Msu1PackPlan } from "../../wasm/generated/rom-weaver-rust-types.d.ts";
import { getRomWeaverRunEventDetails } from "../../workers/rom-weaver/rom-weaver-run-events.ts";
import { toRomWeaverOptions } from "./run-options.ts";
import { asRecord, ensureRomWeaverSuccess, getTerminalEvent } from "./run-result-parsing.ts";
import { runRomWeaverJson } from "./wasm-command-shared.ts";

type RuntimeMsu1PlanInput = {
  /** Guest paths of the pack files. */
  inputs: string[];
  /** The name the pack takes: the ROM's file name without its extension. */
  name: string;
  /** The guest folder the plan names its copies in. */
  output: string;
  logLevel?: LogLevel | string;
  signal?: AbortSignal;
};

type RuntimeMsu1ZipInput = {
  /** Guest paths of the pack files, in the order of `entryNames`. */
  inputs: string[];
  /** The name each input takes inside the ZIP. */
  entryNames: string[];
  output: string;
  logLevel?: LogLevel | string;
  signal?: AbortSignal;
};

// Tracks are raw PCM, which deflate barely shrinks, and a pack can hold hundreds of megabytes.
const MSU1_ZIP_CODEC = "store";

const isPlannedFile = (file: ReturnType<typeof asRecord>) =>
  typeof file?.source === "string" && typeof file.name === "string";

const isNumberArray = (value: unknown) => Array.isArray(value) && value.every((entry) => typeof entry === "number");

const parseMsu1Plan = (value: unknown): Msu1PackPlan => {
  const plan = asRecord(value);
  const files = Array.isArray(plan?.files) ? plan.files.map(asRecord) : null;
  const hasNames = typeof plan?.name === "string" && typeof plan.pack_name === "string";
  const hasTrackLists = isNumberArray(plan?.missing_tracks) && isNumberArray(plan?.bad_tracks);
  const hasLists = hasTrackLists && Array.isArray(plan?.skipped);
  const hasFiles = typeof plan?.has_data_file === "boolean" && files?.every(isPlannedFile);
  if (!(plan && hasNames && hasLists && hasFiles)) {
    throw new Error("The MSU-1 pack plan is missing or malformed.");
  }
  return plan as unknown as Msu1PackPlan;
};

/** Plan renaming an MSU-1 pack with the engine's `tools msu1` dry run, which reads only track headers. */
const invokeRomWeaverMsu1Plan = async (input: RuntimeMsu1PlanInput): Promise<Msu1PackPlan> => {
  const command = createRomWeaverCommand("tools-msu1", {
    input: input.inputs,
    name: input.name,
    output: input.output,
  });
  const result = await runRomWeaverJson(
    { command, dry_run: true },
    toRomWeaverOptions({
      interactiveSelectionEnabled: false,
      invalidateMountCacheBeforeRun: true,
      knownInputPaths: input.inputs,
      logLevel: input.logLevel,
      signal: input.signal,
    }),
  );
  ensureRomWeaverSuccess(result, "Could not read the MSU-1 pack.");
  const terminal = getTerminalEvent(result);
  return parseMsu1Plan(asRecord(terminal ? getRomWeaverRunEventDetails(terminal) : null)?.msu1);
};

/** Write a stored `.zip` of the inputs under their new names. */
const invokeRomWeaverMsu1Zip = async (input: RuntimeMsu1ZipInput): Promise<void> => {
  const command = createRomWeaverCommand("compress", {
    codec: [MSU1_ZIP_CODEC],
    entry_names: input.entryNames,
    format: "zip",
    input: input.inputs,
    output: input.output,
  });
  const result = await runRomWeaverJson(
    command,
    toRomWeaverOptions({
      interactiveSelectionEnabled: false,
      invalidateMountCacheBeforeRun: true,
      knownInputPaths: input.inputs,
      logLevel: input.logLevel,
      signal: input.signal,
    }),
  );
  ensureRomWeaverSuccess(result, "Could not write the MSU-1 pack.");
};

export { invokeRomWeaverMsu1Plan, invokeRomWeaverMsu1Zip };
