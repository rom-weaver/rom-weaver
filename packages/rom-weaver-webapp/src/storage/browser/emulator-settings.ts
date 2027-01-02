import { useSyncExternalStore } from "react";
import { createLogger } from "../../lib/logging.ts";
import type { PadDirection, PadSystem } from "../../public/react/emulator-pad-layouts.ts";
import {
  createDefaultEmulatorSettingsStore,
  diffControlsFromBase,
  EMULATOR_CORE_OPTIONS_CACHE_KEY,
  EMULATOR_DEFAULT_CONTROLS,
  EMULATOR_DEFAULT_VOLUME,
  EMULATOR_PAD_MODES,
  EMULATOR_PAD_OPACITIES,
  EMULATOR_PAD_SIZES,
  EMULATOR_RECENT_SAVE_COUNTS,
  EMULATOR_SETTINGS_STORAGE_KEY,
  EMULATOR_SLOT_SIZES,
  isAllowedEmulatorOption,
  isEmulatorPadSystem,
  isRecord,
  MAX_EMULATOR_SETTINGS_IMPORT_BYTES,
  mergeControlsMaps,
  mergeImportedEmulatorSettings,
  normalizeEmulatorAspectRatio,
  normalizeEmulatorCheats,
  normalizeEmulatorControlBinding,
  normalizeEmulatorControlsMap,
  normalizeEmulatorOptionMap,
  normalizeEmulatorPadPreferences,
  normalizeEmulatorPlayerPreferences,
  normalizeEmulatorSettingsStore,
  parseEmulatorSettingsExport,
  resolveInheritedControls,
  serializeEmulatorSettingsExport,
  systemForCore,
} from "./emulator-settings-schema.ts";
import type {
  CachedCoreOption,
  CachedCoreOptionChoice,
  CachedCoreOptionsEntry,
  EmulatorAspectRatio,
  EmulatorCheatEntry,
  EmulatorControlBinding,
  EmulatorControlsMap,
  EmulatorCoreOptionsCatalog,
  EmulatorGameOverride,
  EmulatorOptionMap,
  EmulatorPadGlobalPreferences,
  EmulatorPlayerPreferences,
  EmulatorSettingsScope,
  EmulatorSettingsStore,
  EmulatorStopSave,
  EmulatorSystemOverride,
} from "./emulator-settings-schema.ts";

const logger = createLogger("emulator-settings");

const LEGACY_AUDIO_KEY = "ejs-settings";
const LEGACY_PAD_KEY = "rom-weaver.emulator-pad";
const LEGACY_PLAYER_KEY = "rom-weaver-emulator-player";
const LEGACY_EXPLICIT_KEYS = [LEGACY_AUDIO_KEY, LEGACY_PAD_KEY, LEGACY_PLAYER_KEY] as const;
const LEGACY_GAME_KEY_PATTERN = /^ejs-(\d+)-([^-]+)-(.+)-settings$/;
const LEGACY_GAME_NAME_PATTERN = /^([a-f0-9]{40})(?:\.[a-z0-9]+)?$/i;

type EmulatorSettingsStorage = {
  getItem: (key: string) => string | null;
  setItem?: (key: string, value: string) => void;
  key?: (index: number) => string | null;
  readonly length?: number;
};

type LegacyEntry = { key: string; raw: string };

type LegacyGameKeyInfo = { core: string; key: string; sha1: string; suffix: string };
type LegacyGameEntry = LegacyGameKeyInfo & { raw: string };

type EmulatorGameMeta = { label?: string; core?: string; system?: PadSystem };

type StoredResult = { ok: boolean; value: string | null; error?: unknown };
type WriteResult = { ok: boolean; error?: unknown };

const listeners = new Set<() => void>();
const catalogListeners = new Set<() => void>();
let storageListenerAttached = false;

let memoryFallback: { storage: EmulatorSettingsStorage | undefined; store: EmulatorSettingsStore } | undefined;
let catalogMemory: { storage: EmulatorSettingsStorage | undefined; catalog: EmulatorCoreOptionsCatalog } | undefined;
let settingsCache:
  | {
      storage: EmulatorSettingsStorage | undefined;
      raw: string | null;
      store: EmulatorSettingsStore;
      legacyScanned: boolean;
      storageLength: number;
    }
  | undefined;
let catalogCache:
  | { storage: EmulatorSettingsStorage | undefined; raw: string | null; catalog: EmulatorCoreOptionsCatalog }
  | undefined;

const SERVER_SETTINGS = createDefaultEmulatorSettingsStore();
const EMPTY_CORE_OPTIONS_CATALOG: EmulatorCoreOptionsCatalog = {};

const getBrowserStorage = (): EmulatorSettingsStorage | undefined => {
  try {
    return typeof globalThis.localStorage === "undefined" ? undefined : globalThis.localStorage;
  } catch (error) {
    logger.warn("could not access localStorage for emulator settings", { message: String(error) });
    return undefined;
  }
};

const resolveStorage = (storage?: EmulatorSettingsStorage): EmulatorSettingsStorage | undefined =>
  storage ?? getBrowserStorage();

const readText = (storage: EmulatorSettingsStorage | undefined, key: string): StoredResult => {
  if (!storage) return { ok: false, value: null };
  try {
    return { ok: true, value: storage.getItem(key) };
  } catch (error) {
    logger.warn("could not read emulator storage", { key, message: String(error) });
    return { error, ok: false, value: null };
  }
};

