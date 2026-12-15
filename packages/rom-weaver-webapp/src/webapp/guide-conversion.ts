import type { MessageId } from "../presentation/localization/catalog.ts";
import type { GuideDestination } from "../public/react/drop-destination.ts";
import { ARCHIVE_FILE_EXTENSIONS, ROM_FILE_EXTENSIONS } from "../public/react/file-classification.ts";
import { ROM_WEAVER_TRIM_INPUT_EXTENSIONS } from "../wasm/generated/rom-weaver-format-metadata.ts";

/**
 * A guide's picker: which tool receives the file, and which files the picker offers. A guide with
 * `names` opens its tool for files whose names match; one without it is a disc conversion, which the
 * drop router decides by reading the files.
 */
type GuideConversion = {
  /** Omitted for a tool that takes any file. */
  accept?: string;
  multiple: boolean;
  /** The file names the guide takes, when they can be told by name. */
  names?: RegExp;
  destination: GuideDestination;
  labelId: MessageId;
};

const EXTRACT_DISC_GUIDE: GuideConversion = {
  accept: ".chd,.rvz",
  multiple: false,
  destination: "extract",
  labelId: "ui.docs.chooseCompressedDisc",
};

const escapeExtension = (extension: string) => extension.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A guide whose files are told apart by extension; the picker's `accept` and the drop match share the list. */
const byExtension = (
  extensions: readonly string[],
  guide: Pick<GuideConversion, "destination" | "labelId"> & { multiple?: boolean },
): GuideConversion => {
  // A picker's `accept` cannot hold a compound extension such as `xiso.iso`; the drop match can.
  const unique = [...new Set(extensions)];
  const simple = unique.filter((extension) => !extension.includes("."));
  return {
    accept: simple.map((extension) => `.${extension}`).join(","),
    multiple: guide.multiple ?? false,
    names: new RegExp(`\\.(?:${unique.map(escapeExtension).join("|")})$`, "i"),
    destination: guide.destination,
    labelId: guide.labelId,
  };
};

/** Keyed by docs slug, like `RELATED_LINKS`. */
const GUIDE_CONVERSIONS: Record<string, GuideConversion> = {
  "docs/checksum-roms-browser": {
    multiple: true,
    names: /./,
    destination: "checksum",
    labelId: "ui.docs.chooseChecksumFiles",
  },
  "docs/convert-rvz-to-iso": EXTRACT_DISC_GUIDE,
  "docs/convert-to-chd": {
    accept: ".iso,.cue,.bin",
    multiple: true,
    destination: "compress",
    labelId: "ui.docs.chooseDiscImage",
  },
  "docs/convert-to-rvz": byExtension(["iso"], { destination: "compress", labelId: "ui.docs.chooseIso" }),
  "docs/convert-to-z3ds": byExtension(["3ds", "cci", "cxi", "cia", "3dsx", "app"], {
    destination: "compress",
    labelId: "ui.docs.chooseNintendo3dsFile",
  }),
  "docs/extract-chd": EXTRACT_DISC_GUIDE,
  "docs/extract-files-browser": byExtension(ARCHIVE_FILE_EXTENSIONS, {
    destination: "extract",
    labelId: "ui.docs.chooseArchive",
  }),
  "docs/extract-z3ds": byExtension(["z3ds", "zcci", "zcxi", "zcia", "z3dsx"], {
    destination: "extract",
    labelId: "ui.docs.chooseZ3dsFile",
  }),
  "docs/identify-roms-browser": byExtension([...ROM_FILE_EXTENSIONS, ...ARCHIVE_FILE_EXTENSIONS], {
    destination: "identify",
    labelId: "ui.docs.chooseRoms",
    multiple: true,
  }),
  "docs/trim-roms-browser": byExtension(ROM_WEAVER_TRIM_INPUT_EXTENSIONS, {
    destination: "trim",
    labelId: "ui.docs.chooseRomToTrim",
  }),
};

/** What the drop router needs to open a guide's tool for a matching drop, or nothing for a disc conversion. */
const guideFilesFor = (conversion: GuideConversion | undefined) =>
  conversion?.names ? { names: conversion.names, single: !conversion.multiple } : undefined;

export { GUIDE_CONVERSIONS, guideFilesFor };
