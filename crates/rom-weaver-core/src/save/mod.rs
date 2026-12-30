mod container;
mod convert;
mod convert_cards;
pub mod formats;
mod gamecube_card;
mod lzari;
mod n64_container;
mod n64_convert;
#[cfg(test)]
#[path = "../../tests/unit/n64_save_container.rs"]
mod n64_save_container;
mod player;
#[cfg(test)]
#[path = "../../tests/unit/pokemon_gen1.rs"]
mod pokemon_gen1;
#[cfg(test)]
#[path = "../../tests/unit/pokemon_gen2.rs"]
mod pokemon_gen2;
#[cfg(test)]
#[path = "../../tests/unit/pokemon_gen3.rs"]
mod pokemon_gen3;
#[cfg(test)]
#[path = "../../tests/unit/pokemon_gen4.rs"]
mod pokemon_gen4;
#[cfg(test)]
#[path = "../../tests/unit/pokemon_gen5.rs"]
mod pokemon_gen5;
mod ps2_archive;
#[cfg(test)]
#[path = "../../tests/unit/ps2_catalog.rs"]
mod ps2_catalog;
#[cfg(test)]
#[path = "../../tests/unit/ps2_checksums.rs"]
mod ps2_checksums;
mod ps2_container;
#[cfg(test)]
#[path = "../../tests/unit/ps2_fixtures.rs"]
mod ps2_fixtures;
#[cfg(test)]
#[path = "../../tests/unit/ps2_save_container.rs"]
mod ps2_save_container;
mod ps2_writer;
#[cfg(test)]
#[path = "../../tests/unit/save_convert.rs"]
mod save_convert;
#[cfg(test)]
#[path = "../../tests/unit/save_layouts.rs"]
mod save_layouts;
pub mod schema;
#[cfg(test)]
#[path = "../../tests/unit/super_mario_world.rs"]
mod super_mario_world;
#[cfg(test)]
#[path = "../../tests/unit/vmu_fixtures.rs"]
mod vmu_fixtures;
#[cfg(test)]
#[path = "../../tests/unit/zelda_alttp.rs"]
mod zelda_alttp;

use std::borrow::Cow;
use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
#[cfg(feature = "typescript-types")]
use ts_rs::TS;

use tracing::{debug, trace};

use crate::{Result, RomWeaverError, ValidationCodeError};

use container::vmu_games;
pub use container::{
    RAW_SAVE_FILE_EXTENSIONS, SaveContainer, SaveContainerKind, is_vmu_image,
    unwrap_save_container, unwrap_save_container_for,
};
use convert::raw_extension;
pub use convert::{
    ConvertedSave, DEFAULT_SAVE_FILL, MAX_CONVERTED_SAVE_SIZE, SAVE_ROM_HEADER_SIZE,
    SaveConversion, SaveConvertInput, SaveConvertOptions, SaveLayout, convert_save,
};
pub use formats::{
    SaveFormatCandidate, SaveFormatDefinition, all_save_formats, candidate_save_formats,
};
use gamecube_card::GameCubeFile;
use n64_container::{N64Device, N64Layout, N64Window};
pub use player::SaveSystem;
pub use schema::SchemaSaveHandler;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "snake_case")]
pub struct SaveGameIdentity {
    pub id: String,
    pub name: String,
    pub family: String,
}

/// One file of a multi-file save, as a profile that edits only that file.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "snake_case")]
pub struct SaveGameFile {
    /// The game's display name, shared by every file profile of that game.
    pub game: String,
    pub number: u8,
}

/// A profile that is one choice among several for the same game, such as a region and card block.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "snake_case")]
pub struct SaveGameVariant {
    /// The game's display name, shared by every variant of that game.
    pub game: String,
    /// What tells this variant apart from the game's others, for example `USA, card block 3`.
    pub label: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "snake_case")]
pub struct SaveGameDefinition {
    pub identity: SaveGameIdentity,
    pub platform: String,
    pub save_format: String,
    pub save_format_name: String,
    pub handler_id: String,
    pub supported_save_sizes: Vec<u32>,
    pub known_rom_sha1: Vec<String>,
    pub file: Option<SaveGameFile>,
    pub variant: Option<SaveGameVariant>,
    #[serde(skip)]
    #[cfg_attr(feature = "typescript-types", ts(skip))]
    pub checksum_sizes: Vec<u16>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "snake_case")]
pub enum SaveRecognitionConfidence {
    Low,
    Medium,
    High,
}

pub type SaveConfidence = SaveRecognitionConfidence;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "snake_case")]
pub enum SaveRecognitionReason {
    ChecksumValid,
    SignatureValid,
    CounterUniform,
    SelectedGame,
    ChecksumMismatch,
    MissingSection,
    DuplicateSection,
    InvalidSignature,
    NonUniformCounter,
    WrongSize,
    UnsupportedLayout,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "snake_case")]
