import type { ParsedBundleCreateResult, ParsedBundleParseResult } from "./bundle.ts";
import type { LargeFileVfs } from "../storage/vfs/types.ts";
import type { CheatRecord, ClassifiedCheatRecord } from "../lib/cheats/model.ts";
import type {
  PatchApplyCommand,
  PatchBasisMode,
  PatchCreateCommand,
  PatchValidateCommand,
  PatchValidationPlan,
  ThreadBudget,
} from "../wasm/index.ts";
import type { CheatWriteConflict } from "../wasm/generated/rom-weaver-rust-types.d.ts";
import type { WeaveHeaderMode, ParsedWeaveCreateResult, ParsedWeaveParseResult } from "./weave.ts";
import type { ChecksumVariant, RomTypeTag } from "./checksum.ts";
import type { ParsedIngestResult } from "./ingest.ts";
import type { LogLevel, LogRecord } from "./logging.ts";
import type { OutputStorageKind } from "./output.ts";
import type { JsonObject, JsonValue } from "./runtime.ts";
import type { SourceRef } from "./source.ts";
import type { WorkerOutputRef } from "./worker-messages.ts";
import type { WorkflowCapability } from "./workflow-capability.ts";
import type {
  CompressionCreateInput,
  CompressionCreateResult,
  CompressionExtractInput,
  CompressionExtractResult,
  CompressionProbeInput,
  CompressionProbeResult,
  CompressionVerifyInput,
  CompressionVerifyResult,
  CreatePatchResult,
  PublicOutput,
  PatchInputRef,
  TrimResult,
} from "./workflow-runtime-types.ts";

type WorkflowRuntimeProgress = {
  details?: JsonValue;
  elapsed_ms?: number | null;
  label?: string;
  message?: string;
  percent?: number | null;
  stage?: string;
  [key: string]: JsonValue | undefined;
};

type WorkflowCreatePatchProgress = WorkflowRuntimeProgress & {
  loaded?: string | number | null;
  total?: string | number | null;
};

type WorkflowRuntimeLog = Pick<LogRecord, "details" | "level" | "message" | "namespace" | "timestamp">;
type RuntimeWorkerTraceContext = {
  logLevel?: string;
  onLog?: (log: WorkflowRuntimeLog) => void;
};

type RuntimeWorkerPathSource = {
  cleanup: () => Promise<void>;
  fileName: string;
  filePath: string;
  size?: number;
  virtual?: boolean;
};

type RuntimeWorkerSourceScope =
  | "apply"
  | "archive"
  | "checksum"
  | "chd"
  | "create-patch"
  | "cso"
  | "disc-input"
  | "patch-validate"
  | "pbp"
  | "rvz"
  | "z3ds"
  | "zso";

type RuntimeWorkerSourceRequest = {
  fallbackFileName: string;
  pathBucket?: "input" | "patches";
  pathPrefix?: string;
  scope: RuntimeWorkerSourceScope;
  source: unknown;
  trace?: RuntimeWorkerTraceContext;
  /** Keep the requested basename while isolating this staged path from live same-name inputs. */
  pathPrefixInPath?: boolean;
};

type RuntimeWorkerOutput = {
  applySummary?: JsonObject;
  blob?: Blob;
  checksums?: Record<string, string>;
  checksumVariants?: ChecksumVariant[];
  cleanup?: () => Promise<void> | void;
  cueText?: string;
  discGroupId?: string;
  file?: Blob;
  fileName?: string;
  filePath?: string;
  gdiText?: string;
  outputRef?: WorkerOutputRef;
  patchFile?: Blob;
  patchFileName?: string;
  patchFilePath?: string;
  romType?: RomTypeTag;
  size?: number;
  timing?: PublicOutput["timing"];
  trackNumber?: number;
  /** A dry-run trim's verdict. */
  trimPlan?: RuntimeTrimPlanResult;
  /** Handler warnings the worker run reported. */
  warnings?: string[];
};

