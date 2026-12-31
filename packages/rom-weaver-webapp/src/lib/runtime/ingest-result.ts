// Parse the `details.ingest` payload of a terminal `ingest` event into a webapp-facing result.
//
// The generated wire types (`IngestResult`/`IngestRomAsset`/`PatchDescriptor`) carry `u64` fields as
// `bigint`, but `JSON.parse` yields plain `number`s; this module coerces to a `number`-based,
// camelCase shape the webapp consumes directly (and drops `null`/absent optionals). It is the single
// boundary between the Rust contract and the input/patch state the apply workflow builds.
import type { ChecksumMap, ChecksumVariant } from "../../types/checksum.ts";
import { isIdentifyCondition, isIdentifyLookupStatus, isIdentifyQuality } from "../../types/identify.ts";
import type {
  ParsedIdentifyEvidence,
  ParsedIdentifyExpectedComponent,
  ParsedIdentifyLookupResult,
  ParsedIdentifyPlatformCandidate,
  ParsedIdentifyHackLink,
  ParsedIdentifyProvenance,
  ParsedIdentifyTitleMatch,
} from "../../types/identify.ts";
import type { ParsedIngestResult, ParsedIngestRomAsset, ParsedPatchDescriptor } from "../../types/ingest.ts";
import type {
  IdentifyComponent,
  IdentifyLookupResult,
  IdentifyHackLink,
  IdentifyProvenance,
  IdentifyTitleMatch,
  IngestRomAsset,
  PatchDescriptor,
} from "../../wasm/generated/rom-weaver-rust-types.d.ts";
import { omitUndefined } from "../omit-undefined.ts";
import { parseChecksumVariants } from "./run-result-parsing.ts";
import { asRecord, getCommandResult, toNumberValue, toStringValue } from "./strict-wire-values.ts";
import type { WireRecord } from "./strict-wire-values.ts";

const toChecksumMap = (value: unknown): ChecksumMap => {
  const record = asRecord(value);
  if (!record) return {} as ChecksumMap;
  const map: Record<string, string> = {};
  for (const [algorithm, raw] of Object.entries(record)) {
    if (typeof raw === "string" && raw) map[algorithm.toLowerCase()] = raw;
  }
  return map as ChecksumMap;
};

const parseRecordList = <T>(value: unknown, parse: (entry: unknown) => T | undefined): T[] => {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => parse(entry)).filter((entry): entry is T => entry !== undefined);
};

/* The matched record's own components. A component with neither a size nor a
   checksum describes nothing, so it is dropped rather than rendered empty. */
const parseExpectedComponent = (value: unknown): ParsedIdentifyExpectedComponent | undefined => {
  const record = asRecord(value) as WireRecord<IdentifyComponent> | undefined;
  if (!record) return undefined;
  const size = toNumberValue(record.size) ?? 0;
  const checksums = omitUndefined({
    crc32: toStringValue(record.crc32),
    md5: toStringValue(record.md5),
    sha1: toStringValue(record.sha1),
    sha256: toStringValue(record.sha256),
  });
  if (!(size || Object.keys(checksums).length)) return undefined;
  return {
    role: toStringValue(record.role) || "primary_payload",
    ordinal: toNumberValue(record.ordinal) ?? 0,
    size,
    ...omitUndefined({
      track: toNumberValue(record.track),
      hashScope: toStringValue(record.hash_scope),
      filename: toStringValue(record.filename),
    }),
    ...checksums,
  };
};

const parseIdentifyProvenance = (value: unknown): ParsedIdentifyProvenance | undefined => {
  const item = asRecord(value) as WireRecord<IdentifyProvenance> | undefined;
  const source = toStringValue(item?.source);
  if (!source) return undefined;
  return omitUndefined<ParsedIdentifyProvenance>({
    license: toStringValue(item?.license),
    source,
    sourceCommit: toStringValue(item?.source_commit),
    sourceName: toStringValue(item?.source_name),
    sourceUrl: toStringValue(item?.source_url),
  });
};

