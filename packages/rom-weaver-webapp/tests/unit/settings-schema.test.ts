import { describe, expect, it } from "vitest";
import { getCompressionCodecLevelMax } from "../../src/lib/compression/codec-fields.ts";
import type { SettingsDraft, StorageLike } from "../../src/webapp/settings/settings-metadata.ts";
import {
  getSettingsFieldId,
  LOCAL_STORAGE_SETTINGS_ID,
  SETTINGS_FIELD_METADATA,
  SETTINGS_FIELD_ORDER,
} from "../../src/webapp/settings/settings-metadata.ts";
import {
  getDefaultSettings,
  loadSettings,
  SETTINGS_STORAGE_VERSION,
  serializeSettingsForStorage,
  validateSettingsDraft,
} from "../../src/webapp/settings/settings-schema.ts";
import { getDefaultCompressionMode } from "../../src/public/react/settings-context.tsx";

// A complete draft built from the real defaults so each invalid-branch test can mutate a
// single field in isolation; the unmodified draft must validate with zero messages.
const validDraft = (overrides: Record<string, unknown> = {}): SettingsDraft =>
  ({ ...getDefaultSettings(), ...overrides }) as SettingsDraft;

type StubStorage = StorageLike & { removedKeys: string[]; setValue: (value: string | null) => void };

const makeStorage = (initial?: string | null): StubStorage => {
  let value = initial ?? null;
  const removedKeys: string[] = [];
  return {
    getItem: () => value,
    removedKeys,
    removeItem: (key: string) => {
      removedKeys.push(key);
      value = null;
    },
    setValue: (next: string | null) => {
      value = next;
    },
  };
};

describe("getDefaultSettings", () => {
  it("returns every field in SETTINGS_FIELD_ORDER with the documented defaults", () => {
    const settings = getDefaultSettings();
    expect(SETTINGS_STORAGE_VERSION).toBe(10);
    expect(Object.keys(settings).sort()).toEqual([...SETTINGS_FIELD_ORDER].sort());
    expect(settings.defaultCompression).toBe("zip/special");
    expect(settings.compressionProfile).toBe("max");
    expect(settings.rvzBlockSize).toBe(131072);
    expect(settings.rvzCodec).toBe("zstd");
    expect(settings.sevenZipCodec).toBe("lzma2");
    expect(settings.zipCodec).toBe("deflate");
    expect(settings.chdCreateCdCodecs).toBe("cdlz,cdzl,cdfl");
    expect(settings.fixChecksum).toBe(false);
    expect(settings.byteUnits).toBe("decimal");
    expect(settings.weavePackage).toBe("patches");
    expect(settings.postApplyDownloadBehavior).toBe("auto-show");
    expect(settings.postApplyTestBehavior).toBe("show");
    expect(settings.requireInputChecksumMatch).toBe(true);
    expect(settings.alphaToolsEnabled).toBe(false);
    expect(settings.detailedViewEnabled).toBe(false);
    expect(settings.offlineCopyEnabled).toBe(true);
    expect(settings.supportPromptEnabled).toBe(true);
    expect(settings.threads).toBe("auto");
  });

  it("places both post-apply settings after the weave output setting", () => {
    const downloadField = SETTINGS_FIELD_METADATA.postApplyDownloadBehavior;
    const testField = SETTINGS_FIELD_METADATA.postApplyTestBehavior;
    expect(downloadField.kind).toBe("select");
    expect(downloadField.options?.map((option) => option.value)).toEqual(["auto-show", "show"]);
    expect(downloadField.options?.map((option) => option.label)).toEqual(["Automatically", "With a button"]);
    expect(testField.kind).toBe("select");
    expect(testField.options?.map((option) => option.value)).toEqual(["show", "auto-show", "hide"]);
    expect(testField.options?.map((option) => option.label)).toEqual(["With a button", "Automatically", "Never"]);
    expect(SETTINGS_FIELD_ORDER.indexOf("postApplyDownloadBehavior")).toBeGreaterThan(
      SETTINGS_FIELD_ORDER.indexOf("weavePackage"),
    );
    expect(SETTINGS_FIELD_ORDER.indexOf("postApplyTestBehavior")).toBeGreaterThan(
      SETTINGS_FIELD_ORDER.indexOf("postApplyDownloadBehavior"),
    );
  });

  it("returns a fresh object each call (no shared mutable defaults)", () => {
    const a = getDefaultSettings();
    const b = getDefaultSettings();
    expect(a).not.toBe(b);
    a.fixChecksum = true;
    expect(b.fixChecksum).toBe(false);
  });
});