type RuntimeWorkerIo = {
  createWorkerOutput: (
    result: RuntimeWorkerOutput,
    fallbackFileName: string,
    failureMessage?: string,
  ) => Promise<PublicOutput>;
  /** Takes a workflow owner's reference to externally managed source storage; `releaseOwnedSources` returns it. */
  retainOwnedSources?: (sources: unknown[]) => void;
  /** Releases externally managed source storage after its workflow owner is disposed. */
  releaseOwnedSources?: (sources: unknown[]) => Promise<void>;
  releaseSources?: (sources: unknown[]) => Promise<void>;
  runPathWorkerToOutput: (input: {
    failureMessage?: string;
    fallbackFileName: string;
    outputName: string;
    pathPrefix?: string;
    run: (workerSource: RuntimeWorkerPathSource) => Promise<RuntimeWorkerOutput>;
    scope: RuntimeWorkerSourceScope;
    source: unknown;
    trace?: RuntimeWorkerTraceContext;
  }) => Promise<PublicOutput>;
  stageSource: (request: RuntimeWorkerSourceRequest) => Promise<RuntimeWorkerPathSource>;
  stageSources: (requests: RuntimeWorkerSourceRequest[]) => Promise<RuntimeWorkerPathSource[]>;
};

type RuntimePublicOutputAdapter = {
  getBlob: (output: PublicOutput) => Promise<Blob>;
  /** A disk-backed view without a copy, readable only until the output is disposed. Falls back to `getBlob`. */
  getFile?: (output: PublicOutput) => Promise<Blob>;
  getSize: (output: PublicOutput) => number | undefined;
  getStorage: (output: PublicOutput) => OutputStorageKind;
  saveAs: (output: PublicOutput, destination?: unknown) => Promise<unknown>;
};

type RuntimeArchiveCreateInput = Extract<CompressionCreateInput, { entries: unknown }>;
type RuntimeRomSpecificCreateInputBase = Extract<CompressionCreateInput, { source: unknown }>;
type RuntimeRomSpecificCreateOptions = NonNullable<RuntimeRomSpecificCreateInputBase["romSpecific"]>;
type RuntimeRomSpecificCreateChdOptions = NonNullable<RuntimeRomSpecificCreateOptions["chd"]>;
type RuntimeRomSpecificCreatePbpOptions = NonNullable<RuntimeRomSpecificCreateOptions["pbp"]>;
type RuntimeRomSpecificCreateRvzOptions = NonNullable<RuntimeRomSpecificCreateOptions["rvz"]>;
type RuntimeRomSpecificCreateZ3dsOptions = NonNullable<RuntimeRomSpecificCreateOptions["z3ds"]>;

type RuntimeRomSpecificProgress = {
  label?: string;
  message?: string;
  percent?: number | null;
};

type RuntimeRomSpecificHooks = {
  logLevel?: LogLevel;
  onLog?: (log: WorkflowRuntimeLog) => void;
  onProgress?: (progress: RuntimeRomSpecificProgress) => void;
  signal?: AbortSignal;
  threads?: RuntimeThreadBudgetInput;
};

type RuntimeRomSpecificCreateChdInput = RuntimeRomSpecificHooks & {
  compressionProfile?: RuntimeRomSpecificCreateChdOptions["compressionProfile"];
  compressionCodecs?: RuntimeRomSpecificCreateChdOptions["compressionCodecs"];
  cueFilePath?: RuntimeRomSpecificCreateChdOptions["cueFilePath"];
  fileName?: RuntimeRomSpecificCreateInputBase["fileName"];
  imageFiles?: RuntimeRomSpecificCreateChdOptions["imageFiles"];
  mode?: RuntimeRomSpecificCreateChdOptions["mode"];
  outputName: RuntimeRomSpecificCreateInputBase["outputName"];
  source: RuntimeRomSpecificCreateInputBase["source"];
  sourceMode?: RuntimeRomSpecificCreateChdOptions["sourceMode"];
};

/** CSO and ZSO take one disc image and only a compression level. */
type RuntimeRomSpecificCreateBlockImageInput = RuntimeRomSpecificHooks & {
  compressionProfile?: RuntimeRomSpecificCreatePbpOptions["compressionProfile"];
  fileName?: RuntimeRomSpecificCreateInputBase["fileName"];
  outputName: RuntimeRomSpecificCreateInputBase["outputName"];
  source: RuntimeRomSpecificCreateInputBase["source"];
};

type RuntimeRomSpecificCreatePbpInput = RuntimeRomSpecificHooks & {
  compressionProfile?: RuntimeRomSpecificCreatePbpOptions["compressionProfile"];
  discs?: RuntimeRomSpecificCreatePbpOptions["discs"];
  fileName?: RuntimeRomSpecificCreateInputBase["fileName"];
  imageFiles?: RuntimeRomSpecificCreatePbpOptions["imageFiles"];
  outputName: RuntimeRomSpecificCreateInputBase["outputName"];
  source: RuntimeRomSpecificCreateInputBase["source"];
  sourceFileName?: RuntimeRomSpecificCreatePbpOptions["sourceFileName"];
};

