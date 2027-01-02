import { getWeaveRuntime } from "../../lib/runtime/bundle-runtime.ts";
import { withAbortSignal } from "../../lib/errors.ts";
import { validatePatchDependencies } from "../../lib/weave/weave-targets.ts";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  getCompressionOutputExtension,
  getRomSpecificCompressionFormatRegistration,
} from "../../lib/compression/container-format-registry.ts";
import { getFileNameExtension } from "../../lib/path-utils.ts";
import { cleanFileName } from "../../lib/file-name-rule.ts";
import {
  createProgressViewModel,
  createProgressViewModelFromEvent,
  type ProgressViewModel,
} from "../../presentation/workflow-presentation.ts";
import { createVfsFileRef } from "../../storage/vfs/source-ref.ts";
import type { ApplyWorkflowWeaveSources } from "../../types/apply-workflow.ts";
import type { WeaveHeaderMode, ParsedWeaveCreateResult, ParsedWeavePatchInput } from "../../types/weave.ts";
import type { PublicOutput } from "../../types/workflow-runtime-types.ts";
import { isSameKeyList } from "./key-list.ts";
import type { BinarySource } from "./patcher-form.ts";
import type { PatchStackItemState } from "./patcher-presentation.ts";
import type { WeavePatchMeta } from "./use-weave-apply-session.ts";
import { resolvePatchInputBases, type PatchInputBasis } from "./patch-input-basis.ts";
import { getReactBinarySourceFileName } from "./workflow-adapters.ts";
import { prepareWeaveCheatPatches, type WeaveCheatSelection } from "./weave-cheat-export.ts";
import { useWorkbenchActivity } from "./workflow-form-effects.ts";

type WeaveExportRow = {
  input?: ParsedWeavePatchInput;
  target?: ParsedWeavePatchInput;
  /** Leaf patch file name (what gets exported/bundled). */
  fileName: string;
  /** Source archive the leaf lives in, when it arrived inside one. */
  archiveFileName?: string;
  fileSize?: number;
  format?: string;
  default: boolean;
  id?: string;
  version?: string;
  author?: string;
  name?: string;
  description: string;
  /** Expected pre-apply ROM checksums ("algo=hex", comma-separable). */
  checks: string;
  outputChecks: string;
  label?: string;
  header?: WeaveHeaderMode;
  /** Per-patch input override. The v2 weave stores the shared rule once. */
  basis?: "base" | "previous";
};

type WeaveExportSources = ApplyWorkflowWeaveSources;
type BrowserRuntime = (typeof import("../../platform/browser/workflow-runtime.ts"))["browserRuntime"];
type WeaveExportCreate = NonNullable<NonNullable<BrowserRuntime["weave"]>["create"]>;
type WeaveExportStart = { create: WeaveExportCreate; rom: NonNullable<WeaveExportSources["rom"]> } | { error: string };

const resolveWeaveArchiveFormat = (compressionFormat: string | undefined): "7z" | "zip" =>
  compressionFormat?.trim().toLowerCase() === "7z" ? "7z" : "zip";

const validateWeaveExportStart = ({
  create,
  patches,
  rom,
  cheatCount,
}: {
  create: WeaveExportCreate | undefined;
  patches: WeaveExportSources["patches"];
  rom: WeaveExportSources["rom"];
  cheatCount: number;
}): WeaveExportStart => {
  if (!create) return { error: "Weave export is not available in this runtime" };
  if (!rom) return { error: "A staged ROM is required to export a weave" };
  if (!(patches.length || cheatCount))
    return { error: "At least one staged patch or cheat is required to export a weave" };
  return { create, rom };
};

let browserRuntimePromise: Promise<BrowserRuntime> | undefined;
const loadBrowserRuntime = async (): Promise<BrowserRuntime> =>
  (browserRuntimePromise ??= import("../../platform/browser/workflow-runtime.ts").then(
    ({ browserRuntime }) => browserRuntime,
  ));

