import { createCleanupOnce } from "../../storage/shared/disposal.ts";
import type { ParsedPatchDescriptor } from "../../types/ingest.ts";
import type { WorkflowRuntime } from "../../types/workflow-runtime-adapter.ts";
import type { PatchInputRef, PublicOutput } from "../../types/workflow-runtime-types.ts";
import type { ParsedPatchLike } from "../../workers/protocol/patch-engine.ts";
import {
  getPatchFileCleanup,
  getPatchFileExternalSource,
  isBlobBackedPatchFile,
  readPathSourcePrefix,
  type PatchFileInstance,
} from "../input/binary-service.ts";
import type { InputAsset } from "../input/input-assets.ts";
import { omitUndefined } from "../omit-undefined.ts";
import { isXdeltaPatchExtension } from "../patch-format-classification.ts";
import { getExpectedPatchHeaderMagic } from "../patch-header-magic.ts";
import { getFileNameExtension } from "../path-utils.ts";
import {
  type BareMemberRule,
  createBareMemberRule,
  describeBareMemberFailure,
  describeUnboundInputMember,
  findMemberAssets,
  loneBareFile,
} from "./bare-member-target.ts";

type PatchSourceValidator = {
  validateSourceAsync?: (file: PatchFileInstance) => boolean | Promise<boolean>;
};

type PatchProbeRequirements = {
  /**
   * Required input CRC32 parsed from the patch filename token [crc32:...].
   */
  filenameCrc32?: string;
  format?: string;
  /** The patch embeds checksums of its source in some algorithm (a BPS CRC32, a RUP MD5). */
  hasSourceChecksums?: boolean;
  minimumSourceSize?: number;
  patchCrc32?: string;
  recordCount?: number;
  sourceCrc32?: string;
  sourceTitles?: string[];
  sourceSize?: number;
  targetCrc32?: string;
  targetSize?: number;
};

type ParsedPatchWithProbeRequirements = ParsedPatchLike & {
  __romWeaverPatchProbeRequirements?: PatchProbeRequirements;
};

const PATCH_PROBE_REQUIREMENTS_KEY = "__romWeaverPatchProbeRequirements";
const HEX_PREFIX_REGEX = /^0x/i;
const HEX_DIGITS_REGEX = /^[0-9a-f]+$/i;
const DECIMAL_DIGITS_REGEX = /^\d+$/;

const getPatchSummaryFormatName = (fileName: string | undefined) => {
  const extension = getFileNameExtension(fileName);
  if (extension === "ebp") return "IPS";
  if (isXdeltaPatchExtension(extension)) return "VCDIFF";
  return extension ? extension.toUpperCase() : "Patch";
};

const isXdeltaPatchFileName = (fileName: string | undefined) => isXdeltaPatchExtension(getFileNameExtension(fileName));

const getPatchFileExtension = (fileName: string | undefined) => getFileNameExtension(fileName);

const toOptionalFiniteInt = (value: unknown): number | undefined => {
  if (typeof value === "number" && Number.isFinite(value)) return Math.max(0, Math.floor(value));
  if (typeof value !== "string") return undefined;
  const normalized = value.trim();
  if (!DECIMAL_DIGITS_REGEX.test(normalized)) return undefined;
  const parsed = Number.parseInt(normalized, 10);
  return Number.isFinite(parsed) ? Math.max(0, parsed) : undefined;
};

const toOptionalCrc32Hex = (value: unknown): string | undefined => {
  if (typeof value === "number" && Number.isFinite(value)) return (value >>> 0).toString(16).padStart(8, "0");
  if (typeof value !== "string") return undefined;
  const normalized = value.trim().toLowerCase().replace(HEX_PREFIX_REGEX, "");
  if (!normalized) return undefined;
  if (HEX_DIGITS_REGEX.test(normalized) && normalized.length <= 8)
    return Number.parseInt(normalized, 16).toString(16).padStart(8, "0");
  if (DECIMAL_DIGITS_REGEX.test(normalized))
    return (Number.parseInt(normalized, 10) >>> 0).toString(16).padStart(8, "0");
  return undefined;
};

