import { type RefCallback, useState } from "react";
import { identifyRecordChecks } from "../../lib/identify/identify-record-checks.ts";
import { uniqueIdentifyDisplayNames } from "../../presentation/identify-title.ts";
import { abbreviatePlatform } from "../../presentation/platform-abbreviations.ts";
import type { ParsedIdentifyLookupResult } from "../../types/identify.ts";
import { ChecksumList, ChecksumRow } from "./components/ds/checksum-list.tsx";
import { ExtractName } from "./components/ds/extraction-tree.tsx";
import { FileCard } from "./components/ds/file-card.tsx";
import { RomIdentificationReadouts } from "./components/ds/rom-identification-readouts.tsx";
import { RomInputPanels } from "./components/ds/rom-input-panels.tsx";
import type { EmulatorSessionEntry } from "./emulator-session-store.ts";
import { useUiLocalizer } from "./settings-context.tsx";
import { useEmulatorGameLookup } from "./use-emulator-game-lookup.ts";

/** The verdict borders of the ROM card on the Apply page. */
const CARD_STATES: Partial<Record<ParsedIdentifyLookupResult["status"], "ok" | "warn">> = {
  ambiguous: "warn",
  matched: "ok",
};

const gameTitle = (identification: ParsedIdentifyLookupResult | undefined) =>
  identification?.status === "matched" ? uniqueIdentifyDisplayNames(identification.matches)[0] : undefined;

const systemTag = ({ core, platform }: Pick<EmulatorSessionEntry, "core" | "platform">) =>
  platform ? abbreviatePlatform(platform) : core?.toUpperCase();

/** The card's drawers. A game with only its save's ID or SHA-1 known lists that one value. */
const GameChecks = ({
  game,
  lookup,
}: {
  game: EmulatorSessionEntry;
  lookup: ReturnType<typeof useEmulatorGameLookup>;
}) => {
  const localizer = useUiLocalizer();
  // The lookup replaces the list below it, so the drawer's state is kept here.
  const [open, setOpen] = useState(false);
  const { checksum, saveIds } = game;
  const { identification, pending, rom } = lookup;
  const platformTag = systemTag(game);
  const database = identifyRecordChecks(identification);
  if (rom || database) {
    return (
      <RomInputPanels
        identification={identification}
        info={{
          bytes: rom?.sizeBytes,
          checksums: rom?.checksums ?? { sha1: checksum },
          checksumVariants: rom?.checksumVariants,
          database,
          onToggle: setOpen,
          open,
        }}
        platformTag={platformTag}
      />
    );
  }
  return (
    <>
      <RomInputPanels
        identification={identification}
        identifyPending={pending}
        platformTag={platformTag}
        showInfo={false}
      />
      {checksum ? (
        <ChecksumList
          integrated
          label={localizer.message("ui.checks.title")}
          onToggle={setOpen}
          open={open}
          summary={
            <RomIdentificationReadouts
              identification={identification}
              identifyPending={pending}
              platformTag={platformTag}
            />
          }
        >
          <ChecksumRow label={saveIds ? localizer.message("ui.test.saveId") : "SHA-1"} value={checksum} />
        </ChecksumList>
      ) : null}
    </>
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
      state={identification && CARD_STATES[identification.status]}
    >
      <GameChecks game={game} lookup={lookup} />
    </FileCard>
  );
};

export { EmulatorGameCard };
