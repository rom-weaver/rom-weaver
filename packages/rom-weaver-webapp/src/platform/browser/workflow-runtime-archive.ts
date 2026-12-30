import { normalizeVirtualFileName } from "../../workers/protocol/browser-opfs-source-ref.ts";
import { replaceCueFileReferences } from "../../workers/protocol/cue-file-utils.ts";
import { replaceGdiFileReferences } from "../../workers/protocol/gdi-file-utils.ts";
import { getPathBaseName } from "../../lib/path-utils.ts";
import { createVfsPathId } from "../../storage/vfs/path-id.ts";
import {
  invokeRomWeaverCompressionCreateWorker,
  runRomWeaverChdVerifyWorker,
  runRomWeaverProbeWorker,
} from "../../lib/runtime/wasm-command-runtime.ts";
import { normalizeCompressionWorkerEntries } from "../../lib/runtime/workflow-runtime-worker-helpers.ts";
import type {
  RuntimeArchiveCreateInput,
  RuntimeWorkerIo,
  WorkflowRuntime,
} from "../../types/workflow-runtime-adapter.ts";
import type { CompressionProbeInput } from "../../types/workflow-runtime-types.ts";
import { forwardArchiveProgress } from "../shared/workflow-runtime-progress.ts";
import { extractArchive } from "./workflow-runtime-archive-extract.ts";
import { emitBrowserWorkflowTrace, toLevelProfile, withCodecLevel } from "./workflow-runtime-helpers.ts";
import { sumBrowserVfsPathBytes } from "./workflow-runtime-vfs-cleanup.ts";

const ZIP_LIKE_EXTENSION_REGEX = /\.(zip|jar|apk|cbz|epub|xpi)$/i;
// First part (`.wbfs`) or continuation (`.wbf1`, `.wbf2`, ...) of a split WBFS set; group 1 is the shared stem.
const SPLIT_WBFS_PART_REGEX = /^(.+)\.wbf(?:s|\d+)$/i;
const zipAliasFiles = new WeakMap<File, File>();

const normalizeArchiveRelativePath = (value: string): string => {
  const normalized = String(value || "")
    .trim()
    .replace(/\\/g, "/");
  const segments = normalized.split("/");
  if (
    !normalized ||
    normalized.startsWith("/") ||
    segments.some((segment) => !segment || segment === "." || segment === "..")
  ) {
    throw new Error(`Archive entry has an unsafe relative path: ${value}`);
  }
  return segments.join("/");
};

const toFileBlobPart = (source: ArrayBufferLike | Uint8Array): BlobPart => {
  const bytes = source instanceof Uint8Array ? source : new Uint8Array(source);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
};

const toZipAliasFileName = (value: string): string | null => {
  const normalized = String(value || "").trim();
  if (!(normalized && ZIP_LIKE_EXTENSION_REGEX.test(normalized)) || /\.zip$/i.test(normalized)) return null;
  return normalized.replace(/\.[^./\\]+$/, ".zip");
};

const resolveArchiveSourceFileName = (source: unknown): string => {
  if (typeof File !== "undefined" && source instanceof File) return source.name || "";
  if (!source || typeof source !== "object") return "";
  const record = source as Record<string, unknown>;
  if (typeof record.fileName === "string" && record.fileName.trim()) return record.fileName.trim();
  if (typeof record.name === "string" && record.name.trim()) return record.name.trim();
  if (typeof File !== "undefined" && record.source instanceof File) return record.source.name || "";
  return "";
};

const normalizeZipLikeArchiveSource = (source: unknown): unknown => {
  const fileName = resolveArchiveSourceFileName(source);
  const aliasFileName = toZipAliasFileName(fileName);
  if (!aliasFileName) return source;
  if (typeof File !== "undefined" && source instanceof File) {
    const cached = zipAliasFiles.get(source);
    if (cached) return cached;
    const alias = new File([source], aliasFileName, {
      lastModified: source.lastModified,
      type: source.type || "application/zip",
    });
    zipAliasFiles.set(source, alias);
    return alias;
  }
  if (!source || typeof source !== "object") return source;
  return {
    ...(source as Record<string, unknown>),
    fileName: aliasFileName,
    name: aliasFileName,
  };
};

