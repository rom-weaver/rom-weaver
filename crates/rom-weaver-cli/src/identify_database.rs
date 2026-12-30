//! The installed identify database: the per-user pack directory, its platform
//! catalog, and lazy pack loading. It also covers the `database` subcommands
//! (list, status, path, remove, import-redump, install-all, install-group, install, update).

use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use rom_weaver_checksum::identify_catalog::{IdentifyCatalog, IdentifyPlatformCatalogEntry};
#[cfg(not(target_arch = "wasm32"))]
use rom_weaver_checksum::identify_catalog::{
    IdentifySource, import_platform_aliases as curated_aliases, normalize_platform_name,
    platform_aliases,
};
use rom_weaver_checksum::identify_pack::IdentifyPackFile;
#[cfg(not(target_arch = "wasm32"))]
use rom_weaver_checksum::identify_pack_types::{
    PackComponent, PackComponentRole, PackGame, UpstreamSource,
};

use super::*;

#[cfg(not(target_arch = "wasm32"))]
const CATALOG_FORMAT: &str = "rom-weaver-identify-catalog-v1";
#[cfg(not(target_arch = "wasm32"))]
/// One XML entry in a Redump DAT ZIP: (archive index, entry name, size).
#[cfg(not(target_arch = "wasm32"))]
type DumpEntry = (usize, String, u64);

/// One dump JSON object larger than this is rejected as hostile.
#[cfg(not(target_arch = "wasm32"))]
const MAX_DUMP_ENTRY_BYTES: u64 = 256 * 1024 * 1024;

#[cfg(not(target_arch = "wasm32"))]
const REDUMP_SYSTEMS: &[(&str, &str)] = &[
    ("Acorn Archimedes", "arch"),
    ("Apple Macintosh", "mac"),
    ("Atari Jaguar CD Interactive Multimedia System", "ajcd"),
    ("Bandai Pippin", "pippin"),
    ("Bandai Playdia Quick Interactive System", "qis"),
    ("Commodore Amiga CD", "acd"),
    ("Commodore Amiga CD32", "cd32"),
    ("Commodore Amiga CDTV", "cdtv"),
    ("Fujitsu FM Towns series", "fmt"),
    ("funworld Photo Play", "fpp"),
    ("IBM PC compatible", "pc"),
    ("Incredible Technologies Eagle", "ite"),
    ("Konami e-Amusement", "kea"),
    ("Konami FireBeat", "kfb"),
    ("Konami System 573", "ks573"),
    ("Konami System GV", "ksgv"),
    ("Mattel Fisher-Price iXL", "ixl"),
    ("Mattel HyperScan", "hs"),
    ("Memorex Visual Information System", "vis"),
    ("Microsoft Xbox", "xbox"),
    ("Microsoft Xbox 360", "xbox360"),
    ("Namco - Sega - Nintendo Triforce", "trf"),
    ("Namco System 246", "ns246"),
    ("NEC PC Engine CD & TurboGrafx CD", "pce"),
    ("NEC PC-88 series", "pc-88"),
    ("NEC PC-98 series", "pc-98"),
    ("NEC PC-FX & PC-FXGA", "pc-fx"),
    ("Neo Geo CD", "ngcd"),
    ("Nintendo GameCube", "gc"),
    ("Nintendo Wii", "wii"),
    ("Palm OS", "palm"),
    ("Panasonic 3DO Interactive Multiplayer", "3do"),
    ("Philips CD-i", "cdi"),
    ("Photo CD", "photo-cd"),
    ("PlayStation GameShark Updates", "psxgs"),
    ("Pocket PC", "ppc"),
    ("Sega Chihiro", "chihiro"),
    ("Sega Dreamcast", "dc"),
    ("Sega Lindbergh", "lindbergh"),
    ("Sega Mega CD & Sega CD", "mcd"),
    ("Sega Naomi", "naomi"),
    ("Sega Naomi 2", "naomi2"),
    ("Sega Prologue 21 Multimedia Karaoke System", "sp21"),
    ("Sega RingEdge", "sre"),
    ("Sega RingEdge 2", "sre2"),
    ("Sega Saturn", "ss"),
    ("Sharp X68000", "x68k"),
    ("Sony PlayStation", "psx"),
    ("Sony PlayStation 2", "ps2"),
    ("Sony PlayStation 3", "ps3"),
    ("Sony PlayStation Portable", "psp"),
    ("TAB-Austria Quizard", "quizard"),
    ("Tomy Kiss-Site", "ksite"),
    ("VM Labs NUON", "nuon"),
    ("VTech V.Flash & V.Smile Pro", "vflash"),
    (
        "ZAPiT Games Game Wave Family Entertainment System",
        "gamewave",
    ),
];

/// A parsed identify pack and its display name.
pub(super) struct LoadedPack {
    pub(super) name: String,
    pub(super) file: IdentifyPackFile,
}

/// The identify database directory: env override, then the platform data dir.
#[cfg(not(target_arch = "wasm32"))]
pub(super) fn default_database_dir() -> Result<PathBuf> {
    if let Some(dir) = crate::env_paths::env_dir("ROM_WEAVER_DATA_DIR") {
        return Ok(dir.join("identify"));
    }
    let base = if cfg!(target_os = "windows") {
        crate::env_paths::env_dir("APPDATA")
    } else if cfg!(target_os = "macos") {
        crate::env_paths::env_dir("HOME").map(|home| home.join("Library/Application Support"))
    } else {
        crate::env_paths::xdg_data_home()
            .or_else(|| crate::env_paths::env_dir("HOME").map(|home| home.join(".local/share")))
    };
    let base = base.ok_or_else(|| {
        RomWeaverError::Validation(
            "cannot resolve the identify database directory: no home directory; pass --database-dir"
                .to_string(),
        )
    })?;
    Ok(base.join("rom-weaver").join("identify"))
}

/// Convert a platform name to its stable pack file slug.
pub(super) fn slugify_platform(platform: &str) -> String {
    let mut out = String::with_capacity(platform.len());
    let mut pending_dash = false;
    for ch in platform.chars() {
        if ch.is_ascii_alphanumeric() {
            if pending_dash && !out.is_empty() {
                out.push('-');
            }
            pending_dash = false;
            out.push(ch.to_ascii_lowercase());
        } else {
            pending_dash = true;
        }
    }
    out
}