describe("getDefaultCompressionMode", () => {
  it("reads the mode from the settings object", () => {
    expect(getDefaultCompressionMode({ defaultCompression: "7z only" })).toBe("7z only");
    expect(getDefaultCompressionMode("7z only")).toBe("auto");
  });
});

describe("validateSettingsDraft", () => {
  it("accepts an all-defaults draft with no messages or invalid fields", () => {
    const result = validateSettingsDraft(validDraft());
    expect(result.messages).toEqual([]);
    expect(result.invalidFields).toEqual([]);
  });

  it("normalizes a valid choice value case-insensitively without flagging it", () => {
    const result = validateSettingsDraft(validDraft({ language: "DE" }));
    expect(result.settings.language).toBe("de");
    expect(result.invalidFields).not.toContain(getSettingsFieldId("language"));
  });

  it("accepts a weave package default", () => {
    const result = validateSettingsDraft(validDraft({ weavePackage: "ROM" }));
    expect(result.settings.weavePackage).toBe("rom");
    expect(result.invalidFields).not.toContain(getSettingsFieldId("weavePackage"));
  });

  it("migrates an archived weave package to its ROM-inclusion choice", () => {
    const storage = makeStorage(
      JSON.stringify({ version: SETTINGS_STORAGE_VERSION, apply: { output: { weavePackage: "7z:rom" } } }),
    );
    expect(loadSettings(storage).weavePackage).toBe("rom");
  });

  it("accepts binary file size units", () => {
    const result = validateSettingsDraft(validDraft({ byteUnits: "binary" }));
    expect(result.settings.byteUnits).toBe("binary");
    expect(result.invalidFields).not.toContain(getSettingsFieldId("byteUnits"));
  });

  it("rejects an unknown file size unit system", () => {
    const result = validateSettingsDraft(validDraft({ byteUnits: "metric" }));
    expect(result.invalidFields).toContain(getSettingsFieldId("byteUnits"));
    expect(result.settings.byteUnits).toBe("decimal");
  });

  it.each(["auto-show", "show"] as const)("accepts post-apply Download action %s", (behavior) => {
    const result = validateSettingsDraft(validDraft({ postApplyDownloadBehavior: behavior }));
    expect(result.settings.postApplyDownloadBehavior).toBe(behavior);
    expect(result.invalidFields).not.toContain(getSettingsFieldId("postApplyDownloadBehavior"));
  });

  it.each(["show", "auto-show", "hide"] as const)("accepts post-apply Test action %s", (behavior) => {
    const result = validateSettingsDraft(validDraft({ postApplyTestBehavior: behavior }));
    expect(result.settings.postApplyTestBehavior).toBe(behavior);
    expect(result.invalidFields).not.toContain(getSettingsFieldId("postApplyTestBehavior"));
  });

  it.each(["postApplyDownloadBehavior", "postApplyTestBehavior"] as const)("rejects an unknown %s value", (field) => {
    const result = validateSettingsDraft(validDraft({ [field]: "open-in-new-window" }));
    expect(result.invalidFields).toContain(getSettingsFieldId(field));
    expect(result.settings[field]).toBe(SETTINGS_FIELD_METADATA[field].options?.[0]?.value);
  });

  it("flags an out-of-range choice value and falls back to the first valid value", () => {
    const result = validateSettingsDraft(validDraft({ defaultCompression: "totally-bogus" }));
    expect(result.invalidFields).toContain(getSettingsFieldId("defaultCompression"));
    expect(result.messages.length).toBeGreaterThan(0);
    // first valid value for defaultCompression is "7z/special"
    expect(result.settings.defaultCompression).toBe("7z/special");
  });

  it("flags an unknown codec on an enabled codec field", () => {
    const result = validateSettingsDraft(validDraft({ rvzCodec: "not-a-real-codec" }));
    expect(result.invalidFields).toContain(getSettingsFieldId("rvzCodec"));
    expect(result.messages.length).toBeGreaterThan(0);
  });

  it("accepts an in-range codec level but rejects one above the codec max", () => {
    const rvzMax = getCompressionCodecLevelMax("rvzCodec", "zstd");
    expect(typeof rvzMax).toBe("number");
    const max = rvzMax as number;

    const inRange = validateSettingsDraft(validDraft({ rvzCodec: `zstd:${max}` }));
    expect(inRange.invalidFields).not.toContain(getSettingsFieldId("rvzCodec"));

    const outOfRange = validateSettingsDraft(validDraft({ rvzCodec: `zstd:${max + 1}` }));
    expect(outOfRange.invalidFields).toContain(getSettingsFieldId("rvzCodec"));
    expect(outOfRange.messages.length).toBeGreaterThan(0);
  });

  it("flags a below-minimum integer field (rvzBlockSize)", () => {
    const result = validateSettingsDraft(validDraft({ rvzBlockSize: "0" }));
    expect(result.invalidFields).toContain(getSettingsFieldId("rvzBlockSize"));
    expect(result.messages.length).toBeGreaterThan(0);
  });

  it.each(["1", "32769", "65535", "not-a-number"])("rejects invalid RVZ block size %s", (rvzBlockSize) => {
    const result = validateSettingsDraft(validDraft({ rvzBlockSize }));
    expect(result.invalidFields).toContain(getSettingsFieldId("rvzBlockSize"));
    expect(result.messages.join(" ")).toContain("power of two");
  });

  it.each([32768, 65536, 1048576])("accepts RVZ block size %i", (rvzBlockSize) => {
    const result = validateSettingsDraft(validDraft({ rvzBlockSize }));
    expect(result.invalidFields).not.toContain(getSettingsFieldId("rvzBlockSize"));
    expect(result.settings.rvzBlockSize).toBe(rvzBlockSize);
  });

  it("keeps `auto` worker threads and never flags them", () => {
    const result = validateSettingsDraft(validDraft({ threads: "auto" }));
    expect(result.settings.threads).toBe("auto");
    expect(result.invalidFields).not.toContain(getSettingsFieldId("threads"));
  });

  it("flags an out-of-range worker thread count and retains the current value", () => {
    const result = validateSettingsDraft(validDraft({ threads: "999" }));
    expect(result.invalidFields).toContain(getSettingsFieldId("threads"));
    expect(result.messages.length).toBeGreaterThan(0);
    expect(result.settings.threads).toBe("auto");
  });

  it("treats only an explicit false as opting out of checksum-match requirements", () => {
    const enabled = validateSettingsDraft(validDraft({ requireInputChecksumMatch: true }));
    expect(enabled.settings.requireInputChecksumMatch).toBe(true);

    const disabled = validateSettingsDraft(validDraft({ requireInputChecksumMatch: false }));
    expect(disabled.settings.requireInputChecksumMatch).toBe(false);
  });

  it("keeps emulator save storage enabled unless the draft opts out", () => {
    expect(validateSettingsDraft(validDraft()).settings.emulatorSaveStorageEnabled).toBe(true);
    expect(
      validateSettingsDraft(validDraft({ emulatorSaveStorageEnabled: false })).settings.emulatorSaveStorageEnabled,
    ).toBe(false);
  });

  it("accepts the offline-copy opt-out", () => {
    expect(validateSettingsDraft(validDraft({ offlineCopyEnabled: false })).settings.offlineCopyEnabled).toBe(false);
  });
});

