import {
  isZ3dsCompressedExtension,
  z3dsCompressedExtensionForSourceExtension,
} from "../../../lib/compression/z3ds-subtypes.ts";
import { DISC_ID_ALGORITHM } from "../../../lib/disc-id.ts";
import type { WorkflowProgress } from "../../../platform/browser/browser-api.ts";
import { createCleanupOnce } from "../../../storage/shared/disposal.ts";
import { needsDiscCompanions } from "../disc-file-names.ts";
import { isRomFileName } from "../file-classification.ts";
import { readEmulatorGameCode } from "./emulator-game-key.ts";
import { baseName, parseCueSheet, resolveCueSheet } from "./emulator-cue-sheet.ts";
import { resolveEmulatorSaveId } from "./emulator-save-id.ts";
import {
  coreReadsChd,
  coreReadsZ3ds,
  coreSharesDiscSaves,
  getEmulatorJsCore,
  isDolphinDirectDiscName,
  PS2_CORE,
} from "./emulatorjs.ts";
import { getPickedEntry, type PickedEntry } from "../test-original.ts";

type BrowserApi = typeof import("../../../platform/browser/browser-api.ts");
type IngestRom = BrowserApi["ingestRom"];
type ProbeRom = BrowserApi["probeRom"];
type RomProbe = Awaited<ReturnType<ProbeRom>>;
type ArchiveOutput = Awaited<ReturnType<IngestRom>>["outputs"][number];
type LoadEmulatorRomOptions = {
  onProgress?: (progress: WorkflowProgress) => void;
  signal?: AbortSignal;
  /** Set for a CHD that came out of a ZIP or 7z. */
  archivedChd?: boolean;
};

const normalizedSha1 = (value: string | undefined): string | undefined => {
  const sha1 = value?.trim().toLowerCase();
  return sha1 && /^[a-f0-9]{40}$/.test(sha1) ? sha1 : undefined;
};

/** The IDs of a loaded disc's save. `checksum` names the save; see `LoadedEmulatorRom.saveIds` for the rest. */
type SaveIdentity = Pick<LoadedEmulatorRom, "checksum" | "saveIds">;

/** `ownIds` are the IDs that only this file has. Earlier saves of the file are under them. */
const discSaveIdentity = (discId: string, ownIds: () => Promise<string[]>): SaveIdentity => {
  let ids: Promise<string[]> | undefined;
  return {
    checksum: discId,
    saveIds: () => {
      ids ??= ownIds().then((own) => [...new Set([...own, discId])]);
      return ids;
    },
  };
};

/** Formats share a disc's save when the core plays several and the engine named the disc. */
const sharedSaveIdentity = (
  core: string | undefined,
  discId: string | undefined,
  ownId: string,
  otherOwnId?: string,
): SaveIdentity => {
  const shared = coreSharesDiscSaves(core) ? normalizedSha1(discId) : undefined;
  if (!shared) return { checksum: ownId };
  return discSaveIdentity(shared, async () => (otherOwnId ? [ownId, otherOwnId] : [ownId]));
};

/**
 * Pick the ROM to hand to EmulatorJS out of an archive's extracted outputs.
 * Archives often bundle a readme or cover art alongside the ROM, so
 * `outputs[0]` (the workflow's default `output`) can be the wrong file; prefer
 * a known ROM extension, then one with a supported emulator core, falling
 * back to the first output only when nothing matches a ROM extension.
 * The `picked` entry wins: by its checksum, else by its path in the archive.
 */
const pickEmulatorRomOutput = (outputs: readonly ArchiveOutput[], picked?: PickedEntry): ArchiveOutput => {
  const first = outputs[0];
  if (!first) throw new Error("The archive did not produce any files for EmulatorJS.");
  const sha1 = normalizedSha1(picked?.sha1);
  const entryPath = picked?.entryPath;
  const match =
    (sha1 ? outputs.find((output) => normalizedSha1(output.checksums?.sha1) === sha1) : undefined) ??
    (entryPath ? outputs.find((output) => `/${output.path}`.endsWith(`/${entryPath}`)) : undefined);
  if (match) return match;
  const romOutputs = outputs.filter((output) => isRomFileName(output.fileName));
  const withCore = romOutputs.find((output) => getEmulatorJsCore(undefined, output.fileName));
  return withCore || romOutputs[0] || first;
};

/**
 * Keep an apply output's chosen name on the extracted ROM: only the extension
 * follows the file that actually came out of the archive. Without this, a
 * renamed output plays (and saves) under the original inner-archive name.
 */
const renameRomToOutput = (outputFileName: string, romFileName: string) => {
  const stem = outputFileName.replace(/\.[^./]+$/, "");
  const extension = romFileName.match(/\.[^./]+$/)?.[0] || "";
  return `${stem}${extension}`;
};

const isChdFileName = (fileName: string) => /\.chd$/i.test(fileName.trim());

