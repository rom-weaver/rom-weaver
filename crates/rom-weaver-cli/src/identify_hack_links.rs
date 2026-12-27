//! Links from an identified title to ROM hack websites. The database is optional and
//! sits beside the identify packs. Without it, every title gets only search links.

use std::cell::OnceCell;
use std::collections::{BTreeSet, HashMap};

use super::identify_database::slugify_platform;
use super::identify_name_search::normalize;
use super::*;

const HACK_LINKS_FORMAT: &str = "rom-weaver-hack-links-v1";
const ROMHACKING_SITE: &str = "Romhacking.net";
const ROMHACK_PLAZA_SITE: &str = "ROMhack Plaza";

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "snake_case")]
#[cfg_attr(feature = "typescript-types", ts(rename_all = "snake_case"))]
pub enum IdentifyHackLinkKind {
    /// A page about this title.
    Direct,
    /// A site search for the title's name.
    Search,
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct IdentifyHackLink {
    pub site: String,
    pub label: String,
    pub url: String,
    pub kind: IdentifyHackLinkKind,
}

#[derive(Deserialize)]
struct HackLinksFile {
    format: String,
    games: Vec<HackLinkGame>,
    hubs: Vec<HackLinkHub>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct HackLinkGame {
    id: u32,
    platforms: Vec<String>,
    titles: Vec<String>,
    #[serde(default)]
    has_hacks: bool,
    #[serde(default)]
    has_translations: bool,
    #[serde(default)]
    crc32: Vec<String>,
    #[serde(default)]
    sha1: Vec<String>,
}

#[derive(Deserialize)]
struct HackLinkHub {
    site: String,
    label: String,
    url: String,
    platforms: Vec<String>,
    titles: Vec<String>,
}

impl HackLinkGame {
    fn link(&self) -> IdentifyHackLink {
        let content = match (self.has_hacks, self.has_translations) {
            (true, true) => "hacks and translations",
            (true, false) => "hacks",
            (false, true) => "translations",
            (false, false) => "game page",
        };
        let title = self.titles.first().map(String::as_str).unwrap_or_default();
        IdentifyHackLink {
            site: ROMHACKING_SITE.to_string(),
            label: format!("{title}: {content}"),
            url: format!("https://www.romhacking.net/games/{}/", self.id),
            kind: IdentifyHackLinkKind::Direct,
        }
    }
}

impl HackLinkHub {
    fn link(&self) -> IdentifyHackLink {
        IdentifyHackLink {
            site: self.site.clone(),
            label: self.label.clone(),
            url: self.url.clone(),
            kind: IdentifyHackLinkKind::Direct,
        }
    }
}

/// The title without its region, revision, and dump tags.
fn base_title(name: &str) -> &str {
    name.split(['(', '[']).next().unwrap_or_default().trim()
}

/// The comparison form of a title: databases disagree on article position, `&`, and punctuation.
fn title_key(name: &str) -> String {
    normalize(base_title(name))
        .split(' ')
        .filter(|word| !matches!(*word, "the" | "a" | "an" | "and"))
        .collect()
}

/// Database titles write `Name, The - Subtitle`; the hack sites write `The Name: Subtitle`.
/// Their searches match substrings, so the article is left out.
fn search_query(name: &str) -> String {
    let mut query = base_title(name).to_string();
    for article in [", The", ", A", ", An"] {
        if let Some(stripped) = query.strip_suffix(article) {
            query = stripped.to_string();
        }
        query = query.replace(&format!("{article} - "), ": ");
    }
    query.replace(" - ", ": ")
}

fn percent_encode(text: &str) -> String {
    let mut encoded = String::with_capacity(text.len());
    for byte in text.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'.' | b'_' | b'~') {
            encoded.push(char::from(byte));
        } else {
            encoded.push_str(&format!("%{byte:02X}"));
        }
    }
    encoded
}

fn search_links(name: &str) -> Vec<IdentifyHackLink> {
    let query = search_query(name);
    if query.is_empty() {
        return Vec::new();
    }
    let encoded = percent_encode(&query);
    [
        (
            ROMHACKING_SITE,
            format!("https://www.romhacking.net/?page=games&perpage=20&title={encoded}"),
        ),
        (
            ROMHACK_PLAZA_SITE,
            format!("https://romhackplaza.org/?s={encoded}"),
        ),
    ]
    .into_iter()
    .map(|(site, url)| IdentifyHackLink {
        site: site.to_string(),
        label: format!("Search for {query}"),
        url,
        kind: IdentifyHackLinkKind::Search,
    })
    .collect()
}

#[derive(Default)]
struct HackLinkDatabase {
    games: Vec<HackLinkGame>,
    hubs: Vec<HackLinkHub>,
    games_by_hash: HashMap<String, usize>,
    games_by_title: HashMap<(String, String), Vec<usize>>,
    hubs_by_title: HashMap<(String, String), Vec<usize>>,
}

