import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getHostSettingsEnvName,
  HOST_SETTINGS_CACHE_KEY,
  readHostSettingsSource,
} from "../../src/webapp/settings/host-settings.ts";
import {
  getBuiltInDefaultSettings,
  getSettingsFieldDefaultValue,
  LOCAL_STORAGE_SETTINGS_ID,
  setHostDefaultSettings,
  SETTINGS_FIELD_ORDER,
} from "../../src/webapp/settings/settings-metadata.ts";
import {
  applyHostDefaultSettings,
  getDefaultSettings,
  loadSettings,
  resolveHostDefaultSettings,
  SETTINGS_STORAGE_VERSION,
  serializeSettingsForStorage,
} from "../../src/webapp/settings/settings-schema.ts";

const makeStorage = (entries: Record<string, string> = {}) => {
  const values = new Map(Object.entries(entries));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    removeItem: (key: string) => {
      values.delete(key);
    },
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    values,
  };
};

afterEach(() => setHostDefaultSettings({}));

describe("getHostSettingsEnvName", () => {
  it("spells each field the way the Docker entrypoint reads it", () => {
    expect(getHostSettingsEnvName("threads")).toBe("ROM_WEAVER_DEFAULT_THREADS");
    expect(getHostSettingsEnvName("chdCreateCdCodecs")).toBe("ROM_WEAVER_DEFAULT_CHD_CREATE_CD_CODECS");
    expect(getHostSettingsEnvName("requireInputChecksumMatch")).toBe("ROM_WEAVER_DEFAULT_REQUIRE_INPUT_CHECKSUM_MATCH");
    // Every field gets a distinct name.
    expect(new Set(SETTINGS_FIELD_ORDER.map(getHostSettingsEnvName)).size).toBe(SETTINGS_FIELD_ORDER.length);
  });
});

describe("readHostSettingsSource", () => {
  it("caches the server defaults the page loaded and reuses them when the script could not load", () => {
    const storage = makeStorage();
    expect(readHostSettingsSource(storage, { language: "fr" })).toEqual({ language: "fr" });
    expect(JSON.parse(storage.values.get(HOST_SETTINGS_CACHE_KEY) ?? "null")).toEqual({ language: "fr" });
    // Offline: host-config/settings.js never ran, so the global is missing.
    expect(readHostSettingsSource(storage, undefined)).toEqual({ language: "fr" });
  });

  it("drops the cached copy once the server seeds nothing", () => {
    const storage = makeStorage({ [HOST_SETTINGS_CACHE_KEY]: '{"language":"fr"}' });
    expect(readHostSettingsSource(storage, {})).toEqual({});
    expect(storage.values.has(HOST_SETTINGS_CACHE_KEY)).toBe(false);
  });

  it("ignores a global that is not an object and an unreadable cache", () => {
    expect(readHostSettingsSource(makeStorage({ [HOST_SETTINGS_CACHE_KEY]: "{" }), "fr")).toEqual({});
    expect(readHostSettingsSource(makeStorage({ [HOST_SETTINGS_CACHE_KEY]: "[1]" }), undefined)).toEqual({});
    expect(readHostSettingsSource(null, undefined)).toEqual({});
  });
});

describe("resolveHostDefaultSettings", () => {
  it("validates the seeded values with the saved-settings rules", () => {
    const { ignored, settings } = resolveHostDefaultSettings({
      byteUnits: "Binary",
      chdCreateCdCodecs: "cdzs,cdfl",
      fixChecksum: "true",
      onboardingEnabled: "FALSE",
      rvzBlockSize: "262144",
      threads: "auto",
      zipCodec: "zstd:19",
    });
    expect(ignored).toEqual([]);
    expect(settings).toEqual({
      byteUnits: "binary",
      chdCreateCdCodecs: "cdzs,cdfl",
      fixChecksum: true,
      onboardingEnabled: false,
      rvzBlockSize: 262144,
      threads: "auto",
      zipCodec: "zstd:19",
    });
  });

  it("keeps a seeded value that spells the built-in default", () => {
    const { ignored, settings } = resolveHostDefaultSettings({ requireInputChecksumMatch: true, zipCodec: "deflate" });
    expect(ignored).toEqual([]);
    expect(settings).toEqual({ requireInputChecksumMatch: true, zipCodec: "deflate" });
  });

  it("reports unknown fields and rejected values, which keep the built-in default", () => {
    const { ignored, settings } = resolveHostDefaultSettings({
      byteUnits: "furlongs",
      fixChecksum: "maybe",
      langauge: "fr",
      onboardingEnabled: false,
      // Saved settings only clamp the block size; the dialog, and so a server default, needs a power of two.
      rvzBlockSize: "100000",
      zipCodec: "zstd:99",
    });
    expect(ignored.sort()).toEqual(["byteUnits", "fixChecksum", "langauge", "rvzBlockSize", "zipCodec"]);
    expect(settings).toEqual({ onboardingEnabled: false });
  });
});

