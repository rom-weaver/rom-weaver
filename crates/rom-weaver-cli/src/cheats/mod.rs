//! Decode cheat codes into ROM byte writes.
//!
//! [`decode`] produces an address/value pair; [`resolve_writes`] maps it through
//! [`RomLayout`] to file offsets, accounting for headers, banking, compare bytes,
//! and RAM-only addresses. The pure module never touches the filesystem.

use rom_weaver_core::{Result, RomWeaverError, ValidationCodeError};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
#[cfg(feature = "typescript-types")]
use ts_rs::TS;

mod action_replay;
mod game_genie;
mod gba_action_replay;
mod gold_finger;
mod layout;
mod pro_action_rocky;
mod xploder;

use layout::Mapping;
pub use layout::RomLayout;

/// A console family whose cheat codes we can decode. The address layout and
/// code scheme differ per system, so the caller must identify it up front.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "lowercase")]
#[cfg_attr(feature = "typescript-types", ts(rename_all = "lowercase"))]
pub enum CheatSystem {
    Nes,
    Snes,
    Genesis,
    GameBoy,
    #[serde(rename = "gameboy-color")]
    #[cfg_attr(feature = "typescript-types", ts(rename = "gameboy-color"))]
    GameBoyColor,
    GameBoyAdvance,
    PlayStation,
    MasterSystem,
    GameGear,
    Sega32x,
    Sg1000,
}

impl CheatSystem {
    /// Lowercase identifier used on the CLI / wasm boundary.
    pub const fn id(self) -> &'static str {
        match self {
            Self::Nes => "nes",
            Self::Snes => "snes",
            Self::Genesis => "genesis",
            Self::GameBoy => "gameboy",
            Self::GameBoyColor => "gameboy-color",
            Self::GameBoyAdvance => "gba",
            Self::PlayStation => "psx",
            Self::MasterSystem => "sms",
            Self::GameGear => "gamegear",
            Self::Sega32x => "32x",
            Self::Sg1000 => "sg1000",
        }
    }

    /// Human-readable console name for messages.
    pub const fn display_name(self) -> &'static str {
        match self {
            Self::Nes => "NES",
            Self::Snes => "SNES",
            Self::Genesis => "Genesis",
            Self::GameBoy => "Game Boy",
            Self::GameBoyColor => "Game Boy Color",
            Self::GameBoyAdvance => "Game Boy Advance",
            Self::PlayStation => "PlayStation",
            Self::MasterSystem => "Master System",
            Self::GameGear => "Game Gear",
            Self::Sega32x => "Sega 32X",
            Self::Sg1000 => "SG-1000",
        }
    }

    /// Parse the CLI/UI identifier (accepts a few common aliases).
    pub fn parse(value: &str) -> Option<Self> {
        match value.trim().to_ascii_lowercase().as_str() {
            "nes" | "famicom" | "fc" => Some(Self::Nes),
            "snes" | "sfc" | "superfamicom" => Some(Self::Snes),
            "genesis" | "megadrive" | "mega-drive" | "md" | "smd" => Some(Self::Genesis),
            "gameboy" | "game-boy" | "gb" => Some(Self::GameBoy),
            "gameboy-color" | "game-boy-color" | "gameboycolor" | "gbc" => Some(Self::GameBoyColor),
            "gba" | "gameboyadvance" | "game-boy-advance" | "gameboy-advance" => {
                Some(Self::GameBoyAdvance)
            }
            "psx" | "ps1" | "playstation" | "playstation-1" => Some(Self::PlayStation),
            "sms" | "mastersystem" | "master-system" => Some(Self::MasterSystem),
            "gamegear" | "gg" | "game-gear" => Some(Self::GameGear),
            "32x" | "sega32x" | "sega-32x" => Some(Self::Sega32x),
            "sg1000" | "sg-1000" => Some(Self::Sg1000),
            _ => None,
        }
    }
}

/// Code schemes remain distinct when the same text has different decodings.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "kebab-case")]
#[cfg_attr(feature = "typescript-types", ts(rename_all = "kebab-case"))]
pub enum CheatKind {
    GameGenie,
    ProActionReplay,
    Xploder,
    ProActionRocky,
    GoldFinger,
    GameSharkV1,
    GameSharkV1Raw,
    ActionReplayV3,
    ActionReplayV3Raw,
}

