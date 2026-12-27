import { Search } from "lucide-react";
import { memo, useCallback, useDeferredValue, useEffect, useMemo, useState } from "react";
import { getErrorMessage } from "../../lib/errors.ts";
import { useLatestRef } from "../../public/react/use-latest-ref.ts";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";
import { canonicalPlatform, platformLabel } from "./save-platform.ts";
import type { SaveGameDefinition } from "../../wasm/generated/rom-weaver-rust-types.d.ts";

type BrowseFilter = { query: string; system: string };

type GameFile = { id: string; number: number };

type GameVariant = { id: string; label: string };

/** One browsable game: the profile that edits every file, if any, and one profile per file or per region and card block. */
type GameChoice = {
  allFilesId: string | null;
  files: GameFile[];
  variants: GameVariant[];
  name: string;
  platform: string;
  searchText: string;
};

/** The lowercase text a search matches is built once per game, not per keystroke. */
const newChoice = (name: string, platform: string): GameChoice => ({
  allFilesId: null,
  files: [],
  variants: [],
  name,
  platform,
  searchText: `${name} ${platformLabel(platform)}`.toLowerCase(),
});

/**
 * One choice per game. The catalog lists each file of a multi-file save, and each region
 * and card block of a memory-card game, as its own profile; fold those into their game,
 * together with the game's all-files profile.
 */
const groupGames = (games: SaveGameDefinition[]): GameChoice[] => {
  const choices: GameChoice[] = [];
  const byName = new Map<string, GameChoice>();
  for (const { file, identity, platform, variant } of games) {
    const name = file?.game ?? variant?.game ?? identity.name;
    let choice = byName.get(name);
    if (!choice || (!file && choice.allFilesId)) {
      choice = newChoice(name, canonicalPlatform(platform));
      byName.set(name, choice);
      choices.push(choice);
    }
    if (file) choice.files.push({ id: identity.id, number: file.number });
    else if (variant) choice.variants.push({ id: identity.id, label: variant.label });
    else choice.allFilesId = identity.id;
  }
  for (const choice of choices) {
    choice.files.sort((a, b) => a.number - b.number);
    choice.searchText = [choice.searchText, ...choice.variants.map((variant) => variant.label.toLowerCase())].join(" ");
  }
  return choices;
};

const filterGames = (games: GameChoice[], system: string, needle: string) =>
  games.filter((game) => (!system || game.platform === system) && game.searchText.includes(needle));

const BrowserNotice = ({ failed, loaded, onRetry }: { failed: boolean; loaded: boolean; onRetry: () => void }) => {
  const localizer = useUiLocalizer();
  return (
    <div className="save-browser">
      {failed ? (
        <button className="btn ghost" onClick={onRetry} type="button">
          {localizer.message("ui.saves.browse.retry")}
        </button>
      ) : (
        <p className="drop-tray-note">
          {localizer.message(loaded ? "ui.saves.generator.none" : "ui.saves.generator.loading")}
        </p>
      )}
    </div>
  );
};

/** Loads every supported game from the wasm worker, and reports a failed load through `onError`. `generationIds` marks the profiles that can also start a fresh save. */
const useSaveGames = (onError: (message: string) => void) => {
  const [games, setGames] = useState<GameChoice[] | null>(null);
  const [generationIds, setGenerationIds] = useState<ReadonlySet<string>>(new Set());
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    onError("");
    setFailed(false);
    void (async () => {
      try {
        const { listSaveGames } = await import("../../platform/browser/browser-save-api.ts");
        const result = await listSaveGames(controller.signal);
        if (controller.signal.aborted) return;
        setGenerationIds(new Set(result.generationGames ?? []));
        setGames(groupGames(result.games ?? []));
      } catch (cause) {
        if (controller.signal.aborted) return;
        setFailed(true);
        onError(getErrorMessage(cause));
      }
    })();
    return () => {
      controller.abort();
      onError("");
    };
  }, [onError]);
  return { failed, games, generationIds };
};

type GameCardProps = {
  disabled: boolean;
  game: GameChoice;
  /** The search text; only variant cards read it, to preselect a matching variant. */
  needle: string;
  onPick: (gameId: string, name: string) => void;
};

/** One select over a game's regions and card blocks, and a button that opens the chosen one. */
const VariantPicker = ({ disabled, game, needle, onPick }: GameCardProps) => {
  const localizer = useUiLocalizer();
  const [pickedId, setPickedId] = useState<string | null>(null);
  const matching = game.variants.find((variant) => variant.label.toLowerCase().includes(needle));
  const chosenId = pickedId ?? (matching ?? game.variants[0])?.id ?? "";
  const label = localizer.message("ui.saves.browse.profile");
  return (
    <>
      <select
        aria-label={`${game.name}: ${label}`}
        className="select"
        disabled={disabled}
        onChange={(event) => setPickedId(event.currentTarget.value)}
        value={chosenId}
      >
        {game.variants.map((variant) => (
          <option key={variant.id} value={variant.id}>
            {variant.label}
          </option>
        ))}
      </select>
      <button
        aria-label={`${game.name}: ${localizer.message("ui.saves.browse.open")}`}
        className="btn slim ghost"
        disabled={disabled}
        onClick={() => {
          const chosen = game.variants.find((variant) => variant.id === chosenId);
          if (chosen) onPick(chosen.id, `${game.name}, ${chosen.label}`);
        }}
        type="button"
      >
        {localizer.message("ui.saves.browse.open")}
      </button>
    </>
  );
};