const writeText = (storage: EmulatorSettingsStorage | undefined, key: string, value: string): WriteResult => {
  if (!storage || typeof storage.setItem !== "function") return { ok: false };
  try {
    storage.setItem(key, value);
    return { ok: true };
  } catch (error) {
    logger.warn("could not write emulator storage", { key, message: String(error) });
    return { error, ok: false };
  }
};

const getMemory = (storage: EmulatorSettingsStorage | undefined) => {
  if (!memoryFallback || memoryFallback.storage !== storage) return undefined;
  return memoryFallback.store;
};
const setMemory = (storage: EmulatorSettingsStorage | undefined, store: EmulatorSettingsStore) => {
  memoryFallback = { storage, store };
};
const clearMemory = (storage: EmulatorSettingsStorage | undefined) => {
  if (memoryFallback && memoryFallback.storage === storage) memoryFallback = undefined;
};

const getCatalogMemory = (storage: EmulatorSettingsStorage | undefined) => {
  if (!catalogMemory || catalogMemory.storage !== storage) return undefined;
  return catalogMemory.catalog;
};
const setCatalogMemory = (storage: EmulatorSettingsStorage | undefined, catalog: EmulatorCoreOptionsCatalog) => {
  catalogMemory = { catalog, storage };
};
const clearCatalogMemory = (storage: EmulatorSettingsStorage | undefined) => {
  if (catalogMemory && catalogMemory.storage === storage) catalogMemory = undefined;
};

const parseJson = (raw: string, label: string): unknown => {
  try {
    return JSON.parse(raw) as unknown;
  } catch (error) {
    logger.warn(`could not parse ${label}`, { message: String(error) });
    return undefined;
  }
};

const fingerprint = (text: string): string => {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `${text.length}:${(hash >>> 0).toString(36)}`;
};

const normalizeSha1 = (sha1: string): string => {
  const normalized = sha1.trim().toLowerCase();
  if (!/^[a-f0-9]{40}$/.test(normalized)) throw new Error("Invalid emulator game checksum.");
  return normalized;
};

const parseLegacyGameKey = (key: string): LegacyGameKeyInfo | undefined => {
  const match = LEGACY_GAME_KEY_PATTERN.exec(key);
  if (!match) return undefined;
  const gameName = match[3] ?? "";
  const nameMatch = LEGACY_GAME_NAME_PATTERN.exec(gameName);
  if (!nameMatch) return undefined;
  const sha1 = (nameMatch[1] ?? "").toLowerCase();
  return { core: match[2] ?? "", key, sha1, suffix: gameName.slice(sha1.length).toLowerCase() };
};

const storageLength = (storage: EmulatorSettingsStorage | undefined): number => {
  if (!storage || typeof storage.key !== "function") return 0;
  try {
    return typeof storage.length === "number" ? storage.length : 0;
  } catch (error) {
    logger.warn("could not read emulator storage length", { message: String(error) });
    return 0;
  }
};

const storageKeyAt = (storage: EmulatorSettingsStorage, index: number): string | null => {
  try {
    return storage.key ? storage.key(index) : null;
  } catch (error) {
    logger.warn("could not read emulator storage key", { message: String(error) });
    return null;
  }
};

const storedGameKeys = (storage: EmulatorSettingsStorage | undefined): string[] => {
  const keys: string[] = [];
  if (!storage) return keys;
  const length = storageLength(storage);
  for (let index = 0; index < length; index += 1) {
    const key = storageKeyAt(storage, index);
    if (key && LEGACY_GAME_KEY_PATTERN.test(key)) keys.push(key);
  }
  return keys;
};

const legacyExtensionRank = (suffix: string): number => {
  if (!suffix) return 0;
  return suffix === ".bin" ? 1 : 2;
};

const compareLegacyGameEntries = (first: LegacyGameEntry, second: LegacyGameEntry): number => {
  if (first.sha1 !== second.sha1) return first.sha1 < second.sha1 ? -1 : 1;
  const rankDifference = legacyExtensionRank(first.suffix) - legacyExtensionRank(second.suffix);
  if (rankDifference !== 0) return rankDifference;
  if (first.suffix !== second.suffix) return first.suffix < second.suffix ? -1 : 1;
  if (first.key === second.key) return 0;
  return first.key < second.key ? -1 : 1;
};

const readLegacyEntry = (storage: EmulatorSettingsStorage | undefined, key: string): LegacyEntry | undefined => {
  const result = readText(storage, key);
  return result.ok && result.value !== null ? { key, raw: result.value } : undefined;
};

const readExplicitLegacyEntries = (storage: EmulatorSettingsStorage | undefined): LegacyEntry[] => {
  const entries: LegacyEntry[] = [];
  for (const key of LEGACY_EXPLICIT_KEYS) {
    const entry = readLegacyEntry(storage, key);
    if (entry) entries.push(entry);
  }
  return entries;
};

const readLegacyGameEntries = (storage: EmulatorSettingsStorage | undefined): LegacyGameEntry[] => {
  const entries: LegacyGameEntry[] = [];
  for (const key of storedGameKeys(storage)) {
    const info = parseLegacyGameKey(key);
    const entry = info ? readLegacyEntry(storage, key) : undefined;
    if (info && entry) entries.push({ ...info, raw: entry.raw });
  }
  entries.sort(compareLegacyGameEntries);
  return entries;
};

const pendingLegacyEntries = (
  store: EmulatorSettingsStore,
  storage: EmulatorSettingsStorage | undefined,
): { entry: LegacyEntry; fingerprint: string }[] => {
  const entries: LegacyEntry[] = [...readExplicitLegacyEntries(storage)];
  for (const gameEntry of readLegacyGameEntries(storage)) {
    entries.push({ key: gameEntry.key, raw: gameEntry.raw });
  }
  const pending: { entry: LegacyEntry; fingerprint: string }[] = [];
  for (const entry of entries) {
    const value = fingerprint(entry.raw);
    if (store.migratedLegacyKeys[entry.key] === value) continue;
    pending.push({ entry, fingerprint: value });
  }
  return pending;
};

