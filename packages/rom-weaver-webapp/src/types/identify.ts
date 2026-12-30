import type { ChecksumMap, ChecksumVariant } from "./checksum.ts";

/**
 * Statuses the Rust identify lookup can report. The lookup only runs when at
 * least one pack parsed, so it never has to describe a missing database.
 */
type IdentifyLookupStatus = "matched" | "ambiguous" | "unknown";

/**
 * Adds the host-only `unavailable` state: the identification packs could not be
 * fetched, parsed, or validated, so nothing was classified. It MUST stay
 * distinct from `unknown`, which means the database answered and held no
 * matching record.
 */
type IdentifyStatus = IdentifyLookupStatus | "unavailable";

/** Match quality of a set-aware identify match. */
type IdentifyQuality = "exact" | "metadata_only" | "partial";

/**
 * Structured non-match conditions. The status stays matched/ambiguous/unknown
 * for compatibility; the condition names WHY the lookup could not answer:
 * `database_required` (the routed platform's pack is not available locally)
 * or `unsupported_media_profile`.
 */
type IdentifyCondition = "database_required" | "unsupported_media_profile";

type ParsedIdentifyPlatformCandidate = {
  confidence: string;
  /** Human-readable evidence label (e.g. `header_magic`, `disc_serial: SLUS-…`). */
  evidence: string;
  platform: string;
};

type ParsedIdentifyEvidence = {
  layoutMatched?: boolean;
  /** Required components the artifact was missing, by label. */
  missing?: string[];
  requiredComponentsMatched?: number;
  requiredComponentsTotal?: number;
  /** Artifact components no database slot claimed, by label. */
  unexpected?: string[];
};

type ParsedIdentifyDatabaseInfo = {
  canonicalizationProfile?: string;
  packFormat?: string;
  /** `opengood` or `redump`. */
  source?: string;
};

/**
 * One component of the matched database record - what the database says the
 * expected bytes are. Distinct from the input's own hashes: these are known
 * before any file is staged, so a bare rom check can still name every checksum
 * and the size.
 */
type ParsedIdentifyExpectedComponent = {
  role: string;
  ordinal: number;
  size: number;
  /** Disc track number this component covers, when the record names one. */
  track?: number;
  hashScope?: string;
  filename?: string;
  crc32?: string;
  md5?: string;
  sha1?: string;
  sha256?: string;
};

type ParsedIdentifyTitleMatch = {
  algorithm: string;
  database: string;
  name: string;
  platform: string;
  variant: string;
  provenance?: ParsedIdentifyProvenance[];
  legacyVariant?: boolean;
  dumpTags?: string[];
  /** Names other databases give this dump. */
  alternateNames?: string[];
  expectedComponents?: ParsedIdentifyExpectedComponent[];
  /** ROM hack website pages for this title, or site searches when no page is known. */
  hackLinks?: ParsedIdentifyHackLink[];
  gameId?: string;
  region?: string;
  language?: string;
  discNumber?: number;
  revision?: string;
  parent?: string;
};

type ParsedIdentifyHackLink = {
  kind: "direct" | "search";
  label: string;
  site: string;
  url: string;
};

type ParsedIdentifyProvenance = {
  license?: string;
  source: string;
  sourceCommit?: string;
  sourceName?: string;
  sourceUrl?: string;
};

/** Compact title lookup attached to an ingest asset or patch descriptor. */
type ParsedIdentifyLookupResult = {
  condition?: IdentifyCondition;
  database?: ParsedIdentifyDatabaseInfo;
  evidence?: ParsedIdentifyEvidence;
  /** Actionable text that accompanies a `condition`. */
  hint?: string;
  matches: ParsedIdentifyTitleMatch[];
  platformCandidates?: ParsedIdentifyPlatformCandidate[];
  quality?: IdentifyQuality;
  status: IdentifyStatus;
  /** Technical cause behind an `unavailable` status; shown in details, not as the headline. */
  unavailableReason?: string;
};

/** Apply and patch workflows use the same compact lookup shape. */
type ParsedIdentifyResolution = ParsedIdentifyLookupResult;

