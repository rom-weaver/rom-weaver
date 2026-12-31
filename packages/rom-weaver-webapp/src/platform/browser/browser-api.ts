import {
  IdentifyDataUnavailableError,
  loadIdentifyPackSelection,
  loadIdentifyPackForPlatform,
  loadIdentifyTitleIndex,
  mapIdentifyTitleSearchMatches,
  searchIdentifySerials,
} from "./identify-packs.ts";
import {
  invokeRomWeaverIdentifyHashWorker,
  invokeRomWeaverIdentifyNameWorker,
  invokeRomWeaverIdentifyTitlesWorker,
} from "../../lib/runtime/wasm-command-runtime.ts";
import { createSingleFileRomSpecificOutput } from "../../lib/output/output-build-service.ts";
import { toPublicOutput } from "../../lib/apply/patch-apply-service.ts";
import type { RomSpecificCompressionFormat } from "../../lib/compression/container-format-registry.ts";
import { createArchiveOutput, createPatchFileFromRuntimeOutput } from "../../lib/output/archive-output-service.ts";
import { invokeRomWeaverPpfUndoWorker } from "../../lib/runtime/wasm-command-runtime.ts";
import type { CheatDatabaseRecord, CheatRecord, ClassifiedCheatRecord } from "../../lib/cheats/model.ts";
import { ApplyWorkflowController } from "../../lib/workflow/apply-workflow-controller.ts";
import { CreateWorkflowController } from "../../lib/workflow/create-workflow-controller.ts";
import { ChecksumWorkflowController } from "../../lib/workflow/checksum-workflow-controller.ts";
import { TrimWorkflowController } from "../../lib/workflow/trim-workflow-controller.ts";
import { normalizeTitle } from "../../lib/identify/title-index.mjs";
import { aggregateIdentifyStatus, hasIdentifiedRom } from "../../types/identify.ts";
import type {
  ParsedIdentifyCandidate,
  ParsedIdentifyLookupResult,
  ParsedIdentifyResult,
} from "../../types/identify.ts";
import type { ParsedIngestRomAsset } from "../../types/ingest.ts";
import type { LogLevel } from "../../types/logging.ts";
import type { BrowserSaveDestination } from "../../types/output.ts";
import type { ApplySettings, CommonSettings, CreateSettings, WorkerSettings } from "../../types/settings.ts";
import type { BrowserSourceRef, SourceRef } from "../../types/source.ts";
import type { WorkflowOptions } from "../../types/workflow-public.ts";
import type { RuntimePatchCreateFormatCandidates } from "../../types/workflow-runtime-adapter.ts";
import type { SourceMetadata } from "../../types/workflow-source.ts";
import type { PublicOutput, CompressionProbeInput } from "../../types/workflow-runtime-types.ts";
import { getDefaultBrowserThreadCount } from "../shared/compression-options.ts";
import { createPublicSourcesValidator, createPublicSourceValidator } from "../shared/public-source-validation.ts";
import { configureBrowserAssetBaseUrl } from "./browser-asset-base.ts";
import { waitForIdentifyDownload } from "./bounded-identify-wait.ts";
import { stageHackLinks } from "./stage-hack-links.ts";
import { type DiscBundleSheet, prepareDiscEmulatorBundle } from "./emulator-disc-bundle.ts";
import { preparePbpEmulatorBundle } from "./emulator-pbp-bundle.ts";
import { scheduleBrowserRuntimeWarmupExtraction } from "./browser-runtime-warmup.ts";
import { createRuntimeOutputFromVfs, readRuntimeOutputRange } from "../../storage/vfs/runtime-output.ts";
import { preloadRomWeaverSavePart } from "../../workers/rom-weaver/runner-control.ts";
// The public browser API is itself lazy-loaded by workflow routes. Keep the
// heavy workflow runtime behind that boundary so importing the API types and
// route shell does not make the runner part of the shared initial graph.
const { browserRuntime } = await import("./workflow-runtime.ts");

const assertPublicSources = createPublicSourcesValidator<BrowserSourceRef>(
  createPublicSourceValidator({ environmentLabel: "browser" }),
);
type BrowserRuntimePreloadOptions = {
  /** The page runs save commands, so download their part of the engine too. */
  saves?: boolean;
  threads?: WorkerSettings["threads"] | null;
};
type BrowserCreatePatchFormatCandidatesInput = {
  assetBaseUrl?: string;
  original: BrowserSourceRef;
  modified: BrowserSourceRef;
  threads?: WorkerSettings["threads"] | null;
  settings?: Partial<CreateSettings>;
};
type BrowserPpfUndoInput = {
  metadata?: SourceMetadata;
  companions?: PublicOutput[];
  target?: string;
  onWarning?: (message: string) => void;
  preparedRom?: PublicOutput;
  preparedPatch?: PublicOutput;
  compression?: string;
  settings?: Partial<ApplySettings>;
  logLevel?: LogLevel;
  outputName: string;
  patch: BrowserSourceRef;
  rom: BrowserSourceRef;
  signal?: AbortSignal;
};

