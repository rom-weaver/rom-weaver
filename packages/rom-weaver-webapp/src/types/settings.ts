import type {
  ROM_WEAVER_COMPRESSION_METADATA,
  ROM_WEAVER_CREATE_CONTAINER_FORMATS,
} from "../wasm/generated/rom-weaver-format-metadata.ts";
import type { LogLevel, LogSink } from "./logging.ts";

type PatchFormat = "aps" | "bdf" | "bps" | "ebp" | "ips" | "pmsr" | "ppf" | "rup" | "ups" | "vcdiff" | "xdelta";

type CompressionFormat = (typeof ROM_WEAVER_CREATE_CONTAINER_FORMATS)[number] | "none";

type DefaultCompression = "auto" | "7z/special" | "zip/special" | "special only" | "7z only" | "zip only" | "none";

type CompressionProfile = (typeof ROM_WEAVER_COMPRESSION_METADATA)["profiles"][number]["name"];

type ZipCodec = (typeof ROM_WEAVER_COMPRESSION_METADATA)["codecFields"]["zipCodec"]["codecs"][number];

type SevenZipCodec = (typeof ROM_WEAVER_COMPRESSION_METADATA)["codecFields"]["sevenZipCodec"]["codecs"][number];

type StringNumber = number | string;

type WeavePackage = "" | "patches" | "rom" | "7z:patches" | "7z:rom" | "zip:patches" | "zip:rom";

type PostApplyActionBehavior = "auto-show" | "show" | "hide";

type ByteUnitSystem = "binary" | "decimal";

type WorkerSettings = {
  threads?: StringNumber | "auto";
};

type StorageSettings = {
  prefer?: "auto" | "blob" | "file" | "opfs";
  tempDirectory?: string;
};

type LoggingSettings = {
  level?: LogLevel;
  sink?: LogSink;
};

type CommonSettings = {
  alphaToolsEnabled?: boolean;
  byteUnits?: ByteUnitSystem;
  defaultCompression?: DefaultCompression;
  emulatorSaveStorageEnabled?: boolean;
  keepTestedRomsEnabled?: boolean;
  input?: InputSettings;
  logging?: LoggingSettings;
  weavePackage?: WeavePackage;
  bundlePackage?: WeavePackage;
  storage?: StorageSettings;
  workers?: WorkerSettings;
};

type InputSettings = {
  containerInputsEnabled?: boolean;
};

type PatchValidationSettings = {
  requireInputChecksumMatch?: boolean;
};

type PatchTransformSettings = {
  addHeader?: boolean;
  fixChecksum?: boolean;
  appendOutputSuffix?: boolean;
  removeHeader?: boolean;
};

type CompressionSettings = {
  chdCreateCdCodecs?: string;
  chdCreateDvdCodecs?: string;
  chdOutputMode?: "auto" | "cd" | "dvd" | string;
  format?: "auto" | CompressionFormat;
  profile?: CompressionProfile;
  rvzBlockSize?: StringNumber;
  rvzCodec?: string;
  rvzCompressionLevel?: StringNumber;
  sevenZipCodec?: SevenZipCodec;
  sevenZipLevel?: StringNumber;
  z3dsCompressionLevel?: StringNumber | "default";
  zipCodec?: ZipCodec;
  zipLevel?: StringNumber;
};

type OutputSettings = {
  container?: Omit<CompressionSettings, "format">;
  compression?: "auto" | CompressionFormat;
  extension?: string;
  /** ROM copier-header handling on the patched output: auto (re-add emulator-required
   * headers, drop junk copier headers), keep, or strip (headerless output). */
  header?: "auto" | "keep" | "strip";
  /** Save a disc's BIN as one file per track (`true`) or one file (`false`); unset keeps the input's layout. */
  splitBin?: boolean;
  weavePackage?: WeavePackage;
  bundlePackage?: WeavePackage;
  /**
   * Name the output after the ROM's identified title instead of its file name.
   * Absent means on - a confident title is a better name than `rom_final_v2`.
   */
  identifiedName?: boolean;
  outputName?: string;
  suffix?: boolean;
};

type ApplySettings = CommonSettings & {
  compatibility?: PatchTransformSettings;
  output?: OutputSettings;
  validation?: PatchValidationSettings;
};

type CreateSettings = CommonSettings & {
  format?: PatchFormat;
  output?: Pick<OutputSettings, "container" | "compression" | "identifiedName" | "outputName">;
  patch?: {
    metadata?: Record<string, unknown>;
  };
};

export type {
  ApplySettings,
  ByteUnitSystem,
  CommonSettings,
  CompressionFormat,
  CreateSettings,
  PatchFormat,
  PostApplyActionBehavior,
  WorkerSettings,
};