const parseLegacyDirections = (raw: unknown): Partial<Record<PadSystem, PadDirection>> => {
  const directions: Partial<Record<PadSystem, PadDirection>> = {};
  if (!isRecord(raw)) return directions;
  for (const [system, direction] of Object.entries(raw)) {
    if (!isEmulatorPadSystem(system)) continue;
    if (direction !== "dpad" && direction !== "stick") continue;
    directions[system] = direction;
  }
  return directions;
};

const clearPadDirections = (store: EmulatorSettingsStore) => {
  for (const system of Object.keys(store.systems) as PadSystem[]) {
    const override = store.systems[system];
    if (!override?.padDirection) continue;
    delete override.padDirection;
    if (!Object.keys(override).length) delete store.systems[system];
  }
};

const applyPadDirections = (store: EmulatorSettingsStore, directions: Partial<Record<PadSystem, PadDirection>>) => {
  clearPadDirections(store);
  for (const [system, direction] of Object.entries(directions)) {
    if (!(direction && isEmulatorPadSystem(system))) continue;
    store.systems[system] = { ...store.systems[system], padDirection: direction };
  }
};

const applyLegacyAudio = (store: EmulatorSettingsStore, raw: string) => {
  const parsed = parseJson(raw, "legacy emulator audio settings");
  if (!isRecord(parsed)) return;
  if (typeof parsed.volume === "number" && Number.isFinite(parsed.volume)) {
    store.global.volume = Math.min(1, Math.max(0, parsed.volume));
  }
  if (typeof parsed.muted === "boolean") store.global.muted = parsed.muted;
};

const applyLegacyPad = (store: EmulatorSettingsStore, raw: string) => {
  const parsed = parseJson(raw, "legacy on-screen pad preferences");
  const source = isRecord(parsed) ? parsed : {};
  store.global.pad = normalizeEmulatorPadPreferences(source);
  applyPadDirections(store, parseLegacyDirections(source.directions));
};

const applyLegacyPlayer = (store: EmulatorSettingsStore, raw: string) => {
  const parsed = parseJson(raw, "legacy player preferences");
  store.global.player = normalizeEmulatorPlayerPreferences(isRecord(parsed) ? parsed : {});
};

const gameHasOverrides = (game: EmulatorGameOverride): boolean =>
  Object.keys(game.options ?? {}).length > 0 ||
  Object.keys(game.controls ?? {}).length > 0 ||
  (game.cheats?.length ?? 0) > 0 ||
  game.aspectRatio !== undefined;

const applyLegacyGame = (store: EmulatorSettingsStore, info: LegacyGameKeyInfo, raw: string) => {
  const parsed = parseJson(raw, "legacy emulator game settings");
  if (!isRecord(parsed)) return;
  const system = systemForCore(info.core);
  const options = normalizeEmulatorOptionMap(parsed.settings, system);
  const controls = diffControlsFromBase(
    normalizeEmulatorControlsMap(parsed.controlSettings),
    EMULATOR_DEFAULT_CONTROLS,
  );
  const cheats = Array.isArray(parsed.cheats) ? normalizeEmulatorCheats(parsed.cheats) : undefined;
  const existing = store.games[info.sha1];
  const game: EmulatorGameOverride = existing ? { ...existing } : { updatedAt: 0 };
  if (!game.core) game.core = info.core;
  if (system && !game.system) game.system = system;
  if (Object.keys(options).length) game.options = { ...game.options, ...options };
  if (Object.keys(controls).length) game.controls = mergeControlsMaps(game.controls, controls);
  if (cheats !== undefined) {
    if (cheats.length) game.cheats = cheats;
    else delete game.cheats;
  }
  game.updatedAt = Date.now();
  if (gameHasOverrides(game)) store.games[info.sha1] = game;
};

const applyLegacyEntry = (store: EmulatorSettingsStore, entry: LegacyEntry) => {
  if (entry.key === LEGACY_AUDIO_KEY) {
    applyLegacyAudio(store, entry.raw);
    return;
  }
  if (entry.key === LEGACY_PAD_KEY) {
    applyLegacyPad(store, entry.raw);
    return;
  }
  if (entry.key === LEGACY_PLAYER_KEY) {
    applyLegacyPlayer(store, entry.raw);
    return;
  }
  const info = parseLegacyGameKey(entry.key);
  if (info) applyLegacyGame(store, info, entry.raw);
};

const migrateStoreWithLegacy = (
  store: EmulatorSettingsStore,
  storage: EmulatorSettingsStorage | undefined,
): EmulatorSettingsStore => {
  const pending = pendingLegacyEntries(store, storage);
  if (!pending.length) return store;
  const next = normalizeEmulatorSettingsStore(store);
  for (const { entry } of pending) applyLegacyEntry(next, entry);
  for (const { entry, fingerprint: value } of pending) next.migratedLegacyKeys[entry.key] = value;
  return next;
};

const parseStoredSettings = (raw: string | null): EmulatorSettingsStore => {
  if (!raw) return createDefaultEmulatorSettingsStore();
  return normalizeEmulatorSettingsStore(parseJson(raw, "stored emulator settings"));
};

