import { useEffect, useState } from "react";
import { type Disc, isDiscSheetName, readDiscSets } from "../lib/disc/disc-model.ts";

type FormDiscs = { discs: Disc<File>[]; files: File[] };

const NO_DISCS: Disc<File>[] = [];

/** The discs that loose CUE or GDI sets among the staged files describe, or undefined while the sheets are read. */
const useReadDiscs = (files: File[]): Disc<File>[] | undefined => {
  const [read, setRead] = useState<FormDiscs | null>(null);
  const hasSheet = files.some((file) => isDiscSheetName(file.name));
  useEffect(() => {
    let isCurrent = true;
    if (!hasSheet) return;
    const finish = (discs: Disc<File>[]) => {
      if (isCurrent) setRead({ discs, files });
    };
    // Validation reports a sheet that cannot be read.
    void readDiscSets(files).then(
      ({ discs }) => finish(discs),
      () => finish(NO_DISCS),
    );
    return () => {
      isCurrent = false;
    };
  }, [files, hasSheet]);
  if (!hasSheet) return NO_DISCS;
  return read?.files === files ? read.discs : undefined;
};

/** The discs among the staged files. Empty while the sheets are read. */
const useFormDiscs = (files: File[]): Disc<File>[] => useReadDiscs(files) ?? NO_DISCS;

export { useFormDiscs, useReadDiscs };
