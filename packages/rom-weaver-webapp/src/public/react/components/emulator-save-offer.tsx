import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { createLogger } from "../../../lib/logging.ts";
import {
  copyEmulatorSaveSram,
  type EmulatorSaveCopy,
  type EmulatorSaveSource,
  findSavesOfOtherVersions,
  rememberEmulatorGameKey,
  undoEmulatorSaveCopy,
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
  /** The copy that the game plays since it restarted at this save revision. */
  copied?: { fileName: string; revision: number; undo: EmulatorSaveCopy };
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

/** The day of a save, with the year only when it is not this year. */
const formatSaveDate = (updatedAt: number, locale: string) => {
  const date = new Date(updatedAt);
  const year = date.getFullYear() === new Date().getFullYear() ? undefined : "numeric";
  return date.toLocaleDateString(locale, { day: "numeric", month: "short", year });
};

/** A row over the top of the running game that offers a copy, asks before it overwrites a save, and can undo it. */
const EmulatorSaveOffer = ({
  disabled,
  game,
  onFailed,
  onSaveChanged,
  playerFrame,
  saveId,
}: {
  disabled: boolean;
  game: SaveOfferGame | null;
  onFailed: (reason: unknown, action: "copy" | "undo") => void;
  /** The stored save changed, so the caller MUST restart the game. */
  onSaveChanged: (entryId: string) => void;
  /** The element that holds the player. It goes away while the game restarts, and this component stays. */
  playerFrame: Element | null;
  saveId: string | undefined;
}) => {
  const localizer = useUiLocalizer();
  const { offer, setOffer } = useEmulatorSaveOffer(game, saveId);
  const [busy, setBusy] = useState(false);
  if (!(game && offer && playerFrame && saveId)) return null;
  const { copied, entryId, replacement, saves } = offer;
  // A save that the visitor dropped since the copy is what the game plays now.
  if (copied && copied.revision !== (game.savePreviewRevision ?? 0)) return null;
  const dismiss = () => setOffer(undefined);
  // The visitor can dismiss the offer, or load another game, while a copy runs.
  const updateOffer = (change: Pick<SaveOffer, "copied" | "replacement">) =>
    setOffer((current) => (current?.entryId === entryId ? { entryId, saves, ...change } : current));
  const run = async (action: "copy" | "undo", change: () => Promise<void>) => {
    setBusy(true);
    try {
      await change();
    } catch (reason) {
      onFailed(reason, action);
    } finally {
      setBusy(false);
    }
  };
  const copy = (source: EmulatorSaveSource, replace = false) =>
    run("copy", async () => {
      const outcome = await copyEmulatorSaveSram(
        { from: source.gameId, label: game.fileName, to: saveId },
        { replace },
      );
      if (outcome === "exists") {
        updateOffer({ replacement: source });
        return;
      }
      updateOffer({
        copied: { fileName: source.label, revision: (game.savePreviewRevision ?? 0) + 1, undo: outcome },
      });
      onSaveChanged(entryId);
    });
  const undo = (saveCopy: EmulatorSaveCopy) =>
    run("undo", async () => {
      await undoEmulatorSaveCopy(saveCopy);
      updateOffer({});
      onSaveChanged(entryId);
    });
  const describe = (source: EmulatorSaveSource) => ({
    date: formatSaveDate(source.updatedAt, localizer.locale),
    fileName: source.label,
  });
  const isDisabled = disabled || busy;

  if (copied) {
    return createPortal(
      <Notice className="emulator-save-offer" id="emulator-save-offer" level="info" onDismiss={dismiss}>
        <span className="emulator-save-offer-text">
          <b>{localizer.message("ui.test.saveOffer.copied.summary", { fileName: copied.fileName })}</b>
          <span>{localizer.message("ui.test.saveOffer.copied.detail")}</span>
        </span>
        <button className="btn slim ghost" disabled={isDisabled} onClick={() => void undo(copied.undo)} type="button">
          {localizer.message("ui.test.saveOffer.undo")}
        </button>
      </Notice>,
      playerFrame,
    );
  }
  if (replacement) {
    return createPortal(
      <Notice
        className="emulator-save-offer"
        dismissLabel={localizer.message("ui.common.cancel")}
        id="emulator-save-offer"
        level="warn"
        onDismiss={dismiss}
      >
        <span className="emulator-save-offer-text">
          <b>{localizer.message("ui.test.saveOffer.exists.summary")}</b>
          <span>{localizer.message("ui.test.saveOffer.exists.detail", describe(replacement))}</span>
        </span>
        <button
          className="btn slim danger"
          disabled={isDisabled}
          onClick={() => void copy(replacement, true)}
          type="button"
        >
          {localizer.message("ui.test.saveOffer.exists.replace")}
        </button>
      </Notice>,
      playerFrame,
    );
  }
  const title = (
    <b>{localizer.message(saves.length > 1 ? "ui.test.saveOffer.summaryMany" : "ui.test.saveOffer.summary")}</b>
  );
  return createPortal(
    <Notice className="emulator-save-offer" id="emulator-save-offer" level="info" onDismiss={dismiss}>
      {saves.length > 1 ? title : null}
      <ul>
        {saves.map((source) => (
          <li key={source.gameId}>
            <span className="emulator-save-offer-text">
              {saves.length > 1 ? null : title}
              <span>{localizer.message("ui.test.saveOffer.source", describe(source))}</span>
            </span>
            <button
              aria-label={localizer.message("ui.test.saveOffer.copyNamed", { fileName: source.label })}
              className="btn slim primary"
              disabled={isDisabled}
              onClick={() => void copy(source)}
              type="button"
            >
              {localizer.message("ui.test.saveOffer.copy")}
            </button>
          </li>
        ))}
      </ul>
    </Notice>,
    playerFrame,
  );
};

export { EmulatorSaveOffer };