const extensionOf = (fileName: string) =>
  fileName
    .trim()
    .toLowerCase()
    .match(/\.([^./]+)$/)?.[1] ?? "";

/**
 * The name a Z3DS source plays under when its core reads it compressed.
 * It is the source's stem plus the compressed extension of the payload that came out.
 * So a generic `.z3ds` holding a cartridge image plays as `.zcci`.
 * Returns `undefined` for any other source, or a payload the core cannot read compressed, such as a CIA.
 */
const compressedPlayName = (sourceName: string, payloadName: string, platform: string | undefined) => {
  if (!isZ3dsCompressedExtension(extensionOf(sourceName))) return undefined;
  const payloadExtension = extensionOf(payloadName);
  // Extract names a payload `.3ds` only when the Z3DS header does not say what it holds.
  if (payloadExtension === "3ds") return undefined;
  const compressed = z3dsCompressedExtensionForSourceExtension(payloadExtension);
  if (!compressed) return undefined;
  const name = `${sourceName.trim().replace(/\.[^./]+$/, "")}.${compressed}`;
  return coreReadsZ3ds(getEmulatorJsCore(platform, payloadName), name) ? name : undefined;
};

/** A name that already says the file is a cartridge or 3DS game, so it cannot hold a CD. */
const isCartridgeName = (fileName: string) =>
  isZ3dsCompressedExtension(extensionOf(fileName)) || !!getEmulatorJsCore(undefined, fileName);

type ReadRange = (offset: number, length: number) => Promise<Uint8Array>;

const readBlobRange =
  (blob: Blob): ReadRange =>
  async (offset, length) =>
    new Uint8Array(await blob.slice(offset, offset + length).arrayBuffer());

const MEDIA_UNIT_SIZE = 0x200;
const NCCH_NO_CRYPTO_FLAG = 0x04;

const hasMagic = (bytes: Uint8Array, magic: string) =>
  bytes.length >= 0x104 && String.fromCharCode(...bytes.subarray(0x100, 0x104)) === magic;

/** Mega Drive and 32X ROMs share the header at 0x100; its console name separates them. */
const isSega32xRom = async (blob: Blob) => {
  const bytes = await readBlobRange(blob)(0x100, 0x10);
  return bytes.length >= 0x10 && String.fromCharCode(...bytes).includes("32X");
};

/**
 * Whether a 3DS cartridge image (NCSD) or executable (NCCH) is still encrypted.
 * Azahar refuses an NCCH without the no-crypto flag. EmulatorJS then shows only a black screen,
 * because the core's message reaches the console only in debug mode.
 * Anything else, such as a 3DSX, reads as not encrypted.
 */
const is3dsImageEncrypted = async (read: ReadRange): Promise<boolean> => {
  const head = await read(0, MEDIA_UNIT_SIZE);
  let ncchOffset = 0;
  if (hasMagic(head, "NCSD")) {
    if (head.length < 0x128) return false;
    ncchOffset = new DataView(head.buffer, head.byteOffset, head.byteLength).getUint32(0x120, true) * MEDIA_UNIT_SIZE;
  } else if (!hasMagic(head, "NCCH")) {
    return false;
  }
  const ncch = ncchOffset ? await read(ncchOffset, MEDIA_UNIT_SIZE) : head;
  return hasMagic(ncch, "NCCH") && ((ncch[0x18f] ?? 0) & NCCH_NO_CRYPTO_FLAG) === 0;
};

const ENCRYPTED_3DS_MESSAGE =
  "This 3DS game is encrypted, and the 3DS player can only run decrypted games. Decrypt it first, then try again.";

/** Stop an encrypted 3DS game before EmulatorJS starts it on a black screen. */
const assertPlayable3ds = async (core: string | undefined, read: ReadRange) => {
  if (core === "3ds" && (await is3dsImageEncrypted(read))) throw new Error(ENCRYPTED_3DS_MESSAGE);
};

type ReadOutput = (output: ArchiveOutput) => Promise<Blob>;

const readCueText = async (cue: ArchiveOutput, readOutput: ReadOutput) => (await readOutput(cue)).text();

/**
 * EmulatorJS pairs a lone `.bin` with an invented `MODE1/2352` cue sheet, so a
 * disc whose extracted cue holds a single 2048-byte data track MUST reach the
 * core as an `.iso`, or the core misreads every sector. Returns the `.iso` name
 * for such a `.bin`, otherwise `undefined`.
 */