impl CheatKind {
    pub fn parse(value: &str) -> Option<Self> {
        match value.trim().to_ascii_lowercase().as_str() {
            "gg" | "game-genie" | "gamegenie" | "genie" => Some(Self::GameGenie),
            "par" | "ar" | "pro-action-replay" | "action-replay" | "gameshark" | "gs" => {
                Some(Self::ProActionReplay)
            }
            "xploder" | "xplorer" | "codebreaker" | "code-breaker" => Some(Self::Xploder),
            "pro-action-rocky" | "rocky" => Some(Self::ProActionRocky),
            "gold-finger" | "goldfinger" => Some(Self::GoldFinger),
            "game-shark-v1" | "gameshark-v1" | "ar-v1" | "ar-v2" => Some(Self::GameSharkV1),
            "game-shark-v1-raw" | "gameshark-v1-raw" => Some(Self::GameSharkV1Raw),
            "action-replay-v3" | "ar-v3" => Some(Self::ActionReplayV3),
            "action-replay-v3-raw" | "ar-v3-raw" => Some(Self::ActionReplayV3Raw),
            _ => None,
        }
    }

    pub(crate) fn is_gba_action_replay(self) -> bool {
        matches!(
            self,
            Self::GameSharkV1
                | Self::GameSharkV1Raw
                | Self::ActionReplayV3
                | Self::ActionReplayV3Raw
        )
    }
}

/// A decoded cheat: a CPU/bus address (or headerless Gold Finger file offset),
/// the replacement value (`width` bytes),
/// and an optional compare byte used to disambiguate the correct ROM bank when
/// baking the code into a file.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct DecodedCode {
    pub system: CheatSystem,
    pub kind: CheatKind,
    pub address: u32,
    pub value: u32,
    pub compare: Option<u8>,
    pub width: u8,
}

/// A concrete byte write into the ROM file: overwrite `width` bytes at `offset`
/// with `value`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct CheatWrite {
    pub offset: usize,
    pub value: u32,
    pub width: u8,
    /// The compare byte the code carried, when it had one and the resolver
    /// matched it against this offset. `None` means the code carried no compare
    /// byte, so the offset is a best-effort bank guess rather than a verified
    /// match.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub compare: Option<u8>,
}

/// A decoded address class. This does not weaken `resolve_writes`, which
/// still rejects runtime addresses when a caller asks to bake them.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "kebab-case")]
#[cfg_attr(feature = "typescript-types", ts(rename_all = "kebab-case"))]
pub enum CheatTarget {
    CartridgeRom,
    RuntimeMemory,
    Unknown,
}

/// A normalized logical cheat. All subcodes and unknown source fields remain
/// attached to this one record.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct CheatRecord {
    pub id: String,
    pub system: CheatSystem,
    pub game_id: String,
    pub description: String,
    #[serde(default)]
    pub raw_code: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub code_kind: Option<CheatKind>,
    pub raw_fields: BTreeMap<String, String>,
    pub source_file: String,
    pub source_index: usize,
    pub source_revision: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "camelCase", tag = "type")]