/// Select the canonical byte profile for known platform names.
#[cfg(not(target_arch = "wasm32"))]
fn media_profile_for(platform: &str) -> &'static str {
    match platform {
        "NEC PC-Engine CD & TurboGrafx-16 CD"
        | "Neo Geo CD"
        | "Sega Mega CD _ Sega CD"
        | "Sega Saturn"
        | "Sony PlayStation"
        | "Sony PlayStation 2" => "redump-cd-track-v1",
        "Nintendo 3DS" | "Nintendo New 3DS" => "3ds-decoded-card-v1",
        "Nintendo GameCube" => "gamecube-decoded-iso-v1",
        "Nintendo Wii" => "wii-decoded-iso-v1",
        "Playstation minis" | "Sony Playstation Portable" => "psp-decoded-iso-v1",
        "Sega Dreamcast" => "redump-gdrom-track-v1",
        _ if redump_endpoint(platform).is_some() => "redump-cd-track-v1",
        _ => "nointro-single-image-v1",
    }
}

/// Provider over one command invocation's identify databases: the builtin
/// OpenGood packs, plus a database directory of installed packs with an
/// optional `catalog.json`. Packs parse once, lazily, cached by slug.
pub(super) struct IdentifyPackProvider {
    database_dir: PathBuf,
    dir_catalog: Option<IdentifyCatalog>,
    data_catalog: Option<IdentifyCatalog>,
    /// The compiled-in data tree; tests point it at a directory.
    #[cfg(not(target_arch = "wasm32"))]
    builtin_root: Option<PathBuf>,
    cache: RefCell<HashMap<String, Rc<LoadedPack>>>,
}

#[cfg(not(target_arch = "wasm32"))]
fn read_catalog(path: Option<PathBuf>) -> Result<Option<IdentifyCatalog>> {
    let Some(path) = path.filter(|path| crate::builtin_data::is_file(path)) else {
        return Ok(None);
    };
    let bytes = crate::builtin_data::read(&path).map_err(|error| {
        RomWeaverError::Validation(format!(
            "failed to read identify catalog `{}`: {error}",
            path.display()
        ))
    })?;
    Ok(Some(IdentifyCatalog::parse(&bytes)?))
}

impl IdentifyPackProvider {
    #[cfg(not(target_arch = "wasm32"))]
    pub(super) fn new(database_dir: Option<PathBuf>) -> Result<Self> {
        let database_dir = match database_dir {
            Some(dir) => dir,
            None => default_database_dir()?,
        };
        let dir_catalog = read_catalog(Some(database_dir.join("catalog.json")))?;
        let data_catalog = read_catalog(super::identify_builtin::catalog_path(&database_dir))?;
        trace!(
            database_dir = %database_dir.display(),
            has_catalog = dir_catalog.is_some(),
            has_data_catalog = data_catalog.is_some(),
            "identify pack provider initialized"
        );
        Ok(Self {
            database_dir,
            dir_catalog,
            data_catalog,
            builtin_root: crate::builtin_data::root(),
            cache: RefCell::new(HashMap::new()),
        })
    }

    #[cfg(not(target_arch = "wasm32"))]
    pub(super) fn database_dir(&self) -> &Path {
        &self.database_dir
    }

    /// Resolve through the user, packaged, then built-in catalogs.
    pub(super) fn resolve_entry(&self, name: &str) -> Option<IdentifyPlatformCatalogEntry> {
        for catalog in [self.dir_catalog.as_ref(), self.data_catalog.as_ref()]
            .into_iter()
            .flatten()
        {
            if let Some(entry) = catalog.resolve_platform(name) {
                return Some(entry.clone());
            }
        }
        IdentifyCatalog::builtin().resolve_platform(name).cloned()
    }

    /// Every catalog entry: the database dir's entries, then the packaged
    /// catalog's, then the builtin ones neither already covers, sorted by
    /// canonical platform. The three catalogs spell the same platform
    /// differently ("Nintendo - Nintendo Entertainment System" against
    /// "Nintendo Entertainment System"), so a name that already resolves in an
    /// earlier catalog is dropped instead of listed twice.
    pub(super) fn catalog_entries(&self) -> Vec<IdentifyPlatformCatalogEntry> {
        let mut entries: Vec<IdentifyPlatformCatalogEntry> = self
            .dir_catalog
            .as_ref()
            .map(|catalog| catalog.entries().to_vec())
            .unwrap_or_default();
        let listed = |catalogs: &[Option<&IdentifyCatalog>],
                      entry: &IdentifyPlatformCatalogEntry| {
            catalogs.iter().flatten().any(|catalog| {
                std::iter::once(&entry.canonical_platform)
                    .chain(entry.aliases.iter())
                    .any(|name| catalog.resolve_platform(name).is_some())
            })
        };
        for extra in self
            .data_catalog
            .as_ref()
            .map(IdentifyCatalog::entries)
            .unwrap_or_default()
        {
            if !listed(&[self.dir_catalog.as_ref()], extra) {
                entries.push(extra.clone());
            }
        }
        for extra in IdentifyCatalog::builtin().entries() {
            if !listed(
                &[self.dir_catalog.as_ref(), self.data_catalog.as_ref()],
                extra,
            ) {
                entries.push(extra.clone());
            }
        }
        entries.sort_by(|a, b| a.canonical_platform.cmp(&b.canonical_platform));
        entries
    }

    /// Whether the slug's pack is available (installed in the dir, or builtin).
    #[cfg(not(target_arch = "wasm32"))]
    pub(super) fn pack_installed(&self, slug: &str) -> bool {
        self.database_dir.join(format!("{slug}.pack")).is_file()
            || super::identify_builtin::pack_path(&self.database_dir, slug).is_some()
    }