const cacheSettings = (
  storage: EmulatorSettingsStorage | undefined,
  raw: string | null,
  store: EmulatorSettingsStore,
): void => {
  settingsCache = {
    legacyScanned: true,
    raw,
    storage,
    storageLength: storageLength(storage),
    store,
  };
};

const readEmulatorSettings = (storage?: EmulatorSettingsStorage): EmulatorSettingsStore => {
  const target = resolveStorage(storage);
  const fallback = getMemory(target);
  if (fallback) return fallback;
  const result = readText(target, EMULATOR_SETTINGS_STORAGE_KEY);
  if (!result.ok) {
    const store = createDefaultEmulatorSettingsStore();
    setMemory(target, store);
    return store;
  }
  const cached = settingsCache;
  const matches = cached && cached.storage === target && cached.raw === result.value ? cached : undefined;
  if (matches?.legacyScanned && matches.storageLength === storageLength(target)) return matches.store;
  const base = matches ? matches.store : parseStoredSettings(result.value);
  const migrated = migrateStoreWithLegacy(base, target);
  if (migrated === base) {
    cacheSettings(target, result.value, base);
    return base;
  }
  const serialized = JSON.stringify(migrated);
  const writeResult = writeText(target, EMULATOR_SETTINGS_STORAGE_KEY, serialized);
  cacheSettings(target, serialized, migrated);
  if (writeResult.ok) clearMemory(target);
  else setMemory(target, migrated);
  return migrated;
};

const migrateLegacyEmulatorStorage = (storage?: EmulatorSettingsStorage): EmulatorSettingsStore => {
  settingsCache = undefined;
  return readEmulatorSettings(storage);
};

const resetEmulatorSettingsCacheForTests = (): void => {
  settingsCache = undefined;
  catalogCache = undefined;
  memoryFallback = undefined;
  catalogMemory = undefined;
};

type MutationOptions = { throwOnStorageError?: boolean };

const updateSettings = (
  mutate: (store: EmulatorSettingsStore) => boolean | void,
  options: MutationOptions = {},
): EmulatorSettingsStore => {
  const storage = getBrowserStorage();
  const current = readEmulatorSettings(storage);
  const next = normalizeEmulatorSettingsStore(current);
  if (mutate(next) === false) return current;
  const serialized = JSON.stringify(next);
  const writeResult = writeText(storage, EMULATOR_SETTINGS_STORAGE_KEY, serialized);
  if (!writeResult.ok && options.throwOnStorageError) {
    throw writeResult.error ?? new Error("Browser storage is unavailable for emulator settings.");
  }
  cacheSettings(storage, serialized, next);
  if (writeResult.ok) clearMemory(storage);
  else setMemory(storage, next);
  for (const listener of listeners) listener();
  return next;
};

const ensureSystemOverride = (store: EmulatorSettingsStore, system: PadSystem): EmulatorSystemOverride | undefined => {
  if (!isEmulatorPadSystem(system)) return undefined;
  const override: EmulatorSystemOverride = { ...store.systems[system] };
  store.systems[system] = override;
  return override;
};

const cleanupSystem = (store: EmulatorSettingsStore, system: PadSystem) => {
  const override = store.systems[system];
  if (override && !Object.keys(override).length) delete store.systems[system];
};

const applyGameMeta = (game: EmulatorGameOverride, meta: EmulatorGameMeta | undefined) => {
  if (!meta) return;
  if (typeof meta.label === "string" && meta.label.trim()) game.label = meta.label;
  if (typeof meta.core === "string" && meta.core.trim()) game.core = meta.core;
  if (typeof meta.system === "string" && isEmulatorPadSystem(meta.system)) game.system = meta.system;
};

const ensureGame = (store: EmulatorSettingsStore, sha1: string, meta?: EmulatorGameMeta): EmulatorGameOverride => {
  const game: EmulatorGameOverride = store.games[sha1] ?? { updatedAt: 0 };
  applyGameMeta(game, meta);
  game.updatedAt = Date.now();
  store.games[sha1] = game;
  return game;
};

const cleanupGame = (store: EmulatorSettingsStore, sha1: string) => {
  const game = store.games[sha1];
  if (game && !gameHasOverrides(game)) delete store.games[sha1];
};

const scopeSystem = (
  store: EmulatorSettingsStore,
  scope: EmulatorSettingsScope,
  meta?: EmulatorGameMeta,
): PadSystem | undefined => {
  if (scope.kind === "system") return scope.system;
  if (scope.kind !== "game") return undefined;
  if (meta?.system && isEmulatorPadSystem(meta.system)) return meta.system;
  if (meta?.core) {
    const mapped = systemForCore(meta.core);
    if (mapped) return mapped;
  }
  const game = store.games[normalizeSha1(scope.sha1)];
  return game?.system ?? systemForCore(game?.core);
};

const removeOptionFromHolder = (holder: { options?: EmulatorOptionMap }, name: string): boolean => {
  const options = holder.options;
  if (!(options && name in options)) return false;
  const next = { ...options };
  delete next[name];
  if (Object.keys(next).length) holder.options = next;
  else delete holder.options;
  return true;
};

const clearOptionInScope = (store: EmulatorSettingsStore, scope: EmulatorSettingsScope, name: string): boolean => {
  if (scope.kind === "global") {
    if (!(name in store.global.options)) return false;
    const next = { ...store.global.options };
    delete next[name];
    store.global.options = next;
    return true;
  }
  if (scope.kind === "system") {
    const override = store.systems[scope.system];
    if (!override) return false;
    if (!removeOptionFromHolder(override, name)) return false;
    cleanupSystem(store, scope.system);
    return true;
  }
  const sha1 = normalizeSha1(scope.sha1);
  const game = store.games[sha1];
  if (!game) return false;
  if (!removeOptionFromHolder(game, name)) return false;
  game.updatedAt = Date.now();
  cleanupGame(store, sha1);
  return true;
};

