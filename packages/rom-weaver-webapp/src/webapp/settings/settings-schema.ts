import {
  migrateLegacyPostApplyBehavior,
  normalizePostApplyDownloadBehavior,
  normalizePostApplyTestBehavior,
} from "../../lib/apply/post-apply-behavior.ts";
import { getCompressionCodecLevelMax, getCompressionCodecLevelMin } from "../../lib/compression/codec-fields.ts";
import { isReplaceChar } from "../../lib/file-name-rule.ts";
import { createLogger } from "../../lib/logging.ts";
import {
  getChdCodecsForMode,
  normalizeBrowserThreadCount,
  normalizeCodecList,
  normalizeCodecListWithFallback,
  normalizeCompressionProfile,
  parseIntegerInRange,
  parseRvzBlockSize,
} from "./settings-compression.ts";
import { type HostSettingsSource, type HostSettingsStorage, readHostSettingsSource } from "./host-settings.ts";
import type {
  SettingsDraft,
  SettingsDraftState,
  SettingsFieldKey,
  SettingsState,
  SettingsValidation,
  StorageLike,
} from "./settings-metadata.ts";
import {
  getBuiltInDefaultSettings,
  getDefaultSettings,
  getDefaultThreads,
  getSettingsChoiceValues,
  getSettingsFieldId,
  getSettingsFieldMax,
  getSettingsFieldMin,
  getSettingsFieldValidationLabel,
  isSettingsFieldDisabled,
  LOCAL_STORAGE_SETTINGS_ID,
  normalizeChoiceSetting,
  SETTINGS_FIELD_ORDER,
  setHostDefaultSettings,
} from "./settings-metadata.ts";

const logger = createLogger("settings");

const SETTINGS_STORAGE_VERSION = 10;
// Accept older settings payloads and save them in the current format on the next write.
// New schema versions MUST preserve compatible fields through defaults or migrate them before reading.
const COMPATIBLE_PRIOR_STORAGE_VERSIONS = new Set<number>([5, 6, 7, 8, 9]);

type GroupedStoredSettings = {
  apply?: {
    compression?: Record<string, unknown>;
    output?: Record<string, unknown>;
    patch?: Record<string, unknown>;
    validation?: Record<string, unknown>;
  };
  common?: Record<string, unknown>;
  create?: {
    compression?: Record<string, unknown>;
    output?: Record<string, unknown>;
  };
  storage?: Record<string, unknown>;
  version?: number;
};

type CodecListOptions = NonNullable<Parameters<typeof normalizeCodecList>[1]>;

type StoredSchema<T> = (value: unknown) => value is T;

const storedStringSchema: StoredSchema<string> = (value): value is string => typeof value === "string";
const storedBooleanSchema: StoredSchema<boolean> = (value): value is boolean => typeof value === "boolean";
const storedStringOrNumberSchema: StoredSchema<string | number> = (value): value is string | number =>
  typeof value === "string" || typeof value === "number";
const isCodecSettingValue = (value: unknown): value is string | string[] | number | null | undefined =>
  typeof value === "string" ||
  typeof value === "number" ||
  value === null ||
  value === undefined ||
  (Array.isArray(value) && value.every((item) => typeof item === "string"));
const BOOLEAN_SETTINGS_FIELDS = [
  "alphaToolsEnabled",
  "detailedViewEnabled",
  "onboardingEnabled",
  "supportPromptEnabled",
  "offlineCopyEnabled",
  "emulatorSaveStorageEnabled",
  "keepTestedRomsEnabled",
  "fixChecksum",
  "identifiedOutputName",
  "keepFileNames",
  "verifyBootAfterApply",
] as const satisfies readonly SettingsFieldKey[];
const ALWAYS_VALIDATE_CHOICE_FIELDS = [
  "defaultCompression",
  "accent",
  "language",
  "byteUnits",
  "logLevel",
  "weavePackage",
  "postApplyDownloadBehavior",
  "postApplyTestBehavior",
  "compressionProfile",
] as const satisfies readonly SettingsFieldKey[];
const CHD_CODEC_FIELDS = ["chdCreateCdCodecs", "chdCreateDvdCodecs"] as const satisfies readonly SettingsFieldKey[];
const SINGLE_CODEC_FIELDS = ["rvzCodec", "sevenZipCodec", "zipCodec"] as const satisfies readonly SettingsFieldKey[];
const FORMAT_CODEC_FIELDS = [
  ...SINGLE_CODEC_FIELDS,
  ...CHD_CODEC_FIELDS,
] as const satisfies readonly SettingsFieldKey[];
const isSingleCodecField = (fieldKey: SettingsFieldKey): boolean =>
  (SINGLE_CODEC_FIELDS as readonly SettingsFieldKey[]).includes(fieldKey);

const readStoredField = <T>(schema: StoredSchema<T>, value: unknown): T | undefined =>
  schema(value) ? value : undefined;

