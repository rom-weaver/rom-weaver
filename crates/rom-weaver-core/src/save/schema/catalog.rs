use super::*;
use text::TextCodec;

// Literal catalog fields MUST share string allocation code to bound WASM size.
#[inline(never)]
fn catalog_field(id: &str, label: &str, offset: usize, storage: Storage) -> FieldDefinition {
    FieldDefinition::new(id.into(), label.into(), offset, storage)
}

fn scalar(offset: usize, storage: Storage) -> rules::Scalar {
    rules::Scalar {
        offset,
        storage,
        mask: None,
    }
}

/// A runtime that rejects any save failing `check`, and recognizes a save by it alone.
fn recognized_runtime(check: rules::Check) -> runtime::Runtime {
    runtime::Runtime {
        checks: vec![check.clone()],
        recognition: Some(runtime::Recognition {
            checks: vec![check],
            reasons: vec![
                SaveRecognitionReason::SignatureValid,
                SaveRecognitionReason::ChecksumValid,
            ],
            confidence: SaveRecognitionConfidence::High,
            incomplete_confidence: None,
            selected_reason: true,
            empty_top_level_reasons: false,
        }),
        ..Default::default()
    }
}

fn build(
    games: Vec<GameDefinition>,
    codecs: BTreeMap<String, TextCodec>,
    require_selection: bool,
) -> Vec<SchemaSaveHandler> {
    games
        .into_iter()
        .map(|mut game| {
            game.runtime.require_selection = require_selection;
            SchemaSaveHandler::new(game, codecs.clone()).expect("built-in save schema is valid")
        })
        .collect()
}

/// Builds one profile per game. Games with the same key share one field list.
///
/// `games` MUST have no fields. `fields` receives a game's index and returns its list. It runs once
/// per key, for the key's first game. Tests run it for every game and compare the lists, but not
/// the closures inside a field.
fn build_keyed_fields(
    games: Vec<(usize, GameDefinition)>,
    codecs: BTreeMap<String, TextCodec>,
    require_selection: bool,
    fields: &dyn Fn(usize) -> Vec<FieldDefinition>,
) -> Vec<SchemaSaveHandler> {
    let (keys, mut games): (Vec<_>, Vec<_>) = games.into_iter().unzip();
    let sources: Vec<usize> = keys
        .iter()
        .enumerate()
        .map(|(index, key)| keys.iter().position(|other| other == key).unwrap_or(index))
        .collect();
    debug_assert!(games.iter().all(|game| game.fields.is_empty()));
    #[cfg(test)]
    let variants = games.clone();
    for (index, game) in games.iter_mut().enumerate() {
        if sources[index] == index {
            game.fields = fields(index);
        }
    }
    let mut handlers = build(games, codecs.clone(), require_selection);
    for (index, &source) in sources.iter().enumerate() {
        let shared = handlers[source].clone();
        handlers[index].share_fields_of(&shared);
    }
    #[cfg(test)]
    for (index, mut game) in variants.into_iter().enumerate() {
        game.fields = fields(index);
        let own = build(vec![game], codecs.clone(), require_selection);
        handlers[index].assert_same_fields(&own[0]);
    }
    handlers
}

/// Like [`build_keyed_fields`], but every game shares one list.
fn build_shared_fields(
    games: Vec<GameDefinition>,
    codecs: BTreeMap<String, TextCodec>,
    require_selection: bool,
    fields: &dyn Fn(usize) -> Vec<FieldDefinition>,
) -> Vec<SchemaSaveHandler> {
    let games = games.into_iter().map(|game| (0, game)).collect();
    build_keyed_fields(games, codecs, require_selection, fields)
}

