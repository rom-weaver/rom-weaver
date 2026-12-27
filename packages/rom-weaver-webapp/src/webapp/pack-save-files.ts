import { toApplyWorkflowSettings, type useRomWeaverSettings } from "../public/react/settings-context.tsx";
import type { PublicOutput } from "../types/workflow-runtime-types.ts";

type PackOptions = {
  compression: "zip" | "7z";
  outputName: string;
  settings: ReturnType<typeof useRomWeaverSettings>;
};

/** Packs finished saves into one archive. The caller MUST dispose the output. */
export const packSaveFiles = async (
  files: File[],
  { compression, outputName, settings }: PackOptions,
): Promise<PublicOutput> => {
  const [{ compressFiles }, { browserRuntime }] = await Promise.all([
    import("./compress-service.ts"),
    import("../platform/browser/workflow-runtime.ts"),
  ]);
  const options = toApplyWorkflowSettings(settings);
  return compressFiles(files, { ...options, output: { ...options.output, compression, outputName } }, browserRuntime);
};