    /// Load one slug's pack, cached. `Ok(None)` when no such pack exists; a
    /// present pack that fails to parse is an error naming the pack path.
    pub(super) fn pack_for_slug(&self, slug: &str) -> Result<Option<Rc<LoadedPack>>> {
        if let Some(cached) = self.cache.borrow().get(slug) {
            trace!(slug, "identify pack cache hit");
            return Ok(Some(Rc::clone(cached)));
        }
        let path = self.database_dir.join(format!("{slug}.pack"));
        #[cfg(not(target_arch = "wasm32"))]
        let preferred = super::identify_builtin::newer_builtin(
            &self.database_dir,
            self.builtin_root.as_deref(),
            slug,
        );
        #[cfg(target_arch = "wasm32")]
        let preferred: Option<PathBuf> = None;
        let (name, bytes) = if preferred.is_none() && path.is_file() {
            trace!(slug, path = %path.display(), "identify pack cache miss; loading from database dir");
            let bytes = fs::read(&path).map_err(|error| {
                RomWeaverError::Validation(format!(
                    "failed to read ROM identify pack `{}`: {error}",
                    path.display()
                ))
            })?;
            // The dir catalog records each pack's sha256 at import time; a pack
            // that no longer matches it MUST fail loading, not parse silently.
            #[cfg(not(target_arch = "wasm32"))]
            if let Some(catalog) = &self.dir_catalog
                && let Some(expected) = catalog
                    .entries()
                    .iter()
                    .find(|entry| entry.pack_slug == slug)
                    .and_then(|entry| entry.pack_sha256.as_deref())
            {
                let actual = super::identify_builtin::sha256(&bytes);
                if actual != expected {
                    return Err(RomWeaverError::Validation(format!(
                        "ROM identify pack `{}` does not match its catalog sha256 \
                         (expected {expected}, found {actual}); re-import or remove it",
                        path.display()
                    )));
                }
            }
            (format!("{slug}.pack"), bytes)
        } else if let Some(packaged) =
            preferred.or_else(|| super::identify_builtin::pack_path(&self.database_dir, slug))
        {
            trace!(slug, path = %packaged.display(), "identify pack cache miss; decompressing packaged pack");
            (
                format!("{slug}.pack"),
                super::identify_builtin::decompress(&packaged)?,
            )
        } else {
            trace!(slug, "identify pack not installed");
            return Ok(None);
        };
        let file = IdentifyPackFile::parse(&bytes).map_err(|error| {
            RomWeaverError::Validation(format!("invalid ROM identify pack `{name}`: {error}"))
        })?;
        let pack = Rc::new(LoadedPack { name, file });
        self.cache
            .borrow_mut()
            .insert(slug.to_string(), Rc::clone(&pack));
        Ok(Some(pack))
    }

    /// Load one slug's pack and hand it over without keeping it cached, for a
    /// caller that assembles a pack set of its own.
    #[cfg(not(target_arch = "wasm32"))]
    pub(super) fn take_pack_for_slug(&self, slug: &str) -> Result<Option<LoadedPack>> {
        let Some(pack) = self.pack_for_slug(slug)? else {
            return Ok(None);
        };
        self.cache.borrow_mut().remove(slug);
        Rc::try_unwrap(pack).map(Some).map_err(|_| {
            RomWeaverError::Validation(format!(
                "ROM identify pack `{slug}` is still in use and cannot be handed over"
            ))
        })
    }

    /// Every available pack: each installed `*.pack` in the database dir plus
    /// every builtin pack whose slug the dir does not shadow. Sorted by name.
    pub(super) fn all_packs(&self) -> Result<Vec<Rc<LoadedPack>>> {
        let mut slugs: Vec<String> = Vec::new();
        if self.database_dir.is_dir() {
            for entry in fs::read_dir(&self.database_dir).map_err(|error| {
                RomWeaverError::Validation(format!(
                    "failed to read identify database dir `{}`: {error}",
                    self.database_dir.display()
                ))
            })? {
                let entry = entry.map_err(|error| {
                    RomWeaverError::Validation(format!(
                        "failed to read identify database dir `{}`: {error}",
                        self.database_dir.display()
                    ))
                })?;
                let name = entry.file_name().to_string_lossy().into_owned();
                if let Some(slug) = name.strip_suffix(".pack") {
                    slugs.push(slug.to_string());
                }
            }
        }
        for slug in super::identify_builtin::pack_slugs(&self.database_dir)? {
            if !slugs.iter().any(|existing| existing == &slug) {
                slugs.push(slug);
            }
        }
        slugs.sort();
        let mut packs = Vec::with_capacity(slugs.len());
        for slug in slugs {
            if let Some(pack) = self.pack_for_slug(&slug)? {
                packs.push(pack);
            }
        }
        Ok(packs)
    }
}

/// Mark components byte-identical across more than one game (same size plus
/// the same md5 or the same sha1) as non-discriminating.
#[cfg(not(target_arch = "wasm32"))]
fn mark_shared_components(games: &mut [PackGame]) -> usize {
    let mut owners: HashMap<String, isize> = HashMap::new();
    let keys_of = |component: &PackComponent| -> Vec<String> {
        let mut keys = Vec::new();
        if let Some(md5) = &component.md5 {
            keys.push(format!("{}|m|{md5}", component.size));
        }
        if let Some(sha1) = &component.sha1 {
            keys.push(format!("{}|s|{sha1}", component.size));
        }
        keys
    };
    for (game_index, game) in games.iter().enumerate() {
        for component in &game.components {
            for key in keys_of(component) {
                match owners.get(&key) {
                    None => {
                        owners.insert(key, game_index as isize);
                    }
                    Some(&owner) if owner != game_index as isize => {
                        owners.insert(key, -1);
                    }
                    Some(_) => {}
                }
            }
        }
    }
    let mut shared = 0usize;
    for game in games.iter_mut() {
        for component in game.components.iter_mut() {
            component.discriminating = !keys_of(component)
                .iter()
                .any(|key| owners.get(key) == Some(&-1));
            if !component.discriminating {
                shared += 1;
            }
        }
    }
    shared
}

// ---------------------------------------------------------------------------
// Redump DAT parsing
// ---------------------------------------------------------------------------

#[cfg(not(target_arch = "wasm32"))]
#[derive(Debug, serde::Deserialize)]
struct RedumpDatafile {
    header: RedumpHeader,
    #[serde(default, rename = "game", alias = "machine")]
    games: Vec<RedumpGame>,
}

#[cfg(not(target_arch = "wasm32"))]
#[derive(Debug, serde::Deserialize)]
struct RedumpHeader {
    name: String,
}

#[cfg(not(target_arch = "wasm32"))]
#[derive(Debug, serde::Deserialize)]
struct RedumpGame {
    #[serde(rename = "@name")]
    name: String,
    #[serde(default, rename = "rom")]
    roms: Vec<RedumpRom>,
}

#[cfg(not(target_arch = "wasm32"))]
#[derive(Debug, serde::Deserialize)]
struct RedumpRom {
    #[serde(rename = "@name")]
    name: Option<String>,
    #[serde(rename = "@size")]
    size: u64,
    #[serde(rename = "@crc")]
    crc32: Option<String>,
    #[serde(rename = "@md5")]
    md5: Option<String>,
    #[serde(rename = "@sha1")]
    sha1: Option<String>,
}

#[cfg(not(target_arch = "wasm32"))]
fn normalize_hash(value: Option<String>, expected_len: usize) -> Option<String> {
    let value = value?.trim().to_ascii_lowercase();
    (value.len() == expected_len && value.bytes().all(|byte| byte.is_ascii_hexdigit()))
        .then_some(value)
}

