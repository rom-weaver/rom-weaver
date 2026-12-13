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
type BrowserMsu1Plan = { plan: Msu1PackPlan; sources: File[] };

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

/** Plan renaming the picked pack files after `name` with the engine's dry run. */
const planBrowserMsu1Pack = ({ files, name, logLevel, signal }: BrowserMsu1PlanRequest): Promise<BrowserMsu1Plan> =>
  withMountedFiles(files, logLevel, async ({ root, paths, fileByPath }) => {
    const plan = await invokeRomWeaverMsu1Plan({ inputs: paths, logLevel, name, output: root, signal });
    const sources = plan.files.map((file) => {
      const source = fileByPath.get(file.source);
      if (!source) throw new Error(`The MSU-1 pack plan named a file that was not picked: ${file.source}`);
      return source;
    });
    return {
      plan: { ...plan, files: plan.files.map((file, index) => ({ ...file, source: sources[index]?.name ?? "" })) },
      sources,
    };
  });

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

export { planBrowserMsu1Pack, writeBrowserMsu1PackZip };
export type { BrowserMsu1Plan };