const createArchiveEntrySource = (
  entry: ReturnType<typeof normalizeCompressionWorkerEntries>[number],
  fileName: string,
): Blob | File | string | Uint8Array | ArrayBufferLike | null => {
  if (entry.filePath) return entry.filePath;
  if (entry.file) return entry.file;
  let part: BlobPart;
  const bytes = entry.u8array || entry.arrayBuffer;
  const type = entry.text === undefined ? "application/octet-stream" : "text/plain";
  if (entry.text !== undefined) part = String(entry.text);
  else if (bytes) part = toFileBlobPart(bytes);
  else return null;
  if (typeof File !== "undefined") return new File([part], fileName, { type });
  return new Blob([part], { type });
};

const stageArchiveSources = async (
  workerIo: RuntimeWorkerIo,
  requests: Parameters<RuntimeWorkerIo["stageSources"]>[0],
) => {
  const staged = await workerIo.stageSources(requests);
  return {
    sources: staged,
    archive: staged[0],
    inputPaths: staged.map((entry) => entry.filePath),
    cleanup: async () => {
      await Promise.all(staged.map((entry) => entry.cleanup().catch(() => undefined)));
    },
  };
};

const stageBrowserCompressionEntries = async (
  entries: RuntimeArchiveCreateInput["entries"],
  workerIo: RuntimeWorkerIo,
) => {
  const pathPrefixRoot = `archive-create-${createVfsPathId()}`;
  const requests = normalizeCompressionWorkerEntries(entries).flatMap((entry, index) => {
    if (!entry) return [];
    const fileName = entry.fileName || entry.filename || entry.name || `entry-${index + 1}.bin`;
    const source = createArchiveEntrySource(entry, fileName);
    if (!source) throw new Error(`Archive entry data was not provided: ${fileName}`);
    // Split WBFS parts (`Game.wbfs`, `Game.wbf1`, ...) are staged side by side: the Rust create guard
    // (`ensure_split_wbfs_inputs_complete`) pairs a set's parts by their shared directory and name, so
    // parts staged in separate directories would each look like an incomplete set.
    const wbfsStem = SPLIT_WBFS_PART_REGEX.exec(getPathBaseName(normalizeArchiveRelativePath(fileName)))?.[1];
    const entryDirectory =
      wbfsStem === undefined ? `archive-entry-${index + 1}` : `archive-wbfs-${wbfsStem.toLowerCase()}`;
    return [
      {
        fallbackFileName: fileName,
        pathPrefix: `${pathPrefixRoot}/${entryDirectory}`,
        pathPrefixInPath: true,
        scope: "archive" as const,
        // A File already staged for an earlier create keeps its old directory (the stage cache is keyed
        // by File identity), which would split the set across directories; a fresh File restages it here.
        source: wbfsStem !== undefined && source instanceof File ? new File([source], source.name) : source,
      },
    ];
  });
  return {
    ...(await stageArchiveSources(workerIo, requests)),
    entryNames: requests.map((request) => request.fallbackFileName),
  };
};