const cookedBinIsoName = async (
  chosen: ArchiveOutput,
  outputs: readonly ArchiveOutput[],
  readOutput: ReadOutput,
): Promise<string | undefined> => {
  if (!/\.bin$/i.test(chosen.fileName)) return undefined;
  for (const cue of outputs.filter((output) => /\.cue$/i.test(output.fileName))) {
    const { files, tracks } = parseCueSheet(await readCueText(cue, readOutput));
    const [file] = files;
    const [track] = tracks;
    // An archive can hold several discs, so only the sheet that names this file decides.
    if (!file || baseName(file) !== baseName(chosen.fileName)) continue;
    if (files.length !== 1 || tracks.length !== 1 || !track || !/^MODE[12]\/2048$/i.test(track)) return undefined;
    return chosen.fileName.replace(/\.bin$/i, ".iso");
  }
  return undefined;
};

/** Cores that play a disc's CD audio only when they get its cue sheet with the tracks. */
const CUE_SHEET_CORES: ReadonlySet<string> = new Set(["psx", "segaSaturn"]);

/**
 * The cue sheet and track files of the disc holding `chosen`, for a multi-track disc whose core needs them.
 * Returns `undefined` for another core or a single-track disc. It does the same unless each sheet reference
 * matches one extracted file.
 */
const multiTrackDisc = async (
  core: string | undefined,
  chosen: ArchiveOutput,
  outputs: readonly ArchiveOutput[],
  readOutput: ReadOutput,
) => {
  if (!(core && CUE_SHEET_CORES.has(core))) return undefined;
  for (const cue of outputs.filter((output) => /\.cue$/i.test(output.fileName))) {
    const text = await readCueText(cue, readOutput);
    if (parseCueSheet(text).tracks.length < 2) continue;
    // The sheet names the stored files. `fileName` drops "(Track 1)" from a split disc's first track.
    const disc = resolveCueSheet(text, cue.path, outputs);
    if (disc?.tracks.includes(chosen)) return { cue, ...disc };
  }
  return undefined;
};

type ExtractedRom = {
  chosen: ArchiveOutput;
  outputs: readonly ArchiveOutput[];
  core: string | undefined;
  platform: string | undefined;
  /** The platform a CHD's own probe named, for a disc whose extracted track names none. */
  chdPlatform: string | undefined;
  romFileName: string;
  /** The name of the file the ROM was extracted from. */
  sourceName: string;
  saveName: string;
};

/**
 * The file the player gets for an extracted ROM. The core takes one file, so a disc with audio tracks arrives as a ZIP.
 * The ZIP holds its cue sheet and tracks, because a lone BIN has no track list and plays no CD audio.
 * `kept` is the output that file reads from. The caller MUST NOT dispose it with the others.
 */
const playableExtract = async (
  api: BrowserApi,
  extract: ExtractedRom,
  options: NonNullable<Parameters<BrowserApi["prepareEmulatorDisc"]>[2]>,
) => {
  const { chosen, outputs, core, platform, chdPlatform, romFileName, sourceName, saveName } = extract;
  const disc = await multiTrackDisc(core, chosen, outputs, api.getIngestOutputBlob);
  const [dataTrack] = disc?.tracks ?? [];
  if (core && disc && dataTrack) {
    // Read before packing, because a ZIP names no game. The file view reads only the sectors it needs.
    const gameCode = await readEmulatorGameCode(await api.getIngestOutputFile(dataTrack), core);
    const bundle = await api.prepareEmulatorDisc(disc.sheet, saveName, options);
    return {
      kept: undefined,
      rom: {
        ...bundle,
        ...(gameCode ? { gameCode } : {}),
        // A stored disc bundle MUST report its unpacked size, or the player keeps the file it was made from.
        expandedSizeBytes: [disc.cue, ...disc.tracks].reduce((total, { size }) => total + size, 0),
        fileName: `${sourceName.trim().replace(/\.[^./]+$/, "")}.zip`,
        platform: platform ?? chdPlatform,
      },
    };
  }
  const extracted = await api.getIngestOutputFile(chosen);
  await assertPlayable3ds(getEmulatorJsCore(platform, romFileName), readBlobRange(extracted));
  const release = createCleanupOnce(() => chosen.dispose().catch(() => undefined));
  return { kept: chosen, rom: { blob: extracted, fileName: romFileName, release } };
};

/**
 * A CHD goes to EmulatorJS as-is when its core reads CHD. A decompressed multi-track disc is several files,
 * which the player cannot take as one blob. The metadata-only probe reads the platform from the disc data,
 * and the IDs that name the save. `playableChd` returns `undefined` for a core that cannot read a CHD (ppsspp),
 * or when the probe named no platform. The caller then extracts the disc.
 *
 * An archived CHD plays as-is only on PlayStation 2. Other archived discs MUST still be extracted.
 * Some have saves under the extracted disc's SHA-1, which are not found otherwise.
 */
const probeEmulatorChd = async (blob: Blob, fileName: string, probeRom: ProbeRom, options: LoadEmulatorRomOptions) => {
  let sequence = 0;
  return probeRom(blob, fileName, {
    discId: true,
    onProgress: (progress: { label?: string; message?: string; percent?: number | null; stage?: string }) =>
      options.onProgress?.({
        id: "emulator-probe",
        label: progress.label || progress.message || "Reading CHD...",
        percent: progress.percent,
        role: "input",
        sequence: ++sequence,
        stage: (progress.stage as WorkflowProgress["stage"]) || "checksum",
        workflow: "apply",
      }),
    signal: options.signal,
  });
};

