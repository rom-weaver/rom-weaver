import { cleanFileName, DEVICE_NAME, getFileNameSettings, REFUSED_CHARACTER } from "../../lib/file-name-rule.ts";

// File systems limit a name in bytes, not in UTF-16 units. The longest name a rename makes is a
// two-digit disc's two-digit track: `<game> (Disc 99) (Track 99).bin`.
const FILE_NAME_BYTE_LIMIT = 255;
const LONGEST_RENAMED_FILE_SUFFIX = " (Disc 99) (Track 99).bin";
const textEncoder = new TextEncoder();

/** These words end the planner error that asks for a game name. It happens for discs named only by number. */
const GAME_NAME_NEEDED = "Type a game name";

type GameNameProblem = "characters" | "dot" | "length" | "separators" | "windows";

/** What no game name can hold, even when the user keeps names as they are. */
const SEPARATOR_OR_CONTROL = /[/\\\p{Cc}]/u;

const checkCharacters = (name: string, allowsRefused: boolean): GameNameProblem | null => {
  if (allowsRefused) return SEPARATOR_OR_CONTROL.test(name) ? "separators" : null;
  if (REFUSED_CHARACTER.test(name)) return "characters";
  if (DEVICE_NAME.test(name)) return "windows";
  return name.endsWith(".") ? "dot" : null;
};

/**
 * Why a game name cannot name its playlist and renamed discs; null when it can.
 * Chrome refuses to write some names into a picked folder on every system, so `inFolder` checks
 * them even when the user keeps names as they are.
 */
const checkGameName = (name: string, { inFolder = false } = {}): GameNameProblem | null => {
  const trimmed = name.trim();
  if (!trimmed) return null;
  const problem = checkCharacters(trimmed, getFileNameSettings().keepNames && !inFolder);
  if (problem) return problem;
  if (textEncoder.encode(`${trimmed}${LONGEST_RENAMED_FILE_SUFFIX}`).length > FILE_NAME_BYTE_LIMIT) return "length";
  return null;
};

// Database titles name one disc of a game: `Final Fantasy VII (USA) (Disc 1)`.
const DISC_MARKER = /\s*\(Disc \d+(?: of \d+)?\)/gi;

/** A database title without its disc marker, as the database spells it. */
const gameTitle = (title: string) => title.replace(DISC_MARKER, "").trim();

/** The game's name from a database title, without its disc marker, cleaned to name a file. Empty when nothing usable is left. */
const gameNameFromTitle = (title: string) => {
  const name = cleanFileName(gameTitle(title));
  return checkGameName(name) ? "" : name;
};

export { checkGameName, GAME_NAME_NEEDED, gameNameFromTitle, gameTitle };
export type { GameNameProblem };