type RuntimeRomSpecificCreateRvzInput = RuntimeRomSpecificHooks & {
  blockSize?: RuntimeRomSpecificCreateRvzOptions["blockSize"];
  codec?: RuntimeRomSpecificCreateRvzOptions["codec"];
  compressionLevel?: RuntimeRomSpecificCreateRvzOptions["compressionLevel"];
  fileName?: RuntimeRomSpecificCreateInputBase["fileName"];
  mode?: RuntimeRomSpecificCreateRvzOptions["mode"];
  outputName: RuntimeRomSpecificCreateInputBase["outputName"];
  sourceFileName?: RuntimeRomSpecificCreateRvzOptions["sourceFileName"];
  source: RuntimeRomSpecificCreateInputBase["source"];
};

type RuntimeRomSpecificCreateZ3dsInput = RuntimeRomSpecificHooks & {
  compressionLevel?: RuntimeRomSpecificCreateZ3dsOptions["compressionLevel"];
  fileName?: RuntimeRomSpecificCreateInputBase["fileName"];
  metadata?: RuntimeRomSpecificCreateZ3dsOptions["metadata"];
  outputName: RuntimeRomSpecificCreateInputBase["outputName"];
  sourceFileName?: RuntimeRomSpecificCreateZ3dsOptions["sourceFileName"];
  source: RuntimeRomSpecificCreateInputBase["source"];
  underlyingMagic?: RuntimeRomSpecificCreateZ3dsOptions["underlyingMagic"];
};

type RuntimeRomSpecificExtractChdInput = RuntimeRomSpecificHooks & {
  fileName: string;
  mode?: RuntimeRomSpecificCreateChdOptions["mode"];
  outputName?: CompressionExtractInput["outputName"];
  source: CompressionExtractInput["source"];
  splitBin?: boolean;
};

type RuntimeRomSpecificExtractRvzInput = RuntimeRomSpecificHooks & {
  fileName: string;
  outputName?: CompressionExtractInput["outputName"];
  source: CompressionExtractInput["source"];
};

type RuntimeRomSpecificExtractZ3dsInput = RuntimeRomSpecificHooks & {
  fileName: string;
  outputName?: CompressionExtractInput["outputName"];
  source: CompressionExtractInput["source"];
};

type RuntimePatchWorkerProgress = {
  label?: string;
  loaded?: string | number | boolean | null;
  message?: string;
  percent?: number | null;
  total?: string | number | boolean | null;
};

type RuntimeThreadBudgetInput = ThreadBudget | string | number | null;

type RuntimePatchValidationRequirement = {
  minimumSourceSize?: string | number | null;
  minimum_source_size?: string | number | null;
  sourceCrc32?: string | number | null;
  sourceSize?: string | number | null;
  source_crc32?: string | number | null;
  source_size?: string | number | null;
};

type RuntimeChecksumCacheInput = PatchValidateCommand["assume_in"] | Record<string, string | number | null | undefined>;

type RuntimePatchApplyOptions = Partial<Omit<PatchApplyCommand, "input" | "output" | "patches" | "threads">> & {
  addHeader?: boolean;
  appendOutputSuffix?: boolean;
  cheatRecords?: PatchApplyCommand["cheat_records"];
  cheatPositions?: PatchApplyCommand["cheat_positions"];
  fixChecksum?: PatchApplyCommand["repair_checksum"];
  /** One mode per patch in chain order; a shorter list carries the last mode forward. */
  headerModes?: PatchApplyCommand["patch_header"];
  /** One N64 byte-order mode per patch in chain order. */
  n64ByteOrders?: PatchApplyCommand["n64_byte_order"];
  /** @deprecated Use n64ByteOrders for per-patch control. */
  n64ByteOrder?: NonNullable<PatchApplyCommand["n64_byte_order"]>[number];
  outputHeader?: PatchApplyCommand["output_header"];
  outputExtension?: string | null | undefined;
  outputName?: string | null | undefined;
  /** One declared input basis per patch in chain order. */
  patchBasis?: PatchApplyCommand["patch_basis"];
  /** Stable patch slot identity per patch in chain order. */
  patchIds?: string[];
  /** Concrete execution input per patch in chain order. */
  patchInputs?: Array<PatchInputRef | null>;
  /** Cumulative output lane per patch in chain order. */
  patchTargets?: Array<PatchInputRef | null>;
  /** Index-aligned authored input checks for each patch. */
  patchInputChecks?: string[];
  /** Index-aligned authored output checks for each patch. */
  patchOutputChecks?: string[];
  /** Shared input rule. Per-patch `patchBasis` values override this default. */
  defaultPatchBasis?: PatchBasisMode;
  removeHeader?: boolean;
  requireInputChecksumMatch?: boolean;
  validateWithChecksums?: PatchApplyCommand["expect_in"];
  validateWithOutputChecksums?: PatchApplyCommand["expect_out"];
  threads?: RuntimeThreadBudgetInput;
};