pub struct SaveGameCandidate {
    pub identity: SaveGameIdentity,
    /// The game's platform id, as in [`SaveGameDefinition::platform`].
    pub platform: String,
    pub confidence: SaveRecognitionConfidence,
    pub reasons: Vec<SaveRecognitionReason>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "snake_case")]
pub enum SaveRecognitionOutcome {
    Recognized { candidate: SaveGameCandidate },
    Ambiguous { candidates: Vec<SaveGameCandidate> },
    Unsupported { reasons: Vec<SaveRecognitionReason> },
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "snake_case")]
pub struct SaveRecognition {
    pub outcome: SaveRecognitionOutcome,
    pub candidates: Vec<SaveGameCandidate>,
    pub reasons: Vec<SaveRecognitionReason>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "snake_case")]
pub enum SaveIntegrityState {
    Valid,
    ValidWithWarnings,
    Invalid,
    PartiallyRecoverable,
    Unsupported,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "snake_case")]
pub struct SaveIntegrityIssue {
    pub code: String,
    pub message: String,
    pub section_id: Option<u8>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "snake_case")]
pub struct SaveIntegrity {
    pub state: SaveIntegrityState,
    pub issues: Vec<SaveIntegrityIssue>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "snake_case")]
pub struct SaveSection {
    pub id: u8,
    #[serde(skip)]
    #[cfg_attr(feature = "typescript-types", ts(skip))]
    pub physical_offset: u32,
    pub checksum_expected: u16,
    pub checksum_actual: u16,
    pub signature: u32,
    pub counter: u32,
    pub valid: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "snake_case")]
pub enum SaveValue {
    Text(String),
    U32(u32),
    I32(i32),
    Bool(bool),
    Enum(String),
    List(Vec<SaveValue>),
    Table(Vec<BTreeMap<String, SaveValue>>),
    Object(BTreeMap<String, SaveValue>),
}

pub type SaveFieldValue = SaveValue;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "snake_case")]
pub enum SaveFieldKind {
    Text,
    UnsignedInteger,
    SignedInteger,
    Boolean,
    Enum,
    ReadOnlyText,
    ReadOnlyInteger,
    BitfieldBoolean,
    List,
    Table,
    Object,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Default)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "snake_case")]
pub struct SaveConstraint {
    #[cfg_attr(feature = "typescript-types", ts(type = "number | null"))]
    pub min: Option<i64>,
    #[cfg_attr(feature = "typescript-types", ts(type = "number | null"))]
    pub max: Option<i64>,
    pub max_length: Option<u8>,
    pub choices: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "snake_case")]
pub struct SaveField {
    pub id: String,
    pub label: String,
    pub section_id: u8,
    #[serde(skip)]
    #[cfg_attr(feature = "typescript-types", ts(skip))]
    pub offset: u16,
    pub kind: SaveFieldKind,
    pub value: SaveValue,
    pub editable: bool,
    pub constraints: SaveConstraint,
    pub description: String,
    pub warnings: Vec<String>,
    pub step: Option<u32>,
    pub encoding: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "snake_case")]
pub struct SaveDocument {
    pub identity: SaveGameIdentity,
    pub active_slot: u8,
    pub counter: u32,
    pub integrity: SaveIntegrity,
    pub sections: Vec<SaveSection>,
    pub fields: Vec<SaveField>,
    pub platform: String,
    pub save_format: String,
    pub save_format_name: String,
    pub handler_id: String,
    pub save_size: u32,
    pub warnings: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "snake_case")]
pub struct SaveFieldChange {
    pub field: String,
    pub old_value: SaveValue,
    pub new_value: SaveValue,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "snake_case")]
pub struct SaveEdit {
    pub field: String,
    pub value: SaveValue,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "snake_case")]
pub struct SaveChangePreview {
    pub changes: Vec<SaveFieldChange>,
    pub changed: bool,
    pub touched_sections: Vec<u8>,
    pub output_valid: bool,
    pub integrity_recalculated: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "snake_case")]
pub struct SaveEditResult {
    pub preview: SaveChangePreview,
    pub bytes: Option<Vec<u8>>,
    pub document: SaveDocument,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript-types", derive(TS))]
#[serde(rename_all = "snake_case")]
pub struct SaveDetectionInput {
    pub bytes: Vec<u8>,
    pub selected_game: Option<String>,
    pub rom_sha1: Option<String>,
}

pub struct SaveGameRegistry {
    handlers: Vec<SchemaSaveHandler>,
}

impl Default for SaveGameRegistry {
    fn default() -> Self {
        Self {
            handlers: schema::catalog::all(),
        }
    }
}

impl SaveGameRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn with_handler(mut self, handler: SchemaSaveHandler) -> Self {
        self.handlers.push(handler);
        self
    }