#[cfg_attr(
    feature = "typescript-types",
    ts(rename_all = "camelCase", tag = "type")
)]
pub enum CheatResolution {
    RomBakeable { writes: Vec<CheatWrite> },
    Unsupported { reason: String },
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct ClassifiedCheatRecord {
    pub record: CheatRecord,
    pub resolution: CheatResolution,
    pub detected_kind: Option<CheatKind>,
    /// The record's raw code split into individual codes by `split_for_kind`,
    /// so the webapp never re-implements the splitting rules.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub codes: Option<Vec<String>>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct CheatWriteConflict {
    pub first_id: String,
    pub second_id: String,
    pub offset: usize,
    pub first_value: u8,
    pub second_value: u8,
}

/// Every subcode decodes to an address that is not cartridge ROM.
const REASON_RUNTIME: &str = "the code targets runtime memory";
/// Some subcodes of one record are ROM and some are runtime memory; the record
/// only works as a unit, so none of it is baked.
const REASON_MIXED: &str = "linked subcodes target runtime memory";
const REASON_PARAMETER: &str = "the entry needs a parameter value";
const REASON_STRUCTURED: &str = "the entry is a structured runtime memory entry";

/// The Z80 Sega systems map cartridge ROM below $C000; $C000 and up is work RAM.
pub(crate) const SEGA8_RAM_START: u32 = 0xC000;

/// The 68k systems store multi-byte values big-endian.
pub(crate) const fn uses_big_endian_words(system: CheatSystem) -> bool {
    matches!(system, CheatSystem::Genesis | CheatSystem::Sega32x)
}

/// Split a raw input into individual codes. Cheat lists are commonly joined
/// with `+`, newlines, commas, or spaces; each piece is one code. (Intra-code
/// separators like the Game Genie `-` or the GameShark `:` are kept and handled
/// by [`normalize`].)
pub fn split_codes(input: &str) -> Vec<&str> {
    input
        .split(|c: char| c == '+' || c == ',' || c == ';' || c.is_whitespace())
        .map(str::trim)
        .filter(|piece| !piece.is_empty())
        .collect()
}

/// Split Xploder lines while keeping the words that make one code together.
/// A four-word GBA ROM-patch code stays together as one item.
pub fn split_xploder_codes(input: &str) -> Vec<String> {
    let mut codes = Vec::new();
    let tokens = input
        .split(|character: char| matches!(character, '+' | ',' | ';') || character.is_whitespace())
        .filter(|token| !token.is_empty())
        .collect::<Vec<_>>();
    let mut index = 0;
    while index < tokens.len() {
        if index + 3 < tokens.len()
            && tokens[index].len() == 8
            && tokens[index + 1].len() == 8
            && tokens[index + 2].len() == 8
            && tokens[index + 3].len() == 8
            && tokens[index].eq_ignore_ascii_case("00000000")
            && is_gba_rom_patch_word(tokens[index + 1])
            && tokens[index + 3].eq_ignore_ascii_case("00000000")
        {
            codes.push(format!(
                "{}{}{}{}",
                tokens[index],
                tokens[index + 1],
                tokens[index + 2],
                tokens[index + 3]
            ));
            index += 4;
            continue;
        }
        if index + 1 < tokens.len()
            && tokens[index].len() == 8
            && (tokens[index + 1].len() == 4 || tokens[index + 1].len() == 8)
        {
            codes.push(format!("{}{}", tokens[index], tokens[index + 1]));
            index += 2;
            continue;
        }
        codes.push(tokens[index].to_owned());
        index += 1;
    }
    codes
}

/// Split one raw block into its individual codes the way the engine reads it:
/// GBA Action Replay / GameShark blocks stay whole (their words decode as one
/// stream), Xploder codes re-join their word pairs, and everything else splits
/// on `+`, `,`, `;`, and whitespace. `kind` is the explicit or hinted code kind;
/// `None` means auto-detect, which follows the system. The webapp reads this
/// answer from the `cheat` command instead of splitting on its own.
pub fn split_for_kind(raw: &str, system: CheatSystem, kind: Option<CheatKind>) -> Vec<String> {
    if kind.is_some_and(CheatKind::is_gba_action_replay) {
        let block = raw.trim();
        return if block.is_empty() {
            Vec::new()
        } else {
            vec![block.to_owned()]
        };
    }
    let use_xploder = kind == Some(CheatKind::Xploder)
        || (kind.is_none()
            && matches!(
                system,
                CheatSystem::GameBoyAdvance | CheatSystem::PlayStation
            ));
    if use_xploder {
        split_xploder_codes(raw)
    } else {
        split_codes(raw).into_iter().map(str::to_owned).collect()
    }
}

fn is_gba_rom_patch_word(token: &str) -> bool {
    token.len() == 8
        && matches!(
            token.as_bytes(),
            [b'1', b'8', ..]
                | [b'1', b'a' | b'A', ..]
                | [b'1', b'c' | b'C', ..]
                | [b'1', b'e' | b'E', ..]
        )
}

/// Strip intra-code separators and upper-case a single code for decoding. Note
/// `+` is NOT stripped here - it separates codes (see [`split_codes`]) - so a
/// stray `+` left in a single token surfaces as an invalid character rather
/// than silently merging two codes.
fn normalize(code: &str) -> String {
    code.chars()
        .filter(|c| !c.is_whitespace() && *c != '-' && *c != ':')
        .flat_map(|c| c.to_uppercase())
        .collect()
}

/// Build a coded validation error carrying the offending code text.
fn coded(code: &'static str, message: &'static str, offending: &str) -> RomWeaverError {
    RomWeaverError::ValidationCode(
        ValidationCodeError::new(code)
            .with_message(message)
            .with_field("code", offending.to_owned()),
    )
}

/// Parse a hexadecimal slice, reporting `message` under `cheat_bad_code`.
fn parse_hex(slice: &str, raw: &str, message: &'static str) -> Result<u32> {
    u32::from_str_radix(slice, 16).map_err(|_| coded("cheat_bad_code", message, raw))
}

/// Require a non-empty all-hexadecimal code, reporting `message` under `cheat_bad_code`.
fn require_hex(code: &str, raw: &str, message: &'static str) -> Result<()> {
    if code.is_empty() || !code.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return Err(coded("cheat_bad_code", message, raw));
    }
    Ok(())
}