type RuntimePatchValidateOptions = Partial<Omit<PatchValidateCommand, "input" | "patches" | "threads">> & {
  checksumCache?: RuntimeChecksumCacheInput;
  ignoreChecksumValidation?: PatchValidateCommand["ignore_checksum_validation"];
  /** Validate every patch independently against the original input (no chaining) and return a
   * per-patch verdict; a single failing patch never fails the whole call. */
  independent?: boolean;
  n64ByteOrder?: PatchValidateCommand["n64_byte_order"];
  /** Declared basis per patch, index-aligned with `patches` (auto entries defer to inference). */
  patchBasis?: PatchBasisMode[];
  /** Shared input rule. Per-patch `patchBasis` values override this default. */
  defaultPatchBasis?: PatchBasisMode;
  /** Declared input checks per patch (comma-separable `algo=hex`, empty skips), index-aligned. */
  patchInputChecks?: string[];
  /** Declared output checks per patch, index-aligned. */
  patchOutputChecks?: string[];
  /** Resolve every patch's input basis and chain order statically (the verification plan) and
   * dry-run only the patches that consume the original input; mid-chain previous-basis patches
   * report `chain_deferred` instead of a false failure. Supersedes `independent`. */
  plan?: boolean;
  removeHeader?: PatchValidateCommand["strip_header"];
  validateWithChecksums?: PatchValidateCommand["expect_in"];
  validationRequirements?: RuntimePatchValidationRequirement | RuntimePatchValidationRequirement[];
  threads?: RuntimeThreadBudgetInput;
};

/** One patch's verdict from an independent-mode `patch-validate` call, index-aligned to the patches
 * passed in. `status: "failed"` carries the reason in `message`; other patches are unaffected. */
type PatchValidatePerPatchVerdict = {
  /** Stable engine code of a failed verdict (see `ROM_WEAVER_ERROR_CODES`). */
  errorCode?: string;
  format?: string;
  index: number;
  message?: string;
  patch?: string;
  status: "passed" | "failed";
  unreadable?: boolean;
};

type PatchValidateResult = {
  message?: string;
  perPatch?: PatchValidatePerPatchVerdict[];
  /** The typed verification plan when the call ran with `plan: true`. */
  plan?: PatchValidationPlan;
  status: "passed" | "mixed";
};

type RuntimePatchApplyWorkerInput = {
  inputSize?: number;
  logLevel?: LogLevel;
  options?: RuntimePatchApplyOptions;
  patchFormat?: string;
  patchFileName?: string;
  patchFilePath?: string;
  patchFiles: Array<{ patchFileName: string; patchFilePath: string; patchFormat?: string }>;
  romFileName: string;
  romFilePath: string;
  signal?: AbortSignal;
};

type RuntimePatchValidateWorkerInput = {
  inputSize?: number;
  logLevel?: LogLevel;
  options?: RuntimePatchValidateOptions;
  patchFiles: Array<{ patchFileName: string; patchFilePath: string; patchFormat?: string }>;
  romFileName: string;
  romFilePath: string;
  signal?: AbortSignal;
};

type RuntimePatchCreateWorkerInput = {
  checksumName?: PatchCreateCommand["checksum_name"];
  format: NonNullable<PatchCreateCommand["format"]>;
  logLevel?: LogLevel;
  metadata: Record<string, JsonValue>;
  /** Omitted when `codes` synthesizes the modified ROM instead of a staged file. */
  modifiedFileName?: string;
  modifiedFilePath?: PatchCreateCommand["modified"];
  codes?: PatchCreateCommand["codes"];
  codeSystem?: PatchCreateCommand["code_system"];
  codeKind?: PatchCreateCommand["code_kind"];
  originalFileName: string;
  originalFilePath: PatchCreateCommand["original"];
  outputName: NonNullable<PatchCreateCommand["output"]>;
  signal?: AbortSignal;
  sourceCrc32?: string;
  threads?: RuntimeThreadBudgetInput;
};

