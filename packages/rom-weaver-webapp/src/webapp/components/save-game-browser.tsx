import { Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";
import type { SaveGameDefinition } from "../../wasm/generated/rom-weaver-rust-types.d.ts";

type GameChoice = { fileOneId: string | null; id: string; name: string; platform: string };

const FILE_ONE_SUFFIX = / \(File 1 schema\)$/;

/**
 * One choice per game. The catalog lists a game's File 1 profile as a separate
 * entry named "<game> (File 1 schema)"; fold it into the game it belongs to so
 * the file scope is a choice after the game, not a second game.
 */
const groupGames = (games: SaveGameDefinition[]): GameChoice[] => {
  const fileOne = new Map<string, string>();
  const choices: GameChoice[] = [];
  for (const entry of games) {
    if (FILE_ONE_SUFFIX.test(entry.identity.name))
      fileOne.set(entry.identity.name.replace(FILE_ONE_SUFFIX, ""), entry.identity.id);
    else choices.push({ fileOneId: null, id: entry.identity.id, name: entry.identity.name, platform: entry.platform });
  }
  const grouped = choices.map((choice) => {
    const id = fileOne.get(choice.name) ?? null;
    fileOne.delete(choice.name);
    return { ...choice, fileOneId: id };
  });
  // A File 1 profile with no all-files twin stays reachable under the game's own name.
  for (const [name, id] of fileOne) grouped.push({ fileOneId: null, id, name, platform: "" });
  return grouped;
};

const matchesQuery = (game: GameChoice, query: string) => `${game.name} ${game.platform}`.toLowerCase().includes(query);

/** Search and system filter over the games that can start a fresh save. The list comes from the wasm worker, so it loads when the browser first opens. */
export const SaveGameBrowser = ({
  disabled,
  onError,
  onGenerate,
}: {
  disabled: boolean;
  onError: (message: string) => void;
  onGenerate: (game: string) => Promise<void>;
}) => {
  const localizer = useUiLocalizer();
  const [games, setGames] = useState<GameChoice[] | null>(null);
  const [query, setQuery] = useState("");
  const [system, setSystem] = useState("");
  const [fileOnly, setFileOnly] = useState(false);
  const [picked, setPicked] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    onError("");
    void (async () => {
      try {
        const { listSaveGames } = await import("../../platform/browser/browser-save-api.ts");
        const result = await listSaveGames(controller.signal);
        if (controller.signal.aborted) return;
        const supported = (result.games ?? []).filter((entry) => result.generationGames?.includes(entry.identity.id));
        setGames(groupGames(supported));
      } catch (cause) {
        if (!controller.signal.aborted) onError(cause instanceof Error ? cause.message : String(cause));
      }
    })();
    return () => controller.abort();
  }, [onError]);

  const systems = useMemo(
    () => [...new Set((games ?? []).map((game) => game.platform).filter(Boolean))].sort(),
    [games],
  );
  const needle = query.trim().toLowerCase();
  const visible = (games ?? []).filter((game) => (!system || game.platform === system) && matchesQuery(game, needle));
  const selected = games?.find((entry) => entry.id === picked);
  const gameId = fileOnly && selected?.fileOneId ? selected.fileOneId : picked;

  if (!games) return <p className="drop-tray-note">{localizer.message("ui.saves.generator.loading")}</p>;
  if (!games.length) return <p className="drop-tray-note">{localizer.message("ui.saves.generator.none")}</p>;
  return (
    <div className="save-browser">
      <div className="save-editor-toolbar">
        <label className="save-editor-search">
          <Search aria-hidden="true" />
          <input
            aria-label={localizer.message("ui.saves.browse.search")}
            className="input"
            onChange={(event) => setQuery(event.currentTarget.value)}
            placeholder={localizer.message("ui.saves.browse.search")}
            type="search"
            value={query}
          />
        </label>
        <select
          aria-label={localizer.message("ui.saves.browse.system")}
          className="select"
          onChange={(event) => setSystem(event.currentTarget.value)}
          value={system}
        >
          <option value="">{localizer.message("ui.saves.browse.allSystems")}</option>
          {systems.map((platform) => (
            <option key={platform} value={platform}>
              {platform.toUpperCase()}
            </option>
          ))}
        </select>
      </div>
      {visible.length ? (
        <fieldset aria-label={localizer.message("ui.saves.generator.gameLabel")} className="save-editor-records">
          <div className="save-editor-candidate-list">
            {visible.map((game) => (
              <button
                aria-pressed={game.id === picked}
                className="save-editor-record"
                disabled={disabled}
                key={game.id}
                onClick={() => {
                  setPicked(game.id);
                  setFileOnly(false);
                }}
                type="button"
              >
                <span>{game.name}</span>
                <span className="mono">{game.platform.toUpperCase()}</span>
              </button>
            ))}
          </div>
        </fieldset>
      ) : (
        <p className="drop-tray-note" role="status">
          {localizer.message("ui.saves.browse.noMatch")}
        </p>
      )}
      <div className="drop-tray-control">
        {selected?.fileOneId ? (
          <select
            aria-label="Files to edit"
            className="select"
            disabled={disabled}
            onChange={(event) => setFileOnly(event.currentTarget.value === "file-1")}
            value={fileOnly ? "file-1" : "all"}
          >
            <option value="all">All files</option>
            <option value="file-1">File 1 only</option>
          </select>
        ) : null}
        <button className="btn" disabled={disabled || !picked} onClick={() => void onGenerate(gameId)} type="button">
          {localizer.message("ui.saves.generator.create")}
        </button>
      </div>
    </div>
  );
};