/// Decode a single code with an explicit scheme.
pub fn decode(code: &str, system: CheatSystem, kind: CheatKind) -> Result<DecodedCode> {
    let normalized = normalize(code);
    tracing::trace!(target: "rom_weaver_cheats", raw = code, normalized = %normalized, ?system, ?kind, "decoding cheat code");
    let mut decoded = match kind {
        CheatKind::GameGenie => game_genie::decode(&normalized, system, code)?,
        CheatKind::ProActionReplay => action_replay::decode(&normalized, system, code)?,
        CheatKind::Xploder => xploder::decode(&normalized, system, code)?,
        CheatKind::ProActionRocky => pro_action_rocky::decode(&normalized, system, code)?,
        CheatKind::GoldFinger => gold_finger::decode(&normalized, system, code)?,
        kind => {
            let codes = decode_gba_codes(code, system, kind)?;
            if codes.len() != 1 {
                return Err(coded(
                    "cheat_bad_code",
                    "expected one ROM-patch operation",
                    code,
                ));
            }
            codes[0]
        }
    };
    // Game Boy Color uses the compatible Game Boy decoder, which emits its
    // base family. Retain the caller's selected database system in the result.
    decoded.system = system;
    tracing::debug!(
        target: "rom_weaver_cheats",
        raw = code,
        address = format_args!("{:06X}", decoded.address),
        value = format_args!("{:08X}", decoded.value),
        compare = ?decoded.compare,
        width = decoded.width,
        "decoded cheat code"
    );
    Ok(decoded)
}

pub(crate) fn decode_gba_codes(
    input: &str,
    system: CheatSystem,
    kind: CheatKind,
) -> Result<Vec<DecodedCode>> {
    if system != CheatSystem::GameBoyAdvance {
        return Err(coded(
            "cheat_bad_system",
            "GBA Action Replay codes need GBA as the code system",
            input,
        ));
    }
    gba_action_replay::decode_codes(input, kind)
}

/// Decode a single code, inferring the scheme from its shape.
///
/// Heuristics (documented per system): NES Game Genie codes use a restricted
/// letter alphabet, so any digit means Pro Action Replay; Genesis GameShark
/// codes are longer/colon-separated hex; Game Boy GameShark codes are 8 hex
/// digits where Game Genie codes are 6 or 9. SNES Game Genie and Pro Action
/// Replay are both 8 hex-ish chars and cannot be told apart reliably, so SNES
/// defaults to Game Genie - pass an explicit kind for SNES Pro Action Replay.
pub fn decode_auto(code: &str, system: CheatSystem) -> Result<DecodedCode> {
    let kind = infer_kind(code, &normalize(code), system);
    decode(code, system, kind)
}

/// `raw` still carries the `address:value` colon that `normalize` strips; on
/// the Sega systems that colon is the one signal that separates a raw memory
/// write from a Game Genie code of the same length.
fn infer_kind(raw: &str, normalized: &str, system: CheatSystem) -> CheatKind {
    let all_hex = !normalized.is_empty() && normalized.bytes().all(|b| b.is_ascii_hexdigit());
    let colon = raw.contains(':');
    match system {
        // GG uses A P Z L G I T Y E O X U K S V N - no decimal digits.
        CheatSystem::Nes => {
            if normalized.bytes().any(|b| b.is_ascii_digit()) {
                CheatKind::ProActionReplay
            } else {
                CheatKind::GameGenie
            }
        }
        // GB GG is 6 or 9 hex; GameShark is 8 hex.
        CheatSystem::GameBoy | CheatSystem::GameBoyColor => {
            if all_hex && normalized.len() == 8 {
                CheatKind::ProActionReplay
            } else {
                CheatKind::GameGenie
            }
        }
        // Genesis GG is 8 chars from a no-digit-ambiguity alphabet incl.
        // 0-9; GameShark is 10 hex (6 addr + 4 value) or colon-separated.
        CheatSystem::Genesis => {
            if colon || (all_hex && normalized.len() != 8) {
                CheatKind::ProActionReplay
            } else {
                CheatKind::GameGenie
            }
        }
        // 32X carts run the same Game Genie and GameShark devices as Genesis.
        CheatSystem::Sega32x => {
            if colon || (all_hex && normalized.len() != 8) {
                CheatKind::ProActionReplay
            } else {
                CheatKind::GameGenie
            }
        }
        // Sega 8-bit Pro Action Replay codes are 8 hex digits opening with
        // `00`; Game Genie codes are 6 or 9 digits.
        CheatSystem::MasterSystem | CheatSystem::GameGear | CheatSystem::Sg1000 => {
            if colon || (all_hex && normalized.len() == 8 && normalized.starts_with("00")) {
                CheatKind::ProActionReplay
            } else {
                CheatKind::GameGenie
            }
        }
        CheatSystem::Snes if normalized.len() == 14 => CheatKind::GoldFinger,
        CheatSystem::Snes => CheatKind::GameGenie,
        CheatSystem::GameBoyAdvance | CheatSystem::PlayStation => CheatKind::Xploder,
    }
}

