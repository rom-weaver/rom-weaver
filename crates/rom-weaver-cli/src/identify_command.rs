use std::cell::RefCell;
use std::collections::{BTreeMap, BTreeSet};
use std::rc::Rc;

#[cfg(not(target_arch = "wasm32"))]
use rom_weaver_checksum::artifact_match::FingerprintComponent;
use rom_weaver_checksum::artifact_match::{
    ArtifactFingerprint, ArtifactGameMatch, ArtifactMatchOutcome, ArtifactMatchQuality,
    ArtifactMatchStatus, ArtifactPackReader, match_artifact, pack_component_role,
};
use rom_weaver_checksum::identify_catalog::{
    IdentifyCatalog, IdentifyPlatformCatalogEntry, IdentifySource,
};
use rom_weaver_checksum::identify_pack::IdentifyPackFile;
use rom_weaver_checksum::platform_detection::platform as platform_names;
use rom_weaver_core::{
    ComponentRole, DetectionConfidence, DetectionEvidence, MediaKind, PlatformCandidate,
};

use super::identify_database::{IdentifyPackProvider, LoadedPack};
use super::identify_hack_links::{HackLinkSource, IdentifyHackLink};
use super::identify_name_search::{NameQuery, search_packs};
use super::*;

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "snake_case")]
#[cfg_attr(feature = "typescript-types", ts(rename_all = "snake_case"))]
pub enum IdentifyStatus {
    Matched,
    Ambiguous,
    Unknown,
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct IdentifyTitleMatch {
    pub name: String,
    pub platform: String,
    pub algorithm: String,
    pub variant: String,
    pub database: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub provenance: Vec<IdentifyProvenance>,
    #[serde(default, skip_serializing_if = "is_false")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub legacy_variant: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub dump_tags: Vec<String>,
    /// Names other databases give this dump. The pack build keeps one record
    /// per hash under one canonical name, so the other source's name reaches
    /// the reader through this field.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub alternate_names: Vec<String>,
    /// What the database says this title's bytes are. A caller holding only a
    /// partial check (a patch's source crc32, say) reads every other checksum
    /// and the size from here.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub expected_components: Vec<IdentifyComponent>,
    /// ROM hack website pages for this title: direct pages, or searches when none is known.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub hack_links: Vec<IdentifyHackLink>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub game_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub region: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub language: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub disc_number: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub revision: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub parent: Option<String>,
}

fn is_false(value: &bool) -> bool {
    !*value
}

/// One upstream database that contributed metadata to an identify record.
#[derive(Clone, Debug, Eq, PartialEq, Ord, PartialOrd, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct IdentifyProvenance {
    pub source: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub source_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub source_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub source_commit: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub license: Option<String>,
}

/// The compact title lookup attached to ingest assets and patch source hints.
#[derive(Clone, Debug, Eq, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct IdentifyLookupResult {
    pub status: IdentifyStatus,
    pub matches: Vec<IdentifyTitleMatch>,
}

/// The medium the identified payload came from, as far as identify can tell.
#[derive(Clone, Debug, Eq, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct IdentifyMedia {
    pub kind: MediaKind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub container: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub sessions: Option<u32>,
}

/// One hashed component of the identified input.
#[derive(Clone, Debug, Eq, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct IdentifyComponent {
    pub role: ComponentRole,
    pub ordinal: u32,
    pub size: u64,
    /// Only set on a database record's component; the input's own components
    /// are always hashed whole.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub hash_scope: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub filename: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub crc32: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub md5: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub sha1: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub sha256: Option<String>,
    /// One-based disc track number on a per-track database record.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub track: Option<u32>,
}

/// Which database produced the match.
#[derive(Clone, Debug, Eq, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct IdentifyDatabaseInfo {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub source: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub upstream_sources: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub revision: Option<String>,
    pub pack_format: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub canonicalization_profile: Option<String>,
}

#[cfg(not(target_arch = "wasm32"))]
impl IdentifyComponent {
    /// Whether this is the `.cue` or `.gdi` that names a disc's tracks, which Redump lists beside
    /// them.
    pub(super) fn is_disc_sheet(&self) -> bool {
        self.filename
            .as_deref()
            .is_some_and(CliApp::is_disc_sheet_file_name)
    }
}

/// Component-level evidence behind a set-aware artifact-pack match.
#[derive(Clone, Debug, Eq, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct IdentifyEvidence {
    pub required_components_matched: u32,
    pub required_components_total: u32,
    pub layout_matched: bool,
    /// Names of required pack components the input does not supply. Sorted.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub missing_components: Vec<String>,
    /// Names of input components the matched game does not explain. Sorted.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub unexpected_components: Vec<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct IdentifyResult {
    pub status: IdentifyStatus,
    pub input: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub detected_platform: Option<String>,
    pub checksums: BTreeMap<String, String>,
    /// RetroAchievements hash, present when the platform is detected and supported.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub ra_hash: Option<String>,
    pub checksum_variants: Vec<Value>,
    pub matches: Vec<IdentifyTitleMatch>,
    /// Match quality of a set-aware artifact-pack match.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub quality: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub platform_candidates: Vec<PlatformCandidate>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub media: Option<IdentifyMedia>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub components: Vec<IdentifyComponent>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub database: Option<IdentifyDatabaseInfo>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub evidence: Option<IdentifyEvidence>,
    /// `database_required` or `unsupported_media_profile`; status stays
    /// matched/ambiguous/unknown for compatibility.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub condition: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub hint: Option<String>,
}

/// Read a pack named by `--database`, decompressing it when it is a Brotli
/// pack. The packaged data ships `.pack.br`, so a path copied out of it MUST
/// work here without a manual decompression step.
fn read_pack_bytes(path: &Path) -> Result<Vec<u8>> {
    let bytes = fs::read(path).map_err(|error| {
        RomWeaverError::Validation(format!(
            "failed to read ROM identify pack `{}`: {error}",
            path.display()
        ))
    })?;
    if rom_weaver_checksum::identify_pack::is_pack(&bytes) {
        return Ok(bytes);
    }
    trace!(database = %path.display(), "decompressing brotli ROM identify pack");
    super::identify_builtin::decompress_standalone(&bytes, &path.display().to_string()).map_err(
        // A file that is neither a raw pack nor a Brotli frame fails inside the
        // decoder, which names Brotli and hides the simpler cause.
        |_| {
            RomWeaverError::Validation(format!(
                "invalid ROM identify pack `{}`: the file does not read as an \
                 RWFP1 pack or as a Brotli-compressed one",
                path.display()
            ))
        },
    )
}

pub(super) struct IdentifyDatabaseSet {
    packs: Vec<(String, IdentifyPackFile)>,
    /// Absent when the caller only wants titles.
    hack_links: Option<HackLinkSource>,
}

impl IdentifyDatabaseSet {
    pub(super) fn load(
        databases: &[PathBuf],
        hack_links: Option<HackLinkSource>,
    ) -> Result<Option<Self>> {
        if databases.is_empty() {
            #[cfg(target_arch = "wasm32")]
            return Ok(None);
            #[cfg(not(target_arch = "wasm32"))]
            return Self::from_builtin_packs(hack_links).map(Some);
        }

        let mut packs = Vec::with_capacity(databases.len());
        for database in databases {
            trace!(database = %database.display(), "loading ROM identify pack");
            let bytes = read_pack_bytes(database)?;
            let pack = IdentifyPackFile::parse(&bytes).map_err(|error| {
                RomWeaverError::Validation(format!(
                    "invalid ROM identify pack `{}`: {error}",
                    database.display()
                ))
            })?;
            let database_name = database
                .file_name()
                .map(|name| name.to_string_lossy().into_owned())
                .unwrap_or_else(|| database.to_string_lossy().into_owned());
            packs.push((database_name, pack));
        }
        Ok(Some(Self { packs, hack_links }))
    }

    /// The installed packs whose catalog profile stores per-track disc hashes.
    /// Only they can hold a multi-track record, so a caller after one skips
    /// the cartridge packs, which are most of the database.
    #[cfg(not(target_arch = "wasm32"))]
    pub(super) fn load_track_packs() -> Result<Option<Self>> {
        let provider = IdentifyPackProvider::new(None)?;
        let mut packs = Vec::new();
        for entry in provider.catalog_entries() {
            if !entry
                .media_profiles
                .iter()
                .any(|profile| profile_needs_tracks(profile))
            {
                continue;
            }
            let Some(pack) = provider.take_pack_for_slug(&entry.pack_slug)? else {
                trace!(slug = %entry.pack_slug, "per-track identify pack is not installed");
                continue;
            };
            trace!(slug = %entry.pack_slug, "loaded per-track identify pack");
            packs.push((pack.name, pack.file));
        }
        Ok((!packs.is_empty()).then_some(Self {
            packs,
            hack_links: None,
        }))
    }

    #[cfg(target_arch = "wasm32")]
    pub(super) fn load_track_packs() -> Result<Option<Self>> {
        Ok(None)
    }