type RuntimePatchCreateCandidatesWorkerInput = {
  logLevel?: LogLevel;
  modifiedFileName: string;
  modifiedFilePath: PatchCreateCommand["modified"];
  originalFileName: string;
  originalFilePath: PatchCreateCommand["original"];
  signal?: AbortSignal;
  threads?: RuntimeThreadBudgetInput;
};

type RuntimePatchCreateFormatCandidates = {
  defaultFormat: string;
  formats: string[];
  limits?: Record<string, number>;
  sourceValues?: Record<string, unknown>;
};

type RuntimeTrimPlanResult = {
  /** The run would change the file's size. */
  wouldChange: boolean;
  /** A restore uses a revert footer's recorded size and fill byte. */
  revertMarker?: boolean;
};

type RuntimeTrimWorkerInput = {
  dryRun?: boolean;
  extension?: string;
  logLevel?: LogLevel;
  outputName: string;
  revert?: boolean;
  /** Append a revert footer recording the removed padding (NDS, GBA, and 3DS trims only). */
  revertMarker?: boolean;
  signal?: AbortSignal;
  sourceFileName: string;
  sourceFilePath: string;
  threads?: RuntimeThreadBudgetInput;
};

type WorkflowRuntimeOutput = {
  createBytes: (bytes: Uint8Array, fileName: string) => Promise<PublicOutput>;
  createSource?: (source: SourceRef, fileName: string) => Promise<PublicOutput>;
};

type WorkflowRuntimeCompression = {
  create?: (input: CompressionCreateInput) => Promise<CompressionCreateResult | PublicOutput>;
  extract?: (input: CompressionExtractInput) => Promise<CompressionExtractResult>;
  probe?: (input: CompressionProbeInput) => Promise<CompressionProbeResult>;
  verify?: (input: CompressionVerifyInput) => Promise<CompressionVerifyResult>;
};

type WorkflowRuntimeBinary = {
  assertSource: (source: SourceRef, context: string) => void;
};

type WorkflowRuntimeBundle = {
  parse?: (input: Parameters<NonNullable<WorkflowRuntimeWeave["parse"]>>[0]) => Promise<{
    cleanup: () => Promise<void>;
    result: ParsedBundleParseResult;
    extractedFiles: Map<string, File>;
  }>;
  create?: (
    input: Omit<
      Parameters<NonNullable<WorkflowRuntimeWeave["create"]>>[0],
      "weaveRom" | "weaveFileName" | "noWeaveRom"
    > & {
      bundleRom?: { source: unknown; fileName?: string };
      bundleFileName?: string;
      noBundleRom?: boolean;
    },
  ) => Promise<{
    result: ParsedBundleCreateResult;
    bundleOutput: PublicOutput;
    archiveOutput?: PublicOutput;
  }>;
};

type WorkflowRuntimeCheat = {
  run: (input: {
    exportPatches?: boolean;
    records: CheatRecord[];
    signal?: AbortSignal;
    source: SourceRef;
  }) => Promise<{
    conflicts: CheatWriteConflict[];
    records: ClassifiedCheatRecord[];
    patches?: Array<{ bytes: number[]; format: "ips" | "ips32" }>;
  }>;
};