const readPatchHeader = async (patchFile: PatchFileInstance, length: number): Promise<string | null> => {
  if (patchFile.filePath) {
    const source = getPatchFileExternalSource(patchFile, patchFile.fileName || "patch.bin");
    return new TextDecoder().decode(await readPathSourcePrefix(patchFile.filePath, length, source || undefined));
  }
  try {
    patchFile.littleEndian = false;
    patchFile.seek(0);
    const header = patchFile.readString(length);
    patchFile.seek(0);
    return header;
  } catch (error) {
    const source = getPatchFileExternalSource(patchFile, patchFile.fileName || "patch.bin")?.source;
    if (typeof Blob !== "undefined" && source instanceof Blob) {
      const buffer = await source.slice(0, length).arrayBuffer();
      return new TextDecoder().decode(new Uint8Array(buffer));
    }
    if (error instanceof Error && /cannot be read synchronously/i.test(error.message)) return null;
    throw error;
  }
};

const createParsedPatchProxy = async (
  patchFile: PatchFileInstance,
  probeRequirements?: PatchProbeRequirements,
): Promise<ParsedPatchLike | null> => {
  const extension = getPatchFileExtension(patchFile.fileName);
  // An extension-less patch (`patch.gz` -> `patch`) has no name to judge. Rust ingest classifies it by
  // signature, so a descriptor in the probe requirements is what marks it as a patch.
  const ingestFormat = probeRequirements?.format;
  if (!(extension || ingestFormat)) return null;
  const expectedMagic = extension ? getExpectedPatchHeaderMagic(extension) : undefined;
  if (expectedMagic) {
    const header = await readPatchHeader(patchFile, Math.max(8, expectedMagic.length));
    if (header !== null && !header.startsWith(expectedMagic)) return null;
  }
  const parsedPatch = {
    _originalPatchFile: patchFile,
    constructor: { name: extension ? getPatchSummaryFormatName(patchFile.fileName) : (ingestFormat ?? "Patch") },
    description: null,
    getDescription: () => null,
    getValidationInfo: () => null,
    isXdeltaPatch: extension ? isXdeltaPatchFileName(patchFile.fileName) : ingestFormat === "VCDIFF",
  } as unknown as ParsedPatchWithProbeRequirements;
  if (probeRequirements) parsedPatch[PATCH_PROBE_REQUIREMENTS_KEY] = probeRequirements;
  return parsedPatch as ParsedPatchLike;
};

const getPatchProbeRequirements = (patch: ParsedPatchLike | null | undefined): PatchProbeRequirements | undefined => {
  if (!patch || typeof patch !== "object") return undefined;
  const requirements = (patch as ParsedPatchWithProbeRequirements)[PATCH_PROBE_REQUIREMENTS_KEY];
  return requirements ? { ...requirements } : undefined;
};

const INGEST_PATCH_REQUIREMENTS_KEY = "__romWeaverIngestPatchRequirements";

// A staging step that already ran `ingest` over a patch leaf (the archive patch enumeration) stashes
// the mapped requirements on the leaf file so the later parse reuses them instead of re-ingesting.
const attachIngestPatchRequirements = (patchFile: object, requirements: PatchProbeRequirements | undefined): void => {
  if (requirements) (patchFile as Record<string, unknown>)[INGEST_PATCH_REQUIREMENTS_KEY] = requirements;
};

const getAttachedIngestPatchRequirements = (patchFile: object): PatchProbeRequirements | undefined => {
  const requirements = (patchFile as Record<string, unknown>)[INGEST_PATCH_REQUIREMENTS_KEY];
  return requirements && typeof requirements === "object" ? { ...(requirements as PatchProbeRequirements) } : undefined;
};

const inheritIngestPatchRequirements = (source: unknown, patchFile: PatchFileInstance): void => {
  if (!(source && typeof source === "object")) return;
  attachIngestPatchRequirements(patchFile, getAttachedIngestPatchRequirements(source));
};

