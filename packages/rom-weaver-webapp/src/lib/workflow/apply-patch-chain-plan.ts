import type { InputAsset } from "../input/input-assets.ts";
import { isTransformVariant } from "./apply-weave-rom-check.ts";
import type { InternalPatchChecksumPreflight, StagedSource } from "./apply-workflow-state.ts";

type PatchBasis = "auto" | "base" | "previous";

/** Declared chain metadata (weave/user basis + checks) of one patch. */
type PatchChainMeta = { basis?: PatchBasis; inputChecks?: string; outputChecks?: string };

type PatchPlanEntry<TSource> = {
  chain?: PatchChainMeta;
  chainFingerprint?: string;
  preflight: InternalPatchChecksumPreflight;
  stage: StagedSource<TSource>;
  target: InputAsset;
};

const groupPlanEntriesByTarget = <TSource>(
  entries: PatchPlanEntry<TSource>[],
): Map<string, PatchPlanEntry<TSource>[]> => {
  const chainsByTarget = new Map<string, PatchPlanEntry<TSource>[]>();
  for (const entry of entries) {
    const bucket = chainsByTarget.get(entry.target.id);
    if (bucket) bucket.push(entry);
    else chainsByTarget.set(entry.target.id, [entry]);
  }
  return chainsByTarget;
};

/** Drop what is stored for targets that no longer have a live chain. */
const deleteTargetsWithoutChain = (stored: Map<string, unknown>, chainsByTarget: ReadonlyMap<string, unknown>) => {
  for (const targetId of stored.keys()) {
    if (!chainsByTarget.has(targetId)) stored.delete(targetId);
  }
};

/**
 * The chain's target when its layout has to be probed: the ROM has a header or byte-order variant, and
 * a patch after the first leaves its basis to the engine.
 */
const getLayoutProbeTarget = <TSource>(
  chain: PatchPlanEntry<TSource>[],
  defaultBasis: PatchBasis,
): InputAsset | undefined => {
  const target = chain[0]?.target;
  if (!target?.checksumVariants?.some(isTransformVariant)) return undefined;
  const hasAuto = chain
    .slice(1)
    .some((entry) => (entry.chain?.basis ?? entry.stage.state.basisChoice ?? defaultBasis) === "auto");
  return hasAuto ? target : undefined;
};

/** Everything the layout probe of a chain depends on, besides the identity of its files. */
const createChainLayoutFingerprint = <TSource>(
  target: InputAsset,
  chain: PatchPlanEntry<TSource>[],
  defaultBasis: PatchBasis,
): string =>
  JSON.stringify({
    target: [target.id, target.size, target.checksums, target.checksumVariants],
    defaultBasis,
    chain: chain.map((entry) => [
      entry.stage.state.id,
      entry.stage.state.selectedCandidateId,
      entry.stage.state.requirements,
      entry.chain,
      entry.stage.state.basisChoice,
      entry.stage.state.inputChecks,
      entry.stage.state.outputChecks,
      entry.stage.state.validateInputChecksum,
      entry.stage.state.validateOutputChecksum,
      entry.stage.state.headerChoice,
      entry.stage.state.n64ByteOrderChoice,
    ]),
  });

// Plan-mode verdicts depend on chain position, so each target chain gets a fingerprint of
// its ordered enabled members + declarations; any order/enablement/declaration change
// invalidates every member's cached verdict.
const createChainFingerprint = <TSource>(
  targetId: string,
  chain: PatchPlanEntry<TSource>[],
  defaultPatchBasis: PatchBasis,
  weaveRom: Record<string, unknown> | null,
): string =>
  JSON.stringify({
    chain: chain.map((entry) => [
      entry.stage.state.id,
      entry.chain?.basis ?? "auto",
      entry.chain?.inputChecks ?? "",
      entry.chain?.outputChecks ?? "",
    ]),
    defaultPatchBasis,
    targetId,
    weaveRom,
  });

/** The chain on isolated states that keep the original bytes, so a probe leaves the real rows alone. */
const createLayoutProbes = <TSource>(chain: PatchPlanEntry<TSource>[]): PatchPlanEntry<TSource>[] =>
  chain.map((entry) => ({
    ...entry,
    stage: {
      ...entry.stage,
      state: {
        ...entry.stage.state,
        headerChoice: "keep" as const,
        n64ByteOrderChoice: "keep" as const,
        patchValidation: undefined,
        chainVerdict: undefined,
      },
    },
  }));

/** Show each probe's message on its real row, as a retryable "unknown" rather than a verdict. */
const keepProbeVerdicts = <TSource>(chain: PatchPlanEntry<TSource>[], probes: PatchPlanEntry<TSource>[]): void => {
  for (const [index, entry] of chain.entries()) {
    const verdict = probes[index]?.stage.state.patchValidation;
    entry.stage.state.patchValidation = verdict ? { ...verdict, status: "unknown" } : undefined;
  }
};

export type { PatchBasis, PatchChainMeta, PatchPlanEntry };
export {
  createChainFingerprint,
  createChainLayoutFingerprint,
  createLayoutProbes,
  deleteTargetsWithoutChain,
  getLayoutProbeTarget,
  groupPlanEntriesByTarget,
  keepProbeVerdicts,
};