describe("serializeSettingsForStorage", () => {
  it("returns null when settings equal the defaults", () => {
    expect(serializeSettingsForStorage(getDefaultSettings())).toBeNull();
    expect(serializeSettingsForStorage(null)).toBeNull();
  });

  it("persists the emulator save storage opt-out", () => {
    const settings = { ...getDefaultSettings(), emulatorSaveStorageEnabled: false };
    expect(loadSettings(makeStorage(serializeSettingsForStorage(settings))).emulatorSaveStorageEnabled).toBe(false);
  });

  it("persists the offline-copy opt-out and defaults older settings to enabled", () => {
    const settings = { ...getDefaultSettings(), offlineCopyEnabled: false };
    const serialized = serializeSettingsForStorage(settings);
    expect(JSON.parse(serialized as string).common.offlineCopyEnabled).toBe(false);
    expect(loadSettings(makeStorage(serialized)).offlineCopyEnabled).toBe(false);
    expect(
      loadSettings(makeStorage(JSON.stringify({ version: SETTINGS_STORAGE_VERSION, common: {} }))).offlineCopyEnabled,
    ).toBe(true);
  });

  it("stores the identified-name default under both workflow output groups and loads it back", () => {
    const settings = { ...getDefaultSettings(), identifiedOutputName: false };
    const json = serializeSettingsForStorage(settings);
    const parsed = JSON.parse(json as string);
    expect(parsed.apply.output.identifiedName).toBe(false);
    // Trim consumes the create group, so the setting must land there too.
    expect(parsed.create.output.identifiedName).toBe(false);
    expect(loadSettings(makeStorage(json)).identifiedOutputName).toBe(false);
  });

  it("serializes a changed boolean field under apply.patch with the storage version", () => {
    const settings = { ...getDefaultSettings(), fixChecksum: true };
    const json = serializeSettingsForStorage(settings);
    expect(typeof json).toBe("string");
    const parsed = JSON.parse(json as string);
    expect(parsed.version).toBe(SETTINGS_STORAGE_VERSION);
    expect(parsed.apply.patch.fixChecksum).toBe(true);
  });

  it("serializes a changed common choice field under common", () => {
    const settings = { ...getDefaultSettings(), language: "de" };
    const json = serializeSettingsForStorage(settings);
    const parsed = JSON.parse(json as string);
    expect(parsed.common.language).toBe("de");
  });

  it("serializes and loads the file size unit system under common", () => {
    const settings = { ...getDefaultSettings(), byteUnits: "binary" as const };
    const json = serializeSettingsForStorage(settings);
    const parsed = JSON.parse(json as string);
    expect(parsed.common.byteUnits).toBe("binary");
    expect(loadSettings(makeStorage(json)).byteUnits).toBe("binary");
  });

  it("serializes and loads the alpha tools setting under common", () => {
    const settings = { ...getDefaultSettings(), alphaToolsEnabled: true };
    const json = serializeSettingsForStorage(settings);
    const parsed = JSON.parse(json as string);
    expect(parsed.common.alphaToolsEnabled).toBe(true);
    expect(loadSettings(makeStorage(json)).alphaToolsEnabled).toBe(true);
  });

  it("loads stored settings that still carry the removed beta tools key and drops it on the next save", () => {
    const stored = JSON.stringify({
      version: SETTINGS_STORAGE_VERSION,
      common: { betaToolsEnabled: true, byteUnits: "binary" },
    });
    const loaded = loadSettings(makeStorage(stored));
    expect(loaded.byteUnits).toBe("binary");
    expect(loaded).not.toHaveProperty("betaToolsEnabled");
    expect(JSON.parse(serializeSettingsForStorage(loaded) as string).common).not.toHaveProperty("betaToolsEnabled");
  });

  it("ignores the obsolete Cheats as a Patch setting", () => {
    const oldSettings = JSON.stringify({
      version: SETTINGS_STORAGE_VERSION,
      common: { alphaToolsEnabled: true, cheatsEnabled: true },
    });
    const loaded = loadSettings(makeStorage(oldSettings));
    const serialized = JSON.parse(serializeSettingsForStorage(loaded) as string);
    expect(loaded).not.toHaveProperty("cheatsEnabled");
    expect(serialized.common.alphaToolsEnabled).toBe(true);
    expect(serialized.common).not.toHaveProperty("cheatsEnabled");
  });

  it("serializes and loads both post-apply behaviors under apply.output", () => {
    const settings = {
      ...getDefaultSettings(),
      postApplyDownloadBehavior: "show" as const,
      postApplyTestBehavior: "hide" as const,
    };
    const json = serializeSettingsForStorage(settings);
    const parsed = JSON.parse(json as string);
    expect(parsed.apply.output.postApplyDownloadBehavior).toBe("show");
    expect(parsed.apply.output.postApplyTestBehavior).toBe("hide");
    const loaded = loadSettings(makeStorage(json));
    expect(loaded.postApplyDownloadBehavior).toBe("show");
    expect(loaded.postApplyTestBehavior).toBe("hide");
  });

  it("keeps Verify boot after Apply off by default and out of storage", () => {
    const settings = getDefaultSettings();
    expect(settings.verifyBootAfterApply).toBe(false);
    expect(SETTINGS_FIELD_METADATA.verifyBootAfterApply.kind).toBe("checkbox");
    expect(SETTINGS_FIELD_ORDER.indexOf("verifyBootAfterApply")).toBe(
      SETTINGS_FIELD_ORDER.indexOf("postApplyTestBehavior") + 1,
    );
    expect(serializeSettingsForStorage(settings)).toBeNull();
  });

  it("serializes and loads Verify boot after Apply under apply.output", () => {
    const json = serializeSettingsForStorage({ ...getDefaultSettings(), verifyBootAfterApply: true });
    const parsed = JSON.parse(json as string);
    expect(parsed.apply.output.verifyBootAfterApply).toBe(true);
    expect(loadSettings(makeStorage(json)).verifyBootAfterApply).toBe(true);
  });

  it("ignores a stored Verify boot after Apply value that is not a boolean", () => {
    const stored = JSON.stringify({
      apply: { output: { verifyBootAfterApply: "yes" } },
      version: SETTINGS_STORAGE_VERSION,
    });
    expect(loadSettings(makeStorage(stored)).verifyBootAfterApply).toBe(false);
  });

  it("validates the Verify boot after Apply checkbox as a boolean", () => {
    expect(validateSettingsDraft(validDraft({ verifyBootAfterApply: true })).settings.verifyBootAfterApply).toBe(true);
    expect(validateSettingsDraft(validDraft({ verifyBootAfterApply: "true" })).settings.verifyBootAfterApply).toBe(
      false,
    );
  });
});