// Map an ingest `PatchDescriptor`'s embedded fields onto the apply-preflight requirements shape. The
// descriptor parser already coerced crc32/size to numbers, so the shared hex/int helpers render them.
const patchProbeRequirementsFromDescriptor = (
  descriptor: ParsedPatchDescriptor | undefined,
): PatchProbeRequirements | undefined => {
  if (!descriptor) return undefined;
  const format = descriptor.format && descriptor.format !== "unknown" ? descriptor.format.toUpperCase() : undefined;
  const sourceTitles = [
    ...new Set(descriptor.sourceIdentification?.matches.map((match) => match.name.trim()).filter(Boolean) || []),
  ];
  const requirements = omitUndefined<PatchProbeRequirements>({
    filenameCrc32: toOptionalCrc32Hex(descriptor.filenameChecksums?.crc32),
    format,
    hasSourceChecksums: descriptor.sourceChecksumVariants?.length ? true : undefined,
    minimumSourceSize: toOptionalFiniteInt(descriptor.minimumSourceSize),
    patchCrc32: toOptionalCrc32Hex(descriptor.patchCrc32),
    recordCount: toOptionalFiniteInt(descriptor.recordCount),
    sourceCrc32: toOptionalCrc32Hex(descriptor.sourceCrc32),
    sourceTitles: sourceTitles.length ? sourceTitles : undefined,
    sourceSize: toOptionalFiniteInt(descriptor.sourceSize),
    targetCrc32: toOptionalCrc32Hex(descriptor.targetCrc32),
    targetSize: toOptionalFiniteInt(descriptor.targetSize),
  });
  // A record count alone requires nothing of the source.
  return Object.keys(requirements).some((key) => key !== "recordCount") ? requirements : undefined;
};

// Resolve a staged patch's apply-preflight requirements from the consolidated `ingest` command
// (classify + parse in one call), which describes the embedded source/target metadata. Archive leaves
// already carry the descriptor's requirements (stashed by the patch enumeration); a bare patch runs
// ingest here once over its own bytes.
const resolveIngestPatchRequirements = async (
  patchFile: PatchFileInstance,
  runtime?: WorkflowRuntime,
): Promise<PatchProbeRequirements | undefined> => {
  const attached = getAttachedIngestPatchRequirements(patchFile);
  if (attached) return attached;
  const ingestRun = runtime?.ingest?.run;
  if (!ingestRun) return undefined;
  const externalSource = getPatchFileExternalSource(patchFile, patchFile.fileName || "patch.bin");
  if (!externalSource) return undefined;
  try {
    const { result } = await ingestRun({
      fileName: patchFile.fileName || "patch.bin",
      identify: false,
      source: externalSource.source,
    });
    return patchProbeRequirementsFromDescriptor(result.patches[0]);
  } catch {
    return undefined;
  }
};

const resolvePatchRequirementsForApply = async (
  patchFile: PatchFileInstance,
  runtime?: WorkflowRuntime,
): Promise<PatchProbeRequirements | undefined> => resolveIngestPatchRequirements(patchFile, runtime);

const parsePatchForApply = async (
  patchFile: PatchFileInstance,
  runtime?: WorkflowRuntime,
): Promise<ParsedPatchLike | null> => {
  const requirements = await resolvePatchRequirementsForApply(patchFile, runtime);
  return createParsedPatchProxy(patchFile, requirements);
};

// A Dreamcast .dcp rebuilds a disc's filesystem and carries no byte-level source requirements, so it is
// described by name alone; ingest is not run over its ZIP.
const createDcpParsedPatch = (patchFile: PatchFileInstance): ParsedPatchLike =>
  ({
    _originalPatchFile: patchFile,
    constructor: { name: "DCP" },
    description: null,
    format: "DCP",
    getDescription: () => null,
    getValidationInfo: () => null,
    isXdeltaPatch: false,
  }) as unknown as ParsedPatchLike;

const toPublicOutput = async (file: PatchFileInstance, runtime: WorkflowRuntime): Promise<PublicOutput> => {
  const cleanup = getPatchFileCleanup(file);
  const outputName = file.fileName || "patched.bin";
  const externalSource = getPatchFileExternalSource(file, outputName);
  if (!(externalSource && typeof runtime.output.createSource === "function"))
    throw new Error(`Patched output is not filesystem-backed: ${outputName}`);
  const output = await runtime.output.createSource(externalSource, outputName);
  if (cleanup) {
    const baseDispose = output.dispose.bind(output);
    const dispose = createCleanupOnce(async () => {
      await baseDispose();
      await Promise.resolve(cleanup());
    });
    output.cleanup = dispose;
    output.dispose = dispose;
  }
  return output;
};