    #[cfg(not(target_arch = "wasm32"))]
    fn from_builtin_packs(hack_links: Option<HackLinkSource>) -> Result<Self> {
        let database_dir = super::identify_database::default_database_dir()?;
        let slugs = super::identify_builtin::pack_slugs(&database_dir)?;
        let mut packs = Vec::with_capacity(slugs.len());
        for slug in slugs {
            let Some(path) = super::identify_builtin::pack_path(&database_dir, &slug) else {
                continue;
            };
            let database_name = format!("{slug}.pack");
            trace!(
                database = database_name,
                path = %path.display(),
                "loading packaged ROM identify pack"
            );
            let bytes = super::identify_builtin::decompress(&path)?;
            packs.push((database_name, IdentifyPackFile::parse(&bytes)?));
        }
        Ok(Self { packs, hack_links })
    }

    /// `raw_size` is the size of the raw payload behind the `raw` checksum
    /// variant. Packs route by (crc32, size); when the size is unknown the
    /// lookup falls back to the pack's hash scan.
    fn lookup_result(&self, matches: Vec<IdentifyTitleMatch>) -> IdentifyLookupResult {
        let mut lookup = identify_lookup_result(matches);
        if let Some(hack_links) = &self.hack_links {
            hack_links.annotate(&mut lookup.matches);
        }
        lookup
    }

    pub(super) fn resolve_variants(
        &self,
        variants: &[Value],
        raw_size: Option<u64>,
    ) -> Result<IdentifyLookupResult> {
        let mut output = Vec::new();
        let mut seen = BTreeSet::new();
        for variant in variants {
            let variant_id = variant.get("id").and_then(Value::as_str).unwrap_or("raw");
            let checksums = checksum_map(variant.get("checksums"));
            self.resolve_artifact_packs(
                variant_id,
                variant_payload_size(variant, raw_size),
                &checksums,
                &mut seen,
                &mut output,
            )?;
        }
        Ok(self.lookup_result(output))
    }

    /// Search the artifact packs with a single-blob fingerprint built from one
    /// checksum variant's payload size and checksums.
    fn resolve_artifact_packs(
        &self,
        variant: &str,
        raw_size: Option<u64>,
        raw_checksums: &BTreeMap<String, String>,
        seen: &mut BTreeSet<(String, String)>,
        output: &mut Vec<IdentifyTitleMatch>,
    ) -> Result<()> {
        for (database_name, pack) in &self.packs {
            let IdentifyPackFile::V1(pack) = pack;
            // Without a size, or without the crc32 a fingerprint needs (a
            // `--hash` md5/sha1 lookup), the pack's hash routes supply the
            // missing fields; a known size only keeps the routes of that size.
            if raw_size.is_none() || !raw_checksums.contains_key("crc32") {
                for (size, route_crc32) in pack.matching_routes(
                    raw_checksums.get("crc32").map(String::as_str),
                    raw_checksums.get("md5").map(String::as_str),
                    raw_checksums.get("sha1").map(String::as_str),
                ) {
                    if raw_size.is_some_and(|wanted| wanted != size) {
                        continue;
                    }
                    let mut routed_checksums = raw_checksums.clone();
                    routed_checksums
                        .entry("crc32".to_string())
                        .or_insert(route_crc32);
                    // A pack may route a hash whose record has no size; that
                    // route cannot form a fingerprint and is not a match.
                    let Some(outcome) =
                        match_single_blob(database_name, pack, Some(size), &routed_checksums)?
                    else {
                        trace!(
                            database = database_name,
                            size, "skipping a routed hash with no size"
                        );
                        continue;
                    };
                    push_artifact_matches(database_name, variant, outcome, seen, output);
                }
                continue;
            }
            let outcome = match_single_blob(database_name, pack, raw_size, raw_checksums)?;
            let Some(outcome) = outcome else {
                trace!(
                    database = database_name,
                    "skipping artifact pack: the raw payload size is unknown"
                );
                continue;
            };
            push_artifact_matches(database_name, variant, outcome, seen, output);
        }
        Ok(())
    }

    /// Search the artifact packs with a multi-component fingerprint (one
    /// component per disc track). Used by ingest for `.cue`/`.gdi`/CHD track
    /// sets, whose packs store per-track hashes that a single-blob query can
    /// never satisfy.
    pub(super) fn resolve_fingerprint(
        &self,
        fingerprint: &ArtifactFingerprint,
        variant: &str,
    ) -> Result<IdentifyLookupResult> {
        let mut output = Vec::new();
        let mut seen = BTreeSet::new();
        for (database_name, pack) in &self.packs {
            let IdentifyPackFile::V1(pack) = pack;
            let outcome = match_fingerprint(database_name, pack, fingerprint)?;
            push_artifact_matches(database_name, variant, outcome, &mut seen, &mut output);
        }
        Ok(self.lookup_result(output))
    }

    pub(super) fn resolve_source(
        &self,
        source_crc32: Option<u32>,
        source_checksum_variants: &[BTreeMap<String, String>],
        filename_checksums: &BTreeMap<String, String>,
    ) -> Result<Option<IdentifyLookupResult>> {
        let mut embedded = source_checksum_variants.to_vec();
        if let Some(crc32) = source_crc32 {
            let crc32 = format!("{crc32:08x}");
            if !embedded
                .iter()
                .any(|checksums| checksums.get("crc32") == Some(&crc32))
            {
                embedded.push(BTreeMap::from([(String::from("crc32"), crc32)]));
            }
        }
        if embedded.is_empty() && filename_checksums.is_empty() {
            return Ok(None);
        }
        if !filename_checksums.is_empty() {
            embedded.push(filename_checksums.clone());
        }
        let mut output = Vec::new();
        let mut seen = BTreeSet::new();
        for checksums in embedded {
            for (database_name, pack) in &self.packs {
                let IdentifyPackFile::V1(pack) = pack;
                for (size, route_crc32) in pack.matching_routes(
                    checksums.get("crc32").map(String::as_str),
                    checksums.get("md5").map(String::as_str),
                    checksums.get("sha1").map(String::as_str),
                ) {
                    let fingerprint = ArtifactFingerprint::from_single_blob(
                        size,
                        Some(&route_crc32),
                        checksums.get("md5").map(String::as_str),
                        checksums.get("sha1").map(String::as_str),
                    );
                    let outcome = match_fingerprint(database_name, pack, &fingerprint)?;
                    push_artifact_matches(database_name, "source", outcome, &mut seen, &mut output);
                }
            }
        }
        Ok(Some(self.lookup_result(output)))
    }
}

fn identify_lookup_result(mut matches: Vec<IdentifyTitleMatch>) -> IdentifyLookupResult {
    matches.sort_by(|left, right| {
        (&left.platform, &left.name, &left.variant).cmp(&(
            &right.platform,
            &right.name,
            &right.variant,
        ))
    });
    let status = match matches.len() {
        0 => IdentifyStatus::Unknown,
        1 => IdentifyStatus::Matched,
        _ => IdentifyStatus::Ambiguous,
    };
    IdentifyLookupResult { status, matches }
}

/// Plausible platforms for a detected platform string. The ambiguous cartridge
/// families share one header layout, so the color/handheld twin is added; disc
/// signatures are unambiguous.
fn detected_platform_candidates(detected: Option<&str>, is_disc: bool) -> Vec<PlatformCandidate> {
    let Some(platform) = detected else {
        return Vec::new();
    };
    let evidence = || {
        if is_disc {
            DetectionEvidence::SystemAreaMagic
        } else {
            DetectionEvidence::HeaderMagic
        }
    };
    let mut platforms = vec![platform];
    match platform {
        p if p == platform_names::GAME_BOY => platforms.push(platform_names::GAME_BOY_COLOR),
        p if p == platform_names::MASTER_SYSTEM => platforms.push(platform_names::GAME_GEAR),
        p if p == platform_names::NEO_GEO_POCKET => {
            platforms.push(platform_names::NEO_GEO_POCKET_COLOR)
        }
        _ => {}
    }
    platforms
        .into_iter()
        .map(|platform| PlatformCandidate {
            platform: platform.to_string(),
            confidence: DetectionConfidence::Strong,
            evidence: evidence(),
        })
        .collect()
}

/// One pack picked for this identify run, with its catalog entry when routed
/// through the catalog.
#[derive(Clone)]
struct SelectedPack {
    pack: Rc<LoadedPack>,
    entry: Option<IdentifyPlatformCatalogEntry>,
}

/// The pack flags of an identify run.
pub(super) struct IdentifyPackRequest {
    pub(super) database: Vec<PathBuf>,
    pub(super) system: Option<String>,
    pub(super) database_dir: Option<PathBuf>,
    pub(super) hack_links: Option<PathBuf>,
    pub(super) exhaustive_database_search: bool,
}

/// The packs identify searches, opened once for any number of files. The installed-pack
/// provider caches each pack it parses, and the `--database` packs parse on first use.
pub(super) struct IdentifyPackSources {
    database: Vec<PathBuf>,
    explicit_packs: RefCell<Option<Vec<SelectedPack>>>,
    provider: Option<IdentifyPackProvider>,
    override_entry: Option<IdentifyPlatformCatalogEntry>,
    exhaustive_database_search: bool,
    hack_links: HackLinkSource,
}

