mod container;
pub mod formats;
mod n64_container;
#[cfg(test)]
#[path = "../../tests/unit/n64_save_container.rs"]
mod n64_save_container;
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
pub mod schema;
#[cfg(test)]
#[path = "../../tests/unit/super_mario_world.rs"]
mod super_mario_world;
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

pub use container::{
    RAW_SAVE_FILE_EXTENSIONS, SaveContainer, SaveContainerKind, unwrap_save_container,
    unwrap_save_container_for,
};
pub use formats::{
    SaveFormatCandidate, SaveFormatDefinition, all_save_formats, candidate_save_formats,
};
use n64_container::{N64Device, N64Layout, N64Window};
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

    pub fn detect(&self, input: &SaveDetectionInput) -> SaveRecognition {
        if let Some(recognition) = self.detect_in_ps2_container(input) {
            return recognition;
        }
        let (_, input) = normalize_container_input(input);
        let recognition = self.detect_raw(input.as_ref());
        if !recognition.candidates.is_empty() {
            return recognition;
        }
        self.detect_in_n64_windows(input.as_ref())
            .unwrap_or(recognition)
    }

    /// Recognition over the saves of every catalog game in a PlayStation 2 container, so each one
    /// is a candidate. `None` when a game is selected, the input is no such container, or no game's
    /// save is recognized.
    fn detect_in_ps2_container(&self, input: &SaveDetectionInput) -> Option<SaveRecognition> {
        if input.selected_game.is_some() {
            return None;
        }
        let mut candidates: Vec<SaveGameCandidate> = Vec::new();
        for game in ps2_container::games_in(&input.bytes) {
            let selected = SaveDetectionInput {
                selected_game: Some(game.to_string()),
                ..input.clone()
            };
            candidates.extend(self.detect(&selected).candidates);
        }
        debug!(
            found = candidates.len(),
            "detected saves in a PlayStation 2 container"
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

    /// Recognition over every window of an N64 multi-device or word-swapped file. `None` when the
    /// file has no such layout or no window holds a recognized game.
    fn detect_in_n64_windows(&self, input: &SaveDetectionInput) -> Option<SaveRecognition> {
        let layout = N64Layout::of(&input.bytes)?;
        let mut candidates: Vec<SaveGameCandidate> = Vec::new();
        for window in layout.all_windows() {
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
        debug!(
            layout = layout.display_name(),
            found = candidates.len(),
            "detected saves in N64 windows"
        );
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
                    .find(|definition| definition.identity == *game)
                    .map(|definition| (handler, definition))
            })
            .ok_or_else(|| unsupported_game(&game.id))
    }

    pub fn parse(
        &self,
        input: &SaveDetectionInput,
        game: &SaveGameIdentity,
    ) -> Result<SaveDocument> {
        let (container, input) = normalize_container_input(input);
        let (handler, definition) = self.handler_for(game)?;
        let window = select_n64_window(handler, &definition, input.as_ref());
        let mut document = match &window {
            Some(selected) => handler.parse(&selected.input, game)?,
            None => handler.parse(input.as_ref(), game)?,
        };
        if let Some(container) = container {
            attach_container_warnings(&mut document.warnings, &container);
        }
        if let Some(selected) = &window {
            document.warnings.push(selected.warning());
        }
        Ok(document)
    }

    /// The bytes of `game`'s own save, with the wrapper removed. For an N64 multi-device or
    /// word-swapped file, only the game's window, in the game's byte order.
    pub fn raw_save(&self, input: &SaveDetectionInput, game: &SaveGameIdentity) -> Result<Vec<u8>> {
        let (_, input) = normalize_container_input(input);
        let (handler, definition) = self.handler_for(game)?;
        let bytes = match select_n64_window(handler, &definition, input.as_ref()) {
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
        let (container, input) = normalize_container_input(input);
        let (handler, definition) = self.handler_for(game)?;
        let window = select_n64_window(handler, &definition, input.as_ref());
        let mut result = match &window {
            Some(selected) => handler.apply(&selected.input, game, edits, dry_run)?,
            None => handler.apply(input.as_ref(), game, edits, dry_run)?,
        };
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

/// The part of an N64 save file a game edits, with that part's bytes as the game's input.
struct SelectedN64Window {
    layout: N64Layout,
    window: N64Window,
    input: SaveDetectionInput,
}

impl SelectedN64Window {
    fn warning(&self) -> String {
        format!(
            "the save is inside a {} file; the output keeps every byte outside the edited part",
            self.layout.display_name()
        )
    }
}

/// The catalog uses both ids for this platform.
const N64_PLATFORMS: [&str; 2] = ["n64", "nintendo-64"];

/// The first window of an N64 multi-device or word-swapped file that `handler` recognizes for
/// `definition`. `None` leaves the input to the handler as it is.
/// That includes a plain SRAM file the handler already recognizes.
fn select_n64_window(
    handler: &SchemaSaveHandler,
    definition: &SaveGameDefinition,
    input: &SaveDetectionInput,
) -> Option<SelectedN64Window> {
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
    let tried: Vec<SelectedN64Window> = layout
        .windows(device)
        .into_iter()
        .map(|window| SelectedN64Window {
            layout,
            input: with_bytes(window.read(&input.bytes)),
            window,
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
fn normalize_container_input(
    input: &SaveDetectionInput,
) -> (Option<SaveContainer>, Cow<'_, SaveDetectionInput>) {
    match unwrap_save_container_for(&input.bytes, input.selected_game.as_deref()) {
        Some((container, bytes)) => (
            Some(container),
            Cow::Owned(SaveDetectionInput {
                bytes,
                selected_game: input.selected_game.clone(),
                rom_sha1: input.rom_sha1.clone(),
            }),
        ),
        None => (None, Cow::Borrowed(input)),
    }
}

fn attach_container_warnings(warnings: &mut Vec<String>, container: &SaveContainer) {
    warnings.push(format!(
        "the save is inside a {} wrapper; the output keeps the wrapper",
        container.kind().display_name()
    ));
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
                "a save field can appear only once in an edit request",
            ));
        }
        let field = document
            .fields
            .iter()
            .find(|field| field.id == edit.field)
            .ok_or_else(|| {
                validation("save_field_unknown", "the requested save field is unknown")
            })?;
        if !field.editable {
            return Err(validation(
                "save_field_read_only",
                "the requested save field is read-only",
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
                "the requested value has the wrong type",
            ));
        }
        let integer = match edit.value {
            SaveValue::U32(value) => Some(i64::from(value)),
            SaveValue::I32(value) => Some(i64::from(value)),
            _ => None,
        };
        if integer.is_some_and(|value| {
            field.constraints.min.is_some_and(|min| value < min)
                || field.constraints.max.is_some_and(|max| value > max)
        }) {
            return Err(validation(
                "save_value_range",
                "the requested save value is outside its allowed range",
            ));
        }
        if let SaveValue::Text(value) = &edit.value
            && field
                .constraints
                .max_length
                .is_some_and(|max| value.chars().count() > usize::from(max))
        {
            return Err(validation(
                "save_name_length",
                "the requested text is too long",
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
                "the requested enum value is not allowed",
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
            .with_message(
                "the selected save game is unsupported; run `rom-weaver save list-games` to see the game ids",
            )
            .with_field("game", game_id),
    )
}

fn validation(code: &'static str, message: &'static str) -> RomWeaverError {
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
