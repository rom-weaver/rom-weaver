use super::*;

pub(super) const fn default_true() -> bool {
    true
}

/// `trim` filters to ROM-looking files by default; its siblings default to no
/// filter at all.
pub(super) fn default_rom_filter_kinds() -> Vec<FilterKind> {
    vec![FilterKind::Rom]
}

pub(super) fn default_checksum_algorithms() -> Vec<String> {
    ["crc32", "md5", "sha1"]
        .into_iter()
        .map(String::from)
        .collect()
}

pub(super) const fn default_max_compression_level() -> CompressionLevelProfile {
    CompressionLevelProfile::Max
}

pub(super) fn default_xdelta_secondary() -> String {
    // No in-patch secondary compression by default (this also matches xdelta3, which only compresses
    // when you pass `-S`). The patch's literal sections are frequently already-compressed disc assets
    // where LZMA burns tens of seconds for a few percent, and the patch is typically re-compressed
    // downstream anyway. Callers wanting a self-contained compressed patch can pass `lzma`.
    XdeltaSecondaryMode::None.to_string()
}

pub(super) fn default_code_kind() -> String {
    // Infer the code scheme (Game Genie vs Pro Action Replay/GameShark) from the
    // code's shape unless the caller pins it explicitly.
    "auto".to_string()
}