const normalizeStoredWeavePackage = (value: string, fallback: string): string => {
  const normalized = value.trim().toLowerCase();
  if (normalized === "patches" || normalized === "rom") return normalized;
  const contents = normalized.split(":")[1];
  return contents === "patches" || contents === "rom" ? contents : fallback;
};

const copyObject = <T extends Record<string, unknown>>(source: T): T => Object.assign({}, source);

const getFieldChoiceValues = (fieldKey: SettingsFieldKey): readonly string[] => getSettingsChoiceValues(fieldKey);

const getNumericFieldRange = (
  fieldKey: SettingsFieldKey,
  settings: SettingsState,
): {
  min: number;
  max: number;
} => {
  const min = getSettingsFieldMin(fieldKey, settings);
  const max = getSettingsFieldMax(fieldKey, settings);
  if (typeof min !== "number" || typeof max !== "number")
    throw new Error(`Settings field ${fieldKey} is missing numeric bounds`);
  return { max, min };
};

const getFieldValidationMessage = (fieldKey: SettingsFieldKey, message: string) =>
  `${getSettingsFieldValidationLabel(fieldKey)} ${message}`;

const normalizeChoiceField = <K extends SettingsFieldKey>(
  fieldKey: K,
  value: unknown,
  fallback: SettingsState[K],
): SettingsState[K] =>
  normalizeChoiceSetting(value, getFieldChoiceValues(fieldKey), String(fallback)) as SettingsState[K];

const formatLevelRange = (min: number, max: number): string => `${min}..${max}`;

const getCodecLevelMax = (fieldKey: SettingsFieldKey, codec: string): number | null => {
  return getCompressionCodecLevelMax(fieldKey, codec);
};

const getCodecLevelMin = (fieldKey: SettingsFieldKey, codec: string): number | null => {
  return getCompressionCodecLevelMin(fieldKey, codec);
};

const getCodecValidationMessage = (fieldKey: SettingsFieldKey, validCodecs: readonly string[]): string => {
  const levelHints = validCodecs.map((codec) => {
    const maxLevel = getCodecLevelMax(fieldKey, codec);
    const minLevel = getCodecLevelMin(fieldKey, codec) ?? 0;
    return maxLevel === null ? codec : `${codec}[:${formatLevelRange(minLevel, maxLevel)}]`;
  });
  return `valid values: ${validCodecs.join(", ")}. Optional levels: ${levelHints.join(", ")}.`;
};

const createCodecListOptions = (
  fieldKey: SettingsFieldKey,
  allowLevels = false,
  validCodecs = getFieldChoiceValues(fieldKey),
): CodecListOptions => ({
  allowLevels,
  isValidCodec: (codec) => validCodecs.indexOf(codec) !== -1,
  isValidLevel: (codec, level) => {
    const maxLevel = getCodecLevelMax(fieldKey, codec);
    const minLevel = getCodecLevelMin(fieldKey, codec) ?? 0;
    return maxLevel !== null && level >= minLevel && level <= maxLevel;
  },
});

const normalizeValidatedCodecSetting = (
  fieldKey: SettingsFieldKey,
  value: string | string[] | number | null | undefined,
  allowLevels = false,
  validCodecs = getFieldChoiceValues(fieldKey),
): string => {
  const normalized = normalizeCodecList(value, createCodecListOptions(fieldKey, allowLevels, validCodecs));
  if (isSingleCodecField(fieldKey) && normalized.split(",").filter(Boolean).length > 1) {
    throw new Error(`Expected one codec for ${fieldKey}`);
  }
  return normalized;
};

const normalizeCodecSetting = (
  fieldKey: SettingsFieldKey,
  value: string | string[] | number | null | undefined,
  fallback: string,
  allowLevels = false,
): string => {
  try {
    const normalized = normalizeValidatedCodecSetting(fieldKey, value, allowLevels);
    return normalized || fallback;
  } catch {
    return fallback;
  }
};

const normalizeStoredCodecSetting = (
  fieldKey: SettingsFieldKey,
  value: string | string[] | number | null | undefined,
  fallback: string,
  allowLevels = false,
): string => {
  if (isSingleCodecField(fieldKey)) return normalizeCodecSetting(fieldKey, value, fallback, allowLevels);
  return normalizeCodecListWithFallback(value, fallback, createCodecListOptions(fieldKey, allowLevels));
};

const normalizePositiveIntegerField = (
  fieldKey: SettingsFieldKey,
  value: unknown,
  fallback: number,
  settings: SettingsState,
): number => {
  const { max, min } = getNumericFieldRange(fieldKey, settings);
  const parsed = parseInt(String(value), 10);
  if (!Number.isFinite(parsed) || parsed < min) return fallback;
  return Math.min(max, parsed);
};

const normalizeStoredThreads = (
  value: string | number | null | undefined,
  fallback = getDefaultThreads(),
): SettingsState["threads"] => {
  if (typeof value === "string" && value.trim().toLowerCase() === "auto") return "auto";
  return normalizeBrowserThreadCount(value, undefined, fallback);
};

const resolveThreadsNumericFallback = (value: SettingsState["threads"]): number =>
  typeof value === "number" && Number.isFinite(value) ? Math.floor(value) : getDefaultThreads();