const stageArchiveInputs = async (workerIo: RuntimeWorkerIo, input: CompressionProbeInput) => {
  const trace = { logLevel: input.options?.logLevel, onLog: input.options?.onLog };
  let requests: Parameters<RuntimeWorkerIo["stageSources"]>[0];
  if (input.companionFiles?.length) {
    const { source, companionFiles } = input;
    if (!(source instanceof File && companionFiles.every((file) => file instanceof File))) {
      throw new Error("Companion extraction requires a File source and File companions.");
    }
    const files = [source, ...companionFiles];
    const names = new Set<string>();
    const pathPrefix = `archive-input-${createVfsPathId()}`;
    // Disc sheets MUST preserve reference case; NFS instead requires fixed lowercase names.
    // Split WBFS parts MUST share the source stem so extraction keeps the output name.
    const sourceName = normalizeArchiveRelativePath(source.name);
    const isDisc = /\.(cue|gdi)$/i.test(sourceName);
    const stem = sourceName.replace(/\.[^.]*$/, "");
    const sharesStem = (name: string) => name.toLowerCase().startsWith(`${stem.toLowerCase()}.`);
    const keepStem = stem !== sourceName && companionFiles.every((file) => sharesStem(file.name));
    const stagedName = (name: string) => {
      if (isDisc) return normalizeVirtualFileName(name);
      return keepStem ? `${stem}${name.slice(stem.length).toLowerCase()}` : name.toLowerCase();
    };
    const stagedNames = files.map((file) => {
      const originalName = normalizeArchiveRelativePath(file.name);
      if (originalName.includes("/")) throw new Error("Companion filenames cannot contain directories.");
      const fileName = stagedName(originalName);
      if (names.has(fileName)) throw new Error("Duplicate companion filename.");
      names.add(fileName);
      return fileName;
    });
    const referenceNames = new Map(files.map((file, index) => [file.name.toLowerCase(), stagedNames[index]]));
    // Grouped uploads MUST use fresh File identities to keep cached standalone stages
    // from changing the directory or fixed basename of a companion.
    requests = await Promise.all(
      files.map(async (file, index) => {
        const fileName = stagedNames[index] || file.name;
        let stagedSource: Blob = file;
        if (isDisc && /\.(cue|gdi)$/i.test(file.name)) {
          const replaceReferences = /\.gdi$/i.test(file.name) ? replaceGdiFileReferences : replaceCueFileReferences;
          stagedSource = new Blob([
            replaceReferences(await file.text(), (name) => referenceNames.get(getPathBaseName(name).toLowerCase())),
          ]);
        }
        return {
          fallbackFileName: fileName,
          pathPrefix,
          pathPrefixInPath: true,
          scope: "archive" as const,
          source: new File([stagedSource], fileName),
          trace,
        };
      }),
    );
  } else {
    requests = [
      {
        fallbackFileName: "archive.bin",
        pathPrefix: "archive-input",
        scope: "archive",
        source: normalizeZipLikeArchiveSource(input.source),
        trace,
      },
    ];
  }
  const staged = await stageArchiveSources(workerIo, requests);
  if (!staged.archive) throw new Error("Archive was not staged.");
  return {
    archive: staged.archive,
    sources: staged.sources,
    knownInputPaths: staged.inputPaths,
    cleanup: staged.cleanup,
  };
};

/** With `preservePaths`, a ZIP keeps folders. A 7z keeps them only when entries would otherwise share a name. */
const getArchiveEntryNames = (names: string[], format: string, preservePaths: boolean | undefined): string[] => {
  const relativePaths = names.map((name) => normalizeArchiveRelativePath(name));
  const baseNames = relativePaths.map((path) => getPathBaseName(path));
  const keepsFolders = preservePaths && (format === "zip" || new Set(baseNames).size < baseNames.length);
  return keepsFolders ? relativePaths : baseNames;
};

