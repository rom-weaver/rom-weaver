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
import { readEmulatorGameKey } from "./emulator-game-key.ts";
import { EmulatorPlayerNotice } from "./emulator-player-notice.tsx";
import { PS2_CORE } from "./emulatorjs.ts";

const logger = createLogger("emulator-save-offer");

/** The offer lists the newest saves, because a visitor who tests many hacks can have dozens. */
const MAX_OFFERED_SAVES = 5;

type SaveOffer = {
  entryId: string;
  saves: EmulatorSaveSource[];
  /** The row over the picture was dismissed, closed by itself, or never asked. The menu still lists the saves. */
  hidden?: boolean;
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
    if (core === PS2_CORE) return undefined;
    if (!(blob && core && id && saveId)) return undefined;
    let current = true;
    const findOffer = async () => {
      const gameKey = await readEmulatorGameKey({ blob, core, gameCode });
      if (gameKey) await rememberEmulatorGameKey(saveId, gameKey);
      const saves = await findSavesOfOtherVersions({ gameId: saveId, gameKey, sourceId: sourceSha1?.toLowerCase() });
      if (current && saves.length) setOffer({ entryId: id, hidden: hasLoadedSaveRef.current, saves });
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

/** A row over the running game offers a copy and can undo it. The menu lists the same copies. */
const EmulatorSaveOffer = ({
  disabled,
  game,
  onFailed,
  onSaveChanged,
  onDismissed,
  playerFrame,
  menuSlot,
  saveId,
}: {
  disabled: boolean;
  game: SaveOfferGame | null;
  onFailed: (reason: unknown, action: "copy" | "undo") => void;
  /** The stored save changed, so the caller MUST restart the game. */
  onSaveChanged: (entryId: string) => void;
  /** Runs when the question goes unanswered. The menu still answers it. */
  onDismissed?: () => void;
  /** The element over the picture. It can go away while this component stays. */
  playerFrame: Element | null;
  /** Where the menu shows the copies, while its in-game save section is open. */
  menuSlot?: Element | null;
  saveId: string | undefined;
}) => {
  const localizer = useUiLocalizer();
  const { offer, setOffer } = useEmulatorSaveOffer(game, saveId);
  const [busy, setBusy] = useState(false);
  if (!(game && offer && saveId)) return null;
  const { entryId, hidden, saves } = offer;
  // A save that the visitor dropped since the copy is what the game plays now.
  const copied = offer.copied?.revision === (game.savePreviewRevision ?? 0) ? offer.copied : undefined;
  const dismiss = () => {
    setOffer({ entryId, hidden: true, saves });
    if (!copied) onDismissed?.();
  };
  // The visitor can dismiss the offer, or load another game, while a copy runs.
  const updateOffer = (change: Pick<SaveOffer, "copied" | "hidden">) =>
    setOffer((current) => (current?.entryId === entryId ? { ...current, copied: undefined, ...change } : current));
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
  const copy = (source: EmulatorSaveSource) =>
    run("copy", async () => {
      // A copy from the menu brings the row back. A dismissal while it runs still holds.
      updateOffer({ hidden: false });
      const outcome = await copyEmulatorSaveSram({ from: source.gameId, label: game.fileName, to: saveId });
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
  // The row stays while a copy or an Undo runs.
  const rowSubject = busy ? undefined : `${entryId}:${copied?.revision}`;

  const copyButton = (source: EmulatorSaveSource, className: string) => (
    <button
      aria-label={localizer.message("ui.test.saveOffer.copyNamed", { fileName: source.label })}
      className={className}
      disabled={isDisabled}
      onClick={() => void copy(source)}
      type="button"
    >
      {localizer.message("ui.test.saveOffer.copy")}
    </button>
  );
  const menuList =
    menuSlot &&
    createPortal(
      <>
        <h4>{localizer.message("ui.player.otherVersions")}</h4>
        <p>{localizer.message("ui.player.otherVersionsNote")}</p>
        {saves.map((source) => (
          <div className="emulator-menu-row" key={source.gameId}>
            <span className="emulator-menu-name">
              <span>
                <code>{source.label}</code>
                <small>{localizer.message("ui.test.saveOffer.source", describe(source))}</small>
              </span>
            </span>
            {copyButton(source, "btn slim")}
          </div>
        ))}
      </>,
      menuSlot,
    );
  const offerRow = () => {
    // A row the visitor dismissed stays away. So does a question that a dropped save has answered.
    if (!playerFrame || hidden || (offer.copied && !copied)) return null;
    if (copied) return copiedRow(playerFrame);
    return questionRow(playerFrame);
  };
  const copiedRow = (frame: Element) =>
    createPortal(
      <EmulatorPlayerNotice id="emulator-save-offer" onDismiss={dismiss} subject={rowSubject}>
        <span className="emulator-save-offer-text">
          <b>{localizer.message("ui.test.saveOffer.copied.summary", { fileName: copied?.fileName ?? "" })}</b>
          <span>{localizer.message("ui.test.saveOffer.copied.detail")}</span>
        </span>
        <button
          className="btn slim ghost"
          disabled={isDisabled}
          onClick={() => copied && void undo(copied.undo)}
          type="button"
        >
          {localizer.message("ui.test.saveOffer.undo")}
        </button>
      </EmulatorPlayerNotice>,
      frame,
    );
  const questionRow = (frame: Element) => {
    const offered = saves.slice(0, MAX_OFFERED_SAVES);
    const title = (
      <b>{localizer.message(offered.length > 1 ? "ui.test.saveOffer.summaryMany" : "ui.test.saveOffer.summary")}</b>
    );
    return createPortal(
      <EmulatorPlayerNotice id="emulator-save-offer" onDismiss={dismiss} subject={rowSubject}>
        {offered.length > 1 ? title : null}
        <ul>
          {offered.map((source) => (
            <li key={source.gameId}>
              <span className="emulator-save-offer-text">
                {offered.length > 1 ? null : title}
                <span>{localizer.message("ui.test.saveOffer.source", describe(source))}</span>
              </span>
              {copyButton(source, "btn slim primary")}
            </li>
          ))}
        </ul>
      </EmulatorPlayerNotice>,
      frame,
    );
  };
  return (
    <>
      {offerRow()}
      {menuList}
    </>
  );
};

export { EmulatorSaveOffer };