#[cfg(not(target_arch = "wasm32"))]
fn redump_game_record(game: RedumpGame, platform: &str) -> Option<PackGame> {
    if game.name.trim().is_empty() || game.roms.is_empty() {
        return None;
    }
    let components = game
        .roms
        .into_iter()
        .enumerate()
        .map(|(ordinal, rom)| PackComponent {
            role: PackComponentRole::PrimaryPayload,
            ordinal: ordinal as u32,
            hash_scope: "full_file".to_string(),
            filename: rom.name.filter(|name| !name.trim().is_empty()),
            size: rom.size,
            crc32: normalize_hash(rom.crc32, 8),
            md5: normalize_hash(rom.md5, 32),
            sha1: normalize_hash(rom.sha1, 40),
            sha256: None,
            required: true,
            discriminating: true,
            track: Some((ordinal + 1) as u32),
            session: None,
        })
        .collect();
    Some(PackGame {
        name: game.name,
        platform: platform.to_string(),
        source: IdentifySource::Redump,
        upstream_source: UpstreamSource::Redump,
        provenance: Vec::new(),
        legacy_variant: false,
        dump_tags: Vec::new(),
        alternate_names: Vec::new(),
        game_id: None,
        region: None,
        language: None,
        disc_number: None,
        revision: None,
        parent: None,
        components,
    })
}

#[cfg(not(target_arch = "wasm32"))]
fn canonical_redump_platform(name: &str) -> Option<&'static str> {
    let normalized = normalize_platform_name(name);
    REDUMP_SYSTEMS
        .iter()
        .find(|(canonical, _)| {
            normalize_platform_name(canonical) == normalized
                || platform_aliases(canonical)
                    .iter()
                    .any(|alias| normalize_platform_name(alias) == normalized)
        })
        .map(|(canonical, _)| *canonical)
}

#[cfg(not(target_arch = "wasm32"))]
fn redump_endpoint(platform: &str) -> Option<&'static str> {
    REDUMP_SYSTEMS
        .iter()
        .find(|(canonical, _)| *canonical == platform)
        .map(|(_, endpoint)| *endpoint)
}

#[cfg(not(target_arch = "wasm32"))]
fn download_redump_dat(platform: &str, database_dir: &Path) -> Result<PathBuf> {
    let endpoint = redump_endpoint(platform).ok_or_else(|| {
        RomWeaverError::Validation(format!("Redump has no DAT download for `{platform}`"))
    })?;
    fs::create_dir_all(database_dir)?;
    let url = format!("http://redump.org/datfile/{endpoint}/");
    trace!(platform, url, "downloading Redump DAT");
    let bytes = crate::download::download_bytes(
        &url,
        MAX_DUMP_ENTRY_BYTES * 2,
        &process_cancellation_token(),
        |reason| {
            RomWeaverError::Validation(format!(
                "Redump DAT download failed for `{platform}`: {reason}"
            ))
        },
    )?;
    let path = database_dir.join(format!(".{endpoint}-redump-dat.zip"));
    super::path_access::write_atomic(&path, &bytes)?;
    Ok(path)
}

/// The RWFP1 reader rejects a whole pack when any record exceeds its caps, so
/// the writer MUST drop an oversized record instead of emitting an unreadable pack.
#[cfg(not(target_arch = "wasm32"))]
fn game_within_pack_caps(game: &PackGame) -> bool {
    const MAX_STRING_BYTES: usize = 4096;
    const MAX_COMPONENTS_PER_GAME: usize = 10_000;
    let string_ok = |value: Option<&str>| value.is_none_or(|value| value.len() <= MAX_STRING_BYTES);
    game.name.len() <= MAX_STRING_BYTES
        && game.platform.len() <= MAX_STRING_BYTES
        && string_ok(game.game_id.as_deref())
        && string_ok(game.region.as_deref())
        && string_ok(game.language.as_deref())
        && game.components.len() <= MAX_COMPONENTS_PER_GAME
        && game
            .components
            .iter()
            .all(|component| string_ok(component.filename.as_deref()))
}

#[cfg(not(target_arch = "wasm32"))]
struct ImportedSystem {
    platform: String,
    slug: String,
    file: String,
    sha256: String,
    games: usize,
    components: usize,
    routed_keys: usize,
    shared_components: usize,
}

/// Build one platform's RWFP1 pack bytes from its unsorted game records.
#[cfg(not(target_arch = "wasm32"))]
fn build_pack_v1(
    platform: &str,
    mut games: Vec<PackGame>,
    provenance: &Value,
) -> Result<(Vec<u8>, usize, usize, usize, usize)> {
    let shared_components = mark_shared_components(&mut games);
    let component_count: usize = games.iter().map(|game| game.components.len()).sum();
    let routed_keys = games
        .iter()
        .flat_map(|game| &game.components)
        .filter(|component| {
            component.discriminating && component.size > 0 && component.crc32.is_some()
        })
        .map(|component| {
            (
                component.size,
                component.hash_scope.clone(),
                component.crc32.clone(),
                component.md5.clone(),
                component.sha1.clone(),
                component.sha256.clone(),
            )
        })
        .collect::<std::collections::BTreeSet<_>>()
        .len();
    let game_count = games.len();
    let pack = rom_weaver_checksum::identify_pack_v1::encode(
        platform,
        IdentifySource::Redump,
        media_profile_for(platform),
        provenance,
        games,
    )?;
    Ok((
        pack,
        game_count,
        component_count,
        routed_keys,
        shared_components,
    ))
}

