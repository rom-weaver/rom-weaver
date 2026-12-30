import { useCallback, useEffect, useState } from "react";
import { createEmulatorGameUrl, revokeEmulatorGameUrl } from "./emulator-game-urls.ts";
import type { EmulatorSessionEntry } from "./emulator-session-store.ts";

/** The object URLs that the current player reads its game and MSU-1 pack from. */
const useEmulatorGameUrl = ({
  currentBlob,
  msu1Pack,
  pendingMsu1Files,
  savePreviewRevision,
}: {
  currentBlob: Blob | null;
  msu1Pack: EmulatorSessionEntry["msu1Pack"];
  pendingMsu1Files: EmulatorSessionEntry["pendingMsu1Files"];
  savePreviewRevision: number;
}) => {
  // Bumped to mount a fresh player for a setting the core reads only as it starts.
  const [playerRestarts, setPlayerRestarts] = useState(0);
  const restartPlayer = useCallback(() => setPlayerRestarts((count) => count + 1), []);
  const [gameUrlState, setGameUrlState] = useState<{
    blob: Blob;
    msu1Files?: Record<string, string>;
    pack: typeof msu1Pack;
    restarts: number;
    revision: number;
    url: string;
  } | null>(null);
  const isMountedPlayerCurrent =
    gameUrlState?.blob === currentBlob &&
    gameUrlState?.restarts === playerRestarts &&
    gameUrlState?.revision === savePreviewRevision;
  // A pack that is still read holds back a new player. A running one stays, so a failed read leaves it alone.
  const awaitsPack = Boolean(pendingMsu1Files) && !isMountedPlayerCurrent;
  // Each mount gets its own object URL: EmulatorJS revokes the game URL it is
  // handed after reading it, so a URL stored on the entry would be dead by the
  // second play.
  useEffect(() => {
    if (awaitsPack || !currentBlob || typeof URL === "undefined" || typeof URL.createObjectURL !== "function") {
      setGameUrlState(null);
      return undefined;
    }
    const sidecars = msu1Pack?.plan.files.map(({ name }, index) => {
      const source = msu1Pack.sources[index];
      if (!source) throw new Error(`The planned MSU-1 file ${name} is missing its source.`);
      return { name, source };
    });
    const url = createEmulatorGameUrl(currentBlob);
    const msu1Files =
      sidecars && Object.fromEntries(sidecars.map(({ name, source }) => [`/${name}`, createEmulatorGameUrl(source)]));
    setGameUrlState({
      blob: currentBlob,
      msu1Files,
      pack: msu1Pack,
      restarts: playerRestarts,
      revision: savePreviewRevision,
      url,
    });
    return () => {
      revokeEmulatorGameUrl(url);
      for (const source of Object.values(msu1Files ?? {})) revokeEmulatorGameUrl(source);
    };
  }, [awaitsPack, currentBlob, msu1Pack, playerRestarts, savePreviewRevision]);
  const gameUrl = !awaitsPack && isMountedPlayerCurrent && gameUrlState?.pack === msu1Pack ? gameUrlState.url : null;
  return { awaitsPack, gameUrl, msu1Files: gameUrlState?.msu1Files, restartPlayer };
};

export { useEmulatorGameUrl };
