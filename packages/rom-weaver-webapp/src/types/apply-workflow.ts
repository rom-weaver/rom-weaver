import type { ChecksumRomProbe, ChecksumVariant, RomTypeTag } from "./checksum.ts";
import type { ParsedIdentifyResolution } from "./identify.ts";
import type { SelectionCandidate } from "./selection.ts";
import type { SourceRef } from "./source.ts";
import type { WorkflowWarning } from "./workflow-controller.ts";
import type { PatchInputRef } from "./workflow-runtime-types.ts";

type ApplyWorkflowSourceStatus = "empty" | "failed" | "loading" | "needsSelection" | "ready";

type ApplyWorkflowChecksums = Record<string, string>;
type ApplyN64ByteOrderMode = "keep" | "big-endian" | "little-endian" | "byte-swapped";

type ApplyWorkflowParentCompression = {
  depth: number;
  kind: string;
  fileName: string;
  sourceSize?: number;
  outputSize?: number;
  decompressionTimeMs?: number;
};

type ApplyWorkflowWeaveSource = {
  /** The already-prepared leaf used by apply (usually an OPFS/VFS path). */
  source: SourceRef;
  /** The original dropped source, retained for optional ROM inclusion. */
  originalSource: SourceRef;
  fileName: string;
  size?: number;
  /** Exact logical ROM member/track locator when this source is a disc/archive leaf. */
  member?: string;
  /** Concrete execution target used by weave export. */
  target?: PatchInputRef;
};

type ApplyWorkflowWeaveRomSource = ApplyWorkflowWeaveSource & {
  checksums?: ApplyWorkflowChecksums;
  recommendedFormat?: string;
};

type ApplyWorkflowWeaveSources = {
  error?: string;
  rom: ApplyWorkflowWeaveRomSource | null;
  patches: ApplyWorkflowWeaveSource[];
};

type ApplyWorkflowResolvedInput = {
  id: string;
  fileName?: string;
  kind?: "rom" | "cue" | "gdi" | "track";
  patchable?: boolean;
  checksums?: ApplyWorkflowChecksums;
  checksumVariants?: ChecksumVariant[];
  checksumTimeMs?: number;
  romProbe?: ChecksumRomProbe;
  romType?: RomTypeTag;
  identification?: ParsedIdentifyResolution;
  parentCompressions: ApplyWorkflowParentCompression[];
  selected: boolean;
  selectedCandidateId?: string;
  order?: number;
  groupId?: string;
  member?: string;
  trackNumber?: number;
  discGroupId?: string;
  size?: number;
  sourceSize?: number;
  chdMode?: string;
  chdCodecMode?: "dvd" | null;
  splitBinAvailable?: boolean;
  cueText?: string;
  gdiText?: string;
  /** File name of the CUE or GDI that describes this track's disc. */
  sheetFileName?: string;
  decompressionTimeMs?: number;
  wasDecompressed?: boolean;
};

type ApplyWorkflowInputState = {
  id: string;
  fileName?: string;
  status: ApplyWorkflowSourceStatus;
  candidates: SelectionCandidate[];
  checksums?: ApplyWorkflowChecksums;
  checksumVariants?: ChecksumVariant[];
  checksumTimeMs?: number;
  romProbe?: ChecksumRomProbe;
  romType?: RomTypeTag;
  identification?: ParsedIdentifyResolution;
  resolvedInputs?: ApplyWorkflowResolvedInput[];
  selectedCandidateId?: string;
  size?: number;
  sourceSize?: number;
  chdMode?: string;
  chdCodecMode?: "dvd" | null;
  decompressionTimeMs?: number;
  wasDecompressed?: boolean;
  warnings: WorkflowWarning[];
  parentCompressions: ApplyWorkflowParentCompression[];
};

