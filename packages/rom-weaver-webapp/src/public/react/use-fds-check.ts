import { useEffect, useState } from "react";
import { fdsStartOf, hasFdsDiskSignature } from "./components/emulatorjs.ts";

/** The FDS start of the shown game, once its bytes are checked. */
const currentFdsStart = (
  game: { fileName?: string; platform?: string } | null | undefined,
  blob: Blob | null | undefined,
  fdsBytes: { blob: Blob; isFds: boolean } | null,
) => (blob && game && fdsBytes?.blob === blob ? fdsStartOf(game, fdsBytes.isFds) : undefined);

/**
 * Checks the shown game's bytes for an FDS disk signature. Apply can hand over a headerless FDS image under any
 * output name, so the bytes decide as well.
 */
const useFdsCheck = (currentGame: { fileName?: string; platform?: string } | null, currentBlob: Blob | null) => {
  const [fdsBytes, setFdsBytes] = useState<{ blob: Blob; isFds: boolean } | null>(null);
  useEffect(() => {
    if (!currentBlob) {
      setFdsBytes(null);
      return undefined;
    }
    let cancelled = false;
    void hasFdsDiskSignature(currentBlob)
      .catch(() => false)
      .then((isFds) => {
        if (!cancelled) setFdsBytes({ blob: currentBlob, isFds });
      });
    return () => {
      cancelled = true;
    };
  }, [currentBlob]);
  const fdsChecking = Boolean(currentBlob && fdsBytes?.blob !== currentBlob);
  const fdsStart = currentFdsStart(currentGame, currentBlob, fdsBytes);
  return { fdsChecking, fdsStart, invalidFds: fdsStart === "refused" };
};

export { useFdsCheck };