type BrowserCheatInput = {
  records: Array<CheatDatabaseRecord | CheatRecord>;
  rom: SourceRef;
  signal?: AbortSignal;
};

const toCheatRecord = (record: CheatDatabaseRecord | CheatRecord): CheatRecord => ({
  id: record.id,
  system: record.system,
  gameId: record.gameId,
  description: record.description,
  rawCode: record.rawCode ?? null,
  ...(record.codeKind ? { codeKind: record.codeKind } : {}),
  rawFields: Array.isArray(record.rawFields)
    ? Object.fromEntries(record.rawFields.map(({ name, value }) => [name, value]))
    : record.rawFields,
  sourceFile: record.sourceFile,
  sourceIndex: record.sourceIndex,
  sourceRevision: record.sourceRevision,
});

const runBrowserCheats = async ({ records, rom, signal }: BrowserCheatInput) => {
  browserRuntime.binary.assertSource(rom, "Cheat classification");
  const cheat = browserRuntime.cheat;
  if (!cheat) throw new Error("The cheat worker is unavailable");
  const result = await cheat.run({
    records: records.map(toCheatRecord),
    signal,
    source: rom,
  });
  return { ...result, records: result.records as ClassifiedCheatRecord[] };
};

type BrowserIngestRomOptions = {
  checksumAlgorithms?: string[];
  /** The track files of a `.cue` or `.gdi` source. The source MUST be a `File` when given. */
  companionFiles?: File[];
  identify?: boolean;
  identifyAllRomEntries?: boolean;
  identifyBounded?: boolean;
  /** Report ROM hack website links with each match. Only a page that shows them SHOULD ask. */
  includeHackLinks?: boolean;
  interactiveSelectionEnabled?: boolean;
  preserveNestedFormats?: string[];
  /** Extract only these archive entries. A name with `*`, `?`, brackets or braces also matches as a pattern. */
  select?: string[];
  /** For a multi-track CD: one BIN per track (true) or one merged BIN (false). Omit to ask. */
  splitBin?: boolean;
  onProgress?: Parameters<NonNullable<NonNullable<typeof browserRuntime.ingest>["run"]>>[0]["onProgress"];
  signal?: AbortSignal;
};

type BrowserIdentifyRomOptions = BrowserIngestRomOptions;

const ingestRom = async (source: Blob, fileName: string, options: BrowserIngestRomOptions = {}) => {
  const ingest = browserRuntime.ingest;
  if (!ingest?.run) throw new Error("The rom-weaver checksum runtime is unavailable.");
  return ingest.run({
    checksumAlgorithms: options.checksumAlgorithms || ["sha1"],
    ...(options.companionFiles?.length ? { companionFiles: options.companionFiles } : {}),
    fileName,
    identify: options.identify,
    identifyAllRomEntries: options.identifyAllRomEntries,
    identifyBounded: options.identifyBounded,
    includeHackLinks: options.includeHackLinks,
    interactiveSelectionEnabled: options.interactiveSelectionEnabled,
    preserveNestedFormats: options.preserveNestedFormats,
    select: options.select,
    splitBin: options.splitBin,
    onProgress: options.onProgress,
    signal: options.signal,
    source,
  });
};

const prepareEmulatorPbp = async (
  source: Blob,
  fileName: string,
  discCount: number,
  options: Pick<BrowserIngestRomOptions, "onProgress" | "signal"> = {},
) => {
  if (!browserRuntime.workerIo) throw new Error("The rom-weaver file runtime is unavailable.");
  return preparePbpEmulatorBundle(browserRuntime.workerIo, source, fileName, discCount, options);
};

const prepareEmulatorDisc = (
  sheet: DiscBundleSheet,
  name: string,
  options: Pick<BrowserIngestRomOptions, "onProgress" | "signal"> = {},
) => prepareDiscEmulatorBundle(sheet, name, options);

type BrowserProbeRomOptions = Partial<
  Pick<NonNullable<CompressionProbeInput["options"]>, "discId" | "onProgress" | "signal">
>;

/**
 * Metadata-only look at one input: its entries, the platform decoded from its
 * bytes, and a CHD's header digests. `discId` adds the ID that every container
 * of the same disc shares. Nothing is extracted.
 */
