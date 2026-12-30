pub const COMMON_CONTAINER_FILE_EXTENSIONS: &[&str] = &[
    ".txt",
    ".nfo",
    ".diz",
    ".rtf",
    ".doc",
    ".docx",
    ".xls",
    ".xlsx",
    ".htm",
    ".html",
    ".pdf",
    ".jpg",
    ".jpeg",
    ".gif",
    ".png",
    ".bmp",
    ".webp",
    ".sfv",
    ".md5",
    ".sha1",
    ".sha256",
    ".sha512",
    ".crc",
    ".log",
    ".json",
    ".markdown",
];

/// Documentation file names (matched case-insensitively against the file name only), bare or with
/// a `.md` extension. A bare `README` is neither a ROM dump nor a patch, so listings that skip
/// common files drop it instead of treating it as an unnamed payload. `.md` is also the Mega Drive
/// ROM extension, so it is ignored only behind these names (`README.md`), never on its own.
pub const COMMON_CONTAINER_FILE_NAMES: &[&str] = &[
    "readme",
    "license",
    "licence",
    "copying",
    "notice",
    "authors",
    "credits",
    "changelog",
    "changes",
    "todo",
    "install",
    "history",
    "contributors",
    "contributing",
];

pub const PATCH_FILTER_FILE_EXTENSIONS: &[&str] = &[
    ".ips",
    ".ips32",
    ".solid",
    ".bps",
    ".ups",
    ".vcdiff",
    ".xdelta",
    ".delta",
    ".dat",
    ".gdiff",
    ".gdf",
    ".hdiff",
    ".hpatchz",
    ".aps",
    ".apsgba",
    ".rup",
    ".ppf",
    ".pat",
    ".ffp",
    ".ebp",
    ".bdf",
    ".bsdiff",
    ".bsdiff40",
    ".bsp",
    ".bspatch",
    ".mod",
    ".pmsr",
    ".dldi",
    ".dps",
    ".pds",
    ".dcp",
];

pub const ROM_FILTER_FILE_EXTENSIONS: &[&str] = &[
    ".cue",
    ".iso",
    ".img",
    ".bin",
    ".gdi",
    ".wav",
    ".nds",
    ".dsi",
    ".srl",
    ".gba",
    ".3ds",
    ".3dsx",
    ".app",
    ".cci",
    ".cia",
    ".cxi",
    ".n64",
    ".z64",
    ".v64",
    ".nes",
    ".fds",
    ".unf",
    ".unif",
    ".sfc",
    ".smc",
    ".bs",
    ".st",
    ".fig",
    ".swc",
    ".gd3",
    ".gd7",
    ".smd",
    ".32x",
    ".gen",
    ".md",
    ".gb",
    ".gbc",
    ".pce",
    ".sgx",
    ".a26",
    ".a78",
    ".cdf",
    ".lnx",
    ".lyx",
    ".msx",
    ".sms",
    ".gg",
    ".tg16",
    ".vb",
    ".vboy",
    ".ngp",
    ".ngc",
    ".ngpc",
    ".npc",
    ".ws",
    ".wsc",
    ".pc2",
    ".min",
    ".mx1",
    ".mx2",
    ".j64",
    ".jag",
    ".col",
    ".cv",
    ".sv",
    ".int",
    ".rom",
    ".chd",
    ".cso",
    ".zso",
    ".ciso",
    ".ecm",
    ".pbp",
    ".gcz",
    ".gcm",
    ".dol",
    ".wbfs",
    ".wia",
    ".tgc",
    ".nfs",
    ".rvz",
    ".z3ds",
    ".zcci",
    ".zcxi",
    ".zcia",
    ".z3dsx",
    ".xiso",
    ".xiso.iso",
];