    pub fn definitions(&self) -> Vec<SaveGameDefinition> {
        self.handlers
            .iter()
            .flat_map(|handler| handler.definitions())
            .collect()
    }

    pub fn generation_definitions(&self) -> Vec<SaveGameDefinition> {
        self.handlers
            .iter()
            .flat_map(|handler| {
                handler
                    .definitions()
                    .into_iter()
                    .filter(|definition| handler.supports_generation(&definition.identity))
                    .collect::<Vec<_>>()
            })
            .collect()
    }

    pub fn generate(&self, game_id: &str) -> Result<SaveDetectionInput> {
        for handler in &self.handlers {
            if let Some(definition) = handler
                .definitions()
                .into_iter()
                .find(|definition| definition.identity.id == game_id)
            {
                if !handler.supports_generation(&definition.identity) {
                    return Err(validation(
                        "save_generation_unsupported",
                        "fresh save generation is unsupported for this game; use an existing save as a template",
                    ));
                }
                let input = SaveDetectionInput {
                    bytes: handler.generate(&definition.identity)?,
                    selected_game: Some(game_id.to_string()),
                    rom_sha1: None,
                };
                let document = handler.parse(&input, &definition.identity)?;
                if !matches!(
                    document.integrity.state,
                    SaveIntegrityState::Valid | SaveIntegrityState::ValidWithWarnings
                ) {
                    return Err(validation(
                        "save_generation_invalid",
                        "the generated save failed its integrity checks",
                    ));
                }
                return Ok(input);
            }
        }
        Err(unsupported_game(game_id))
    }

    /// Fails with `save_game_unsupported`, naming the game, when no handler
    /// defines `game_id`.
    pub fn ensure_game_known(&self, game_id: &str) -> Result<()> {
        let known = self
            .handlers
            .iter()
            .flat_map(|handler| handler.definitions())
            .any(|definition| definition.identity.id == game_id);
        if known {
            return Ok(());
        }
        Err(unsupported_game(game_id))
    }

    /// Fails with `save_game_unsupported` for an unknown game, and with
    /// `save_game_directory_invalid` when a `<game>@<directory>` selection does not name a
    /// directory of a PlayStation 2 memory card that holds a save of that game.
    pub fn ensure_selection(&self, input: &SaveDetectionInput) -> Result<()> {
        let Some(selection) = input.selected_game.as_deref() else {
            return Ok(());
        };
        let (game, directory) = split_game_selection(selection);
        self.ensure_game_known(game)?;
        let Some(directory) = directory else {
            return Ok(());
        };
        let available = ps2_container::card_directories(&input.bytes, game);
        match available {
            Some(directories) if directories.iter().any(|name| name == directory) => Ok(()),
            Some(directories) => Err(directory_invalid(
                selection,
                format!(
                    "the memory card has no save of this game in directory \"{directory}\"; available directories: {}",
                    directories.join(", ")
                ),
            )),
            None => Err(directory_invalid(
                selection,
                "a directory can only be selected on a PlayStation 2 memory card".to_string(),
            )),
        }
    }

    /// A selection with a directory labels its candidates with that directory, so a later
    /// `parse` or `apply` on the candidate edits the same directory.
    pub fn detect(&self, input: &SaveDetectionInput) -> SaveRecognition {
        let recognition = self.detect_selection(input);
        let Some(selection) = input.selected_game.as_deref() else {
            return recognition;
        };
        match split_game_selection(selection).1 {
            Some(directory) => relabel_for_directory(recognition, selection, directory),
            None => recognition,
        }
    }

    fn detect_selection(&self, input: &SaveDetectionInput) -> SaveRecognition {
        if let Some(recognition) = self
            .detect_in_ps2_container(input)
            .or_else(|| self.detect_in_vmu(input))
        {
            return recognition;
        }
        let (_, input) = normalize_container_input(input, None);
        let recognition = self.detect_raw(input.as_ref());
        if !recognition.candidates.is_empty() {
            return recognition;
        }
        self.detect_in_windows(input.as_ref())
            .unwrap_or(recognition)
    }