const probeRom = async (source: Blob, fileName: string, options: BrowserProbeRomOptions = {}) => {
  const probe = browserRuntime.compression.probe;
  if (!probe) throw new Error("The rom-weaver probe runtime is unavailable.");
  return probe({
    options: { ...options, romFilter: true },
    source: { fileName, source },
  });
};

const isUnavailableAsset = (
  asset: { identification?: { status?: string } },
  identifyUnavailable: string | undefined,
): boolean => Boolean(identifyUnavailable) && !hasIdentifiedRom(asset.identification);

/** The optional lookup details, present only when the lookup reported them. */
const identificationDetails = (
  identification: ParsedIdentifyLookupResult | undefined,
): Partial<ParsedIdentifyCandidate> => {
  if (!identification) return {};
  const { condition, database, evidence, hint, platformCandidates, quality } = identification;
  return {
    ...(quality ? { quality } : {}),
    ...(platformCandidates ? { platformCandidates } : {}),
    ...(evidence ? { evidence } : {}),
    ...(database ? { database } : {}),
    ...(condition ? { condition, ...(hint ? { hint } : {}) } : {}),
  };
};

const toIdentifyCandidate = (
  asset: ParsedIngestRomAsset,
  fileName: string,
  identifyUnavailable: string | undefined,
): ParsedIdentifyCandidate => {
  const isUnavailable = isUnavailableAsset(asset, identifyUnavailable);
  const identification = isUnavailable ? undefined : asset.identification;
  return {
    checksumVariants: asset.checksumVariants || [],
    checksums: asset.checksums || {},
    ...(asset.platform ? { detectedPlatform: asset.platform } : {}),
    matches: identification?.matches || [],
    path: asset.memberPath || asset.fileName || fileName,
    ...(Number.isFinite(asset.sizeBytes) ? { sizeBytes: asset.sizeBytes } : {}),
    status: isUnavailable ? "unavailable" : identification?.status || "unknown",
    ...identificationDetails(identification),
  };
};

/**
 * Identify every ROM candidate in one input. An archive contributes one result
 * per selectable member rather than one arbitrary winner. A ROM whose identify
 * data never loaded reports `unavailable` instead of a false "no match", and a
 * matched ROM beside it is still the input's answer.
 */
const identifyRom = async (
  source: Blob,
  fileName: string,
  options: BrowserIdentifyRomOptions = {},
): Promise<ParsedIdentifyResult> => {
  const { identifyUnavailable, outputs, patchOutputs, result } = await ingestRom(source, fileName, {
    ...options,
    checksumAlgorithms: ["crc32", "md5", "sha1"],
    identify: true,
    identifyAllRomEntries: true,
    identifyBounded: false,
  });
  try {
    // Disc sheets are metadata sidecars. They do not contain ROM bytes and the
    // ingest result cannot calculate checksums for them, so showing one as a
    // candidate creates an empty Properties drawer before the real track rows.
    const romAssets = result.assets.filter((asset) => asset.kind !== "cue" && asset.kind !== "gdi");
    const candidates = romAssets.map((asset) => toIdentifyCandidate(asset, fileName, identifyUnavailable));
    // An archive that yielded extracted leaves names itself so the UI can show
    // "Archive: x.zip / ROM: Games/y.gba" rather than implying the zip matched.
    const archiveName = romAssets.some((asset) => !asset.copiedInPlace) ? fileName : undefined;
    return {
      ...(archiveName ? { archiveName } : {}),
      candidates,
      input: fileName,
      status:
        identifyUnavailable && !candidates.length
          ? "unavailable"
          : aggregateIdentifyStatus(candidates.map((entry) => entry.status)),
      ...(identifyUnavailable ? { unavailableReason: identifyUnavailable } : {}),
    };
  } finally {
    await Promise.all([...outputs, ...patchOutputs].map((output) => output.dispose().catch(() => undefined)));
  }
};

type BrowserIdentifyHashOptions = {
  /** Report ROM hack website links with each match. Only a page that shows them SHOULD ask. */
  includeHackLinks?: boolean;
  onProgress?: (progress: { label?: string; message?: string; percent?: number | null }) => void;
  signal?: AbortSignal;
};

/** The checks to identify from: one or more digests plus an optional exact size. */
type BrowserIdentifyCheck = { checksums: Readonly<Record<string, string>>; size?: number };

const identifyCheckHashes = (check: BrowserIdentifyCheck): string[] =>
  Object.values(check.checksums)
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);