const assignSetting = <K extends SettingsFieldKey>(settings: SettingsState, fieldKey: K, value: SettingsState[K]) => {
  settings[fieldKey] = value;
};

const isValidationFieldEnabled = (fieldKey: SettingsFieldKey, settings: SettingsState): boolean =>
  !isSettingsFieldDisabled(fieldKey, settings as SettingsDraftState);

const applyBooleanFields = (
  rawDraft: SettingsDraft,
  settings: SettingsState,
  fieldKeys: readonly (typeof BOOLEAN_SETTINGS_FIELDS)[number][],
) => {
  for (const fieldKey of fieldKeys)
    assignSetting(settings, fieldKey, !!readStoredField(storedBooleanSchema, rawDraft[fieldKey]));
};

const validateMetadataChoiceField = <K extends SettingsFieldKey>(
  fieldKey: K,
  rawDraft: SettingsDraft,
  validation: SettingsValidation,
): SettingsState[K] => validateChoiceSetting(fieldKey, rawDraft[fieldKey], validation);

const validateConditionalCodecField = (
  fieldKey: SettingsFieldKey,
  rawDraft: SettingsDraft,
  validation: SettingsValidation,
  settings: SettingsState,
): string =>
  isValidationFieldEnabled(fieldKey, validation.settings)
    ? validateCodecList(fieldKey, rawDraft[fieldKey] as string | string[] | number | null | undefined, validation, true)
    : normalizeCodecSetting(
        fieldKey,
        rawDraft[fieldKey] as string | string[] | number | null | undefined,
        settings[fieldKey] as string,
        true,
      );

const isReplaceCharSetting = (value: string): boolean => value === "" || isReplaceChar(value);

const validateReplaceChar = (rawDraft: SettingsDraft, validation: SettingsValidation): string => {
  const value = String(rawDraft.fileNameReplaceChar ?? "");
  if (isReplaceCharSetting(value)) return value;
  validation.messages.push(
    getFieldValidationMessage("fileNameReplaceChar", 'must be one character other than < > : " / \\ | ? or *.'),
  );
  validation.invalidFields.push(getSettingsFieldId("fileNameReplaceChar"));
  return "";
};

const validateRvzBlockSize = (
  rawDraft: SettingsDraft,
  validation: SettingsValidation,
  settings: SettingsState,
): number => {
  if (!isValidationFieldEnabled("rvzBlockSize", validation.settings))
    return normalizePositiveIntegerField("rvzBlockSize", rawDraft.rvzBlockSize, settings.rvzBlockSize, settings);
  try {
    const size = parseRvzBlockSize(rawDraft.rvzBlockSize as string | number | null | undefined);
    if (size === null) throw new Error("RVZ block size is required.");
    return size;
  } catch (cause) {
    validation.messages.push(cause instanceof Error ? cause.message : "Invalid RVZ block size.");
    validation.invalidFields.push(getSettingsFieldId("rvzBlockSize"));
    return settings.rvzBlockSize;
  }
};

const validateChoiceSetting = <K extends SettingsFieldKey>(
  fieldKey: K,
  value: unknown,
  validation: SettingsValidation,
): SettingsState[K] => {
  const validValues = getFieldChoiceValues(fieldKey);
  const normalized = typeof value === "string" ? value.toLowerCase() : String(value);
  if (!validValues.includes(normalized)) {
    validation.messages.push(getFieldValidationMessage(fieldKey, `valid values: ${validValues.join(", ")}.`));
    validation.invalidFields.push(getSettingsFieldId(fieldKey));
    return String(validValues[0] || "") as SettingsState[K];
  }
  return normalized as SettingsState[K];
};

const validateCodecList = (
  fieldKey: SettingsFieldKey,
  value: string | string[] | number | null | undefined,
  validation: SettingsValidation,
  allowLevels = false,
): string => {
  const validCodecs = getFieldChoiceValues(fieldKey);
  try {
    if (!isCodecSettingValue(value)) throw new TypeError("Invalid codec setting");
    return normalizeValidatedCodecSetting(fieldKey, value, allowLevels, validCodecs);
  } catch {
    validation.messages.push(getFieldValidationMessage(fieldKey, getCodecValidationMessage(fieldKey, validCodecs)));
    validation.invalidFields.push(getSettingsFieldId(fieldKey));
    const raw = String(value || "").trim();
    if (!raw) return "";
    return raw;
  }
};

const normalizeThreadsSetting = (
  value: string | number | null | undefined,
  validation: SettingsValidation,
  settings: SettingsState = validation.settings,
): SettingsState["threads"] => {
  const parsedValue = readStoredField(storedStringOrNumberSchema, value);
  const normalizedRaw = String(parsedValue === undefined ? (value ?? "") : parsedValue)
    .trim()
    .toLowerCase();
  if (normalizedRaw === "auto") return "auto";
  const { max, min } = getNumericFieldRange("threads", settings);
  try {
    const parsed = parseIntegerInRange(parsedValue === undefined ? value : parsedValue, {
      failureMessage: getFieldValidationMessage("threads", `valid values: auto, ${min}-${max}.`),
      max,
      min,
      requireExactString: true,
    }) as number;
    return normalizeStoredThreads(parsed, resolveThreadsNumericFallback(settings.threads));
  } catch {
    validation.messages.push(getFieldValidationMessage("threads", `valid values: auto, ${min}-${max}.`));
    validation.invalidFields.push(getSettingsFieldId("threads"));
    return settings.threads;
  }
};