    /// Recognition over the saves of every catalog game in a PlayStation 2 container, so each one
    /// is a candidate. `None` when a game is selected, the input is no such container, or no game's
    /// save is recognized.
    fn detect_in_ps2_container(&self, input: &SaveDetectionInput) -> Option<SaveRecognition> {
        if input.selected_game.is_some() {
            return None;
        }
        let exported = ps2_archive::to_psu(&input.bytes);
        let container = exported.as_ref().map_or(&input.bytes, |(_, psu)| psu);
        let mut candidates: Vec<SaveGameCandidate> = Vec::new();
        for (game, directories) in ps2_container::games_in(container) {
            let selections = match directories.as_slice() {
                [_] => vec![game.to_string()],
                _ => directories
                    .iter()
                    .map(|directory| format!("{game}@{directory}"))
                    .collect(),
            };
            for selection in selections {
                let selected = SaveDetectionInput {
                    selected_game: Some(selection),
                    ..input.clone()
                };
                candidates.extend(self.detect(&selected).candidates);
            }
        }
        debug!(
            found = candidates.len(),
            "detected saves in a PlayStation 2 container"
        );
        (!candidates.is_empty()).then(|| summarize_recognition(candidates, Vec::new()))
    }

    /// Like [`Self::detect_in_ps2_container`], for the games on a Dreamcast VMU image. Each save is
    /// detected without a selection, so its confidence is that of a card holding it alone.
    fn detect_in_vmu(&self, input: &SaveDetectionInput) -> Option<SaveRecognition> {
        if input.selected_game.is_some() {
            return None;
        }
        let mut candidates = Vec::new();
        for game in vmu_games(&input.bytes) {
            let Some((_, bytes)) = unwrap_save_container_for(&input.bytes, Some(game)) else {
                continue;
            };
            let save = SaveDetectionInput {
                bytes,
                ..input.clone()
            };
            let found = self.detect_raw(&save).candidates;
            candidates.extend(
                found
                    .into_iter()
                    .filter(|candidate| candidate.identity.id == game),
            );
        }
        debug!(
            found = candidates.len(),
            "detected saves on a Dreamcast VMU"
        );
        (!candidates.is_empty()).then(|| summarize_recognition(candidates, Vec::new()))
    }

    fn detect_raw(&self, input: &SaveDetectionInput) -> SaveRecognition {
        let mut candidates = Vec::new();
        let mut reasons = Vec::new();
        for handler in &self.handlers {
            let recognition = handler.recognize(input);
            candidates.extend(recognition.candidates);
            if let SaveRecognitionOutcome::Unsupported { reasons: values } = recognition.outcome {
                reasons.extend(values);
            }
        }
        summarize_recognition(candidates, reasons)
    }

    /// Whether Nintendo 64 SRAM or FlashRAM is in the console's byte order, or has each 32-bit word
    /// reversed. `None` when no game's own save rules tell the two apart.
    pub(super) fn is_n64_console_order(&self, bytes: &[u8]) -> Option<bool> {
        let reordered = |word: [usize; n64_container::WORD]| -> Vec<u8> {
            bytes
                .chunks_exact(n64_container::WORD)
                .flat_map(|chunk| word.map(|index| chunk[index]))
                .collect()
        };
        let reversed = reordered([3, 2, 1, 0]);
        // A game that also takes this order checks nothing, so its answer means nothing.
        let shuffled = reordered([1, 0, 3, 2]);
        let mut console = false;
        let mut emulator = false;
        for handler in &self.handlers {
            for definition in handler.definitions() {
                let fits = N64_PLATFORMS.contains(&definition.platform.as_str())
                    && definition
                        .supported_save_sizes
                        .contains(&(bytes.len() as u32));
                if !fits || accepts_save(handler, &definition, shuffled.clone()) {
                    continue;
                }
                let takes_plain = accepts_save(handler, &definition, bytes.to_vec());
                let takes_reversed = accepts_save(handler, &definition, reversed.clone());
                console |= takes_plain && !takes_reversed;
                emulator |= takes_reversed && !takes_plain;
            }
        }
        debug!(console, emulator, "checked the byte order of an N64 save");
        (console != emulator).then_some(console)
    }

    /// Recognition over every window of an N64 multi-device or word-swapped file, or over every file
    /// of a GameCube memory card. `None` when the input is neither or no window holds a recognized game.
    fn detect_in_windows(&self, input: &SaveDetectionInput) -> Option<SaveRecognition> {
        let windows = SaveWindow::all_of(&input.bytes)?;
        let mut candidates: Vec<SaveGameCandidate> = Vec::new();
        for window in windows {
            let window_input = SaveDetectionInput {
                bytes: window.read(&input.bytes),
                ..input.clone()
            };
            for candidate in self.detect_raw(&window_input).candidates {
                if !candidates
                    .iter()
                    .any(|seen| seen.identity == candidate.identity)
                {
                    candidates.push(candidate);
                }
            }
        }
        debug!(found = candidates.len(), "detected saves in windows");
        (!candidates.is_empty()).then(|| summarize_recognition(candidates, Vec::new()))
    }