impl IdentifyPackSources {
    /// Opens the installed-pack provider and resolves `--system`. Fails with the report
    /// `identify` gives for that problem.
    pub(super) fn open(
        request: IdentifyPackRequest,
    ) -> std::result::Result<Self, Box<OperationReport>> {
        let IdentifyPackRequest {
            database,
            system,
            database_dir,
            hack_links,
            exhaustive_database_search,
        } = request;
        let hack_links = HackLinkSource::new(hack_links, database_dir.clone());
        #[cfg(not(target_arch = "wasm32"))]
        let provider = match IdentifyPackProvider::new(database_dir) {
            Ok(provider) => Some(provider),
            Err(error) => return Err(Box::new(identify_failed_error(error, None))),
        };
        #[cfg(target_arch = "wasm32")]
        let provider: Option<IdentifyPackProvider> = {
            let _ = database_dir;
            None
        };
        // Resolve the explicit --system override before hashing anything.
        let override_entry = resolve_identify_system_override(provider.as_ref(), &system)?;
        if database.is_empty() && provider.is_none() {
            return Err(Box::new(identify_failed(
                "the browser identify command requires a staged --database pack".to_string(),
                None,
            )));
        }
        Ok(Self {
            database,
            explicit_packs: RefCell::new(None),
            provider,
            override_entry,
            exhaustive_database_search,
            hack_links,
        })
    }

    /// The explicit `--database` packs, or the catalog packs for `platform_candidates`.
    /// Plus the catalog platforms whose pack is not installed.
    fn select(
        &self,
        platform_candidates: &[PlatformCandidate],
    ) -> Result<(Vec<SelectedPack>, Vec<String>)> {
        if !self.database.is_empty() {
            return Ok((self.explicit_packs()?, Vec::new()));
        }
        if let Some(provider) = &self.provider {
            return CliApp::select_catalog_packs(
                provider,
                platform_candidates,
                self.exhaustive_database_search,
            );
        }
        Ok((Vec::new(), Vec::new()))
    }

    /// Refuse to go on with no pack to search, which would call every file unknown.
    #[cfg(not(target_arch = "wasm32"))]
    pub(super) fn require_installed_pack(&self) -> Result<()> {
        let Some(provider) = &self.provider else {
            return Ok(());
        };
        if !self.database.is_empty() {
            return Ok(());
        }
        if let Some(entry) = &self.override_entry {
            return if provider.pack_installed(&entry.pack_slug) {
                Ok(())
            } else {
                Err(RomWeaverError::Validation(missing_identify_pack_hint(
                    &entry.canonical_platform,
                )))
            };
        }
        if provider
            .catalog_entries()
            .iter()
            .any(|entry| provider.pack_installed(&entry.pack_slug))
        {
            return Ok(());
        }
        Err(RomWeaverError::Validation(
            "no identify packs are installed; run `rom-weaver setup` to install them, or pass `--database-dir` or `--database`"
                .to_string(),
        ))
    }

    /// Parse the `--database` packs before hashing.
    /// A pack that cannot load fails the run once, not each file.
    pub(super) fn load_database_packs(&self) -> Result<()> {
        self.explicit_packs().map(drop)
    }

    fn explicit_packs(&self) -> Result<Vec<SelectedPack>> {
        if let Some(packs) = self.explicit_packs.borrow().as_ref() {
            trace!(
                packs = packs.len(),
                "identify --database packs already parsed"
            );
            return Ok(packs.clone());
        }
        let packs = CliApp::load_explicit_packs(&self.database)?;
        *self.explicit_packs.borrow_mut() = Some(packs.clone());
        Ok(packs)
    }
}

/// The titles that explain a disc's track files taken together.
#[cfg(not(target_arch = "wasm32"))]
pub(super) struct DiscTitles {
    /// Titles whose every listed track is among the files.
    pub(super) complete: Vec<IdentifyTitleMatch>,
    /// Titles with a listed track that no file matches. Empty when any title is complete.
    pub(super) incomplete: Vec<IdentifyTitleMatch>,
    /// Why nothing matched, when a pack is not installed.
    pub(super) hint: Option<String>,
}

/// How identify reads one file: the archive member to pick and the hashing threads.
pub(super) struct IdentifyFileOptions {
    pub(super) selection: ArchiveSelectionArgs,
    pub(super) no_trim_fix: bool,
    pub(super) threads: ThreadBudget,
}

fn source_label(source: IdentifySource) -> &'static str {
    match source {
        IdentifySource::Libretro => "libretro",
        IdentifySource::OpenGood => "opengood",
        IdentifySource::Redump => "redump",
    }
}

fn quality_label(quality: ArtifactMatchQuality) -> &'static str {
    match quality {
        ArtifactMatchQuality::Exact => "exact",
        ArtifactMatchQuality::Partial => "partial",
        ArtifactMatchQuality::MetadataOnly => "metadata_only",
    }
}

fn database_info_for(
    pack: &LoadedPack,
    _entry: Option<&IdentifyPlatformCatalogEntry>,
) -> IdentifyDatabaseInfo {
    let IdentifyPackFile::V1(artifact) = &pack.file;
    IdentifyDatabaseInfo {
        source: Some(source_label(artifact.source()).to_string()),
        upstream_sources: Vec::new(),
        revision: None,
        pack_format: "RWFP1".to_string(),
        canonicalization_profile: Some(artifact.canonicalization_profile().to_string()),
    }
}

/// The upstream dump sources of the matched games in one pack, deduped and
/// sorted; "unknown" is omitted. Empty when no matched game states one.
fn matched_upstream_sources(
    games: &[rom_weaver_checksum::identify_pack_types::PackGame],
    matched: &[(String, String)],
) -> Vec<String> {
    use rom_weaver_checksum::identify_pack_types::UpstreamSource;
    let mut sources: BTreeSet<&'static str> = BTreeSet::new();
    for game in games {
        if !matched
            .iter()
            .any(|(name, platform)| *name == game.name && *platform == game.platform)
        {
            continue;
        }
        let label = match game.upstream_source {
            UpstreamSource::Libretro => "libretro",
            UpstreamSource::Redump => "redump",
            UpstreamSource::NoIntro => "no-intro",
            UpstreamSource::Tosec => "tosec",
            UpstreamSource::Mame => "mame",
            UpstreamSource::Fbneo => "fbneo",
            UpstreamSource::OpenGood => "opengood",
            UpstreamSource::Unknown => continue,
        };
        sources.insert(label);
    }
    sources.into_iter().map(str::to_string).collect()
}

/// Media profiles identify cannot canonicalize yet: they need per-track
/// hashes, and this command fingerprints one payload.
fn profile_needs_tracks(profile: &str) -> bool {
    matches!(profile, "redump-cd-track-v1" | "redump-gdrom-track-v1")
}

fn match_single_blob<P: ArtifactPackReader + ?Sized>(
    database_name: &str,
    pack: &P,
    raw_size: Option<u64>,
    raw_checksums: &BTreeMap<String, String>,
) -> Result<Option<ArtifactMatchOutcome>> {
    let Some(size) = raw_size.filter(|size| *size > 0) else {
        return Ok(None);
    };
    let fingerprint = ArtifactFingerprint::from_single_blob(
        size,
        raw_checksums.get("crc32").map(String::as_str),
        raw_checksums.get("md5").map(String::as_str),
        raw_checksums.get("sha1").map(String::as_str),
    );
    Ok(Some(match_fingerprint(database_name, pack, &fingerprint)?))
}

/// A checksum variant's payload size: the raw length minus a header strip's
/// removed bytes (`transforms.removeHeader.strippedBytes`); every other
/// transform keeps the length.
fn variant_payload_size(variant: &Value, raw_size: Option<u64>) -> Option<u64> {
    let stripped = variant
        .pointer("/transforms/removeHeader/strippedBytes")
        .and_then(Value::as_u64)
        .unwrap_or(0);
    raw_size
        .and_then(|size| size.checked_sub(stripped))
        .filter(|size| *size > 0)
}

/// Query one artifact pack with a single-blob fingerprint per checksum
/// variant (raw, remove-header, ...), falling back to the raw checksums when
/// no variant rows exist. Empty when the raw payload size is unknown.
fn match_variant_blobs<P: ArtifactPackReader + ?Sized>(
    database_name: &str,
    pack: &P,
    checksum_variants: &[Value],
    raw_size: Option<u64>,
    raw_checksums: &BTreeMap<String, String>,
) -> Result<Vec<(String, ArtifactMatchOutcome)>> {
    if raw_size.filter(|size| *size > 0).is_none() {
        return Ok(Vec::new());
    }
    let mut outcomes = Vec::new();
    if checksum_variants.is_empty() {
        if let Some(outcome) = match_single_blob(database_name, pack, raw_size, raw_checksums)? {
            outcomes.push(("raw".to_string(), outcome));
        }
        return Ok(outcomes);
    }
    for variant in checksum_variants {
        let variant_id = variant.get("id").and_then(Value::as_str).unwrap_or("raw");
        let Some(variant_size) = variant_payload_size(variant, raw_size) else {
            continue;
        };
        let checksums = checksum_map(variant.get("checksums"));
        let fingerprint = ArtifactFingerprint::from_single_blob(
            variant_size,
            checksums.get("crc32").map(String::as_str),
            checksums.get("md5").map(String::as_str),
            checksums.get("sha1").map(String::as_str),
        );
        outcomes.push((
            variant_id.to_string(),
            match_fingerprint(database_name, pack, &fingerprint)?,
        ));
    }
    Ok(outcomes)
}