const parseHackLink = (value: unknown): ParsedIdentifyHackLink | undefined => {
  const link = asRecord(value) as WireRecord<IdentifyHackLink> | undefined;
  const label = toStringValue(link?.label);
  const site = toStringValue(link?.site);
  const url = toStringValue(link?.url);
  if (!(label && site && url?.startsWith("https://"))) return undefined;
  return { kind: link?.kind === "direct" ? "direct" : "search", label, site, url };
};

/** Like {@link parseRecordList}, but `undefined` instead of an empty list. */
const parseFilledRecordList = <T>(value: unknown, parse: (entry: unknown) => T | undefined): T[] | undefined => {
  const records = parseRecordList(value, parse);
  return records.length ? records : undefined;
};

const parseIdentifyMatch = (value: unknown): ParsedIdentifyTitleMatch | undefined => {
  const match = asRecord(value) as WireRecord<IdentifyTitleMatch> | undefined;
  if (!match) return undefined;
  const name = toStringValue(match.name);
  const platform = toStringValue(match.platform);
  if (!(name && platform)) return undefined;
  return omitUndefined<ParsedIdentifyTitleMatch>({
    algorithm: toStringValue(match.algorithm) || "",
    database: toStringValue(match.database) || "",
    name,
    platform,
    variant: toStringValue(match.variant) || "raw",
    provenance: parseFilledRecordList(match.provenance, parseIdentifyProvenance),
    legacyVariant: match.legacy_variant === true ? true : undefined,
    dumpTags: toStringList(match.dump_tags),
    alternateNames: toStringList(match.alternate_names),
    expectedComponents: parseFilledRecordList(match.expected_components, parseExpectedComponent),
    hackLinks: parseFilledRecordList(match.hack_links, parseHackLink),
    gameId: toStringValue(match.game_id),
    region: toStringValue(match.region),
    language: toStringValue(match.language),
    discNumber: toNumberValue(match.disc_number),
    revision: toStringValue(match.revision),
    parent: toStringValue(match.parent),
  });
};

/** One human-readable label per wire `DetectionEvidence` variant (externally tagged on `kind`). */
const detectionEvidenceLabel = (value: unknown): string => {
  const record = asRecord(value);
  const kind = toStringValue(record?.kind);
  if (!kind) return "";
  const detail = toStringValue(record?.value);
  return detail ? `${kind}: ${detail}` : kind;
};

const parsePlatformCandidate = (value: unknown): ParsedIdentifyPlatformCandidate | undefined => {
  const record = asRecord(value);
  const platform = toStringValue(record?.platform);
  if (!platform) return undefined;
  return {
    confidence: toStringValue(record?.confidence) || "",
    evidence: detectionEvidenceLabel(record?.evidence),
    platform,
  };
};

const toStringList = (value: unknown): string[] | undefined => {
  if (!Array.isArray(value)) return undefined;
  const list = value.map(toStringValue).filter((item): item is string => item !== undefined);
  return list.length ? list : undefined;
};

const parseIdentifyEvidence = (value: unknown): ParsedIdentifyEvidence | undefined => {
  const record = asRecord(value);
  if (!record) return undefined;
  const evidence: ParsedIdentifyEvidence = {};
  const matched = toNumberValue(record.required_components_matched);
  if (matched !== undefined) evidence.requiredComponentsMatched = matched;
  const total = toNumberValue(record.required_components_total);
  if (total !== undefined) evidence.requiredComponentsTotal = total;
  if (typeof record.layout_matched === "boolean") evidence.layoutMatched = record.layout_matched;
  const missing = toStringList(record.missing);
  if (missing) evidence.missing = missing;
  const unexpected = toStringList(record.unexpected);
  if (unexpected) evidence.unexpected = unexpected;
  return Object.keys(evidence).length ? evidence : undefined;
};

const parseIdentifyDatabase = (value: unknown): ParsedIdentifyLookupResult["database"] => {
  const database = asRecord(value);
  if (!database) return undefined;
  const info = omitUndefined({
    canonicalizationProfile: toStringValue(database.canonicalization_profile),
    packFormat: toStringValue(database.pack_format),
    source: toStringValue(database.source),
  });
  return Object.keys(info).length ? info : undefined;
};