const unavailableChecksResult = (path: string, unavailableReason: string): ParsedIdentifyResult => ({
  candidates: [{ checksumVariants: [], checksums: {}, matches: [], path, status: "unavailable" }],
  input: path,
  status: "unavailable",
  unavailableReason,
});

const noPackChecksResult = (path: string, unavailableReason: string | undefined): ParsedIdentifyResult => {
  if (unavailableReason) return unavailableChecksResult(path, unavailableReason);
  return {
    candidates: [{ checksumVariants: [], checksums: {}, matches: [], path, status: "unknown" }],
    input: path,
    status: "unknown",
  };
};

/** An `unknown` answer is `unavailable` when optional packs that might have held the match were skipped. */
const hashChecksResult = (
  result: Awaited<ReturnType<typeof invokeRomWeaverIdentifyHashWorker>>,
  fallbackPath: string,
  unavailableReason: string | undefined,
): ParsedIdentifyResult => {
  const status = result.status === "unknown" && unavailableReason ? "unavailable" : result.status;
  return {
    candidates: [
      {
        checksumVariants: result.checksumVariants,
        checksums: result.checksums,
        matches: result.matches,
        path: result.input || fallbackPath,
        status,
      },
    ],
    input: result.input || fallbackPath,
    status,
    ...(status === "unavailable" && unavailableReason ? { unavailableReason } : {}),
  };
};

/**
 * Identify from checks alone - a bare crc32/md5/sha1 digest, or the whole rom
 * check a weave entry or a patch's source requirement carries - through the
 * `identify --hash` command. The checksum router picks the packs a digest can
 * be in, so only those load; a router that names none is a definitive
 * `unknown`. An unloadable database reports `unavailable`, never a false
 * "no match".
 */
const identifyChecks = async (
  check: BrowserIdentifyCheck,
  options: BrowserIdentifyHashOptions = {},
): Promise<ParsedIdentifyResult> => {
  const hashes = identifyCheckHashes(check);
  const normalized = hashes[0] || "";
  if (!normalized) throw new Error("Identify needs at least one checksum.");
  const workerIo = browserRuntime.workerIo;
  if (!workerIo) throw new Error("The rom-weaver identify runtime is unavailable.");
  let selection: Awaited<ReturnType<typeof loadIdentifyPackSelection>>;
  try {
    selection = await waitForIdentifyDownload(
      loadIdentifyPackSelection({ checksums: check.checksums }, (platforms) => {
        options.onProgress?.({ message: `Loading identification data for ${platforms.length} systems…` });
      }),
      options.signal,
    );
  } catch (error) {
    if (!(error instanceof IdentifyDataUnavailableError)) throw error;
    return unavailableChecksResult(normalized, error.message);
  }
  const { packs, unavailableReason } = selection;
  if (!packs.length) return noPackChecksResult(normalized, unavailableReason);
  const staged = await workerIo.stageSources(
    packs.map((pack, index) => ({
      fallbackFileName: pack.fileName,
      pathPrefix: `identify-pack-${index + 1}`,
      pathPrefixInPath: true as const,
      scope: "checksum" as const,
      source: pack.blob,
    })),
  );
  try {
    const databasePaths = staged.map((entry) => entry.filePath);
    const hackLinks = await stageHackLinks(workerIo, {
      includeHackLinks: options.includeHackLinks,
      signal: options.signal,
    });
    staged.push(...hackLinks);
    const result = await invokeRomWeaverIdentifyHashWorker(
      {
        databasePaths,
        hackLinksPath: hackLinks[0]?.filePath,
        hash: hashes,
        knownInputPaths: staged.map((entry) => entry.filePath),
        signal: options.signal,
        ...(typeof check.size === "number" && Number.isFinite(check.size) ? { size: check.size } : {}),
      },
      options.onProgress,
    );
    return hashChecksResult(result, normalized, unavailableReason);
  } finally {
    await Promise.all(staged.map((entry) => entry.cleanup().catch(() => undefined)));
  }
};

/** Options for a name search; `limit` caps how many titles come back. */
type BrowserIdentifyNameOptions = BrowserIdentifyHashOptions & { limit?: number };

type BrowserIdentifyTitle = {
  name: string;
  platform: string;
  slug: string;
  /** The game ID that found this title. */
  serial?: string;
  /** With `serial`, the releases of this title that carry it. */
  releases?: string[];
};

/**
 * One list from the ID and name searches, without the name row an ID row repeats. Text with a
 * digit is an ID first. A plain word, such as a four-letter code, comes after the names that match it.
 */