fn match_fingerprint<P: ArtifactPackReader + ?Sized>(
    database_name: &str,
    pack: &P,
    fingerprint: &ArtifactFingerprint,
) -> Result<ArtifactMatchOutcome> {
    let outcome = match_artifact(pack, fingerprint)?;
    trace!(
        database = database_name,
        components = fingerprint.components.len(),
        status = ?outcome.status,
        quality = ?outcome.quality,
        matches = outcome.matches.len(),
        "artifact pack lookup"
    );
    Ok(outcome)
}

/// Map one matched pack record onto the reported title match. Both lookup
/// paths (the compact `push_artifact_matches` funnel and the merged
/// multi-pack accumulator) route through here so the record's expected
/// components and metadata are never dropped by only one of them.
fn identify_title_match(
    database: String,
    variant: &str,
    game_match: ArtifactGameMatch,
) -> IdentifyTitleMatch {
    IdentifyTitleMatch {
        name: game_match.name,
        platform: game_match.platform,
        algorithm: "components".to_string(),
        variant: variant.to_string(),
        database,
        provenance: game_match
            .provenance
            .into_iter()
            .map(|item| IdentifyProvenance {
                source: item.source,
                source_name: item.source_name,
                source_url: item.source_url,
                source_commit: item.source_commit,
                license: item.license,
            })
            .collect(),
        legacy_variant: game_match.legacy_variant,
        dump_tags: game_match.dump_tags,
        alternate_names: game_match.alternate_names,
        hack_links: Vec::new(),
        expected_components: game_match
            .components
            .into_iter()
            .map(|component| IdentifyComponent {
                role: component.role,
                ordinal: component.ordinal,
                size: component.size,
                hash_scope: Some(component.hash_scope),
                filename: component.filename,
                crc32: component.crc32,
                md5: component.md5,
                sha1: component.sha1,
                sha256: component.sha256,
                track: component.track,
            })
            .collect(),
        game_id: game_match.game_id,
        region: game_match.region,
        language: game_match.language,
        disc_number: game_match.disc_number,
        revision: game_match.revision,
        parent: game_match.parent,
    }
}

/// Fold one pack's artifact match outcome into the deduped title-match list.
fn push_artifact_matches(
    database_name: &str,
    variant: &str,
    outcome: ArtifactMatchOutcome,
    seen: &mut BTreeSet<(String, String)>,
    output: &mut Vec<IdentifyTitleMatch>,
) {
    if outcome.status == ArtifactMatchStatus::Unknown {
        return;
    }
    for game_match in outcome.matches {
        let key = (game_match.name.clone(), game_match.platform.clone());
        if !seen.insert(key) {
            continue;
        }
        output.push(identify_title_match(
            database_name.to_string(),
            variant,
            game_match,
        ));
    }
}

/// The default `--limit` for a name search when the caller states none.
const DEFAULT_NAME_SEARCH_LIMIT: u32 = 50;

/// Report one name-search hit with the same fields the checksum path fills, so
/// a reader renders both kinds of match from one shape.
fn name_search_title_match(
    database: &str,
    game: &rom_weaver_checksum::identify_pack_types::PackGame,
) -> IdentifyTitleMatch {
    IdentifyTitleMatch {
        name: game.name.clone(),
        platform: game.platform.clone(),
        algorithm: "name".to_string(),
        variant: "name".to_string(),
        database: database.to_string(),
        provenance: game
            .provenance
            .iter()
            .map(|item| IdentifyProvenance {
                source: item.source.clone(),
                source_name: item.source_name.clone(),
                source_url: item.source_url.clone(),
                source_commit: item.source_commit.clone(),
                license: item.license.clone(),
            })
            .collect(),
        legacy_variant: game.legacy_variant,
        dump_tags: game.dump_tags.clone(),
        alternate_names: game.alternate_names.clone(),
        hack_links: Vec::new(),
        expected_components: game
            .components
            .iter()
            .map(|component| IdentifyComponent {
                role: pack_component_role(component.role),
                ordinal: component.ordinal,
                size: component.size,
                hash_scope: Some(component.hash_scope.clone()),
                filename: component.filename.clone(),
                crc32: component.crc32.clone(),
                md5: component.md5.clone(),
                sha1: component.sha1.clone(),
                sha256: component.sha256.clone(),
                track: component.track,
            })
            .collect(),
        game_id: game.game_id.clone(),
        region: game.region.clone(),
        language: game.language.clone(),
        disc_number: game.disc_number,
        revision: game.revision.clone(),
        parent: game.parent.clone(),
    }
}

impl CliApp {
    /// Runs the `--name` search, or rejects `--limit` on a path that cannot
    /// use it. Returns `None` when the command is an ordinary file or checksum
    /// lookup and `run_identify` should continue.
    fn run_identify_name_branch(
        &self,
        args: &mut IdentifyCommand,
        identify_failed: &dyn Fn(String, Option<ThreadExecution>) -> OperationReport,
    ) -> Option<AppRunOutcome> {
        if let Some(query) = args.name.take() {
            return Some(self.finish_identify_by_name(&query, args));
        }
        // `--limit` only caps a name search, so accepting it silently on the
        // file and checksum paths would promise a cap that never applies.
        if args.limit.is_some() {
            return Some(
                self.finish(
                    "identify",
                    identify_failed("--limit applies to --name only".to_string(), None)
                        .with_error_code(rom_weaver_core::ERROR_CODE_INVALID_ARGUMENTS),
                ),
            );
        }
        if args.title_index.is_some() {
            return Some(
                self.finish(
                    "identify",
                    identify_failed("--title-index requires --name".to_string(), None)
                        .with_error_code(rom_weaver_core::ERROR_CODE_INVALID_ARGUMENTS),
                ),
            );
        }
        None
    }

    pub(super) fn run_identify(&self, mut args: IdentifyCommand) -> AppRunOutcome {
        if let Some(IdentifySubcommands::Database(command)) = args.subcommand.take() {
            return self.run_identify_database(command);
        }
        if let Some(outcome) = self.run_identify_name_branch(&mut args, &identify_failed) {
            return outcome;
        }
        let has_hash = !args.hash.is_empty();
        if args.input.is_some() == has_hash {
            return self.finish(
                "identify",
                identify_failed("provide exactly one of --input or --hash".to_string(), None)
                    .with_error_code(rom_weaver_core::ERROR_CODE_INVALID_ARGUMENTS),
            );
        }
        if args.size.is_some() && !has_hash {
            return self.finish(
                "identify",
                identify_failed("--size only applies with --hash".to_string(), None)
                    .with_error_code(rom_weaver_core::ERROR_CODE_INVALID_ARGUMENTS),
            );
        }
        if has_hash {
            return self.run_identify_hash_branch(&mut args);
        }
        let Some(mut input) = args.input.take() else {
            return self.finish(
                "identify",
                identify_failed("identify needs --input <ROM>".to_string(), None)
                    .with_error_code(rom_weaver_core::ERROR_CODE_INVALID_ARGUMENTS),
            );
        };
        let from_stdin = input == Path::new("-");
        let _stdin_guard = match crate::stdin_input::spool_stdin_if_dash(&mut input) {
            Ok(guard) => guard,
            Err(error) => {
                return self.finish(
                    "identify",
                    OperationReport::failed(
                        OperationFamily::Command,
                        Some("identify".to_string()),
                        "read",
                        format!("failed to read stdin input: {error}"),
                        None,
                    )
                    .with_error(&error),
                );
            }
        };
        let spool = from_stdin.then(|| input.display().to_string());
        let mut report = self.run_identify_input(input, args);
        Self::hide_stdin_spool(&mut report, spool.as_deref());
        self.finish("identify", report)
    }

    fn run_identify_hash_branch(&self, args: &mut IdentifyCommand) -> AppRunOutcome {
        let hashes = std::mem::take(&mut args.hash);
        // Only a --system name needs the installed-pack catalog; a hash lookup
        // against --database packs must not require a home directory.
        #[cfg(not(target_arch = "wasm32"))]
        let provider = if args.system.is_some() {
            match IdentifyPackProvider::new(args.database_dir.clone()) {
                Ok(provider) => Some(provider),
                Err(error) => return self.finish("identify", identify_failed_error(error, None)),
            }
        } else {
            trace!("identify --hash: no --system, skipping the installed-pack provider");
            None
        };
        #[cfg(target_arch = "wasm32")]
        let provider: Option<IdentifyPackProvider> = None;
        if let Err(report) = resolve_identify_system_override(provider.as_ref(), &args.system) {
            return self.finish("identify", *report);
        }
        let databases = match IdentifyDatabaseSet::load(
            &args.database,
            Some(HackLinkSource::new(
                args.hack_links.take(),
                args.database_dir.clone(),
            )),
        ) {
            Ok(Some(databases)) => databases,
            Ok(None) => {
                return self.finish(
                    "identify",
                    identify_failed(
                        "the browser identify command requires a staged --database pack"
                            .to_string(),
                        None,
                    ),
                );
            }
            Err(error) => {
                return self.finish("identify", identify_failed_error(error, None));
            }
        };
        self.run_identify_hash(&hashes, args.size, &databases)
    }