/** Memoized so a keystroke re-renders only the cards that appear, not every card that stays. */
const GameCard = memo(({ disabled, game, needle, onPick }: GameCardProps) => {
  const localizer = useUiLocalizer();
  const title = (
    <>
      <span>{game.name}</span>
      <span className="mono">{platformLabel(game.platform)}</span>
    </>
  );
  const { allFilesId } = game;
  return (
    <div className="save-editor-pick">
      {allFilesId ? (
        <button
          className="save-editor-record"
          disabled={disabled}
          onClick={() => onPick(allFilesId, game.name)}
          type="button"
        >
          {title}
        </button>
      ) : (
        <div className="save-editor-pick-title">{title}</div>
      )}
      {game.files.map((file) => {
        const label = localizer.message("ui.saves.editor.file", { n: file.number });
        return (
          <button
            aria-label={`${game.name}: ${label}`}
            className="btn slim ghost"
            disabled={disabled}
            key={file.id}
            onClick={() => onPick(file.id, `${game.name}, ${label}`)}
            type="button"
          >
            {label}
          </button>
        );
      })}
      {game.variants.length ? <VariantPicker disabled={disabled} game={game} needle={needle} onPick={onPick} /> : null}
    </div>
  );
});

/** The matching games as cards; pressing one opens its editor. A multi-file game gets one button per file, and a game with regions or card blocks a select and an Open button. */
const GameCardList = ({ disabled, games, needle, onPick }: { games: GameChoice[] } & Omit<GameCardProps, "game">) => {
  const localizer = useUiLocalizer();
  if (!games.length) return null;
  return (
    <fieldset aria-label={localizer.message("ui.saves.generator.gameLabel")} className="save-editor-records">
      <div className="save-editor-candidate-list">
        {games.map((game) => (
          <GameCard
            disabled={disabled}
            game={game}
            key={game.allFilesId ?? game.files[0]?.id ?? game.variants[0]?.id ?? game.name}
            needle={game.variants.length ? needle : ""}
            onPick={onPick}
          />
        ))}
      </div>
    </fieldset>
  );
};

/** Search and system filter over every supported game.
 * The list comes from the wasm worker. It loads when the tab is first opened. */
const GameBrowserPanel = ({
  disabled,
  filter,
  onError,
  onFilterChange,
  onGenerate,
  onOpenProfile,
  onRetry,
}: {
  disabled: boolean;
  filter: BrowseFilter;
  onFilterChange: (filter: BrowseFilter) => void;
  onError: (message: string) => void;
  onGenerate: (game: string) => Promise<void>;
  /** A game without fresh-save generation: open the drop flow with this profile preselected. */
  onOpenProfile: (id: string, name: string) => void;
  onRetry: () => void;
}) => {
  const localizer = useUiLocalizer();
  const { failed, games, generationIds } = useSaveGames(onError);
  const { query, system } = filter;

  const systems = useMemo(
    () => [...new Set((games ?? []).map((game) => game.platform).filter(Boolean))].sort(),
    [games],
  );
  const needle = useDeferredValue(query).trim().toLowerCase();
  const visible = useMemo(() => filterGames(games ?? [], system, needle), [games, needle, system]);
  // The parent recreates its handlers every render; a stable pickGame keeps the memoized cards from re-rendering.
  const handlers = useLatestRef({ generationIds, onGenerate, onOpenProfile });
  const pickGame = useCallback(
    (gameId: string, name: string) => {
      const current = handlers.current;
      if (current.generationIds.has(gameId)) void current.onGenerate(gameId);
      else current.onOpenProfile(gameId, name);
    },
    [handlers],
  );

  if (!games?.length) return <BrowserNotice failed={failed} loaded={games !== null} onRetry={onRetry} />;
  return (
    <div className="save-browser">
      <div className="save-editor-toolbar">
        <label className="save-editor-search">
          <Search aria-hidden="true" />
          <input
            aria-label={localizer.message("ui.saves.browse.search")}
            className="input"
            onChange={(event) => onFilterChange({ ...filter, query: event.currentTarget.value })}
            placeholder={localizer.message("ui.saves.browse.search")}
            type="search"
            value={query}
          />
        </label>
        <select
          aria-label={localizer.message("ui.saves.browse.system")}
          className="select"
          onChange={(event) => onFilterChange({ ...filter, system: event.currentTarget.value })}
          value={system}
        >
          <option value="">{localizer.message("ui.saves.browse.allSystems")}</option>
          {systems.map((platform) => (
            <option key={platform} value={platform}>
              {platformLabel(platform)}
            </option>
          ))}
        </select>
      </div>
      <GameCardList disabled={disabled} games={visible} needle={needle} onPick={pickGame} />
      <p className="drop-tray-note" role="status">
        {visible.length ? "" : localizer.message("ui.saves.browse.noMatch")}
      </p>
    </div>
  );
};

type SaveGameBrowserProps = Omit<Parameters<typeof GameBrowserPanel>[0], "onRetry">;

export const EMPTY_BROWSE_FILTER: BrowseFilter = { query: "", system: "" };
export type { BrowseFilter };

/** Remounts the panel to retry a failed load; the search and system filter stay. */
export const SaveGameBrowser = (props: SaveGameBrowserProps) => {
  const [attempt, setAttempt] = useState(0);
  return <GameBrowserPanel {...props} key={attempt} onRetry={() => setAttempt((count) => count + 1)} />;
};
