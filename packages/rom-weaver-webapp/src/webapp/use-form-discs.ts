import { useEffect, useState } from "react";
import { type Disc, isDiscSheetName, readDiscSets } from "../lib/disc/disc-model.ts";

type FormDiscs = { discs: Disc<File>[]; files: File[] };

const NO_DISCS: Disc<File>[] = [];

/** The discs that loose CUE or GDI sets among the staged files describe. */
const useFormDiscs = (files: File[]): Disc<File>[] => {
  const [read, setRead] = useState<FormDiscs | null>(null);
  useEffect(() => {
    let isCurrent = true;
    if (!files.some((file) => isDiscSheetName(file.name))) return;
    void readDiscSets(files).then(({ discs }) => {
      if (isCurrent) setRead({ discs, files });
    });
    return () => {
      isCurrent = false;
    };
  }, [files]);
  return read?.files === files ? read.discs : NO_DISCS;
};

export { useFormDiscs };
