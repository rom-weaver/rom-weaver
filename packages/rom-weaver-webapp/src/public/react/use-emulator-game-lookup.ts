import { useEffect, useState } from "react";
import { lookupExpectedRom } from "../../lib/apply/expected-rom-lookup.ts";
import { createLogger } from "../../lib/logging.ts";
import type { ParsedIdentifyCandidate, ParsedIdentifyLookupResult } from "../../types/identify.ts";
import type { EmulatorSessionEntry } from "./emulator-session-store.ts";

const logger = createLogger("emulator-game-lookup");

/** Larger games are looked up by their SHA-1 alone, so a disc is not read again while it plays. */
const MAX_READ_BYTES = 64 * 1024 * 1024;

type GameLookup = {
  /** Which game the databases say this is. Left out when they have no record of it. */
  identification?: ParsedIdentifyLookupResult;
  /** The game's own checksums, for a ROM small enough to read again. */
  rom?: ParsedIdentifyCandidate;
};

type LookupGame = Pick<EmulatorSessionEntry, "blob" | "checksum" | "fileName" | "saveIds">;

const knownGame = (result: ParsedIdentifyLookupResult | undefined) =>
  result && result.status !== "unknown" ? result : undefined;

const lookUpGame = async (
  { blob, checksum, fileName }: { blob: Blob | undefined; checksum: string; fileName: string },
  signal: AbortSignal,
): Promise<GameLookup> => {
  if (blob && blob.size <= MAX_READ_BYTES) {
    // Read as Identify reads it, because a database can list the ROM without its header.
    const { identifyRom } = await import("../../platform/browser/browser-api.ts");
    const { candidates } = await identifyRom(blob, fileName, { interactiveSelectionEnabled: false, signal });
    const rom = candidates.find(({ checksums }) => checksums.sha1?.toLowerCase() === checksum);
    if (rom) return { identification: knownGame(rom), rom };
  }
  return { identification: knownGame(await lookupExpectedRom({ checksums: { sha1: checksum } }, { signal })) };
};

/** Identifies the loaded game. It runs beside the player, so it never delays the start. */
const useEmulatorGameLookup = ({
  blob,
  checksum,
  fileName,
  saveIds,
}: LookupGame): GameLookup & { pending: boolean } => {
  // The ID that a disc's formats share names its save, not its bytes, so no database lists it.
  const sha1 = saveIds ? undefined : checksum?.toLowerCase();
  const [found, setFound] = useState<{ lookup: GameLookup; sha1: string }>();
  useEffect(() => {
    if (!sha1) return undefined;
    const controller = new AbortController();
    const finish = (lookup: GameLookup) => {
      if (!controller.signal.aborted) setFound({ lookup, sha1 });
    };
    setFound(undefined);
    lookUpGame({ blob, checksum: sha1, fileName }, controller.signal)
      .then(finish)
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        logger.warn("could not identify the game", { message: error instanceof Error ? error.message : String(error) });
        finish({});
      });
    return () => controller.abort();
  }, [blob, fileName, sha1]);
  const lookup = found && found.sha1 === sha1 ? found.lookup : undefined;
  return { ...lookup, pending: Boolean(sha1) && !lookup };
};

export { useEmulatorGameLookup };
