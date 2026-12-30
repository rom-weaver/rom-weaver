import { Pencil, Plus, Search, Trash2 } from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useId, useMemo, useState } from "react";
import { type CheatDatabaseRecord, type CheatRomIdentity, searchCheatRecords } from "../../lib/cheats/index.ts";
import type { Localizer } from "../../presentation/localization/index.ts";
import type { PlayerCheat, PlayerMenuData } from "./components/emulator-player-menu-script.ts";
import { CheatGamePicker } from "./components/cheat-game-search.tsx";
import { type CheatDatabaseRecordsState, useCheatDatabaseRecords } from "./components/use-cheat-database-records.ts";
import type { PlayerCommandSender } from "./emulator-menu-controls.tsx";
import { useUiLocalizer } from "./settings-context.tsx";

/** What names the running ROM to the cheat database. */
type PlayerCheatRom = { checksum: string; fileName: string; platform?: string };

const DATABASE_ROWS = 100;
/** The SNES core copies a code into 256 bytes and the Genesis core cuts it off there. */
const SHORT_CODE_SYSTEMS: ReadonlySet<string> = new Set(["genesis", "snes"]);
const SHORT_CODE_LIMIT = 255;

/** Keeps the game picked by hand for a ROM, so the menu can open on it again. */
const pickedGameKey = (checksum: string): string => `rom-weaver-cheat-game:${checksum}`;

const readPickedGame = (checksum: string): string => {
  try {
    return localStorage.getItem(pickedGameKey(checksum)) ?? "";
  } catch {
    return "";
  }
};

const storePickedGame = (checksum: string, gameId: string): void => {
  try {
    if (gameId) localStorage.setItem(pickedGameKey(checksum), gameId);
    else localStorage.removeItem(pickedGameKey(checksum));
  } catch {
    // Storage is blocked: the pick lasts only while the Cheats tab is shown.
  }
};

const cheatKey = (name: string, code: string): string => `${name}\n${code}`;

/** EmulatorJS knows a cheat by its place in the list. Two can share a name and a code. */
const listKeys = (cheats: readonly PlayerCheat[]): string[] => {
  const seen = new Map<string, number>();
  return cheats.map((cheat) => {
    const base = cheatKey(cheat.name, cheat.code);
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return `${base}\n${count}`;
  });
};

type CodeRecord = CheatDatabaseRecord & { rawCode: string };

/** Some records have no description, and the player drops a cheat with no name. */
const recordName = (record: CodeRecord): string => record.description || record.rawCode;

const CheatNote = ({ children }: { children: ReactNode }) => (
  <p className="cheat-pick-empty" role="status">
    {children}
  </p>
);

/** Switches a database record on or off in the player's cheat list. */
const toggleRecord = (
  cheats: readonly PlayerCheat[],
  send: PlayerCommandSender,
  record: CodeRecord,
  on: boolean,
): void => {
  const same = (cheat: PlayerCheat) => cheat.name === recordName(record) && cheat.code === record.rawCode;
  if (!on) {
    const index = cheats.findIndex((cheat) => same(cheat) && cheat.enabled);
    if (index < 0) return;
    if (cheats[index]?.removable) send("cheat-remove", index);
    else send("cheat-toggle", { index, value: false });
    return;
  }
  const index = cheats.findIndex(same);
  if (index < 0) send("cheat-add", { code: record.rawCode, name: recordName(record) });
  else send("cheat-toggle", { index, value: true });
};

const GameCheats = ({
  cheats,
  records,
  send,
  system,
}: {
  cheats: readonly PlayerCheat[];
  records: readonly CheatDatabaseRecord[];
  send: PlayerCommandSender;
  system: string;
}) => {
  const localizer = useUiLocalizer();
  const [query, setQuery] = useState("");
  // A record without a code is a RetroArch memory cheat, which cores reject.
  const limit = SHORT_CODE_SYSTEMS.has(system) ? SHORT_CODE_LIMIT : Number.POSITIVE_INFINITY;
  const codes = records.filter((record): record is CodeRecord => !!record.rawCode && record.rawCode.length <= limit);
  if (!codes.length) return <CheatNote>{localizer.message("ui.cheats.noneAvailable")}</CheatNote>;
  const found = searchCheatRecords(codes, query);
  const enabled = new Set(cheats.filter((cheat) => cheat.enabled).map((cheat) => cheatKey(cheat.name, cheat.code)));
  return (
    <>
      <label className="cheat-search">
        <Search aria-hidden="true" />
        <span className="sr-only">{localizer.message("ui.cheats.search")}</span>
        <input
          className="input"
          onChange={(event) => setQuery(event.currentTarget.value)}
          placeholder={localizer.message("ui.cheats.searchPlaceholder")}
          type="search"
          value={query}
        />
      </label>
      {found.length ? (
        <ul className="setgroup emulator-cheats">
          {found.slice(0, DATABASE_ROWS).map((record) => (
            <li key={record.id}>
              <label className="popt opt">
                <input
                  checked={enabled.has(cheatKey(recordName(record), record.rawCode))}
                  onChange={(event) => toggleRecord(cheats, send, record, event.currentTarget.checked)}
                  type="checkbox"
                />
                <span>
                  <strong>{recordName(record)}</strong>
                  <code>{record.rawCode}</code>
                </span>
              </label>
            </li>
          ))}
        </ul>
      ) : (
        <CheatNote>{localizer.message("ui.cheats.noMatch")}</CheatNote>
      )}
      {found.length > DATABASE_ROWS ? (
        <CheatNote>
          {localizer.messageCount("ui.cheats.visibleOfTotal", found.length, { visible: DATABASE_ROWS })}
        </CheatNote>
      ) : null}
    </>
  );
};