const materializeChdCodecSettings = (source?: SettingsState | null): SettingsState => {
  const settings = copyObject(source || getDefaultSettings()) as SettingsState;
  settings.chdCreateCdCodecs = getChdCodecsForMode("cd", {
    chdCreateCdCodecs: settings.chdCreateCdCodecs,
    chdCreateDvdCodecs: settings.chdCreateDvdCodecs,
    compressionProfile: settings.compressionProfile,
  });
  settings.chdCreateDvdCodecs = getChdCodecsForMode("dvd", {
    chdCreateCdCodecs: settings.chdCreateCdCodecs,
    chdCreateDvdCodecs: settings.chdCreateDvdCodecs,
    compressionProfile: settings.compressionProfile,
  });
  return settings;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

const resetStoredSettings = (storageObject: StorageLike, reason: string) => {
  logger.warn("Resetting stored settings", { reason });
  storageObject?.removeItem?.(LOCAL_STORAGE_SETTINGS_ID);
};

const readGroupedStoredSettings = (source: Record<string, unknown>): Record<string, unknown> => {
  const grouped = source as GroupedStoredSettings;
  const applySettings = isRecord(grouped.apply) ? grouped.apply : {};
  const createSettings = isRecord(grouped.create) ? grouped.create : {};
  const commonSettings = isRecord(grouped.common) ? grouped.common : {};
  const storageSettings = isRecord(grouped.storage) ? grouped.storage : {};
  const applyCompression = isRecord(applySettings.compression) ? applySettings.compression : {};
  const createCompression = isRecord(createSettings.compression) ? createSettings.compression : {};
  const compression = Object.fromEntries(
    [...Object.entries(createCompression), ...Object.entries(applyCompression)].filter(
      ([, value]) => value !== undefined,
    ),
  );
  const patch = isRecord(applySettings.patch) ? applySettings.patch : {};
  const validation = isRecord(applySettings.validation) ? applySettings.validation : {};
  const applyOutput = isRecord(applySettings.output) ? applySettings.output : undefined;
  const createOutput = isRecord(createSettings.output) ? createSettings.output : undefined;
  return {
    alphaToolsEnabled: commonSettings.alphaToolsEnabled,
    detailedViewEnabled: commonSettings.detailedViewEnabled,
    legacyApplyPlayButtonEnabled: commonSettings.applyPlayButtonEnabled,
    emulatorSaveStorageEnabled: commonSettings.emulatorSaveStorageEnabled,
    keepTestedRomsEnabled: commonSettings.keepTestedRomsEnabled,
    onboardingEnabled: commonSettings.onboardingEnabled,
    supportPromptEnabled: commonSettings.supportPromptEnabled,
    offlineCopyEnabled: commonSettings.offlineCopyEnabled,
    accent: commonSettings.accent,
    byteUnits: commonSettings.byteUnits,
    weavePackage: applyOutput?.weavePackage ?? applyOutput?.bundlePackage,
    legacyPostApplyRomBehavior: applyOutput?.postApplyRomBehavior,
    postApplyDownloadBehavior: applyOutput?.postApplyDownloadBehavior,
    postApplyTestBehavior: applyOutput?.postApplyTestBehavior,
    verifyBootAfterApply: applyOutput?.verifyBootAfterApply,
    chdCreateCdCodecs: compression.chdCreateCdCodecs,
    chdCreateDvdCodecs: compression.chdCreateDvdCodecs,
    compressionProfile: compression.profile,
    defaultCompression: commonSettings.defaultCompression,
    fixChecksum: patch.fixChecksum,
    identifiedOutputName: applyOutput ? applyOutput.identifiedName : createOutput?.identifiedName,
    keepFileNames: commonSettings.keepFileNames,
    fileNameReplaceChar: commonSettings.fileNameReplaceChar,
    language: commonSettings.language,
    logLevel: commonSettings.logLevel,
    requireInputChecksumMatch: validation.requireInputChecksumMatch,
    rvzBlockSize: compression.rvzBlockSize,
    rvzCodec: compression.rvzCodec,
    sevenZipCodec: compression.sevenZipCodec,
    threads: compression.threads ?? compression.workerThreads,
    zipCodec: compression.zipCodec,
    ...storageSettings,
  };
};

const restoreStoredCommonChoices = (settings: SettingsState, loadedSettings: Record<string, unknown>) => {
  const accent = readStoredField(storedStringSchema, loadedSettings.accent);
  if (accent !== undefined) settings.accent = normalizeChoiceField("accent", accent, settings.accent);

  const language = readStoredField(storedStringSchema, loadedSettings.language);
  if (language !== undefined) settings.language = normalizeChoiceField("language", language, settings.language);

  const byteUnits = readStoredField(storedStringSchema, loadedSettings.byteUnits);
  if (byteUnits !== undefined) settings.byteUnits = normalizeChoiceField("byteUnits", byteUnits, settings.byteUnits);

  const logLevel = readStoredField(storedStringSchema, loadedSettings.logLevel);
  if (logLevel !== undefined) settings.logLevel = normalizeChoiceField("logLevel", logLevel, settings.logLevel);

  const weavePackage = readStoredField(storedStringSchema, loadedSettings.weavePackage ?? loadedSettings.bundlePackage);
  if (weavePackage !== undefined) {
    settings.weavePackage = normalizeChoiceField(
      "weavePackage",
      normalizeStoredWeavePackage(weavePackage, settings.weavePackage),
      settings.weavePackage,
    );
  }
};

const restoreStoredPostApplyBehavior = (
  settings: SettingsState,
  loadedSettings: Record<string, unknown>,
  version: unknown,
) => {
  const postApplyDownloadBehavior = readStoredField(storedStringSchema, loadedSettings.postApplyDownloadBehavior);
  const postApplyTestBehavior = readStoredField(storedStringSchema, loadedSettings.postApplyTestBehavior);
  const legacyPostApplyRomBehavior = readStoredField(storedStringSchema, loadedSettings.legacyPostApplyRomBehavior);
  const legacyApplyPlayButtonEnabled = readStoredField(
    storedBooleanSchema,
    loadedSettings.legacyApplyPlayButtonEnabled,
  );
  if (version === 5 || version === 6 || version === 7) {
    const migrated = migrateLegacyPostApplyBehavior(legacyPostApplyRomBehavior, legacyApplyPlayButtonEnabled !== false);
    settings.postApplyDownloadBehavior = migrated.postApplyDownloadBehavior;
    settings.postApplyTestBehavior = migrated.postApplyTestBehavior;
  } else if (version === 8) {
    settings.postApplyDownloadBehavior = normalizePostApplyDownloadBehavior(postApplyDownloadBehavior);
    settings.postApplyTestBehavior = normalizePostApplyTestBehavior(postApplyTestBehavior);
  } else {
    if (postApplyDownloadBehavior !== undefined) {
      settings.postApplyDownloadBehavior = normalizeChoiceField(
        "postApplyDownloadBehavior",
        postApplyDownloadBehavior,
        settings.postApplyDownloadBehavior,
      );
    }
    if (postApplyTestBehavior !== undefined) {
      settings.postApplyTestBehavior = normalizeChoiceField(
        "postApplyTestBehavior",
        postApplyTestBehavior,
        settings.postApplyTestBehavior,
      );
    }
  }
};

const restoreStoredApplySettings = (settings: SettingsState, loadedSettings: Record<string, unknown>) => {
  const alphaToolsEnabled = readStoredField(storedBooleanSchema, loadedSettings.alphaToolsEnabled);
  if (alphaToolsEnabled !== undefined) settings.alphaToolsEnabled = alphaToolsEnabled;

  const detailedViewEnabled = readStoredField(storedBooleanSchema, loadedSettings.detailedViewEnabled);
  if (detailedViewEnabled !== undefined) settings.detailedViewEnabled = detailedViewEnabled;

  const verifyBootAfterApply = readStoredField(storedBooleanSchema, loadedSettings.verifyBootAfterApply);
  if (verifyBootAfterApply !== undefined) settings.verifyBootAfterApply = verifyBootAfterApply;

  const identifiedOutputName = readStoredField(storedBooleanSchema, loadedSettings.identifiedOutputName);
  if (identifiedOutputName !== undefined) settings.identifiedOutputName = identifiedOutputName;

  const keepFileNames = readStoredField(storedBooleanSchema, loadedSettings.keepFileNames);
  if (keepFileNames !== undefined) settings.keepFileNames = keepFileNames;
  const fileNameReplaceChar = readStoredField(storedStringSchema, loadedSettings.fileNameReplaceChar);
  if (fileNameReplaceChar !== undefined && isReplaceCharSetting(fileNameReplaceChar))
    settings.fileNameReplaceChar = fileNameReplaceChar;

  const onboardingEnabled = readStoredField(storedBooleanSchema, loadedSettings.onboardingEnabled);
  if (onboardingEnabled !== undefined) settings.onboardingEnabled = onboardingEnabled;

  const supportPromptEnabled = readStoredField(storedBooleanSchema, loadedSettings.supportPromptEnabled);
  if (supportPromptEnabled !== undefined) settings.supportPromptEnabled = supportPromptEnabled;

  const offlineCopyEnabled = readStoredField(storedBooleanSchema, loadedSettings.offlineCopyEnabled);
  if (offlineCopyEnabled !== undefined) settings.offlineCopyEnabled = offlineCopyEnabled;

  const emulatorSaveStorageEnabled = readStoredField(storedBooleanSchema, loadedSettings.emulatorSaveStorageEnabled);
  if (emulatorSaveStorageEnabled !== undefined) settings.emulatorSaveStorageEnabled = emulatorSaveStorageEnabled;
  const keepTestedRomsEnabled = readStoredField(storedBooleanSchema, loadedSettings.keepTestedRomsEnabled);
  if (keepTestedRomsEnabled !== undefined) settings.keepTestedRomsEnabled = keepTestedRomsEnabled;
  const defaultCompression = readStoredField(storedStringSchema, loadedSettings.defaultCompression);
  if (defaultCompression !== undefined) {
    settings.defaultCompression = normalizeChoiceField(
      "defaultCompression",
      defaultCompression,
      settings.defaultCompression,
    );
  }

  const fixChecksum = readStoredField(storedBooleanSchema, loadedSettings.fixChecksum);
  if (fixChecksum !== undefined) settings.fixChecksum = fixChecksum;

  const requireInputChecksumMatch = readStoredField(storedBooleanSchema, loadedSettings.requireInputChecksumMatch);
  if (requireInputChecksumMatch !== undefined) settings.requireInputChecksumMatch = requireInputChecksumMatch;
};

const restoreStoredCompressionSettings = (settings: SettingsState, loadedSettings: Record<string, unknown>) => {
  const compressionProfile = readStoredField(storedStringSchema, loadedSettings.compressionProfile);
  if (compressionProfile !== undefined)
    settings.compressionProfile = normalizeCompressionProfile(compressionProfile, settings.compressionProfile);

  const chdCreateCdCodecs = readStoredField(storedStringSchema, loadedSettings.chdCreateCdCodecs);
  if (chdCreateCdCodecs !== undefined)
    settings.chdCreateCdCodecs = normalizeStoredCodecSetting(
      "chdCreateCdCodecs",
      chdCreateCdCodecs,
      settings.chdCreateCdCodecs,
      true,
    );

  const chdCreateDvdCodecs = readStoredField(storedStringSchema, loadedSettings.chdCreateDvdCodecs);
  if (chdCreateDvdCodecs !== undefined)
    settings.chdCreateDvdCodecs = normalizeStoredCodecSetting(
      "chdCreateDvdCodecs",
      chdCreateDvdCodecs,
      settings.chdCreateDvdCodecs,
      true,
    );

  const rvzCodec = readStoredField(storedStringSchema, loadedSettings.rvzCodec);
  if (rvzCodec !== undefined)
    settings.rvzCodec = normalizeStoredCodecSetting("rvzCodec", rvzCodec, settings.rvzCodec, true);

  const rvzBlockSize = readStoredField(storedStringOrNumberSchema, loadedSettings.rvzBlockSize);
  if (rvzBlockSize !== undefined)
    settings.rvzBlockSize = normalizePositiveIntegerField(
      "rvzBlockSize",
      rvzBlockSize,
      settings.rvzBlockSize,
      settings,
    );

  const sevenZipCodec = readStoredField(storedStringSchema, loadedSettings.sevenZipCodec);
  if (sevenZipCodec !== undefined)
    settings.sevenZipCodec = normalizeStoredCodecSetting("sevenZipCodec", sevenZipCodec, settings.sevenZipCodec, true);

  const zipCodec = readStoredField(storedStringSchema, loadedSettings.zipCodec);
  if (zipCodec !== undefined)
    settings.zipCodec = normalizeStoredCodecSetting("zipCodec", zipCodec, settings.zipCodec, true);

  const threads = readStoredField(storedStringOrNumberSchema, loadedSettings.threads);
  if (threads !== undefined)
    settings.threads = normalizeStoredThreads(threads, resolveThreadsNumericFallback(settings.threads));
};

/** The saved settings over `defaults`, which are the server-seeded defaults unless a caller passes others. */
const loadSettings = (storage?: StorageLike, defaults?: SettingsState): SettingsState => {
  const settings = defaults ? copyObject(defaults) : getDefaultSettings();
  const storageObject =
    storage === undefined
      ? (() => {
          if (typeof localStorage === "undefined") {
            return null;
          }
          return localStorage;
        })()
      : storage;
  if (!storageObject || typeof storageObject.getItem !== "function") return settings;
  const rawValue = storageObject.getItem(LOCAL_STORAGE_SETTINGS_ID);
  if (!rawValue) return settings;

  try {
    const parsedSettings = JSON.parse(rawValue) as Record<string, unknown> | null;
    if (!isRecord(parsedSettings)) {
      resetStoredSettings(storageObject, "settings payload is not an object");
      return settings;
    }
    if (
      parsedSettings.version !== SETTINGS_STORAGE_VERSION &&
      !COMPATIBLE_PRIOR_STORAGE_VERSIONS.has(parsedSettings.version as number)
    ) {
      resetStoredSettings(storageObject, `expected version ${SETTINGS_STORAGE_VERSION}`);
      return settings;
    }
    if (!(isRecord(parsedSettings.common) || isRecord(parsedSettings.apply) || isRecord(parsedSettings.create))) {
      resetStoredSettings(storageObject, "settings payload is not grouped");
      return settings;
    }
    const loadedSettings = readGroupedStoredSettings(parsedSettings);

    restoreStoredCommonChoices(settings, loadedSettings);
    restoreStoredPostApplyBehavior(settings, loadedSettings, parsedSettings.version);
    restoreStoredApplySettings(settings, loadedSettings);
    restoreStoredCompressionSettings(settings, loadedSettings);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    resetStoredSettings(storageObject, message);
  }

  return settings;
};

const HOST_BOOLEAN_FIELDS = new Set<SettingsFieldKey>([...BOOLEAN_SETTINGS_FIELDS, "requireInputChecksumMatch"]);

// The container passes every value through as text, so "true" and "false" spell the booleans.
const coerceHostSettingValue = (fieldKey: SettingsFieldKey, value: unknown): unknown => {
  if (!HOST_BOOLEAN_FIELDS.has(fieldKey) || typeof value !== "string") return value;
  const normalized = value.trim().toLowerCase();
  if (normalized === "true") return true;
  if (normalized === "false") return false;
  return value;
};

const isSettingsFieldKey = (key: string): key is SettingsFieldKey =>
  (SETTINGS_FIELD_ORDER as readonly string[]).includes(key);

const formatHostSettingValue = (value: unknown): string =>
  typeof value === "string" ? value.trim().toLowerCase() : String(value);

/**
 * Validates the defaults a server seeds, with the same rules as saved settings. A field
 * the server leaves out, or sets to a value those rules reject, keeps its built-in default.
 */
const resolveHostDefaultSettings = (
  source: HostSettingsSource,
): { ignored: string[]; settings: Partial<SettingsState> } => {
  const builtIn = getBuiltInDefaultSettings();
  const resolved = getBuiltInDefaultSettings();
  const provided: Record<string, unknown> = {};
  const ignored: string[] = [];
  for (const [key, value] of Object.entries(source)) {
    if (!isSettingsFieldKey(key)) {
      ignored.push(key);
      continue;
    }
    provided[key] = coerceHostSettingValue(key, value);
  }
  const restoreProvided = (target: SettingsState, values: Record<string, unknown>) => {
    restoreStoredCommonChoices(target, values);
    restoreStoredPostApplyBehavior(target, values, SETTINGS_STORAGE_VERSION);
    restoreStoredApplySettings(target, values);
    restoreStoredCompressionSettings(target, values);
  };
  // Some normalizers throw, and this runs while the page boots, so one bad value must not take the rest with it.
  for (const [key, value] of Object.entries(provided)) {
    try {
      restoreProvided(copyObject(builtIn), { [key]: value });
    } catch {
      delete provided[key];
      ignored.push(key);
    }
  }
  restoreProvided(resolved, provided);
  // Saved settings only clamp the block size.
  // The dialog requires a power of two, and so does a server default.
  if ("rvzBlockSize" in provided) {
    try {
      if (parseRvzBlockSize(provided.rvzBlockSize as string | number | null | undefined) === null)
        throw new Error("RVZ block size is required.");
    } catch {
      delete provided.rvzBlockSize;
      ignored.push("rvzBlockSize");
    }
  }
  const settings: Partial<SettingsState> = {};
  for (const key of Object.keys(provided) as SettingsFieldKey[]) {
    const value = resolved[key];
    // A rejected value falls back to the built-in default; a value that spells the default is kept.
    if (value === builtIn[key] && formatHostSettingValue(provided[key]) !== formatHostSettingValue(builtIn[key])) {
      ignored.push(key);
      continue;
    }
    (settings as Record<string, unknown>)[key] = value;
  }
  return { ignored, settings };
};

/** Reads the server's seeded defaults and makes them the defaults every later settings read starts from. */
const applyHostDefaultSettings = (storage?: HostSettingsStorage, global?: unknown): Partial<SettingsState> => {
  const { ignored, settings } = resolveHostDefaultSettings(readHostSettingsSource(storage, global));
  if (ignored.length) logger.warn("Ignoring server defaults that are unknown or invalid", { fields: ignored });
  if (Object.keys(settings).length) logger.info("Using server defaults", { fields: Object.keys(settings) });
  setHostDefaultSettings(settings);
  return settings;
};

const COMMON_STORED_FIELDS: ReadonlySet<SettingsFieldKey> = new Set<SettingsFieldKey>([
  "defaultCompression",
  "accent",
  "alphaToolsEnabled",
  "detailedViewEnabled",
  "emulatorSaveStorageEnabled",
  "keepTestedRomsEnabled",
  "onboardingEnabled",
  "supportPromptEnabled",
  "offlineCopyEnabled",
  "keepFileNames",
  "fileNameReplaceChar",
  "language",
  "byteUnits",
  "logLevel",
]);

const hasStoredSettings = (stored: GroupedStoredSettings): boolean =>
  [
    stored.common,
    stored.apply?.compression,
    stored.apply?.output,
    stored.apply?.patch,
    stored.apply?.validation,
    stored.create?.compression,
    stored.storage,
  ].some((group) => Object.keys(group || {}).length > 0);

const serializeSettingsForStorage = (source?: SettingsState | null): string | null => {
  const settings = source || getDefaultSettings();
  const defaultSettings = getDefaultSettings();
  const canonicalSettings = materializeChdCodecSettings(settings);
  const canonicalDefaults = materializeChdCodecSettings({
    ...defaultSettings,
    compressionProfile: settings.compressionProfile,
  });
  const storedSettings: GroupedStoredSettings = {
    apply: {},
    common: {},
    create: {},
    storage: {},
    version: SETTINGS_STORAGE_VERSION,
  };
  const storeSetting = <K extends SettingsFieldKey>(fieldKey: K, value: SettingsState[K]) => {
    if (COMMON_STORED_FIELDS.has(fieldKey)) {
      (storedSettings.common as Record<string, unknown>)[fieldKey] = value;
      return;
    }
    if (fieldKey === "fixChecksum") {
      storedSettings.apply = {
        ...storedSettings.apply,
        patch: { ...storedSettings.apply?.patch, fixChecksum: value },
      };
      return;
    }
    if (fieldKey === "requireInputChecksumMatch") {
      storedSettings.apply = {
        ...storedSettings.apply,
        validation: { ...storedSettings.apply?.validation, [fieldKey]: value },
      };
      return;
    }
    if (fieldKey === "identifiedOutputName") {
      // Every workflow reads it (trim consumes the create group), so store it in both.
      storedSettings.apply = {
        ...storedSettings.apply,
        output: { ...storedSettings.apply?.output, identifiedName: value },
      };
      storedSettings.create = {
        ...storedSettings.create,
        output: { ...storedSettings.create?.output, identifiedName: value },
      };
      return;
    }
    if (
      fieldKey === "weavePackage" ||
      fieldKey === "postApplyDownloadBehavior" ||
      fieldKey === "postApplyTestBehavior" ||
      fieldKey === "verifyBootAfterApply"
    ) {
      storedSettings.apply = {
        ...storedSettings.apply,
        output: { ...storedSettings.apply?.output, [fieldKey]: value },
      };
      return;
    }
    const compressionKey = fieldKey === "compressionProfile" ? "profile" : fieldKey;
    storedSettings.apply = {
      ...storedSettings.apply,
      compression: {
        ...storedSettings.apply?.compression,
        [compressionKey]: value,
      },
    };
    storedSettings.create = {
      ...storedSettings.create,
      compression: {
        ...storedSettings.create?.compression,
        [compressionKey]: value,
      },
    };
  };
  for (const fieldKey of SETTINGS_FIELD_ORDER) {
    if (fieldKey === "chdCreateCdCodecs" || fieldKey === "chdCreateDvdCodecs") {
      if (canonicalSettings[fieldKey] !== canonicalDefaults[fieldKey]) storeSetting(fieldKey, settings[fieldKey]);
      continue;
    }
    if (settings[fieldKey] !== defaultSettings[fieldKey]) storeSetting(fieldKey, settings[fieldKey]);
  }
  return hasStoredSettings(storedSettings) ? JSON.stringify(storedSettings) : null;
};

const validateSettingsDraft = (rawDraft: SettingsDraft, currentSettings?: SettingsState | null): SettingsValidation => {
  const settings = currentSettings || getDefaultSettings();
  const validation: SettingsValidation = {
    invalidFields: [],
    messages: [],
    settings: copyObject(settings) as SettingsState,
  };

  for (const fieldKey of ALWAYS_VALIDATE_CHOICE_FIELDS)
    assignSetting(validation.settings, fieldKey, validateMetadataChoiceField(fieldKey, rawDraft, validation));
  applyBooleanFields(rawDraft, validation.settings, BOOLEAN_SETTINGS_FIELDS);
  validation.settings.requireInputChecksumMatch =
    readStoredField(storedBooleanSchema, rawDraft.requireInputChecksumMatch) !== false;
  validation.settings.emulatorSaveStorageEnabled =
    readStoredField(storedBooleanSchema, rawDraft.emulatorSaveStorageEnabled) !== false;
  for (const fieldKey of FORMAT_CODEC_FIELDS)
    assignSetting(
      validation.settings,
      fieldKey,
      validateConditionalCodecField(fieldKey, rawDraft, validation, settings),
    );
  validation.settings.fileNameReplaceChar = validateReplaceChar(rawDraft, validation);
  validation.settings.rvzBlockSize = validateRvzBlockSize(rawDraft, validation, settings);
  validation.settings.threads = normalizeThreadsSetting(rawDraft.threads, validation);

  return validation;
};

export {
  applyHostDefaultSettings,
  getDefaultSettings,
  loadSettings,
  resolveHostDefaultSettings,
  SETTINGS_STORAGE_VERSION,
  serializeSettingsForStorage,
  validateSettingsDraft,
};