const chdPayloadSha1 = (probe: RomProbe | undefined) =>
  normalizedSha1(probe?.chd?.rawSha1) || normalizedSha1(probe?.chd?.sha1);

const playableChd = (probe: RomProbe, blob: Blob, fileName: string, archived: boolean | undefined) => {
  const core = getEmulatorJsCore(probe.platform, fileName);
  if (!(archived ? core === PS2_CORE : coreReadsChd(core))) return undefined;
  const payloadSha1 = chdPayloadSha1(probe);
  if (!payloadSha1) throw new Error("The CHD header carries no SHA-1, so rom-weaver cannot identify its saves.");
  return {
    blob,
    ...sharedSaveIdentity(core, probe.discId, payloadSha1),
    fileName,
    ...(probe.gameId ? { gameCode: probe.gameId } : {}),
    ...(probe.platform ? { platform: probe.platform } : {}),
  };
};

const sha1Hex = async (buffer: ArrayBuffer): Promise<string> => {
  const digest = await crypto.subtle.digest("SHA-1", buffer);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
};

/** The start of the file: the disc header and apploader, or a container's header and block tables. */
const DISC_IDENTITY_HEAD_BYTES = 8 * 1024 * 1024;
const DISC_IDENTITY_PIECES = 64;
const DISC_IDENTITY_PIECE_BYTES = 64 * 1024;

/**
 * SHA-1 of the game ID, the file size, the first 8 MiB and 64 evenly spaced 64 KiB pieces after it. It differs
 * between an ISO and an RVZ of one disc. The result MUST NOT change, or stored saves are not found.
 * GameCube, PSP and PlayStation 2 disc images have saves under it.
 */
const directDiscChecksum = async (blob: Blob, gameId: string): Promise<string> => {
  const parts: BlobPart[] = [`${gameId}:${blob.size}:`, blob.slice(0, DISC_IDENTITY_HEAD_BYTES)];
  const tailBytes = blob.size - DISC_IDENTITY_HEAD_BYTES;
  for (let piece = 0; tailBytes > 0 && piece < DISC_IDENTITY_PIECES; piece += 1) {
    const start = DISC_IDENTITY_HEAD_BYTES + Math.floor((piece * tailBytes) / DISC_IDENTITY_PIECES);
    parts.push(blob.slice(start, start + DISC_IDENTITY_PIECE_BYTES));
  }
  return sha1Hex(await new Blob(parts).arrayBuffer());
};

/** Direct disc images that can be probed and checksummed without running full-file ingest. */
const DIRECT_DISC_EXTRA_PATTERN = /\.(?:bin|img)$/i;
const isDirectDiscName = (fileName: string) =>
  isDolphinDirectDiscName(fileName) || DIRECT_DISC_EXTRA_PATTERN.test(fileName.trim());

/** Disc cores that can play a raw or container disc image directly with a sampled checksum. */
const DIRECT_DISC_CORES: ReadonlySet<string> = new Set(["dolphin", "psx", "segaSaturn"]);

/** Disc cores whose saves go by the whole file's SHA-1, but that named disc images by the sampled ID for a while. */
const SAMPLED_ID_CORES: ReadonlySet<string> = new Set([PS2_CORE, "psp"]);

type SampledId = () => Promise<string>;

type ProbeAccess = { probeRom: ProbeRom; signal: AbortSignal | undefined };

/** Probes a disc image for its platform. A file that is no readable disc gives `undefined`. */
const probeDirectDisc = async (blob: Blob, fileName: string, { probeRom, signal }: ProbeAccess) => {
  try {
    return await probeRom(blob, fileName, { discId: true, signal });
  } catch (error) {
    // Other systems' ISOs and BINs reach this probe too. One it cannot read still loads the usual way.
    if (signal?.aborted) throw error;
    return undefined;
  }
};

/**
 * The save identity of a disc image that plays without ingest, or `undefined` for one that must take it. The engine
 * names the save from `discId` when the core shares disc saves, falling back to a fast sampled checksum.
 */
const directDiscIdentity = async (
  blob: Blob,
  core: string | undefined,
  { gameId, platform, discId: probed }: { gameId?: string; platform: string; discId?: string },
): Promise<SaveIdentity | undefined> => {
  if (!(core && DIRECT_DISC_CORES.has(core))) return undefined;
  if (core === "dolphin" && !gameId) return undefined;
  const discId = coreSharesDiscSaves(core) ? normalizedSha1(probed) : undefined;
  // Shared-save CD cores (psx, segaSaturn) need `discId`, so a plain BIN/ISO shares saves with its CHD.
  if (coreSharesDiscSaves(core) && core !== "dolphin" && !discId) return undefined;
  const sampleKey = gameId ?? platform;
  return discId
    ? discSaveIdentity(discId, async () => [await directDiscChecksum(blob, sampleKey)])
    : { checksum: await directDiscChecksum(blob, sampleKey) };
};

