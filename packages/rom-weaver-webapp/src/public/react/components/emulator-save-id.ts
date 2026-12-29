import { createLogger } from "../../../lib/logging.ts";
import { adoptEmulatorSave, listEmulatorSaveSha1s } from "../../../storage/browser/emulator-saves.ts";
import { hashString } from "./emulator-document.ts";

const logger = createLogger("emulator-save-id");

/** EmulatorJS keeps a game's controls and options under `ejs-<gameID>-<core>-<gameName>-settings`. */
const SETTINGS_KEY = /^ejs-\d+-(.+)-([a-f0-9]{40})(\.[a-z0-9]+)?-settings$/;

const listSettings = () =>
  Object.keys(localStorage).flatMap((key) => {
    const match = key.match(SETTINGS_KEY);
    return match ? [{ core: match[1], extension: match[3] ?? "", id: match[2], key }] : [];
  });

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

const copySettings = (previousIds: readonly string[], sharedId: string) => {
  for (const { core, extension, id, key } of listSettings()) {
    if (!(id && previousIds.includes(id))) continue;
    const next = `ejs-${hashString(sharedId)}-${core}-${sharedId}${extension}-settings`;
    const value = localStorage.getItem(key);
    if (value !== null && localStorage.getItem(next) === null) localStorage.setItem(next, value);
  }
};

const hasSettingsOfOtherGames = (sharedId: string): boolean => {
  try {
    return listSettings().some(({ id }) => id !== sharedId);
  } catch (error) {
    logger.debug("EmulatorJS settings cannot be read", { message: errorMessage(error) });
    return false;
  }
};

/**
 * The ID that names a disc's save. Every format of the disc shares `sharedId`, but a save from before that has an
 * ID of its own, listed by `readSaveIds`. A lone earlier save moves to the shared ID. A file whose earlier save
 * would replace another format's save keeps its own ID, so neither save is lost.
 *
 * `readSaveIds` can read megabytes of the disc, so it runs only when something from another ID is stored.
 * `keepShared` uses `sharedId` whenever it has a save of its own.
 */
const resolveEmulatorSaveId = async (
  sharedId: string,
  readSaveIds: () => Promise<string[]>,
  { keepShared = false }: { keepShared?: boolean } = {},
): Promise<string> => {
  let ownIds: string[] = [];
  let saveId = sharedId;
  try {
    const stored = await listEmulatorSaveSha1s();
    const hasOtherSaves = stored.some((id) => id !== sharedId);
    if (!(hasOtherSaves || hasSettingsOfOtherGames(sharedId))) return sharedId;
    ownIds = (await readSaveIds()).filter((id) => id !== sharedId);
    const saved = keepShared && stored.includes(sharedId) ? [] : ownIds.filter((id) => stored.includes(id));
    // A failed move leaves the earlier save where it is, so the game goes on using it there.
    saveId = saved[0] ?? sharedId;
    saveId = await adoptEmulatorSave(sharedId, saved);
  } catch (error) {
    logger.warn("could not look up an earlier save of this disc", { message: errorMessage(error), sharedId });
  }
  if (saveId !== sharedId) return saveId;
  try {
    copySettings(ownIds, sharedId);
  } catch (error) {
    logger.warn("could not copy the EmulatorJS settings", { message: errorMessage(error), sharedId });
  }
  return sharedId;
};

export { resolveEmulatorSaveId };