const mergeTitleHits = (query: string, byId: BrowserIdentifyTitle[], byName: BrowserIdentifyTitle[]) => {
  const key = (title: BrowserIdentifyTitle) => `${title.slug}\0${title.name}`;
  const found = new Set(byId.map(key));
  const names = byName.filter((title) => !found.has(key(title)));
  const wanted = normalizeTitle(query);
  const namesFirst = !/\d/u.test(query) && names.some((title) => normalizeTitle(title.name).includes(wanted));
  return namesFirst ? [...names, ...byId] : [...byId, ...names];
};

type BrowserIdentifyTitleSearch =
  | { status: "ok"; titles: BrowserIdentifyTitle[] }
  | { status: "unavailable"; titles: []; unavailableReason: string };

/**
 * Search the identify data by game name inside ONE platform. A name carries no
 * checksum, so the router cannot narrow it and a bare query would pull tens of
 * megabytes of packs; the caller MUST name the platform, and exactly the pack
 * that platform owns is loaded. An unloadable database reports `unavailable`,
 * never a false "no match".
 */
const identifyName = async (
  /** A catalog pack slug, or any platform name the catalog aliases. */
  platform: string,
  query: string,
  options: BrowserIdentifyNameOptions = {},
): Promise<ParsedIdentifyResult> => {
  const normalized = query.trim();
  if (!normalized) throw new Error("Identify needs a name to search for.");
  const workerIo = browserRuntime.workerIo;
  if (!workerIo) throw new Error("The rom-weaver identify runtime is unavailable.");
  let pack: Awaited<ReturnType<typeof loadIdentifyPackForPlatform>>;
  try {
    pack = await waitForIdentifyDownload(
      loadIdentifyPackForPlatform(platform, (platforms) => {
        options.onProgress?.({ message: `Loading identification data for ${platforms.join(", ")}…` });
      }),
      options.signal,
    );
  } catch (error) {
    if (!(error instanceof IdentifyDataUnavailableError)) throw error;
    return {
      candidates: [{ checksumVariants: [], checksums: {}, matches: [], path: normalized, status: "unavailable" }],
      input: normalized,
      status: "unavailable",
      unavailableReason: error.message,
    };
  }
  const staged = await workerIo.stageSources([
    {
      fallbackFileName: pack.fileName,
      pathPrefix: "identify-pack-1",
      pathPrefixInPath: true as const,
      scope: "checksum" as const,
      source: pack.blob,
    },
  ]);
  try {
    const databasePaths = staged.map((entry) => entry.filePath);
    const hackLinks = await stageHackLinks(workerIo, {
      includeHackLinks: options.includeHackLinks,
      signal: options.signal,
    });
    staged.push(...hackLinks);
    const result = await invokeRomWeaverIdentifyNameWorker(
      {
        databasePaths,
        hackLinksPath: hackLinks[0]?.filePath,
        knownInputPaths: staged.map((entry) => entry.filePath),
        name: normalized,
        signal: options.signal,
        ...(typeof options.limit === "number" && Number.isFinite(options.limit) ? { limit: options.limit } : {}),
      },
      options.onProgress,
    );
    return {
      candidates: [
        {
          checksumVariants: result.checksumVariants,
          checksums: result.checksums,
          matches: result.matches,
          path: result.input || normalized,
          status: result.status,
        },
      ],
      input: result.input || normalized,
      status: result.status,
    };
  } finally {
    await Promise.all(staged.map((entry) => entry.cleanup().catch(() => undefined)));
  }
};

type BrowserIdentifyIdSearch = { titles: BrowserIdentifyTitle[]; unavailableReason: string };

/** The titles a typed game ID names. An unloadable ID index is reported, never thrown. */
const searchTitlesById = async (name: string, signal?: AbortSignal): Promise<BrowserIdentifyIdSearch> => {
  try {
    return { titles: await waitForIdentifyDownload(searchIdentifySerials(name), signal), unavailableReason: "" };
  } catch (error) {
    if (!(error instanceof IdentifyDataUnavailableError)) throw error;
    return { titles: [], unavailableReason: error.message };
  }
};

/** Names still answer without the ID index. Only an empty answer has to say the IDs were never searched. */
const titleSearchAnswer = ({
  byId,
  byName,
  limit,
  name,
}: {
  byId: BrowserIdentifyIdSearch;
  byName: BrowserIdentifyTitle[];
  limit: number | undefined;
  name: string;
}): BrowserIdentifyTitleSearch => {
  const titles = mergeTitleHits(name, byId.titles, byName);
  if (!titles.length && byId.unavailableReason) {
    return { status: "unavailable", titles: [], unavailableReason: byId.unavailableReason };
  }
  return { status: "ok", titles: titles.slice(0, limit ?? titles.length) };
};

