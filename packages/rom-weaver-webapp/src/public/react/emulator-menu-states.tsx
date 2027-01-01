import { Download, Save, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { bytesEqual } from "../../lib/bytes-equal.ts";
import { createLogger } from "../../lib/logging.ts";
import {
  readEmulatorEarlierPlace,
  readEmulatorStopState,
  type EmulatorStateSlot,
  type EmulatorStopState,
} from "../../storage/browser/emulator-saves.ts";
import { EMULATOR_STATE_SLOTS } from "../../storage/browser/emulator-state-slots.ts";
import { DropdownSelect } from "./components/ds/dropdown-select.tsx";
import { MenuTiles, type MenuTile } from "./emulator-menu-tiles.tsx";
import type { PlayerStateActions } from "./emulator-player-actions.ts";
import { usePictureUrl } from "./emulator-picture-url.ts";
import { SLOT_SIZES, type SlotSize } from "../../storage/browser/emulator-state-slots.ts";
import { formatAge } from "./emulator-save-age.ts";
import { useUiLocalizer } from "./settings-context.tsx";

const logger = createLogger("emulator-menu-states");

const SLOTS = Array.from({ length: EMULATOR_STATE_SLOTS }, (_, index) => index + 1);

type StopPlace = { data: Uint8Array; thumbnail?: Uint8Array; savedAt?: number; isAuto?: boolean };

/** The place that was kept last, from storage or, with storage off, from this page. Also the one it took over from. */
const useStopPlaces = (stopKey: string | undefined, held: StopPlace | undefined) => {
  const [stored, setStored] = useState<{ last?: EmulatorStopState; earlier?: EmulatorStopState }>({});
  useEffect(() => {
    if (!stopKey) return undefined;
    let current = true;
    const read = async () => {
      const last = await readEmulatorStopState(stopKey);
      if (current) setStored({ last });
      const earlier = await readEmulatorEarlierPlace(stopKey);
      if (current) setStored({ earlier, last });
    };
    void read()
      // Only these rows are lost; the player reports storage it cannot read.
      .catch((reason: unknown) => logger.warn("could not read the stop state", { message: String(reason) }));
    return () => {
      current = false;
    };
  }, [stopKey]);
  // After a Stop that storage refused, the stored place is an older one.
  // The stored copy of the same place also says when it was kept.
  const isStored = held && stored.last && bytesEqual(held.data, stored.last.data);
  return { earlier: stored.earlier, last: held && !isStored ? held : stored.last };
};

/** What a row says of its place: the ID of its name, and of when it was kept. */
const LAST_BY_STOP = ["ui.player.whereStopped", "ui.player.savedByStop"] as const;
const LAST_BY_ITSELF = ["ui.player.whereLeft", "ui.player.keptByItself"] as const;
const BEFORE_START_OVER = ["ui.player.beforeStartOver", "ui.player.keptEarlier"] as const;

const StopRow = ({
  place,
  messages: [name, kept],
  stopped,
  onLoad,
}: {
  place: StopPlace;
  messages: typeof LAST_BY_STOP | typeof LAST_BY_ITSELF | typeof BEFORE_START_OVER;
  stopped: boolean;
  onLoad: (fromPointer: boolean) => void;
}) => {
  const localizer = useUiLocalizer();
  const picture = usePictureUrl(place.thumbnail);
  const [now] = useState(Date.now);
  const age = place.savedAt ? formatAge(place.savedAt, now, localizer.locale) : "";
  return (
    <div className="emulator-stop-row">
      <span className="emulator-stop-picture">{picture ? <img alt="" src={picture} /> : null}</span>
      <span className="emulator-menu-name">
        <span>
          <b>{localizer.message(name)}</b>
          {age ? <small>{localizer.message(kept, { age })}</small> : null}
        </span>
      </span>
      <button className="btn slim" onClick={(event) => onLoad(event.detail > 0)} type="button">
        {localizer.message(stopped ? "ui.player.resume" : "ui.player.load")}
      </button>
    </div>
  );
};

type MenuStatesProps = {
  slots: readonly EmulatorStateSlot[];
  thumbnails: Readonly<Record<number, string>>;
  nextSlot: number;
  onChooseSlot: (slot: number) => void;
  actions: PlayerStateActions;
  /** Where the stop state is stored, and what the page holds of it. */
  stopKey: string | undefined;
  heldPlace: StopPlace | undefined;
  stopped: boolean;
  slotSize: SlotSize;
  onSlotSize: (size: SlotSize) => void;
  onClose: (focusGame?: boolean) => void;
};

const MenuStates = ({
  slots,
  thumbnails,
  nextSlot,
  onChooseSlot,
  actions,
  stopKey,
  heldPlace,
  stopped,
  slotSize,
  onSlotSize,
  onClose,
}: MenuStatesProps) => {
  const localizer = useUiLocalizer();
  const { earlier, last } = useStopPlaces(stopKey, heldPlace);
  const stopRow = (place: StopPlace | undefined, messages: Parameters<typeof StopRow>[0]["messages"]) =>
    place ? (
      <StopRow
        messages={messages}
        onLoad={(fromPointer) => {
          actions.loadStopState(place);
          onClose(fromPointer);
        }}
        place={place}
        stopped={stopped}
      />
    ) : null;
  // Read once: the ages are those of the moment the section opened.
  const [now] = useState(Date.now);
  const tiles: MenuTile[] = SLOTS.map((slot) => {
    const entry = slots.find((candidate) => candidate.slot === slot);
    const shared = {
      key: String(slot),
      marked: slot === nextSlot,
      name: localizer.message("ui.player.slot", { slot }),
    };
    if (!entry) {
      return {
        ...shared,
        detail: localizer.message("ui.player.emptySlot"),
        disabled: stopped,
        onPick: () => void actions.save(slot),
        pickLabel: localizer.message("ui.player.saveInSlot", { slot }),
        placeholder: localizer.message(stopped ? "ui.player.emptySlot" : "ui.player.saveHere"),
        tools: shared.marked
          ? []
          : [
              {
                icon: Save,
                key: "next",
                label: localizer.message("ui.player.saveHereNext"),
                onClick: () => onChooseSlot(slot),
              },
            ],
      };
    }
    return {
      ...shared,
      detail: entry.savedAt ? formatAge(entry.savedAt, now, localizer.locale, "short") : "",
      image: thumbnails[slot],
      onPick: (fromPointer) => {
        actions.loadSlot(slot);
        onClose(fromPointer);
      },
      pickLabel: localizer.message("ui.player.loadSlot", { slot }),
      placeholder: localizer.message("ui.player.load"),
      tools: [
        {
          disabled: stopped,
          icon: Save,
          key: "replace",
          label: localizer.message("ui.player.replace"),
          onClick: () => void actions.save(slot),
        },
        {
          icon: Download,
          key: "download",
          label: localizer.message("ui.player.download"),
          onClick: () => actions.downloadSlot(slot),
        },
        {
          icon: Trash2,
          key: "delete",
          label: localizer.message("ui.player.delete"),
          onClick: () => void actions.deleteSlot(slot),
        },
      ],
    };
  });
  return (
    <>
      {stopRow(last, last?.isAuto ? LAST_BY_ITSELF : LAST_BY_STOP)}
      {stopRow(earlier, BEFORE_START_OVER)}
      <div className="emulator-tiles-head">
        <p>{localizer.message("ui.player.statesIntro")}</p>
        <DropdownSelect
          aria-label={localizer.message("ui.player.setting.pictureSize")}
          className="select"
          onChange={(event) => onSlotSize(event.currentTarget.value as SlotSize)}
          value={slotSize}
        >
          {SLOT_SIZES.map((size) => (
            <option key={size} value={size}>
              {localizer.message(`ui.player.size.${size}`)}
            </option>
          ))}
        </DropdownSelect>
      </div>
      <MenuTiles size={slotSize} tiles={tiles} />
    </>
  );
};

export type { StopPlace };
export { MenuStates };