type OptionEntry = { name: string; value: string | undefined };

const setOptionInScope = (
  store: EmulatorSettingsStore,
  scope: EmulatorSettingsScope,
  edit: OptionEntry & { meta?: EmulatorGameMeta },
): boolean => {
  const { meta, name, value } = edit;
  if (value === undefined) return clearOptionInScope(store, scope, name);
  if (!isAllowedEmulatorOption(name, value, scopeSystem(store, scope, meta))) return false;
  if (scope.kind === "global") {
    store.global.options = { ...store.global.options, [name]: value };
    return true;
  }
  if (scope.kind === "system") {
    const override = ensureSystemOverride(store, scope.system);
    if (!override) return false;
    override.options = { ...override.options, [name]: value };
    return true;
  }
  const game = ensureGame(store, normalizeSha1(scope.sha1), meta);
  game.options = { ...game.options, [name]: value };
  return true;
};

const setEmulatorOption = (
  scope: EmulatorSettingsScope,
  entry: OptionEntry,
  meta?: EmulatorGameMeta,
): EmulatorSettingsStore =>
  updateSettings((store) => setOptionInScope(store, scope, { meta, name: entry.name, value: entry.value }));

const clearAspectRatioInScope = (store: EmulatorSettingsStore, scope: EmulatorSettingsScope): boolean => {
  if (scope.kind === "global") {
    if (store.global.aspectRatio === "auto") return false;
    store.global.aspectRatio = "auto";
    return true;
  }
  if (scope.kind === "system") {
    const override = store.systems[scope.system];
    if (!override?.aspectRatio) return false;
    delete override.aspectRatio;
    cleanupSystem(store, scope.system);
    return true;
  }
  const sha1 = normalizeSha1(scope.sha1);
  const game = store.games[sha1];
  if (!game?.aspectRatio) return false;
  delete game.aspectRatio;
  game.updatedAt = Date.now();
  cleanupGame(store, sha1);
  return true;
};

const setAspectRatioInScope = (
  store: EmulatorSettingsStore,
  scope: EmulatorSettingsScope,
  edit: { meta?: EmulatorGameMeta; value: EmulatorAspectRatio | undefined },
): boolean => {
  const { meta, value } = edit;
  if (value === undefined) return clearAspectRatioInScope(store, scope);
  if (!normalizeEmulatorAspectRatio(value)) return false;
  if (scope.kind === "global") {
    store.global.aspectRatio = value;
    return true;
  }
  if (scope.kind === "system") {
    const override = ensureSystemOverride(store, scope.system);
    if (!override) return false;
    override.aspectRatio = value;
    return true;
  }
  ensureGame(store, normalizeSha1(scope.sha1), meta).aspectRatio = value;
  return true;
};

const setEmulatorAspectRatio = (
  scope: EmulatorSettingsScope,
  value: EmulatorAspectRatio | undefined,
  meta?: EmulatorGameMeta,
): EmulatorSettingsStore => updateSettings((store) => setAspectRatioInScope(store, scope, { meta, value }));

const clampVolume = (value: number): number => Math.min(1, Math.max(0, value));

const applyUnmute = (store: EmulatorSettingsStore) => {
  store.global.muted = false;
  if (store.global.volume === 0) store.global.volume = EMULATOR_DEFAULT_VOLUME;
};

const applyAudioPatch = (store: EmulatorSettingsStore, patch: { volume?: number; muted?: boolean }) => {
  const volume =
    typeof patch.volume === "number" && Number.isFinite(patch.volume) ? clampVolume(patch.volume) : undefined;
  if (volume !== undefined && volume > 0) {
    store.global.volume = volume;
    store.global.muted = patch.muted === true;
    return;
  }
  if (volume === 0) {
    if (patch.muted === false) applyUnmute(store);
    else store.global.muted = true;
    return;
  }
  if (patch.muted === true) store.global.muted = true;
  if (patch.muted === false) applyUnmute(store);
};

const setEmulatorAudio = (patch: { volume?: number; muted?: boolean }): EmulatorSettingsStore =>
  updateSettings((store) => applyAudioPatch(store, patch));

type BindingTarget = {
  binding: EmulatorControlBinding | undefined;
  buttonId: number;
  meta?: EmulatorGameMeta;
  player: number;
};

const applyBinding = (controls: EmulatorControlsMap, target: BindingTarget): EmulatorControlsMap => {
  if (!target.binding) return controls;
  const next: EmulatorControlsMap = { ...controls };
  const playerControls: Partial<Record<number, EmulatorControlBinding>> = { ...controls[target.player] };
  playerControls[target.buttonId] = { ...target.binding };
  next[target.player] = playerControls;
  return next;
};

const removeBinding = (controls: EmulatorControlsMap, player: number, buttonId: number): EmulatorControlsMap => {
  const playerControls = controls[player];
  if (!(playerControls && buttonId in playerControls)) return controls;
  const nextPlayer = { ...playerControls };
  delete nextPlayer[buttonId];
  const next = { ...controls };
  if (Object.keys(nextPlayer).length) next[player] = nextPlayer;
  else delete next[player];
  return next;
};

const removeControlsBinding = (holder: { controls?: EmulatorControlsMap }, target: BindingTarget): boolean => {
  const controls = holder.controls;
  if (!controls) return false;
  const next = removeBinding(controls, target.player, target.buttonId);
  if (Object.keys(next).length) holder.controls = next;
  else delete holder.controls;
  return true;
};