/**
 * A disc image (ISO, BIN, IMG, GCM, or compressed Dolphin) goes to its core as-is, without a full hash. A file that
 * gets `undefined` or a `sampledId` (PSP, PS2) takes `ingestRom`; `sampledId` finds a save under the sampled ID.
 */
const loadEmulatorDirectDisc = async (
  blob: Blob,
  fileName: string,
  probeRom: ProbeRom,
  options: LoadEmulatorRomOptions,
): Promise<{ loaded?: LoadedEmulatorRom; sampledId?: SampledId } | undefined> => {
  const probe = await probeDirectDisc(blob, fileName, { probeRom, signal: options.signal });
  if (!probe?.platform) return undefined;
  const { gameId, platform, discId } = probe;
  const core = getEmulatorJsCore(platform);
  if (core && SAMPLED_ID_CORES.has(core)) return { sampledId: () => directDiscChecksum(blob, gameId ?? platform) };
  const identity = await directDiscIdentity(blob, core, { discId, gameId, platform });
  if (!identity) return undefined;
  return { loaded: { blob, ...identity, fileName, ...(gameId ? { gameCode: gameId } : {}), platform } };
};

type LoadedEmulatorRom = {
  blob: Blob;
  /** Names the game's save: the ROM's SHA-1, or for a disc the ID that its formats share. */
  checksum: string;
  /**
   * Set for a disc whose formats share a save. It lists every ID that a save of this file can have.
   * The first one belongs to this file alone. Reads part of the disc on the first call.
   */
  saveIds?: () => Promise<string[]>;
  fileName: string;
  /** The engine's product code for a disc the player cannot read directly, such as CHD. */
  gameCode?: string;
  platform?: string;
  expandedSizeBytes?: number;
  /**
   * Set when `blob` reads a file this load stored in browser storage, such as an
   * extracted archive member or PBP playlist bundle. Keeping it saves one ROM's size
   * of memory during play. The caller MUST keep `blob` readable until the game
   * closes, then call this once.
   */
  release?: () => Promise<void>;
};

/** Release the stored file behind a loaded ROM that the caller will not play. */
const releaseLoadedEmulatorRom = (loaded: Pick<LoadedEmulatorRom, "release"> | undefined) => {
  void loaded?.release?.().catch(() => undefined);
};

/** Bundles every disc of a PS1 PBP. Returns `undefined` for another PBP, such as a PSP one, which loads whole. */
const loadEmulatorPbp = async (
  blob: Blob,
  fileName: string,
  api: BrowserApi,
  options: NonNullable<Parameters<BrowserApi["prepareEmulatorPbp"]>[3]>,
): Promise<LoadedEmulatorRom | undefined> => {
  // The probe MUST validate the section table and every PS1 disc before preparing the complete-disc bundle.
  const probe = await api.probeRom(blob, fileName, { signal: options.signal });
  if (!probe.pbp) return undefined;
  const prepared = await api.prepareEmulatorPbp(blob, fileName, probe.pbp.discCount, options);
  const checksum = normalizedSha1(prepared.checksum);
  if (!checksum) {
    await prepared.release?.();
    throw new Error("rom-weaver did not return the PBP SHA-1 checksum.");
  }
  return {
    blob: prepared.blob,
    ...sharedSaveIdentity(getEmulatorJsCore("Sony PlayStation"), prepared.discId, checksum),
    expandedSizeBytes: prepared.expandedSizeBytes,
    fileName: fileName.trim().replace(/\.pbp$/i, ".zip"),
    platform: "Sony PlayStation",
    ...(prepared.release ? { release: prepared.release } : {}),
  };
};

/** Plays an archived CHD from storage, or the disc extracted from it. Takes over disposing of `chd`. */
const loadArchivedChd = async (chd: ArchiveOutput, archived: Blob, options: LoadEmulatorRomOptions) => {
  const release = createCleanupOnce(() => chd.dispose().catch(() => undefined));
  try {
    const loaded = await readEmulatorRom(archived, chd.fileName, { ...options, archivedChd: true });
    if (loaded.blob === archived) return { ...loaded, release };
    await release();
    return loaded;
  } catch (error) {
    await release();
    throw error;
  }
};

const isPbpFileName = (fileName: string) => /\.pbp$/i.test(fileName.trim());

type ReportRomProgress = (progress: {
  label?: string;
  message?: string;
  percent?: number | null;
  stage?: string;
}) => void;

