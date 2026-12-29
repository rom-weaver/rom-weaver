import type { CheatRecord } from "../../lib/cheats/model.ts";
import type { WorkflowRuntime } from "../../types/workflow-runtime-adapter.ts";
import type { SourceRef } from "../../types/source.ts";
import { createVfsFileRef } from "../../storage/vfs/source-ref.ts";
import { gateWeaveChainChecks } from "../../lib/weave/weave-targets.ts";
import { toCheatPatchNameSuffix } from "./cheat-patch-name.ts";

type WeavePatch = Parameters<NonNullable<NonNullable<WorkflowRuntime["weave"]>["create"]>>[0]["patches"][number];
type WeaveCheatSelection = { record: CheatRecord; position: number };

type ApplyPatch = NonNullable<WorkflowRuntime["patch"]["applyPatch"]>;
type CheatExportSnapshot = NonNullable<
  Awaited<ReturnType<NonNullable<NonNullable<WorkflowRuntime["cheat"]>["run"]>>>["patches"]
>[number];

const groupCheatsByPosition = (cheats: readonly WeaveCheatSelection[], patchCount: number) => {
  const groups = new Map<number, CheatRecord[]>();
  for (const { record, position } of cheats) {
    if (!Number.isInteger(position) || position < 0 || position > patchCount) {
      throw new Error(`Cheat position ${position} exceeds the ${patchCount} patch steps`);
    }
    groups.set(position, [...(groups.get(position) || []), record]);
  }
  return groups;
};

/** Compare codes MUST resolve against the bytes at their chosen position, so the patches before it run first. */
const applyPrefixPatches = async ({
  patchBasis,
  prefix,
  rom,
  runtime,
  signal,
}: {
  patchBasis: "auto" | "base" | "previous";
  prefix: WeavePatch[];
  rom: SourceRef;
  runtime: WorkflowRuntime;
  signal: AbortSignal;
}) => {
  const applyPatch = runtime.patch.applyPatch;
  if (!applyPatch) throw new Error("Patch application is not available in this runtime");
  return applyPatch({
    input: rom,
    patches: prefix.map((patch) => ({ patchFile: patch.source as SourceRef, patchFileName: patch.fileName })),
    options: {
      defaultPatchBasis: patchBasis,
      headerModes: prefix.map((patch) => patch.header || "auto"),
      patchBasis: prefix.map((patch) => patch.basis || patchBasis),
      patchIds: prefix.map((patch) => patch.id || ""),
      patchInputs: prefix.map((patch) => patch.input ?? null),
      patchTargets: prefix.map((patch) => patch.target ?? null),
      patchInputChecks: prefix.map((patch) => patch.inputChecks || ""),
      patchOutputChecks: prefix.map((patch) => patch.outputChecks || ""),
      outputHeader: "keep",
    },
    signal,
  });
};

/** The ids in use across the exported stack, and how many cheat patches have been numbered so far. */
type CheatPatchIds = { cheatCount: number; taken: Set<string> };

/** Turn a classified cheat into a weave patch, under the next number and an id that no other patch has. */
const takeNextCheatPatch = ({
  ids,
  record,
  snapshot,
  target,
}: {
  ids: CheatPatchIds;
  record: CheatRecord;
  snapshot: CheatExportSnapshot;
  target: WeavePatch["target"];
}): WeavePatch => {
  ids.cheatCount += 1;
  const cheatIndex = ids.cheatCount;
  let id = `cheat-${cheatIndex}`;
  while (ids.taken.has(id)) id = `${id}-cheat`;
  ids.taken.add(id);
  const name = record.description || record.id;
  const slug = toCheatPatchNameSuffix(name).replace(/\s+/g, "-") || "cheat";
  const fileName = `cheat-${cheatIndex}-${slug}.${snapshot.format}`;
  return {
    id,
    name,
    description: record.rawCode || name,
    fileName,
    source: new File([Uint8Array.from(snapshot.bytes)], fileName),
    header: "keep",
    basis: "previous",
    ...(target ? { target } : {}),
  };
};

/** Append the cheats of one position to the stack, resolved against the output of the patches before it. */
const appendCheatGroup = async ({
  classify,
  expanded,
  ids,
  onProgress,
  patchBasis,
  records,
  rom,
  runtime,
  signal,
  target,
}: {
  classify: NonNullable<NonNullable<WorkflowRuntime["cheat"]>["run"]>;
  expanded: WeavePatch[];
  ids: CheatPatchIds;
  onProgress: (label: string) => void;
  patchBasis: "auto" | "base" | "previous";
  records: CheatRecord[];
  rom: SourceRef;
  runtime: WorkflowRuntime;
  signal: AbortSignal;
  target: WeavePatch["target"];
}) => {
  onProgress(`Preparing ${records.length} cheat patch${records.length === 1 ? "" : "es"}`);
  const checks = gateWeaveChainChecks(
    expanded.map((patch) => ({ ...patch, enabled: !patch.optional, authoredInputChecks: !!patch.inputChecks })),
  );
  const prefix = expanded.flatMap((patch, index) => (patch.optional ? [] : [{ ...patch, ...checks[index] }]));
  let prefixOutput: Awaited<ReturnType<ApplyPatch>> | undefined;
  try {
    let source = rom;
    if (prefix.length) {
      prefixOutput = await applyPrefixPatches({ patchBasis, prefix, rom, runtime, signal });
      source = createVfsFileRef(prefixOutput.vfs, prefixOutput.path, { fileName: prefixOutput.fileName });
    }
    const result = await classify({ records, source, exportPatches: true, signal });
    signal.throwIfAborted();
    if (result.patches?.length !== records.length) throw new Error("Cheat patch snapshots were missing");
    for (const [index, snapshot] of result.patches.entries()) {
      const record = records[index];
      if (!record) throw new Error("Cheat patch snapshot has no matching record");
      expanded.push(takeNextCheatPatch({ ids, record, snapshot, target }));
    }
  } finally {
    await prefixOutput?.dispose();
  }
};

const prepareWeaveCheatPatches = async ({
  runtime,
  rom,
  patches,
  cheats,
  patchBasis,
  signal,
  onProgress,
}: {
  runtime: WorkflowRuntime;
  rom: SourceRef;
  patches: WeavePatch[];
  cheats: readonly WeaveCheatSelection[];
  patchBasis: "auto" | "base" | "previous";
  signal: AbortSignal;
  onProgress: (label: string) => void;
}): Promise<WeavePatch[]> => {
  if (!cheats.length) return patches;
  const classify = runtime.cheat?.run;
  if (!classify) throw new Error("Cheat patch export is not available in this runtime");
  const groups = groupCheatsByPosition(cheats, patches.length);
  const expanded: WeavePatch[] = [];
  const target = patches[0]?.target;
  if (patches.some((patch) => JSON.stringify(patch.target) !== JSON.stringify(target))) {
    throw new Error("Cheat weave export requires one ROM target");
  }
  const ids: CheatPatchIds = {
    cheatCount: 0,
    taken: new Set(patches.flatMap((patch) => (patch.id ? [patch.id] : []))),
  };
  for (let position = 0; position <= patches.length; position += 1) {
    signal.throwIfAborted();
    const records = groups.get(position);
    if (records) {
      await appendCheatGroup({
        classify,
        expanded,
        ids,
        onProgress,
        patchBasis,
        records,
        rom,
        runtime,
        signal,
        target,
      });
    }
    const patch = patches[position];
    if (patch) expanded.push(patch);
  }
  return expanded;
};

export { prepareWeaveCheatPatches };
export type { WeaveCheatSelection };
