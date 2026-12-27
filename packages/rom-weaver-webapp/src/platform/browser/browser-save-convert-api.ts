import { invokeRomWeaverSaveConvertWorker } from "../../lib/runtime/wasm-command-runtime.ts";
import type { RuntimeSaveConvertInput } from "../../lib/runtime/wasm-save-convert-command.ts";
import { readRuntimeOutputBlob } from "../../storage/vfs/runtime-output.ts";

const { browserRuntime } = await import("./workflow-runtime.ts");

const MAX_SAVE_SIZE = 128 * 1024 * 1024;

type BrowserSaveConvertInput = Omit<RuntimeSaveConvertInput, "input" | "rom" | "template"> & {
  /** The outputs' name without an extension. */
  baseName: string;
  files: File[];
  rom?: File;
  template?: File;
};
type BrowserSaveConversion = { files: File[]; warnings: string[] };

const stageFile = (file: File) =>
  browserRuntime.workerIo.stageSource({
    fallbackFileName: file.name || "save.sav",
    pathPrefix: "save-convert-input",
    scope: "checksum",
    source: file,
  });

/** Converts saves on the device and returns the finished files. */
const convertSaves = async ({
  baseName,
  files,
  rom,
  template,
  ...options
}: BrowserSaveConvertInput): Promise<BrowserSaveConversion> => {
  const oversized = [...files, template].find((file) => file && file.size > MAX_SAVE_SIZE);
  if (oversized) throw new Error("The save file is larger than 128 MiB.");
  const staged: Array<Awaited<ReturnType<typeof stageFile>>> = [];
  const stage = async (file: File) => {
    const entry = await stageFile(file);
    staged.push(entry);
    return entry.filePath;
  };
  try {
    const input: string[] = [];
    for (const file of files) input.push(await stage(file));
    const result = await invokeRomWeaverSaveConvertWorker({
      ...options,
      input,
      ...(rom ? { rom: await stage(rom) } : {}),
      ...(template ? { template: await stage(template) } : {}),
    });
    try {
      const outputs = await Promise.all(
        result.outputs.map(async ({ path, size, suffix }) => {
          const fileName = `${baseName}${suffix}`;
          const output = await browserRuntime.workerIo.createWorkerOutput(
            { fileName, filePath: path, size },
            fileName,
            "Save conversion did not return a save",
          );
          try {
            return new File([await readRuntimeOutputBlob(output)], fileName, { type: "application/octet-stream" });
          } finally {
            await output.dispose();
          }
        }),
      );
      return { files: outputs, warnings: result.warnings };
    } finally {
      await result.cleanup().catch(() => undefined);
    }
  } finally {
    await Promise.all(staged.map((entry) => entry.cleanup().catch(() => undefined)));
  }
};

export type { BrowserSaveConvertInput };
export { convertSaves };