/**
 * Optional extended fields (quality, candidates, evidence, database,
 * condition) parsed defensively: today the ingest wire carries only
 * status+matches, and the identify command's own JSON carries the rest, so
 * every field is treated as maybe-absent.
 */
const parseIdentifyLookupExtensions = (record: Record<string, unknown>): Partial<ParsedIdentifyLookupResult> => {
  const extensions: Partial<ParsedIdentifyLookupResult> = {};
  if (isIdentifyQuality(record.quality)) extensions.quality = record.quality;
  if (isIdentifyCondition(record.condition)) {
    extensions.condition = record.condition;
    const hint = toStringValue(record.hint);
    if (hint) extensions.hint = hint;
  }
  const platformCandidates = parseRecordList(record.platform_candidates, parsePlatformCandidate);
  if (platformCandidates.length) extensions.platformCandidates = platformCandidates;
  const evidence = parseIdentifyEvidence(record.evidence);
  if (evidence) extensions.evidence = evidence;
  const database = parseIdentifyDatabase(record.database);
  if (database) extensions.database = database;
  return extensions;
};

const parseIdentifyLookup = (value: unknown): ParsedIdentifyLookupResult | undefined => {
  const lookup = asRecord(value) as WireRecord<IdentifyLookupResult> | undefined;
  if (!lookup) return undefined;
  const status = lookup.status;
  if (!isIdentifyLookupStatus(status)) return undefined;
  const matches = Array.isArray(lookup.matches)
    ? lookup.matches.map(parseIdentifyMatch).filter((match): match is ParsedIdentifyTitleMatch => match !== undefined)
    : [];
  if (status === "matched" && matches.length !== 1) return undefined;
  if (status === "ambiguous" && matches.length < 2) return undefined;
  if (status === "unknown" && matches.length) return undefined;
  return { matches, status, ...parseIdentifyLookupExtensions(lookup as Record<string, unknown>) };
};

const parseRomAsset = (value: unknown): ParsedIngestRomAsset | undefined => {
  const record = asRecord(value) as WireRecord<IngestRomAsset> | undefined;
  if (!record) return undefined;
  const path = toStringValue(record.path);
  if (!path) return undefined;
  return omitUndefined<ParsedIngestRomAsset>({
    checksums: toChecksumMap(record.checksums),
    checksumVariants: parseChecksumVariants(record) ?? [],
    copiedInPlace: record.copied_in_place === true,
    fileName: toStringValue(record.file_name) || path,
    path,
    sizeBytes: toNumberValue(record.size_bytes) ?? 0,
    kind: toStringValue(record.kind),
    platform: toStringValue(record.platform),
    discFormat: toStringValue(record.disc_format),
    recommendedFormat: toStringValue(record.recommended_format),
    chdCreateMode: toStringValue(record.chd_create_mode),
    discGroupId: toStringValue(record.disc_group_id),
    trackNumber: toNumberValue(record.track_number),
    cueText: toStringValue(record.cue_text),
    gdiText: toStringValue(record.gdi_text),
    extractTimeMs: toNumberValue(record.extract_time_ms),
    checksumMs: toNumberValue(record.checksum_ms),
    identification: parseIdentifyLookup(record.identification),
  });
};