    fn handler_for(
        &self,
        game: &SaveGameIdentity,
    ) -> Result<(&SchemaSaveHandler, SaveGameDefinition)> {
        self.handlers
            .iter()
            .find_map(|handler| {
                handler
                    .definitions()
                    .into_iter()
                    .find(|definition| definition.identity.id == split_game_selection(&game.id).0)
                    .map(|definition| (handler, definition))
            })
            .ok_or_else(|| unsupported_game(&game.id))
    }

    pub fn parse(
        &self,
        input: &SaveDetectionInput,
        game: &SaveGameIdentity,
    ) -> Result<SaveDocument> {
        let (container, input) = normalize_container_input(input, Some(&game.id));
        let (handler, definition) = self.handler_for(game)?;
        let window = select_window(handler, &definition, input.as_ref());
        let mut document = match &window {
            Some(selected) => handler.parse(&selected.input, &definition.identity)?,
            None => handler.parse(input.as_ref(), &definition.identity)?,
        };
        document.identity = game.clone();
        if let Some(container) = container {
            attach_container_warnings(&mut document.warnings, &container);
        }
        if let Some(selected) = &window {
            document.warnings.push(selected.warning());
        }
        Ok(document)
    }

    /// The bytes of `game`'s own save, with the wrapper removed. For an N64 multi-device or
    /// word-swapped file, only the game's window, in the game's byte order. For a GameCube memory
    /// card, the game's file as a `.gci`.
    pub fn raw_save(&self, input: &SaveDetectionInput, game: &SaveGameIdentity) -> Result<Vec<u8>> {
        let (_, input) = normalize_container_input(input, Some(&game.id));
        let (handler, definition) = self.handler_for(game)?;
        let bytes = match select_window(handler, &definition, input.as_ref()) {
            Some(selected) => selected.input.bytes,
            None => input.bytes.clone(),
        };
        debug!(game = %game.id, size = bytes.len(), "extracted the game's own save bytes");
        Ok(bytes)
    }

    pub fn apply(
        &self,
        input: &SaveDetectionInput,
        game: &SaveGameIdentity,
        edits: &[SaveEdit],
        dry_run: bool,
    ) -> Result<SaveEditResult> {
        let (container, input) = normalize_container_input(input, Some(&game.id));
        let (handler, definition) = self.handler_for(game)?;
        let window = select_window(handler, &definition, input.as_ref());
        let mut result = match &window {
            Some(selected) => {
                handler.apply(&selected.input, &definition.identity, edits, dry_run)?
            }
            None => handler.apply(input.as_ref(), &definition.identity, edits, dry_run)?,
        };
        result.document.identity = game.clone();
        if let Some(selected) = &window {
            result.document.warnings.push(selected.warning());
            if let Some(bytes) = result.bytes.take() {
                result.bytes = Some(selected.window.write(&input.bytes, &bytes));
            }
        }
        if let Some(container) = container {
            attach_container_warnings(&mut result.document.warnings, &container);
            if let Some(bytes) = result.bytes.take() {
                result.bytes = Some(container.wrap(&bytes)?);
            }
        }
        Ok(result)
    }
}

/// Splits a game selection into the game id and the optional `@<directory>` suffix that picks one
/// slot directory of a PlayStation 2 memory card.
pub fn split_game_selection(selection: &str) -> (&str, Option<&str>) {
    ps2_container::split_selection(selection)
}

fn relabel_for_directory(
    recognition: SaveRecognition,
    selection: &str,
    directory: &str,
) -> SaveRecognition {
    let (candidates, reasons) = match recognition.outcome {
        SaveRecognitionOutcome::Recognized { candidate } => (vec![candidate], Vec::new()),
        SaveRecognitionOutcome::Ambiguous { candidates } => (candidates, Vec::new()),
        SaveRecognitionOutcome::Unsupported { reasons } => (Vec::new(), reasons),
    };
    let relabeled = candidates
        .into_iter()
        .map(|mut candidate| {
            candidate.identity.id = selection.to_string();
            candidate.identity.name = format!("{} ({directory})", candidate.identity.name);
            candidate
        })
        .collect();
    summarize_recognition(relabeled, reasons)
}

fn summarize_recognition(
    candidates: Vec<SaveGameCandidate>,
    reasons: Vec<SaveRecognitionReason>,
) -> SaveRecognition {
    let outcome = match candidates.as_slice() {
        [candidate] => SaveRecognitionOutcome::Recognized {
            candidate: candidate.clone(),
        },
        [] => SaveRecognitionOutcome::Unsupported {
            reasons: reasons.clone(),
        },
        candidates => SaveRecognitionOutcome::Ambiguous {
            candidates: candidates.to_vec(),
        },
    };
    SaveRecognition {
        outcome,
        candidates,
        reasons,
    }
}