/** Tries the formats that play without an ingest. `chd` is the probe of a CHD that still needs one. */
const loadWithoutIngest = async ({
  api,
  blob,
  fileName,
  onProgress,
  options,
}: {
  api: BrowserApi;
  blob: Blob;
  fileName: string;
  onProgress: ReportRomProgress;
  options: LoadEmulatorRomOptions;
}): Promise<{ chd?: RomProbe; loaded?: LoadedEmulatorRom; sampledId?: SampledId }> => {
  if (isPbpFileName(fileName)) {
    const loaded = await loadEmulatorPbp(blob, fileName, api, { onProgress, signal: options.signal });
    if (loaded) return { loaded };
  }
  const chd = isChdFileName(fileName) ? await probeEmulatorChd(blob, fileName, api.probeRom, options) : undefined;
  if (chd) {
    const loaded = playableChd(chd, blob, fileName, options.archivedChd);
    if (loaded) return { loaded };
  }
  if (isDirectDiscName(fileName)) {
    const direct = await loadEmulatorDirectDisc(blob, fileName, api.probeRom, options);
    if (direct?.loaded) return { loaded: direct.loaded };
    return { chd, sampledId: direct?.sampledId };
  }
  return { chd };
};

/** Disposes of an ingest's outputs once, apart from the one that the player reads. */
const ownIngestOutputs = (outputs: readonly ArchiveOutput[]) => {
  // The chosen ROM's output stays until the game closes. The player reads it from storage, not a copy.
  let kept: ArchiveOutput | undefined;
  let released: Promise<unknown> | undefined;
  return {
    keep: (output: ArchiveOutput | undefined) => {
      kept = output;
    },
    release: () => {
      released ??= Promise.all(
        outputs.filter((output) => output !== kept).map((output) => output.dispose().catch(() => undefined)),
      );
      return released;
    },
  };
};

type RomIngestResult = Awaited<ReturnType<BrowserApi["ingestRom"]>>["result"];

/** A plain ROM file, which plays from the file the visitor gave. */
const loadCopiedInPlaceRom = async (
  bare: RomIngestResult["assets"][number],
  { blob, fileName, sampledId }: { blob: Blob; fileName: string; sampledId: SampledId | undefined },
): Promise<LoadedEmulatorRom> => {
  const checksum = normalizedSha1(bare.checksums?.sha1);
  if (!checksum) throw new Error("rom-weaver did not return the ROM SHA-1 checksum.");
  const core = getEmulatorJsCore(bare.platform, fileName);
  await assertPlayable3ds(core, readBlobRange(blob));
  const identity = sampledId
    ? // A save under the sampled ID moves to the SHA-1, unless the SHA-1 already has one.
      { checksum: await resolveEmulatorSaveId(checksum, async () => [await sampledId()], { keepShared: true }) }
    : sharedSaveIdentity(core, bare.checksums?.[DISC_ID_ALGORITHM], checksum);
  return { blob, ...identity, fileName, ...(bare.platform ? { platform: bare.platform } : {}) };
};

const loadExtractedRom = async (
  api: BrowserApi,
  extract: {
    chd: RomProbe | undefined;
    checksum: string;
    chosen: ArchiveOutput;
    fileName: string;
    outputs: readonly ArchiveOutput[];
  },
  options: LoadEmulatorRomOptions,
  onProgress: ReportRomProgress,
): Promise<{ kept: ArchiveOutput | undefined; loaded: LoadedEmulatorRom }> => {
  const { chd, checksum, chosen, fileName, outputs } = extract;
  const platform = chosen.romType?.platform;
  const romFileName = (await cookedBinIsoName(chosen, outputs, api.getIngestOutputBlob)) ?? chosen.fileName;
  const core = getEmulatorJsCore(platform ?? chd?.platform, romFileName);
  const identity = sharedSaveIdentity(
    core,
    chd ? chd.discId : chosen.checksums?.[DISC_ID_ALGORITHM],
    checksum,
    // An archived disc can also have a save under the CHD's payload SHA-1.
    options.archivedChd ? chdPayloadSha1(chd) : undefined,
  );
  // The save ID is the chosen file's, even for a disc played as a ZIP. Earlier saves are still found.
  const playable = await playableExtract(
    api,
    {
      chosen,
      outputs,
      core,
      platform,
      chdPlatform: chd?.platform,
      romFileName,
      sourceName: fileName,
      saveName: identity.checksum,
    },
    { onProgress, signal: options.signal },
  );
  return { kept: playable.kept, loaded: { ...identity, ...(platform ? { platform } : {}), ...playable.rom } };
};

/** Maximum size for hashing a bare cartridge ROM in JS without streaming through the WASM worker. */
const DIRECT_CARTRIDGE_MAX_BYTES = 64 * 1024 * 1024;