type WorkflowRuntimePatch = {
  applyPatch?: (input: {
    input: SourceRef;
    patches: Array<{
      patchFile: SourceRef;
      patchFileName?: string;
      patchFormat?: string;
    }>;
    options?: RuntimePatchApplyOptions;
    logLevel?: LogLevel;
    onLog?: (log: WorkflowRuntimeLog) => void;
    onProgress?: (progress: WorkflowCreatePatchProgress) => void;
    signal?: AbortSignal;
  }) => Promise<PublicOutput>;
  /**
   * Rebuild a Dreamcast disc's GD-ROM data track from a `.dcp` patch. The engine picks the data track
   * as the CLI does; `trackFileName` names the input track the returned output replaces.
   */
  applyDcpPatch?: (input: {
    sheet: { fileName: string; source: SourceRef };
    tracks: Array<{ fileName: string; source: SourceRef }>;
    patch: { patchFile: SourceRef; patchFileName?: string };
    logLevel?: LogLevel;
    onLog?: (log: WorkflowRuntimeLog) => void;
    onProgress?: (progress: WorkflowCreatePatchProgress) => void;
    signal?: AbortSignal;
  }) => Promise<{ output: PublicOutput; trackFileName: string; warnings: string[] }>;
  validatePatch?: (input: {
    input: SourceRef;
    patches: Array<{
      patchFile: SourceRef;
      patchFileName?: string;
      patchFormat?: string;
      requirements?: {
        minimumSourceSize?: number;
        sourceCrc32?: string;
        sourceSize?: number;
      };
    }>;
    options?: RuntimePatchValidateOptions;
    logLevel?: LogLevel;
    onLog?: (log: WorkflowRuntimeLog) => void;
    onProgress?: (progress: WorkflowCreatePatchProgress) => void;
    signal?: AbortSignal;
  }) => Promise<PatchValidateResult>;
  createPatch?: (input: {
    original: SourceRef;
    modified?: SourceRef;
    codes?: PatchCreateCommand["codes"];
    codeSystem?: PatchCreateCommand["code_system"];
    codeKind?: PatchCreateCommand["code_kind"];
    format: NonNullable<PatchCreateCommand["format"]>;
    metadata: JsonObject;
    outputName: NonNullable<PatchCreateCommand["output"]>;
    checksumName?: PatchCreateCommand["checksum_name"];
    sourceCrc32?: string;
    threads?: RuntimeThreadBudgetInput;
    logLevel?: LogLevel;
    onLog?: (log: WorkflowRuntimeLog) => void;
    onProgress?: (progress: WorkflowCreatePatchProgress) => void;
    signal?: AbortSignal;
  }) => Promise<CreatePatchResult>;
  createPatchCandidates?: (input: {
    original: SourceRef;
    modified: SourceRef;
    threads?: RuntimeThreadBudgetInput;
    logLevel?: LogLevel;
    onLog?: (log: WorkflowRuntimeLog) => void;
    onProgress?: (progress: WorkflowCreatePatchProgress) => void;
    signal?: AbortSignal;
  }) => Promise<RuntimePatchCreateFormatCandidates>;
};

type WorkflowRuntimeChecksum = {
  run: (input: {
    source: unknown;
    fileName: string;
    algorithms: string[];
    autoExtract: boolean;
    threads?: RuntimeThreadBudgetInput;
    logLevel?: LogLevel;
    onLog?: (log: WorkflowRuntimeLog) => void;
    onProgress?: (progress: WorkflowRuntimeProgress) => void;
    signal?: AbortSignal;
  }) => Promise<{
    checksums: Record<string, string>;
    variants?: ChecksumVariant[];
    size: number;
    fileName: string;
    /** Run warnings, such as why a requested algorithm produced no checksum. */
    warnings?: string[];
  }>;
};

type WorkflowRuntimeIngest = {
  // Classify and prepare a drop in one call. Extracted leaves become path-backed outputs; bare ROMs
  // are checksummed in place and retain the caller's source reference.
  run?: (input: {
    source: unknown;
    companionFiles?: File[];
    fileName?: string;
    checksumAlgorithms?: string[];
    /** Load local identify packs and attach best-effort title lookups. Defaults to true. */
    identify?: boolean;
    /**
     * Extract and identify EVERY ROM member of a container rather than asking the
     * host to pick one. The standalone Identify workflow sets this so a multi-ROM
     * archive reports one result per member instead of cancelling on the prompt.
     */
    identifyAllRomEntries?: boolean;
    /** Report ROM hack website links with each match. */
    includeHackLinks?: boolean;
    /**
     * Bound the optional identify-data wait (default true) so a stalled lookup cannot block local
     * checksums or queued Apply. The standalone Identify workflow sets false: its result IS the
     * lookup, and the service worker holds pack responses until the whole pack is downloaded.
     */
    identifyBounded?: boolean;
    preserveNestedFormats?: string[];
    // Pin which archive payload(s) to extract (the resolved "keep one ROM" entry). Empty/omitted lets
    // ingest auto-pick a single logical payload or prompt the host when ambiguous.
    select?: string[];
    interactiveSelectionEnabled?: boolean;
    // For a multi-track CHD CD: force per-track split BIN (true) or single merged BIN (false). Omit
    // to let ingest ask the host interactively when the disc offers the choice.
    splitBin?: boolean;
    /** The workflow's thread budget; omitted lets the engine use every core. */
    threads?: RuntimeThreadBudgetInput;
    logLevel?: LogLevel;
    onLog?: (log: WorkflowRuntimeLog) => void;
    onProgress?: (progress: WorkflowRuntimeProgress) => void;
    signal?: AbortSignal;
    // Archive PATCH leaves are adopted into `patchOutputs` (aligned with `result.patches`), same as ROM
    // leaves into `outputs`, so the patch-staging path reuses the PublicOutput→PatchFileInstance
    // bridge. A bare patch yields no `patchOutput` (its leaf is the staged source, cleaned up here -
    // the caller keeps its own file and uses the descriptor's metadata).
  }) => Promise<{
    /**
     * Set when the identify packs could not be loaded or validated. The ingest
     * itself still succeeded - callers MUST report this as "title lookup
     * unavailable", never as a failed ROM or a genuine no-match.
     */
    identifyUnavailable?: string;
    /**
     * Set with `identifyUnavailable` when the wait for identify data was cut short while the
     * background load continues. Settles `true` once that load succeeded (a later lookup then hits
     * the cache) and `false` when it failed. Never rejects.
     */
    identifyRetry?: Promise<boolean>;
    result: ParsedIngestResult;
    outputs: PublicOutput[];
    patchOutputs: PublicOutput[];
  }>;
};