const reportWeaveExportError = (aborted: boolean, error: unknown, setError: (message: string) => void) => {
  if (!aborted) setError(error instanceof Error ? error.message : String(error));
};

type WeaveExportProgress = ProgressViewModel;
/** Algorithms a patch embeds in its own header, which an authored check must not contradict. */
const CHECK_ALGORITHMS = ["crc32", "md5", "sha1"] as const;

const hasSameIds = (left: ReadonlySet<string>, right: ReadonlySet<string>) =>
  left.size === right.size && [...left].every((id) => right.has(id));

const disposeWeaveOutput = (output: PublicOutput | null | undefined) => {
  if (output) void output.dispose().catch(() => undefined);
};

/**
 * Split a check field into `algorithm=value` entries without judging them: which algorithms exist,
 * their hex lengths, and the size rules belong to Rust's `parse_expect_tokens`, which the weave
 * create command runs on every entry. Only the shape is checked here so the conflict check below
 * can compare entries by algorithm.
 */
const parseChecks = (value: string, label: string): Record<string, string> => {
  const checks: Record<string, string> = {};
  for (const token of value
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)) {
    const [rawAlgorithm, rawValue, ...extra] = token.split("=");
    const algorithm = rawAlgorithm?.trim().toLowerCase().replace("sha-1", "sha1");
    const checksum = rawValue?.trim().toLowerCase();
    if (extra.length || !algorithm || !checksum) throw new Error(`${label} contains an invalid checksum entry`);
    checks[algorithm] = checksum;
  }
  return checks;
};

const formatChecks = (checks: Record<string, string>) =>
  Object.entries(checks)
    .map(([algorithm, value]) => `${algorithm}=${value}`)
    .join(",");

const embeddedChecks = (item: PatchStackItemState | undefined, side: "in" | "out"): Record<string, string> => {
  const checks: Record<string, string> = {};
  for (const entry of item?.validationValues || []) {
    const [rawLabel, rawValue] = entry.split("=", 2);
    const label = rawLabel?.trim().toLowerCase();
    const value = rawValue?.trim().toLowerCase();
    if (!(label?.startsWith(`${side} `) && value)) continue;
    const algorithm = label.slice(side.length + 1).replace("sha-1", "sha1");
    if (CHECK_ALGORITHMS.includes(algorithm as never)) checks[algorithm] = value as string;
  }
  return checks;
};

type UseWeaveExportOptions = {
  msu1Files?: File[];
  getCheats?: () => readonly WeaveCheatSelection[];
  sourcesRevision?: string;
  /** Live session sources, read at export time. */
  getSessionSources: () => WeaveExportSources | Promise<WeaveExportSources>;
  /** Resolves once every queued staging mutation has settled. The session
   * sources read below are a snapshot of the staged workflow, so exporting
   * while a replace is still staging would weave the superseded file. */
  waitForPendingWork?: () => Promise<unknown>;
  /** Live per-patch stack items (index-aligned with patches) for leaf names + header round-trips. */
  getStackItems: () => PatchStackItemState[];
  /** Stable patch-slot ids; unlike source signatures these survive replacement. */
  getPatchIds: () => string[];
  getName?: () => string;
  /** The output card's ROM header choice - a non-auto pick (only offered when the
   * staged ROM has a strippable header) exports as the weave's `output.header`. */
  getOutputHeader?: () => "auto" | "keep" | "strip" | undefined;
  disabledPatchIds: ReadonlySet<string>;
  /** Originating per-patch metadata (name/label/description round-trips). */
  weaveMetaById: ReadonlyMap<string, WeavePatchMeta>;
  patchBasis: PatchInputBasis;
  initialWeaveRom?: boolean;
  initialFormat?: string;
  ready: boolean;
  /** Why export is not ready when the user must fix something first; shown beside the action. */
  blockedReason?: string;
  onComplete?: (result: ParsedWeaveCreateResult) => void;
};