/// Classify an understood decoded address without trying to map it to a file.
pub fn classify_decoded_code(layout: &RomLayout, decoded: &DecodedCode) -> CheatTarget {
    if layout.system != decoded.system {
        return CheatTarget::Unknown;
    }
    let address = decoded.address;
    match decoded.system {
        CheatSystem::Nes => {
            if address >= 0x8000 {
                CheatTarget::CartridgeRom
            } else {
                CheatTarget::RuntimeMemory
            }
        }
        CheatSystem::Snes => {
            if decoded.kind == CheatKind::GoldFinger {
                return CheatTarget::CartridgeRom;
            }
            let bank = (address >> 16) & 0xff;
            let low = address & 0xffff;
            let system_bank = bank <= 0x3f || (0x80..=0xbf).contains(&bank);
            if bank == 0x7e
                || bank == 0x7f
                || (system_bank && low < 0x2000)
                || (matches!(layout.mapping, Mapping::SnesLoRom) && low < 0x8000)
            {
                CheatTarget::RuntimeMemory
            } else {
                CheatTarget::CartridgeRom
            }
        }
        CheatSystem::Genesis | CheatSystem::Sega32x => {
            if address >= 0xe0_0000 {
                CheatTarget::RuntimeMemory
            } else {
                CheatTarget::CartridgeRom
            }
        }
        CheatSystem::GameBoy | CheatSystem::GameBoyColor => {
            if address < 0x8000 {
                CheatTarget::CartridgeRom
            } else {
                CheatTarget::RuntimeMemory
            }
        }
        CheatSystem::MasterSystem | CheatSystem::GameGear | CheatSystem::Sg1000 => {
            if address < SEGA8_RAM_START {
                CheatTarget::CartridgeRom
            } else {
                CheatTarget::RuntimeMemory
            }
        }
        CheatSystem::GameBoyAdvance => {
            if (0x0800_0000..0x0A00_0000).contains(&address) {
                CheatTarget::CartridgeRom
            } else {
                CheatTarget::RuntimeMemory
            }
        }
        CheatSystem::PlayStation => match layout.mapping {
            Mapping::PlayStationExe {
                load_address,
                data_bytes,
            } if address >= load_address
                && ((address - load_address) as usize)
                    .checked_add(decoded.width as usize)
                    .is_some_and(|end| end <= data_bytes) =>
            {
                CheatTarget::CartridgeRom
            }
            _ => CheatTarget::RuntimeMemory,
        },
    }
}

/// Common database placeholders need a value before the code can be decoded.
pub fn contains_parameter_placeholder(value: &str) -> bool {
    value.contains('?') || value.to_ascii_uppercase().contains("XX")
}

fn record_kind_hint(record: &CheatRecord) -> Option<CheatKind> {
    let field_hint = record
        .raw_fields
        .iter()
        .find(|(name, _)| matches!(name.as_str(), "kind" | "type" | "device" | "code_type"))
        .map(|(_, value)| value.as_str())
        .unwrap_or_default();
    if let Some(kind) = CheatKind::parse(field_hint) {
        return Some(kind);
    }
    let hint = format!("{field_hint} {}", record.source_file).to_ascii_lowercase();
    if hint.contains("pro action rocky") || hint.contains("pro-action-rocky") {
        return Some(CheatKind::ProActionRocky);
    }
    if hint.contains("gold finger") || hint.contains("gold-finger") || hint.contains("goldfinger") {
        return Some(CheatKind::GoldFinger);
    }
    if record.system == CheatSystem::GameBoyAdvance {
        let words = hint.replace('-', " ");
        let raw = words
            .split(|c: char| !c.is_ascii_alphanumeric())
            .any(|word| word == "raw");
        for device in ["action replay", "gameshark", "game shark"] {
            if words.contains(&format!("{device} v3")) {
                return Some(if raw {
                    CheatKind::ActionReplayV3Raw
                } else {
                    CheatKind::ActionReplayV3
                });
            }
            if words.contains(&format!("{device} v1")) || words.contains(&format!("{device} v2")) {
                return Some(if raw {
                    CheatKind::GameSharkV1Raw
                } else {
                    CheatKind::GameSharkV1
                });
            }
        }
    }
    if matches!(
        record.system,
        CheatSystem::GameBoyAdvance | CheatSystem::PlayStation
    ) && (hint.contains("action replay")
        || hint.contains("action-replay")
        || hint.contains("gameshark")
        || hint.contains("game shark")
        || hint.contains("xploder")
        || hint.contains("xplorer")
        || hint.contains("codebreaker")
        || hint.contains("code breaker"))
    {
        Some(CheatKind::Xploder)
    } else if hint.contains("game genie") || hint.contains("game-genie") {
        Some(CheatKind::GameGenie)
    } else if hint.contains("action replay")
        || hint.contains("action-replay")
        || hint.contains("gameshark")
        || hint.contains("game shark")
    {
        Some(CheatKind::ProActionReplay)
    } else if hint.contains("xploder")
        || hint.contains("xplorer")
        || hint.contains("codebreaker")
        || hint.contains("code breaker")
    {
        Some(CheatKind::Xploder)
    } else {
        None
    }
}