describe("loadSettings", () => {
  it("returns defaults when storage is null", () => {
    expect(loadSettings(null)).toEqual(getDefaultSettings());
  });

  it("returns defaults when no value is stored (missing key)", () => {
    const storage = makeStorage(null);
    expect(loadSettings(storage)).toEqual(getDefaultSettings());
    expect(storage.removedKeys).toEqual([]);
  });

  it("applies a valid grouped payload round-tripped through serialize", () => {
    const modified = {
      ...getDefaultSettings(),
      detailedViewEnabled: true,
      fixChecksum: true,
      language: "de",
      supportPromptEnabled: false,
    };
    const stored = serializeSettingsForStorage(modified);
    const storage = makeStorage(stored);
    const loaded = loadSettings(storage);
    expect(loaded.supportPromptEnabled).toBe(false);
    expect(loaded.fixChecksum).toBe(true);
    expect(loaded.detailedViewEnabled).toBe(true);
    expect(loaded.language).toBe("de");
    expect(storage.removedKeys).toEqual([]);
  });

  it("loads a legacy stored workerThreads key into threads", () => {
    const storeThreads = (compression: Record<string, unknown>) =>
      makeStorage(JSON.stringify({ create: { compression }, version: SETTINGS_STORAGE_VERSION }));
    const legacy = loadSettings(storeThreads({ workerThreads: 3 }));
    expect(legacy.threads).not.toBe(getDefaultSettings().threads);
    expect(legacy.threads).toBe(loadSettings(storeThreads({ threads: 3 })).threads);
  });

  it("ignores removed compression-level keys while preserving live codec settings", () => {
    const storage = makeStorage(
      JSON.stringify({
        create: {
          compression: {
            profile: "high",
            rvzCodec: "zstd:12",
            rvzCompressionLevel: 3,
            sevenZipCodec: "lzma2:7",
            sevenZipLevel: 4,
            z3dsCompressionLevel: 5,
            zipCodec: "zstd:-7",
            zipLevel: 6,
          },
        },
        version: SETTINGS_STORAGE_VERSION,
      }),
    );
    const loaded = loadSettings(storage);

    expect(loaded).toMatchObject({
      compressionProfile: "high",
      rvzCodec: "zstd:12",
      sevenZipCodec: "lzma2:7",
      zipCodec: "zstd:-7",
    });
    for (const field of ["rvzCompressionLevel", "sevenZipLevel", "z3dsCompressionLevel", "zipLevel"])
      expect(loaded).not.toHaveProperty(field);

    const serialized = serializeSettingsForStorage(loaded);
    expect(serialized).not.toBeNull();
    for (const field of ["rvzCompressionLevel", "sevenZipLevel", "z3dsCompressionLevel", "zipLevel"])
      expect(serialized).not.toContain(field);
  });

  it("resets and returns defaults on corrupt JSON", () => {
    const storage = makeStorage("{not valid json");
    expect(loadSettings(storage)).toEqual(getDefaultSettings());
    expect(storage.removedKeys).toEqual([LOCAL_STORAGE_SETTINGS_ID]);
  });

  it("resets and returns defaults on an incompatible storage version", () => {
    const payload = JSON.stringify({ common: { language: "de" }, version: 4 });
    const storage = makeStorage(payload);
    expect(loadSettings(storage)).toEqual(getDefaultSettings());
    expect(storage.removedKeys).toEqual([LOCAL_STORAGE_SETTINGS_ID]);
  });

  it("loads a version 5 payload and defaults the post-apply behaviors it predates", () => {
    const payload = JSON.stringify({ common: { language: "de" }, version: 5 });
    const storage = makeStorage(payload);
    const settings = loadSettings(storage);
    expect(settings.language).toBe("de");
    expect(settings.postApplyDownloadBehavior).toBe("auto-show");
    expect(settings.postApplyTestBehavior).toBe("show");
    expect(storage.removedKeys).toEqual([]);
  });

  it.each([
    ["auto-download", true, "auto-show", "show"],
    ["auto-download", false, "auto-show", "hide"],
    ["auto-test", true, "show", "auto-show"],
    ["auto-test", false, "show", "auto-show"],
    ["auto-test-download", true, "auto-show", "auto-show"],
    ["auto-test-download", false, "auto-show", "auto-show"],
    ["none", true, "show", "show"],
    ["none", false, "show", "hide"],
  ] as const)("migrates v6 behavior %s with Test button %s", (behavior, showTest, download, test) => {
    const payload = JSON.stringify({
      apply: { output: { postApplyRomBehavior: behavior } },
      common: { applyPlayButtonEnabled: showTest },
      version: 6,
    });
    expect(loadSettings(makeStorage(payload))).toMatchObject({
      postApplyDownloadBehavior: download,
      postApplyTestBehavior: test,
    });
  });

  it.each([
    ["download-show-test", "auto-show", "show"],
    ["show-download-show-test", "show", "show"],
    ["show-download-test", "show", "auto-show"],
    ["download-test", "auto-show", "auto-show"],
    ["show-download", "show", "hide"],
    ["show-test", "show", "show"],
    ["test", "show", "auto-show"],
    ["download", "auto-show", "hide"],
  ] as const)("migrates v7 behavior %s", (behavior, download, test) => {
    const payload = JSON.stringify({
      apply: { output: { postApplyRomBehavior: behavior } },
      version: 7,
    });
    expect(loadSettings(makeStorage(payload))).toMatchObject({
      postApplyDownloadBehavior: download,
      postApplyTestBehavior: test,
    });
  });

  it.each([
    ["auto-show", "show", "auto-show", "show"],
    ["auto-hide", "auto-hide", "auto-show", "auto-show"],
    ["hide", "hide", "show", "hide"],
    ["show", "auto-show", "show", "auto-show"],
  ] as const)("migrates v8 Download %s and Test %s", (storedDownload, storedTest, expectedDownload, expectedTest) => {
    const payload = JSON.stringify({
      apply: {
        output: {
          postApplyDownloadBehavior: storedDownload,
          postApplyTestBehavior: storedTest,
        },
      },
      version: 8,
    });
    expect(loadSettings(makeStorage(payload))).toMatchObject({
      postApplyDownloadBehavior: expectedDownload,
      postApplyTestBehavior: expectedTest,
    });
  });

  it("resets when the payload is the right version but not an object", () => {
    const storage = makeStorage("123");
    expect(loadSettings(storage)).toEqual(getDefaultSettings());
    expect(storage.removedKeys).toEqual([LOCAL_STORAGE_SETTINGS_ID]);
  });

  it("resets when the payload is the right version but not grouped", () => {
    const payload = JSON.stringify({ language: "de", version: SETTINGS_STORAGE_VERSION });
    const storage = makeStorage(payload);
    expect(loadSettings(storage)).toEqual(getDefaultSettings());
    expect(storage.removedKeys).toEqual([LOCAL_STORAGE_SETTINGS_ID]);
  });
});

