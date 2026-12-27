import { useCallback, useEffect, useMemo, useState } from "react";
import {
  createCheatDatabaseClient,
  isUnsupportedCheatSystem,
  matchCheatGame,
  parseCheatDatabaseIndex,
  resolveCheatDatabaseEntry,
  resolveManualOnlyCheatSystem,
  selectManualGame,
  type CheatDatabaseClient,
  type CheatDatabaseEntry,
  type CheatDatabaseIndex,
  type CheatDatabaseSystem,
  type CheatGameMatch,
  type CheatGameRecord,
  type CheatManualOnlySystem,
  type CheatManualSystem,
  type CheatRomIdentity,
  type CheatSystemShard,
  type ClassifiedCheatRecord,
  type DatabaseCheatClassifier,
} from "../../../lib/cheats/index.ts";
import type { IdentifyCatalog } from "../../../lib/identify/identify-catalog.ts";
import { loadIdentifyIndexAndCatalog } from "../../../platform/browser/identify-packs.ts";

type CheatDatabaseRecordsInput = {
  rom: CheatRomIdentity | null;
  index?: CheatDatabaseIndex;
  catalog?: IdentifyCatalog;
  shard?: CheatSystemShard;
  client?: CheatDatabaseClient;
  classifyDatabaseCheats?: DatabaseCheatClassifier;
  /** Load and match raw rows without asking the ROM decoder to classify them. */
  inspectOnly?: boolean;
};

export type CheatDatabaseRecordsState = {
  activeCatalog?: IdentifyCatalog;
  activeIndex?: CheatDatabaseIndex;
  classificationError: string;
  classifying: boolean;
  entry?: CheatDatabaseEntry;
  game?: CheatGameRecord;
  loadError: string;
  loading: boolean;
  manualGameId: string;
  /** A user-selected database system used when ROM identification has no platform. */
  manualEntrySlug: string;
  /** Set only when no shard covers the ROM's system but the decoder does. */
  manualOnlySystem?: CheatManualOnlySystem;
  /** Every system a hand-entered code may be classified against for this ROM. */
  manualSystem?: CheatManualSystem;
  match: CheatGameMatch;
  records: ClassifiedCheatRecord[];
  referenceRom: CheatRomIdentity | null;
  setReferenceRom: (identity: CheatRomIdentity | null) => void;
  setManualEntrySlug: (slug: string) => void;
  setManualGameId: (id: string) => void;
  shard?: CheatSystemShard;
  system?: CheatDatabaseSystem;
  /** The staged ROM names a platform no shard and no decoder covers. */
  unsupportedSystem: boolean;
};

const loadCheatDatabase = async (): Promise<{ index: CheatDatabaseIndex; catalog: IdentifyCatalog | undefined }> => {
  const { index, catalog } = await loadIdentifyIndexAndCatalog();
  const parsed = parseCheatDatabaseIndex(index);
  if (!parsed) throw new Error("This deployment ships no cheat database.");
  return { index: parsed, catalog };
};

const matchGame = (match: CheatGameMatch) => ("game" in match ? match.game : undefined);

/** The shard, unless it still belongs to another system. */
const shardForSystem = (
  shard: CheatSystemShard | undefined,
  system: CheatDatabaseSystem | undefined,
): CheatSystemShard | undefined => (shard?.system === system ? shard : undefined);