const applyGlobalBinding = (store: EmulatorSettingsStore, target: BindingTarget): boolean => {
  store.global.controls = target.binding
    ? applyBinding(store.global.controls, target)
    : removeBinding(store.global.controls, target.player, target.buttonId);
  return true;
};

const applySystemBinding = (store: EmulatorSettingsStore, system: PadSystem, target: BindingTarget): boolean => {
  if (target.binding) {
    const override = ensureSystemOverride(store, system);
    if (!override) return false;
    override.controls = applyBinding(override.controls ?? {}, target);
    return true;
  }
  const override = store.systems[system];
  if (!override) return false;
  if (!removeControlsBinding(override, target)) return false;
  cleanupSystem(store, system);
  return true;
};

const applyGameBinding = (store: EmulatorSettingsStore, sha1: string, target: BindingTarget): boolean => {
  const normalizedSha = normalizeSha1(sha1);
  if (target.binding) {
    const game = ensureGame(store, normalizedSha, target.meta);
    game.controls = applyBinding(game.controls ?? {}, target);
    return true;
  }
  const game = store.games[normalizedSha];
  if (!game) return false;
  if (!removeControlsBinding(game, target)) return false;
  game.updatedAt = Date.now();
  cleanupGame(store, normalizedSha);
  return true;
};

const applyBindingInScope = (
  store: EmulatorSettingsStore,
  scope: EmulatorSettingsScope,
  target: BindingTarget,
): boolean => {
  if (scope.kind === "global") return applyGlobalBinding(store, target);
  if (scope.kind === "system") return applySystemBinding(store, scope.system, target);
  return applyGameBinding(store, scope.sha1, target);
};

const setEmulatorControlBinding = (scope: EmulatorSettingsScope, target: BindingTarget): EmulatorSettingsStore => {
  const { binding, buttonId, meta, player } = target;
  const hasValidTarget = Number.isInteger(player) && player >= 0 && Number.isInteger(buttonId) && buttonId >= 0;
  if (!hasValidTarget) {
    return readEmulatorSettings();
  }
  const normalized = binding === undefined ? undefined : normalizeEmulatorControlBinding(binding);
  if (binding !== undefined && !normalized) return readEmulatorSettings();
  return updateSettings((store) => applyBindingInScope(store, scope, { binding: normalized, buttonId, meta, player }));
};

const replaceControlsInScope = (
  store: EmulatorSettingsStore,
  scope: EmulatorSettingsScope,
  edit: { controls: EmulatorControlsMap | undefined; meta?: EmulatorGameMeta },
): boolean => {
  const { controls, meta } = edit;
  const differences =
    controls === undefined
      ? {}
      : diffControlsFromBase(
          normalizeEmulatorControlsMap(controls),
          resolveInheritedControls(store, scope, scopeSystem(store, scope, meta)),
        );
  const hasDifferences = Object.keys(differences).length > 0;
  if (scope.kind === "global") {
    store.global.controls = differences;
    return true;
  }
  if (scope.kind === "system") {
    const override = hasDifferences ? ensureSystemOverride(store, scope.system) : store.systems[scope.system];
    if (!override) return false;
    if (hasDifferences) override.controls = differences;
    else delete override.controls;
    cleanupSystem(store, scope.system);
    return true;
  }
  const sha1 = normalizeSha1(scope.sha1);
  const game = hasDifferences ? ensureGame(store, sha1, meta) : store.games[sha1];
  if (!game) return false;
  if (hasDifferences) game.controls = differences;
  else delete game.controls;
  game.updatedAt = Date.now();
  cleanupGame(store, sha1);
  return true;
};

const replaceEmulatorControls = (
  scope: EmulatorSettingsScope,
  controls: EmulatorControlsMap | undefined,
  meta?: EmulatorGameMeta,
): EmulatorSettingsStore => updateSettings((store) => replaceControlsInScope(store, scope, { controls, meta }));

const setEmulatorGameCheats = (
  sha1: string,
  cheats: readonly EmulatorCheatEntry[],
  meta?: EmulatorGameMeta,
): EmulatorSettingsStore => {
  const normalizedSha = normalizeSha1(sha1);
  const normalizedCheats = normalizeEmulatorCheats(cheats);
  return updateSettings((store) => {
    const game = ensureGame(store, normalizedSha, meta);
    if (normalizedCheats.length) game.cheats = normalizedCheats;
    else delete game.cheats;
    game.updatedAt = Date.now();
    cleanupGame(store, normalizedSha);
    return true;
  });
};

const applyPadGlobalPatch = (pad: EmulatorPadGlobalPreferences, patch: Partial<EmulatorPadGlobalPreferences>) => {
  if (patch.mode !== undefined && EMULATOR_PAD_MODES.some((choice) => choice === patch.mode)) pad.mode = patch.mode;
  if (patch.size !== undefined && EMULATOR_PAD_SIZES.some((choice) => choice === patch.size)) pad.size = patch.size;
  if (patch.opacity !== undefined && EMULATOR_PAD_OPACITIES.some((choice) => choice === patch.opacity)) {
    pad.opacity = patch.opacity;
  }
  if (typeof patch.keyLabels === "boolean") pad.keyLabels = patch.keyLabels;
  if (typeof patch.leftHanded === "boolean") pad.leftHanded = patch.leftHanded;
  if (typeof patch.doubleTapClick === "boolean") pad.doubleTapClick = patch.doubleTapClick;
};