/**
 * One ROM candidate inside the identified input. A bare ROM contributes exactly
 * one; an archive contributes one per selectable ROM member, so a multi-ROM
 * archive is never collapsed into a single arbitrary answer.
 */
type ParsedIdentifyCandidate = {
  checksumVariants: ChecksumVariant[];
  checksums: ChecksumMap;
  condition?: IdentifyCondition;
  database?: ParsedIdentifyDatabaseInfo;
  detectedPlatform?: string;
  evidence?: ParsedIdentifyEvidence;
  hint?: string;
  matches: ParsedIdentifyTitleMatch[];
  /** Member path inside the archive, or the input file name for a bare ROM. */
  path: string;
  /** Exact byte size of this ROM. Absent on the bare-checksum path, where no
   * file was read and only the matched record can supply a size. */
  sizeBytes?: number;
  platformCandidates?: ParsedIdentifyPlatformCandidate[];
  quality?: IdentifyQuality;
  status: IdentifyStatus;
};

type ParsedIdentifyResult = {
  /** Set only when the input was an archive the ROM candidates came out of. */
  archiveName?: string;
  candidates: ParsedIdentifyCandidate[];
  /** Aggregate condition: set when the whole run hit a structured non-match cause. */
  condition?: IdentifyCondition;
  hint?: string;
  input: string;
  /** Aggregate over `candidates`; `unavailable` whenever the packs never loaded. */
  status: IdentifyStatus;
  unavailableReason?: string;
};

type IdentifyHashAlgorithm = "crc32" | "md5" | "sha1";

const identifyHashAlgorithm = (value: string): IdentifyHashAlgorithm | undefined => {
  const hash = value.trim().toLowerCase();
  if (!/^[0-9a-f]+$/u.test(hash)) return undefined;
  if (hash.length === 8) return "crc32";
  if (hash.length === 32) return "md5";
  if (hash.length === 40) return "sha1";
  return undefined;
};

const isIdentifyLookupStatus = (value: unknown): value is IdentifyLookupStatus =>
  value === "matched" || value === "ambiguous" || value === "unknown";

const isIdentifyQuality = (value: unknown): value is IdentifyQuality =>
  value === "exact" || value === "partial" || value === "metadata_only";

const isIdentifyCondition = (value: unknown): value is IdentifyCondition =>
  value === "database_required" || value === "unsupported_media_profile";

/** Whether an identification names a ROM. It stays valid when identify data for other ROMs was unavailable. */
const hasIdentifiedRom = (identification: { status?: string } | undefined): boolean =>
  identification?.status === "matched" || identification?.status === "ambiguous";

/** The identification to keep when identify data was unavailable: a found ROM stays, anything else reports unavailable. */
const identificationWithUnavailableData = (
  identification: ParsedIdentifyResolution | undefined,
  unavailableReason: string,
): ParsedIdentifyResolution | undefined =>
  hasIdentifiedRom(identification) ? identification : { matches: [], status: "unavailable", unavailableReason };

/**
 * Fold per-candidate statuses into the one the workflow reports: an ambiguous
 * candidate, then any match, then unloadable data. A matched ROM is an answer
 * even when another ROM in the same input could not be looked up.
 */
const aggregateIdentifyStatus = (statuses: readonly IdentifyStatus[]): IdentifyStatus => {
  if (statuses.includes("ambiguous")) return "ambiguous";
  if (statuses.includes("matched")) return "matched";
  return statuses.includes("unavailable") ? "unavailable" : "unknown";
};

export {
  aggregateIdentifyStatus,
  hasIdentifiedRom,
  identificationWithUnavailableData,
  identifyHashAlgorithm,
  isIdentifyCondition,
  isIdentifyLookupStatus,
  isIdentifyQuality,
};
export type {
  IdentifyStatus,
  ParsedIdentifyCandidate,
  ParsedIdentifyEvidence,
  ParsedIdentifyExpectedComponent,
  ParsedIdentifyLookupResult,
  ParsedIdentifyPlatformCandidate,
  ParsedIdentifyHackLink,
  ParsedIdentifyProvenance,
  ParsedIdentifyResolution,
  ParsedIdentifyResult,
  ParsedIdentifyTitleMatch,
};