type WorkflowRuntimeWeave = {
  // Parse a dropped/fetched rom-weaver-weave.json (plain, compressed, or an archive carrying one). Weaved
  // ROM/patch members are extracted into an operation-scoped directory and exposed as OPFS-backed
  // `File`s keyed by their reported path. The caller transfers them to workflow ownership or runs
  // `cleanup` on failure/cancellation.
  parse?: (input: {
    source: unknown;
    fileName?: string;
    logLevel?: LogLevel;
    onLog?: (log: WorkflowRuntimeLog) => void;
    onProgress?: (progress: WorkflowRuntimeProgress) => void;
    signal?: AbortSignal;
  }) => Promise<{
    cleanup: () => Promise<void>;
    result: ParsedWeaveParseResult;
    extractedFiles: Map<string, File>;
  }>;
  // Write a rom-weaver-weave.json weave (and optional everything-weave .zip) from the current session's
  // files. Cached ROM checks avoid a second hash; outputs stay as VFS-backed runtime outputs.
  create?: (input: {
    rom?: { source: unknown; fileName?: string };
    /** Optional packaged ROM payload; checks still come from the logical `rom`. */
    weaveRom?: { source: unknown; fileName?: string };
    msu1Files?: File[];
    patches: Array<{
      source: unknown;
      fileName?: string;
      id?: string;
      input?: PatchInputRef;
      target?: PatchInputRef;
      version?: string;
      author?: string;
      name?: string;
      description?: string;
      label?: string;
      /** Optional patches start deselected at apply time; absent/false = applied by default. */
      optional?: boolean;
      header?: WeaveHeaderMode;
      /** Declared input basis frozen at export ("base" = authored against the base ROM). */
      basis?: "base" | "previous";
      /** Expected pre-apply ROM checksums for this entry ("algo=hex", comma-separable). */
      inputChecks?: string;
      /** Expected post-apply ROM checksums ("algo=hex", comma-separable). */
      outputChecks?: string;
    }>;
    outputName?: string;
    outputHeader?: WeaveHeaderMode;
    /** Shared input rule emitted in the v2 weave root. */
    patchBasis?: "auto" | "base" | "previous";
    /** Advisory logical ROM file name written to weave `rom.name`. */
    romName?: string;
    /** Exact logical ROM member/track locator written to weave `rom.member`. */
    romMember?: string;
    /** Cached checksums from apply staging; Rust hashes only when this is absent. */
    romChecksums?: string;
    /** Cached prepared ROM byte size. */
    romSize?: number;
    /** Expected final-output checksums once the full chain is applied ("algo=hex", comma-separable). */
    outputCheck?: string;
    /** Weave file name (base name; its extension picks the archive format, e.g. "pack.7z"). Absent = weave only. */
    weaveFileName?: string;
    /** Leave the ROM out of the weave and emit its weave entry with checks only. */
    noWeaveRom?: boolean;
    logLevel?: LogLevel;
    onLog?: (log: WorkflowRuntimeLog) => void;
    onProgress?: (progress: WorkflowRuntimeProgress) => void;
    signal?: AbortSignal;
  }) => Promise<{
    result: ParsedWeaveCreateResult;
    weaveOutput: PublicOutput;
    archiveOutput?: PublicOutput;
  }>;
};

type WorkflowRuntimeTrimInput = {
  source: SourceRef;
  extension?: string;
  outputName: string;
  /** Restore removed padding instead of removing it. */
  revert?: boolean;
  /** Append a revert footer recording the removed padding (NDS, GBA, and 3DS trims only). */
  revertMarker?: boolean;
  threads?: RuntimeThreadBudgetInput;
  logLevel?: LogLevel;
  onLog?: (log: WorkflowRuntimeLog) => void;
  onProgress?: (progress: WorkflowCreatePatchProgress) => void;
  signal?: AbortSignal;
};