/// Import each Redump XML DAT in a ZIP as one RWFP1 system pack.
#[cfg(not(target_arch = "wasm32"))]
fn import_redump_dat(
    dump: &Path,
    database_dir: &Path,
    only_platform: Option<&str>,
) -> Result<(Vec<ImportedSystem>, Vec<String>, usize)> {
    if !dump.is_file() {
        return Err(RomWeaverError::Validation(format!(
            "Redump DAT ZIP `{}` is not a file",
            dump.display()
        )));
    }
    fs::create_dir_all(database_dir).map_err(|error| {
        RomWeaverError::Validation(format!(
            "failed to create identify database dir `{}`: {error}",
            database_dir.display()
        ))
    })?;
    let mut magic = [0u8; 2];
    if fs::File::open(dump)
        .and_then(|mut file| std::io::Read::read_exact(&mut file, &mut magic))
        .is_err()
        || &magic != b"PK"
    {
        return Err(RomWeaverError::Validation(format!(
            "Redump DAT archive `{}` is not a ZIP file",
            dump.display()
        )));
    }
    let entries = list_regular_archive_file_entries(dump, "zip")?;
    let mut dat_entries: Vec<DumpEntry> = Vec::new();
    for entry in &entries {
        if !entry.name.to_ascii_lowercase().ends_with(".dat")
            && !entry.name.to_ascii_lowercase().ends_with(".xml")
        {
            continue;
        }
        let size = entry.size.unwrap_or(0);
        if size > MAX_DUMP_ENTRY_BYTES {
            return Err(RomWeaverError::Validation(format!(
                "dump entry `{}` is larger than the {MAX_DUMP_ENTRY_BYTES}-byte cap",
                entry.name
            )));
        }
        dat_entries.push((entry.index, entry.name.clone(), size));
    }
    if dat_entries.is_empty() {
        return Err(RomWeaverError::Validation(
            "Redump DAT ZIP contains no .dat or .xml file".to_string(),
        ));
    }
    let dump_name = dump
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| dump.to_string_lossy().into_owned());
    let dump_len = fs::metadata(dump).map(|meta| meta.len()).unwrap_or(0);
    let provenance = json!({
        "redumpDat": { "fileName": dump_name, "sizeBytes": dump_len },
    });

    let mut imported = Vec::new();
    let mut skipped_over_caps = 0usize;
    for (index, name, _) in dat_entries {
        let datafile: RedumpDatafile =
            with_regular_archive_file_entry_reader(dump, "zip", index, &name, |reader| {
                let capped = std::io::Read::take(reader, MAX_DUMP_ENTRY_BYTES + 1);
                quick_xml::de::from_reader(std::io::BufReader::new(capped)).map_err(|error| {
                    RomWeaverError::Validation(format!(
                        "Redump DAT entry `{name}` is not valid XML: {error}"
                    ))
                })
            })?;
        let platform = canonical_redump_platform(&datafile.header.name)
            .unwrap_or(datafile.header.name.trim())
            .to_string();
        if only_platform.is_some_and(|only| only != platform) {
            continue;
        }
        let mut games = Vec::new();
        for game in datafile.games {
            let Some(game) = redump_game_record(game, &platform) else {
                continue;
            };
            if !game_within_pack_caps(&game) {
                skipped_over_caps += 1;
                continue;
            }
            games.push(game);
        }
        if games.is_empty() {
            debug!(platform, "Redump DAT has no game records; skipping it");
            continue;
        }
        let (pack, game_count, component_count, routed_keys, shared_components) =
            build_pack_v1(&platform, games, &provenance)?;
        let slug = slugify_platform(&platform);
        let file = format!("{slug}.pack");
        let path = database_dir.join(&file);
        super::path_access::write_atomic(&path, &pack)?;
        let sha256 = super::identify_builtin::sha256(&pack);
        imported.push(ImportedSystem {
            platform,
            slug,
            file,
            sha256,
            games: game_count,
            components: component_count,
            routed_keys,
            shared_components,
        });
    }
    if !imported.is_empty() {
        write_merged_catalog(database_dir, &imported, &provenance)?;
    } else if let Some(platform) = only_platform {
        return Err(RomWeaverError::Validation(format!(
            "Redump DAT ZIP does not contain the `{platform}` system"
        )));
    }
    Ok((imported, Vec::new(), skipped_over_caps))
}

/// Merge the imported platforms into the database dir's catalog.json,
/// keeping entries for platforms this import did not touch.
/// Removes the packs that the import replaces.
#[cfg(not(target_arch = "wasm32"))]
fn write_merged_catalog(
    database_dir: &Path,
    imported: &[ImportedSystem],
    provenance: &Value,
) -> Result<()> {
    let catalog_path = database_dir.join("catalog.json");
    let mut entries: Vec<IdentifyPlatformCatalogEntry> = if catalog_path.is_file() {
        let bytes = fs::read(&catalog_path).map_err(|error| {
            RomWeaverError::Validation(format!(
                "failed to read identify catalog `{}`: {error}",
                catalog_path.display()
            ))
        })?;
        IdentifyCatalog::parse(&bytes)?.entries().to_vec()
    } else {
        Vec::new()
    };
    let mut added = Vec::with_capacity(imported.len());
    for system in imported {
        let mut aliases: Vec<String> = vec![normalize_platform_name(&system.platform)];
        for alias in curated_aliases(&system.platform) {
            let normalized = normalize_platform_name(&alias);
            if !aliases.contains(&normalized) {
                aliases.push(normalized);
            }
        }
        aliases.sort();
        added.push(IdentifyPlatformCatalogEntry {
            canonical_platform: system.platform.clone(),
            aliases,
            source: IdentifySource::Redump,
            media_profiles: vec![media_profile_for(&system.platform).to_string()],
            pack_slug: system.slug.clone(),
            pack_format: "RWFP1".to_string(),
            pack_sha256: Some(system.sha256.clone()),
            canonicalization_version: 1,
        });
    }
    let replaced_packs = replaced_pack_slugs(&entries, &added);
    entries.retain(|entry| !added.iter().any(|new| new.is_same_platform(entry)));
    entries.append(&mut added);
    entries.sort_by(|a, b| a.canonical_platform.cmp(&b.canonical_platform));
    let bytes = serde_json::to_vec_pretty(&json!({
        "format": CATALOG_FORMAT,
        "generated": provenance,
        "platforms": entries,
    }))
    .map_err(|error| {
        RomWeaverError::Validation(format!("failed to serialize catalog.json: {error}"))
    })?;
    // Self-check the merged catalog before it replaces the previous one.
    IdentifyCatalog::parse(&bytes)?;
    // The catalog goes last, so a rerun still finds a pack that could not be removed.
    remove_replaced_packs(database_dir, &replaced_packs)?;
    super::path_access::write_atomic(&catalog_path, &bytes)
}

/// The slugs of installed platforms that `added` replaces under another slug. A slug that
/// `added` also has is left out, because its file is the new pack.
#[cfg(not(target_arch = "wasm32"))]
pub(super) fn replaced_pack_slugs(
    installed: &[IdentifyPlatformCatalogEntry],
    added: &[IdentifyPlatformCatalogEntry],
) -> Vec<String> {
    installed
        .iter()
        .filter(|entry| added.iter().any(|new| new.is_same_platform(entry)))
        .map(|entry| entry.pack_slug.clone())
        .filter(|slug| added.iter().all(|new| new.pack_slug != *slug))
        .collect()
}

