import type { MessageId } from "../../presentation/localization/catalog.ts";
import { getEmulatorJsCore } from "./components/emulatorjs.ts";
import { hasKnownExtension, isArchiveFileName, isRomFileName } from "./file-classification.ts";
import { TRIM_DUMP_EXTENSIONS } from "./trim-supported-files.ts";

/**
 * What the drop chooser offers for one ROM, by name alone: every job that works for the file, the
 * likeliest first, and none that would fail. Free of React so it is unit-testable.
 */

type RomChoiceView = "convert" | "extract" | "identify" | "patcher" | "test" | "trim";
type RomChoice = { label: MessageId; note: MessageId; view: RomChoiceView };

/** Archives of any file, unlike the containers that hold one ROM or disc. */
const PLAIN_ARCHIVE = /\.(?:zipx?|7z|rar|tar|tgz|tbz2|txz|gz|bz2|xz|zst|lz4)$/i;
/** Raw files with a compressed container of their own: CHD, RVZ, or Z3DS. */
const COMPRESSIBLE = /\.(?:3ds|cci|cxi|gcm|iso)$/i;
/** Install packages, which Convert unwraps to a raw ROM like a container. */
const CIA = /\.cia$/i;
/** Padded dumps Trim can shorten. An ISO is left out: Trim takes only Xbox discs, and most are not. */
const TRIMMABLE = TRIM_DUMP_EXTENSIONS.filter((extension) => extension !== "iso");
/** Names that belong to a system no bundled core plays. */
const NO_CORE = /\.(?:cia|zcia|wbfs|nfs|msx|mx1|mx2|j64|jag|col|cv|sv|int)$/i;
/** Images outside the ROM list whose contents still name a core. */
const CONTENT_DETECTED = /\.(?:mdf|sgb)$/i;
/** Cartridge dumps, whose cheat codes Apply can write into the ROM. */
const TAKES_CHEATS = /\.(?:gba?|gbc|nes|sfc|smc|gen|md|gg|sms)$/i;

const DISC_MARKER = /(?<![a-z0-9])dis[ck][ _-]*(\d+)/i;
/** A `CD` marker. `CD32` and `CD 32X` name a platform, not a disc. */
const CD_MARKER = /(?<![a-z0-9])cd[ _-]*(?!32(?!\d))(\d+)/i;

/** Only a ROM or non-RAR archive whose name leaves a core possible can play. */
const canPlay = (name: string) => {
  if (getEmulatorJsCore(undefined, name)) return true;
  if (NO_CORE.test(name)) return false;
  if (CONTENT_DETECTED.test(name) || isRomFileName(name)) return true;
  return isArchiveFileName(name) && !/\.rar$/i.test(name);
};

/** Whether the names are the numbered discs of one game: `Game (Disc 1).chd` and `Game (Disc 2).chd`. */
const isDiscSet = (names: readonly string[]): boolean => {
  if (names.length < 2) return false;
  const numbers = new Set<number>();
  const games = new Set<string>();
  for (const name of names) {
    const marker = DISC_MARKER.exec(name) ?? CD_MARKER.exec(name);
    if (!marker) return false;
    numbers.add(Number(marker[1]));
    games.add(name.slice(0, marker.index).trim().toLowerCase());
  }
  return games.size === 1 && numbers.size === names.length;
};

/**
 * The jobs for one ROM. `convertsAsDisc` marks a set the disc planner already accepted, such as a
 * cue sheet with its tracks, which one name cannot show. A set of files skips the jobs that take one.
 */
const planRomChoices = (names: readonly string[], convertsAsDisc = false): RomChoice[] => {
  const name = names.length === 1 ? (names[0] ?? "") : "";
  const isPlainArchive = PLAIN_ARCHIVE.test(name);
  const unpacks = !isPlainArchive && (isArchiveFileName(name) || CIA.test(name));
  const choices: RomChoice[] = [
    {
      label: "ui.drop.choicePatch",
      note: TAKES_CHEATS.test(name) ? "ui.drop.notePatchOrCheats" : "ui.drop.notePatch",
      view: "patcher",
    },
    ...(names.every(canPlay)
      ? [{ label: "ui.drop.routeTest", note: "ui.drop.noteTestRom", view: "test" } as const]
      : []),
  ];
  if (unpacks || convertsAsDisc || COMPRESSIBLE.test(name)) {
    choices.unshift({
      label: "ui.drop.routeConvert",
      note: unpacks ? "ui.drop.noteConvertUnpack" : "ui.drop.noteConvertShrink",
      view: "convert",
    });
  }
  if (isPlainArchive) choices.push({ label: "ui.drop.choiceUnpack", note: "ui.drop.noteUnpack", view: "extract" });
  if (name) choices.push({ label: "ui.drop.choiceIdentify", note: "ui.drop.noteIdentify", view: "identify" });
  if (hasKnownExtension(name, TRIMMABLE))
    choices.push({ label: "ui.drop.choiceTrim", note: "ui.drop.noteTrim", view: "trim" });
  return choices;
};

export { canPlay, isDiscSet, planRomChoices };