pub const CONTAINER_FILTER_FILE_EXTENSIONS: &[&str] = &[
    ".zip",
    ".zipx",
    ".7z",
    ".rar",
    ".tar",
    ".tar.gz",
    ".tgz",
    ".tar.bz2",
    ".tbz2",
    ".tar.xz",
    ".txz",
    ".gz",
    ".bz2",
    ".xz",
    ".zst",
    ".lz4",
    ".cso",
    ".zso",
    ".ecm",
    ".ciso",
    ".pbp",
    ".gcz",
    ".wbfs",
    ".wia",
    ".tgc",
    ".nfs",
    ".rvz",
    ".z3ds",
    ".zcci",
    ".zcxi",
    ".zcia",
    ".z3dsx",
    ".xiso",
    ".xiso.iso",
    ".chd",
];

/// How an [`ArchiveEntryKindFilter`] treats an entry name before the entry's bytes are read.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum KindFilterNameMatch {
    /// The name's extension matches the filter (`game.nes`, `hack.bps.gz`).
    Payload,
    /// The name carries no kind (`LICENSE`, `Hack v1.1`), so content classification decides.
    Unnamed,
    /// A stream wrapper around an unnamed payload (`patch.gz`).
    UnnamedStream,
    /// A container that may hold matching payloads (`inner.zip`, `game.bin.gz` for patches).
    Container,
    Rejected,
}

/// Keeps the entries a kind-filtered pass uses, in input order. Unnamed entries accompany named
/// payloads, but MUST NOT displace the containers (or unnamed stream wrappers, which name filters
/// treated as containers) that would otherwise carry the descent; alone they are a last resort.
pub fn select_kind_filter_matches<T>(
    entries: Vec<(KindFilterNameMatch, T)>,
    include_containers: bool,
) -> Vec<T> {
    use KindFilterNameMatch::{Container, Payload, Rejected, Unnamed, UnnamedStream};
    let has_payload = entries.iter().any(|(kind, _)| *kind == Payload);
    let has_container = entries
        .iter()
        .any(|(kind, _)| matches!(kind, Container | UnnamedStream));
    entries
        .into_iter()
        .filter(|(kind, _)| match kind {
            Rejected => false,
            _ if include_containers => true,
            Payload => true,
            Unnamed => has_payload || !has_container,
            UnnamedStream => true,
            Container => !has_payload,
        })
        .map(|(_, entry)| entry)
        .collect()
}

#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
pub struct ArchiveEntryKindFilter {
    pub rom: bool,
    pub patch: bool,
    /// Keep nested containers beside matched payloads, so none of them is dropped.
    pub include_containers: bool,
}

impl ArchiveEntryKindFilter {
    pub const fn new(rom: bool, patch: bool) -> Self {
        Self {
            rom,
            patch,
            include_containers: false,
        }
    }

    pub const fn with_containers(self) -> Self {
        Self {
            include_containers: true,
            ..self
        }
    }

    pub const fn disabled(self) -> bool {
        !self.rom && !self.patch
    }

    pub const fn enabled(self) -> bool {
        !self.disabled()
    }

    pub fn matches_payload_name(self, candidate_name: &str) -> bool {
        if self.disabled() {
            return true;
        }
        let lower = candidate_name.to_ascii_lowercase();
        let payload_name = strip_stream_suffixes(&lower);
        if payload_name != lower {
            return self.matches_payload_name(payload_name);
        }
        payload_name_needs_content_classification(candidate_name)
            || (self.rom && is_rom_filter_candidate_name(candidate_name))
            || (self.patch && is_patch_filter_candidate_name(candidate_name))
    }

    pub fn classify_name(self, candidate_name: &str) -> KindFilterNameMatch {
        if !self.matches_payload_name(candidate_name) {
            return if self.matches_container_fallback_name(candidate_name) {
                KindFilterNameMatch::Container
            } else {
                KindFilterNameMatch::Rejected
            };
        }
        if payload_name_needs_content_classification(candidate_name) {
            return KindFilterNameMatch::Unnamed;
        }
        let lower = candidate_name.to_ascii_lowercase();
        if payload_name_needs_content_classification(strip_stream_suffixes(&lower)) {
            return KindFilterNameMatch::UnnamedStream;
        }
        KindFilterNameMatch::Payload
    }