    /// Identifies one input file: hash it, pick the packs to search, and build the result.
    fn run_identify_input(&self, input: PathBuf, args: IdentifyCommand) -> OperationReport {
        if args.offline {
            // Identify is offline by construction natively; the flag only
            // records the guarantee in the log.
            debug!("offline: identify performs no network access");
        }
        trace!(
            source = %input.display(),
            databases = args.database.len(),
            system = ?args.system,
            database_dir = ?args.database_dir,
            exhaustive = args.exhaustive_database_search,
            selections = args.selection.select.len(),
            no_extract = args.selection.no_extract,
            no_ignore = args.selection.no_ignore,
            no_trim_fix = args.no_trim_fix,
            threads = %args.threading.threads,
            "starting identify command"
        );
        let IdentifyCommand {
            input: _,
            hash: _,
            size: _,
            name: _,
            title_index: _,
            limit: _,
            database,
            hack_links,
            system,
            offline: _,
            database_dir,
            exhaustive_database_search,
            subcommand: _,
            selection,
            no_trim_fix,
            threading: ThreadArgs { threads },
        } = args;

        let packs = match IdentifyPackSources::open(IdentifyPackRequest {
            database,
            system,
            database_dir,
            hack_links,
            exhaustive_database_search,
        }) {
            Ok(packs) => packs,
            Err(report) => return *report,
        };
        self.identify_file(
            input,
            &packs,
            IdentifyFileOptions {
                selection,
                no_trim_fix,
                threads,
            },
        )
    }

    /// Identifies one file against `packs`: hash it, pick the packs to search, and build the
    /// result. A failure is a failed report, as `identify` reports it.
    pub(super) fn identify_file(
        &self,
        input: PathBuf,
        packs: &IdentifyPackSources,
        options: IdentifyFileOptions,
    ) -> OperationReport {
        let IdentifyFileOptions {
            selection:
                ArchiveSelectionArgs {
                    select,
                    filter,
                    no_extract,
                    no_ignore,
                },
            no_trim_fix,
            threads,
        } = options;
        let mut checksum_report = self.run_checksum_inner_for_identify(ChecksumCommand {
            input: input.clone(),
            more_inputs: Vec::new(),
            algo: vec!["crc32".to_string(), "md5".to_string(), "sha1".to_string()],
            select,
            filter,
            no_extract,
            no_ignore,
            no_trim_fix,
            start: None,
            length: None,
            expect_in: Vec::new(),
            probe: false,
            threads,
        });
        if checksum_report.status != OperationStatus::Succeeded {
            // Report the failure as identify's own, not the hashing step's.
            checksum_report.stage = "identify".to_string();
            checksum_report.family = OperationFamily::Command;
            checksum_report.format = Some("identify".to_string());
            return checksum_report;
        }

        let details = checksum_report.details.take().unwrap_or(Value::Null);
        let hashed = IdentifyHashedInput::from_checksum_details(&details);

        let override_entry = packs.override_entry.clone();
        let platform_candidates: Vec<PlatformCandidate> = match &override_entry {
            Some(entry) => vec![PlatformCandidate {
                platform: entry.canonical_platform.clone(),
                confidence: DetectionConfidence::Certain,
                evidence: DetectionEvidence::UserOverride,
            }],
            None => {
                detected_platform_candidates(hashed.detected_platform.as_deref(), hashed.is_disc)
            }
        };
        trace!(
            candidates = ?platform_candidates
                .iter()
                .map(|candidate| candidate.platform.as_str())
                .collect::<Vec<_>>(),
            detected_platform = ?hashed.detected_platform,
            is_disc = hashed.is_disc,
            raw_size = ?hashed.raw_size,
            crc32 = ?hashed.checksums.get("crc32"),
            "identify platform candidates"
        );

        // Select the packs to search, and remember catalog platforms whose
        // pack is not installed (for the database_required condition).
        let (selected, missing_platforms) = match packs.select(&platform_candidates) {
            Ok(selection) => selection,
            Err(error) => return identify_failed_error(error, checksum_report.thread_execution),
        };

        trace!(
            selected = ?selected
                .iter()
                .map(|selected| selected.pack.name.as_str())
                .collect::<Vec<_>>(),
            missing = ?missing_platforms,
            "identify pack selection"
        );
        let resolved = Self::resolve_against_selected(
            &selected,
            &hashed.checksum_variants,
            hashed.raw_size,
            &hashed.checksums,
        );
        let mut resolved = match resolved {
            Ok(resolved) => resolved,
            Err(error) => return identify_failed_error(error, checksum_report.thread_execution),
        };
        packs.hack_links.annotate(&mut resolved.matches);
        let selection = IdentifyPackSelection {
            selected,
            missing_platforms,
            override_entry,
            platform_candidates,
        };
        identify_input_report(
            &input,
            hashed,
            selection,
            resolved,
            checksum_report.thread_execution,
        )
    }

    /// Hash each track file whole, and collect the platforms the tracks look like. A track that
    /// cannot be hashed fails with the report `checksum` gives.
    #[cfg(not(target_arch = "wasm32"))]
    fn fingerprint_disc_tracks(
        &self,
        tracks: &[PathBuf],
        threads: ThreadBudget,
    ) -> std::result::Result<(ArtifactFingerprint, Vec<PlatformCandidate>), Box<OperationReport>>
    {
        let mut components = Vec::with_capacity(tracks.len());
        let mut candidates: Vec<PlatformCandidate> = Vec::new();
        for (index, track) in tracks.iter().enumerate() {
            let report = self.run_checksum_inner_for_identify(ChecksumCommand {
                input: track.clone(),
                more_inputs: Vec::new(),
                algo: vec!["crc32".to_string(), "md5".to_string(), "sha1".to_string()],
                select: Vec::new(),
                filter: Vec::new(),
                no_extract: true,
                no_ignore: false,
                no_trim_fix: true,
                start: None,
                length: None,
                expect_in: Vec::new(),
                probe: false,
                threads,
            });
            if report.status != OperationStatus::Succeeded {
                return Err(Box::new(report));
            }
            let hashed = IdentifyHashedInput::from_checksum_details(
                report.details.as_ref().unwrap_or(&Value::Null),
            );
            for candidate in
                detected_platform_candidates(hashed.detected_platform.as_deref(), hashed.is_disc)
            {
                if !candidates
                    .iter()
                    .any(|known| known.platform == candidate.platform)
                {
                    candidates.push(candidate);
                }
            }
            components.push(FingerprintComponent {
                role: ComponentRole::DataTrack,
                ordinal: index as u32,
                // A file hashed whole also satisfies a `track_file` record.
                hash_scope: "full_file".to_string(),
                size: hashed.raw_size.unwrap_or(0),
                crc32: hashed.checksums.get("crc32").cloned(),
                md5: hashed.checksums.get("md5").cloned(),
                sha1: hashed.checksums.get("sha1").cloned(),
                sha256: None,
                filename: Some(track.display().to_string()),
            });
        }
        Ok((ArtifactFingerprint { components }, candidates))
    }

    /// Identifies a disc from all its track files at once, each hashed whole. A track that cannot
    /// be hashed fails with the report `checksum` gives.
    #[cfg(not(target_arch = "wasm32"))]
    pub(super) fn identify_disc_tracks(
        &self,
        tracks: &[PathBuf],
        packs: &IdentifyPackSources,
        threads: ThreadBudget,
    ) -> std::result::Result<DiscTitles, Box<OperationReport>> {
        let (fingerprint, mut candidates) = self.fingerprint_disc_tracks(tracks, threads)?;
        let failed = |error| Box::new(identify_failed_error(error, None));
        if let Some(entry) = &packs.override_entry {
            candidates = vec![PlatformCandidate {
                platform: entry.canonical_platform.clone(),
                confidence: DetectionConfidence::Certain,
                evidence: DetectionEvidence::UserOverride,
            }];
        }
        let (selected, missing_platforms) = packs.select(&candidates).map_err(failed)?;
        let mut merged = MergedMatches::default();
        for selected_pack in &selected {
            let IdentifyPackFile::V1(pack) = &selected_pack.pack.file;
            let outcome =
                match_fingerprint(&selected_pack.pack.name, pack, &fingerprint).map_err(failed)?;
            merged.merge_artifact_outcome(
                &selected_pack.pack,
                selected_pack.entry.as_ref(),
                "disc-tracks",
                outcome,
            );
        }
        // Partial matches mix titles that list fewer tracks than the disc has with titles that
        // list a track the disc lacks. Only the second kind casts doubt on the dump.
        // A disc sheet is not compared: its text changes with the names of the tracks.
        let (complete, incomplete): (Vec<_>, Vec<_>) =
            merged.matches.into_iter().partition(|found| {
                found
                    .expected_components
                    .iter()
                    .filter(|expected| !expected.is_disc_sheet())
                    .all(|expected| {
                        fingerprint.components.iter().any(|track| {
                            track.crc32 == expected.crc32
                                && (expected.size == 0 || expected.size == track.size)
                        })
                    })
            });
        debug!(
            tracks = tracks.len(),
            complete = complete.len(),
            incomplete = incomplete.len(),
            "identified disc tracks"
        );
        Ok(DiscTitles {
            hint: (complete.is_empty() && incomplete.is_empty())
                .then(|| missing_platforms.first())
                .flatten()
                .map(|platform| missing_identify_pack_hint(platform)),
            incomplete: if complete.is_empty() {
                incomplete
            } else {
                Vec::new()
            },
            complete,
        })
    }