const useCheatDatabaseRecords = ({
  rom,
  index,
  catalog,
  shard: suppliedShard,
  client: suppliedClient,
  classifyDatabaseCheats,
  inspectOnly = false,
}: CheatDatabaseRecordsInput): CheatDatabaseRecordsState => {
  const [loadedShard, setLoadedShard] = useState<CheatSystemShard>();
  const [loadedIndex, setLoadedIndex] = useState<CheatDatabaseIndex>();
  const [loadedCatalog, setLoadedCatalog] = useState<IdentifyCatalog>();
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [manualGameId, setManualGameId] = useState("");
  const [manualEntrySlug, updateManualEntrySlug] = useState("");
  const [referenceRom, updateReferenceRom] = useState<CheatRomIdentity | null>(null);
  const setReferenceRom = useCallback((identity: CheatRomIdentity | null) => {
    setManualGameId("");
    updateManualEntrySlug("");
    updateReferenceRom(identity);
  }, []);
  const setManualEntrySlug = useCallback((slug: string) => {
    updateReferenceRom(null);
    updateManualEntrySlug(slug);
  }, []);
  const [records, setRecords] = useState<ClassifiedCheatRecord[]>([]);
  const [classificationError, setClassificationError] = useState("");
  const [classifying, setClassifying] = useState(false);

  const activeIndex = index ?? loadedIndex;
  const activeCatalog = catalog ?? loadedCatalog;
  const automaticEntry = useMemo(
    () => resolveCheatDatabaseEntry(activeIndex, activeCatalog, referenceRom ?? rom),
    [activeCatalog, activeIndex, referenceRom, rom],
  );
  const entry = useMemo(
    () =>
      manualEntrySlug ? activeIndex?.entries.find((candidate) => candidate.slug === manualEntrySlug) : automaticEntry,
    [activeIndex, automaticEntry, manualEntrySlug],
  );
  const entrySlug = entry?.slug;
  const system = entry?.cheatSystem;
  // The decoder covers systems no shard does (PlayStation). Those keep manual
  // entry, without a game list to browse.
  const manualOnlySystem = system ? undefined : resolveManualOnlyCheatSystem(activeCatalog, referenceRom ?? rom);
  const manualSystem: CheatManualSystem | undefined = system ?? manualOnlySystem;

  // Nothing loads until a ROM is staged: the step is idle without one.
  const hasRom = !!rom;
  const romKey = rom?.key;
  useEffect(() => {
    if (index || !hasRom) return;
    let active = true;
    setLoadError("");
    void loadCheatDatabase()
      .then((loaded) => {
        if (!active) return;
        setLoadedIndex(loaded.index);
        setLoadedCatalog(loaded.catalog);
      })
      .catch((reason: unknown) => {
        if (active) setLoadError(reason instanceof Error ? reason.message : "The cheat database is unavailable.");
      });
    return () => {
      active = false;
    };
  }, [hasRom, index]);

  useEffect(() => {
    if (!romKey) {
      setManualEntrySlug("");
      setManualGameId("");
      return;
    }
    setManualEntrySlug("");
    setManualGameId("");
  }, [romKey, setManualEntrySlug]);

  useEffect(() => {
    if (manualEntrySlug && !activeIndex?.entries.some((candidate) => candidate.slug === manualEntrySlug)) {
      setManualEntrySlug("");
    }
  }, [activeIndex, manualEntrySlug, setManualEntrySlug]);

  useEffect(() => {
    if (!entrySlug) {
      setManualGameId("");
      return;
    }
    setManualGameId("");
  }, [entrySlug]);

  useEffect(() => {
    if (suppliedShard || !entry) {
      setLoading(false);
      setLoadError("");
      setLoadedShard(undefined);
      return;
    }
    const client = suppliedClient ?? createCheatDatabaseClient();
    let active = true;
    // The previous system's shard MUST NOT stay on show under the new system's label.
    setLoadedShard(undefined);
    setLoading(true);
    setLoadError("");
    void client
      .loadShard(entry)
      .then((nextShard) => {
        if (active) setLoadedShard(nextShard);
      })
      .catch((reason: unknown) => {
        if (active) setLoadError(reason instanceof Error ? reason.message : "The cheat database is unavailable.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      if (!suppliedClient) client.close();
    };
  }, [entry, suppliedClient, suppliedShard]);

  const shard = shardForSystem(suppliedShard ?? loadedShard, system);
  const automaticMatch = useMemo(() => {
    const found = matchCheatGame(referenceRom ?? rom, entry, shard);
    // Reference checksums MUST NOT verify the staged ROM.
    if (referenceRom && "game" in found) return { kind: "manual" as const, game: found.game };
    return found;
  }, [entry, referenceRom, rom, shard]);
  const match = manualGameId ? selectManualGame(shard, manualGameId) : automaticMatch;
  const game = matchGame(match);

  useEffect(() => {
    if (!(game && system) || inspectOnly) {
      setClassifying(false);
      setClassificationError("");
      setRecords([]);
      return;
    }
    if (!classifyDatabaseCheats) {
      setClassificationError("The cheat classifier is unavailable.");
      return;
    }
    let active = true;
    setRecords([]);
    setClassifying(true);
    setClassificationError("");
    void classifyDatabaseCheats(game.cheats, system)
      .then((nextRecords) => {
        if (active) setRecords(nextRecords);
      })
      .catch((reason: unknown) => {
        if (active) {
          setRecords([]);
          setClassificationError(
            reason instanceof Error ? reason.message : "The cheat records could not be classified.",
          );
        }
      })
      .finally(() => {
        if (active) setClassifying(false);
      });
    return () => {
      active = false;
    };
  }, [classifyDatabaseCheats, game, inspectOnly, system]);

  return {
    ...(activeCatalog ? { activeCatalog } : {}),
    ...(activeIndex ? { activeIndex } : {}),
    classificationError,
    classifying,
    ...(entry ? { entry } : {}),
    ...(game ? { game } : {}),
    loadError,
    loading,
    manualEntrySlug,
    manualGameId,
    ...(manualOnlySystem ? { manualOnlySystem } : {}),
    ...(manualSystem ? { manualSystem } : {}),
    match,
    records,
    referenceRom,
    setReferenceRom,
    setManualEntrySlug,
    setManualGameId,
    ...(shard ? { shard } : {}),
    ...(system ? { system } : {}),
    unsupportedSystem: isUnsupportedCheatSystem(activeIndex, activeCatalog, rom),
  };
};

export { useCheatDatabaseRecords };