    pub fn matches_payload_or_container_name(self, candidate_name: &str) -> bool {
        self.matches_payload_name(candidate_name)
            || (self.enabled() && is_container_filter_passthrough_candidate_name(candidate_name))
    }

    pub fn matches_container_fallback_name(self, candidate_name: &str) -> bool {
        self.enabled()
            && !self.matches_payload_name(candidate_name)
            && is_container_filter_passthrough_candidate_name(candidate_name)
    }

    pub fn flag_names(self) -> Vec<&'static str> {
        let mut flags = Vec::new();
        if self.rom {
            flags.push("--filter rom");
        }
        if self.patch {
            flags.push("--filter patch");
        }
        flags
    }

    pub fn flag_label(self) -> String {
        self.flag_names().join("/")
    }
}

pub fn should_ignore_common_container_file(candidate_name: &str) -> bool {
    let normalized = candidate_name.replace('\\', "/");
    let lower = normalized.to_ascii_lowercase();
    if lower.contains("maxcso") {
        return true;
    }
    if lower.split('/').any(|component| component == "__macosx") {
        return true;
    }
    if let Some(file_name) = lower.rsplit('/').next() {
        if file_name.starts_with("._") {
            return true;
        }
        if matches!(file_name, ".ds_store" | "thumbs.db" | "desktop.ini") {
            return true;
        }
        if COMMON_CONTAINER_FILE_NAMES.contains(&file_name) {
            return true;
        }
        if file_name
            .strip_suffix(".md")
            .is_some_and(|stem| COMMON_CONTAINER_FILE_NAMES.contains(&stem))
        {
            return true;
        }
    }
    COMMON_CONTAINER_FILE_EXTENSIONS
        .iter()
        .any(|extension| lower.ends_with(extension))
}

pub fn is_patch_filter_candidate_name(candidate_name: &str) -> bool {
    has_extension(candidate_name, PATCH_FILTER_FILE_EXTENSIONS)
}

/// A Dreamcast `.dcp`: a ZIP-shaped patch that is one leaf, never an archive to descend into.
pub fn is_dcp_patch_name(candidate_name: &str) -> bool {
    has_extension(candidate_name, &[".dcp"])
}

pub fn is_rom_filter_candidate_name(candidate_name: &str) -> bool {
    has_extension(candidate_name, ROM_FILTER_FILE_EXTENSIONS)
}

pub fn is_container_filter_passthrough_candidate_name(candidate_name: &str) -> bool {
    has_extension(candidate_name, CONTAINER_FILTER_FILE_EXTENSIONS)
}

/// Name filters MUST defer extension-less names and implausible extension tails to content checks.
pub fn payload_name_needs_content_classification(candidate_name: &str) -> bool {
    let basename = candidate_name.rsplit(['/', '\\']).next().unwrap_or("");
    if matches!(basename, "" | "." | "..")
        || is_rom_filter_candidate_name(candidate_name)
        || is_patch_filter_candidate_name(candidate_name)
        || is_container_filter_passthrough_candidate_name(candidate_name)
        || should_ignore_common_container_file(candidate_name)
    {
        return false;
    }
    let Some((_, tail)) = basename.rsplit_once('.') else {
        return true;
    };
    let plausible_extension = (1..=8).contains(&tail.len())
        && tail.as_bytes()[0].is_ascii_alphabetic()
        && tail.bytes().all(|byte| byte.is_ascii_alphanumeric());
    !plausible_extension
}