describe("legacy bundle package settings", () => {
  it("loads legacy output fields and serializes only weave fields", () => {
    const settings = loadSettings(
      makeStorage(
        JSON.stringify({
          version: SETTINGS_STORAGE_VERSION,
          apply: { output: { bundlePackage: "rom" } },
        }),
      ),
    );
    expect(settings.weavePackage).toBe("rom");
    const stored = JSON.parse(serializeSettingsForStorage(settings) as string);
    expect(stored.apply.output.weavePackage).toBe("rom");
    expect(stored.apply.output).not.toHaveProperty("bundlePackage");
  });

  it("prefers canonical package settings over legacy fields", () => {
    const settings = loadSettings(
      makeStorage(
        JSON.stringify({
          version: SETTINGS_STORAGE_VERSION,
          apply: { output: { weavePackage: "patches", bundlePackage: "rom" } },
        }),
      ),
    );
    expect(settings.weavePackage).toBe("patches");
  });
});

describe("file name settings", () => {
  it("keeps both choices across a save and load", () => {
    const settings = { ...getDefaultSettings(), fileNameReplaceChar: "_", keepFileNames: true };
    const loaded = loadSettings(makeStorage(serializeSettingsForStorage(settings)));
    expect(loaded).toMatchObject({ fileNameReplaceChar: "_", keepFileNames: true });
  });

  it.each(["__", ":", "/", "\n"])("refuses %j as the replacement", (fileNameReplaceChar) => {
    const result = validateSettingsDraft(validDraft({ fileNameReplaceChar }));
    expect(result.invalidFields).toContain(getSettingsFieldId("fileNameReplaceChar"));
  });

  it.each(["", "_", " ", "𝔸"])("accepts %j as the replacement", (fileNameReplaceChar) => {
    const result = validateSettingsDraft(validDraft({ fileNameReplaceChar }));
    expect(result.invalidFields).toEqual([]);
    expect(result.settings.fileNameReplaceChar).toBe(fileNameReplaceChar);
  });
});
