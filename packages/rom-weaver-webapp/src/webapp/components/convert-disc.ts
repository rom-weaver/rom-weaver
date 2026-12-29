import { useEffect, useMemo, useState } from "react";
import { type Disc, isDiscSheetName } from "../../lib/disc/disc-model.ts";
import { layOutDiscFiles, readOutputFiles } from "../../lib/disc/disc-rewrite.ts";
import type { PublicOutput } from "../../types/workflow-runtime-types.ts";
import { hasBinDiscEvidence, loadBrowserRuntime, type ValidatedCompressInput } from "../compress-service.ts";
import { isCompressedSet, selectConvertExtractSource } from "../convert-service.ts";
import type { ExtractSelection } from "../extract-service.ts";
import { useFormDiscs } from "../use-form-discs.ts";

type ConvertDiscOptions = {
  extract: (file: File, companions: File[]) => Promise<void>;
  extractedDiscs: Disc<File>[];
  files: File[];
  validated: ValidatedCompressInput | null;
};

/** Whether listing the container shows a disc sheet, so it has to be unpacked before it can be shown. */
const holdsDisc = async (file: File): Promise<boolean> => {
  const probe = (await loadBrowserRuntime()).compression.probe;
  const listed = await probe?.({ source: file }).catch(() => undefined);
  return !!listed?.entries.some((entry) => isDiscSheetName(entry.filename));
};

/** The discs the staged files hold: loose sheets, or a container that is unpacked as soon as it is staged. */
const useConvertDisc = ({ extract, extractedDiscs, files, validated }: ConvertDiscOptions) => {
  const looseDiscs = useFormDiscs(files);
  const container: ExtractSelection | null = useMemo(
    () => (isCompressedSet(files) ? selectConvertExtractSource(files) : null),
    [files],
  );
  const [unpacked, setUnpacked] = useState<ExtractSelection | null>(null);

  useEffect(() => {
    if (!container) return;
    let isCurrent = true;
    void holdsDisc(container.file).then((hasDisc) => {
      if (!(isCurrent && hasDisc)) return;
      setUnpacked(container);
      void extract(container.file, container.companions);
    });
    return () => {
      isCurrent = false;
    };
  }, [container, extract]);

  const isContainerDisc = !!container && unpacked === container;
  const discs = isContainerDisc ? extractedDiscs : looseDiscs;
  const loneBin = files.length === 1 && /\.bin$/i.test(files[0]?.name ?? "") ? files[0] : undefined;
  return {
    binWithoutCue: loneBin && hasBinDiscEvidence(validated?.probe) ? loneBin : undefined,
    container: isContainerDisc ? container : null,
    discs,
    missingTracks: discs.some((disc) => disc.missing.length > 0),
  };
};

/**
 * Returns the disc compression files. CHD and PBP use pre-layout `source` files.
 * ZIP and 7z use the selected BIN layout. Callers MUST `dispose` when done.
 */
const readDiscRunFiles = async (request: {
  extracted: { outputs: PublicOutput[]; source: PublicOutput[] };
  files: File[];
  format: string;
  isContainer: boolean;
  signal?: AbortSignal;
  split: boolean;
}): ReturnType<typeof layOutDiscFiles> => {
  const { extracted, files, format, isContainer, signal, split } = request;
  // CHD has no folders; PBP keeps folder names so same-named tracks fit.
  const unpacked =
    format === "chd"
      ? extracted.source.map((output) => ({ ...output, relativePath: undefined }))
      : format === "pbp"
        ? extracted.source
        : extracted.outputs;
  const staged = isContainer ? await readOutputFiles(unpacked) : files;
  if (isContainer || format === "chd" || format === "pbp")
    return { dispose: async () => undefined, files: staged, warnings: [] };
  const { compression } = await loadBrowserRuntime();
  return layOutDiscFiles(staged, split, compression, { signal });
};

export { readDiscRunFiles, useConvertDisc };