/// The part of a multi-save file that one game edits.
#[derive(Clone, Debug)]
enum SaveWindow {
    N64 {
        layout: N64Layout,
        window: N64Window,
    },
    GameCube(GameCubeFile),
}

impl SaveWindow {
    /// Every window of `bytes`, for detection without a chosen game. `None` when the file is one save.
    fn all_of(bytes: &[u8]) -> Option<Vec<Self>> {
        if let Some(layout) = N64Layout::of(bytes) {
            let windows = layout.all_windows().into_iter();
            return Some(windows.map(|window| Self::N64 { layout, window }).collect());
        }
        let (files, _) = gamecube_card::read_files(bytes)?;
        Some(files.into_iter().map(Self::GameCube).collect())
    }

    fn read(&self, file: &[u8]) -> Vec<u8> {
        match self {
            Self::N64 { window, .. } => window.read(file),
            Self::GameCube(entry) => entry.read(file),
        }
    }

    fn write(&self, file: &[u8], edited: &[u8]) -> Vec<u8> {
        match self {
            Self::N64 { window, .. } => window.write(file, edited),
            Self::GameCube(entry) => entry.write(file, edited),
        }
    }
}

/// The part of a file a game edits, with that part's bytes as the game's input.
struct SelectedWindow {
    window: SaveWindow,
    input: SaveDetectionInput,
    /// Names of the game's other files on the same card, which stay as they are.
    others: Vec<String>,
}

impl SelectedWindow {
    fn warning(&self) -> String {
        let container = match &self.window {
            SaveWindow::N64 { layout, .. } => layout.display_name(),
            SaveWindow::GameCube(_) => "GameCube memory card",
        };
        let mut warning = format!(
            "the save is inside a {container} file; the output keeps every byte outside the edited part"
        );
        if !self.others.is_empty() {
            warning.push_str(&format!(
                "; the card also holds {} of this game, which stay as they are (convert the card to gci to edit them)",
                self.others.join(", ")
            ));
        }
        warning
    }
}

/// The window of `input` that `handler` reads for `definition`, or `None` when the input is the
/// game's own save.
fn select_window(
    handler: &SchemaSaveHandler,
    definition: &SaveGameDefinition,
    input: &SaveDetectionInput,
) -> Option<SelectedWindow> {
    if N64_PLATFORMS.contains(&definition.platform.as_str()) {
        return select_n64_window(handler, definition, input);
    }
    if definition.platform == GAMECUBE_PLATFORM {
        return select_gamecube_file(handler, definition, input);
    }
    None
}

const GAMECUBE_PLATFORM: &str = "gamecube";

/// The first file of a GameCube memory card that `handler` recognizes for `definition`.
fn select_gamecube_file(
    handler: &SchemaSaveHandler,
    definition: &SaveGameDefinition,
    input: &SaveDetectionInput,
) -> Option<SelectedWindow> {
    let mut found = gamecube_card::read_files(&input.bytes)?
        .0
        .into_iter()
        .filter_map(|file| {
            let candidate = SaveDetectionInput {
                bytes: file.read(&input.bytes),
                selected_game: Some(definition.identity.id.clone()),
                rom_sha1: input.rom_sha1.clone(),
            };
            let recognized = matches!(
                handler.recognize(&candidate).outcome,
                SaveRecognitionOutcome::Recognized { .. }
            );
            recognized.then_some((file, candidate))
        });
    let (file, selected) = found.next()?;
    let others = found.map(|(file, _)| file.name(&input.bytes)).collect();
    Some(SelectedWindow {
        window: SaveWindow::GameCube(file),
        input: selected,
        others,
    })
}

/// The catalog uses both ids for this platform.
const N64_PLATFORMS: [&str; 2] = ["n64", "nintendo-64"];

/// Whether `handler` reads `bytes` as a sound save of `definition`.
fn accepts_save(
    handler: &SchemaSaveHandler,
    definition: &SaveGameDefinition,
    bytes: Vec<u8>,
) -> bool {
    let input = SaveDetectionInput {
        bytes,
        selected_game: Some(definition.identity.id.clone()),
        rom_sha1: None,
    };
    matches!(
        handler.recognize(&input).outcome,
        SaveRecognitionOutcome::Recognized { .. }
    ) && handler.parse(&input, &definition.identity).is_ok()
}