const setEmulatorPadGlobal = (patch: Partial<EmulatorPadGlobalPreferences>): EmulatorSettingsStore =>
  updateSettings((store) => {
    applyPadGlobalPatch(store.global.pad, patch);
    return true;
  });

const setEmulatorPadDirection = (system: PadSystem, direction: PadDirection | undefined): EmulatorSettingsStore =>
  updateSettings((store) => {
    if (!isEmulatorPadSystem(system)) return false;
    if (direction === undefined) {
      const override = store.systems[system];
      if (!override?.padDirection) return false;
      delete override.padDirection;
      cleanupSystem(store, system);
      return true;
    }
    if (direction !== "dpad" && direction !== "stick") return false;
    store.systems[system] = { ...store.systems[system], padDirection: direction };
    return true;
  });

const autoSavesAlike = (one: EmulatorPlayerPreferences, other: EmulatorPlayerPreferences) =>
  one.autoSave === other.autoSave && one.autoSaveMinutes === other.autoSaveMinutes && one.stopSave === other.stopSave;

const setEmulatorPlayerPreferences = (
  patch: Partial<
    Omit<EmulatorPlayerPreferences, "autoSave" | "stopSave"> & { autoSave: boolean; stopSave: EmulatorStopSave }
  >,
  options: MutationOptions = {},
): EmulatorSettingsStore =>
  updateSettings((store) => {
    let changed = false;
    if (patch.slotSize !== undefined && EMULATOR_SLOT_SIZES.some((size) => size === patch.slotSize)) {
      store.global.player.slotSize = patch.slotSize;
      changed = true;
    }
    if (patch.savesKept !== undefined && EMULATOR_RECENT_SAVE_COUNTS.some((count) => count === patch.savesKept)) {
      store.global.player.savesKept = patch.savesKept;
      changed = true;
    }
    const { autoSave, autoSaveMinutes, stopSave } = { ...store.global.player, ...patch };
    const player = normalizeEmulatorPlayerPreferences({ ...store.global.player, autoSave, autoSaveMinutes, stopSave });
    if (!autoSavesAlike(player, store.global.player)) {
      store.global.player = player;
      changed = true;
    }
    return changed;
  }, options);

const resetEmulatorScope = (scope: EmulatorSettingsScope): EmulatorSettingsStore =>
  updateSettings((store) => {
    if (scope.kind === "global") {
      store.global = createDefaultEmulatorSettingsStore().global;
      return true;
    }
    if (scope.kind === "system") {
      if (!isEmulatorPadSystem(scope.system)) return false;
      delete store.systems[scope.system];
      return true;
    }
    delete store.games[normalizeSha1(scope.sha1)];
    return true;
  });

const importEmulatorSettings = (incoming: EmulatorSettingsStore): EmulatorSettingsStore =>
  updateSettings(
    (store) => {
      const merged = mergeImportedEmulatorSettings(store, incoming);
      store.global = merged.global;
      store.systems = merged.systems;
      store.games = merged.games;
      store.migratedLegacyKeys = merged.migratedLegacyKeys;
    },
    { throwOnStorageError: true },
  );

/** Takes `incoming` as all the settings, so a reset on another device applies here. */
const replaceEmulatorSettings = (incoming: EmulatorSettingsStore): EmulatorSettingsStore =>
  updateSettings(
    (store) => {
      store.global = incoming.global;
      store.systems = incoming.systems;
      store.games = incoming.games;
    },
    { throwOnStorageError: true },
  );

const createEmulatorSettingsExport = (): string => serializeEmulatorSettingsExport(readEmulatorSettings());

const assertEmulatorSettingsFileSize = (blob: Blob): void => {
  if (blob.size > MAX_EMULATOR_SETTINGS_IMPORT_BYTES) {
    throw new Error("The emulator settings file is too large.");
  }
};

const parseEmulatorSettingsBlob = async (blob: Blob): Promise<EmulatorSettingsStore> => {
  assertEmulatorSettingsFileSize(blob);
  return parseEmulatorSettingsExport(await blob.text());
};

const normalizeCoreOptionChoice = (raw: unknown): CachedCoreOptionChoice | undefined => {
  if (!isRecord(raw) || typeof raw.value !== "string") return undefined;
  const label = typeof raw.label === "string" ? raw.label : raw.value;
  return { label, value: raw.value };
};

const normalizeCoreOptionChoices = (raw: unknown): CachedCoreOptionChoice[] => {
  if (!Array.isArray(raw)) return [];
  const choices: CachedCoreOptionChoice[] = [];
  for (const item of raw) {
    const choice = normalizeCoreOptionChoice(item);
    if (choice) choices.push(choice);
  }
  return choices;
};

const normalizeCachedCoreOption = (raw: unknown): CachedCoreOption | undefined => {
  if (!isRecord(raw) || typeof raw.key !== "string" || !raw.key) return undefined;
  const defaultRaw = raw.defaultValue === undefined ? raw.default : raw.defaultValue;
  return {
    choices: normalizeCoreOptionChoices(raw.choices === undefined ? raw.values : raw.choices),
    defaultValue: typeof defaultRaw === "string" ? defaultRaw : "",
    key: raw.key,
    label: typeof raw.label === "string" ? raw.label : raw.key,
    restart: raw.restart === true,
  };
};

const normalizeCachedCoreOptions = (raw: unknown): CachedCoreOption[] => {
  if (!Array.isArray(raw)) return [];
  const options: CachedCoreOption[] = [];
  for (const item of raw) {
    const option = normalizeCachedCoreOption(item);
    if (option) options.push(option);
  }
  return options;
};

