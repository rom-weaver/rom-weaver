import { throwIfAborted } from "../../lib/errors.ts";
import { getPathBaseName } from "../../lib/path-utils.ts";
import { invokeRomWeaverExtractAllWorker } from "../../lib/runtime/wasm-compression-commands.ts";
import { createRomWeaverOutputScope } from "../../lib/runtime/run-output-paths.ts";
import { invokeRomWeaverMsu1Plan, invokeRomWeaverMsu1Zip } from "../../lib/runtime/wasm-msu1-commands.ts";
import { withBrowserOutputStorageFailureContext } from "../../storage/browser/browser-output-storage-guard.ts";
import { createRuntimeOutputFromVfs } from "../../storage/vfs/runtime-output.ts";
import type { LogLevel } from "../../types/logging.ts";
import type { PublicOutput } from "../../types/workflow-runtime-types.ts";
import type { Msu1PackPlan } from "../../wasm/generated/rom-weaver-rust-types.d.ts";
import { registerBrowserVirtualFile } from "../../workers/protocol/browser-virtual-files.ts";
import { WORKER_OPFS_MOUNTPOINT } from "../../workers/shared/worker-storage/storage-layout.ts";
import { browserVfs } from "./workflow-runtime-vfs-cleanup.ts";

/** A pack plan whose `files[i].source` is a picked file's name, with that file in `sources[i]`. */
type BrowserMsu1Plan = { plan: Msu1PackPlan; sources: File[]; dispose: () => Promise<void> };

type BrowserMsu1PlanRequest = {
  files: readonly File[];
  /** The name the pack takes: the ROM's file name without its extension. */
  name: string;
  logLevel?: LogLevel | string;
  signal?: AbortSignal;
};

type BrowserMsu1ZipRequest = {
  plan: BrowserMsu1Plan;
  logLevel?: LogLevel | string;
  signal?: AbortSignal;
};

type MountedFiles = { root: string; paths: string[]; fileByPath: Map<string, File> };

/**
 * Mount each file in its own folder, so two picked files with one name never share a path, run
 * `use`, then release the mounts.
 */
const withMountedFiles = async <Result>(
  files: readonly File[],
  logLevel: LogLevel | string | undefined,
  use: (mounted: MountedFiles) => Promise<Result>,
): Promise<Result> => {
  const root = `${WORKER_OPFS_MOUNTPOINT}/msu1-${crypto.randomUUID()}`;
  const fileByPath = new Map(files.map((file, index) => [`${root}/${index}/${file.name}`, file]));
  const paths = [...fileByPath.keys()];
  const unregister = [...fileByPath].map(([path, source]) =>
    registerBrowserVirtualFile({ path, source, trace: { logLevel } }),
  );
  try {
    return await use({ root, paths, fileByPath });
  } catch (error) {
    // Engine messages name the mounted copies; show the picked names instead.
    if (error instanceof Error) {
      for (const [path, file] of fileByPath) error.message = error.message.replaceAll(path, file.name);
    }
    throw error;
  } finally {
    for (const release of unregister) release();
  }
};