const hasChecksumMatch = async (asset: InputAsset, patch: ParsedPatchLike | PatchSourceValidator): Promise<boolean> => {
  if (!asset.patchable) return false;
  if (isBlobBackedPatchFile(asset.file)) return false;
  const validator = patch as PatchSourceValidator;
  if (typeof validator.validateSourceAsync === "function") return !!(await validator.validateSourceAsync(asset.file));
  return false;
};

const resolvePatchTarget = async (
  index: number,
  patch: ParsedPatchLike | undefined,
  patchableAssets: InputAsset[],
  manualTarget: string | undefined,
): Promise<InputAsset> => {
  if (manualTarget && manualTarget !== "auto") {
    const selected = patchableAssets.find((asset) => asset.id === manualTarget || asset.fileName === manualTarget);
    if (!selected) throw new Error(`Patch ${index + 1} target was not found: ${manualTarget}`);
    return selected;
  }
  if (patchableAssets.length === 1) return patchableAssets[0] as InputAsset;
  const matches: InputAsset[] = [];
  for (const asset of patchableAssets) {
    if (patch && (await hasChecksumMatch(asset, patch))) matches.push(asset);
  }
  if (matches.length === 1) return matches[0] as InputAsset;
  if (matches.length > 1) throw new Error(`Patch ${index + 1} matches multiple inputs; pass patchTargets[${index}]`);
  throw new Error(`Patch ${index + 1} does not match exactly one input; pass patchTargets[${index}]`);
};

const describeAssetLeaf = (asset: InputAsset) =>
  `${asset.kind === "track" ? "track" : "member"} ${asset.member || asset.fileName}`;

const findMemberTarget = (
  index: number,
  member: string,
  patchableAssets: InputAsset[],
  rule: BareMemberRule,
): InputAsset | undefined => {
  const matches = findMemberAssets(member, patchableAssets, rule);
  if (matches.length > 1) throw new Error(`Patch ${index + 1} ROM member is ambiguous: ${member}`);
  return matches[0];
};

const resolveMemberTarget = (
  index: number,
  member: string,
  patchableAssets: InputAsset[],
  rule: BareMemberRule,
): InputAsset => {
  const match = findMemberTarget(index, member, patchableAssets, rule);
  if (match) return match;
  const bare = loneBareFile(patchableAssets);
  throw new Error(
    bare
      ? `Patch ${index + 1} ROM member was not found: ${member}; ${describeBareMemberFailure(member, bare, rule)}`
      : `Patch ${index + 1} ROM member was not found: ${member}`,
  );
};

/** What the per-patch target rules read; `targets` fills up in patch order. */
type PatchTargetContext = {
  patchableAssets: InputAsset[];
  patchIndexById: Map<string, number>;
  rule: BareMemberRule;
  targets: InputAsset[];
};

const indexPatchIds = (patchCount: number, patchIds: Array<string | undefined> | undefined): Map<string, number> => {
  const patchIndexById = new Map<string, number>();
  for (let index = 0; index < patchCount; index++) {
    const id = patchIds?.[index]?.trim();
    if (!id) continue;
    if (patchIndexById.has(id)) throw new Error(`Patch id is duplicated: ${id}`);
    patchIndexById.set(id, index);
  }
  return patchIndexById;
};

/** The ROM target of the earlier patch a reference names. */
const resolveProducerTarget = (
  index: number,
  producerId: string,
  referenceKind: "input" | "target",
  { patchIndexById, targets }: PatchTargetContext,
): InputAsset => {
  const producerIndex = patchIndexById.get(producerId);
  if (producerIndex === undefined || producerIndex >= index)
    throw new Error(`Patch ${index + 1} ${referenceKind} producer is unavailable: ${producerId}`);
  const producerTarget = targets[producerIndex];
  if (!producerTarget)
    throw new Error(`Patch ${index + 1} ${referenceKind} producer has no resolved ROM target: ${producerId}`);
  return producerTarget;
};