const normalizeCoreOptionsEntry = (raw: unknown): CachedCoreOptionsEntry | undefined => {
  if (!isRecord(raw)) return undefined;
  return {
    locale: typeof raw.locale === "string" ? raw.locale : "",
    options: normalizeCachedCoreOptions(raw.options),
  };
};

const normalizeCoreOptionsCatalog = (raw: unknown): EmulatorCoreOptionsCatalog => {
  const catalog: EmulatorCoreOptionsCatalog = {};
  if (!isRecord(raw)) return catalog;
  const source = isRecord(raw.entries) ? raw.entries : isRecord(raw.cores) ? raw.cores : raw;
  for (const [core, value] of Object.entries(source)) {
    const entry = normalizeCoreOptionsEntry(value);
    if (entry) catalog[core] = entry;
  }
  return catalog;
};

const readCoreOptionsCatalog = (storage?: EmulatorSettingsStorage): EmulatorCoreOptionsCatalog => {
  const target = resolveStorage(storage);
  const fallback = getCatalogMemory(target);
  if (fallback) return fallback;
  const result = readText(target, EMULATOR_CORE_OPTIONS_CACHE_KEY);
  if (!result.ok) {
    const catalog: EmulatorCoreOptionsCatalog = {};
    setCatalogMemory(target, catalog);
    return catalog;
  }
  const cached = catalogCache;
  if (cached && cached.storage === target && cached.raw === result.value) return cached.catalog;
  const parsed = result.value === null ? undefined : parseJson(result.value, "emulator core options cache");
  const catalog = normalizeCoreOptionsCatalog(parsed);
  catalogCache = { catalog, raw: result.value, storage: target };
  return catalog;
};

const saveCoreOptionsCatalog = (
  core: string,
  entry: { locale: string; options: readonly CachedCoreOption[]; storage?: EmulatorSettingsStorage },
): void => {
  if (!core.trim()) return;
  const target = resolveStorage(entry.storage);
  const current = readCoreOptionsCatalog(target);
  const next: EmulatorCoreOptionsCatalog = {
    ...current,
    [core]: { locale: entry.locale, options: normalizeCachedCoreOptions(entry.options) },
  };
  const serialized = JSON.stringify(next);
  const writeResult = writeText(target, EMULATOR_CORE_OPTIONS_CACHE_KEY, serialized);
  catalogCache = { catalog: next, raw: serialized, storage: target };
  if (writeResult.ok) clearCatalogMemory(target);
  else setCatalogMemory(target, next);
  for (const listener of catalogListeners) listener();
};

const isLegacyStorageKey = (key: string): boolean =>
  key === LEGACY_AUDIO_KEY ||
  key === LEGACY_PAD_KEY ||
  key === LEGACY_PLAYER_KEY ||
  (key.startsWith("ejs-") && key.endsWith("-settings"));

const notifySettingsListeners = () => {
  for (const listener of listeners) listener();
};

const notifyCatalogListeners = () => {
  for (const listener of catalogListeners) listener();
};

const handleStorageEvent = (event: Event) => {
  const key = (event as StorageEvent).key;
  if (key === null || key === EMULATOR_SETTINGS_STORAGE_KEY || isLegacyStorageKey(key)) {
    settingsCache = undefined;
    notifySettingsListeners();
  }
  if (key === null || key === EMULATOR_CORE_OPTIONS_CACHE_KEY) notifyCatalogListeners();
};

const attachStorageListener = () => {
  if (storageListenerAttached || typeof globalThis.addEventListener !== "function") return;
  globalThis.addEventListener("storage", handleStorageEvent);
  storageListenerAttached = true;
};

const releaseStorageListener = () => {
  if (!storageListenerAttached || listeners.size > 0 || catalogListeners.size > 0) return;
  if (typeof globalThis.removeEventListener === "function") {
    globalThis.removeEventListener("storage", handleStorageEvent);
  }
  storageListenerAttached = false;
};

const subscribeEmulatorSettings = (listener: () => void): (() => void) => {
  listeners.add(listener);
  attachStorageListener();
  return () => {
    listeners.delete(listener);
    releaseStorageListener();
  };
};

const subscribeCoreOptionsCatalog = (listener: () => void): (() => void) => {
  catalogListeners.add(listener);
  attachStorageListener();
  return () => {
    catalogListeners.delete(listener);
    releaseStorageListener();
  };
};

const useEmulatorSettings = (): EmulatorSettingsStore =>
  useSyncExternalStore(subscribeEmulatorSettings, readEmulatorSettings, () => SERVER_SETTINGS);

const useCoreOptionsCatalog = (): EmulatorCoreOptionsCatalog =>
  useSyncExternalStore(subscribeCoreOptionsCatalog, readCoreOptionsCatalog, () => EMPTY_CORE_OPTIONS_CATALOG);

export type { EmulatorGameMeta };
export {
  assertEmulatorSettingsFileSize,
  createEmulatorSettingsExport,
  importEmulatorSettings,
  migrateLegacyEmulatorStorage,
  parseEmulatorSettingsBlob,
  readCoreOptionsCatalog,
  readEmulatorSettings,
  replaceEmulatorControls,
  replaceEmulatorSettings,
  resetEmulatorScope,
  resetEmulatorSettingsCacheForTests,
  saveCoreOptionsCatalog,
  setEmulatorAspectRatio,
  setEmulatorAudio,
  setEmulatorControlBinding,
  setEmulatorGameCheats,
  setEmulatorOption,
  setEmulatorPadDirection,
  setEmulatorPadGlobal,
  setEmulatorPlayerPreferences,
  subscribeEmulatorSettings,
  useCoreOptionsCatalog,
  useEmulatorSettings,
};