/** Dry-run verdicts for one input. `restore` is undefined when padding cannot be restored. */
type TrimPlan = {
  trim: RuntimeTrimPlanResult;
  restore?: RuntimeTrimPlanResult;
};

type WorkflowRuntimeTrim = {
  trim?: (input: WorkflowRuntimeTrimInput) => Promise<TrimResult>;
  /** Simulate trim and restore without output; rejects when the input cannot be trimmed. */
  plan?: (input: Pick<WorkflowRuntimeTrimInput, "logLevel" | "onLog" | "signal" | "source">) => Promise<TrimPlan>;
};

type WorkflowRuntimeSidecars = {
  read?: (sourcePath: string, referencedName: string) => Promise<SourceRef>;
  list?: (sourcePath: string) => Promise<SourceRef[]>;
};

type WorkflowRuntimePreloadEvent =
  | {
      kind: "capability";
      data: {
        capability: WorkflowCapability;
        status: "available" | "failed" | "loading" | "ready" | "unavailable";
      };
    }
  | {
      kind: "worker";
      data: {
        capability: WorkflowCapability;
        status: "busy" | "cleanup" | "created" | "failed" | "idle" | "loading" | "ready" | "terminated";
        workerKind?: string;
      };
    }
  | {
      kind: "wasm";
      data: {
        capability: WorkflowCapability;
        status: "failed" | "instantiated" | "loaded" | "loading";
        tool?: string;
      };
    }
  | {
      kind: "log";
      data: {
        capability: WorkflowCapability;
        level: "debug" | "error" | "info" | "trace" | "warn";
        message: string;
      };
    };

type WorkflowRuntimePreload = {
  preloadCapability?: (
    capability: WorkflowCapability,
    emit: (event: WorkflowRuntimePreloadEvent) => void,
    options?: { threads?: RuntimeThreadBudgetInput },
  ) => Promise<void>;
};

type WorkflowRuntime = {
  name: "browser";
  useBlobOutput: boolean;
  compression: WorkflowRuntimeCompression;
  binary: WorkflowRuntimeBinary;
  ingest?: WorkflowRuntimeIngest;
  checksum?: WorkflowRuntimeChecksum;
  weave?: WorkflowRuntimeWeave;
  bundle?: WorkflowRuntimeBundle;
  cheat?: WorkflowRuntimeCheat;
  /** Declare a simultaneous I/O drop (source sizes in bytes) so the scheduler plans the whole batch as
   * one unit even though each file is staged independently. Optional - runtimes without a batch planner
   * omit it and ops are admitted as they arrive. */
  noteIoBatch?: (jobSizes: number[]) => void | Promise<void>;
  output: WorkflowRuntimeOutput;
  publicOutput: RuntimePublicOutputAdapter;
  patch: WorkflowRuntimePatch;
  trim: WorkflowRuntimeTrim;
  preload?: WorkflowRuntimePreload;
  sidecars: WorkflowRuntimeSidecars;
  vfs: LargeFileVfs;
  workerIo: RuntimeWorkerIo;
};

export type {
  PatchValidatePerPatchVerdict,
  PatchValidateResult,
  RuntimeArchiveCreateInput,
  RuntimePatchApplyWorkerInput,
  RuntimePatchCreateCandidatesWorkerInput,
  RuntimePatchCreateFormatCandidates,
  RuntimePatchCreateWorkerInput,
  RuntimePatchValidateWorkerInput,
  RuntimePatchWorkerProgress,
  RuntimePublicOutputAdapter,
  RuntimeRomSpecificCreateBlockImageInput,
  RuntimeRomSpecificCreateChdInput,
  RuntimeRomSpecificCreatePbpInput,
  RuntimeRomSpecificCreateRvzInput,
  RuntimeRomSpecificCreateZ3dsInput,
  RuntimeRomSpecificExtractChdInput,
  RuntimeRomSpecificExtractRvzInput,
  RuntimeRomSpecificExtractZ3dsInput,
  RuntimeThreadBudgetInput,
  RuntimeTrimWorkerInput,
  RuntimeWorkerIo,
  RuntimeWorkerPathSource,
  RuntimeWorkerSourceRequest,
  RuntimeWorkerSourceScope,
  WorkflowRuntime,
  WorkflowRuntimeLog,
  WorkflowRuntimePreload,
  WorkflowRuntimePreloadEvent,
};
