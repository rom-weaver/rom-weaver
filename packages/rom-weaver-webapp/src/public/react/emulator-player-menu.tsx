import { X } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent, type MouseEvent, type ReactNode } from "react";
import type { EmulatorStateSlot } from "../../storage/browser/emulator-saves.ts";
import { EMULATOR_STATE_SLOTS } from "../../storage/browser/emulator-state-slots.ts";
import { formatByteSize } from "../../presentation/workflow-presentation.ts";
import { DropdownSelect } from "./components/ds/dropdown-select.tsx";
import type { EmulatorPlayerCommand, EmulatorPlayerState } from "./components/emulator-player-controls.ts";
import type { PlayerMenuData } from "./components/emulator-player-menu-script.ts";
import { useUiLocalizer } from "./settings-context.tsx";

const SLOTS = Array.from({ length: EMULATOR_STATE_SLOTS }, (_, index) => index + 1);
const PLAYER_MENU_TABS = ["states", "settings", "controls", "cheats", "game"] as const;

type PlayerMenuTab = (typeof PLAYER_MENU_TABS)[number];

type PlayerCommandSender = (command: EmulatorPlayerCommand, value?: unknown) => void;

type EmulatorPlayerMenuProps = {
  tab: PlayerMenuTab;
  onTabChange: (tab: PlayerMenuTab) => void;
  onClose: () => void;
  /** Unset until the frame has answered. */
  data: PlayerMenuData | undefined;
  player: EmulatorPlayerState | undefined;
  send: PlayerCommandSender;
  slots: readonly EmulatorStateSlot[];
  thumbnails: Readonly<Record<number, string>>;
  storageEnabled: boolean;
  status: string;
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

const StatesTab = ({
  send,
  slots,
  thumbnails,
  storageEnabled,
  onClose,
}: Pick<EmulatorPlayerMenuProps, "send" | "slots" | "thumbnails" | "storageEnabled" | "onClose">) => {
  const localizer = useUiLocalizer();
  if (!storageEnabled) return <p>{localizer.message("ui.player.storageOff")}</p>;
  return (
    <ul className="emulator-menu-slots">
      {SLOTS.map((slot) => {
        const entry = slots.find((candidate) => candidate.slot === slot);
        const name = localizer.message("ui.player.slot", { slot });
        return (
          <li key={slot}>
            <span className="emulator-menu-thumb">
              {thumbnails[slot] ? <img alt="" src={thumbnails[slot]} /> : null}
            </span>
            <strong>{name}</strong>
            <span className="emulator-menu-note">
              {entry
                ? entry.savedAt
                  ? new Date(entry.savedAt).toLocaleString(localizer.locale, { dateStyle: "short", timeStyle: "short" })
                  : formatByteSize(entry.size)
                : localizer.message("ui.player.emptySlot")}
            </span>
            <span className="emulator-menu-row-actions">
              <button
                aria-label={`${localizer.message("ui.player.save")}: ${name}`}
                className="btn slim"
                onClick={() => send("save-state", slot)}
                type="button"
              >
                {localizer.message("ui.player.save")}
              </button>
              <button
                aria-label={`${localizer.message("ui.player.load")}: ${name}`}
                className="btn slim primary"
                disabled={!entry}
                onClick={() => {
                  send("load-state", slot);
                  onClose();
                }}
                type="button"
              >
                {localizer.message("ui.player.load")}
              </button>
            </span>
          </li>
        );
      })}
    </ul>
  );
};

const SettingsTab = ({
  data,
  send,
  onRestartPlayer,
}: Pick<EmulatorPlayerMenuProps, "send" | "onRestartPlayer"> & { data: PlayerMenuData }) => {
  const localizer = useUiLocalizer();
  const id = useId();
  const [restartNeeded, setRestartNeeded] = useState(false);
  if (!data.sections.length) return <p>{localizer.message("ui.player.noSettings")}</p>;
  return (
    <>
      {restartNeeded ? (
        <div className="emulator-menu-restart" role="status">
          <span>{localizer.message("ui.player.restartNeeded")}</span>
          <button className="btn slim primary" onClick={onRestartPlayer} type="button">
            {localizer.message("ui.player.restartToApply")}
          </button>
        </div>
      ) : null}
      {data.sections.map((section, sectionIndex) => (
        <details className="emulator-menu-section" key={section.title} open={sectionIndex === 0}>
          <summary>{section.title || localizer.message("ui.player.general")}</summary>
          {section.settings.map((setting, settingIndex) => {
            const inputId = `${id}-${sectionIndex}-${settingIndex}`;
            return (
              <div className="emulator-menu-field" key={setting.id}>
                <label htmlFor={inputId}>
                  {setting.label}
                  {setting.info ? <small>{setting.info}</small> : null}
                </label>
                <DropdownSelect
                  className="select"
                  id={inputId}
                  onChange={(event) => {
                    send("setting", { id: setting.id, value: event.currentTarget.value });
                    if (setting.restart) setRestartNeeded(true);
                  }}
                  value={setting.value}
                >
                  {setting.choices.map((choice) => (
                    <option key={choice.value} value={choice.value}>
                      {choice.label}
                    </option>
                  ))}
                </DropdownSelect>
              </div>
            );
          })}
        </details>
      ))}
    </>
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
      <fieldset className="seg seg-fit emulator-menu-players">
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
      <div className="emulator-menu-field">
        <label htmlFor={`${id}-gamepad`}>{localizer.message("ui.player.gamepad")}</label>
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
      </div>
      <ul className="emulator-menu-controls">
        {data.controls.map((control) => {
          const bound = control.players[player];
          const target = { id: control.id, player };
          const active = binding?.player === player && binding.id === control.id;
          const label = asSentence(control.label);
          return (
            <li className={active ? "is-binding" : undefined} key={control.id}>
              <strong>{label}</strong>
              {active ? (
                <span className="emulator-menu-note" role="status">
                  {localizer.message("ui.player.bindWaiting")}
                </span>
              ) : (
                <span className="emulator-menu-keys">
                  <kbd title={localizer.message("ui.player.keyboard")}>{bound?.key ? asSentence(bound.key) : "-"}</kbd>
                  <kbd title={localizer.message("ui.player.gamepad")}>{bound?.pad ? asSentence(bound.pad) : "-"}</kbd>
                </span>
              )}
              <span className="emulator-menu-row-actions">
                {control.canAutofire ? (
                  <label className="emulator-menu-check">
                    <input
                      checked={bound?.autofire ?? false}
                      onChange={(event) => send("autofire", { ...target, value: event.currentTarget.checked })}
                      type="checkbox"
                    />
                    {localizer.message("ui.player.autofire")}
                  </label>
                ) : null}
                <button
                  aria-label={`${localizer.message(active ? "ui.player.cancel" : "ui.player.set")}: ${label}`}
                  className="btn slim"
                  onClick={() => (active ? send("bind-cancel") : send("bind-start", target))}
                  type="button"
                >
                  {localizer.message(active ? "ui.player.cancel" : "ui.player.set")}
                </button>
                <button
                  aria-label={`${localizer.message("ui.player.clear")}: ${label}`}
                  className="btn slim ghost"
                  onClick={() => send("bind-clear", target)}
                  type="button"
                >
                  {localizer.message("ui.player.clear")}
                </button>
              </span>
            </li>
          );
        })}
      </ul>
      <div className="emulator-menu-actions">
        <button className="btn slim" onClick={() => send("bind-reset")} type="button">
          {localizer.message("ui.player.resetControls")}
        </button>
        <button className="btn slim ghost" onClick={() => send("bind-clear-all")} type="button">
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
        <ul className="emulator-menu-cheats">
          {data.cheats.map((cheat, index) => (
            <li key={keys[index]}>
              <label className="emulator-menu-check">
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
                  className="btn slim ghost"
                  onClick={() => send("cheat-remove", index)}
                  type="button"
                >
                  <X aria-hidden="true" />
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p>{localizer.message("ui.player.noCheats")}</p>
      )}
      <form className="emulator-menu-cheat-form" onSubmit={add}>
        <label htmlFor={`${id}-name`}>{localizer.message("ui.player.cheatName")}</label>
        <input
          className="input"
          id={`${id}-name`}
          onChange={(event) => setName(event.currentTarget.value)}
          value={name}
        />
        <label htmlFor={`${id}-code`}>{localizer.message("ui.player.cheatCode")}</label>
        <textarea
          className="input"
          id={`${id}-code`}
          onChange={(event) => setCode(event.currentTarget.value)}
          rows={3}
          spellCheck={false}
          value={code}
        />
        <button className="btn slim primary" disabled={!(name.trim() && code.trim())} type="submit">
          {localizer.message("ui.player.addCheat")}
        </button>
        <p className="emulator-menu-note">{localizer.message("ui.player.cheatNote")}</p>
      </form>
    </>
  );
};

const GameAction = ({ children, onClick }: { children: ReactNode; onClick: (event: MouseEvent) => void }) => (
  <button className="btn" onClick={onClick} type="button">
    {children}
  </button>
);

const GameTab = ({
  player,
  send,
  onToggleRewind,
  onRestartGame,
  onNextDisc,
}: Pick<EmulatorPlayerMenuProps, "player" | "send" | "onToggleRewind" | "onRestartGame" | "onNextDisc">) => {
  const localizer = useUiLocalizer();
  const id = useId();
  const [confirmRestart, setConfirmRestart] = useState(false);
  const volume = Math.round((player?.volume ?? 0) * 100);
  return (
    <>
      <div className="emulator-menu-actions">
        <GameAction
          onClick={() => {
            if (confirmRestart) onRestartGame();
            setConfirmRestart((current) => !current);
          }}
        >
          {localizer.message(confirmRestart ? "ui.player.restartConfirm" : "ui.player.restart")}
        </GameAction>
        {player && player.discCount > 1 ? (
          <GameAction onClick={onNextDisc}>
            {localizer.message("ui.player.disc", { count: player.discCount, disc: player.disc + 1 })}
          </GameAction>
        ) : null}
        <GameAction onClick={onToggleRewind}>
          {localizer.message(player?.rewind ? "ui.player.rewindOff" : "ui.player.rewindOn")}
        </GameAction>
        <GameAction onClick={() => send("screenshot")}>{localizer.message("ui.player.screenshot")}</GameAction>
        <GameAction onClick={() => send("record", !player?.recording)}>
          {localizer.message(player?.recording ? "ui.player.stopRecording" : "ui.player.record")}
        </GameAction>
        <GameAction onClick={() => send("store-save")}>{localizer.message("ui.player.storeSave")}</GameAction>
        <GameAction onClick={() => send("mute", !player?.muted)}>
          {localizer.message(player?.muted ? "ui.player.unmute" : "ui.player.mute")}
        </GameAction>
      </div>
      <div className="emulator-menu-field">
        <label htmlFor={`${id}-volume`}>{localizer.message("ui.player.volume")}</label>
        <input
          id={`${id}-volume`}
          max="100"
          min="0"
          onChange={(event) => send("volume", Number(event.currentTarget.value) / 100)}
          type="range"
          value={volume}
        />
      </div>
      <p className="emulator-menu-note">
        {localizer.message("ui.player.about")}{" "}
        <a href="https://github.com/EmulatorJS/EmulatorJS" rel="noreferrer" target="_blank">
          EmulatorJS
        </a>
        {" · "}
        <a href="https://github.com/libretro/RetroArch" rel="noreferrer" target="_blank">
          RetroArch
        </a>
      </p>
    </>
  );
};

/**
 * The game's menu. It covers the whole player while the game waits, so nothing of it sits over a running picture.
 */
const EmulatorPlayerMenu = (props: EmulatorPlayerMenuProps) => {
  const { tab, onTabChange, onClose, data, status } = props;
  const localizer = useUiLocalizer();
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    menuRef.current?.focus({ preventScroll: true });
    return () => opener?.focus({ preventScroll: true });
  }, []);

  const tabLabels = {
    cheats: "ui.player.cheats",
    controls: "ui.player.controls",
    game: "ui.player.game",
    settings: "ui.player.settings",
    states: "ui.player.states",
  } as const;
  const loading = <p>{localizer.message("ui.player.loading")}</p>;

  return (
    <div
      aria-label={localizer.message("ui.player.menu")}
      className="emulator-menu"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        // Escape would otherwise also close the fallback fullscreen dialog.
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
      ref={menuRef}
      role="dialog"
      tabIndex={-1}
    >
      <div className="emulator-menu-head">
        <fieldset className="seg emulator-menu-tabs">
          <legend className="sr-only">{localizer.message("ui.player.menu")}</legend>
          {PLAYER_MENU_TABS.map((name) => (
            <button
              aria-pressed={tab === name}
              className="seg-btn"
              key={name}
              onClick={() => onTabChange(name)}
              type="button"
            >
              {localizer.message(tabLabels[name])}
            </button>
          ))}
        </fieldset>
        <button className="btn slim primary" onClick={onClose} type="button">
          {localizer.message("ui.player.resume")}
        </button>
      </div>
      {status ? (
        <p className="emulator-menu-status" role="status">
          {status}
        </p>
      ) : null}
      <div className="emulator-menu-body">
        {tab === "states" ? <StatesTab {...props} /> : null}
        {tab === "settings" ? data ? <SettingsTab {...props} data={data} /> : loading : null}
        {tab === "controls" ? data ? <ControlsTab data={data} send={props.send} /> : loading : null}
        {tab === "cheats" ? data ? <CheatsTab data={data} send={props.send} /> : loading : null}
        {tab === "game" ? <GameTab {...props} /> : null}
      </div>
    </div>
  );
};

export type { PlayerMenuTab };
export { EmulatorPlayerMenu };
