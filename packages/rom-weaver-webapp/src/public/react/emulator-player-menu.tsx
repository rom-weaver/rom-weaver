import {
  Camera,
  CircleStop,
  Disc3,
  Gamepad,
  Gamepad2,
  Keyboard,
  Minimize,
  Play,
  Plus,
  Rewind,
  RotateCcw,
  Save,
  Settings,
  Trash2,
  Video,
  WandSparkles,
  X,
} from "lucide-react";
import {
  type RefObject,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import type { EmulatorStateSlot } from "../../storage/browser/emulator-saves.ts";
import { EMULATOR_STATE_SLOTS } from "../../storage/browser/emulator-state-slots.ts";
import { formatByteSize } from "../../presentation/workflow-presentation.ts";
import { join } from "./components/ds/cx.ts";
import { Drawer, DrawerReadout } from "./components/ds/drawer.tsx";
import { DropdownSelect } from "./components/ds/dropdown-select.tsx";
import { Notice } from "./components/ds/feedback.tsx";
import { InfoPopover } from "./components/ds/layout.tsx";
import { ConfirmDialog } from "./components/ds/modal.tsx";
import { useSwipeToClose } from "./components/ds/use-swipe-to-close.ts";
import type { EmulatorPlayerCommand, EmulatorPlayerState } from "./components/emulator-player-controls.ts";
import type { PlayerControl, PlayerMenuData, PlayerSetting } from "./components/emulator-player-menu-script.ts";
import { useUiLocalizer } from "./settings-context.tsx";

const SLOTS = Array.from({ length: EMULATOR_STATE_SLOTS }, (_, index) => index + 1);
const PLAYER_MENU_TABS = ["game", "states", "settings", "controls", "cheats"] as const;

type PlayerMenuTab = (typeof PLAYER_MENU_TABS)[number];

const TAB_MESSAGES = {
  cheats: "ui.player.cheats",
  controls: "ui.player.controls",
  game: "ui.player.game",
  settings: "ui.player.settings",
  states: "ui.player.states",
} as const;
const TAB_DESCRIPTIONS = {
  cheats: "ui.player.cheatNote",
  controls: "ui.player.controlsDescription",
  game: "ui.player.gameDescription",
  settings: "ui.player.settingsDescription",
  states: "ui.player.statesDescription",
} as const;
const TAB_ICONS = {
  cheats: WandSparkles,
  controls: Keyboard,
  game: Gamepad,
  settings: Settings,
  states: Save,
} as const;

type PlayerCommandSender = (command: EmulatorPlayerCommand, value?: unknown) => void;

/** What the last save or screenshot came to. A failure stays in view; a success is one quiet line. */
type PlayerStatus = { failed?: boolean; text: string };

type EmulatorPlayerMenuProps = {
  tab: PlayerMenuTab;
  onTabChange: (tab: PlayerMenuTab) => void;
  /** `focusGame` hands the keyboard to the game, for a press that asks to play on. */
  onClose: (focusGame?: boolean) => void;
  /** Unset until the frame has answered. */
  data: PlayerMenuData | undefined;
  player: EmulatorPlayerState | undefined;
  send: PlayerCommandSender;
  slots: readonly EmulatorStateSlot[];
  thumbnails: Readonly<Record<number, string>>;
  storageEnabled: boolean;
  status: PlayerStatus;
  fullscreen: boolean;
  onExitFullscreen: () => void;
  /** A changed setting waits for the core to start again. */
  restartNeeded: boolean;
  onRestartNeeded: () => void;
  /** Mounts a fresh player, which is when settings the core reads at its start apply. */
  onRestartPlayer: () => void;
  onToggleRewind: () => void;
  onRestartGame: () => void;
  onNextDisc: () => void;
};

/** EmulatorJS names controls and buttons in capitals or in lower case; the menu shows them as sentences. */
const asSentence = (value: string) => {
  const words = value.replaceAll("_", " ");
  if (words.length <= 3) return words.length === 1 ? words.toUpperCase() : words;
  const plain = words === words.toUpperCase() ? words.toLowerCase() : words;
  return plain.charAt(0).toUpperCase() + plain.slice(1);
};

/** True for a press with a pointer. The keyboard sends a click with no presses in it. */
const isPointerPress = (event: MouseEvent) => event.detail > 0;

const EmptyNote = ({ children }: { children: ReactNode }) => (
  <p className="emulator-saves-empty" role="status">
    <strong>{children}</strong>
  </p>
);

const StatesTab = ({
  send,
  slots,
  thumbnails,
  onClose,
}: Pick<EmulatorPlayerMenuProps, "send" | "slots" | "thumbnails" | "onClose">) => {
  const localizer = useUiLocalizer();
  return (
    <ul className="emulator-saves-list emulator-slots">
      {SLOTS.map((slot) => {
        const entry = slots.find((candidate) => candidate.slot === slot);
        const name = localizer.message("ui.player.slot", { slot });
        return (
          <li className="emulator-save-row" key={slot}>
            <span className={join("emulator-slot-shot", !entry && "is-empty")}>
              {thumbnails[slot] ? <img alt="" src={thumbnails[slot]} /> : null}
            </span>
            <div className="emulator-save-info">
              <strong>{name}</strong>
              <span>
                {entry
                  ? entry.savedAt
                    ? new Date(entry.savedAt).toLocaleString(localizer.locale, {
                        dateStyle: "short",
                        timeStyle: "short",
                      })
                    : formatByteSize(entry.size)
                  : localizer.message("ui.player.emptySlot")}
              </span>
            </div>
            <div className="emulator-save-actions">
              <button
                aria-label={`${localizer.message("ui.player.save")}: ${name}`}
                className="btn slim ghost"
                onClick={() => send("save-state", slot)}
                type="button"
              >
                {localizer.message("ui.player.save")}
              </button>
              <button
                aria-label={`${localizer.message("ui.player.load")}: ${name}`}
                className="btn slim"
                disabled={!entry}
                onClick={(event) => {
                  send("load-state", slot);
                  onClose(isPointerPress(event));
                }}
                type="button"
              >
                {localizer.message("ui.player.load")}
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );
};

/** The names EmulatorJS and its cores give to on and to off. */
const ON_OFF_NAMES = [
  ["enabled", "disabled"],
  ["on", "off"],
  ["true", "false"],
  ["yes", "no"],
] as const;

/** The two values of a setting that is only on or off, which the app shows as a switch. */
const toggleValues = ({ choices, value }: PlayerSetting) => {
  if (choices.length !== 2 || !choices.some((choice) => choice.value === value)) return undefined;
  const named = (name: string) =>
    choices.find((choice) => choice.label.replace("(Default) ", "").toLowerCase() === name)?.value;
  for (const [onName, offName] of ON_OFF_NAMES) {
    const on = named(onName);
    const off = named(offName);
    if (on !== undefined && off !== undefined) return { off, on };
  }
  return undefined;
};

const SettingInfo = ({ setting }: { setting: PlayerSetting }) => {
  const localizer = useUiLocalizer();
  if (!setting.info) return null;
  return (
    <InfoPopover title={localizer.message("ui.settings.aboutField", { label: setting.label })}>
      {setting.info}
    </InfoPopover>
  );
};

const SettingRow = ({ setting, onChange }: { setting: PlayerSetting; onChange: (value: string) => void }) => {
  const id = useId();
  return (
    <div className="setrow">
      <span className="slabel">
        <label htmlFor={id}>{setting.label}</label>
        <SettingInfo setting={setting} />
      </span>
      <span className="sctl">
        <DropdownSelect
          className="select"
          id={id}
          onChange={(event) => onChange(event.currentTarget.value)}
          value={setting.value}
        >
          {setting.choices.map((choice) => (
            <option key={choice.value} value={choice.value}>
              {choice.label}
            </option>
          ))}
        </DropdownSelect>
      </span>
    </div>
  );
};

/** As in the app's own settings: the rows with a choice first, then the switches. */
const SettingsTab = ({
  data,
  send,
  onRestartNeeded,
}: Pick<EmulatorPlayerMenuProps, "send" | "onRestartNeeded"> & { data: PlayerMenuData }) => {
  const localizer = useUiLocalizer();
  if (!data.sections.length) return <EmptyNote>{localizer.message("ui.player.noSettings")}</EmptyNote>;
  const change = (setting: PlayerSetting, value: string) => {
    send("setting", { id: setting.id, value });
    if (setting.restart) onRestartNeeded();
  };
  return data.sections.map((section, index) => {
    const settings = section.settings.map((setting) => ({ setting, toggle: toggleValues(setting) }));
    const switches = settings.flatMap(({ setting, toggle }) => (toggle ? [{ setting, toggle }] : []));
    return (
      <Drawer
        bodyClassName="setgroup"
        defaultOpen={index === 0}
        key={section.title}
        label={section.title || localizer.message("ui.player.general")}
        readouts={<DrawerReadout muted>{settings.length}</DrawerReadout>}
      >
        {settings.map(({ setting, toggle }) =>
          toggle ? null : (
            <SettingRow key={setting.id} onChange={(value) => change(setting, value)} setting={setting} />
          ),
        )}
        {switches.length ? (
          <div className="setchecks">
            {switches.map(({ setting, toggle }) => (
              <div className="slabel" key={setting.id}>
                <label className="popt opt">
                  <input
                    checked={setting.value === toggle.on}
                    onChange={(event) => change(setting, event.currentTarget.checked ? toggle.on : toggle.off)}
                    type="checkbox"
                  />
                  {setting.label}
                </label>
                <SettingInfo setting={setting} />
              </div>
            ))}
          </div>
        ) : null}
      </Drawer>
    );
  });
};

const ControlRow = ({
  active,
  control,
  player,
  send,
}: {
  /** The control waits for a key or a gamepad button. */
  active: boolean;
  control: PlayerControl;
  player: number;
  send: PlayerCommandSender;
}) => {
  const localizer = useUiLocalizer();
  const id = useId();
  const bound = control.players[player];
  const target = { id: control.id, player };
  const label = asSentence(control.label);
  return (
    <li className={join("emulator-bind", active && "is-binding")}>
      <strong>{label}</strong>
      {/* One button for both states, so the keyboard keeps its place in the list. */}
      <button
        aria-describedby={active ? undefined : id}
        aria-label={`${localizer.message(active ? "ui.player.cancel" : "ui.player.set")}: ${label}`}
        className="btn slim emulator-bind-set"
        onClick={() => (active ? send("bind-cancel") : send("bind-start", target))}
        type="button"
      >
        {active ? (
          <>
            <span>{localizer.message("ui.player.bindWaiting")}</span>
            <X aria-hidden="true" />
          </>
        ) : (
          <span className="emulator-bind-keys" id={id}>
            <span>
              <Keyboard aria-hidden="true" />
              <span className="sr-only">{localizer.message("ui.player.keyboard")}</span>
              <span>{bound?.key ? asSentence(bound.key) : "-"}</span>
            </span>
            <span>
              <Gamepad2 aria-hidden="true" />
              <span className="sr-only">{localizer.message("ui.player.gamepad")}</span>
              <span>{bound?.pad ? asSentence(bound.pad) : "-"}</span>
            </span>
          </span>
        )}
      </button>
      {active ? null : (
        <>
          <span className="emulator-bind-autofire">
            {control.canAutofire ? (
              <input
                aria-label={`${localizer.message("ui.player.autofire")}: ${label}`}
                checked={bound?.autofire ?? false}
                onChange={(event) => send("autofire", { ...target, value: event.currentTarget.checked })}
                type="checkbox"
              />
            ) : null}
          </span>
          <button
            aria-label={`${localizer.message("ui.player.clear")}: ${label}`}
            className="btn slim ghost emulator-icon-btn"
            onClick={() => send("bind-clear", target)}
            title={localizer.message("ui.player.clear")}
            type="button"
          >
            <X aria-hidden="true" />
          </button>
        </>
      )}
    </li>
  );
};

const ControlsTab = ({ data, send }: { data: PlayerMenuData; send: PlayerCommandSender }) => {
  const localizer = useUiLocalizer();
  const id = useId();
  const [player, setPlayer] = useState(0);
  const { binding } = data;
  const waiting = binding !== null;

  // A key pressed on the app's page never reaches the frame, so the page passes it on.
  useEffect(() => {
    if (!waiting) return undefined;
    const capture = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.type !== "keydown" || event.repeat) return;
      if (event.key === "Escape") send("bind-cancel");
      // EmulatorJS stores keys by key code.
      else send("bind-key", event.keyCode);
    };
    window.addEventListener("keydown", capture, true);
    window.addEventListener("keyup", capture, true);
    return () => {
      window.removeEventListener("keydown", capture, true);
      window.removeEventListener("keyup", capture, true);
    };
  }, [send, waiting]);

  return (
    <>
      <fieldset className="seg">
        <legend className="sr-only">{localizer.message("ui.player.playerLabel")}</legend>
        {[0, 1, 2, 3].map((index) => (
          <button
            aria-pressed={player === index}
            className="seg-btn"
            key={index}
            onClick={() => {
              send("bind-cancel");
              setPlayer(index);
            }}
            type="button"
          >
            {localizer.message("ui.player.playerNumber", { player: index + 1 })}
          </button>
        ))}
      </fieldset>
      <div className="setgroup">
        <div className="setrow">
          <span className="slabel">
            <label htmlFor={`${id}-gamepad`}>{localizer.message("ui.player.gamepad")}</label>
          </span>
          <span className="sctl">
            <DropdownSelect
              className="select"
              id={`${id}-gamepad`}
              onChange={(event) => send("gamepad", { name: event.currentTarget.value, player })}
              value={data.selectedGamepads[player] ?? ""}
            >
              <option value="">{localizer.message("ui.player.notConnected")}</option>
              {data.gamepads.map((name) => (
                <option key={name} value={name}>
                  {name.replace(/_\d+$/, "")}
                </option>
              ))}
            </DropdownSelect>
          </span>
        </div>
      </div>
      <p className="sr-only" role="status">
        {waiting ? localizer.message("ui.player.bindWaiting") : ""}
      </p>
      <div className="setgroup emulator-binds">
        <div className="gtitle">
          <span>{localizer.message("ui.player.playerNumber", { player: player + 1 })}</span>
          <span aria-hidden="true">{localizer.message("ui.player.autofire")}</span>
        </div>
        <ul>
          {data.controls.map((control) => (
            <ControlRow
              active={binding?.player === player && binding.id === control.id}
              control={control}
              key={control.id}
              player={player}
              send={send}
            />
          ))}
        </ul>
      </div>
      <div className="emulator-actions">
        <button className="btn" onClick={() => send("bind-reset")} type="button">
          <RotateCcw aria-hidden="true" />
          {localizer.message("ui.player.resetControls")}
        </button>
        <button className="btn danger" onClick={() => send("bind-clear-all")} type="button">
          <Trash2 aria-hidden="true" />
          {localizer.message("ui.player.clearControls")}
        </button>
      </div>
    </>
  );
};

const CheatsTab = ({ data, send }: { data: PlayerMenuData; send: PlayerCommandSender }) => {
  const localizer = useUiLocalizer();
  const id = useId();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  // EmulatorJS knows a cheat by its place in the list, and two can share a name and a code.
  const seen = new Map<string, number>();
  const keys = data.cheats.map((cheat) => {
    const base = `${cheat.name}\n${cheat.code}`;
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return `${base}\n${count}`;
  });
  const add = (event: FormEvent) => {
    event.preventDefault();
    if (!(name.trim() && code.trim())) return;
    send("cheat-add", { code: code.trim(), name: name.trim() });
    setName("");
    setCode("");
  };
  return (
    <>
      {data.cheats.length ? (
        <ul className="setgroup emulator-cheats">
          {data.cheats.map((cheat, index) => (
            <li key={keys[index]}>
              <label className="popt opt">
                <input
                  checked={cheat.enabled}
                  onChange={(event) => send("cheat-toggle", { index, value: event.currentTarget.checked })}
                  type="checkbox"
                />
                <span>
                  <strong>{cheat.name}</strong>
                  <code>{cheat.code}</code>
                </span>
              </label>
              {cheat.removable ? (
                <button
                  aria-label={localizer.message("ui.player.removeCheat", { name: cheat.name })}
                  className="btn slim ghost emulator-icon-btn"
                  onClick={() => send("cheat-remove", index)}
                  title={localizer.message("ui.common.remove")}
                  type="button"
                >
                  <Trash2 aria-hidden="true" />
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <EmptyNote>{localizer.message("ui.player.noCheats")}</EmptyNote>
      )}
      <form className="setgroup emulator-cheat-form" onSubmit={add}>
        <div className="gtitle">{localizer.message("ui.player.addCheat")}</div>
        <div className="ofld">
          <label className="ofld-l" htmlFor={`${id}-name`}>
            {localizer.message("ui.player.cheatName")}
          </label>
          <input
            autoComplete="off"
            className="input"
            id={`${id}-name`}
            onChange={(event) => setName(event.currentTarget.value)}
            value={name}
          />
        </div>
        <div className="ofld">
          <label className="ofld-l" htmlFor={`${id}-code`}>
            {localizer.message("ui.player.cheatCode")}
          </label>
          <textarea
            autoCapitalize="off"
            autoCorrect="off"
            className="input mono"
            id={`${id}-code`}
            onChange={(event) => setCode(event.currentTarget.value)}
            rows={3}
            spellCheck={false}
            value={code}
          />
        </div>
        <button className="btn primary" disabled={!(name.trim() && code.trim())} type="submit">
          <Plus aria-hidden="true" />
          {localizer.message("ui.player.addCheat")}
        </button>
      </form>
    </>
  );
};

const GameTab = ({
  player,
  send,
  fullscreen,
  onClose,
  onExitFullscreen,
  onToggleRewind,
  onRestartGame,
  onNextDisc,
}: Pick<
  EmulatorPlayerMenuProps,
  "player" | "send" | "fullscreen" | "onClose" | "onExitFullscreen" | "onToggleRewind" | "onRestartGame" | "onNextDisc"
>) => {
  const localizer = useUiLocalizer();
  const id = useId();
  const [confirming, setConfirming] = useState<"restart" | "rewind">();
  const volume = Math.round((player?.volume ?? 0) * 100);
  const rewindLabel = localizer.message(player?.rewind ? "ui.player.rewindOff" : "ui.player.rewindOn");
  // Safari does not focus a pressed button, and the confirmation opens in the dialog that holds the focus.
  const confirm = (action: "restart" | "rewind") => (event: MouseEvent<HTMLButtonElement>) => {
    event.currentTarget.focus();
    setConfirming(action);
  };
  return (
    <>
      <div className="emulator-actions">
        <button className="btn" onClick={confirm("restart")} type="button">
          <RotateCcw aria-hidden="true" />
          {localizer.message("ui.player.restart")}
        </button>
        {player && player.discCount > 1 ? (
          <button className="btn" onClick={onNextDisc} type="button">
            <Disc3 aria-hidden="true" />
            {localizer.message("ui.player.disc", { count: player.discCount, disc: player.disc + 1 })}
          </button>
        ) : null}
        <button className="btn" onClick={() => send("screenshot")} type="button">
          <Camera aria-hidden="true" />
          {localizer.message("ui.player.screenshot")}
        </button>
        <button className="btn" onClick={() => send("record", !player?.recording)} type="button">
          {player?.recording ? <CircleStop aria-hidden="true" /> : <Video aria-hidden="true" />}
          {localizer.message(player?.recording ? "ui.player.stopRecording" : "ui.player.record")}
        </button>
        <button className="btn" onClick={() => send("store-save")} type="button">
          <Save aria-hidden="true" />
          {localizer.message("ui.player.storeSave")}
        </button>
        <button className="btn" onClick={confirm("rewind")} type="button">
          <Rewind aria-hidden="true" />
          {rewindLabel}
        </button>
        {fullscreen ? (
          <button
            className="btn"
            onClick={() => {
              onExitFullscreen();
              onClose();
            }}
            type="button"
          >
            <Minimize aria-hidden="true" />
            {localizer.message("ui.player.exitFullscreen")}
          </button>
        ) : null}
      </div>
      <div className="setgroup">
        <div className="gtitle">{localizer.message("ui.player.sound")}</div>
        <div className="srange">
          <div className="srange-head">
            <span className="srange-label">
              <label htmlFor={`${id}-volume`}>{localizer.message("ui.player.volume")}</label>
            </span>
            <span className="v">{`${volume}%`}</span>
          </div>
          <input
            id={`${id}-volume`}
            max="100"
            min="0"
            onChange={(event) => send("volume", Number(event.currentTarget.value) / 100)}
            type="range"
            value={volume}
          />
        </div>
        <div className="setchecks">
          <label className="popt opt">
            <input
              checked={player?.muted ?? false}
              onChange={(event) => send("mute", event.currentTarget.checked)}
              type="checkbox"
            />
            {localizer.message("ui.player.mute")}
          </label>
        </div>
      </div>
      <p className="emulator-credit">
        {localizer.message("ui.player.about")}{" "}
        <a href="https://github.com/EmulatorJS/EmulatorJS" rel="noreferrer" target="_blank">
          EmulatorJS
        </a>
        {" · "}
        <a href="https://github.com/libretro/RetroArch" rel="noreferrer" target="_blank">
          RetroArch
        </a>
      </p>
      <ConfirmDialog
        body={localizer.message("ui.player.restartBody")}
        cancelLabel={localizer.message("ui.common.cancel")}
        confirmLabel={localizer.message("ui.player.restart")}
        danger
        onCancel={() => setConfirming(undefined)}
        onConfirm={() => {
          setConfirming(undefined);
          if (confirming === "rewind") onToggleRewind();
          else onRestartGame();
        }}
        open={confirming !== undefined}
        title={confirming === "rewind" ? rewindLabel : localizer.message("ui.player.restartConfirm")}
      />
    </>
  );
};

/** Moves the selection the way the settings console's tabs do; undefined for a key that moves nothing. */
const nextTab = (key: string, tabs: readonly PlayerMenuTab[], tab: PlayerMenuTab) => {
  const step = { ArrowDown: 1, ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1 }[key];
  if (step) return tabs.at((tabs.indexOf(tab) + step) % tabs.length);
  if (key === "Home") return tabs[0];
  return key === "End" ? tabs.at(-1) : undefined;
};

/** Shows the dialog as a modal for as long as it is mounted, then hands the focus back. */
const useModalDialog = (dialogRef: RefObject<HTMLDialogElement | null>) => {
  useEffect(() => {
    const dialog = dialogRef.current;
    const opener = document.activeElement;
    dialog?.showModal();
    // The dialog itself takes the focus, so no control wears a ring before someone reaches it.
    dialog?.focus({ preventScroll: true });
    return () => {
      dialog?.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [dialogRef]);
};

const MenuTabs = ({
  id,
  tabs,
  tab,
  onTabChange,
}: {
  id: string;
  tabs: readonly PlayerMenuTab[];
  tab: PlayerMenuTab;
  onTabChange: (tab: PlayerMenuTab) => void;
}) => {
  const localizer = useUiLocalizer();
  return (
    <div className="console-nav">
      <div
        aria-label={localizer.message("ui.player.menu")}
        aria-orientation="vertical"
        className="console-tabs"
        onKeyDown={(event) => {
          const next = nextTab(event.key, tabs, tab);
          if (!next) return;
          event.preventDefault();
          onTabChange(next);
          document.getElementById(`${id}-${next}`)?.focus();
        }}
        role="tablist"
      >
        {tabs.map((name) => {
          const TabIcon = TAB_ICONS[name];
          return (
            <button
              aria-controls={`${id}-panel`}
              aria-selected={tab === name}
              className="console-tab"
              id={`${id}-${name}`}
              key={name}
              onClick={() => onTabChange(name)}
              role="tab"
              tabIndex={tab === name ? 0 : -1}
              type="button"
            >
              <TabIcon aria-hidden="true" />
              <span className="console-tab-label">{localizer.message(TAB_MESSAGES[name])}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

/** What the player has to know whichever section is open. */
const MenuAlerts = ({
  status,
  restartNeeded,
  onRestartPlayer,
}: Pick<EmulatorPlayerMenuProps, "status" | "restartNeeded" | "onRestartPlayer">) => {
  const localizer = useUiLocalizer();
  if (!(status.failed || restartNeeded)) return null;
  return (
    <div className="dlg-subhead">
      {status.failed ? <Notice level="error">{status.text}</Notice> : null}
      {restartNeeded ? (
        <Notice level="warn">
          <span>{localizer.message("ui.player.restartNeeded")}</span>
          <button className="btn slim" onClick={onRestartPlayer} type="button">
            <RotateCcw aria-hidden="true" />
            {localizer.message("ui.player.restartToApply")}
          </button>
        </Notice>
      ) : null}
    </div>
  );
};

/** The open section. One that draws the frame's menus waits for the frame to answer. */
const MenuSection = (props: EmulatorPlayerMenuProps) => {
  const { tab, data, send, storageEnabled } = props;
  const localizer = useUiLocalizer();
  if (tab === "game") return <GameTab {...props} />;
  if (tab === "states") {
    if (storageEnabled) return <StatesTab {...props} />;
    return <Notice level="info">{localizer.message("ui.player.storageOff")}</Notice>;
  }
  if (!data) return <EmptyNote>{localizer.message("ui.player.loading")}</EmptyNote>;
  if (tab === "settings") return <SettingsTab {...props} data={data} />;
  if (tab === "controls") return <ControlsTab data={data} send={send} />;
  return <CheatsTab data={data} send={send} />;
};

const MenuDock = ({
  tabs,
  tab,
  onTabChange,
}: {
  tabs: readonly PlayerMenuTab[];
  tab: PlayerMenuTab;
  onTabChange: (tab: PlayerMenuTab) => void;
}) => {
  const localizer = useUiLocalizer();
  return (
    <nav aria-label={localizer.message("ui.player.menu")} className="dock">
      {tabs.map((name) => {
        const TabIcon = TAB_ICONS[name];
        return (
          <button
            aria-current={tab === name ? "page" : undefined}
            className="dock-tab"
            key={name}
            onClick={() => onTabChange(name)}
            type="button"
          >
            <TabIcon aria-hidden="true" />
            <span>{localizer.message(TAB_MESSAGES[name])}</span>
          </button>
        );
      })}
    </nav>
  );
};

/**
 * The game's menu, built like the settings console: a sidebar beside the open section, and on a phone a full-screen
 * page with its sections in the dock at its foot. The game waits under it, so nothing sits over a running picture.
 */
const EmulatorPlayerMenu = (props: EmulatorPlayerMenuProps) => {
  const { tab, onTabChange, onClose, player, status, storageEnabled, restartNeeded, onRestartPlayer } = props;
  const localizer = useUiLocalizer();
  const id = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  useSwipeToClose(frameRef, onClose, true);

  useModalDialog(dialogRef);

  const tabs = PLAYER_MENU_TABS.filter((name) => name !== "states" || player?.canSaveState !== false);
  const menuLabel = localizer.message("ui.player.menu");
  // A success only takes over the line under the title, so the slots do not move.
  const saved = status.failed ? "" : status.text;
  const storageOff = tab === "states" && !storageEnabled;

  return (
    <dialog
      aria-label={menuLabel}
      className="dlg emulator-menu"
      onCancel={(event) => {
        event.preventDefault();
        if (!event.currentTarget.querySelector(".rw-modal")) onClose();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose(true);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.defaultPrevented) return;
        // An open confirmation takes Escape first.
        if (event.currentTarget.querySelector(".rw-modal")) return;
        event.preventDefault();
        onClose();
      }}
      ref={dialogRef}
      tabIndex={-1}
    >
      <div className="dlg-frame console" ref={frameRef}>
        <MenuTabs id={id} onTabChange={onTabChange} tab={tab} tabs={tabs} />
        <section aria-labelledby={`${id}-title`} className="console-pane">
          <header className="dlg-head console-head">
            <div className="console-titles">
              <h2 className="console-title" id={`${id}-title`}>
                {localizer.message(TAB_MESSAGES[tab])}
              </h2>
              <p className="console-description">
                <span role="status">{saved}</span>
                {saved || storageOff ? null : localizer.message(TAB_DESCRIPTIONS[tab])}
              </p>
            </div>
            <button className="btn slim primary" onClick={(event) => onClose(isPointerPress(event))} type="button">
              <Play aria-hidden="true" />
              {localizer.message("ui.player.resume")}
            </button>
          </header>
          <MenuAlerts onRestartPlayer={onRestartPlayer} restartNeeded={restartNeeded} status={status} />
          {/* The key starts each section at its top. */}
          <div
            aria-labelledby={`${id}-title`}
            className="dlg-body emulator-menu-body"
            id={`${id}-panel`}
            key={tab}
            role="tabpanel"
          >
            <MenuSection {...props} />
          </div>
        </section>
        {/* Phone only: a strip on the left edge that starts the swipe back. */}
        <div aria-hidden="true" className="console-edge" />
        {/* Phone only: the sections again, where the app's own dock sits (see dialogs.css). */}
        <MenuDock onTabChange={onTabChange} tab={tab} tabs={tabs} />
      </div>
    </dialog>
  );
};

export type { PlayerMenuTab, PlayerStatus };
export { EmulatorPlayerMenu };