    /// The algorithm a bare hex digest belongs to, inferred from its length.
    fn hash_algorithm(hash: &str) -> Option<&'static str> {
        if !hash.bytes().all(|byte| byte.is_ascii_hexdigit()) {
            return None;
        }
        match hash.len() {
            8 => Some("crc32"),
            32 => Some("md5"),
            40 => Some("sha1"),
            64 => Some("sha256"),
            _ => None,
        }
    }

    /// Identify from checks alone - the checksums and optional size a weave
    /// rom entry or a patch's source requirement carries, with no file to hash.
    fn run_identify_hash(
        &self,
        hashes: &[String],
        size: Option<u64>,
        databases: &IdentifyDatabaseSet,
    ) -> AppRunOutcome {
        let hash_failed = |message: &str| {
            OperationReport::failed(
                OperationFamily::Command,
                Some("identify".to_string()),
                "identify",
                message.to_string(),
                None,
            )
            .with_error_code(rom_weaver_core::ERROR_CODE_INVALID_ARGUMENTS)
        };
        let hash_failed_error = |error: RomWeaverError| {
            OperationReport::failed_with_error(
                OperationFamily::Command,
                Some("identify".to_string()),
                "identify",
                error,
                None,
            )
        };
        let mut checksums: BTreeMap<String, String> = BTreeMap::new();
        for raw in hashes {
            let hash = raw.trim().to_ascii_lowercase();
            let Some(algorithm) = Self::hash_algorithm(&hash) else {
                return self.finish(
                    "identify",
                    hash_failed(
                        "--hash must be hex: 8 chars for crc32, 32 for md5, 40 for sha1, or 64 \
                         for sha256",
                    ),
                );
            };
            if let Some(existing) = checksums.get(algorithm)
                && existing != &hash
            {
                return self.finish(
                    "identify",
                    hash_failed(&format!(
                        "two different {algorithm} values were given to --hash: {existing} and {hash}"
                    )),
                );
            }
            checksums.insert(algorithm.to_string(), hash);
        }
        if checksums.is_empty() {
            return self.finish("identify", hash_failed("identify needs --hash <HEX>"));
        }
        let checksum_variants = vec![json!({
            "id": "manual",
            "label": "Manual",
            "checksums": checksums,
        })];
        let lookup = match databases.resolve_variants(&checksum_variants, size) {
            Ok(lookup) => lookup,
            Err(error) => {
                return self.finish("identify", hash_failed_error(error));
            }
        };
        // With no pack at all nothing was searched, which is not a miss.
        let searched = !databases.packs.is_empty();
        let label = match lookup.status {
            IdentifyStatus::Matched => format!("identified {}", lookup.matches[0].name),
            IdentifyStatus::Ambiguous => format!("found {} possible titles", lookup.matches.len()),
            IdentifyStatus::Unknown if searched => {
                "no title matched the supplied database".to_string()
            }
            IdentifyStatus::Unknown => NO_IDENTIFY_DATABASE_LABEL.to_string(),
        };
        // Without a file there are no input components; the record's own
        // components are what the caller came for, so an unambiguous match
        // reports them here as well as on the match.
        let components = match (lookup.status, lookup.matches.first()) {
            (IdentifyStatus::Matched, Some(matched)) => matched.expected_components.clone(),
            _ => Vec::new(),
        };
        let input = checksums
            .values()
            .next()
            .cloned()
            .expect("checksums is non-empty");
        let result = IdentifyResult {
            status: lookup.status,
            input,
            detected_platform: None,
            ra_hash: None,
            checksums,
            checksum_variants,
            matches: lookup.matches,
            quality: None,
            platform_candidates: Vec::new(),
            media: None,
            components,
            database: None,
            evidence: None,
            condition: (!searched).then(|| "database_required".to_string()),
            hint: (!searched).then(|| NO_IDENTIFY_DATABASE_HINT.to_string()),
        };
        let mut report = OperationReport::succeeded(
            OperationFamily::Command,
            Some("identify".to_string()),
            "identify",
            label,
            Some(100.0),
            None,
        );
        report.details = Some(
            CommandResultDetails {
                identify: Some(result),
                ..CommandResultDetails::default()
            }
            .into_value(),
        );
        self.finish("identify", report)
    }

    /// Report a name search, turning any validation failure into the standard
    /// failed identify report.
    fn finish_identify_by_name(&self, query: &str, args: &IdentifyCommand) -> AppRunOutcome {
        match self.identify_by_name(query, args) {
            Ok(report) => self.finish("identify", report),
            Err(error) => self.finish(
                "identify",
                OperationReport::failed_with_error(
                    OperationFamily::Command,
                    Some("identify".to_string()),
                    "identify",
                    error,
                    None,
                ),
            ),
        }
    }

    /// Search the selected packs by game name. The packs MUST be chosen
    /// explicitly: an unscoped search would load every installed pack.
    fn identify_by_name(&self, query: &str, args: &IdentifyCommand) -> Result<OperationReport> {
        if args.input.is_some() || !args.hash.is_empty() {
            return Err(RomWeaverError::usage(
                "--name searches the database by title, so it cannot be combined with --input or \
                 --hash",
            ));
        }
        if let Some(path) = &args.title_index {
            if !args.database.is_empty() || args.system.is_some() || args.size.is_some() {
                return Err(RomWeaverError::usage(
                    "--title-index cannot be combined with --database, --system, or --size",
                ));
            }
            return super::identify_title_search::search_title_index(path, query, args.limit);
        }
        if args.database.is_empty() && args.system.is_none() {
            return Err(RomWeaverError::usage(
                "--name needs an explicit pack selection: pass --system <SYSTEM> or --database \
                 <PACK>",
            ));
        }
        // A zero limit would report `unknown` for a query that does match, so
        // the report would deny a title the database holds.
        if args.limit == Some(0) {
            return Err(RomWeaverError::usage("--limit must be at least 1"));
        }
        let selected = Self::packs_for_name_search(args)?;
        let parsed = NameQuery::new(query)?;
        let games: Vec<&[rom_weaver_checksum::identify_pack_types::PackGame]> = selected
            .iter()
            .map(|selected| {
                let IdentifyPackFile::V1(pack) = &selected.pack.file;
                pack.games()
            })
            .collect();
        let limit = args.limit.unwrap_or(DEFAULT_NAME_SEARCH_LIMIT) as usize;
        trace!(
            query,
            packs = games.len(),
            candidates = games.iter().map(|games| games.len()).sum::<usize>(),
            limit,
            "starting identify name search"
        );
        let mut hits = search_packs(&parsed, &games);
        hits.truncate(limit);
        let mut matches: Vec<IdentifyTitleMatch> = hits
            .iter()
            .map(|hit| {
                name_search_title_match(&selected[hit.pack].pack.name, &games[hit.pack][hit.game])
            })
            .collect();
        HackLinkSource::new(args.hack_links.clone(), args.database_dir.clone())
            .annotate(&mut matches);
        let status = if matches.is_empty() {
            IdentifyStatus::Unknown
        } else {
            IdentifyStatus::Matched
        };
        let label = match status {
            IdentifyStatus::Unknown => format!("no title name matched `{query}`"),
            _ => format!("found {} titles matching `{query}`", matches.len()),
        };
        let result = IdentifyResult {
            status,
            input: query.to_string(),
            detected_platform: None,
            ra_hash: None,
            checksums: BTreeMap::new(),
            checksum_variants: Vec::new(),
            matches,
            quality: None,
            platform_candidates: Vec::new(),
            media: None,
            components: Vec::new(),
            database: None,
            evidence: None,
            condition: None,
            hint: None,
        };
        let mut report = OperationReport::succeeded(
            OperationFamily::Command,
            Some("identify".to_string()),
            "identify",
            label,
            Some(100.0),
            None,
        );
        report.details = Some(
            CommandResultDetails {
                identify: Some(result),
                ..CommandResultDetails::default()
            }
            .into_value(),
        );
        Ok(report)
    }

    /// The packs a name search reads: the explicit `--database` packs, else the
    /// one pack `--system` routes to.
    fn packs_for_name_search(args: &IdentifyCommand) -> Result<Vec<SelectedPack>> {
        if !args.database.is_empty() {
            return Self::load_explicit_packs(&args.database);
        }
        let system = args.system.as_deref().expect("--system is present");
        #[cfg(target_arch = "wasm32")]
        {
            let _ = system;
            Err(RomWeaverError::Validation(
                "the browser identify command requires a staged --database pack".to_string(),
            ))
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let provider = IdentifyPackProvider::new(args.database_dir.clone())?;
            let entry = provider
                .resolve_entry(system)
                .or_else(|| IdentifyCatalog::builtin().resolve_platform(system).cloned())
                .ok_or_else(|| {
                    RomWeaverError::usage(format!(
                        "unknown system `{system}`: it is not in the identify catalog. Run \
                         `rom-weaver database list` to see the known platform names and \
                         aliases"
                    ))
                })?;
            let pack = provider.pack_for_slug(&entry.pack_slug)?.ok_or_else(|| {
                RomWeaverError::Validation(missing_identify_pack_hint(&entry.canonical_platform))
            })?;
            Ok(vec![SelectedPack {
                pack,
                entry: Some(entry),
            }])
        }
    }

    /// Parse the packs named by `--database`. Any parse failure fails the
    /// command with the pack path in the message.
    fn load_explicit_packs(databases: &[PathBuf]) -> Result<Vec<SelectedPack>> {
        let mut selected = Vec::with_capacity(databases.len());
        for database in databases {
            trace!(database = %database.display(), "loading ROM identify pack");
            let bytes = read_pack_bytes(database)?;
            let file = IdentifyPackFile::parse(&bytes).map_err(|error| {
                RomWeaverError::Validation(format!(
                    "invalid ROM identify pack `{}`: {error}",
                    database.display()
                ))
            })?;
            let name = database
                .file_name()
                .map(|name| name.to_string_lossy().into_owned())
                .unwrap_or_else(|| database.to_string_lossy().into_owned());
            selected.push(SelectedPack {
                pack: Rc::new(LoadedPack { name, file }),
                entry: None,
            });
        }
        Ok(selected)
    }

    /// Route platform candidates through the catalog. Returns the loadable
    /// packs plus the platforms whose pack is not installed. With no
    /// candidates the builtin packs are searched; `exhaustive` searches every
    /// available pack instead.
    fn select_catalog_packs(
        provider: &IdentifyPackProvider,
        candidates: &[PlatformCandidate],
        exhaustive: bool,
    ) -> Result<(Vec<SelectedPack>, Vec<String>)> {
        if exhaustive {
            trace!("exhaustive database search requested");
            let packs = provider
                .all_packs()?
                .into_iter()
                .map(|pack| SelectedPack { pack, entry: None })
                .collect();
            return Ok((packs, Vec::new()));
        }
        let mut selected: Vec<SelectedPack> = Vec::new();
        let mut missing = Vec::new();
        for candidate in candidates {
            match provider.resolve_entry(&candidate.platform) {
                Some(entry) => match provider.pack_for_slug(&entry.pack_slug)? {
                    Some(pack) => {
                        if !selected
                            .iter()
                            .any(|existing| Rc::ptr_eq(&existing.pack, &pack))
                        {
                            selected.push(SelectedPack {
                                pack,
                                entry: Some(entry),
                            });
                        }
                    }
                    None => missing.push(entry.canonical_platform.clone()),
                },
                None => {
                    trace!(
                        platform = %candidate.platform,
                        "platform candidate has no catalog entry"
                    );
                    missing.push(candidate.platform.clone());
                }
            }
        }
        if selected.is_empty() && candidates.is_empty() {
            // No detection signal at all: search every available catalog pack.
            for entry in provider.catalog_entries() {
                if let Some(pack) = provider.pack_for_slug(&entry.pack_slug)? {
                    selected.push(SelectedPack {
                        pack,
                        entry: Some(entry),
                    });
                }
            }
        }
        Ok((selected, missing))
    }

    /// Run the single-blob fingerprint match over the selected packs.
    fn resolve_against_selected(
        selected: &[SelectedPack],
        checksum_variants: &[Value],
        raw_size: Option<u64>,
        raw_checksums: &BTreeMap<String, String>,
    ) -> Result<ResolvedIdentify> {
        let mut merged = MergedMatches::default();

        for selected_pack in selected {
            let IdentifyPackFile::V1(pack) = &selected_pack.pack.file;
            let outcomes = match_variant_blobs(
                &selected_pack.pack.name,
                pack,
                checksum_variants,
                raw_size,
                raw_checksums,
            )?;
            if outcomes.is_empty() {
                trace!(
                    database = %selected_pack.pack.name,
                    "skipping RWFP1 pack: the raw payload size is unknown"
                );
                continue;
            }
            for (variant, outcome) in outcomes {
                merged.merge_artifact_outcome(
                    &selected_pack.pack,
                    selected_pack.entry.as_ref(),
                    &variant,
                    outcome,
                );
            }
        }
        let MergedMatches {
            seen: _,
            mut matches,
            quality,
            evidence,
            database,
        } = merged;
        matches.sort_by(|left, right| {
            (&left.platform, &left.name, &left.variant).cmp(&(
                &right.platform,
                &right.name,
                &right.variant,
            ))
        });
        Ok(ResolvedIdentify {
            matches,
            quality: quality.map(|quality| quality_label(quality).to_string()),
            evidence,
            database,
        })
    }
}

