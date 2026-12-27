import { createCleanupOnce } from "../../storage/shared/disposal.ts";
import { registerBrowserTransientOpfsPath } from "../../storage/browser/browser-opfs-cleanup.ts";
import { joinVfsPath } from "../../storage/vfs/path.ts";
import { createVfsPathId } from "../../storage/vfs/path-id.ts";
import { removeManagedOpfsPath } from "../../workers/protocol/opfs-path.ts";
import { waitForRomWeaverShutdown } from "../../workers/rom-weaver/runner-control.ts";
import { getFileNameParts, getPathBaseName, joinPath } from "../path-utils.ts";
import { markTrimOutputStem, type TrimMode } from "../trim/trim-output-name.ts";

const WORK_ROOT_PATH = "/work";
const OPERATION_ROOT_NAME = "operations";

// A `createVfsPathId()` segment: a `crypto.randomUUID()` (dashed) or the 32-hex fallback.
const VFS_PATH_ID_REGEX = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{32})$/i;

/** Removes internal `operations/<uuid>` segments from user-facing path chains. */
const stripOperationScopeChain = <T>(items: readonly T[], getName: (item: T) => string | undefined): T[] => {
  const kept: T[] = [];
  for (let index = 0; index < items.length; index += 1) {
    const current = items[index] as T;
    const next = items[index + 1];
    if (getName(current) === OPERATION_ROOT_NAME && next !== undefined && VFS_PATH_ID_REGEX.test(getName(next) ?? "")) {
      index += 1;
      continue;
    }
    kept.push(current);
  }
  return kept;
};

const normalizeAbsolutePosixPath = (pathValue: string): string => {
  const normalized = String(pathValue || "")
    .trim()
    .replace(/\\/g, "/")
    .replace(/\/+/g, "/");
  if (!normalized.startsWith("/")) return "";
  return normalized.length > 1 ? normalized.replace(/\/+$/, "") : normalized;
};

type RomWeaverOutputScope = {
  cleanup: () => Promise<void>;
  createOutputCleanups: (
    outputPaths: readonly string[],
    removeOutputPath: (filePath: string) => Promise<void>,
  ) => Promise<Array<() => Promise<void>>>;
  rootPath: string;
  selectOutputPath: (sourcePath: string, outputFileName: string, blockedPaths?: Array<string | undefined>) => string;
};

/** Drops one reference to `filePath` and reports whether it was the last one. */
const releasePathReference = (remainingPathReferences: Map<string, number>, filePath: string): boolean => {
  const remainingCount = (remainingPathReferences.get(filePath) || 1) - 1;
  if (remainingCount) remainingPathReferences.set(filePath, remainingCount);
  else remainingPathReferences.delete(filePath);
  return !remainingCount;
};

/** One cleanup per output; the scope itself is cleaned up once every output has been removed. */
const createScopedOutputCleanups = (
  outputPaths: readonly string[],
  removeOutputPath: (filePath: string) => Promise<void>,
  cleanupScope: () => Promise<void>,
): Array<() => Promise<void>> => {
  let remainingOutputs = outputPaths.length;
  const remainingPathReferences = new Map<string, number>();
  for (const filePath of outputPaths) {
    remainingPathReferences.set(filePath, (remainingPathReferences.get(filePath) || 0) + 1);
  }
  return outputPaths.map((filePath) => {
    let releasedReference = false;
    let removePath = false;
    let removedOutput = false;
    return createCleanupOnce(async () => {
      if (!releasedReference) {
        removePath = releasePathReference(remainingPathReferences, filePath);
        releasedReference = true;
      }
      if (!removedOutput) {
        if (removePath) await removeOutputPath(filePath);
        remainingOutputs -= 1;
        removedOutput = true;
      }
      if (!remainingOutputs) await cleanupScope();
    });
  });
};

const createRomWeaverOutputScope = (): RomWeaverOutputScope => {
  const rootPath = joinVfsPath(WORK_ROOT_PATH, OPERATION_ROOT_NAME, createVfsPathId());
  const releaseOwnership = registerBrowserTransientOpfsPath(rootPath);
  const cleanup = createCleanupOnce(async () => {
    await waitForRomWeaverShutdown();
    await removeManagedOpfsPath(rootPath, undefined, { ignoreErrors: false });
    releaseOwnership();
  });
  const createOutputCleanups: RomWeaverOutputScope["createOutputCleanups"] = async (outputPaths, removeOutputPath) => {
    if (!outputPaths.length) {
      await cleanup();
      return [];
    }
    return createScopedOutputCleanups(outputPaths, removeOutputPath, cleanup);
  };
  const selectOutputPath: RomWeaverOutputScope["selectOutputPath"] = (
    sourcePath,
    outputFileName,
    // `modifiedFilePath` is optional now that patch-create accepts cheat codes
    // instead of a modified ROM; undefined entries are coerced/filtered below.
    blockedPaths = [],
  ) => {
    const outputBaseName = getPathBaseName(outputFileName, "output.bin");
    const preferredPath = joinPath(rootPath, outputBaseName);
    const normalizedPreferredPath = normalizeAbsolutePosixPath(preferredPath);
    const normalizedBlocked = new Set(
      [sourcePath, ...blockedPaths]
        .map((pathValue) => normalizeAbsolutePosixPath(pathValue ?? ""))
        .filter((pathValue) => !!pathValue),
    );
    if (normalizedBlocked.has(normalizedPreferredPath)) {
      throw new Error(`Browser output path conflicts with an active input or patch: ${preferredPath}`);
    }
    return preferredPath;
  };
  return { cleanup, createOutputCleanups, rootPath, selectOutputPath };
};

const runWithRomWeaverOutputScope = async <TResult extends object>(
  sourcePath: string,
  outputFileName: string,
  blockedPaths: Array<string | undefined>,
  run: (outputPath: string) => Promise<TResult>,
): Promise<TResult & { cleanup: () => Promise<void> }> => {
  const scope = createRomWeaverOutputScope();
  try {
    const result = await run(scope.selectOutputPath(sourcePath, outputFileName, blockedPaths));
    const resultCleanup = (result as { cleanup?: () => Promise<void> | void }).cleanup;
    return {
      ...result,
      cleanup: createCleanupOnce(async () => {
        try {
          await Promise.resolve(resultCleanup?.());
        } finally {
          await scope.cleanup();
        }
      }),
    };
  } catch (error) {
    await scope.cleanup().catch(() => undefined);
    throw error;
  }
};

const getTrimOutputFileName = (
  sourceFilePath: string,
  requestedOutputName: string | undefined,
  mode: TrimMode = "trim",
) => {
  const sourceBaseName = getPathBaseName(sourceFilePath, "trimmed.bin");
  const requestedBaseName = getPathBaseName(requestedOutputName || sourceBaseName, sourceBaseName);
  const sourceParts = getFileNameParts(sourceBaseName);
  const requestedParts = getFileNameParts(requestedBaseName);
  if (requestedParts.stem.trim().toLowerCase() === sourceParts.stem.trim().toLowerCase()) {
    return `${markTrimOutputStem(requestedParts.stem, sourceParts.stem, mode)}${requestedParts.extension || ".bin"}`;
  }
  return requestedBaseName;
};

export { createRomWeaverOutputScope, getTrimOutputFileName, runWithRomWeaverOutputScope, stripOperationScopeChain };