/**
 * Search every platform's validated title index through WASM. The index stays
 * a raw staged file so Rust owns normalization, scoring, and result ordering.
 */
const identifyTitles = async (
  query: string,
  options: BrowserIdentifyNameOptions = {},
): Promise<BrowserIdentifyTitleSearch> => {
  const name = query.trim();
  if (!name) throw new Error("Identify needs a name to search for.");
  const workerIo = browserRuntime.workerIo;
  if (!workerIo) throw new Error("The rom-weaver identify runtime is unavailable.");
  let titleIndex: Awaited<ReturnType<typeof loadIdentifyTitleIndex>>;
  try {
    titleIndex = await waitForIdentifyDownload(loadIdentifyTitleIndex(options.onProgress), options.signal);
  } catch (error) {
    if (!(error instanceof IdentifyDataUnavailableError)) throw error;
    return { status: "unavailable", titles: [], unavailableReason: error.message };
  }
  const byId = await searchTitlesById(name, options.signal);
  options.signal?.throwIfAborted();
  const staged = await workerIo.stageSource({
    fallbackFileName: titleIndex.fileName,
    pathPrefix: "identify-title-index",
    pathPrefixInPath: true,
    scope: "checksum",
    source: titleIndex.blob,
  });
  try {
    const result = await invokeRomWeaverIdentifyTitlesWorker(
      {
        knownInputPaths: [staged.filePath],
        name,
        signal: options.signal,
        titleIndexPath: staged.filePath,
        ...(typeof options.limit === "number" ? { limit: options.limit } : {}),
      },
      options.onProgress,
    );
    const byName = await mapIdentifyTitleSearchMatches(result.matches);
    return titleSearchAnswer({ byId, byName, limit: options.limit, name });
  } catch (error) {
    if (!(error instanceof IdentifyDataUnavailableError)) throw error;
    return { status: "unavailable", titles: [], unavailableReason: error.message };
  } finally {
    await staged.cleanup().catch(() => undefined);
  }
};

/** The single-digest entry point the identify page pastes into. */
const identifyHash = (hash: string, options: BrowserIdentifyHashOptions = {}): Promise<ParsedIdentifyResult> =>
  identifyChecks({ checksums: { hash } }, options);

const getIngestOutputBlob = async (
  output: Parameters<NonNullable<typeof browserRuntime.publicOutput>["getBlob"]>[0],
) => {
  const adapter = browserRuntime.publicOutput;
  if (!adapter) throw new Error("The rom-weaver output adapter is unavailable.");
  return adapter.getBlob(output);
};

/** Up to `length` bytes of an ingest output from `offset`, such as a header. No copy of the whole file is made. */
const readIngestOutputRange = (output: PublicOutput, offset: number, length: number) =>
  readRuntimeOutputRange(output, offset, length);

/** The output's stored bytes without a copy. The caller MUST keep the output until it has finished reading them. */
const getIngestOutputFile = async (
  output: Parameters<NonNullable<typeof browserRuntime.publicOutput>["getBlob"]>[0],
) => {
  const adapter = browserRuntime.publicOutput;
  if (!adapter) throw new Error("The rom-weaver output adapter is unavailable.");
  return adapter.getFile ? adapter.getFile(output) : adapter.getBlob(output);
};

let runtimePreloadKey = "";
let runtimePreloadPromise = Promise.resolve();
const resolveRuntimePreloadThreads = (threads: BrowserRuntimePreloadOptions["threads"]) => {
  const normalized = String(threads ?? "")
    .trim()
    .toLowerCase();
  return !normalized || normalized === "auto" ? getDefaultBrowserThreadCount() : threads;
};

const preloadBrowserRuntime = (options: BrowserRuntimePreloadOptions = {}) => {
  // A failed preload leaves the download to the first save.
  if (options.saves) void preloadRomWeaverSavePart().catch(() => undefined);
  const threads = resolveRuntimePreloadThreads(options.threads);
  const preloadKey = String(threads);
  if (runtimePreloadKey === preloadKey) return runtimePreloadPromise;
  runtimePreloadKey = preloadKey;
  runtimePreloadPromise = Promise.resolve(
    browserRuntime.preload?.preloadCapability?.("compression", () => undefined, { threads }),
  )
    .then(() => {
      // Runner init (above) warms the WASM module, worker pool, and scratch pool. Schedule one silent
      // dummy extraction at idle so the decode-path JIT and first OPFS input/output handle opens are
      // warm too, so the user's first real extraction starts at steady state.
      scheduleBrowserRuntimeWarmupExtraction();
    })
    .catch(() => {
      if (runtimePreloadKey === preloadKey) runtimePreloadKey = "";
    })
    .then(() => undefined);
  return runtimePreloadPromise;
};

