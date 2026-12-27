import { useEffect, useState } from "react";
import { createLogger } from "../../../lib/logging.ts";
import {
  copyEmulatorSaveSram,
  type EmulatorSaveSource,
  findSavesOfOtherVersions,
  rememberEmulatorGameKey,
} from "../../../storage/browser/emulator-saves.ts";
import type { EmulatorSessionEntry } from "../emulator-session-store.ts";
import { useUiLocalizer } from "../settings-context.tsx";
import { useLatestRef } from "../use-latest-ref.ts";
import { Notice } from "./ds/feedback.tsx";
import { readEmulatorGameKey } from "./emulator-game-key.ts";
import { PS2_CORE } from "./emulatorjs.ts";

const logger = createLogger("emulator-save-offer");

/** The offer lists the newest saves, because a visitor who tests many hacks can have dozens. */
const MAX_OFFERED_SAVES = 5;

type SaveOffer = {
  entryId: string;
  saves: EmulatorSaveSource[];
  /** The save that the visitor chose, when the game stored a save of its own after the offer appeared. */
  replacement?: EmulatorSaveSource;
};

type SaveOfferGame = Pick<
  EmulatorSessionEntry,
  "blob" | "core" | "fileName" | "gameCode" | "id" | "savePreviewRevision" | "sourceSha1"
>;

/** Looks for saves of other versions of the loaded game. It runs beside the player, so it never delays the start. */
const useEmulatorSaveOffer = (game: SaveOfferGame | null, saveId: string | undefined) => {
  const [offer, setOffer] = useState<SaveOffer>();
  const { blob, core, gameCode, id, savePreviewRevision, sourceSha1 } = game ?? {};
  // A save that came with the ROM is what the visitor wants to play.
  const hasLoadedSaveRef = useLatestRef(!!savePreviewRevision);
  useEffect(() => {
    setOffer(undefined);
    // Every PS2 game already shares one memory card.
    if (!(blob && core && id && saveId) || core === PS2_CORE) return undefined;
    let current = true;
    const findOffer = async () => {
      const gameKey = await readEmulatorGameKey({ blob, core, gameCode });
      if (gameKey) await rememberEmulatorGameKey(saveId, gameKey);
      if (hasLoadedSaveRef.current) return;
      const saves = await findSavesOfOtherVersions({ gameId: saveId, gameKey, sourceId: sourceSha1?.toLowerCase() });
      if (current && saves.length) setOffer({ entryId: id, saves: saves.slice(0, MAX_OFFERED_SAVES) });
    };
    void findOffer().catch((error: unknown) => {
      logger.warn("could not look for saves of other versions", {
        message: error instanceof Error ? error.message : String(error),
      });
    });
    return () => {
      current = false;
    };
  }, [blob, core, gameCode, hasLoadedSaveRef, id, saveId, sourceSha1]);
  return { offer: offer && offer.entryId === id ? offer : undefined, setOffer };
};

const EmulatorSaveOffer = ({
  disabled,
  game,
  onCopied,
  onFailed,
  saveId,
}: {
  disabled: boolean;
  game: SaveOfferGame | null;
  onCopied: (entryId: string) => void;
  onFailed: (reason: unknown) => void;
  saveId: string | undefined;
}) => {
  const localizer = useUiLocalizer();
  const { offer, setOffer } = useEmulatorSaveOffer(game, saveId);
  const [copying, setCopying] = useState(false);
  if (!(game && offer && saveId)) return null;
  const dismiss = () => setOffer(undefined);
  const copy = async (source: EmulatorSaveSource, replace = false) => {
    setCopying(true);
    try {
      const outcome = await copyEmulatorSaveSram(
        { from: source.gameId, label: game.fileName, to: saveId },
        { replace },
      );
      if (outcome === "exists") {
        // The visitor can dismiss the offer, or load another game, while the copy runs.
        setOffer((current) => (current?.entryId === offer.entryId ? { ...current, replacement: source } : current));
        return;
      }
      dismiss();
      onCopied(offer.entryId);
    } catch (reason) {
      onFailed(reason);
    } finally {
      setCopying(false);
    }
  };
  const { replacement } = offer;
  if (replacement) {
    return (
      <Notice className="emulator-save-offer" id="emulator-save-offer" level="warn" onDismiss={dismiss}>
        <span className="emulator-save-offer-text">
          <b>{localizer.message("ui.test.saveOffer.exists.summary")}</b>
          <span className="emulator-save-offer-detail">
            {localizer.message("ui.test.saveOffer.exists.detail", { fileName: replacement.label })}
          </span>
        </span>
        <span className="emulator-save-offer-actions">
          <button
            className="btn slim danger"
            disabled={disabled || copying}
            onClick={() => void copy(replacement, true)}
            type="button"
          >
            {localizer.message("ui.test.saveOffer.exists.replace")}
          </button>
          <button className="btn slim ghost" disabled={copying} onClick={dismiss} type="button">
            {localizer.message("ui.test.saveOffer.exists.keep")}
          </button>
        </span>
      </Notice>
    );
  }
  return (
    <Notice className="emulator-save-offer" id="emulator-save-offer" level="info" onDismiss={dismiss}>
      <span className="emulator-save-offer-text">
        <b>{localizer.message("ui.test.saveOffer.summary")}</b>
        <span className="emulator-save-offer-detail">{localizer.message("ui.test.saveOffer.detail")}</span>
      </span>
      <ul>
        {offer.saves.map((source) => (
          <li key={source.gameId}>
            <span>
              <span className="mono">{source.label}</span>
              <span className="emulator-save-offer-detail">
                {localizer.message("ui.test.saveOffer.savedAt", {
                  date: new Date(source.updatedAt).toLocaleString(localizer.locale, {
                    dateStyle: "medium",
                    timeStyle: "short",
                  }),
                })}
              </span>
            </span>
            <button
              aria-label={localizer.message("ui.test.saveOffer.copyNamed", { fileName: source.label })}
              className="btn slim primary"
              disabled={disabled || copying}
              onClick={() => void copy(source)}
              type="button"
            >
              {localizer.message("ui.test.saveOffer.copy")}
            </button>
          </li>
        ))}
      </ul>
    </Notice>
  );
};

export { EmulatorSaveOffer };