const stripFileExtension = (fileName: string): string => {
  const trimmed = fileName.trim();
  const dotIndex = trimmed.lastIndexOf(".");
  return dotIndex > 0 ? trimmed.slice(0, dotIndex) : trimmed;
};

const weaveMetadataSignature = (metadata: ReadonlyMap<string, WeavePatchMeta>): string =>
  JSON.stringify([...metadata.entries()]);

/** Turn a weave name into a safe weave file base name. */
const slugFileName = (value: string): string => cleanFileName(value.trim()).replace(/\s+(?:-\s+)?/g, "-");

const getWeaveFileName = (exportName: string | undefined, format: string) =>
  cleanFileName(`${slugFileName(exportName || "") || "rw-weave"}.${format}`);

const formatMetaChecks = (checks: WeavePatchMeta["inputChecks"]): string =>
  Object.entries({
    ...checks?.checksums,
    ...(checks?.size === undefined ? {} : { size: String(checks.size) }),
  })
    .filter(([, value]) => value.trim())
    .map(([algorithm, value]) => `${algorithm}=${value.trim()}`)
    .join(",");

const getCreditFields = (meta: WeavePatchMeta | undefined) => ({
  ...(meta?.version ? { version: meta.version } : {}),
  ...(meta?.author ? { author: meta.author } : {}),
  ...(meta?.name ? { name: meta.name } : {}),
});

const getRowFileNames = (item: PatchStackItemState | undefined, sourceFileName: string) => {
  const fileName = item?.fileName?.trim() || sourceFileName;
  const archiveFileName = item?.archiveFileName?.trim();
  return { fileName, ...(archiveFileName && archiveFileName !== fileName ? { archiveFileName } : {}) };
};

/**
 * v2 carries the shared rule at the weave root. Entries retain only an
 * explicit exception, which keeps the exported recipe compact.
 */
const getExplicitBasis = (
  authoredBasis: WeavePatchMeta["basis"],
  resolvedBasis: ReturnType<typeof resolvePatchInputBases>[number] | undefined,
) => (authoredBasis && (resolvedBasis === "base" || resolvedBasis === "previous") ? resolvedBasis : undefined);

const buildWeaveExportRows = ({
  weaveMetaById,
  disabledPatchIds,
  getPatchIds,
  getStackItems,
  patchBasis,
  patches,
}: {
  weaveMetaById: ReadonlyMap<string, WeavePatchMeta>;
  disabledPatchIds: ReadonlySet<string>;
  getPatchIds: () => string[];
  getStackItems: () => PatchStackItemState[];
  patchBasis: PatchInputBasis;
  patches: ApplyWorkflowWeaveSources["patches"];
}): WeaveExportRow[] => {
  const items = getStackItems();
  const ids = getPatchIds();
  const resolvedBases = resolvePatchInputBases({
    disabled: ids.map((id) => disabledPatchIds.has(id)),
    mode: patchBasis,
    overrides: ids.map((id) => weaveMetaById.get(id)?.basis),
  });
  return patches.map((patch, index) => {
    const id = ids[index] || `patch-${index + 1}`;
    const meta = weaveMetaById.get(id);
    const item = items[index];
    const stableId = meta?.id || id;
    const sourceTarget = patch.target;
    // An explicit input resets the bytes this entry reads. Target only partitions
    // automatic output lanes, so optional entries can be toggled after import.
    const target = sourceTarget || meta?.target;
    const headerChoice = item?.headerChoice;
    const basis = getExplicitBasis(meta?.basis, resolvedBases[index]);
    return {
      ...getRowFileNames(item, patch.fileName || `patch-${index + 1}.bin`),
      default: !disabledPatchIds.has(id),
      id: stableId,
      input: meta?.input,
      ...(target ? { target } : {}),
      ...getCreditFields(meta),
      checks: formatMetaChecks(meta?.inputChecks),
      description: meta?.description || "",
      outputChecks: formatMetaChecks(meta?.outputChecks),
      ...(meta?.label ? { label: meta.label } : {}),
      ...(headerChoice === "keep" || headerChoice === "strip" ? { header: headerChoice } : {}),
      ...(basis ? { basis } : {}),
    };
  });
};