const getCreatePatchFormatCandidates = async ({
  assetBaseUrl,
  modified,
  original,
  settings,
  threads,
}: BrowserCreatePatchFormatCandidatesInput): Promise<RuntimePatchCreateFormatCandidates> => {
  configureBrowserAssetBaseUrl(assetBaseUrl);
  assertPublicSources([original, modified]);
  const candidates = await browserRuntime.patch.createPatchCandidates?.({
    logLevel: settings?.logging?.level,
    modified,
    onLog: settings?.logging?.sink,
    original,
    threads: threads ?? settings?.workers?.threads,
  });
  if (!candidates) throw new Error("Create patch candidate selection is unavailable");
  return candidates;
};

type PpfUndoResult = Awaited<ReturnType<typeof invokeRomWeaverPpfUndoWorker>>;
type PpfUndoOutputOptions = Parameters<typeof createSingleFileRomSpecificOutput>[0]["options"] &
  Parameters<typeof createArchiveOutput>[0]["options"];

/** Pack every restored file into one archive. `none` stores several files in an uncompressed zip. */
const createPpfUndoArchive = async ({
  compression,
  options,
  outputName,
  result,
}: {
  compression: string;
  options: PpfUndoOutputOptions;
  outputName: string;
  result: PpfUndoResult;
}) => {
  const format = compression === "7z" ? "7z" : "zip";
  try {
    return await createArchiveOutput({
      compression: format,
      outputName: `${outputName.replace(/\.[^.]+$/, "")}.${format}`,
      entries: result.files.map((file) => ({ filename: file.fileName, filePath: file.path })),
      options,
      ...(compression === "none" ? { overrides: { zipCodec: "store" as const } } : {}),
      runtime: browserRuntime,
    });
  } finally {
    await result.cleanup?.();
  }
};

/** Compress the restored ROM into a ROM-specific container, then drop the uncompressed file. */
const patchFileFromPpfUndoFile = async (file: PpfUndoResult["files"][number]) => {
  const output = await createRuntimeOutputFromVfs(browserRuntime.vfs, file.path, file.fileName, {
    checksums: file.checksums,
    size: file.sizeBytes,
  });
  return createPatchFileFromRuntimeOutput(output, file.fileName);
};

const compressPpfUndoOutput = async ({
  compression,
  files,
  metadata,
  options,
  raw,
  target,
}: {
  compression: string;
  files: PpfUndoResult["files"];
  metadata: SourceMetadata | undefined;
  options: PpfUndoOutputOptions;
  raw: PublicOutput;
  target: string | undefined;
}) => {
  try {
    const patchFile = await createPatchFileFromRuntimeOutput(raw, raw.fileName);
    patchFile.metadata = { ...patchFile.metadata, ...metadata, ...(target ? { cuePath: raw.path } : {}) };
    const cueEntry = files.find((file) => /\.cue$/i.test(file.fileName));
    const sheetFile = cueEntry?.path ?? raw.path;
    const pbpImageFiles =
      compression === "pbp"
        ? await Promise.all(
            files
              .filter((file) => file.path !== sheetFile && !/\.(cue|gdi)$/i.test(file.fileName))
              .map(async (file) => ({ fileName: file.fileName, file: await patchFileFromPpfUndoFile(file) })),
          )
        : undefined;
    const sheetPatchFile =
      cueEntry && cueEntry.path !== raw.path ? await patchFileFromPpfUndoFile(cueEntry) : patchFile;
    if (sheetPatchFile !== patchFile) {
      sheetPatchFile.metadata = { ...sheetPatchFile.metadata, ...metadata, ...(target ? { cuePath: raw.path } : {}) };
    }
    const compressed = await createSingleFileRomSpecificOutput({
      compression: compression as RomSpecificCompressionFormat,
      outputFile: sheetPatchFile,
      options,
      pbpImageFiles,
      runtime: browserRuntime,
    });
    if (!compressed) throw new Error(`Compression format ${compression} is unavailable for this ROM`);
    return await toPublicOutput(compressed, browserRuntime);
  } finally {
    await raw.dispose();
  }
};

