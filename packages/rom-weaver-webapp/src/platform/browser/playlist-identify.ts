import { createLogger } from "../../lib/logging.ts";
import { findTrackFiles } from "../../storage/browser/playlist-disc-tracks.ts";
import { gameNameFromTitle } from "../../storage/browser/playlist-game-name.ts";
import type { ParsedIdentifyCandidate } from "../../types/identify.ts";
import type { PlaylistSourceFile } from "./browser-playlist-api.ts";

const logger = createLogger("playlist-identify");

type IdentifyPlaylistDiscRequest = {
  files: readonly PlaylistSourceFile[];
  /** The `path` of the disc file to identify: the game's first disc. */
  discPath: string;
  signal?: AbortSignal;
};

type PlaylistDiscIdentity = {
  /** What the Identify drawer shows; absent when the database could not be read. */
  identification?: ParsedIdentifyCandidate;
  /** The game's name from the database; empty when it holds no single match. */
  name: string;
};

const NO_IDENTITY: PlaylistDiscIdentity = { name: "" };

/**
 * Identifies the disc at `discPath`. The match names the game, so a disc of any number does. The
 * name is empty when the database holds no single match or cannot be read.
 */
const identifyPlaylistDisc = async ({
  discPath,
  files,
  signal,
}: IdentifyPlaylistDiscRequest): Promise<PlaylistDiscIdentity> => {
  const sheet = files.find((entry) => entry.path === discPath);
  if (!sheet) return NO_IDENTITY;
  try {
    const { identifyRom } = await import("./browser-api.ts");
    const companionFiles = (await findTrackFiles(sheet, files)).map((track) => track.file);
    const result = await identifyRom(sheet.file, sheet.file.name, { companionFiles, signal });
    const matched = result.candidates.filter(
      (candidate) => candidate.status === "matched" || candidate.status === "ambiguous",
    );
    const titles = matched.flatMap((candidate) => candidate.matches.map((match) => gameNameFromTitle(match.name)));
    const names = new Set(titles);
    logger.debug("identified the playlist's game", { discPath, names: [...names], status: result.status });
    const [name] = names;
    return { identification: matched[0] ?? result.candidates[0], name: names.size === 1 && name ? name : "" };
  } catch (error) {
    if (!signal?.aborted) logger.warn("could not identify the playlist's game", { discPath, error });
    return NO_IDENTITY;
  }
};

export { identifyPlaylistDisc, type PlaylistDiscIdentity };