/// The first window of an N64 multi-device or word-swapped file that `handler` recognizes for
/// `definition`. `None` leaves the input to the handler as it is.
/// That includes a plain SRAM file the handler already recognizes.
fn select_n64_window(
    handler: &SchemaSaveHandler,
    definition: &SaveGameDefinition,
    input: &SaveDetectionInput,
) -> Option<SelectedWindow> {
    if !N64_PLATFORMS.contains(&definition.platform.as_str()) {
        return None;
    }
    let layout = N64Layout::of(&input.bytes)?;
    let save_size = *definition.supported_save_sizes.first()? as usize;
    let device = N64Device::of_game(&definition.save_format, save_size)?;
    let recognized = |candidate: &SaveDetectionInput| {
        matches!(
            handler.recognize(candidate).outcome,
            SaveRecognitionOutcome::Recognized { .. }
        )
    };
    // A game without signatures recognizes any bytes it is told to read.
    // Only a clean parse shows the bytes are in the right order and place.
    let usable = |candidate: &SaveDetectionInput| {
        recognized(candidate) && handler.parse(candidate, &definition.identity).is_ok()
    };
    let with_bytes = |bytes: Vec<u8>| SaveDetectionInput {
        bytes,
        selected_game: Some(definition.identity.id.clone()),
        rom_sha1: input.rom_sha1.clone(),
    };
    let swappable = layout == N64Layout::SwappableSram;
    if swappable && usable(&with_bytes(input.bytes.clone())) {
        trace!(game = %definition.identity.id, "SRAM reads without word swapping");
        return None;
    }
    let tried: Vec<SelectedWindow> = layout
        .windows(device)
        .into_iter()
        .map(|window| SelectedWindow {
            input: with_bytes(window.read(&input.bytes)),
            window: SaveWindow::N64 { layout, window },
            others: Vec::new(),
        })
        .filter(|selected| recognized(&selected.input))
        .collect();
    trace!(game = %definition.identity.id, windows = tried.len(), "recognized N64 windows");
    let clean = tried.iter().position(|selected| usable(&selected.input));
    // With no clean window, a multi-device file still reports the first window's own error.
    let chosen = clean.or_else(|| (!swappable && !tried.is_empty()).then_some(0))?;
    tried.into_iter().nth(chosen)
}

/// Remove a recognized save container so handlers receive raw save bytes.
/// `apply` restores the original wrapper around the edited bytes.
///
/// Without a selected game, `detected` (a game id, with its `@directory` on a PlayStation 2
/// card) picks which save of the container is read.
fn normalize_container_input<'a>(
    input: &'a SaveDetectionInput,
    detected: Option<&str>,
) -> (Option<SaveContainer>, Cow<'a, SaveDetectionInput>) {
    let selection = input.selected_game.as_deref().or(detected);
    match unwrap_save_container_for(&input.bytes, selection) {
        Some((container, bytes)) => (
            Some(container),
            Cow::Owned(SaveDetectionInput {
                bytes,
                selected_game: input
                    .selected_game
                    .as_deref()
                    .map(|selection| split_game_selection(selection).0.to_string()),
                rom_sha1: input.rom_sha1.clone(),
            }),
        ),
        None => (None, Cow::Borrowed(input)),
    }
}

fn attach_container_warnings(warnings: &mut Vec<String>, container: &SaveContainer) {
    let name = container.kind().display_name();
    warnings.push(match container.output_extension() {
        Some(extension) => {
            format!("the save is inside a {name} wrapper; the output is a .{extension} file")
        }
        None => format!("the save is inside a {name} wrapper; the output keeps the wrapper"),
    });
    warnings.extend(container.warnings().iter().cloned());
}

pub fn detect_save(input: &SaveDetectionInput) -> SaveRecognition {
    SaveGameRegistry::default().detect(input)
}

pub fn parse_save(input: &SaveDetectionInput, game: &SaveGameIdentity) -> Result<SaveDocument> {
    SaveGameRegistry::default().parse(input, game)
}

pub fn apply_save_edits(
    input: &SaveDetectionInput,
    game: &SaveGameIdentity,
    edits: &[SaveEdit],
    dry_run: bool,
) -> Result<SaveEditResult> {
    SaveGameRegistry::default().apply(input, game, edits, dry_run)
}