const undoPpf = async ({
  compression = "none",
  metadata,
  companions,
  target,
  onWarning,
  preparedRom,
  preparedPatch,
  settings,
  logLevel,
  outputName,
  patch,
  rom,
  signal,
}: BrowserPpfUndoInput) => {
  assertPublicSources([rom, patch]);
  const staged = await browserRuntime.workerIo.stageSources([
    {
      fallbackFileName: "patched-rom.bin",
      pathPrefix: "ppf-undo-rom",
      scope: "apply",
      source: preparedRom || rom,
      trace: { logLevel },
    },
    {
      fallbackFileName: "undo.ppf",
      pathBucket: "patches",
      pathPrefix: "ppf-undo-patch",
      scope: "apply",
      source: preparedPatch || patch,
      trace: { logLevel },
    },
  ]);
  const [stagedRom, stagedPatch] = staged;
  if (!(stagedRom && stagedPatch)) throw new Error("PPF undo inputs could not be staged");
  try {
    const result = await invokeRomWeaverPpfUndoWorker({
      knownInputPaths: [stagedRom.filePath, stagedPatch.filePath, ...(companions || []).map((output) => output.path)],
      logLevel,
      outputName,
      target,
      onWarning,
      settings,
      patchFilePath: stagedPatch.filePath,
      romFilePath: stagedRom.filePath,
      signal,
    });
    const options = {
      ...settings,
      signal,
      output: {
        ...settings?.output,
        compression: compression as NonNullable<ApplySettings["output"]>["compression"],
        outputName,
      },
      onLog: (record: { level: string; message: string }) => {
        if (record.level === "warn") onWarning?.(record.message);
      },
    };
    if (compression === "zip" || compression === "7z" || (compression === "none" && result.files.length > 1))
      return await createPpfUndoArchive({ compression, options, outputName, result });
    const raw = await browserRuntime.workerIo.createWorkerOutput(
      result,
      outputName,
      "PPF undo did not return a restored ROM",
    );
    if (compression === "none") return raw;
    return await compressPpfUndoOutput({ compression, files: result.files, metadata, options, raw, target });
  } finally {
    await Promise.all(staged.map((source) => source.cleanup().catch(() => undefined)));
  }
};

// The public browser workflows ARE their UI-agnostic controllers - a thin subclass adds only the
// browser binding (asset-base config + runtime pre-warm + browserRuntime/source-validation wiring).
// All staging/run/progress/`subscribe`/`getSnapshot` methods are inherited directly from the
// controller, so there is no forwarding layer between the webapp and the controller.
class CreateWorkflow extends CreateWorkflowController<BrowserSourceRef, BrowserSaveDestination> {
  constructor(options: WorkflowOptions<CreateSettings> = {}) {
    super(browserRuntime, options, assertPublicSources);
    configureBrowserAssetBaseUrl(options.assetBaseUrl);
  }
}

export type { BrowserSaveDestination } from "../../types/output.ts";
export type { WorkflowProgress } from "../../types/progress.ts";
export type { BrowserApplyResult, BrowserCreateResult, BrowserTrimResult } from "../../types/public.ts";
export type { CandidateSelectionRequest } from "../../types/selection.ts";
export type { ApplySettings, CreateSettings } from "../../types/settings.ts";

export type { BrowserCreatePatchFormatCandidatesInput, RuntimePatchCreateFormatCandidates };
export type { BrowserCheatInput };

class ApplyWorkflow extends ApplyWorkflowController<BrowserSourceRef, BrowserSaveDestination> {
  constructor(options: WorkflowOptions<ApplySettings> = {}) {
    super(browserRuntime, options, assertPublicSources);
    configureBrowserAssetBaseUrl(options.assetBaseUrl);
  }
}

class TrimWorkflow extends TrimWorkflowController<BrowserSourceRef, BrowserSaveDestination> {
  constructor(options: WorkflowOptions<CreateSettings> = {}) {
    super(browserRuntime, options, assertPublicSources);
    configureBrowserAssetBaseUrl(options.assetBaseUrl);
  }
}

class ChecksumWorkflow extends ChecksumWorkflowController<BrowserSourceRef> {
  constructor(options: WorkflowOptions<CommonSettings> = {}) {
    super(browserRuntime, options, assertPublicSources);
    configureBrowserAssetBaseUrl(options.assetBaseUrl);
  }
}

export {
  ApplyWorkflow,
  ChecksumWorkflow,
  CreateWorkflow,
  getCreatePatchFormatCandidates,
  getIngestOutputBlob,
  getIngestOutputFile,
  identifyChecks,
  identifyHash,
  identifyName,
  identifyTitles,
  identifyRom,
  ingestRom,
  preloadBrowserRuntime,
  prepareEmulatorDisc,
  prepareEmulatorPbp,
  probeRom,
  readIngestOutputRange,
  runBrowserCheats,
  TrimWorkflow,
  undoPpf,
};