const getRowPatchFields = (row: WeaveExportRow) => ({
  ...(row.id ? { id: row.id } : {}),
  ...(row.input ? { input: row.input } : {}),
  ...(row.target ? { target: row.target } : {}),
  ...(row.version?.trim() ? { version: row.version.trim() } : {}),
  ...(row.author?.trim() ? { author: row.author.trim() } : {}),
  ...(row.default === false ? { optional: true } : {}),
  ...(row.name ? { name: row.name } : {}),
  ...(row.description.trim() ? { description: row.description.trim() } : {}),
  ...(row.checks.trim() ? { inputChecks: row.checks.trim() } : {}),
  ...(row.outputChecks.trim() ? { outputChecks: row.outputChecks.trim() } : {}),
  ...(row.label ? { label: row.label } : {}),
  ...(row.header ? { header: row.header } : {}),
  ...(row.basis ? { basis: row.basis } : {}),
});

const buildWeavePatchInputs = (patches: ApplyWorkflowWeaveSources["patches"], rows: WeaveExportRow[]) =>
  patches.map((patch, index) => {
    const row = rows[index];
    return {
      fileName: patch.fileName,
      source: patch.source,
      ...(row ? getRowPatchFields(row) : {}),
    };
  });

const validateWeaveRows = (rows: WeaveExportRow[], items: PatchStackItemState[]) => {
  const validateRowChecks = (raw: string, builtIn: Record<string, string>, label: string): string => {
    const explicit = parseChecks(raw, label);
    for (const algorithm of CHECK_ALGORITHMS) {
      if (builtIn[algorithm] && explicit[algorithm] && builtIn[algorithm] !== explicit[algorithm]) {
        throw new Error(`${label} ${algorithm.toUpperCase()} conflicts with the checksum built into the patch`);
      }
    }
    return formatChecks(explicit);
  };
  for (const [index] of rows.entries()) {
    const row = rows[index];
    if (!row) continue;
    row.checks = validateRowChecks(row.checks, embeddedChecks(items[index], "in"), `Patch ${index + 1} input`);
    row.outputChecks = validateRowChecks(
      row.outputChecks,
      embeddedChecks(items[index], "out"),
      `Patch ${index + 1} output`,
    );
  }
};

const preparePackagedRom = async ({
  browserRuntime,
  weaveRom,
  compressedRomOutputs,
  rom,
  signal,
  stepProgress,
  wantsWeave,
}: {
  browserRuntime: BrowserRuntime;
  weaveRom: boolean;
  compressedRomOutputs: PublicOutput[];
  rom: NonNullable<ApplyWorkflowWeaveSources["rom"]>;
  signal?: AbortSignal;
  stepProgress: (label: string) => void;
  wantsWeave: boolean;
}) => {
  if (!weaveRom) return undefined;
  if (!wantsWeave) return undefined;
  const originalName = getReactBinarySourceFileName(rom.originalSource as BinarySource, rom.fileName);
  if (rom.member) {
    const extension = getFileNameExtension(originalName);
    if (extension === "cue" || extension === "gdi") {
      throw new Error("To include this disc, add an archive containing its descriptor and tracks, then export again");
    }
    return { fileName: originalName, source: rom.originalSource };
  }
  const recommendedRomFormat = rom.recommendedFormat?.trim().toLowerCase();
  const targetMetadata = getRomSpecificCompressionFormatRegistration(recommendedRomFormat);
  const targetFormat = targetMetadata?.format;
  if (!targetFormat) {
    return { fileName: rom.fileName, source: rom.source };
  }
  const targetCompressedExtension = getCompressionOutputExtension(targetFormat, { inputFileName: rom.fileName });
  const isSuitableCompressedName = (fileName: string) =>
    !!fileName && getFileNameExtension(fileName) === targetCompressedExtension;
  if (isSuitableCompressedName(originalName)) {
    return { fileName: originalName, source: rom.originalSource };
  }
  const createCompression = browserRuntime.compression.create;
  if (!createCompression) throw new Error("ROM compression is not available in this runtime");
  stepProgress(`ROM compression · ${targetFormat.toUpperCase()}`);
  const outputExtension = getCompressionOutputExtension(targetFormat, { inputFileName: rom.fileName });
  const outputName = `${stripFileExtension(rom.fileName)}.${outputExtension}`;
  const compressed = await createCompression({
    fileName: rom.fileName,
    format: targetFormat,
    options: { signal },
    outputName,
    romSpecific: { [targetFormat]: { sourceFileName: rom.fileName } },
    source: rom.source,
  });
  const output = "output" in compressed ? compressed.output : compressed;
  compressedRomOutputs.push(output);
  return {
    fileName: outputName,
    source: createVfsFileRef(output.vfs, output.path, { fileName: outputName }),
  };
};