/// Removes replaced packs, because every pack in the directory is searched.
#[cfg(not(target_arch = "wasm32"))]
pub(super) fn remove_replaced_packs(database_dir: &Path, slugs: &[String]) -> Result<()> {
    for slug in slugs {
        let path = database_dir.join(format!("{slug}.pack"));
        if !path.is_file() {
            continue;
        }
        fs::remove_file(&path).map_err(|error| {
            RomWeaverError::Validation(format!(
                "failed to remove replaced identify pack `{}`: {error}",
                path.display()
            ))
        })?;
        debug!(path = %path.display(), "removed replaced identify pack");
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Subcommand runners
// ---------------------------------------------------------------------------

/// The local file a database subcommand reads, which the real run and the dry
/// run both check before any work.
pub(super) fn identify_database_input(command: &IdentifyDatabaseCommands) -> Option<&Path> {
    match command {
        IdentifyDatabaseCommands::ImportRedump(args) => Some(&args.input),
        IdentifyDatabaseCommands::InstallAll(args) => args.from.as_deref(),
        IdentifyDatabaseCommands::InstallGroup(args) => args.from.as_deref(),
        IdentifyDatabaseCommands::Install(args) => args.from.as_deref(),
        IdentifyDatabaseCommands::Update(args) => args.from.as_deref(),
        IdentifyDatabaseCommands::List(_)
        | IdentifyDatabaseCommands::Status(_)
        | IdentifyDatabaseCommands::Path(_)
        | IdentifyDatabaseCommands::Remove(_) => None,
    }
}

/// Argument checks that run before the input file check, so a bad argument is
/// reported first in the real run and the dry run alike.
#[cfg(not(target_arch = "wasm32"))]
pub(super) fn validate_identify_database_args(command: &IdentifyDatabaseCommands) -> Result<()> {
    match command {
        IdentifyDatabaseCommands::InstallGroup(args) => {
            super::identify_builtin::validate_group_id(&args.group)
        }
        _ => Ok(()),
    }
}

#[cfg(not(target_arch = "wasm32"))]
fn identify_database_failure(error: RomWeaverError) -> OperationReport {
    OperationReport::failed_with_error(
        OperationFamily::Command,
        Some("database".to_string()),
        "database",
        error,
        None,
    )
}

impl CliApp {
    pub(super) fn run_identify_database(&self, command: IdentifyDatabaseCommands) -> AppRunOutcome {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = command;
            return self.finish(
                "database",
                OperationReport::failed(
                    OperationFamily::Command,
                    Some("database".to_string()),
                    "database",
                    "database commands are not supported in the browser build",
                    None,
                ),
            );
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let report = self
                .identify_database_preflight(&command)
                .unwrap_or_else(|| {
                    self.run_identify_database_inner(command)
                        .unwrap_or_else(identify_database_failure)
                });
            self.finish("database", report)
        }
    }

    #[cfg(not(target_arch = "wasm32"))]
    fn identify_database_preflight(
        &self,
        command: &IdentifyDatabaseCommands,
    ) -> Option<OperationReport> {
        if let Err(error) = validate_identify_database_args(command) {
            return Some(identify_database_failure(error));
        }
        self.require_readable_file(
            OperationFamily::Command,
            Some("database".to_string()),
            identify_database_input(command)?,
            None,
        )
    }

    #[cfg(not(target_arch = "wasm32"))]
    fn run_identify_database_inner(
        &self,
        command: IdentifyDatabaseCommands,
    ) -> Result<OperationReport> {
        match command {
            IdentifyDatabaseCommands::List(args) => identify_database_list(*args),
            IdentifyDatabaseCommands::Status(args) => identify_database_status(*args),
            IdentifyDatabaseCommands::Path(args) => identify_database_path(*args),
            IdentifyDatabaseCommands::Remove(args) => identify_database_remove(*args),
            IdentifyDatabaseCommands::ImportRedump(args) => identify_database_import_redump(*args),
            IdentifyDatabaseCommands::InstallAll(args) => {
                full_database_report(*args, "database", "install-all")
            }
            IdentifyDatabaseCommands::InstallGroup(args) => identify_database_install_group(*args),
            IdentifyDatabaseCommands::Install(args) => identify_database_install(*args),
            IdentifyDatabaseCommands::Update(args) => identify_database_update(*args),
        }
    }
}

/// Resolve an install or update target to a downloadable Redump platform.
#[cfg(not(target_arch = "wasm32"))]
fn resolve_install_platform(provider: &IdentifyPackProvider, system: &str) -> Result<String> {
    if let Some(platform) = canonical_redump_platform(system) {
        return Ok(platform.to_string());
    }
    if let Some(entry) = provider.resolve_entry(system) {
        if entry.source != IdentifySource::Redump {
            return Err(RomWeaverError::Validation(format!(
                "`{}` is a built-in platform; its pack ships with rom-weaver and is never installed from Redump",
                entry.canonical_platform
            )));
        }
        return Ok(entry.canonical_platform);
    }
    Err(RomWeaverError::usage(format!(
        "unknown Redump system `{system}`; run `rom-weaver database list`"
    )))
}

#[cfg(not(target_arch = "wasm32"))]
fn download_and_import_redump(
    platforms: &[String],
    database_dir: &Path,
) -> Result<(Vec<ImportedSystem>, Vec<String>, usize)> {
    let mut imported = Vec::new();
    let mut skipped = Vec::new();
    let mut over_caps = 0;
    for platform in platforms {
        let path = download_redump_dat(platform, database_dir)?;
        let result = import_redump_dat(&path, database_dir, Some(platform));
        let _ = fs::remove_file(&path);
        let (mut next, mut next_skipped, next_over_caps) = result?;
        if !next.iter().any(|system| system.platform == *platform) {
            return Err(RomWeaverError::Validation(format!(
                "Redump DAT for `{platform}` reported a different system"
            )));
        }
        imported.append(&mut next);
        skipped.append(&mut next_skipped);
        over_caps += next_over_caps;
    }
    Ok((imported, skipped, over_caps))
}

#[cfg(not(target_arch = "wasm32"))]
fn import_report(
    database_dir: &Path,
    imported: &[ImportedSystem],
    skipped_opengood: &[String],
    skipped_over_caps: usize,
) -> OperationReport {
    let systems: Vec<Value> = imported
        .iter()
        .map(|system| {
            json!({
                "platform": system.platform,
                "slug": system.slug,
                "file": system.file,
                "sha256": system.sha256,
                "games": system.games,
                "components": system.components,
                "routed_keys": system.routed_keys,
                "shared_components": system.shared_components,
            })
        })
        .collect();
    let mut report = OperationReport::succeeded(
        OperationFamily::Command,
        Some("database".to_string()),
        "import",
        format!(
            "imported {} platform pack(s); {} OpenGood platform(s) stay built-in",
            imported.len(),
            skipped_opengood.len()
        ),
        Some(100.0),
        None,
    );
    report.details = Some(json!({
        "database_dir": database_dir.to_string_lossy(),
        "imported": systems,
        "skipped_opengood": skipped_opengood,
        "skipped_over_caps": skipped_over_caps,
    }));
    if skipped_over_caps > 0 {
        debug!(skipped_over_caps, "redump import skipped oversized games");
        CliApp::append_report_warnings(
            &mut report,
            [format!(
                "skipped {skipped_over_caps} game(s) over the size limits of an identify pack; `identify` will not recognize them"
            )],
        );
    }
    report
}

impl CliApp {
    /// `rom-weaver setup`: put the identify database in place for an install
    /// that shipped only the executable.
    pub(super) fn run_setup(&self, command: SetupCommand) -> AppRunOutcome {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = command;
            return self.finish(
                "setup",
                OperationReport::failed(
                    OperationFamily::Command,
                    Some("setup".to_string()),
                    "setup",
                    "setup is not supported in the browser build",
                    None,
                ),
            );
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let report = self.run_setup_inner(command).unwrap_or_else(|error| {
                OperationReport::failed_with_error(
                    OperationFamily::Command,
                    Some("setup".to_string()),
                    "setup",
                    error,
                    None,
                )
            });
            self.finish("setup", report)
        }
    }

    #[cfg(not(target_arch = "wasm32"))]
    fn run_setup_inner(&self, command: SetupCommand) -> Result<OperationReport> {
        full_database_report(command, "setup", "setup")
    }
}