const createBrowserArchiveRuntime = (workerIo: RuntimeWorkerIo): Partial<WorkflowRuntime["compression"]> => ({
  create: async (workflowInput) => {
    if (!("entries" in workflowInput)) throw new Error("archive runtime received non-archive create input");
    const trace = { logLevel: workflowInput.options?.logLevel, onLog: workflowInput.options?.onLog };
    const format = workflowInput.format || workflowInput.options?.compression || "7z";
    const staged = await stageBrowserCompressionEntries(workflowInput.entries, workerIo);
    try {
      const entryNames = getArchiveEntryNames(staged.entryNames, format, workflowInput.options?.preservePaths);
      const codec = format === "zip" ? workflowInput.options?.zipCodec : workflowInput.options?.sevenZipCodec;
      const level = format === "zip" ? workflowInput.options?.zipLevel : workflowInput.options?.sevenZipLevel;
      const levelProfile = toLevelProfile(level);
      const codecEntries = withCodecLevel(codec, level);
      const inputTotalBytes = await sumBrowserVfsPathBytes(staged.inputPaths);
      const outputFileName = workflowInput.options?.outputName || (format === "zip" ? "archive.zip" : "archive.7z");
      emitBrowserWorkflowTrace(trace, "archive create names resolved", {
        codec,
        entryFileNames: normalizeCompressionWorkerEntries(workflowInput.entries).map(
          (entry) => entry.fileName || entry.filename || entry.name || "",
        ),
        format,
        inputPaths: staged.inputPaths,
        inputTotalBytes,
        outputFileName,
      });
      return {
        output: await workerIo.createWorkerOutput(
          await invokeRomWeaverCompressionCreateWorker(
            {
              codecs: codecEntries,
              entryNames,
              format,
              inputPaths: staged.inputPaths,
              invalidateMountCacheBeforeRun: true,
              knownInputPaths: staged.inputPaths,
              levelProfile,
              logLevel: workflowInput.options?.logLevel,
              outputFileName,
              signal: workflowInput.options?.signal,
              totalBytes: inputTotalBytes,
              threads: workflowInput.options?.threads,
            },
            forwardArchiveProgress("output", workflowInput.options?.onProgress),
            workflowInput.options?.onLog,
          ),
          outputFileName,
          "archive create worker did not return browser output",
        ),
      };
    } finally {
      await staged.cleanup().catch(() => undefined);
    }
  },
  extract: async (workflowInput) => {
    const stagedInputs = await stageArchiveInputs(workerIo, workflowInput);
    const { archive, knownInputPaths } = stagedInputs;
    try {
      return await extractArchive({ archive, knownInputPaths, workerIo, workflowInput });
    } finally {
      await stagedInputs.cleanup().catch(() => undefined);
    }
  },
  probe: async (workflowInput) => {
    const stagedInputs = await stageArchiveInputs(workerIo, workflowInput);
    const { archive, knownInputPaths } = stagedInputs;
    try {
      return await runRomWeaverProbeWorker(
        {
          logLevel: workflowInput.options?.logLevel,
          patchFilter: workflowInput.options?.patchFilter,
          romFilter: workflowInput.options?.romFilter,
          signal: workflowInput.options?.signal,
          sourcePath: archive.filePath,
          knownInputPaths,
          splitBin: workflowInput.options?.chdSplitBin,
          trimMembers: workflowInput.options?.trimMembers,
          discId: workflowInput.options?.discId,
        },
        forwardArchiveProgress("input", workflowInput.options?.onProgress, `Reading ${archive.fileName}...`),
        workflowInput.options?.onLog,
      );
    } finally {
      await stagedInputs.cleanup().catch(() => undefined);
    }
  },
  verify: async (workflowInput) => {
    const stagedInputs = await stageArchiveInputs(workerIo, workflowInput);
    const { archive, knownInputPaths } = stagedInputs;
    try {
      return await runRomWeaverChdVerifyWorker(
        {
          fileName: archive.fileName,
          knownInputPaths,
          logLevel: workflowInput.options?.logLevel,
          signal: workflowInput.options?.signal,
          sourcePath: archive.filePath,
          threads: workflowInput.options?.threads,
        },
        forwardArchiveProgress("input", workflowInput.options?.onProgress, `Checking ${archive.fileName}...`),
        workflowInput.options?.onLog,
      );
    } finally {
      await stagedInputs.cleanup().catch(() => undefined);
    }
  },
});

export { createBrowserArchiveRuntime, stageArchiveInputs };
