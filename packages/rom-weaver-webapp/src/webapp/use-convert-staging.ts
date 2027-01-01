import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useCompressArchiveInputs } from "./components/compress-archive-inputs.tsx";
import type { StagedFile } from "./components/convert-file-cards.tsx";
import type { ConvertPage } from "./components/convert-page.ts";
import { isOpenableCompressInput } from "./compress-service.ts";

const BIN_NAME = /\.bin$/i;
const SHEET_NAME = /\.(?:cue|gdi)$/i;

// A lone track names no sheet, so the disc layout is unknown until its cue or gdi arrives.
const isMissingSheet = (files: File[]) =>
  files.some((file) => BIN_NAME.test(file.name)) && !files.some((file) => SHEET_NAME.test(file.name));

/** The staged files, and the archives that are open in the picker. Compress opens every archive it is given. */
const useConvertStaging = ({
  clearOutputs,
  onError,
  page,
}: {
  clearOutputs: () => void;
  onError: (message: string) => void;
  page: ConvertPage;
}) => {
  const [stagedFiles, setStagedFiles] = useState<StagedFile[]>([]);
  const allFiles = useMemo(() => stagedFiles.map((entry) => entry.file), [stagedFiles]);
  const nextFileId = useRef(0);
  const nextId = useCallback(() => ++nextFileId.current, []);

  const addOpened = useCallback(
    (entries: StagedFile[], replaces?: number) => {
      if (!entries.length) return;
      clearOutputs();
      setStagedFiles((previous) => [...previous.filter((entry) => entry.id !== replaces), ...entries]);
    },
    [clearOutputs],
  );
  const { cancel, dialog, open, pending, release } = useCompressArchiveInputs({ nextId, onAdd: addOpened, onError });

  const add = useCallback(
    (added: File[]) => {
      const opened = page === "compress" ? added.filter(isOpenableCompressInput) : [];
      const staged = added.filter((file) => !opened.includes(file)).map((file) => ({ file, id: nextId() }));
      if (staged.length) setStagedFiles((previous) => [...previous, ...staged]);
      for (const file of opened) void open(file);
    },
    [nextId, open, page],
  );

  const remove = (removed: File[]) => {
    for (const entry of stagedFiles) if (removed.includes(entry.file)) release(entry.id);
    setStagedFiles((previous) => previous.filter((entry) => !removed.includes(entry.file)));
  };

  return {
    add,
    allFiles,
    cancelAllOpening: () => {
      for (const archive of pending) cancel(archive.id);
    },
    cancelOpening: cancel,
    chooseInside: ({ file, id }: StagedFile) => void open(file, id),
    opening: pending.length > 0,
    // Compress packs what it was given. So does Convert once an archive is added packed.
    packsAll: page === "compress" || stagedFiles.some((entry) => entry.packed),
    pendingArchives: pending,
    remove,
    selectionDialog: dialog,
    sourceName: stagedFiles[0]?.sourceName,
    stagedFiles,
  };
};

/** The format a link or guide asked for. It is selected once the staged files can make it. */
const useWantedFormat = ({
  files,
  formats,
  onSelect,
  paused,
  requestedFormat,
}: {
  files: File[];
  /** The formats of `files`, or undefined while they are read. */
  formats: readonly string[] | undefined;
  onSelect: (format: string) => void;
  /** The picker is open, so the staged files are about to change. */
  paused: boolean;
  requestedFormat: string | undefined;
}) => {
  const [wantedFormat, setWantedFormat] = useState<string | null>(requestedFormat ?? null);
  const needsSheet = isMissingSheet(files);

  useEffect(() => {
    setWantedFormat(requestedFormat ?? null);
  }, [requestedFormat]);

  useEffect(() => {
    if (paused || needsSheet || !(wantedFormat && formats?.includes(wantedFormat))) return;
    onSelect(wantedFormat);
    setWantedFormat(null);
  }, [formats, needsSheet, onSelect, paused, wantedFormat]);

  return { setWantedFormat, sheetFor: needsSheet ? wantedFormat : null };
};

export { useConvertStaging, useWantedFormat };