fn title_keys(platforms: &[String], titles: &[String]) -> BTreeSet<(String, String)> {
    let mut keys = BTreeSet::new();
    for title in titles {
        let key = title_key(title);
        if key.is_empty() {
            continue;
        }
        keys.extend(
            platforms
                .iter()
                .map(|platform| (platform.clone(), key.clone())),
        );
    }
    keys
}

impl HackLinkDatabase {
    fn parse(bytes: &[u8]) -> Result<Self> {
        let file: HackLinksFile = serde_json::from_slice(bytes).map_err(|error| {
            RomWeaverError::Validation(format!("invalid ROM hack link data: {error}"))
        })?;
        if file.format != HACK_LINKS_FORMAT {
            return Err(RomWeaverError::Validation(format!(
                "unsupported ROM hack link data format `{}`",
                file.format
            )));
        }
        let mut database = Self {
            games: file.games,
            hubs: file.hubs,
            ..Self::default()
        };
        for (index, game) in database.games.iter().enumerate() {
            for hash in game.crc32.iter().chain(&game.sha1) {
                database.games_by_hash.insert(hash.clone(), index);
            }
            for key in title_keys(&game.platforms, &game.titles) {
                database.games_by_title.entry(key).or_default().push(index);
            }
        }
        for (index, hub) in database.hubs.iter().enumerate() {
            for key in title_keys(&hub.platforms, &hub.titles) {
                database.hubs_by_title.entry(key).or_default().push(index);
            }
        }
        Ok(database)
    }

    fn game_by_hash(&self, title: &IdentifyTitleMatch) -> Option<usize> {
        title
            .expected_components
            .iter()
            .flat_map(|component| [&component.crc32, &component.sha1])
            .flatten()
            .find_map(|hash| self.games_by_hash.get(&hash.to_ascii_lowercase()).copied())
    }

    fn direct_links(&self, title: &IdentifyTitleMatch) -> Vec<IdentifyHackLink> {
        let platform = slugify_platform(&title.platform);
        let keys: BTreeSet<(String, String)> = std::iter::once(&title.name)
            .chain(&title.alternate_names)
            .map(|name| (platform.clone(), title_key(name)))
            .collect();
        let games: BTreeSet<usize> = match self.game_by_hash(title) {
            Some(game) => BTreeSet::from([game]),
            None => keys
                .iter()
                .filter_map(|key| self.games_by_title.get(key))
                .flatten()
                .copied()
                .collect(),
        };
        let hubs: BTreeSet<usize> = keys
            .iter()
            .filter_map(|key| self.hubs_by_title.get(key))
            .flatten()
            .copied()
            .collect();
        games
            .into_iter()
            .map(|index| self.games[index].link())
            .chain(hubs.into_iter().map(|index| self.hubs[index].link()))
            .collect()
    }
}

/// Where the hack-link data is read from, loaded on the first title that needs it.
pub(super) struct HackLinkSource {
    path: Option<PathBuf>,
    database: OnceCell<HackLinkDatabase>,
}

impl HackLinkSource {
    /// Uses `explicit`, or else the data installed in `database_dir` or beside the executable.
    pub(super) fn new(explicit: Option<PathBuf>, database_dir: Option<PathBuf>) -> Self {
        Self {
            path: explicit.or_else(|| super::identify_builtin::hack_links_path(database_dir)),
            database: OnceCell::new(),
        }
    }

    fn database(&self) -> &HackLinkDatabase {
        self.database.get_or_init(|| {
            let Some(path) = &self.path else {
                debug!("no ROM hack link data installed; using search links");
                return HackLinkDatabase::default();
            };
            match read_hack_links(path) {
                Ok(database) => {
                    trace!(path = %path.display(), games = database.games.len(), "loaded ROM hack links");
                    database
                }
                Err(error) => {
                    tracing::warn!(path = %path.display(), %error, "ignoring unreadable ROM hack link data");
                    HackLinkDatabase::default()
                }
            }
        })
    }

    pub(super) fn annotate(&self, matches: &mut [IdentifyTitleMatch]) {
        for title in matches {
            let mut links = self.database().direct_links(title);
            if links.is_empty() {
                links = search_links(&title.name);
            }
            title.hack_links = links;
        }
    }
}

fn read_hack_links(path: &Path) -> Result<HackLinkDatabase> {
    #[cfg(not(target_arch = "wasm32"))]
    let bytes = crate::builtin_data::read(path)?;
    #[cfg(target_arch = "wasm32")]
    let bytes = std::fs::read(path)?;
    if path.extension().is_some_and(|extension| extension == "br") {
        let raw =
            super::identify_builtin::decompress_standalone(&bytes, &path.display().to_string())?;
        return HackLinkDatabase::parse(&raw);
    }
    HackLinkDatabase::parse(&bytes)
}

#[cfg(test)]
#[path = "../tests/unit/identify_hack_links.rs"]
mod tests;