type ApplyWorkflowPatchState = {
  id: string;
  /** Stable weave/session identity; distinct from the transient source id. */
  patchId?: string;
  /** Concrete execution input recorded by a weave or session. */
  patchInput?: PatchInputRef;
  /** Cumulative output lane recorded by a weave or session. */
  patchTarget?: PatchInputRef;
  inputChecks?: string;
  outputChecks?: string;
  fileName?: string;
  status: ApplyWorkflowSourceStatus;
  candidates: SelectionCandidate[];
  checksumTimeMs?: number;
  decompressionTimeMs?: number;
  parentCompressions: ApplyWorkflowParentCompression[];
  selectedCandidateId?: string;
  targetInputId?: string;
  targetInputFileName?: string;
  size?: number;
  sourceSize?: number;
  wasDecompressed?: boolean;
  warnings: WorkflowWarning[];
  requirements?: {
    /** Required input crc32 parsed from the patch file name's `[crc32:..]` token. */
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
  checksumPreflight?: {
    actualCrc32?: string;
    actualSize?: number;
    mismatchReason?: "crc32" | "size" | "size+crc32";
    minimumSourceSize?: number;
    requiredCrc32?: string;
    /** The required crc32 came from the patch file name's `[crc32:..]` token. */
    requiredCrc32FromFilename?: boolean;
    requiredSize?: number;
    status: "invalid" | "pending" | "unknown" | "valid";
  };
  /** A Dreamcast `.dcp`: it runs alone on the whole disc, with no header, checksum, or track options. */
  dcp?: boolean;
  patchValidation?: {
    /** Stable engine code of a failed verdict (see `ROM_WEAVER_ERROR_CODES`). */
    errorCode?: string;
    message?: string;
    /** `deferred`: a previous-basis mid-chain patch whose input state is only provable during the
     * apply itself - deliberately NOT dry-run against the original ROM (that reports false
     * failures). Terminal for caching, advisory in the UI. */
    status: "deferred" | "invalid" | "pending" | "unknown" | "valid";
    targetInputId?: string;
    /** The patch file itself could not be read, so no ROM choice can fix it. */
    unreadable?: boolean;
    validationKey?: string;
  };
  /** This patch's slice of the chain verification plan (advisory; drives the chain chip). */
  chainVerdict?: {
    direction?: "forward" | "reverse";
    /** What the patch's input checks were authored against. */
    basis: "base" | "previous";
    basisSource: "declared" | "inferred_base" | "inferred_chain" | "default";
    /** What the input checks matched: a base ROM variant, another patch's output (0-based
     * enabled-chain position), or nothing. */
    matched: { kind: "base"; variant: string } | { kind: "patch_output"; index: number } | { kind: "none" };
    /** Set when this patch expects a patch it does not directly follow (0-based position). */
    expectedPredecessor?: number;
  };
  /** User override for which state this patch's embedded input checks describe. */
  basisChoice?: "base" | "previous";
  /** User-pasted checksum (raw hex) to validate the patch target input before apply. */
  validateInputChecksum?: string;
  /** User-pasted checksum (raw hex) to validate the patched output after apply. */
  validateOutputChecksum?: string;
  /** Computed header decision for this patch against its target ROM (absent when the ROM
   * has no strippable copier header). */
  headerResolution?: {
    mode: "keep" | "strip";
    decided: boolean;
    strippedBytes?: number;
    headerlessCrc32?: string;
    headerlessChecksums?: Record<string, string>;
    retainOnOutput?: boolean;
    headeredExtension?: string;
    headerlessExtension?: string;
  };
  /** User override from the patch Options drawer; `undefined` means the resolved default. */
  headerChoice?: "keep" | "strip";
  /** Computed N64 byte-order decision for this patch against its target ROM. */
  n64Resolution?: {
    mode: ApplyN64ByteOrderMode;
    decided: boolean;
    sourceOrder: Exclude<ApplyN64ByteOrderMode, "keep">;
    checksums?: Record<string, string>;
  };
  /** User override from the patch Options drawer; `undefined` means Auto. */
  n64ByteOrderChoice?: ApplyN64ByteOrderMode;
};

export type {
  ApplyWorkflowWeaveSources,
  ApplyWorkflowChecksums,
  ApplyN64ByteOrderMode,
  ApplyWorkflowInputState,
  ApplyWorkflowParentCompression,
  ApplyWorkflowPatchState,
  ApplyWorkflowResolvedInput,
};

export type { ApplyWorkflowWeaveSources as ApplyWorkflowBundleSources };
