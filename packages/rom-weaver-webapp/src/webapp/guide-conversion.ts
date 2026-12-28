import type { MessageId } from "../presentation/localization/catalog.ts";
import type { GuideDestination } from "../public/react/drop-destination.ts";
import {
  RVZ_COMPRESSION_INPUT_EXTENSIONS,
  Z3DS_COMPRESSION_INPUT_EXTENSIONS,
  Z3DS_DECOMPRESSION_INPUT_EXTENSIONS,
} from "../lib/compression/rom-specific-format-support.ts";
import { DOC_SOURCES } from "./docs-routing.mjs";

/**
 * A guide's picker: which tool receives the file, and which files the picker offers. A guide with
 * `names` opens its tool for files whose names match; one without it is a disc conversion, which the
 * drop router decides by reading the files.
 */
type GuideConversion = {
  /** Omitted for a tool that takes any file. */
  accept?: string;
  multiple: boolean;
  /** Compress container the guide's reader wants, selected once the files can make it. */
  requestedFormat?: string;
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

/** A conversion guide: the picker and the drop take only the extensions its format converts. */
const byExtension = (
  extensions: readonly string[],
  guide: Pick<GuideConversion, "destination" | "labelId"> & { multiple?: boolean },
): GuideConversion => ({
  accept: extensions.map((extension) => `.${extension}`).join(","),
  multiple: guide.multiple ?? false,
  names: new RegExp(`\\.(?:${extensions.map(escapeExtension).join("|")})$`, "i"),
  destination: guide.destination,
  labelId: guide.labelId,
});

/** A tool guide: the picker and the drop take any file, and the tool says what it cannot use. */
const anyFile = (
  guide: Pick<GuideConversion, "destination" | "labelId"> & { multiple?: boolean },
): GuideConversion => ({
  multiple: guide.multiple ?? false,
  names: /./,
  destination: guide.destination,
  labelId: guide.labelId,
});

/** Keyed by English docs slug, like `RELATED_LINKS`. */
const GUIDE_CONVERSIONS: Record<string, GuideConversion> = {
  "docs/checksum-roms-browser": anyFile({
    destination: "checksum",
    labelId: "ui.docs.chooseChecksumFiles",
    multiple: true,
  }),
  "docs/convert-cia-to-cci": byExtension(["cia"], {
    destination: "convert",
    labelId: "ui.docs.chooseCiaFile",
  }),
  "docs/convert-cso-to-iso": byExtension(["cso", "ciso", "zso"], {
    destination: "extract",
    labelId: "ui.docs.chooseArchive",
  }),
  "docs/convert-ecm-to-bin": byExtension(["ecm"], {
    destination: "extract",
    labelId: "ui.docs.chooseArchive",
  }),
  "docs/convert-rvz-to-iso": EXTRACT_DISC_GUIDE,
  "docs/convert-to-chd": {
    accept: ".iso,.cue,.bin",
    requestedFormat: "chd",
    multiple: true,
    destination: "compress",
    labelId: "ui.docs.chooseDiscImage",
  },
  "docs/convert-to-rvz": byExtension(RVZ_COMPRESSION_INPUT_EXTENSIONS, {
    destination: "compress",
    labelId: "ui.docs.chooseIso",
  }),
  "docs/convert-to-z3ds": byExtension(Z3DS_COMPRESSION_INPUT_EXTENSIONS, {
    destination: "compress",
    labelId: "ui.docs.chooseNintendo3dsFile",
  }),
  "docs/convert-wbfs-to-iso": byExtension(["wbfs", "gcz", "wia", "ciso"], {
    destination: "extract",
    labelId: "ui.docs.chooseArchive",
  }),
  "docs/extract-chd": EXTRACT_DISC_GUIDE,
  "docs/extract-files-browser": anyFile({
    destination: "extract",
    labelId: "ui.docs.chooseArchive",
    multiple: true,
  }),
  "docs/extract-pbp": byExtension(["pbp"], {
    destination: "extract",
    labelId: "ui.docs.chooseArchive",
  }),
  "docs/extract-z3ds": byExtension(Z3DS_DECOMPRESSION_INPUT_EXTENSIONS, {
    destination: "extract",
    labelId: "ui.docs.chooseZ3dsFile",
  }),
  "docs/identify-roms-browser": anyFile({
    destination: "identify",
    labelId: "ui.docs.chooseRoms",
    multiple: true,
  }),
  "docs/merge-bin-cue": byExtension(["cue", "bin"], {
    destination: "convert",
    labelId: "ui.docs.chooseDiscImage",
    multiple: true,
  }),
  "docs/retroachievements-hash": anyFile({
    destination: "checksum",
    labelId: "ui.docs.chooseChecksumFiles",
    multiple: true,
  }),
  "docs/trim-roms-browser": anyFile({ destination: "trim", labelId: "ui.docs.chooseRomToTrim" }),
};

/** A guide's picker; a translation uses the one of the English guide it translates. */
const guideConversionFor = (slug: string): GuideConversion | undefined => {
  const englishSlug = DOC_SOURCES.find((source) => source.slug === slug)?.englishSlug;
  return GUIDE_CONVERSIONS[englishSlug ?? slug];
};

/** What the drop router needs to open a guide's tool for a matching drop, or nothing for a disc conversion. */
const guideFilesFor = (conversion: GuideConversion | undefined) =>
  conversion?.names ? { names: conversion.names, single: !conversion.multiple } : undefined;

export { GUIDE_CONVERSIONS, guideConversionFor, guideFilesFor };
