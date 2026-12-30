import { createLogger } from "../../lib/logging.ts";
import type { SettingsFieldKey } from "./settings-metadata.ts";

const logger = createLogger("host-settings");

// The last server defaults this browser saw, for offline visits where host-config/settings.js cannot load.
const HOST_SETTINGS_CACHE_KEY = "rom-weaver-host-settings";

/** The Docker container reads each default from this prefix plus the field key in SCREAMING_SNAKE case. */
const HOST_SETTINGS_ENV_PREFIX = "ROM_WEAVER_DEFAULT_";

type HostSettingsStorage = Pick<Storage, "getItem" | "setItem" | "removeItem"> | null | undefined;

type HostSettingsSource = Record<string, unknown>;

const isRecord = (value: unknown): value is HostSettingsSource =>
  !!value && typeof value === "object" && !Array.isArray(value);

/** `chdCreateCdCodecs` -> `ROM_WEAVER_DEFAULT_CHD_CREATE_CD_CODECS`. */
const getHostSettingsEnvName = (fieldKey: SettingsFieldKey): string =>
  `${HOST_SETTINGS_ENV_PREFIX}${fieldKey.replace(/[A-Z]/g, (letter) => `_${letter}`).toUpperCase()}`;

const readCachedHostSettings = (storage: HostSettingsStorage): HostSettingsSource => {
  try {
    const cached: unknown = JSON.parse(storage?.getItem(HOST_SETTINGS_CACHE_KEY) || "null");
    return isRecord(cached) ? cached : {};
  } catch (error) {
    logger.trace("Ignoring unreadable cached server defaults", {
      message: error instanceof Error ? error.message : String(error || ""),
    });
    return {};
  }
};

const writeCachedHostSettings = (storage: HostSettingsStorage, source: HostSettingsSource) => {
  try {
    if (!Object.keys(source).length) {
      storage?.removeItem(HOST_SETTINGS_CACHE_KEY);
      return;
    }
    const serialized = JSON.stringify(source);
    if (storage?.getItem(HOST_SETTINGS_CACHE_KEY) !== serialized) storage?.setItem(HOST_SETTINGS_CACHE_KEY, serialized);
  } catch (error) {
    logger.trace("Unable to cache server defaults", {
      message: error instanceof Error ? error.message : String(error || ""),
    });
  }
};

/**
 * The raw defaults the server seeds.
 * A loaded `host-config/settings.js` always defines the global, as `{}` when the server seeds nothing.
 * A missing global means the script could not load (offline).
 * The last copy this browser saw then stands in.
 */
const readHostSettingsSource = (
  storage: HostSettingsStorage,
  // Set by host-config/settings.js, which loads before the bundle; the Docker entrypoint writes it.
  global: unknown = globalThis.ROM_WEAVER_HOST_SETTINGS,
): HostSettingsSource => {
  if (isRecord(global)) {
    writeCachedHostSettings(storage, global);
    return global;
  }
  if (global !== undefined) logger.warn("Ignoring server defaults that are not an object", { type: typeof global });
  return readCachedHostSettings(storage);
};

export type { HostSettingsSource, HostSettingsStorage };
export { getHostSettingsEnvName, HOST_SETTINGS_CACHE_KEY, readHostSettingsSource };