/// A stream wrapper around one payload (`game.nes.gz`, `Hack v1.1.gz`): that payload, not an
/// archive that holds other files.
pub fn is_stream_wrapped_payload_name(candidate_name: &str) -> bool {
    let lower = candidate_name.to_ascii_lowercase();
    let payload_name = strip_stream_suffixes(&lower);
    payload_name != lower
        && (is_rom_filter_candidate_name(payload_name)
            || is_patch_filter_candidate_name(payload_name)
            || payload_name_needs_content_classification(payload_name))
}

fn strip_stream_suffixes(lower_name: &str) -> &str {
    let mut payload_name = lower_name;
    while let Some(stripped) = [".gz", ".bz2", ".xz", ".zst", ".lz4"]
        .iter()
        .find_map(|suffix| payload_name.strip_suffix(suffix))
    {
        payload_name = stripped;
    }
    payload_name
}

fn has_extension(candidate_name: &str, extensions: &[&str]) -> bool {
    let lower = candidate_name.replace('\\', "/").to_ascii_lowercase();
    extensions
        .iter()
        .any(|extension| lower.ends_with(extension))
}

#[cfg(test)]
mod tests {
    use super::{
        ArchiveEntryKindFilter, is_container_filter_passthrough_candidate_name,
        is_patch_filter_candidate_name, is_rom_filter_candidate_name,
    };

    #[test]
    fn patch_filter_matches_supported_patch_extensions_and_pds() {
        for name in [
            "update.ips",
            "update.ips32",
            "update.bps",
            "update.xdelta",
            "update.delta",
            "update.dat",
            "update.hpatchz",
            "update.bsp",
            "update.bspatch",
            "update.pds",
            "nested/UPDATE.BPS",
        ] {
            assert!(is_patch_filter_candidate_name(name), "{name}");
        }
        assert!(!is_patch_filter_candidate_name("game.nes"));
    }

    #[test]
    fn rom_filter_matches_rom_and_cue_extensions() {
        for name in [
            "game.nes",
            "disc.cue",
            "disc.iso",
            "disc.wav",
            "homebrew.3dsx",
            "cart.cci",
            "title.cia",
            "content.cxi",
            "content.app",
            "game.sfc",
            "game.sms",
            "game.tg16",
            "game.rom",
            "disc.chd",
            "disc.cso",
            "disc.pbp",
            "disc.rvz",
            "disc.gcm",
            "homebrew.dol",
            "cart.z3ds",
            "cart.zcci",
            "title.zcia",
            "content.zcxi",
            "homebrew.z3dsx",
            "nested/GAME.GBA",
        ] {
            assert!(is_rom_filter_candidate_name(name), "{name}");
        }
        assert!(!is_rom_filter_candidate_name("notes.txt"));
        assert!(!is_rom_filter_candidate_name("update.bps"));
        assert!(!is_rom_filter_candidate_name("inner.zip"));
    }

    #[test]
    fn kind_filter_keeps_nested_containers_as_pass_through() {
        let rom_filter = ArchiveEntryKindFilter::new(true, false);
        assert!(rom_filter.matches_payload_name("game.nes"));
        assert!(rom_filter.matches_payload_name("disc.chd"));
        assert!(rom_filter.matches_payload_name("disc.cso"));
        assert!(!rom_filter.matches_payload_name("inner.zip"));
        assert!(rom_filter.matches_payload_or_container_name("inner.zip"));
        assert!(rom_filter.matches_container_fallback_name("inner.zip"));
        assert!(!rom_filter.matches_container_fallback_name("disc.cso"));
        assert!(is_container_filter_passthrough_candidate_name(
            "nested/archive.tar.gz"
        ));
    }

    #[test]
    fn disabled_kind_filter_matches_everything() {
        let filter = ArchiveEntryKindFilter::default();
        assert!(filter.matches_payload_name("notes.txt"));
        assert!(filter.matches_payload_or_container_name("notes.txt"));
    }
}

#[cfg(test)]
#[path = "../tests/unit/common_files.rs"]
mod extra_tests;