/** The platform that ingest names for a cartridge of this core. */
const CARTRIDGE_PLATFORMS: Readonly<Record<string, string>> = {
  "3ds": "Nintendo 3DS",
  atari2600: "Atari 2600",
  atari7800: "Atari 7800",
  gb: "Nintendo Game Boy",
  gba: "Nintendo Game Boy Advance",
  lynx: "Atari Lynx",
  n64: "Nintendo 64",
  nds: "Nintendo DS",
  nes: "Nintendo Entertainment System",
  ngp: "Neo Geo Pocket",
  pce: "TurboGrafx-16_PC Engine",
  sega32x: "Sega 32X",
  segaGG: "Sega Game Gear",
  segaMD: "Sega Mega Drive _ Genesis",
  segaMS: "Sega Master System",
  snes: "Nintendo Super Nintendo Entertainment System",
  vb: "Nintendo Virtual Boy",
  ws: "WonderSwan",
};

/** Extensions that name another platform than their core's usual one. */
const EXTENSION_PLATFORMS: Readonly<Record<string, string>> = {
  fds: "Nintendo Famicom Disk System",
  gbc: "Nintendo Game Boy Color",
  ngc: "Neo Geo Pocket Color",
  ngpc: "Neo Geo Pocket Color",
  wsc: "WonderSwan Color",
};

const cartridgePlatform = async (core: string, blob: Blob, fileName: string): Promise<string | undefined> => {
  if (core === "segaMD" && (await isSega32xRom(blob))) return CARTRIDGE_PLATFORMS.sega32x;
  return EXTENSION_PLATFORMS[extensionOf(fileName)] ?? CARTRIDGE_PLATFORMS[core];
};

/**
 * Hash an uncompressed cartridge ROM with Web Crypto, skipping the WASM worker for SHA-1. Compressed Z3DS files,
 * disc cores, and oversized images stay on the ingest path.
 */
const loadDirectCartridgeRom = async (
  blob: Blob,
  fileName: string,
  options: LoadEmulatorRomOptions,
): Promise<LoadedEmulatorRom | undefined> => {
  if (isZ3dsCompressedExtension(extensionOf(fileName))) return undefined;
  const core = getEmulatorJsCore(undefined, fileName);
  if (!core || coreSharesDiscSaves(core)) return undefined;
  if (blob.size > DIRECT_CARTRIDGE_MAX_BYTES) return undefined;
  if (typeof crypto === "undefined" || typeof crypto.subtle?.digest !== "function") return undefined;
  options.signal?.throwIfAborted();
  await assertPlayable3ds(core, readBlobRange(blob));
  options.signal?.throwIfAborted();
  const checksum = await sha1Hex(await blob.arrayBuffer());
  options.signal?.throwIfAborted();
  const platform = await cartridgePlatform(core, blob, fileName);
  return { blob, checksum, fileName, ...(platform ? { platform } : {}) };
};

const ingestProgressReporter = (options: LoadEmulatorRomOptions): ReportRomProgress => {
  let sequence = 0;
  return (progress) =>
    options.onProgress?.({
      id: "emulator-ingest",
      label: progress.label || progress.message || "Reading ROM...",
      percent: progress.percent,
      role: "input",
      sequence: ++sequence,
      stage: (progress.stage as WorkflowProgress["stage"]) || "checksum",
      workflow: "apply",
    });
};

/** Plays the compressed file itself when its only payload can run that way. Others give `undefined`. */
const loadCompressedPlayRom = async (
  api: BrowserApi,
  extract: {
    blob: Blob;
    fileName: string;
    chosen: ArchiveOutput;
    checksum: string;
    outputs: readonly ArchiveOutput[];
  },
): Promise<LoadedEmulatorRom | undefined> => {
  const { blob, fileName, chosen, checksum, outputs } = extract;
  const platform = chosen.romType?.platform;
  // Saves stay keyed by the payload's SHA-1. A compressed game shares them with its uncompressed copy.
  const playName = outputs.length === 1 ? compressedPlayName(fileName, chosen.fileName, platform) : undefined;
  if (!playName) return undefined;
  // The payload's header is still in the ingest output; read only that, not the whole game.
  await assertPlayable3ds("3ds", (offset, length) => api.readIngestOutputRange(chosen, offset, length));
  return { blob, checksum, fileName: playName, ...(platform ? { platform } : {}) };
};

/** Loads an extracted PBP, or a CHD that came out of another file, through its own path. Others give `undefined`. */
const loadNestedDiscImage = async (
  api: BrowserApi,
  extract: { chosen: ArchiveOutput; fileName: string; ownedOutputs: ReturnType<typeof ownIngestOutputs> },
  options: LoadEmulatorRomOptions,
): Promise<LoadedEmulatorRom | undefined> => {
  const { chosen, fileName, ownedOutputs } = extract;
  if (isPbpFileName(chosen.fileName)) {
    // The extracted Blob outlives its output; release the ingest copy before the bundle stages another.
    const extracted = await api.getIngestOutputBlob(chosen);
    await ownedOutputs.release();
    return await readEmulatorRom(extracted, chosen.fileName, options);
  }
  if (isChdFileName(chosen.fileName) && !isChdFileName(fileName)) {
    const archived = await api.getIngestOutputFile(chosen);
    ownedOutputs.keep(chosen);
    return await loadArchivedChd(chosen, archived, options);
  }
  return undefined;
};