/// Install the full identify database unless one is in place, and report it. `setup` and
/// `database install-all` share this, and differ only in how the report names them.
#[cfg(not(target_arch = "wasm32"))]
fn full_database_report(
    command: SetupCommand,
    format: &str,
    stage: &str,
) -> Result<OperationReport> {
    let SetupCommand {
        database_dir,
        from,
        force,
    } = command;
    let provider = IdentifyPackProvider::new(database_dir)?;
    let database_dir = provider.database_dir().to_path_buf();
    let installed = super::identify_builtin::user_database_packs(&database_dir);

    // An explicit `--from` is an install request, so it replaces an existing
    // database, like `--force`.
    let reinstall = force || from.is_some();
    let builtin = super::identify_builtin::builtin_packs().filter(|_| !reinstall);
    // A copy that another release wrote is replaced, not reported as current.
    let installed =
        installed.filter(|_| !super::identify_builtin::user_database_is_outdated(&database_dir));
    let (packs, label, installed_now) = match (builtin, installed) {
        (Some(packs), _) => (
            packs,
            format!(
                "identify database is built in ({packs} pack(s), libretro-database data, \
                 CC-BY-SA-4.0); nothing to download"
            ),
            false,
        ),
        (None, Some(packs)) if !reinstall => (
            packs,
            format!("identify database already installed ({packs} pack(s))"),
            false,
        ),
        _ => {
            let packs = super::identify_builtin::install_all(&database_dir, from.as_deref())?;
            (packs, format!("installed {packs} identify pack(s)"), true)
        }
    };
    debug!(
        format,
        packs, installed_now, "full identify database is in place"
    );

    let mut report = OperationReport::succeeded(
        OperationFamily::Command,
        Some(format.to_string()),
        stage,
        label,
        Some(100.0),
        None,
    );
    report.details = Some(json!({
        "database_dir": database_dir.to_string_lossy(),
        "packs": packs,
        "downloaded": installed_now && from.is_none(),
        "built_in": builtin.is_some(),
        "version": env!("CARGO_PKG_VERSION"),
    }));
    Ok(report)
}

#[cfg(not(target_arch = "wasm32"))]
fn identify_database_list(args: IdentifyDatabaseDirCommand) -> Result<OperationReport> {
    let provider = IdentifyPackProvider::new(args.database_dir)?;
    let entries: Vec<Value> = provider
        .catalog_entries()
        .iter()
        .map(|entry| {
            json!({
                "platform": entry.canonical_platform,
                "source": entry.source,
                "installed": provider.pack_installed(&entry.pack_slug),
                "pack_format": entry.pack_format,
                "pack_slug": entry.pack_slug,
            })
        })
        .collect();
    let installed = entries
        .iter()
        .filter(|entry| entry["installed"] == json!(true))
        .count();
    let mut report = OperationReport::succeeded(
        OperationFamily::Command,
        Some("database".to_string()),
        "list",
        format!("{} platform(s), {installed} installed", entries.len()),
        Some(100.0),
        None,
    );
    report.details = Some(json!({
        "database_dir": provider.database_dir().to_string_lossy(),
        "platforms": entries,
    }));
    Ok(report)
}

#[cfg(not(target_arch = "wasm32"))]
fn identify_database_status(args: IdentifyDatabaseDirCommand) -> Result<OperationReport> {
    let provider = IdentifyPackProvider::new(args.database_dir)?;
    let mut packs = Vec::new();
    let dir = provider.database_dir();
    for slug in super::identify_builtin::user_pack_slugs(dir)? {
        let Some(path) = super::identify_builtin::user_pack_paths(dir, &slug)
            .into_iter()
            .next()
        else {
            continue;
        };
        let bytes = fs::read(&path).map_err(|error| {
            RomWeaverError::Validation(format!(
                "failed to read ROM identify pack `{}`: {error}",
                path.display()
            ))
        })?;
        let decoded;
        let pack_bytes = if path.extension().is_some_and(|extension| extension == "br") {
            decoded = super::identify_builtin::decompress(&path);
            decoded.as_deref().unwrap_or_default()
        } else {
            bytes.as_slice()
        };
        let format = match IdentifyPackFile::parse(pack_bytes) {
            Ok(IdentifyPackFile::V1(_)) => "RWFP1",
            Err(_) => "invalid",
        };
        packs.push(json!({
            "slug": slug,
            "format": format,
            "bytes": bytes.len(),
            "sha256": super::identify_builtin::sha256(&bytes),
        }));
    }
    let mut report = OperationReport::succeeded(
        OperationFamily::Command,
        Some("database".to_string()),
        "status",
        format!("{} installed pack(s)", packs.len()),
        Some(100.0),
        None,
    );
    report.details = Some(json!({
        "database_dir": dir.to_string_lossy(),
        "packs": packs,
    }));
    Ok(report)
}