/// Combine matches and evidence across the packs queried by one identify run.
#[derive(Default)]
struct MergedMatches {
    seen: BTreeSet<(String, String)>,
    matches: Vec<IdentifyTitleMatch>,
    quality: Option<ArtifactMatchQuality>,
    evidence: Option<IdentifyEvidence>,
    database: Option<IdentifyDatabaseInfo>,
}

impl MergedMatches {
    fn merge_artifact_outcome(
        &mut self,
        pack: &LoadedPack,
        entry: Option<&IdentifyPlatformCatalogEntry>,
        variant: &str,
        outcome: ArtifactMatchOutcome,
    ) {
        if outcome.status == ArtifactMatchStatus::Unknown {
            return;
        }
        if let Some(outcome_quality) = outcome.quality {
            self.quality = Some(match self.quality {
                Some(existing) => existing.min(outcome_quality),
                None => outcome_quality,
            });
        }
        let mut added: Vec<(String, String)> = Vec::new();
        for game_match in outcome.matches {
            let key = (game_match.name.clone(), game_match.platform.clone());
            if !self.seen.insert(key.clone()) {
                if let Some(existing) = self
                    .matches
                    .iter_mut()
                    .find(|item| item.name == key.0 && item.platform == key.1)
                {
                    for item in game_match.provenance {
                        let item = IdentifyProvenance {
                            source: item.source,
                            source_name: item.source_name,
                            source_url: item.source_url,
                            source_commit: item.source_commit,
                            license: item.license,
                        };
                        if !existing.provenance.contains(&item) {
                            existing.provenance.push(item);
                        }
                    }
                    existing.provenance.sort();
                    for tag in game_match.dump_tags {
                        if !existing.dump_tags.contains(&tag) {
                            existing.dump_tags.push(tag);
                        }
                    }
                    existing.dump_tags.sort();
                    existing.legacy_variant &= game_match.legacy_variant;
                }
                continue;
            }
            added.push(key);
            if self.evidence.is_none() {
                let mut missing_components = game_match.evidence.missing.clone();
                missing_components.sort();
                let mut unexpected_components = game_match.evidence.unexpected.clone();
                unexpected_components.sort();
                self.evidence = Some(IdentifyEvidence {
                    required_components_matched: game_match.evidence.required_components_matched,
                    required_components_total: game_match.evidence.required_components_total,
                    layout_matched: game_match.evidence.layout_matched,
                    missing_components,
                    unexpected_components,
                });
            }
            self.matches
                .push(identify_title_match(pack.name.clone(), variant, game_match));
        }
        if self.database.is_none() && !added.is_empty() {
            let mut info = database_info_for(pack, entry);
            let IdentifyPackFile::V1(artifact) = &pack.file;
            info.upstream_sources = matched_upstream_sources(artifact.games(), &added);
            self.database = Some(info);
        }
    }
}

/// The merged outcome of searching the selected packs.
struct ResolvedIdentify {
    matches: Vec<IdentifyTitleMatch>,
    quality: Option<String>,
    evidence: Option<IdentifyEvidence>,
    database: Option<IdentifyDatabaseInfo>,
}

fn identify_failed(message: String, thread_execution: Option<ThreadExecution>) -> OperationReport {
    OperationReport::failed(
        OperationFamily::Command,
        Some("identify".to_string()),
        "identify",
        message,
        thread_execution,
    )
}

fn identify_failed_error(
    error: RomWeaverError,
    thread_execution: Option<ThreadExecution>,
) -> OperationReport {
    OperationReport::failed_with_error(
        OperationFamily::Command,
        Some("identify".to_string()),
        "identify",
        error,
        thread_execution,
    )
}

fn resolve_identify_system_override(
    provider: Option<&IdentifyPackProvider>,
    system: &Option<String>,
) -> std::result::Result<Option<IdentifyPlatformCatalogEntry>, Box<OperationReport>> {
    let Some(name) = system else {
        return Ok(None);
    };
    let resolved = provider
        .and_then(|provider| provider.resolve_entry(name))
        .or_else(|| IdentifyCatalog::builtin().resolve_platform(name).cloned());
    match resolved {
        Some(entry) => {
            trace!(
                system = name,
                platform = %entry.canonical_platform,
                "resolved --system override"
            );
            Ok(Some(entry))
        }
        None => Err(Box::new(
            identify_failed(
                format!(
                    "unknown system `{name}`: it is not in the identify catalog. \
                 Run `rom-weaver database list` to see the known \
                 platform names and aliases"
                ),
                None,
            )
            .with_error_code(rom_weaver_core::ERROR_CODE_INVALID_ARGUMENTS),
        )),
    }
}

