import type { RefCallback } from "react";
import { identifyRecordChecks } from "../../lib/identify/identify-record-checks.ts";
import { uniqueIdentifyDisplayNames } from "../../presentation/identify-title.ts";
import { abbreviatePlatform } from "../../presentation/platform-abbreviations.ts";
import type { ParsedIdentifyLookupResult } from "../../types/identify.ts";
import { resolveRomCardState } from "./apply-rom-expectations.ts";
import { ChecksumRow } from "./components/ds/checksum-list.tsx";
import { ExtractName } from "./components/ds/extraction-tree.tsx";
import { FileCard } from "./components/ds/file-card.tsx";
import { RomInputPanels } from "./components/ds/rom-input-panels.tsx";
import type { EmulatorSessionEntry } from "./emulator-session-store.ts";
import { useUiLocalizer } from "./settings-context.tsx";
import { useEmulatorGameLookup } from "./use-emulator-game-lookup.ts";

const gameTitle = (identification: ParsedIdentifyLookupResult | undefined) =>
  identification?.status === "matched" ? uniqueIdentifyDisplayNames(identification.matches)[0] : undefined;

const systemTag = ({ core, platform }: Pick<EmulatorSessionEntry, "core" | "platform">) =>
  platform ? abbreviatePlatform(platform) : core?.toUpperCase();

/** The card's drawers. The one panel stays mounted through the lookup, so an open drawer keeps its focus. */
const GameChecks = ({
  game,
  lookup,
}: {
  game: EmulatorSessionEntry;
  lookup: ReturnType<typeof useEmulatorGameLookup>;
}) => {
  const localizer = useUiLocalizer();
  const { checksum, saveIds } = game;
  const { identification, pending, rom } = lookup;
  const loadedChecksums = checksum && !saveIds ? { sha1: checksum } : undefined;
  return (
    <RomInputPanels
      identification={identification}
      identifyPending={pending}
      info={{
        bytes: rom?.sizeBytes,
        checksums: rom?.checksums ?? loadedChecksums,
        checksumVariants: rom?.checksumVariants,
        database: identifyRecordChecks(identification),
        hideEmptyRows: true,
        lead:
          checksum && saveIds ? (
            <ChecksumRow label={localizer.message("ui.test.saveId")} value={checksum} />
          ) : undefined,
      }}
      platformTag={systemTag(game)}
    />
  );
};

/** Names the loaded game above the player, on the ROM card that Apply and Identify use. */
const EmulatorGameCard = ({
  game,
  saveAgeSlotRef,
}: {
  game: EmulatorSessionEntry;
  /** Holds the player's button that says when the game was last saved. */
  saveAgeSlotRef: RefCallback<HTMLSpanElement>;
}) => {
  const lookup = useEmulatorGameLookup(game);
  const { identification } = lookup;
  const title = gameTitle(identification);
  return (
    <FileCard
      className="emulator-game-card"
      menu={<span className="emulator-save-age-slot" ref={saveAgeSlotRef} />}
      name={<ExtractName displayName={title} fileName={game.fileName} identified={title !== undefined} />}
      state={resolveRomCardState(undefined, identification?.status)}
    >
      <GameChecks game={game} lookup={lookup} />
    </FileCard>
  );
};

export { EmulatorGameCard };