fn has_structured_runtime_semantics(record: &CheatRecord) -> bool {
    record.raw_fields.keys().any(|name| {
        matches!(
            name.as_str(),
            "address"
                | "value"
                | "handler"
                | "memory_search_size"
                | "address_bit_position"
                | "big_endian"
                | "repeat_count"
                | "repeat_add_to_address"
                | "repeat_add_to_value"
                | "condition"
                | "condition_type"
                | "condition_address"
                | "condition_value"
                | "activation"
        )
    })
}

fn code_has_parameter(record: &CheatRecord, value: &str) -> bool {
    let kind = record.code_kind.or_else(|| record_kind_hint(record));
    let gold_finger = record.system == CheatSystem::Snes
        && (kind == Some(CheatKind::GoldFinger)
            || (kind.is_none()
                && split_codes(value)
                    .iter()
                    .all(|code| normalize(code).len() == 14)));
    if gold_finger {
        // XX denotes unused Gold Finger data slots; the decoder validates their positions.
        return value.contains('?');
    }
    if game_genie_letters_include_x(record, value, kind) {
        // `X` is a real Game Genie letter here (GOZSXX), not a placeholder.
        tracing::trace!(id = %record.id, "treating X as Game Genie data, not a placeholder");
        return value.contains('?');
    }
    contains_parameter_placeholder(value)
}

/// NES and Genesis Game Genie alphabets contain `X`, so `XX` inside a code that
/// reads as Game Genie is data. Every other family writes `XX` for a hole.
fn game_genie_letters_include_x(
    record: &CheatRecord,
    value: &str,
    kind: Option<CheatKind>,
) -> bool {
    if !matches!(
        record.system,
        CheatSystem::Nes | CheatSystem::Genesis | CheatSystem::Sega32x
    ) {
        return false;
    }
    let codes = split_codes(value);
    !codes.is_empty()
        && codes.iter().all(|code| {
            kind.unwrap_or_else(|| infer_kind(code, &normalize(code), record.system))
                == CheatKind::GameGenie
        })
}

fn has_parameterized_executable_field(record: &CheatRecord) -> bool {
    record.raw_fields.iter().any(|(name, value)| {
        matches!(
            name.as_str(),
            "code"
                | "address"
                | "value"
                | "handler"
                | "memory_search_size"
                | "address_bit_position"
                | "big_endian"
                | "repeat_count"
                | "repeat_add_to_address"
                | "repeat_add_to_value"
                | "condition"
                | "condition_type"
                | "condition_address"
                | "condition_value"
                | "activation"
        ) && if name == "code" {
            code_has_parameter(record, value)
        } else {
            contains_parameter_placeholder(value)
        }
    })
}

/// Classify one named cheat as one unit. A record whose subcodes are not all
/// cartridge ROM writes is unsupported: the subcodes can depend on each other,
/// so a partial bake would change the cheat's meaning.
pub fn classify_record(rom: &[u8], record: &CheatRecord) -> ClassifiedCheatRecord {
    let mut classified = classify_record_resolution(rom, record);
    classified.codes = Some(split_for_kind(
        record.raw_code.as_deref().unwrap_or_default(),
        record.system,
        record.code_kind.or_else(|| record_kind_hint(record)),
    ));
    classified
}