/** The leaf a patch's lane reference names, or undefined when the reference names no leaf. */
const resolveReferencedTarget = (
  index: number,
  targetRef: PatchInputRef | undefined,
  inputRef: PatchInputRef | undefined,
  context: PatchTargetContext,
): InputAsset | undefined => {
  const laneRef = targetRef || inputRef;
  if (!laneRef) return undefined;
  if ("patch" in laneRef) return resolveProducerTarget(index, laneRef.patch, targetRef ? "target" : "input", context);
  if ("rom" in laneRef && laneRef.member)
    return resolveMemberTarget(index, laneRef.member, context.patchableAssets, context.rule);
  return undefined;
};

const resolveReadTarget = (
  index: number,
  inputRef: PatchInputRef,
  context: PatchTargetContext,
): InputAsset | undefined => {
  if ("patch" in inputRef) return resolveProducerTarget(index, inputRef.patch, "input", context);
  if (!inputRef.member) return undefined;
  const { patchableAssets, rule } = context;
  const readTarget = findMemberTarget(index, inputRef.member, patchableAssets, rule);
  // The worker receives the lone leaf as a bare file and would bind the unknown member to it,
  // so reject a member the leaf does not stand in for, as the CLI does.
  const unbound = readTarget ? undefined : describeUnboundInputMember(inputRef.member, patchableAssets, rule);
  if (unbound) throw new Error(`Patch ${index + 1} ROM member was not found: ${inputRef.member}; ${unbound}`);
  // Otherwise an unknown member stays with the worker, which resolves members
  // against the leaf it receives.
  return readTarget;
};

/** Rejects a patch that reads one known leaf and writes another. */
const assertReadsFromWriteTarget = (index: number, inputRef: PatchInputRef, context: PatchTargetContext): void => {
  const writeTarget = context.targets[index];
  if (!writeTarget) throw new Error(`Patch ${index + 1} target was not resolved`);
  const readTarget = resolveReadTarget(index, inputRef, context);
  if (!readTarget || readTarget.id === writeTarget.id) return;
  // The worker receives one leaf file per target, so a read from another
  // known leaf can only fail inside the worker. Reject it here instead.
  throw new Error(
    `Patch ${index + 1} source ${describeAssetLeaf(readTarget)} and target ${describeAssetLeaf(
      writeTarget,
    )} are different; the browser cannot apply this reference`,
  );
};

const resolvePatchTargets = async (
  assets: InputAsset[],
  patches: ParsedPatchLike[],
  patchTargets: Array<"auto" | string> | undefined,
  patchInputs?: Array<PatchInputRef | undefined>,
  patchIds?: Array<string | undefined>,
  patchTargetRefs?: Array<PatchInputRef | undefined>,
  bareMemberRule?: BareMemberRule,
): Promise<InputAsset[]> => {
  const patchableAssets = assets.filter((asset) => asset.patchable);
  if (!patchableAssets.length) throw new Error("No patchable input was provided");

  const rule =
    bareMemberRule ??
    createBareMemberRule(
      patches.map((_, index) => ({ input: patchInputs?.[index], target: patchTargetRefs?.[index] })),
    );
  const targets: InputAsset[] = [];
  const context: PatchTargetContext = {
    patchableAssets,
    patchIndexById: indexPatchIds(patches.length, patchIds),
    rule,
    targets,
  };
  for (let index = 0; index < patches.length; index++) {
    targets.push(
      resolveReferencedTarget(index, patchTargetRefs?.[index], patchInputs?.[index], context) ??
        (await resolvePatchTarget(index, patches[index], patchableAssets, patchTargets?.[index])),
    );
  }

  for (let index = 0; index < patches.length; index++) {
    const inputRef = patchInputs?.[index];
    if (patchTargetRefs?.[index] && inputRef) assertReadsFromWriteTarget(index, inputRef, context);
  }
  return targets;
};

export {
  attachIngestPatchRequirements,
  createDcpParsedPatch,
  inheritIngestPatchRequirements,
  getPatchProbeRequirements,
  parsePatchForApply,
  patchProbeRequirementsFromDescriptor,
  resolvePatchTargets,
  toPublicOutput,
};