/// The values identify reads from the checksum report of its input.
struct IdentifyHashedInput {
    checksums: BTreeMap<String, String>,
    checksum_variants: Vec<Value>,
    detected_platform: Option<String>,
    ra_hash: Option<String>,
    is_disc: bool,
    raw_size: Option<u64>,
}

impl IdentifyHashedInput {
    fn from_checksum_details(details: &Value) -> Self {
        let checksums = checksum_map(details.get("checksums"));
        let checksum_variants = details
            .get("checksum_variants")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_else(|| {
                vec![json!({
                    "id": "raw",
                    "label": "Raw",
                    "checksums": checksums,
                })]
            });
        let detected_platform = details
            .get("platform")
            .and_then(Value::as_str)
            .map(str::to_string);
        let ra_hash = details
            .get("ra_hash")
            .and_then(Value::as_str)
            .map(str::to_string);
        let is_disc = details.get("disc_format").is_some();
        let raw_size = details.get("size").and_then(Value::as_u64);
        Self {
            checksums,
            checksum_variants,
            detected_platform,
            ra_hash,
            is_disc,
            raw_size,
        }
    }
}

/// The packs searched for one identify run and the platform routing behind them.
struct IdentifyPackSelection {
    selected: Vec<SelectedPack>,
    missing_platforms: Vec<String>,
    override_entry: Option<IdentifyPlatformCatalogEntry>,
    platform_candidates: Vec<PlatformCandidate>,
}

/// The label and hint when no identify pack is available, so nothing was searched.
const NO_IDENTIFY_DATABASE_LABEL: &str = "no identify database is available";
const NO_IDENTIFY_DATABASE_HINT: &str = "no identify database is available, so nothing was \
     searched; run `rom-weaver setup` to install it, or pass `--database` with a pack file";

/// The one hint for a platform whose identify pack is not installed, shared by
/// the `--system` error and the `database_required` condition.
fn missing_identify_pack_hint(platform: &str) -> String {
    format!(
        "no identify pack is installed for {platform}; this install shipped no identify \
         database, so run `rom-weaver setup` to install it, or pass `--database-dir` with an \
         existing one"
    )
}

/// Explains an unknown result: a missing pack, or a pack whose media profile needs tracks.
fn identify_unknown_condition(
    missing_platforms: &[String],
    selected: &[SelectedPack],
    platform_routed: bool,
) -> (Option<String>, Option<String>) {
    if let Some(platform) = missing_platforms.first() {
        return (
            Some("database_required".to_string()),
            Some(missing_identify_pack_hint(platform)),
        );
    }
    // A routed platform is selected or listed as missing. So nothing to search
    // here means no database exists at all.
    if selected.is_empty() {
        return (
            Some("database_required".to_string()),
            Some(NO_IDENTIFY_DATABASE_HINT.to_string()),
        );
    }
    // Without a detected or requested platform every pack is searched, so a CD
    // pack in the set says nothing about this input.
    if !platform_routed {
        return (None, None);
    }
    if let Some(selected) = selected.iter().find(|selected| {
        let IdentifyPackFile::V1(pack) = &selected.pack.file;
        let profile = Some(pack.canonicalization_profile().to_string());
        profile.as_deref().is_some_and(profile_needs_tracks)
    }) {
        let IdentifyPackFile::V1(pack) = &selected.pack.file;
        let profile = pack.canonicalization_profile().to_string();
        return (
            Some("unsupported_media_profile".to_string()),
            Some(format!(
                "this system's pack ({profile}) stores CD dumps as per-track hashes, but \
                 the input was hashed as one payload; for a CD image, extract the disc's \
                 track files and identify the data track"
            )),
        );
    }
    (None, None)
}

/// The one-line label of an `identify` report.
fn identify_label(
    status: IdentifyStatus,
    matches: &[IdentifyTitleMatch],
    condition: Option<&str>,
    missing_platforms: &[String],
) -> String {
    match status {
        IdentifyStatus::Matched => format!("identified {}", matches[0].name),
        IdentifyStatus::Ambiguous => format!("found {} possible titles", matches.len()),
        IdentifyStatus::Unknown => match condition {
            Some("database_required") => match missing_platforms.first() {
                Some(platform) => format!("no identify pack installed for {platform}"),
                None => NO_IDENTIFY_DATABASE_LABEL.to_string(),
            },
            Some("unsupported_media_profile") => {
                "this input's media profile is not supported yet".to_string()
            }
            _ => "no title matched the supplied database".to_string(),
        },
    }
}

fn identify_input_report(
    input: &Path,
    hashed: IdentifyHashedInput,
    selection: IdentifyPackSelection,
    resolved: ResolvedIdentify,
    thread_execution: Option<ThreadExecution>,
) -> OperationReport {
    let IdentifyHashedInput {
        checksums,
        checksum_variants,
        detected_platform,
        ra_hash,
        is_disc,
        raw_size,
    } = hashed;
    let IdentifyPackSelection {
        selected,
        missing_platforms,
        override_entry,
        platform_candidates,
    } = selection;
    let ResolvedIdentify {
        matches,
        quality,
        evidence,
        database: database_info,
    } = resolved;

    let status = match matches.len() {
        0 => IdentifyStatus::Unknown,
        1 => IdentifyStatus::Matched,
        _ => IdentifyStatus::Ambiguous,
    };

    let (condition, hint) = if status == IdentifyStatus::Unknown {
        identify_unknown_condition(
            &missing_platforms,
            &selected,
            !platform_candidates.is_empty(),
        )
    } else {
        (None, None)
    };

    let label = identify_label(status, &matches, condition.as_deref(), &missing_platforms);

    let components = match raw_size {
        Some(size) => vec![IdentifyComponent {
            role: ComponentRole::PrimaryPayload,
            ordinal: 0,
            size,
            hash_scope: None,
            filename: None,
            crc32: checksums.get("crc32").cloned(),
            md5: checksums.get("md5").cloned(),
            sha1: checksums.get("sha1").cloned(),
            sha256: checksums.get("sha256").cloned(),
            track: None,
        }],
        None => Vec::new(),
    };
    let media = if is_disc {
        Some(IdentifyMedia {
            kind: MediaKind::OpticalDisc,
            container: None,
            sessions: None,
        })
    } else {
        None
    };
    let detected_platform = detected_platform.or_else(|| {
        override_entry
            .as_ref()
            .map(|entry| entry.canonical_platform.clone())
    });
    let mut warnings = Vec::new();
    let ra_hash = match ra_hash {
        None if detected_platform.is_none() && !is_disc => {
            ra_hash_from_matched_platform(input, raw_size, &matches).map(|(hash, platform)| {
                warnings.push(format!(
                    "ra_hash was computed for {platform} because the database matched it, not because the file carries a platform signature"
                ));
                hash
            })
        }
        other => other,
    };

    let result = IdentifyResult {
        status,
        input: input.to_string_lossy().into_owned(),
        detected_platform,
        checksums,
        ra_hash,
        checksum_variants,
        matches,
        quality,
        platform_candidates,
        media,
        components,
        database: database_info,
        evidence,
        condition,
        hint,
    };
    let mut report = OperationReport::succeeded(
        OperationFamily::Command,
        Some("identify".to_string()),
        "identify",
        label,
        Some(100.0),
        thread_execution,
    );
    report.details = Some(
        CommandResultDetails {
            identify: Some(result),
            ..CommandResultDetails::default()
        }
        .into_value(),
    );
    CliApp::append_report_warnings(&mut report, warnings);
    report
}

/// Hashes a headerless cartridge image for the one platform its database matches share.
/// Returns the hash and platform, or `None` when the matches disagree or have no rule.
/// Archive entries get `None`, because their payload (`payload_size`) is not the file on disk.
fn ra_hash_from_matched_platform(
    input: &Path,
    payload_size: Option<u64>,
    matches: &[IdentifyTitleMatch],
) -> Option<(String, String)> {
    let platform = matches.first()?.platform.as_str();
    if matches.iter().any(|found| found.platform != platform) {
        return None;
    }
    let on_disk_size = fs::metadata(input).ok().map(|metadata| metadata.len());
    if payload_size.is_none() || payload_size != on_disk_size {
        return None;
    }
    match rom_weaver_checksum::ra_hash_for(platform, None, input) {
        Ok(hash) => hash.map(|hash| (hash, platform.to_string())),
        Err(error) => {
            warn!(input = %input.display(), %error, "ra hash failed");
            None
        }
    }
}

fn checksum_map(value: Option<&Value>) -> BTreeMap<String, String> {
    value
        .and_then(Value::as_object)
        .map(|map| {
            map.iter()
                .filter_map(|(key, value)| {
                    value
                        .as_str()
                        .map(|value| (key.to_ascii_lowercase(), value.to_string()))
                })
                .collect()
        })
        .unwrap_or_default()
}

#[cfg(all(test, not(target_arch = "wasm32")))]
#[path = "../tests/unit/identify_command.rs"]
mod tests;