/// Builds one profile per memory card block and release of a PS1 game whose releases share a
/// layout. Releases are `(region, product)` pairs. `fields` receives a block, and `profile`
/// receives block, region, and product and leaves the fields empty.
fn build_block_releases(
    releases: &[(&str, &'static str)],
    codecs: BTreeMap<String, TextCodec>,
    fields: impl Fn(usize) -> Vec<FieldDefinition>,
    profile: impl Fn(usize, &str, &'static str) -> GameDefinition,
) -> Vec<SchemaSaveHandler> {
    (1..=playstation_card::BLOCKS)
        .flat_map(|block| {
            let games = releases
                .iter()
                .map(|(region, product)| profile(block, region, product))
                .collect();
            build_shared_fields(games, codecs.clone(), true, &|_| fields(block))
        })
        .collect()
}

// Maps `range` of an N64 save stored in native or 32-bit word-swapped order.
// `has_order(bytes, swapped)` returns whether the file is in the order that `swapped` names.
fn word_order_group(
    id: &str,
    range: std::ops::Range<usize>,
    has_order: fn(&[u8], bool) -> bool,
) -> layout::Group {
    let candidate = |swapped: bool| layout::Candidate {
        spans: range
            .clone()
            .map(|offset| layout::Span {
                logical_offset: offset,
                physical_offset: if swapped { offset ^ 3 } else { offset },
                length: 1,
            })
            .collect(),
        predicates: vec![rules::Condition::new(move |bytes| {
            Ok(has_order(bytes, swapped))
        })],
        ..Default::default()
    };
    layout::Group {
        id: id.into(),
        logical_offset: range.start,
        logical_length: range.len(),
        copies: layout::Copies::Fixed {
            candidates: vec![candidate(true), candidate(false)],
        },
        selection: layout::Selection::FirstValid,
        write: layout::WritePolicy::Selected,
        empty: Vec::new(),
        empty_if_no_signature: false,
    }
}

// One record group: the first valid candidate is read and receives the edit.
fn single_file_layout(logical_length: usize, candidates: Vec<layout::Candidate>) -> layout::Layout {
    file_layout(logical_length, layout::Copies::Fixed { candidates })
}

/// One record group that `copies` finds.
fn file_layout(logical_length: usize, copies: layout::Copies) -> layout::Layout {
    layout::Layout {
        groups: vec![layout::Group {
            id: "file".into(),
            logical_offset: 0,
            logical_length,
            copies,
            selection: layout::Selection::FirstValid,
            write: layout::WritePolicy::Selected,
            empty: Vec::new(),
            empty_if_no_signature: false,
        }],
    }
}

/// SharkPort exports store the 32 KiB of GBA SRAM in a 64 KiB payload.
const PADDED_GBA_SRAM_SIZE: usize = 0x10000;

/// Reads the first copy that `is_valid` accepts and writes edits to every copy. Fields use the
/// offsets of `copies[0]`.
fn backed_up_group(
    id: String,
    copies: &[usize],
    length: usize,
    is_valid: impl Fn(&[u8], usize) -> bool + Clone + Send + Sync + 'static,
) -> layout::Group {
    let candidates = copies
        .iter()
        .map(|&start| {
            let is_valid = is_valid.clone();
            layout::Candidate {
                spans: vec![layout::Span {
                    logical_offset: copies[0],
                    physical_offset: start,
                    length,
                }],
                predicates: vec![rules::Condition::new(move |bytes| {
                    Ok(is_valid(bytes, start))
                })],
                ..Default::default()
            }
        })
        .collect();
    layout::Group {
        id,
        logical_offset: copies[0],
        logical_length: length,
        copies: layout::Copies::Fixed { candidates },
        selection: layout::Selection::FirstValid,
        write: layout::WritePolicy::CloneSelectedToAll,
        empty: vec![0, 0xff],
        empty_if_no_signature: false,
    }
}

/// Recomputes `stored` only for a block that was valid before the edit.
fn valid_block_checksum_store(
    stored: rules::Scalar,
    is_valid: impl Fn(&[u8]) -> bool + Send + Sync + 'static,
    checksum: impl Fn(&[u8]) -> i64 + Send + Sync + 'static,
) -> rules::Store {
    rules::Store {
        when: None,
        destination: stored.clone(),
        value: rules::ReadValue::with_original(move |original, bytes| {
            if is_valid(original) {
                Ok(checksum(bytes))
            } else {
                stored.read(bytes)
            }
        }),
    }
}

/// The wrapping sum of the little-endian words.
fn le_word_sum(bytes: &[u8]) -> u32 {
    bytes.chunks_exact(4).fold(0, |sum, word| {
        sum.wrapping_add(u32::from_le_bytes([word[0], word[1], word[2], word[3]]))
    })
}

/// The field `slot_N.<id>`, labelled `Slot N: <label>` and shown only while `present` holds.
fn numbered_slot_field(
    number: usize,
    (id, label): (&str, &str),
    (offset, storage): (usize, Storage),
    present: rules::Condition,
) -> FieldDefinition {
    let mut field = catalog_field(
        &format!("slot_{number}.{id}"),
        &format!("Slot {number}: {label}"),
        offset,
        storage,
    );
    field.behavior.present_when = Some(present);
    field
}

/// Adds the words, carrying each overflow into the next addition. The last carry is dropped.
fn carried_word_sum(words: impl Iterator<Item = u16>) -> u16 {
    let (sum, _) = words.fold((0u16, false), |(sum, carry), word| {
        let (sum, first) = sum.overflowing_add(word);
        let (sum, second) = sum.overflowing_add(u16::from(carry));
        (sum, first || second)
    });
    sum
}

/// Warnings for a save made of `backed_up_group`s. `file` names one; `{slot}` becomes its number.
fn backed_up_recovery(file: &str) -> runtime::Recovery {
    let warning = |text: &str| {
        Some(runtime::RecoveryOutcome {
            state: SaveIntegrityState::ValidWithWarnings,
            disable_editing: false,
            issue: None,
            warning: Some(format!("{file} {text}")),
            field_warning: None,
            edit_error: None,
            parse_error: None,
            section_id: false,
        })
    };
    runtime::Recovery {
        no_valid: runtime::Failure {
            code: "save_checksum".into(),
            message: "no file has a valid checksum".into(),
        },
        incomplete: None,
        damaged: warning("has a damaged copy. The other copy is used."),
        unrecoverable: warning("is damaged, so it is not shown."),
        differing: None,
        active_group: true,
        zero_counter: true,
    }
}

// A fixed-size record at `base` is a candidate when it is the first record `owns` accepts and
// `valid` accepts its bytes (checksum or CRC).
fn tagged_record_candidate(
    base: usize,
    length: usize,
    record: usize,
    owns: impl Fn(&[u8], usize) -> bool + Send + Sync + 'static,
    valid: impl Fn(&[u8]) -> bool + Send + Sync + 'static,
) -> layout::Candidate {
    layout::Candidate {
        spans: vec![layout::Span {
            logical_offset: 0,
            physical_offset: base,
            length,
        }],
        predicates: vec![rules::Condition::new(move |bytes| {
            Ok(owns(bytes, record) && !(0..record).any(|prior| owns(bytes, prior)) && valid(bytes))
        })],
        ..Default::default()
    }
}

#[cfg(test)]
fn test_handler(
    schemas: fn() -> Vec<SchemaSaveHandler>,
    index: usize,
) -> (SchemaSaveHandler, SaveGameIdentity) {
    let handler = schemas().remove(index);
    let identity = handler.definitions().remove(0).identity;
    (handler, identity)
}

#[cfg(test)]
fn test_input(bytes: &[u8]) -> SaveDetectionInput {
    SaveDetectionInput {
        bytes: bytes.to_vec(),
        selected_game: None,
        rom_sha1: None,
    }
}

// The fields the handler at `index` shows, by ID.
#[cfg(test)]
fn test_values(
    schemas: fn() -> Vec<SchemaSaveHandler>,
    index: usize,
    bytes: &[u8],
) -> BTreeMap<String, SaveValue> {
    let (handler, identity) = test_handler(schemas, index);
    handler
        .parse(&test_input(bytes), &identity)
        .unwrap()
        .fields
        .into_iter()
        .map(|field| (field.id, field.value))
        .collect()
}

// Applies named edits to the handler at `index`; an unchanged save returns its input bytes.
#[cfg(test)]
fn test_run(
    schemas: fn() -> Vec<SchemaSaveHandler>,
    index: usize,
    input: &SaveDetectionInput,
    edits: &[(&str, SaveValue)],
) -> Result<Vec<u8>> {
    let (handler, identity) = test_handler(schemas, index);
    let edits: Vec<_> = edits
        .iter()
        .map(|(field, value)| SaveEdit {
            field: (*field).into(),
            value: value.clone(),
        })
        .collect();
    handler
        .apply(input, &identity, &edits, false)
        .map(|result| result.bytes.unwrap_or_else(|| input.bytes.clone()))
}

#[cfg(test)]
fn test_error_code<T: std::fmt::Debug>(result: Result<T>) -> String {
    match result {
        Err(crate::RomWeaverError::ValidationCode(error)) => error.code().to_owned(),
        other => panic!("expected a validation code error, got {other:?}"),
    }
}

#[cfg(test)]
fn changed_offsets(before: &[u8], after: &[u8]) -> Vec<usize> {
    assert_eq!(before.len(), after.len());
    (0..before.len())
        .filter(|offset| before[*offset] != after[*offset])
        .collect()
}

/// Asserts that writing every value of `current` beside `change` writes what `change` alone does.
/// Without a real change no store runs, so restating current values alone proves nothing.
#[cfg(test)]
fn assert_current_values_keep_bytes(
    run: impl Fn(&[u8], &[(&str, SaveValue)]) -> Result<Vec<u8>>,
    file: &[u8],
    current: &[(&str, SaveValue)],
    change: (&str, SaveValue),
) {
    let alone = run(file, std::slice::from_ref(&change)).unwrap();
    assert_ne!(alone, file, "the change must change the save");
    let mut all = current.to_vec();
    all.retain(|(id, _)| *id != change.0);
    all.push(change);
    assert_eq!(run(file, &all).unwrap(), alone);
}

// Single-byte store; `mask` limits the bits the value replaces.
fn byte_store(
    offset: usize,
    mask: Option<u32>,
    value: impl Fn(&[u8]) -> i64 + Send + Sync + 'static,
) -> rules::Store {
    byte_store_value(
        offset,
        mask,
        rules::ReadValue::new(move |bytes| Ok(value(bytes))),
    )
}

/// Refuses an edit that leaves `current` above `maximum`, unless the save already held that pair.
fn within_maximum(
    current: rules::Scalar,
    maximum: rules::Scalar,
    code: &'static str,
    message: &'static str,
) -> rules::Store {
    rules::Store {
        when: None,
        destination: current.clone(),
        value: rules::ReadValue::with_original(move |original, bytes| {
            let after = (current.read(bytes)?, maximum.read(bytes)?);
            let before = (current.read(original)?, maximum.read(original)?);
            if after.0 > after.1 && after != before {
                return Err(validation(code, message));
            }
            Ok(after.0)
        }),
    }
}

/// Writes an edited value to its copy too. An unedited value leaves the copy as it is.
fn copied_when_changed(source: rules::Scalar, copy: rules::Scalar) -> rules::Store {
    follow(source, copy, |_, value| Ok(value))
}

/// Like [`copied_when_changed`], but `update` derives the copy from the edited value.
fn follow(
    source: rules::Scalar,
    copy: rules::Scalar,
    update: impl Fn(&[u8], i64) -> Result<i64> + Send + Sync + 'static,
) -> rules::Store {
    rules::Store {
        when: None,
        destination: copy.clone(),
        value: rules::ReadValue::with_original(move |original, bytes| {
            let value = source.read(bytes)?;
            if value == source.read(original)? {
                copy.read(bytes)
            } else {
                update(bytes, value)
            }
        }),
    }
}

/// Refuses an edit that leaves only `blank` bytes in the name at `name`.
fn refuse_blank_name(
    name: std::ops::Range<usize>,
    blank: &'static [u8],
    code: &'static str,
) -> rules::Store {
    byte_store_from_original(name.start, None, move |original, bytes| {
        let edited = &bytes[name.clone()];
        if *edited != original[name.clone()] && edited.iter().all(|byte| blank.contains(byte)) {
            return Err(validation(code, "the name cannot be blank"));
        }
        Ok(edited[0].into())
    })
}

// Like `byte_store`, but the value also reads the save as it was before any edit, as
// `(original, edited)`.
fn byte_store_from_original(
    offset: usize,
    mask: Option<u32>,
    value: impl Fn(&[u8], &[u8]) -> Result<i64> + Send + Sync + 'static,
) -> rules::Store {
    byte_store_value(offset, mask, rules::ReadValue::with_original(value))
}

fn byte_store_value(offset: usize, mask: Option<u32>, value: rules::ReadValue) -> rules::Store {
    rules::Store {
        when: None,
        destination: rules::Scalar {
            offset,
            storage: Storage::U8,
            mask,
        },
        value,
    }
}

// Field IDs are built from this mapping, so changing it renames fields in every catalog game.
fn id_part(label: &str) -> String {
    let mut out = String::new();
    for ch in label.chars() {
        let ch = if ch == 'é' { 'e' } else { ch };
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
        } else if !out.ends_with('_') && !out.is_empty() {
            out.push('_');
        }
    }
    out.trim_end_matches('_').to_string()
}

// Packs a value from 0 to 99 into one binary-coded decimal byte.
fn bcd(value: i64) -> i64 {
    ((value / 10) << 4) | (value % 10)
}

// Decodes a packed BCD byte. A byte that is not valid BCD reads as its raw value, so one bad
// byte does not make the whole document unreadable.
fn bcd_or_raw(byte: u8) -> i64 {
    if byte >> 4 > 9 || byte & 15 > 9 {
        i64::from(byte)
    } else {
        i64::from(byte >> 4) * 10 + i64::from(byte & 15)
    }
}

// A 1 to 5 setting the game stores as 0 to 4 in one byte: reads add one, edits subtract one.
fn stored_plus_one(id: &str, label: &str, offset: usize) -> FieldDefinition {
    catalog_field(id, label, offset, Storage::U8)
        .min(1)
        .max(5)
        .behavior(field::FieldBehavior {
            read: Some(rules::ReadValue::new(move |bytes| {
                Ok(i64::from(bytes[offset]) + 1)
            })),
            on_edit: vec![byte_store(offset, None, move |bytes| {
                i64::from(bytes[offset]) - 1
            })],
            ..Default::default()
        })
}

struct Repetition {
    count: usize,
    start: usize,
    width: usize,
    base: usize,
    stride: usize,
    bit_stride: bool,
    prefix: &'static str,
}

impl Repetition {
    fn new(
        count: usize,
        start: usize,
        width: usize,
        base: usize,
        stride: usize,
        bit_stride: bool,
        prefix: &'static str,
    ) -> Self {
        Self {
            count,
            start,
            width,
            base,
            stride,
            bit_stride,
            prefix,
        }
    }
}

#[derive(Clone, Default)]
struct FieldScope {
    base: usize,
    bits: usize,
    bit_stride: bool,
    prefix: String,
    index: String,
    ordinal: usize,
    group: Option<String>,
    guards: Vec<field::ArrayGuard>,
}

impl FieldScope {
    // Repeated fields MUST share this construction code to bound WASM size.
    #[inline(never)]
    fn field(&self, id: &str, label: &str, offset: usize, storage: Storage) -> FieldDefinition {
        FieldDefinition {
            array_guards: self.guards.clone(),
            behavior: field::FieldBehavior {
                group: self.group.clone(),
                ..Default::default()
            },
            ..FieldDefinition::new(self.id(id), label.into(), self.offset(offset, 0), storage)
        }
    }
    // Bit fields MUST share the offset and bit initialization to bound WASM size.
    #[inline(never)]
    fn bit_field(&self, id: &str, label: &str, offset: usize, bit: u8) -> FieldDefinition {
        let mut field = self.field(id, label, offset, Storage::Bit);
        field.offset = self.offset(offset, bit);
        field.bit = Some(self.bit(bit));
        field
    }
    fn id(&self, suffix: &str) -> String {
        match (self.prefix.is_empty(), suffix.is_empty()) {
            (true, _) => suffix.into(),
            (_, true) => self.prefix.clone(),
            _ => format!("{}.{suffix}", self.prefix),
        }
    }

    fn offset(&self, offset: usize, bit: u8) -> usize {
        self.base + offset + (self.bits + if self.bit_stride { usize::from(bit) } else { 0 }) / 8
    }

    fn bit(&self, bit: u8) -> u8 {
        if self.bit_stride {
            ((self.bits + usize::from(bit)) % 8) as u8
        } else {
            bit
        }
    }

    fn address(&self) -> FieldAddress {
        FieldAddress {
            base: self.base,
            bits: self.bits,
            bit_stride: self.bit_stride,
        }
    }

    fn scalar(&self, offset: usize, storage: Storage, mask: Option<u32>) -> rules::Scalar {
        self.address().scalar(offset, storage, mask)
    }
}

#[derive(Clone, Copy)]
struct FieldAddress {
    base: usize,
    bits: usize,
    bit_stride: bool,
}

impl FieldAddress {
    // Catalog scalars MUST share their address and mask calculations to bound WASM size.
    #[inline(never)]
    fn scalar(self, offset: usize, storage: Storage, mask: Option<u32>) -> rules::Scalar {
        let bit = if self.bit_stride {
            let mask = mask.expect("bit arrays require a mask");
            assert!(mask.is_power_of_two(), "bit arrays require one-bit masks");
            mask.trailing_zeros() as usize
        } else {
            0
        };
        rules::Scalar {
            offset: self.base + offset + (self.bits + bit) / 8,
            storage,
            mask: if self.bit_stride {
                Some(1 << ((self.bits + bit) % 8))
            } else {
                mask
            },
        }
    }
}

fn extend_fields(
    fields: &mut Vec<FieldDefinition>,
    scope: &FieldScope,
    repetition: Repetition,
    build: fn(&FieldScope) -> Vec<FieldDefinition>,
) {
    for item in 0..repetition.count {
        let number = item + repetition.start;
        let index = format!("{number:0width$}", width = repetition.width);
        let mut child = FieldScope {
            base: scope.base + scope.bits / 8 + repetition.base,
            bits: item * repetition.stride,
            bit_stride: repetition.bit_stride,
            index,
            ordinal: item + 1,
            prefix: String::new(),
            group: scope.group.clone(),
            guards: scope.guards.clone(),
        };
        child.prefix = scope.id(repetition.prefix);
        fields.extend(build(&child));
    }
}

/// Wrapping sum and XOR of the little-endian 16-bit words in `range`.
fn sum_and_xor(bytes: &[u8], range: std::ops::Range<usize>) -> (u16, u16) {
    bytes[range]
        .chunks_exact(2)
        .map(|word| u16::from_le_bytes([word[0], word[1]]))
        .fold((0u16, 0u16), |(sum, xor), word| {
            (sum.wrapping_add(word), xor ^ word)
        })
}

/// Position of the first free entry, which holds item 0, in an inventory list.
fn free_item_entry(items: impl IntoIterator<Item = usize>) -> Result<usize> {
    items.into_iter().position(|item| item == 0).ok_or_else(|| {
        validation(
            "save_inventory_full",
            "the item list is full, so a new item cannot be added",
        )
    })
}

/// Checksum of the system block that starts every GBA Fire Emblem save.
fn fire_emblem_system_checksum(bytes: &[u8]) -> u16 {
    let (sum, xor) = sum_and_xor(bytes, 0..0x50);
    trace!(sum, xor, "fire emblem system checksum");
    sum.wrapping_add(xor)
}

/// Checksum of one GBA Fire Emblem save block: the sum in the low half, the XOR in the high half.
fn fire_emblem_block_checksum(bytes: &[u8], range: std::ops::Range<usize>) -> u32 {
    let (sum, xor) = sum_and_xor(bytes, range);
    trace!(sum, xor, "fire emblem block checksum");
    u32::from(sum) | (u32::from(xor) << 16)
}

fn read_at(bytes: &[u8], offset: i64, storage: Storage) -> Result<i64> {
    let offset =
        usize::try_from(offset).map_err(|_| invalid("save read offset is out of range"))?;
    rules::Scalar {
        offset,
        storage,
        mask: None,
    }
    .read(bytes)
}

pub(in crate::save) mod actraiser;
pub(in crate::save) mod advance_wars;
pub(in crate::save) mod agent_under_fire_gamecube;
pub(in crate::save) mod animal_crossing;
pub(in crate::save) mod animal_crossing_new_leaf;
pub(in crate::save) mod animal_crossing_wild_world;
pub(in crate::save) mod azure_dreams;
pub(in crate::save) mod banjo_kazooie;
pub(in crate::save) mod banjo_tooie;
pub(in crate::save) mod blast_corps;
pub(in crate::save) mod bomberman_64;
pub(in crate::save) mod builtin_pokemon_gen1;
pub(in crate::save) mod builtin_pokemon_gen2;
pub(in crate::save) mod builtin_pokemon_gen3;
pub(in crate::save) mod builtin_pokemon_gen4;
pub(in crate::save) mod builtin_pokemon_gen5;
pub(in crate::save) mod builtin_super_mario_world;
pub(in crate::save) mod builtin_zelda_alttp;
pub(in crate::save) mod capcom_gba_eeprom;
pub(in crate::save) mod castlevania;
pub(in crate::save) mod castlevania_aria_of_sorrow;
pub(in crate::save) mod castlevania_circle_of_the_moon;
pub(in crate::save) mod castlevania_ds;
pub(in crate::save) mod castlevania_harmony_of_dissonance;
mod checked_file;
pub(in crate::save) mod chrono_trigger;
pub(in crate::save) mod chrono_trigger_ds;
pub(in crate::save) mod crash_bandicoot;
pub(in crate::save) mod crystalis;
pub(in crate::save) mod ctr_crash_team_racing;
pub(in crate::save) mod diddy_kong_racing;
pub(in crate::save) mod dissidia_012_duodecim_final_fantasy;
pub(in crate::save) mod donkey_kong_64;
pub(in crate::save) mod donkey_kong_country;
pub(in crate::save) mod donkey_kong_country_2_diddy_s_kong_quest;
pub(in crate::save) mod donkey_kong_country_3_dixie_kong_s_double_trouble;
pub(in crate::save) mod donkey_kong_land;
pub(in crate::save) mod dragon_ball_z_budokai_tenkaichi_2_wii;
pub(in crate::save) mod dragon_quest_ds;
pub(in crate::save) mod dragon_quest_ix;
pub(in crate::save) mod dragon_quest_monsters_joker;
pub(in crate::save) mod dragon_quest_monsters_joker_2_professional;
pub(in crate::save) mod dragon_quest_vii;
pub(in crate::save) mod dragon_warrior;
pub(in crate::save) mod dragon_warrior_iii;
pub(in crate::save) mod dragon_warrior_iv;
mod dragon_warrior_log;
pub(in crate::save) mod dragon_warrior_monsters;
pub(in crate::save) mod earthbound;
pub(in crate::save) mod earthbound_beginnings;
pub(in crate::save) mod etrian_odyssey;
pub(in crate::save) mod f_zero;
pub(in crate::save) mod f_zero_maximum_velocity;
pub(in crate::save) mod f_zero_x;
pub(in crate::save) mod famicom_final_fantasy;
pub(in crate::save) mod final_fantasy_crystal_chronicles;
pub(in crate::save) mod final_fantasy_explorers;
pub(in crate::save) mod final_fantasy_ii;
pub(in crate::save) mod final_fantasy_iii;
pub(in crate::save) mod final_fantasy_iii_ds;
pub(in crate::save) mod final_fantasy_iv_ds;
pub(in crate::save) mod final_fantasy_iv_snes;
pub(in crate::save) mod final_fantasy_nes;
pub(in crate::save) mod final_fantasy_tactics_a2;
pub(in crate::save) mod final_fantasy_tactics_advance;
pub(in crate::save) mod final_fantasy_v;
pub(in crate::save) mod final_fantasy_vi;
pub(in crate::save) mod fire_emblem_path_of_radiance;
pub(in crate::save) mod fire_emblem_the_blazing_blade;
pub(in crate::save) mod fire_emblem_the_sacred_stones;
pub(in crate::save) mod game_and_watch_gallery_3;
pub(in crate::save) mod game_boy_camera;
pub(in crate::save) mod gamecube_card;
pub(in crate::save) mod gamecube_current_copy;
mod genesis_sram;
pub(in crate::save) mod gex_64_enter_the_gecko;
pub(in crate::save) mod golden_axe_warrior;
pub(in crate::save) mod golden_sun;
pub(in crate::save) mod goldeneye_007;
pub(in crate::save) mod gran_turismo;
#[cfg(test)]
mod gtc_real_saves;
pub(in crate::save) mod half_minute_hero;
pub(in crate::save) mod holy_magic_century;
pub(in crate::save) mod kid_icarus_uprising;
pub(in crate::save) mod kingdom_hearts_chain_of_memories;
pub(in crate::save) mod kirby_64;
pub(in crate::save) mod kirby_and_the_amazing_mirror;
pub(in crate::save) mod kirbys_adventure;
pub(in crate::save) mod kirbys_blowout_blast;
pub(in crate::save) mod knuckles_chaotix;
pub(in crate::save) mod konami_krazy_racers;
pub(in crate::save) mod kurukuru_kururin;
pub(in crate::save) mod landstalker;
pub(in crate::save) mod legend_of_zelda_a_link_between_worlds;
pub(in crate::save) mod legend_of_zelda_nes;
pub(in crate::save) mod legend_of_zelda_the_twilight_princess_wii;
pub(in crate::save) mod lufia;
pub(in crate::save) mod luigi_s_mansion;
pub(in crate::save) mod lylat_wars;
pub(in crate::save) mod mario_and_luigi_bowsers_inside_story;
pub(in crate::save) mod mario_kart_64;
pub(in crate::save) mod mario_kart_7;
pub(in crate::save) mod mario_kart_double_dash;
pub(in crate::save) mod mario_kart_ds;
pub(in crate::save) mod mario_party;
pub(in crate::save) mod mario_party_2;
pub(in crate::save) mod mario_party_gamecube;
mod marked_slots;
pub(in crate::save) mod marvel_vs_capcom_2_new_age_of_heroes;
mod matrix_software_ds;
pub(in crate::save) mod mega_man_battle_network;
pub(in crate::save) mod metroid_gba;
pub(in crate::save) mod metroid_ii;
pub(in crate::save) mod micro_machines_64_turbo;
pub(in crate::save) mod mission_impossible;
pub(in crate::save) mod muramasa_the_demon_blade;
pub(in crate::save) mod mystic_quest_legend;
pub(in crate::save) mod mystical_ninja_2_starring_goemon;
pub(in crate::save) mod mystical_ninja_starring_goemon;
mod nds_mirrored_block;
pub(in crate::save) mod new_super_mario_bros;
pub(in crate::save) mod ogre_battle_64;
pub(in crate::save) mod paper_mario;
pub(in crate::save) mod paper_mario_the_thousand_year_door;
pub(in crate::save) mod perfect_dark;
mod persona_records;
pub(in crate::save) mod phantasy_star;
pub(in crate::save) mod phantasy_star_ii;
pub(in crate::save) mod phantasy_star_iv;
pub(in crate::save) mod phantasy_star_online;
pub(in crate::save) mod pikmin;
pub(in crate::save) mod pikmin_2;
mod pikmin_slots;
pub(in crate::save) mod playstation_card;
pub(in crate::save) mod pokemon_3ds;
pub(in crate::save) mod pokemon_box;
pub(in crate::save) mod pokemon_colosseum;
mod pokemon_gamecube;
pub(in crate::save) mod pokemon_generation_i;
pub(in crate::save) mod pokemon_generation_ii;
pub(in crate::save) mod pokemon_mystery_dungeon_explorers;
pub(in crate::save) mod pokemon_mystery_dungeon_rescue_team;
mod pokemon_mystery_dungeon_team_name;
pub(in crate::save) mod pokemon_pinball;
pub(in crate::save) mod pokemon_snap;
pub(in crate::save) mod pokemon_trading_card_game;
pub(in crate::save) mod pokemon_xd;
#[cfg(test)]
mod ps1_action_support;
pub(in crate::save) mod ps1_breath_of_fire;
pub(in crate::save) mod ps1_chrono_cross;
pub(in crate::save) mod ps1_crash_bandicoot_2;
pub(in crate::save) mod ps1_final_fantasy;
pub(in crate::save) mod ps1_final_fantasy_ix;
pub(in crate::save) mod ps1_final_fantasy_tactics;
pub(in crate::save) mod ps1_kagero_deception_ii;
pub(in crate::save) mod ps1_resident_evil;
pub(in crate::save) mod ps1_silent_hill;
pub(in crate::save) mod ps1_single_block;
pub(in crate::save) mod ps1_tekken_obfuscated;
pub(in crate::save) mod ps1_tony_hawks_pro_skater_2;
pub(in crate::save) mod ps1_yugioh_forbidden_memories;
pub(in crate::save) mod ps2_007_agent_under_fire;
mod ps2_checksum;
pub(in crate::save) mod ps2_dead_or_alive_2;
pub(in crate::save) mod ps2_devil_may_cry;
pub(in crate::save) mod ps2_dot_hack;
pub(in crate::save) mod ps2_dragon_ball_z_budokai_tenkaichi_2;
pub(in crate::save) mod ps2_dragon_quest_the_journey_of_the_cursed_king;
pub(in crate::save) mod ps2_final_fantasy_x;
pub(in crate::save) mod ps2_grandia_ii;
pub(in crate::save) mod ps2_jak;
pub(in crate::save) mod ps2_kingdom_hearts;
pub(in crate::save) mod ps2_kingdom_hearts_ii;
pub(in crate::save) mod ps2_persona_3;
pub(in crate::save) mod ps2_persona_4;
pub(in crate::save) mod ps2_ratchet_and_clank;
pub(in crate::save) mod ps2_shin_megami_tensei_lucifer_s_call;
mod ps2_slots;
pub(in crate::save) mod ps2_soulcalibur_ii;
pub(in crate::save) mod ps2_the_bouncer;
pub(in crate::save) mod ps2_timesplitters_2;
pub(in crate::save) mod rare_eeprom;
pub(in crate::save) mod rayman_2_the_great_escape;
pub(in crate::save) mod resident_evil_zero;
pub(in crate::save) mod rhythm_heaven_megamix;
pub(in crate::save) mod rogue_legacy;
pub(in crate::save) mod rondo_of_blood;
pub(in crate::save) mod secret_of_evermore;
pub(in crate::save) mod secret_of_mana;
mod sega_cd_backup;
pub(in crate::save) mod seiken_densetsu_3;
pub(in crate::save) mod shining_force;
pub(in crate::save) mod shining_force_3;
pub(in crate::save) mod shining_force_cd;
pub(in crate::save) mod shining_force_ii;
pub(in crate::save) mod shining_in_the_darkness;
pub(in crate::save) mod shining_the_holy_ark;
pub(in crate::save) mod skies_of_arcadia_legends;
pub(in crate::save) mod snowboarding_1080;
pub(in crate::save) mod solatorobo_red_the_hunter;
pub(in crate::save) mod soleil;
pub(in crate::save) mod sonic_3;
pub(in crate::save) mod sonic_advance_series;
pub(in crate::save) mod sonic_adventure;
pub(in crate::save) mod sonic_adventure_2_battle;
pub(in crate::save) mod sonic_cd;
pub(in crate::save) mod sonic_rush;
mod soulcalibur_ii_cipher;
pub(in crate::save) mod soulcalibur_ii_gamecube;
pub(in crate::save) mod star_fox_adventures;
pub(in crate::save) mod stranded_kids;
pub(in crate::save) mod super_mario_64;
pub(in crate::save) mod super_mario_64_ds;
pub(in crate::save) mod super_mario_galaxy;
pub(in crate::save) mod super_mario_kart;
pub(in crate::save) mod super_mario_rpg;
pub(in crate::save) mod super_mario_sunshine;
pub(in crate::save) mod super_mario_world;
pub(in crate::save) mod super_metroid;
pub(in crate::save) mod super_monkey_ball;
pub(in crate::save) mod super_punch_out;
pub(in crate::save) mod super_smash_bros;
pub(in crate::save) mod super_smash_bros_brawl;
pub(in crate::save) mod super_smash_bros_melee;
pub(in crate::save) mod sword_of_vermilion;
pub(in crate::save) mod tactics_ogre_the_knight_of_lodis;
pub(in crate::save) mod tales_of_phantasia;
pub(in crate::save) mod tales_of_symphonia;
pub(in crate::save) mod theatrhythm_final_fantasy_curtain_call;
mod timesplitters_2_counters;
pub(in crate::save) mod timesplitters_2_gamecube;
pub(in crate::save) mod tomb_raider_ii_starring_lara_croft;
pub(in crate::save) mod tomodachi_collection;
pub(in crate::save) mod tony_hawk_s_skateboarding;
pub(in crate::save) mod ultima_quest_of_the_avatar;
pub(in crate::save) mod wario_land_3;
pub(in crate::save) mod wario_land_4;
pub(in crate::save) mod wario_land_ii;
pub(in crate::save) mod wario_land_super_mario_land_3;
pub(in crate::save) mod warioware_inc;
pub(in crate::save) mod wave_race_blue_storm;
pub(in crate::save) mod wwe_smackdown_vs_raw_2010;
pub(in crate::save) mod yoshis_island;
pub(in crate::save) mod yoshis_story;
pub(in crate::save) mod zelda_a_link_to_the_past;
pub(in crate::save) mod zelda_four_swords_adventures;
pub(in crate::save) mod zelda_gamecube_emulated;
pub(in crate::save) mod zelda_ii;
pub(in crate::save) mod zelda_links_awakening;
pub(in crate::save) mod zelda_majoras_mask;
pub(in crate::save) mod zelda_minish_cap;
pub(in crate::save) mod zelda_ocarina_of_time;
pub(in crate::save) mod zelda_oracle_of_ages;
pub(in crate::save) mod zelda_oracle_of_seasons;
pub(in crate::save) mod zelda_spirit_tracks;
pub(in crate::save) mod zelda_twilight_princess_gamecube;
pub(in crate::save) mod zelda_wind_waker;
pub(in crate::save) fn all() -> Vec<SchemaSaveHandler> {
    static CATALOG: std::sync::OnceLock<Vec<SchemaSaveHandler>> = std::sync::OnceLock::new();
    CATALOG
        .get_or_init(|| {
            let _shared_data = super::SharedData::start_catalog();
            let mut games = Vec::new();
            games.extend(builtin_pokemon_gen2::schemas());
            games.extend(builtin_pokemon_gen3::schemas());
            games.extend(builtin_pokemon_gen4::schemas());
            games.extend(builtin_zelda_alttp::schemas());
            games.extend(builtin_pokemon_gen1::schemas());
            games.extend(builtin_pokemon_gen5::schemas());
            games.extend(builtin_super_mario_world::schemas());
            games.extend(donkey_kong_country_2_diddy_s_kong_quest::schemas());
            games.extend(donkey_kong_country_3_dixie_kong_s_double_trouble::schemas());
            games.extend(donkey_kong_country::schemas());
            games.extend(final_fantasy_nes::schemas());
            games.extend(final_fantasy_tactics_advance::schemas());
            games.extend(legend_of_zelda_nes::schemas());
            games.extend(mario_party_2::schemas());
            games.extend(mario_party::schemas());
            games.extend(mario_party_gamecube::schemas());
            games.extend(wave_race_blue_storm::schemas());
            games.extend(zelda_four_swords_adventures::schemas());
            games.extend(pokemon_generation_i::schemas());
            games.extend(pokemon_generation_ii::schemas());
            games.extend(secret_of_evermore::schemas());
            games.extend(secret_of_mana::schemas());
            games.extend(solatorobo_red_the_hunter::schemas());
            games.extend(super_mario_64::schemas());
            games.extend(super_mario_kart::schemas());
            games.extend(super_mario_rpg::schemas());
            games.extend(super_mario_world::schemas());
            games.extend(super_metroid::schemas());
            games.extend(ultima_quest_of_the_avatar::schemas());
            games.extend(wario_land_super_mario_land_3::schemas());
            games.extend(zelda_ii::schemas());
            games.extend(zelda_a_link_to_the_past::schemas());
            games.extend(kirbys_adventure::schemas());
            games.extend(dragon_warrior::schemas());
            games.extend(dragon_warrior_iii::schemas());
            games.extend(dragon_warrior_iv::schemas());
            games.extend(dragon_warrior_monsters::schemas());
            games.extend(knuckles_chaotix::schemas());
            games.extend(f_zero::schemas());
            games.extend(game_and_watch_gallery_3::schemas());
            games.extend(capcom_gba_eeprom::schemas());
            games.extend(f_zero_x::schemas());
            games.extend(diddy_kong_racing::schemas());
            games.extend(lylat_wars::schemas());
            games.extend(mission_impossible::schemas());
            games.extend(final_fantasy_vi::schemas());
            games.extend(final_fantasy_iv_snes::schemas());
            games.extend(final_fantasy_v::schemas());
            games.extend(lufia::schemas());
            games.extend(seiken_densetsu_3::schemas());
            games.extend(yoshis_island::schemas());
            games.extend(mystic_quest_legend::schemas());
            games.extend(donkey_kong_land::schemas());
            games.extend(f_zero_maximum_velocity::schemas());
            games.extend(pokemon_trading_card_game::schemas());
            games.extend(stranded_kids::schemas());
            games.extend(wario_land_3::schemas());
            games.extend(zelda_oracle_of_ages::schemas());
            games.extend(zelda_oracle_of_seasons::schemas());
            games.extend(mario_kart_64::schemas());
            games.extend(mario_kart_double_dash::schemas());
            games.extend(actraiser::schemas());
            games.extend(chrono_trigger::schemas());
            games.extend(earthbound::schemas());
            games.extend(earthbound_beginnings::schemas());
            games.extend(super_punch_out::schemas());
            games.extend(sonic_3::schemas());
            games.extend(shining_force::schemas());
            games.extend(shining_force_ii::schemas());
            games.extend(soleil::schemas());
            games.extend(landstalker::schemas());
            games.extend(shining_in_the_darkness::schemas());
            games.extend(shining_force_cd::schemas());
            games.extend(sword_of_vermilion::schemas());
            games.extend(phantasy_star::schemas());
            games.extend(phantasy_star_ii::schemas());
            games.extend(phantasy_star_iv::schemas());
            games.extend(phantasy_star_online::schemas());
            games.extend(perfect_dark::schemas());
            games.extend(pikmin::schemas());
            games.extend(pikmin_2::schemas());
            games.extend(castlevania_aria_of_sorrow::schemas());
            games.extend(castlevania_circle_of_the_moon::schemas());
            games.extend(snowboarding_1080::schemas());
            games.extend(yoshis_story::schemas());
            games.extend(wario_land_ii::schemas());
            games.extend(zelda_links_awakening::schemas());
            games.extend(rondo_of_blood::schemas());
            games.extend(sonic_advance_series::schemas());
            games.extend(bomberman_64::schemas());
            games.extend(blast_corps::schemas());
            games.extend(blast_corps::controller_pak_schemas());
            games.extend(super_smash_bros::schemas());
            games.extend(ps1_single_block::schemas());
            games.extend(ogre_battle_64::schemas());
            games.extend(paper_mario::schemas());
            games.extend(zelda_ocarina_of_time::schemas());
            games.extend(zelda_majoras_mask::schemas());
            games.extend(zelda_gamecube_emulated::schemas());
            games.extend(castlevania::schemas());
            games.extend(wario_land_4::schemas());
            games.extend(konami_krazy_racers::schemas());
            games.extend(warioware_inc::schemas());
            games.extend(castlevania_harmony_of_dissonance::schemas());
            games.extend(advance_wars::schemas());
            games.extend(golden_sun::schemas());
            games.extend(golden_axe_warrior::schemas());
            games.extend(kurukuru_kururin::schemas());
            games.extend(zelda_minish_cap::schemas());
            games.extend(sonic_rush::schemas());
            games.extend(castlevania_ds::schemas());
            games.extend(etrian_odyssey::schemas());
            games.extend(mario_and_luigi_bowsers_inside_story::schemas());
            games.extend(wwe_smackdown_vs_raw_2010::schemas());
            games.extend(tomodachi_collection::schemas());
            games.extend(final_fantasy_tactics_a2::schemas());
            games.extend(super_mario_64_ds::schemas());
            games.extend(new_super_mario_bros::schemas());
            games.extend(mario_kart_ds::schemas());
            games.extend(final_fantasy_iii_ds::schemas());
            games.extend(final_fantasy_iv_ds::schemas());
            games.extend(chrono_trigger_ds::schemas());
            games.extend(dragon_quest_ds::schemas());
            games.extend(dragon_quest_monsters_joker::schemas());
            games.extend(dragon_quest_monsters_joker_2_professional::schemas());
            games.extend(game_boy_camera::schemas());
            games.extend(kingdom_hearts_chain_of_memories::schemas());
            games.extend(banjo_kazooie::schemas());
            games.extend(ps1_chrono_cross::schemas());
            games.extend(ps1_final_fantasy::schemas());
            games.extend(fire_emblem_the_blazing_blade::schemas());
            games.extend(metroid_gba::schemas());
            games.extend(metroid_ii::schemas());
            games.extend(kirby_and_the_amazing_mirror::schemas());
            games.extend(kirby_64::schemas());
            games.extend(mega_man_battle_network::schemas());
            games.extend(pokemon_pinball::schemas());
            games.extend(pokemon_mystery_dungeon_rescue_team::schemas());
            games.extend(pokemon_mystery_dungeon_explorers::schemas());
            games.extend(dragon_quest_ix::schemas());
            games.extend(fire_emblem_the_sacred_stones::schemas());
            games.extend(azure_dreams::schemas());
            games.extend(crash_bandicoot::schemas());
            games.extend(ps1_crash_bandicoot_2::schemas());
            games.extend(crystalis::schemas());
            games.extend(ctr_crash_team_racing::schemas());
            games.extend(gran_turismo::schemas());
            games.extend(tomb_raider_ii_starring_lara_croft::schemas());
            games.extend(tony_hawk_s_skateboarding::schemas());
            games.extend(ps1_tony_hawks_pro_skater_2::schemas());
            games.extend(mystical_ninja_2_starring_goemon::schemas());
            games.extend(mystical_ninja_2_starring_goemon::controller_pak_schemas());
            games.extend(goldeneye_007::schemas());
            games.extend(banjo_tooie::schemas());
            games.extend(donkey_kong_64::schemas());
            games.extend(pokemon_snap::schemas());
            games.extend(pokemon_colosseum::schemas());
            games.extend(pokemon_xd::schemas());
            games.extend(pokemon_box::schemas());
            games.extend(ps1_final_fantasy_ix::schemas());
            games.extend(ps1_final_fantasy_tactics::schemas());
            games.extend(ps1_kagero_deception_ii::schemas());
            games.extend(ps1_resident_evil::schemas());
            games.extend(ps1_breath_of_fire::schemas());
            games.extend(ps1_silent_hill::schemas());
            games.extend(tactics_ogre_the_knight_of_lodis::schemas());
            games.extend(tales_of_phantasia::schemas());
            games.extend(tales_of_symphonia::schemas());
            games.extend(holy_magic_century::schemas());
            games.extend(mystical_ninja_starring_goemon::schemas());
            games.extend(ps1_tekken_obfuscated::schemas());
            games.extend(ps1_yugioh_forbidden_memories::schemas());
            games.extend(shining_force_3::schemas());
            games.extend(shining_the_holy_ark::schemas());
            games.extend(rayman_2_the_great_escape::schemas());
            games.extend(micro_machines_64_turbo::schemas());
            games.extend(gex_64_enter_the_gecko::schemas());
            games.extend(skies_of_arcadia_legends::schemas());
            games.extend(zelda_wind_waker::schemas());
            games.extend(luigi_s_mansion::schemas());
            games.extend(super_monkey_ball::schemas());
            games.extend(super_mario_sunshine::schemas());
            games.extend(resident_evil_zero::schemas());
            games.extend(sonic_adventure_2_battle::schemas());
            games.extend(sonic_cd::schemas());
            games.extend(sonic_adventure::schemas());
            games.extend(star_fox_adventures::schemas());
            games.extend(soulcalibur_ii_gamecube::schemas());
            games.extend(timesplitters_2_gamecube::schemas());
            games.extend(super_smash_bros_melee::schemas());
            games.extend(agent_under_fire_gamecube::schemas());
            games.extend(zelda_twilight_princess_gamecube::schemas());
            games.extend(final_fantasy_crystal_chronicles::schemas());
            games.extend(final_fantasy_iii::schemas());
            games.extend(final_fantasy_ii::schemas());
            games.extend(animal_crossing::schemas());
            games.extend(animal_crossing_wild_world::schemas());
            games.extend(zelda_spirit_tracks::schemas());
            games.extend(fire_emblem_path_of_radiance::schemas());
            games.extend(paper_mario_the_thousand_year_door::schemas());
            games.extend(marvel_vs_capcom_2_new_age_of_heroes::schemas());
            games.extend(super_mario_galaxy::schemas());
            games.extend(dragon_ball_z_budokai_tenkaichi_2_wii::schemas());
            games.extend(rogue_legacy::schemas());
            games.extend(half_minute_hero::schemas());
            games.extend(dissidia_012_duodecim_final_fantasy::schemas());
            games.extend(theatrhythm_final_fantasy_curtain_call::schemas());
            games.extend(animal_crossing_new_leaf::schemas());
            games.extend(dragon_quest_vii::schemas());
            games.extend(final_fantasy_explorers::schemas());
            games.extend(kid_icarus_uprising::schemas());
            games.extend(kirbys_blowout_blast::schemas());
            games.extend(legend_of_zelda_a_link_between_worlds::schemas());
            games.extend(mario_kart_7::schemas());
            games.extend(rhythm_heaven_megamix::schemas());
            games.extend(pokemon_3ds::schemas());
            games.extend(super_smash_bros_brawl::schemas());
            games.extend(muramasa_the_demon_blade::schemas());
            games.extend(legend_of_zelda_the_twilight_princess_wii::schemas());
            games.extend(ps2_007_agent_under_fire::schemas());
            games.extend(ps2_dead_or_alive_2::schemas());
            games.extend(ps2_devil_may_cry::schemas());
            games.extend(ps2_jak::schemas());
            games.extend(ps2_ratchet_and_clank::schemas());
            games.extend(ps2_dot_hack::schemas());
            games.extend(ps2_dragon_ball_z_budokai_tenkaichi_2::schemas());
            games.extend(ps2_dragon_quest_the_journey_of_the_cursed_king::schemas());
            games.extend(ps2_final_fantasy_x::schemas());
            games.extend(ps2_grandia_ii::schemas());
            games.extend(ps2_kingdom_hearts::schemas());
            games.extend(ps2_kingdom_hearts_ii::schemas());
            games.extend(ps2_shin_megami_tensei_lucifer_s_call::schemas());
            games.extend(ps2_persona_3::schemas());
            games.extend(ps2_persona_4::schemas());
            games.extend(ps2_soulcalibur_ii::schemas());
            games.extend(ps2_the_bouncer::schemas());
            games.extend(ps2_timesplitters_2::schemas());
            games
        })
        .clone()
}

// Catalog choices MUST share this allocation loop to bound WASM size.
#[inline(never)]
fn choices(entries: &[(&str, i64)]) -> Vec<FieldChoice> {
    entries
        .iter()
        .map(|(name, value)| FieldChoice {
            name: (*name).into(),
            value: *value,
        })
        .collect()
}

/// A numbered save slot whose fields exist only while the slot holds any non-zero byte.
#[derive(Clone, Copy)]
struct OccupiedSlot {
    base: usize,
    number: usize,
    size: usize,
}

impl OccupiedSlot {
    fn is_occupied(&self, bytes: &[u8]) -> bool {
        bytes[self.base..self.base + self.size]
            .iter()
            .any(|byte| *byte != 0)
    }

    fn when_occupied(&self) -> rules::Condition {
        let slot = *self;
        rules::Condition::new(move |bytes| Ok(slot.is_occupied(bytes)))
    }

    fn field(&self, id: &str, label: &str, (offset, storage): (usize, Storage)) -> FieldDefinition {
        numbered_slot_field(
            self.number,
            (id, label),
            (self.base + offset, storage),
            self.when_occupied(),
        )
    }

    fn bit_field(&self, id: &str, label: &str, (offset, bit): (usize, u8)) -> FieldDefinition {
        self.field(id, label, (offset, Storage::Bit)).bit(bit)
    }

    /// An unsigned field limited to `0..=max`.
    fn byte(&self, id: &str, label: &str, offset: usize, max: i64) -> FieldDefinition {
        self.field(id, label, (offset, Storage::U8)).min(0).max(max)
    }

    /// A one-byte field limited to the choices' values.
    fn choice(
        &self,
        id: &str,
        label: &str,
        offset: usize,
        entries: &[(&str, i64)],
    ) -> FieldDefinition {
        let low = entries.iter().map(|(_, value)| *value).min().unwrap_or(0);
        let high = entries.iter().map(|(_, value)| *value).max().unwrap_or(0);
        self.field(id, label, (offset, Storage::U8))
            .choices(choices(entries))
            .min(low)
            .max(high)
    }
}

// Refuses an edit that leaves a zero byte before a filled one. Lists are `(start, length)`.
fn packed_list_check(code: &str, message: &str, lists: Vec<(usize, usize)>) -> rules::Check {
    rules::Check::new(code, message, move |bytes| {
        lists.iter().all(|&(start, length)| {
            bytes[start..start + length]
                .windows(2)
                .all(|pair| pair[0] != 0 || pair[1] == 0)
        })
    })
}

// Makes `field` a text field of `length` bytes and up to `max_chars` characters.
fn name_text(field: FieldDefinition, length: u8, max_chars: u8, codec: &str) -> FieldDefinition {
    field.length(length).text_codec(codec).presentation(
        field::Presentation::new(0, 0)
            .text_length(max_chars)
            .encoding(Some(codec)),
    )
}

// Expands `(first code, characters)` runs whose characters have consecutive codes.
fn glyph_runs(runs: &[(u32, &'static str)]) -> Vec<(char, u32)> {
    runs.iter()
        .flat_map(|&(first, run)| run.chars().zip(first..))
        .collect()
}

// Adds characters whose stored code is not their ASCII code.
fn with_glyphs(mut codec: text::TextCodec, extra: &[(char, u32)]) -> text::TextCodec {
    if let text::TextMapping::Table { glyphs, .. } = &mut codec.mapping {
        glyphs.extend(extra.iter().copied());
    }
    codec
}

/// Shows and allows editing `fields` only while `present` holds.
fn present_while(
    mut fields: Vec<FieldDefinition>,
    present: impl Fn(&[u8]) -> bool + Clone + Send + Sync + 'static,
) -> Vec<FieldDefinition> {
    let condition = rules::Condition::new(move |bytes| Ok(present(bytes)));
    for field in &mut fields {
        field.behavior.present_when = Some(condition.clone());
        field.behavior.editable_when = Some(condition.clone());
    }
    fields
}

/// Edit check that rejects an edited save when any `(current, maximum)` pair has the current value above the maximum.
fn capacity_check(message: String, pairs: Vec<(rules::Scalar, rules::Scalar)>) -> rules::Check {
    rules::Check {
        when: None,
        assert: rules::Condition::new(move |bytes| {
            for (current, maximum) in &pairs {
                if current.read(bytes)? > maximum.read(bytes)? {
                    return Ok(false);
                }
            }
            Ok(true)
        }),
        code: "save_resource_capacity".into(),
        message,
        section_id: None,
        warning: None,
    }
}

// Fixed-width arcade-style names store each permitted character as its ASCII code.
// Shorter names are padded with `fill`, and `terminated` names also end with a 0 byte
// whenever the field has room for one.
fn ascii_name_codec(
    characters: &str,
    max_chars: usize,
    fill: u32,
    terminated: bool,
    label: &str,
) -> text::TextCodec {
    let error = |code: &str, message: String| text::TextError {
        code: code.into(),
        message,
    };
    text::TextCodec {
        unit: text::TextUnit::U8,
        max_chars,
        max_units: None,
        terminators: if terminated { vec![0] } else { vec![] },
        skip: vec![],
        fill,
        trim_fill: false,
        write_terminator: terminated.then_some(0),
        lane: None,
        mapping: text::TextMapping::Table {
            ranges: vec![],
            glyphs: characters
                .chars()
                .map(|character| (character, u32::from(character)))
                .collect(),
            aliases: BTreeMap::new(),
        },
        decode_invalid: text::DecodeInvalid::Replacement { character: '?' },
        missing_terminator: text::MissingTerminator::Accept,
        errors: text::TextErrors {
            decode_invalid: error(
                "save_text_codec",
                format!("the save has unsupported {label} text"),
            ),
            encode_invalid: error(
                "save_name_charset",
                format!("the {label} contains a character the game cannot store"),
            ),
            missing_terminator: error("save_text_codec", format!("the {label} has no terminator")),
            too_long: error(
                "save_name_length",
                format!("the {label} is longer than {max_chars} characters"),
            ),
        },
        encode_transforms: vec![],
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn id_part_lowercases_collapses_separators_and_folds_e_acute() {
        assert_eq!(id_part("Yo-yo"), "yo_yo");
        assert_eq!(id_part("Pokémon  Flute!"), "pokemon_flute");
        assert_eq!(id_part("  Ring (1) "), "ring_1");
        assert_eq!(id_part("???"), "");
    }

    #[test]
    fn bcd_packs_two_decimal_digits() {
        assert_eq!(
            [bcd(0), bcd(9), bcd(10), bcd(59), bcd(99)],
            [0, 9, 0x10, 0x59, 0x99]
        );
    }
}