/** Keep archive entries in the Origin Private File System (OPFS) until the last consumer finishes reading the pack. */
const openMsu1Files = async ({ files, logLevel, signal }: Omit<BrowserMsu1PlanRequest, "name">) => {
  const sources: File[] = [];
  let scope: ReturnType<typeof createRomWeaverOutputScope> | undefined;
  const dispose = async () => scope?.cleanup();
  try {
    for (const [index, file] of files.entries()) {
      throwIfAborted(signal);
      if (!/\.(?:zip|msu1)$/i.test(file.name)) {
        sources.push(file);
        continue;
      }
      scope ??= createRomWeaverOutputScope();
      const outDirPath = `${scope.rootPath}/${index}`;
      // .msu1 is a ZIP with a different extension.
      const archive = new File([file], file.name.replace(/\.msu1$/i, ".zip"));
      const entries = await withMountedFiles([archive], logLevel, ({ paths }) => {
        const [inputPath] = paths;
        if (!inputPath) throw new Error(`Failed to mount MSU-1 archive: ${file.name}`);
        return invokeRomWeaverExtractAllWorker({
          inputPath,
          knownInputPaths: paths,
          interactiveSelectionEnabled: false,
          noNestedExtract: true,
          logLevel,
          outDirPath,
          signal,
        });
      });
      for (const { filePath } of entries) {
        throwIfAborted(signal);
        if (!/\.(?:msu|pcm)$/i.test(filePath)) continue;
        const stored = await browserVfs.getFile?.(filePath);
        if (!stored) throw new Error(`Missing MSU-1 archive member: ${filePath}`);
        sources.push(new File([stored], getPathBaseName(filePath, stored.name)));
      }
    }
    if (!sources.length) throw new Error("The pack contains no .msu or .pcm files.");
    return { sources, dispose };
  } catch (error) {
    await dispose().catch(() => undefined);
    throw error;
  }
};

type OpenedMsu1Files = Awaited<ReturnType<typeof openMsu1Files>>;

/** Plans the pack under `name`. The plan reads the files of `opened`, so dispose it only after the plan's last use. */
const planOpenedMsu1Pack = (
  opened: OpenedMsu1Files,
  { name, logLevel, signal }: Omit<BrowserMsu1PlanRequest, "files">,
): Promise<BrowserMsu1Plan> =>
  withMountedFiles(opened.sources, logLevel, async ({ root, paths, fileByPath }) => {
    const plan = await invokeRomWeaverMsu1Plan({ inputs: paths, logLevel, name, output: root, signal });
    const sources = plan.files.map((file) => {
      const source = fileByPath.get(file.source);
      if (!source) throw new Error(`The MSU-1 pack plan named a file that was not picked: ${file.source}`);
      return source;
    });
    return {
      plan: { ...plan, files: plan.files.map((file, index) => ({ ...file, source: sources[index]?.name ?? "" })) },
      sources,
      dispose: opened.dispose,
    };
  });

const planBrowserMsu1Pack = async (request: BrowserMsu1PlanRequest): Promise<BrowserMsu1Plan> => {
  const opened = await openMsu1Files(request);
  try {
    return await planOpenedMsu1Pack(opened, request);
  } catch (error) {
    await opened.dispose().catch(() => undefined);
    throw error;
  }
};

/**
 * Write a `.zip` of the planned pack under its new names into the browser's private storage.
 * The caller saves and disposes the output.
 */
const writeBrowserMsu1PackZip = ({ plan, logLevel, signal }: BrowserMsu1ZipRequest): Promise<PublicOutput> =>
  withMountedFiles(plan.sources, logLevel, async ({ paths }) => {
    const zipName = `${plan.plan.name} (MSU-1).zip`;
    const scope = createRomWeaverOutputScope();
    const output = scope.selectOutputPath("", zipName, paths);
    try {
      await invokeRomWeaverMsu1Zip({
        entryNames: plan.plan.files.map((file) => file.name),
        inputs: paths,
        logLevel,
        output,
        signal,
      });
      const [cleanup] = await scope.createOutputCleanups([output], (filePath) => browserVfs.remove(filePath));
      return await createRuntimeOutputFromVfs(browserVfs, output, zipName, { cleanup });
    } catch (error) {
      await scope.cleanup().catch(() => undefined);
      throw await withBrowserOutputStorageFailureContext(error, {
        operationLabel: `write \`${zipName}\``,
        requiredBytes: plan.sources.reduce((total, file) => total + file.size, 0),
      });
    }
  });

export { openMsu1Files, planBrowserMsu1Pack, planOpenedMsu1Pack, writeBrowserMsu1PackZip };
export type { BrowserMsu1Plan, OpenedMsu1Files };