describe("applyHostDefaultSettings", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("makes the seeded values the defaults, and a visitor's saved choice still wins", () => {
    applyHostDefaultSettings(makeStorage(), { byteUnits: "binary", onboardingEnabled: false, zipCodec: "zstd:3" });
    expect(getDefaultSettings()).toMatchObject({ byteUnits: "binary", onboardingEnabled: false, zipCodec: "zstd:3" });
    expect(getSettingsFieldDefaultValue("onboardingEnabled")).toBe(false);
    // The prerendered shell was rendered with the built-in defaults, so hydration keeps reading those.
    expect(getBuiltInDefaultSettings()).toMatchObject({ byteUnits: "decimal", onboardingEnabled: true });

    // A visitor with no saved choice starts from the server's defaults.
    expect(loadSettings(makeStorage())).toMatchObject({ byteUnits: "binary", onboardingEnabled: false });

    // A saved choice wins, including one that equals the built-in default.
    const saved = JSON.stringify({ common: { onboardingEnabled: true }, version: SETTINGS_STORAGE_VERSION });
    expect(loadSettings(makeStorage({ [LOCAL_STORAGE_SETTINGS_ID]: saved }))).toMatchObject({
      byteUnits: "binary",
      onboardingEnabled: true,
    });
  });

  it("reads saved settings over the built-in defaults for the hydration render", () => {
    applyHostDefaultSettings(makeStorage(), { threads: "2" });
    // index.html paints the thread count from saved settings alone.
    // So hydration MUST NOT see the seeded count.
    expect(loadSettings(makeStorage(), getBuiltInDefaultSettings()).threads).toBe("auto");
    const saved = JSON.stringify({ apply: { compression: { threads: 3 } }, version: SETTINGS_STORAGE_VERSION });
    expect(
      loadSettings(makeStorage({ [LOCAL_STORAGE_SETTINGS_ID]: saved }), getBuiltInDefaultSettings()).threads,
    ).not.toBe("auto");
  });

  it("stores only the choices that differ from the server's defaults", () => {
    applyHostDefaultSettings(makeStorage(), { onboardingEnabled: false });
    expect(serializeSettingsForStorage(getDefaultSettings())).toBeNull();
    // Turning the demo back on differs from the server default, so it is saved and loads back.
    const serialized = serializeSettingsForStorage({ ...getDefaultSettings(), onboardingEnabled: true });
    expect(JSON.parse(serialized ?? "null")).toMatchObject({ common: { onboardingEnabled: true } });
    expect(loadSettings(makeStorage({ [LOCAL_STORAGE_SETTINGS_ID]: serialized ?? "" })).onboardingEnabled).toBe(true);
  });

  it.each(["abc", "-1"])("ignores a seeded thread count of %s and keeps the other defaults", (threads) => {
    // Only a cross-origin isolated page reads the count; the others always run one thread.
    vi.stubGlobal("crossOriginIsolated", true);
    const applied = applyHostDefaultSettings(makeStorage(), { byteUnits: "binary", onboardingEnabled: false, threads });
    expect(applied).toEqual({ byteUnits: "binary", onboardingEnabled: false });
    expect(getDefaultSettings().threads).toBe(getBuiltInDefaultSettings().threads);
  });

  it("falls back to the built-in defaults when the server seeds nothing", () => {
    applyHostDefaultSettings(makeStorage(), {});
    expect(getDefaultSettings()).toEqual(getBuiltInDefaultSettings());
  });
});
