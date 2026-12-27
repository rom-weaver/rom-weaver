import { Gamepad2, Keyboard, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { type FormEvent, useEffect, useId, useState } from "react";
import { join } from "./components/ds/cx.ts";
import { DropdownSelect } from "./components/ds/dropdown-select.tsx";
import type { EmulatorPlayerCommand } from "./components/emulator-player-controls.ts";
import type { PlayerControl, PlayerMenuData } from "./components/emulator-player-menu-script.ts";
import { useUiLocalizer } from "./settings-context.tsx";

type PlayerCommandSender = (command: EmulatorPlayerCommand, value?: unknown) => void;

/** EmulatorJS names controls and buttons in capitals or in lower case; the menu shows them as sentences. */
const asSentence = (value: string) => {
  const words = value.replaceAll("_", " ");
  if (words.length <= 3) return words.length === 1 ? words.toUpperCase() : words;
  const plain = words === words.toUpperCase() ? words.toLowerCase() : words;
  return plain.charAt(0).toUpperCase() + plain.slice(1);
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
              <label className="emulator-switch">
                <input
                  aria-label={`${localizer.message("ui.player.autofire")}: ${label}`}
                  checked={bound?.autofire ?? false}
                  onChange={(event) => send("autofire", { ...target, value: event.currentTarget.checked })}
                  type="checkbox"
                />
              </label>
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

const ControlsEditor = ({ data, send }: { data: PlayerMenuData; send: PlayerCommandSender }) => {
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

const CheatsEditor = ({ data, send }: { data: PlayerMenuData; send: PlayerCommandSender }) => {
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
        <p>{localizer.message("ui.player.noCheats")}</p>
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

export { CheatsEditor, ControlsEditor };
