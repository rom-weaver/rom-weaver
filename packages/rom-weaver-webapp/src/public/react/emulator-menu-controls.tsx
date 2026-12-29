import { Plus, Trash2 } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { DropdownSelect } from "./components/ds/dropdown-select.tsx";
import type { EmulatorPlayerCommand } from "./components/emulator-player-controls.ts";
import type { PlayerMenuData } from "./components/emulator-player-menu-script.ts";
import { ControlsBindingList } from "./emulator-controls-binding-list.tsx";
import { useUiLocalizer } from "./settings-context.tsx";

type PlayerCommandSender = (command: EmulatorPlayerCommand, value?: unknown) => void;

const ControlsEditor = ({ data, send }: { data: PlayerMenuData; send: PlayerCommandSender }) => {
  const localizer = useUiLocalizer();
  const id = useId();
  const rows = data.controls.map((control) => ({
    canAutofire: control.canAutofire,
    id: control.id,
    label: control.label,
    players: control.players,
  }));
  return (
    <ControlsBindingList
      binding={data.binding}
      controls={rows}
      onAutofire={(target, value) => send("autofire", { ...target, value })}
      onCancelBinding={() => send("bind-cancel")}
      onClear={(target) => send("bind-clear", target)}
      onClearAll={() => send("bind-clear-all")}
      onKey={(_target, keyCode) => send("bind-key", keyCode)}
      onReset={() => send("bind-reset")}
      onStartBinding={(target) => send("bind-start", target)}
      renderPlayerExtra={(player) => (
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
      )}
    />
  );
};

const CheatsEditor = ({ data, send }: { data: PlayerMenuData; send: PlayerCommandSender }) => {
  const localizer = useUiLocalizer();
  const id = useId();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  // EmulatorJS knows a cheat by its place in the list. Two can share a name and a code.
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