/** Why the database has nothing to list yet, or `undefined` once the system's records are loaded. */
const databaseStatus = (
  { activeIndex, entry, loadError, loading, shard }: CheatDatabaseRecordsState,
  localizer: Localizer,
): string | undefined => {
  if (loadError) return localizer.message("ui.cheats.unavailable", { error: loadError });
  // Codes typed by hand can still work on a system the database has no records for.
  if (activeIndex && !entry) return localizer.message("ui.cheats.noneAvailable");
  if (!(activeIndex && shard) || loading) return localizer.message("ui.cheats.loading");
  return undefined;
};

const DatabaseCheats = ({
  cheats,
  rom,
  send,
}: {
  cheats: readonly PlayerCheat[];
  rom: PlayerCheatRom;
  send: PlayerCommandSender;
}) => {
  const localizer = useUiLocalizer();
  const { checksum, fileName, platform } = rom;
  const identity = useMemo<CheatRomIdentity>(
    () => ({ checksums: { sha1: checksum }, fileName, key: checksum, ...(platform ? { platform } : {}) }),
    [checksum, fileName, platform],
  );
  const database = useCheatDatabaseRecords({ inspectOnly: true, rom: identity });
  const { entry, game, match, setManualGameId, shard } = database;
  useEffect(() => {
    // A later database can name this ROM exactly, which beats an earlier pick.
    if (match.kind === "exact") return;
    const saved = readPickedGame(checksum);
    if (shard?.games.some((candidate) => candidate.id === saved)) setManualGameId(saved);
  }, [checksum, match.kind, setManualGameId, shard]);
  const pickGame = (gameId: string) => {
    storePickedGame(checksum, gameId);
    setManualGameId(gameId);
  };
  const status = databaseStatus(database, localizer);

  const content = () => {
    if (status || !(entry && shard)) return <CheatNote>{status}</CheatNote>;
    return (
      <>
        {game ? (
          <p className="cheat-pick-empty">{game.title}</p>
        ) : (
          <CheatNote>{localizer.message("ui.player.cheatNoGame", { platform: entry.platform })}</CheatNote>
        )}
        {match.kind === "exact" ? null : (
          <CheatGamePicker
            games={shard.games}
            onChange={pickGame}
            platform={entry.platform}
            unverified={match.kind === "title" || match.kind === "manual"}
            value={database.manualGameId}
          />
        )}
        {game ? (
          <GameCheats cheats={cheats} key={game.id} records={game.cheats} send={send} system={entry.cheatSystem} />
        ) : null}
      </>
    );
  };

  return (
    <section className="emulator-cheat-database">
      <div className="gtitle">{localizer.message("ui.player.cheatDatabase")}</div>
      {content()}
    </section>
  );
};

const CheatsEditor = ({
  data,
  rom,
  send,
}: {
  data: PlayerMenuData;
  rom: PlayerCheatRom;
  send: PlayerCommandSender;
}) => {
  const localizer = useUiLocalizer();
  const id = useId();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [editingKey, setEditingKey] = useState<string>();
  const keys = listKeys(data.cheats);
  // An edit ends when its cheat leaves the list.
  const editing = editingKey === undefined ? -1 : keys.indexOf(editingKey);
  const clear = () => {
    setEditingKey(undefined);
    setName("");
    setCode("");
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!(name.trim() && code.trim())) return;
    const cheat = { code: code.trim(), name: name.trim() };
    if (editing < 0) send("cheat-add", cheat);
    else send("cheat-update", { index: editing, ...cheat });
    clear();
  };
  const edit = (cheat: PlayerCheat, key: string) => {
    setEditingKey(key);
    setName(cheat.name);
    setCode(cheat.code);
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
                <>
                  <button
                    aria-label={localizer.message("ui.player.editCheat", { name: cheat.name })}
                    className="btn slim ghost emulator-icon-btn"
                    onClick={() => edit(cheat, keys[index] ?? "")}
                    title={localizer.message("ui.player.editCheatTitle")}
                    type="button"
                  >
                    <Pencil aria-hidden="true" />
                  </button>
                  <button
                    aria-label={localizer.message("ui.player.removeCheat", { name: cheat.name })}
                    className="btn slim ghost emulator-icon-btn"
                    onClick={() => send("cheat-remove", index)}
                    title={localizer.message("ui.common.remove")}
                    type="button"
                  >
                    <Trash2 aria-hidden="true" />
                  </button>
                </>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p>{localizer.message("ui.player.noCheats")}</p>
      )}
      <form className="setgroup emulator-cheat-form" onSubmit={submit}>
        <div className="gtitle">
          {localizer.message(editing < 0 ? "ui.player.addCheat" : "ui.player.editCheatTitle")}
        </div>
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
          {editing < 0 ? <Plus aria-hidden="true" /> : null}
          {localizer.message(editing < 0 ? "ui.player.addCheat" : "ui.player.saveCheat")}
        </button>
        {editing < 0 ? null : (
          <button className="btn ghost" onClick={clear} type="button">
            {localizer.message("ui.common.cancel")}
          </button>
        )}
      </form>
      {rom.checksum ? <DatabaseCheats cheats={data.cheats} key={rom.checksum} rom={rom} send={send} /> : null}
    </>
  );
};

export { CheatsEditor };