/** Parse one wire `PatchDescriptor` record (shared with the weave-parse result reader). */
export const parsePatchDescriptor = (value: unknown): ParsedPatchDescriptor | undefined => {
  const record = asRecord(value) as WireRecord<PatchDescriptor> | undefined;
  if (!record) return undefined;
  const leafPath = toStringValue(record.leaf_path);
  if (!leafPath) return undefined;
  const sourceChecksumVariants = Array.isArray(record.source_checksum_variants)
    ? record.source_checksum_variants.map(toChecksumMap).filter((checksums) => Object.keys(checksums).length > 0)
    : [];
  return omitUndefined<ParsedPatchDescriptor>({
    fileName: toStringValue(record.file_name) || leafPath,
    filenameChecksums: toChecksumMap(record.filename_checksums),
    format: toStringValue(record.format) || "unknown",
    isValidPatch: record.is_valid_patch === true,
    leafPath,
    sizeBytes: toNumberValue(record.size_bytes) ?? 0,
    patchCrc32: toNumberValue(record.patch_crc32),
    sourceSize: toNumberValue(record.source_size),
    targetSize: toNumberValue(record.target_size),
    sourceCrc32: toNumberValue(record.source_crc32),
    targetCrc32: toNumberValue(record.target_crc32),
    minimumSourceSize: toNumberValue(record.minimum_source_size),
    recordCount: toNumberValue(record.record_count),
    filenameSize: toNumberValue(record.filename_size),
    sidecarOrder: toNumberValue(record.sidecar_order),
    archivePath: Array.isArray(record.archive_path) ? record.archive_path.map(String) : undefined,
    archiveDepth: toNumberValue(record.archive_depth),
    sourceIdentification: parseIdentifyLookup(record.source_identification),
    sourceChecksumVariants: sourceChecksumVariants.length ? sourceChecksumVariants : undefined,
  });
};

/**
 * Parse the `ingest` object from a terminal event's `details`. Returns `undefined` when the payload
 * is missing or malformed (so callers can fail loudly rather than route on a half-formed result).
 */
export const parseIngestResult = (details: unknown): ParsedIngestResult | undefined => {
  const ingest = getCommandResult(details, "ingest");
  if (!ingest) return undefined;
  const kind = ingest.kind === "patch" ? "patch" : ingest.kind === "rom" ? "rom" : undefined;
  if (!kind) return undefined;
  const assets = Array.isArray(ingest.assets)
    ? ingest.assets.map(parseRomAsset).filter((asset): asset is ParsedIngestRomAsset => asset !== undefined)
    : [];
  const patches = Array.isArray(ingest.patches)
    ? ingest.patches
        .map(parsePatchDescriptor)
        .filter((descriptor): descriptor is ParsedPatchDescriptor => descriptor !== undefined)
    : [];
  return {
    assets,
    isRom: ingest.is_rom === true,
    kind,
    patches,
    sourceFileName: toStringValue(ingest.source_file_name) || "",
  };
};

export type ParsedIdentifyCommandResult = {
  checksumVariants: ChecksumVariant[];
  checksums: ChecksumMap;
  input: string;
  matches: ParsedIdentifyTitleMatch[];
  status: "matched" | "ambiguous" | "unknown";
};

export type ParsedIdentifyTitleSearchResult = {
  matches: Array<{ name: string; score: number; slugs: string[] }>;
};

export const parseIdentifyTitleSearchResult = (details: unknown): ParsedIdentifyTitleSearchResult | undefined => {
  const search = getCommandResult(details, "identifyTitles");
  if (!(search && Array.isArray(search.matches))) return undefined;
  const matches: ParsedIdentifyTitleSearchResult["matches"] = [];
  for (const entry of search.matches) {
    const match = asRecord(entry);
    if (
      !match ||
      typeof match.name !== "string" ||
      !match.name ||
      !Array.isArray(match.slugs) ||
      !match.slugs.length ||
      typeof match.score !== "number" ||
      !Number.isFinite(match.score)
    ) {
      return undefined;
    }
    if (!match.slugs.every((slug) => typeof slug === "string" && slug)) return undefined;
    matches.push({ name: match.name, score: match.score, slugs: match.slugs });
  }
  return { matches };
};

export const parseIdentifyCommandResult = (details: unknown): ParsedIdentifyCommandResult | undefined => {
  const identify = getCommandResult(details, "identify");
  if (!(identify && isIdentifyLookupStatus(identify.status))) return undefined;
  const matches = Array.isArray(identify.matches)
    ? identify.matches.map(parseIdentifyMatch).filter((match): match is ParsedIdentifyTitleMatch => match !== undefined)
    : [];
  return {
    checksumVariants: parseChecksumVariants(identify) ?? [],
    checksums: toChecksumMap(identify.checksums),
    input: toStringValue(identify.input) || "",
    matches,
    status: identify.status,
  };
};