const createDownloadProgress = (output: PublicOutput) =>
  createProgressViewModel({
    hasProgress: true,
    label: `Downloading ${output.fileName}`,
    stage: "download",
  });

const assertPatchDependencies = (rows: WeaveExportRow[]) => {
  const dependencyError = validatePatchDependencies(
    rows.map((row) => ({
      id: row.id || "",
      input: row.input,
      target: row.target,
      enabled: row.default,
    })),
  );
  if (dependencyError) throw new Error(dependencyError);
};

/**
 * The exported rom.checks are the staged ROM's computed values. A different expected base ROM goes in
 * the first patch's input checks, which the weave schema prefers over rom.checks.
 */
const getRomCheckFields = (rom: NonNullable<WeaveExportSources["rom"]>) => {
  const romChecksums = { ...rom.checksums };
  const romSize = rom.size;
  return {
    ...(Object.keys(romChecksums).length ? { romChecksums: formatChecks(romChecksums) } : {}),
    ...(typeof romSize === "number" ? { romSize } : {}),
  };
};

const getWeaveCreateOptions = ({
  exportName,
  msu1Files,
  outputHeader,
  packagedRom,
  rom,
  weaveRom,
}: {
  exportName: string | undefined;
  msu1Files?: File[];
  outputHeader?: "auto" | "keep" | "strip";
  packagedRom: Awaited<ReturnType<typeof preparePackagedRom>>;
  rom: NonNullable<WeaveExportSources["rom"]>;
  weaveRom: boolean;
}) => ({
  ...(packagedRom ? { weaveRom: packagedRom } : {}),
  ...(msu1Files ? { msu1Files } : {}),
  ...(exportName ? { outputName: exportName } : {}),
  ...getRomCheckFields(rom),
  ...(outputHeader === "keep" || outputHeader === "strip" ? { outputHeader } : {}),
  ...(rom.member ? { romMember: rom.member } : {}),
  // The ROM is never distributed unless explicitly bundled. Its weave entry keeps checks only, and the
  // applying user supplies the file.
  ...(weaveRom ? {} : { noWeaveRom: true }),
});

const disposeUnretainedOutputs = (outputs: PublicOutput[], retained: ReadonlySet<PublicOutput>) =>
  Promise.all(
    outputs.filter((output) => !retained.has(output)).map((output) => output.dispose().catch(() => undefined)),
  );

/** Read the session after pending work on it settles, with the revision it was read at. */
const readSettledSession = async ({
  getPatchIds,
  getRevision,
  getSources,
  signal,
  waitForPendingWork,
}: {
  getPatchIds: () => string[];
  getRevision: () => string | undefined;
  getSources: () => WeaveExportSources | Promise<WeaveExportSources>;
  signal: AbortSignal;
  waitForPendingWork?: () => Promise<unknown>;
}) => {
  // Let edits that are on their way into the session arrive.
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve));
    signal.throwIfAborted();
  };
  const readSources = async () => {
    await withAbortSignal(Promise.resolve(waitForPendingWork?.()), signal);
    await settle();
    const packedRevision = getRevision();
    const patchIds = getPatchIds();
    const sources = await withAbortSignal(Promise.resolve(getSources()), signal);
    await settle();
    return { packedRevision, patchIds, sources };
  };
  let session: Awaited<ReturnType<typeof readSources>>;
  // The files and patch IDs match by position, so changed files are read again.
  // An edit made just before the press can arrive during the read. It MUST NOT count as a later change.
  do session = await readSources();
  while (session.packedRevision !== getRevision() || !isSameKeyList(session.patchIds, getPatchIds()));
  return session;
};