#[cfg(not(target_arch = "wasm32"))]
fn identify_database_path(args: IdentifyDatabaseDirCommand) -> Result<OperationReport> {
    let provider = IdentifyPackProvider::new(args.database_dir)?;
    let dir = provider.database_dir().to_string_lossy().into_owned();
    let mut report = OperationReport::succeeded(
        OperationFamily::Command,
        Some("database".to_string()),
        "path",
        dir.clone(),
        Some(100.0),
        None,
    );
    report.details = Some(json!({ "database_dir": dir }));
    Ok(report)
}

#[cfg(not(target_arch = "wasm32"))]
fn identify_database_remove(args: IdentifyDatabaseSystemCommand) -> Result<OperationReport> {
    let provider = IdentifyPackProvider::new(args.directory.database_dir)?;
    let entry = provider.resolve_entry(&args.system).ok_or_else(|| {
        RomWeaverError::usage(format!(
            "unknown system `{}`; run `rom-weaver database list` for the catalog",
            args.system
        ))
    })?;
    let paths = super::identify_builtin::user_pack_paths(provider.database_dir(), &entry.pack_slug);
    let Some(path) = paths.first() else {
        return Err(RomWeaverError::Validation(format!(
            "no installed pack for `{}` at `{}`",
            entry.canonical_platform,
            provider.database_dir().display()
        )));
    };
    for path in &paths {
        fs::remove_file(path).map_err(|error| {
            RomWeaverError::Validation(format!("failed to remove `{}`: {error}", path.display()))
        })?;
        // Cheat shards MUST leave with their pack; metadata remains for reinstall.
        let root = if path.extension().is_some_and(|extension| extension == "br") {
            path.parent()
                .and_then(Path::parent)
                .expect("full database root")
        } else {
            provider.database_dir()
        };
        let shard = root
            .join("cheats")
            .join(format!("{}.json.br", entry.pack_slug));
        if shard.is_file() {
            fs::remove_file(&shard).map_err(|error| {
                RomWeaverError::Validation(format!(
                    "failed to remove `{}`: {error}",
                    shard.display()
                ))
            })?;
        }
    }
    let mut report = OperationReport::succeeded(
        OperationFamily::Command,
        Some("database".to_string()),
        "remove",
        format!("removed the {} pack", entry.canonical_platform),
        Some(100.0),
        None,
    );
    report.details = Some(json!({
        "platform": entry.canonical_platform,
        "removed": path.to_string_lossy(),
    }));
    Ok(report)
}

#[cfg(not(target_arch = "wasm32"))]
fn identify_database_import_redump(args: IdentifyDatabaseImportCommand) -> Result<OperationReport> {
    let provider = IdentifyPackProvider::new(args.directory.database_dir)?;
    let (imported, skipped, over_caps) =
        import_redump_dat(&args.input, provider.database_dir(), None)?;
    Ok(import_report(
        provider.database_dir(),
        &imported,
        &skipped,
        over_caps,
    ))
}

#[cfg(not(target_arch = "wasm32"))]
fn identify_database_install_group(args: IdentifyDatabaseGroupCommand) -> Result<OperationReport> {
    let provider = IdentifyPackProvider::new(args.directory.database_dir)?;
    let count = super::identify_builtin::install_group(
        provider.database_dir(),
        &args.group,
        args.from.as_deref(),
    )?;
    let mut report = OperationReport::succeeded(
        OperationFamily::Command,
        Some("database".to_string()),
        "install-group",
        format!(
            "installed {count} identify pack(s) from group `{}`",
            args.group
        ),
        Some(100.0),
        None,
    );
    report.details = Some(json!({
        "database_dir": provider.database_dir().to_string_lossy(),
        "group": args.group,
        "packs": count,
        "version": env!("CARGO_PKG_VERSION"),
    }));
    Ok(report)
}

#[cfg(not(target_arch = "wasm32"))]
fn identify_database_install(args: IdentifyDatabaseInstallCommand) -> Result<OperationReport> {
    let provider = IdentifyPackProvider::new(args.directory.database_dir)?;
    if let Some(from) = args.from {
        let only_platform = if args.all {
            None
        } else if let Some(system) = args.system.as_deref() {
            Some(resolve_install_platform(&provider, system)?)
        } else {
            return Err(RomWeaverError::usage(
                "pass a system name or --all to `database install`",
            ));
        };
        let (imported, skipped, over_caps) =
            import_redump_dat(&from, provider.database_dir(), only_platform.as_deref())?;
        return Ok(import_report(
            provider.database_dir(),
            &imported,
            &skipped,
            over_caps,
        ));
    }
    let platforms: Vec<String> = if args.all {
        REDUMP_SYSTEMS
            .iter()
            .map(|(name, _)| (*name).to_string())
            .collect()
    } else if let Some(system) = args.system {
        vec![resolve_install_platform(&provider, &system)?]
    } else {
        return Err(RomWeaverError::usage(
            "pass a system name or --all to `database install`",
        ));
    };
    let (imported, skipped, over_caps) =
        download_and_import_redump(&platforms, provider.database_dir())?;
    Ok(import_report(
        provider.database_dir(),
        &imported,
        &skipped,
        over_caps,
    ))
}

#[cfg(not(target_arch = "wasm32"))]
fn identify_database_update(args: IdentifyDatabaseUpdateCommand) -> Result<OperationReport> {
    let provider = IdentifyPackProvider::new(args.directory.database_dir)?;
    if let Some(from) = args.from {
        let only_platform = args
            .system
            .as_deref()
            .map(|system| resolve_install_platform(&provider, system))
            .transpose()?;
        let (imported, skipped, over_caps) =
            import_redump_dat(&from, provider.database_dir(), only_platform.as_deref())?;
        return Ok(import_report(
            provider.database_dir(),
            &imported,
            &skipped,
            over_caps,
        ));
    }
    let platforms = match args.system {
        Some(system) => vec![resolve_install_platform(&provider, &system)?],
        None => provider
            .catalog_entries()
            .into_iter()
            .filter(|entry| {
                entry.source == IdentifySource::Redump && provider.pack_installed(&entry.pack_slug)
            })
            .map(|entry| entry.canonical_platform)
            .collect(),
    };
    if platforms.is_empty() {
        return Err(RomWeaverError::Validation(
            "no installed Redump packs to update".to_string(),
        ));
    }
    let (imported, skipped, over_caps) =
        download_and_import_redump(&platforms, provider.database_dir())?;
    Ok(import_report(
        provider.database_dir(),
        &imported,
        &skipped,
        over_caps,
    ))
}

#[cfg(all(test, not(target_arch = "wasm32")))]
#[path = "../tests/unit/identify_database.rs"]
mod tests;