/** Loads the ROM from what ingest wrote. An output that the loaded ROM reads from is kept in `ownedOutputs`. */
const loadIngestedRom = async (
  ingest: {
    api: BrowserApi;
    blob: Blob;
    fileName: string;
    chd: RomProbe | undefined;
    sampledId: SampledId | undefined;
    outputs: readonly ArchiveOutput[];
    result: RomIngestResult;
    ownedOutputs: ReturnType<typeof ownIngestOutputs>;
  },
  options: LoadEmulatorRomOptions,
  onProgress: ReportRomProgress,
): Promise<LoadedEmulatorRom> => {
  const { api, blob, fileName, chd, sampledId, outputs, result, ownedOutputs } = ingest;
  const bare = result.assets.find((asset) => asset.copiedInPlace);
  if (bare) return await loadCopiedInPlaceRom(bare, { blob, fileName, sampledId });
  const chosen = pickEmulatorRomOutput(outputs, getPickedEntry(blob));
  const checksum = normalizedSha1(chosen.checksums?.sha1);
  if (!checksum) throw new Error("rom-weaver did not return the extracted ROM SHA-1 checksum.");
  const compressed = await loadCompressedPlayRom(api, { blob, fileName, chosen, checksum, outputs });
  if (compressed) return compressed;
  const nested = await loadNestedDiscImage(api, { chosen, fileName, ownedOutputs }, options);
  if (nested) return nested;
  const playable = await loadExtractedRom(api, { chd, checksum, chosen, fileName, outputs }, options, onProgress);
  ownedOutputs.keep(playable.kept);
  return playable.loaded;
};

const readEmulatorRom = async (
  blob: Blob,
  fileName: string,
  options: LoadEmulatorRomOptions,
): Promise<LoadedEmulatorRom> => {
  const api = await import("../../../platform/browser/browser-api.ts");
  const onProgress = ingestProgressReporter(options);
  const picked = getPickedEntry(blob);
  // A track or sheet extracted alone loses the rest of its disc, so those picks extract everything.
  const entryPath = picked?.entryPath;
  const select = picked?.directRom && entryPath && !needsDiscCompanions(entryPath) ? [entryPath] : undefined;
  const { chd, loaded, sampledId } = await loadWithoutIngest({ api, blob, fileName, onProgress, options });
  if (loaded) return loaded;
  const { outputs, result } = await api.ingestRom(blob, fileName, {
    // The CHD's own probe already has its disc ID.
    checksumAlgorithms: chd || isCartridgeName(fileName) ? ["sha1"] : ["sha1", DISC_ID_ALGORITHM],
    identify: false,
    // Nothing answers a selection prompt here, so a pick or a CHD MUST extract without one. The engine then splits
    // a multi-track CD CHD into tracks and leaves other CHDs as they are.
    ...(picked || chd ? { interactiveSelectionEnabled: false } : {}),
    ...(select ? { select } : {}),
    preserveNestedFormats: chd ? ["pbp"] : ["pbp", "chd"],
    // Earlier saves of an archived disc are stored under the SHA-1 of all its tracks in one BIN.
    ...(options.archivedChd ? { splitBin: false } : {}),
    onProgress,
    signal: options.signal,
  });
  const ownedOutputs = ownIngestOutputs(outputs);
  try {
    const ingest = { api, blob, fileName, chd, sampledId, outputs, result, ownedOutputs };
    return await loadIngestedRom(ingest, options, onProgress);
  } finally {
    await ownedOutputs.release();
  }
};

/** Prepares a file for the player and finds the ID of its save, which other formats of the same disc also use. */
const loadEmulatorRom = async (
  blob: Blob,
  fileName: string,
  options: Omit<LoadEmulatorRomOptions, "archivedChd"> = {},
): Promise<LoadedEmulatorRom> => {
  const directCartridge = await loadDirectCartridgeRom(blob, fileName, options);
  if (directCartridge) return directCartridge;
  const ingested = await readEmulatorRom(blob, fileName, options);
  const loaded =
    ingested.platform?.trim() === "Sega Mega Drive _ Genesis" && (await isSega32xRom(ingested.blob))
      ? { ...ingested, platform: "Sega 32X" }
      : ingested;
  if (!loaded.saveIds) return loaded;
  return { ...loaded, checksum: await resolveEmulatorSaveId(loaded.checksum, loaded.saveIds) };
};

export { loadEmulatorRom, pickEmulatorRomOutput, releaseLoadedEmulatorRom, renameRomToOutput };
export type { LoadedEmulatorRom };