pub fn validate_save_edits(
    document: &SaveDocument,
    edits: &[SaveEdit],
) -> Result<SaveChangePreview> {
    let mut touched = Vec::new();
    let mut seen = std::collections::HashSet::new();
    let mut changes = Vec::with_capacity(edits.len());
    for edit in edits {
        if !seen.insert(&edit.field) {
            return Err(validation(
                "save_edit_conflict",
                format!(
                    "save field `{}` is set more than once; keep one value",
                    edit.field
                ),
            ));
        }
        let field = document
            .fields
            .iter()
            .find(|field| field.id == edit.field)
            .ok_or_else(|| {
                validation(
                    "save_field_unknown",
                    format!("this save has no field `{}`", edit.field),
                )
            })?;
        if !field.editable {
            return Err(validation(
                "save_field_read_only",
                format!("save field `{}` is read-only", edit.field),
            ));
        }
        let correct_kind = matches!(
            (&field.kind, &edit.value),
            (SaveFieldKind::Text, SaveValue::Text(_))
                | (SaveFieldKind::UnsignedInteger, SaveValue::U32(_))
                | (SaveFieldKind::SignedInteger, SaveValue::I32(_))
                | (SaveFieldKind::Boolean, SaveValue::Bool(_))
                | (SaveFieldKind::BitfieldBoolean, SaveValue::Bool(_))
                | (SaveFieldKind::Enum, SaveValue::Enum(_))
                | (SaveFieldKind::List, SaveValue::List(_))
                | (SaveFieldKind::Table, SaveValue::Table(_))
                | (SaveFieldKind::Object, SaveValue::Object(_))
        );
        if !correct_kind {
            return Err(validation(
                "save_value_kind",
                format!(
                    "the value for save field `{}` has the wrong type",
                    edit.field
                ),
            ));
        }
        let integer = match edit.value {
            SaveValue::U32(value) => Some(i64::from(value)),
            SaveValue::I32(value) => Some(i64::from(value)),
            _ => None,
        };
        let out_of_range = integer.filter(|value| {
            field.constraints.min.is_some_and(|min| *value < min)
                || field.constraints.max.is_some_and(|max| *value > max)
        });
        if let Some(value) = out_of_range {
            let limits = match (field.constraints.min, field.constraints.max) {
                (Some(min), Some(max)) => format!("from {min} to {max}"),
                (Some(min), None) => format!("at least {min}"),
                (None, Some(max)) => format!("at most {max}"),
                (None, None) => unreachable!("a value with no limits is in range"),
            };
            return Err(validation(
                "save_value_range",
                format!("save field `{}` must be {limits}, not {value}", edit.field),
            ));
        }
        if let SaveValue::Text(value) = &edit.value
            && let Some(max) = field.constraints.max_length
            && value.chars().count() > usize::from(max)
        {
            return Err(validation(
                "save_name_length",
                format!(
                    "save field `{}` holds at most {max} characters; `{value}` has {}",
                    edit.field,
                    value.chars().count()
                ),
            ));
        }
        if let SaveValue::Enum(value) = &edit.value
            && !field.constraints.choices.is_empty()
            && !field
                .constraints
                .choices
                .iter()
                .any(|choice| choice == value)
        {
            return Err(validation(
                "save_value_choice",
                format!(
                    "save field `{}` cannot be `{value}`; choose one of: {}",
                    edit.field,
                    field.constraints.choices.join(", ")
                ),
            ));
        }
        if !touched.contains(&field.section_id) {
            touched.push(field.section_id);
        }
        changes.push(SaveFieldChange {
            field: edit.field.clone(),
            old_value: field.value.clone(),
            new_value: edit.value.clone(),
        });
    }
    touched.sort_unstable();
    let changed = changes
        .iter()
        .any(|change| change.old_value != change.new_value);
    Ok(SaveChangePreview {
        changes,
        changed,
        touched_sections: touched,
        output_valid: true,
        integrity_recalculated: changed,
    })
}

fn unsupported_game(game_id: &str) -> RomWeaverError {
    RomWeaverError::ValidationCode(
        ValidationCodeError::new("save_game_unsupported")
            .with_message(format!(
                "save game `{game_id}` is not supported; run `rom-weaver save list-games` to see the game ids"
            ))
            .with_field("game", game_id),
    )
}

fn directory_invalid(selection: &str, message: String) -> RomWeaverError {
    RomWeaverError::ValidationCode(
        ValidationCodeError::new("save_game_directory_invalid")
            .with_message(message)
            .with_field("game", selection),
    )
}

fn validation(code: &'static str, message: impl Into<Cow<'static, str>>) -> RomWeaverError {
    RomWeaverError::ValidationCode(ValidationCodeError::new(code).with_message(message))
}

#[cfg(test)]
#[path = "../../tests/unit/save.rs"]
mod tests;

#[cfg(test)]
#[path = "../../tests/unit/schema_catalog_existing.rs"]
mod schema_catalog_existing_tests;

#[cfg(test)]
#[path = "../../tests/unit/schema_catalog_handheld.rs"]
mod schema_catalog_handheld_tests;

#[cfg(test)]
#[path = "../../tests/unit/schema_catalog_console.rs"]
mod schema_catalog_console_tests;