const useWeaveExport = ({
  msu1Files,
  getCheats,
  sourcesRevision,
  getSessionSources,
  waitForPendingWork,
  getPatchIds,
  getStackItems,
  getName,
  getOutputHeader,
  disabledPatchIds,
  weaveMetaById,
  patchBasis,
  initialWeaveRom = false,
  initialFormat = "zip",
  ready,
  blockedReason,
  onComplete,
}: UseWeaveExportOptions) => {
  const resolvedInitialFormat = initialFormat === "7z" ? "7z" : "zip";
  const [busy, setBusy] = useState(false);
  const [isSavingAgain, setIsSavingAgain] = useState(false);
  const [error, setError] = useState("");
  const [format, setFormat] = useState(resolvedInitialFormat);
  const [weaveRom, setWeaveRom] = useState(initialWeaveRom);
  const [includedPack, setIncludedPack] = useState<File[]>();
  const exportedPack = includedPack === msu1Files ? includedPack : undefined;
  const [progress, setProgress] = useState<WeaveExportProgress | null>(null);
  const [downloadableOutput, setDownloadableOutput] = useState<PublicOutput | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  // A second click can land before `busy` renders, so it needs its own lock.
  const runningRef = useRef(false);
  // Counts the choices that an export reads as it is pressed. An export that a later choice overtook is saved
  // but not kept on offer.
  const contentsRevisionRef = useRef(0);
  // That export's file. The browser can still be reading its download, so it stays until the next export.
  const overtakenOutputRef = useRef<PublicOutput | null>(null);
  const downloadableOutputRef = useRef<PublicOutput | null>(null);
  const weaveMetaByIdRef = useRef(weaveMetadataSignature(weaveMetaById));
  const patchBasisRef = useRef(patchBasis);
  const sourcesRevisionRef = useRef(sourcesRevision);
  const disabledPatchIdsRef = useRef(disabledPatchIds);
  disabledPatchIdsRef.current = disabledPatchIds;
  // A pressed export can outlast a patch list change, so it reads the latest render's files.
  const getSessionSourcesRef = useRef(getSessionSources);
  getSessionSourcesRef.current = getSessionSources;
  // The sources captured when the export ran, so the run stays aligned even if
  // the bench changes underneath it.
  const sourcesRef = useRef<WeaveExportSources>({ patches: [], rom: null });

  // Separate effects: a changed ROM default must not reset a format the user picked, and vice versa.
  useEffect(() => {
    setFormat(resolvedInitialFormat);
  }, [resolvedInitialFormat]);
  useEffect(() => {
    setWeaveRom(initialWeaveRom);
  }, [initialWeaveRom]);

  const downloadExport = useCallback(async () => {
    const output = downloadableOutputRef.current;
    if (!output || runningRef.current) return;
    runningRef.current = true;
    setBusy(true);
    setIsSavingAgain(true);
    setError("");
    setProgress(createDownloadProgress(output));
    try {
      const browserRuntime = await loadBrowserRuntime();
      await browserRuntime.publicOutput.saveAs(output);
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : String(downloadError));
    } finally {
      runningRef.current = false;
      setProgress(null);
      setBusy(false);
      setIsSavingAgain(false);
    }
  }, []);

  const runExport = useCallback(async () => {
    if (downloadableOutputRef.current) {
      await downloadExport();
      return;
    }
    if (runningRef.current) return;
    runningRef.current = true;
    const exportName = getName?.().trim();
    const contentsRevision = contentsRevisionRef.current;
    const outputs: PublicOutput[] = [];
    const compressedRomOutputs: PublicOutput[] = [];
    const retainedOutputs = new Set<PublicOutput>();
    const abortController = new AbortController();
    abortControllerRef.current = abortController;
    disposeWeaveOutput(overtakenOutputRef.current);
    overtakenOutputRef.current = null;
    // An overtaken export is saved but no longer matches the screen, so it is not kept on offer.
    const keepOutput = (output: PublicOutput, overtaken: boolean) => {
      if (overtaken) {
        overtakenOutputRef.current = output;
        return;
      }
      downloadableOutputRef.current = output;
      setDownloadableOutput(output);
    };
    const settleRun = async () => {
      if (abortControllerRef.current === abortController) abortControllerRef.current = null;
      await disposeUnretainedOutputs([...outputs, ...compressedRomOutputs], retainedOutputs);
      runningRef.current = false;
      setProgress(null);
      setBusy(false);
    };
    setBusy(true);
    setError("");
    try {
      const session = await readSettledSession({
        getPatchIds,
        getRevision: () => sourcesRevisionRef.current,
        getSources: () => getSessionSourcesRef.current(),
        signal: abortController.signal,
        waitForPendingWork,
      });
      const { packedRevision, patchIds, sources } = session;
      const cheats = getCheats?.() || [];
      if (sources.error) {
        setError(sources.error);
        return;
      }
      sourcesRef.current = { patches: sources.patches.slice(), rom: sources.rom };
      const isOvertaken = () =>
        contentsRevisionRef.current !== contentsRevision ||
        sourcesRevisionRef.current !== packedRevision ||
        !hasSameIds(disabledPatchIdsRef.current, disabledPatchIds);
      const { rom, patches } = sources;
      const items = getStackItems();
      const outputHeader = getOutputHeader?.();
      const browserRuntime = await loadBrowserRuntime();
      const create = getWeaveRuntime(browserRuntime)?.create;
      const validation = validateWeaveExportStart({ create, patches, rom, cheatCount: cheats.length });
      if ("error" in validation) {
        setError(validation.error);
        return;
      }
      const { create: exportCreate, rom: exportRom } = validation;
      const exportRows = buildWeaveExportRows({
        weaveMetaById,
        disabledPatchIds,
        getPatchIds: () => patchIds,
        getStackItems: () => items,
        patchBasis,
        patches,
      });
      const stepProgress = (label: string) =>
        setProgress(
          createProgressViewModel({
            hasProgress: true,
            label,
            percent: 0,
            stage: "weave",
          }),
        );
      stepProgress("Preparing weave export");
      validateWeaveRows(exportRows, items);
      assertPatchDependencies(exportRows);
      const exportPatches = await prepareWeaveCheatPatches({
        runtime: browserRuntime,
        rom: exportRom.source,
        patches: buildWeavePatchInputs(patches, exportRows),
        cheats,
        patchBasis,
        signal: abortController.signal,
        onProgress: stepProgress,
      });
      stepProgress("Writing weave");
      const weaveFileName = getWeaveFileName(exportName, format);
      const packagedRom = await preparePackagedRom({
        browserRuntime,
        weaveRom,
        compressedRomOutputs,
        rom: exportRom,
        signal: abortController.signal,
        stepProgress,
        wantsWeave: true,
      });
      const { result, weaveOutput, archiveOutput } = await exportCreate({
        ...getWeaveCreateOptions({
          exportName,
          msu1Files: exportedPack,
          outputHeader,
          packagedRom,
          rom: exportRom,
          weaveRom,
        }),
        patchBasis,
        weaveFileName,
        onProgress: (event) => {
          setProgress(createProgressViewModelFromEvent(event, { hasProgress: true, stage: "weave" }));
        },
        patches: exportPatches,
        rom: { fileName: exportRom.fileName, source: exportRom.source },
        signal: abortController.signal,
      });
      outputs.push(...[weaveOutput, archiveOutput].filter((output) => !!output));
      if (abortController.signal.aborted) return;
      const downloadOutput = archiveOutput || weaveOutput;
      keepOutput(downloadOutput, isOvertaken());
      retainedOutputs.add(downloadOutput);
      onComplete?.(result);
      setProgress(createDownloadProgress(downloadOutput));
      await browserRuntime.publicOutput.saveAs(downloadOutput);
    } catch (runError) {
      reportWeaveExportError(abortController.signal.aborted, runError, setError);
    } finally {
      await settleRun();
    }
  }, [
    getCheats,
    exportedPack,
    weaveRom,
    disabledPatchIds,
    format,
    getStackItems,
    getName,
    getOutputHeader,
    weaveMetaById,
    patchBasis,
    onComplete,
    downloadExport,
    getPatchIds,
    waitForPendingWork,
  ]);

  const cancelExport = useCallback(() => abortControllerRef.current?.abort(), []);

  // Changing what the weave packs (format or ROM inclusion) invalidates an
  // already-created export - the action drops back to "create" instead of
  // offering a download that no longer matches the selection.
  const clearDownloadable = useCallback(() => {
    const output = downloadableOutputRef.current;
    if (!output) return;
    downloadableOutputRef.current = null;
    setDownloadableOutput(null);
    disposeWeaveOutput(output);
  }, []);
  const changeContents = useCallback(() => {
    contentsRevisionRef.current += 1;
    clearDownloadable();
  }, [clearDownloadable]);
  useEffect(() => {
    if (includedPack && includedPack !== msu1Files) {
      setIncludedPack(undefined);
      changeContents();
    }
  }, [includedPack, msu1Files, changeContents]);
  useEffect(() => {
    if (sourcesRevisionRef.current !== sourcesRevision) clearDownloadable();
    sourcesRevisionRef.current = sourcesRevision;
  }, [clearDownloadable, sourcesRevision]);
  useEffect(() => {
    if (patchBasisRef.current !== patchBasis) changeContents();
    patchBasisRef.current = patchBasis;
  }, [changeContents, patchBasis]);
  useEffect(() => {
    const metadataSignature = weaveMetadataSignature(weaveMetaById);
    if (weaveMetaByIdRef.current !== metadataSignature) changeContents();
    weaveMetaByIdRef.current = metadataSignature;
  }, [weaveMetaById, changeContents]);
  const selectFormat = useCallback(
    (value: string) => {
      changeContents();
      setFormat(value === "7z" ? "7z" : "zip");
    },
    [changeContents],
  );
  const selectWeaveRom = useCallback(
    (value: boolean) => {
      changeContents();
      setWeaveRom(value);
    },
    [changeContents],
  );
  useEffect(
    () => () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      const output = downloadableOutputRef.current;
      downloadableOutputRef.current = null;
      disposeWeaveOutput(output);
      disposeWeaveOutput(overtakenOutputRef.current);
      overtakenOutputRef.current = null;
    },
    [],
  );

  useWorkbenchActivity(useId(), {
    busy,
    completed: downloadableOutput !== null,
    failed: !!error,
    queued: false,
    saving: isSavingAgain,
    tool: "weave",
  });
  return {
    msu1: msu1Files?.length
      ? {
          included: !!exportedPack,
          setIncluded: (include: boolean) => {
            changeContents();
            setIncludedPack(include ? msu1Files : undefined);
          },
        }
      : undefined,
    weaveRom,
    blockedReason,
    busy,
    cancelExport,
    downloadable: downloadableOutput !== null,
    output: downloadableOutput,
    error,
    format,
    progress,
    ready,
    runExport,
    setWeaveRom: selectWeaveRom,
    setFormat: selectFormat,
  };
};

export {
  buildWeaveExportRows,
  buildWeavePatchInputs,
  preparePackagedRom,
  resolveWeaveArchiveFormat,
  useWeaveExport,
  validateWeaveRows,
};