fn classify_record_resolution(rom: &[u8], record: &CheatRecord) -> ClassifiedCheatRecord {
    let unsupported = |reason: &str, detected_kind: Option<CheatKind>| ClassifiedCheatRecord {
        record: record.clone(),
        resolution: CheatResolution::Unsupported {
            reason: reason.to_string(),
        },
        detected_kind,
        codes: None,
    };
    if has_parameterized_executable_field(record)
        || record
            .raw_code
            .as_deref()
            .is_some_and(|value| code_has_parameter(record, value))
    {
        return unsupported(REASON_PARAMETER, None);
    }
    if has_structured_runtime_semantics(record) {
        return unsupported(
            REASON_STRUCTURED,
            record.code_kind.or_else(|| record_kind_hint(record)),
        );
    }

    let Some(raw_code) = record.raw_code.as_deref() else {
        return unsupported("the entry has no native code", None);
    };

    let record_kind = record.code_kind.or_else(|| record_kind_hint(record));
    if let Some(kind) = record_kind.filter(|kind| kind.is_gba_action_replay()) {
        let result = decode_gba_codes(raw_code, record.system, kind).and_then(|codes| {
            let layout = RomLayout::detect(rom, record.system);
            let mut writes = Vec::new();
            for code in codes {
                writes.extend(resolve_writes(rom, &layout, &code)?);
            }
            Ok(writes)
        });
        return match result {
            Ok(writes) => ClassifiedCheatRecord {
                record: record.clone(),
                resolution: CheatResolution::RomBakeable { writes },
                detected_kind: Some(kind),
                codes: None,
            },
            Err(error) => unsupported(&error.to_string(), Some(kind)),
        };
    }
    let codes = split_for_kind(raw_code, record.system, record_kind);
    if codes.is_empty() {
        return unsupported("the entry has an empty native code", None);
    }

    let layout = RomLayout::detect(rom, record.system);
    let mut writes = Vec::new();
    let mut rom_count = 0usize;
    let mut runtime_count = 0usize;
    let mut detected_kind = None;
    for code in &codes {
        let mut hinted_kind = record_kind;
        let normalized = normalize(code);
        if hinted_kind.is_none()
            && record.system == CheatSystem::Snes
            && code.contains('-')
            && normalized.len() == 8
            && normalized.bytes().all(|byte| byte.is_ascii_hexdigit())
        {
            hinted_kind = Some(CheatKind::GameGenie);
        }
        if hinted_kind.is_none()
            && record.system == CheatSystem::Snes
            && normalized.len() == 8
            && normalized.bytes().all(|byte| byte.is_ascii_hexdigit())
        {
            let game_genie = decode(code, record.system, CheatKind::GameGenie);
            let action_replay = decode(code, record.system, CheatKind::ProActionReplay);
            match (game_genie, action_replay) {
                (Ok(game_genie), Ok(action_replay)) => {
                    let game_genie_target = classify_decoded_code(&layout, &game_genie);
                    let action_replay_target = classify_decoded_code(&layout, &action_replay);
                    // Both readings land in RAM, so the ambiguity does not
                    // matter: neither can be baked.
                    if game_genie_target == CheatTarget::RuntimeMemory
                        && action_replay_target == CheatTarget::RuntimeMemory
                    {
                        runtime_count += 1;
                        continue;
                    }
                    return unsupported(
                        "the SNES code is ambiguous between Game Genie and Action Replay",
                        None,
                    );
                }
                (Ok(decoded), Err(_)) | (Err(_), Ok(decoded)) => {
                    detected_kind = Some(decoded.kind);
                    match classify_decoded_code(&layout, &decoded) {
                        CheatTarget::CartridgeRom => match resolve_writes(rom, &layout, &decoded) {
                            Ok(resolved) => {
                                rom_count += 1;
                                writes.extend(resolved);
                                continue;
                            }
                            Err(error) => {
                                return unsupported(&error.to_string(), detected_kind);
                            }
                        },
                        CheatTarget::RuntimeMemory => {
                            runtime_count += 1;
                            continue;
                        }
                        CheatTarget::Unknown => {}
                    }
                }
                (Err(error), Err(_)) => {
                    return unsupported(&error.to_string(), None);
                }
            }
        }
        let decode_result = match hinted_kind {
            Some(kind) => decode(code, record.system, kind),
            None => decode_auto(code, record.system),
        };
        let decoded = match decode_result {
            Ok(decoded) => decoded,
            Err(error) => return unsupported(&error.to_string(), detected_kind),
        };
        detected_kind = match detected_kind {
            None => Some(decoded.kind),
            Some(kind) if kind == decoded.kind => Some(kind),
            Some(_) => None,
        };
        match classify_decoded_code(&layout, &decoded) {
            CheatTarget::CartridgeRom => match resolve_writes(rom, &layout, &decoded) {
                Ok(resolved) => {
                    rom_count += 1;
                    writes.extend(resolved);
                }
                Err(error) => return unsupported(&error.to_string(), detected_kind),
            },
            CheatTarget::RuntimeMemory => runtime_count += 1,
            CheatTarget::Unknown => {
                return unsupported(
                    "the decoded code does not match the selected system",
                    detected_kind,
                );
            }
        }
    }

    let resolution = match (rom_count > 0, runtime_count > 0) {
        (true, false) => CheatResolution::RomBakeable { writes },
        (false, true) => CheatResolution::Unsupported {
            reason: REASON_RUNTIME.to_string(),
        },
        (true, true) => CheatResolution::Unsupported {
            reason: REASON_MIXED.to_string(),
        },
        (false, false) => CheatResolution::Unsupported {
            reason: "the entry contains no codes".to_string(),
        },
    };
    ClassifiedCheatRecord {
        record: record.clone(),
        resolution,
        detected_kind,
        codes: None,
    }
}

/// Find differing byte writes. Equal overlaps are compatible and omitted.
///
/// Each entry carries its own [`CheatSystem`] because the byte order of a
/// multi-byte write decides which byte lands on which offset; comparing the
/// wrong bytes both misses real conflicts and misreports the values.
pub fn detect_write_conflicts(
    entries: &[(String, CheatSystem, Vec<CheatWrite>)],
) -> Vec<CheatWriteConflict> {
    use std::collections::BTreeMap;

    let mut seen: BTreeMap<usize, (String, u8)> = BTreeMap::new();
    let mut conflicts = Vec::new();
    for (id, system, writes) in entries {
        for write in writes {
            // An unsupported width cannot be applied either, so skipping it here
            // never hides a byte that reaches the ROM.
            let Ok(bytes) = write_bytes(write, *system) else {
                continue;
            };
            for (relative, value) in bytes.into_iter().enumerate() {
                let offset = write.offset + relative;
                match seen.get(&offset) {
                    Some((first_id, first_value)) if *first_value != value => {
                        conflicts.push(CheatWriteConflict {
                            first_id: first_id.clone(),
                            second_id: id.clone(),
                            offset,
                            first_value: *first_value,
                            second_value: value,
                        });
                    }
                    None => {
                        seen.insert(offset, (id.clone(), value));
                    }
                    _ => {}
                }
            }
        }
    }
    conflicts
}

/// Map a decoded code onto concrete ROM file writes, given the ROM's layout.
/// May return multiple writes when a compare byte matches several banks.
pub fn resolve_writes(
    rom: &[u8],
    layout: &RomLayout,
    decoded: &DecodedCode,
) -> Result<Vec<CheatWrite>> {
    layout::resolve_writes(rom, layout, decoded)
}

/// The exact bytes a write puts in the ROM, in the target system's byte order.
/// Callers MUST use this rather than re-deriving the byte order, so applying,
/// serializing, and conflict detection can never disagree about a write.
pub fn write_bytes(write: &CheatWrite, system: CheatSystem) -> Result<Vec<u8>> {
    let big_endian = uses_big_endian_words(system);
    let bytes = if big_endian {
        write.value.to_be_bytes()
    } else {
        write.value.to_le_bytes()
    };
    match write.width {
        1 => Ok(vec![write.value as u8]),
        2 | 3 => {
            let width = usize::from(write.width);
            let start = if big_endian { 4 - width } else { 0 };
            Ok(bytes[start..start + width].to_vec())
        }
        4 => Ok(bytes.to_vec()),
        other => Err(coded(
            "cheat_bad_code",
            "unsupported cheat write width",
            &other.to_string(),
        )),
    }
}

/// Apply resolved writes into a mutable ROM buffer in place.
pub fn apply_writes(rom: &mut [u8], system: CheatSystem, writes: &[CheatWrite]) -> Result<()> {
    for write in writes {
        let bytes = write_bytes(write, system)?;
        let end = write.offset.saturating_add(bytes.len());
        if end > rom.len() {
            return Err(coded(
                "cheat_offset_out_of_range",
                "resolved cheat offset is past the end of the ROM",
                &format!("offset={:#X} len={:#X}", write.offset, rom.len()),
            ));
        }
        rom[write.offset..end].copy_from_slice(&bytes);
        tracing::trace!(
            target: "rom_weaver_cheats",
            offset = format_args!("{:#X}", write.offset),
            value = format_args!("{:08X}", write.value),
            width = write.width,
            "applied cheat write"
        );
    }
    Ok(())
}

#[cfg(test)]
#[path = "tests.rs"]
mod cheats_tests;
