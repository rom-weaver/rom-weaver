use super::ps2_slots::{checksum_store, slot_field, slot_group};
use super::*;
use rules::{ReadValue, Store};

// The save tags and the two banks of each save file follow OpenGOAL's decompilation (ISC).
// Bank header, checksum, and load tests:
// https://github.com/open-goal/jak-project/blob/042158f89b86d971186c1dce94d6b03ef32ee180/game/kernel/common/kmemcard.cpp
// Tag types and the values the load screen shows:
// https://github.com/open-goal/jak-project/blob/042158f89b86d971186c1dce94d6b03ef32ee180/goal_src/jak1/engine/game/game-save.gc
// https://github.com/open-goal/jak-project/blob/042158f89b86d971186c1dce94d6b03ef32ee180/goal_src/jak2/engine/game/game-save.gc
// Jak II ammunition limits, doubled by the ammo upgrade:
// https://github.com/open-goal/jak-project/blob/042158f89b86d971186c1dce94d6b03ef32ee180/goal_src/jak2/engine/game/fact-h.gc
const SLOTS: usize = 4;
const SIDES: usize = 2;
const HEADER: usize = 0x400;
/// A bank file is its header, data, footer, and padding.
const PADDING: usize = 0x1000;
const MAGIC: u32 = 0x1234_5678;
const CHECKSUM_XOR: u32 = 0xedd1_e666;
const CHECKSUM: usize = 4;
const MAGIC_AT: usize = 8;
/// The header's copy of the load screen values.
const PREVIEW: usize = 0x0c;
const SAVE_COUNT_COPY: usize = 0x3fc;
/// The load screen values in the save data.
const DATA_PREVIEW: usize = 0x10;
const NAME_TAG: usize = 0x50;
const NAME_TYPE: u16 = 100;
const CONTINUE_TYPE: u16 = 200;
/// Tag data is padded to this size.
const TAG: usize = 0x10;
/// The continue point name takes one to four padded rows.
const CONTINUE_ROWS: usize = 4;

/// One number in the save.
struct Value {
    id: &'static str,
    label: &'static str,
    /// Type and offset of its tag, with a one-row continue point name.
    tag: (u16, usize),
    /// Offset of the float from the tag.
    at: usize,
    /// Index of its copy among the load screen values.
    preview: Option<usize>,
    max: i64,
}

const fn value(id: &'static str, label: &'static str, tag: (u16, usize), max: i64) -> Value {
    Value {
        id,
        label,
        tag,
        at: 0,
        preview: None,
        max,
    }
}

const fn shown(preview: usize, value: Value) -> Value {
    Value {
        preview: Some(preview),
        ..value
    }
}

/// One of the four ammunition counts that follow the ammunition tag.
const fn ammo(index: usize, id: &'static str, label: &'static str, max: i64) -> Value {
    Value {
        at: TAG + index * 4,
        ..value(id, label, (216, 0x2d0), max)
    }
}

struct Game {
    id: &'static str,
    title: &'static str,
    data_size: usize,
    version: u32,
    continue_tag: usize,
    values: &'static [Value],
    summary: &'static str,
}

impl Game {
    const fn file_size(&self) -> usize {
        HEADER * 2 + self.data_size + PADDING
    }
}

const JAK_AND_DAXTER: Game = Game {
    id: "jak-and-daxter-ps2",
    title: "Jak and Daxter: The Precursor Legacy",
    data_size: 0x10000,
    version: 1,
    continue_tag: 0xb0,
    values: &[
        value("orbs", "Precursor orbs", (202, 0x110), 2000),
        shown(
            2,
            value(
                "orbs_collected",
                "Precursor orbs collected",
                (203, 0x120),
                2000,
            ),
        ),
        shown(1, value("power_cells", "Power cells", (206, 0xf0), 101)),
        shown(3, value("scout_flies", "Scout flies", (205, 0xe0), 112)),
    ],
    summary: "precursor orbs, power cells, and scout flies",
};

const JAK_II: Game = Game {
    id: "jak-ii-ps2",
    title: "Jak II",
    data_size: 0x20000,
    version: 3,
    continue_tag: 0x170,
    values: &[
        shown(
            2,
            value("precursor_orbs", "Precursor orbs", (208, 0x210), 9999),
        ),
        shown(1, value("skull_gems", "Skull gems", (218, 0x230), 9999)),
        value("dark_eco", "Dark eco", (211, 0x260), 100),
        ammo(0, "yellow_ammo", "Yellow ammo", 200),
        ammo(1, "red_ammo", "Red ammo", 100),
        ammo(2, "blue_ammo", "Blue ammo", 200),
        ammo(3, "dark_ammo", "Dark ammo", 10),
    ],
    summary: "precursor orbs, skull gems, dark eco, and ammunition",
};

/// The game's checksum over the words of `parts` in order.
fn checksum(parts: &[&[u8]]) -> u32 {
    parts
        .iter()
        .flat_map(|part| part.chunks_exact(4))
        .fold(0u32, |sum, word| {
            let carry = if sum & 0x8000_0000 == 0 { 0 } else { u32::MAX };
            (sum << 1) ^ carry ^ layout::read_u32(word, 0) ^ MAGIC
        })
        ^ CHECKSUM_XOR
}

/// The tag's type, element count, and element size.
fn tag_header(data: &[u8], tag: usize) -> (u16, u32, u16) {
    let half = |offset: usize| u16::from_le_bytes([data[offset], data[offset + 1]]);
    (
        half(tag + 14),
        layout::read_u32(data, tag + 8),
        half(tag + 12),
    )
}

/// Rows of the continue point name beyond its first. The tags up to it MUST be in place.
fn extra_rows(data: &[u8], game: &Game) -> Option<usize> {
    let (name_type, name_length, _) = tag_header(data, NAME_TAG);
    let (kind, length, size) = tag_header(data, game.continue_tag);
    let rows = (length as usize).div_ceil(TAG);
    let name_fits = name_type == NAME_TYPE && (1..=TAG as u32).contains(&name_length);
    let fits =
        name_fits && kind == CONTINUE_TYPE && size == 1 && (1..=CONTINUE_ROWS).contains(&rows);
    fits.then(|| rows - 1)
}

/// Whether `bank` passes the game's load tests and places tags where `extra` rows expect.
fn bank_valid(bank: &[u8], game: &Game, extra: usize) -> bool {
    let footer = HEADER + game.data_size;
    let data = &bank[HEADER..footer];
    let count = layout::read_u32(bank, 0);
    let copies = [SAVE_COUNT_COPY, footer, footer + SAVE_COUNT_COPY];
    let headers_match = layout::read_u32(bank, MAGIC_AT) == MAGIC
        && layout::read_u32(bank, footer + MAGIC_AT) == MAGIC
        && copies
            .iter()
            .all(|offset| layout::read_u32(bank, *offset) == count);
    let layout_matches = layout::read_u32(data, 4) == game.version
        && layout::read_u32(data, 8) as usize == game.data_size
        && extra_rows(data, game) == Some(extra)
        && game
            .values
            .iter()
            .all(|value| tag_header(data, value.tag.1 + extra * TAG).0 == value.tag.0);
    headers_match
        && layout_matches
        && layout::read_u32(bank, CHECKSUM) == layout::read_u32(bank, footer + CHECKSUM)
        && layout::read_u32(bank, CHECKSUM) == checksum(&[data])
}

/// The logical end of the continue point name's first row. Later rows move behind the data.
fn name_end(game: &Game) -> usize {
    HEADER + game.continue_tag + TAG * 2
}

fn candidate(game: &'static Game, slot: usize, side: usize, extra: usize) -> layout::Candidate {
    let size = game.file_size();
    let bank = (slot * SIDES + side) * size;
    let split = name_end(game);
    let footer = HEADER + game.data_size;
    let moved = extra * TAG;
    let span = |logical: usize, physical: usize, length: usize| layout::Span {
        logical_offset: slot * size + logical,
        physical_offset: bank + physical,
        length,
    };
    let mut spans = vec![span(0, 0, split), span(footer, footer, size - footer)];
    spans.push(span(split, split + moved, footer - split - moved));
    if moved > 0 {
        spans.push(span(footer - moved, split, moved));
    }
    layout::Candidate {
        spans,
        predicates: vec![rules::Condition::new(move |bytes| {
            Ok(bank_valid(&bytes[bank..bank + size], game, extra))
        })],
        counter: Some(scalar(bank, Storage::U32Le)),
        ..Default::default()
    }
}

/// Stores a slot's checksum in its header and footer. The edited data is summed in file order.
fn checksum_stores(game: &'static Game, slot: usize) -> [Store; 2] {
    let start = slot * game.file_size();
    let data = start + HEADER..start + HEADER + game.data_size;
    let footer = data.end;
    let split = start + name_end(game);
    [start + CHECKSUM, footer + CHECKSUM].map(|offset| {
        checksum_store(data.clone(), offset, move |bytes| {
            let data = &bytes[start + HEADER..footer];
            let moved = extra_rows(data, game).unwrap_or(0) * TAG;
            checksum(&[
                &bytes[start + HEADER..split],
                &bytes[footer - moved..footer],
                &bytes[split..footer - moved],
            ])
        })
    })
}

/// A float that holds a whole number, edited as an integer.
fn number(id: &str, label: &str, offset: usize, max: i64) -> FieldDefinition {
    let stored = scalar(offset, Storage::U32Le);
    let mut field = catalog_field(id, label, offset, Storage::U32Le)
        .min(0)
        .max(max);
    let read = stored.clone();
    field.behavior.read = Some(ReadValue::new(move |bytes| {
        Ok(i64::from(f32::from_bits(read.read(bytes)? as u32) as u32))
    }));
    let written = stored.clone();
    field
        .behavior
        .on_edit
        .push(Store::new(stored, move |bytes| {
            Ok(i64::from((written.read(bytes)? as f32).to_bits()))
        }));
    field
}

fn add_slot(definition: &mut GameDefinition, game: &'static Game, slot: usize) {
    let start = slot * game.file_size();
    let footer = start + HEADER + game.data_size;
    for value in game.values {
        let offset = start + HEADER + value.tag.1 + value.at;
        definition.fields.push(slot_field(
            slot,
            number(value.id, value.label, offset, value.max),
        ));
        let Some(index) = value.preview else {
            continue;
        };
        let copies = [
            start + HEADER + DATA_PREVIEW,
            start + PREVIEW,
            footer + PREVIEW,
        ];
        definition.runtime.after_edit.extend(copies.map(|copy| {
            copied_when_changed(
                scalar(offset, Storage::U32Le),
                scalar(copy + index * 4, Storage::U32Le),
            )
        }));
    }
    definition
        .runtime
        .after_edit
        .extend(checksum_stores(game, slot));
}

fn definition(game: &'static Game) -> GameDefinition {
    let size = game.file_size();
    let used = rules::Check::new(
        "jak_slot",
        "the memory card has no used save file of this game with a valid checksum",
        move |bytes| {
            (0..SLOTS).any(|slot| layout::read_u32(bytes, slot * size + MAGIC_AT) == MAGIC)
        },
    );
    let mut runtime = recognized_runtime(used);
    runtime.logical_size = Some(SLOTS * size);
    runtime.verifies_checksums = true;
    runtime.layout = Some(layout::Layout {
        groups: (0..SLOTS)
            .map(|slot| {
                let candidates = (0..SIDES)
                    .flat_map(|side| {
                        (0..CONTINUE_ROWS).map(move |extra| candidate(game, slot, side, extra))
                    })
                    .collect();
                slot_group(slot, size, candidates)
            })
            .collect(),
    });
    let mut definition = GameDefinition {
        runtime,
        description: format!(
            "Edits {} in each used save file of a PlayStation 2 save (memory card, .psu, or \
             .psv), in the newer of the file's two banks. Rewrites that bank's checksum. Requires \
             a game-made save.",
            game.summary
        ),
        ..GameDefinition::new(
            game.id.into(),
            format!("{} (PlayStation 2)", game.title),
            "playstation-2".into(),
            SLOTS * SIDES * size,
        )
    };
    for slot in 0..SLOTS {
        add_slot(&mut definition, game, slot);
    }
    definition
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(
        [&JAK_AND_DAXTER, &JAK_II].map(definition).into(),
        BTreeMap::new(),
        false,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    const FILE: usize = 0x11800;
    const FOOTER: usize = 0x10400;
    /// The footer copy of the header starts this far before the end of a bank file.
    const FOOTER_FROM_END: usize = FILE - FOOTER;

    /// What a game's fixture states on its own, apart from the profile under test.
    struct Fixture {
        /// Index of the game's handler in `schemas`.
        profile: usize,
        file_size: usize,
        data_size: u32,
        version: u32,
        continue_tag: usize,
        /// `(type, tag offset)` values with a short continue point name.
        tags: [(u16, usize); 4],
    }

    const JAK_AND_DAXTER_FIXTURE: Fixture = Fixture {
        profile: 0,
        file_size: FILE,
        data_size: 0x10000,
        version: 1,
        continue_tag: 0xb0,
        tags: [(202, 0x110), (203, 0x120), (206, 0xf0), (205, 0xe0)],
    };

    /// The layout `game-save.gc` documents, with the bank size inferred from Jak and Daxter.
    const JAK_II_FIXTURE: Fixture = Fixture {
        profile: 1,
        file_size: 0x21800,
        data_size: 0x20000,
        version: 3,
        continue_tag: 0x170,
        tags: [(208, 0x210), (218, 0x230), (211, 0x260), (216, 0x2d0)],
    };

    fn put(bytes: &mut [u8], offset: usize, value: u32) {
        bytes[offset..offset + 4].copy_from_slice(&value.to_le_bytes());
    }

    fn put_tag(data: &mut [u8], tag: usize, kind: u16, shape: (u32, u16)) {
        put(data, tag + 8, shape.0);
        data[tag + 12..tag + 14].copy_from_slice(&shape.1.to_le_bytes());
        data[tag + 14..tag + 16].copy_from_slice(&kind.to_le_bytes());
    }

    fn seal(bank: &mut [u8]) {
        let footer = bank.len() - FOOTER_FROM_END;
        let mut sum = 0u32;
        for word in bank[0x400..footer].chunks_exact(4) {
            let rotated = sum.rotate_left(1);
            // A rotate keeps the top bit. The game's shift and sign fill flip it into all bits.
            let carry = if sum >> 31 == 1 { 0xffff_fffe } else { 0 };
            sum = rotated ^ carry ^ u32::from_le_bytes(word.try_into().unwrap()) ^ 0x1234_5678;
        }
        let sum = sum ^ 0xedd1_e666;
        put(bank, 4, sum);
        put(bank, footer + 4, sum);
    }

    /// A bank whose continue point name is `name_length` bytes long.
    fn bank(fixture: &Fixture, count: u32, name_length: u32) -> Vec<u8> {
        let mut bank = vec![0; fixture.file_size];
        let footer = fixture.file_size - FOOTER_FROM_END;
        for header in [0, footer] {
            put(&mut bank, header, count);
            put(&mut bank, header + 8, 0x1234_5678);
            put(&mut bank, header + 0x3fc, count);
        }
        let data = &mut bank[0x400..footer];
        put(data, 4, fixture.version);
        put(data, 8, fixture.data_size);
        put_tag(data, 0x50, 100, (5, 1));
        put_tag(data, fixture.continue_tag, 200, (name_length, 1));
        let name = fixture.continue_tag + 16;
        data[name..name + name_length as usize].fill(b'a');
        let extra = (name_length as usize).div_ceil(16) - 1;
        for (kind, tag) in fixture.tags {
            put_tag(data, tag + extra * 16, kind, (0, 0));
        }
        // A high word makes the checksum take both carry paths.
        put(data, 0x8000, 0x8000_0001);
        seal(&mut bank);
        bank
    }

    /// Slot 1 has two banks, the second newer. Slot 2 has one. Slots 3 and 4 are unused.
    fn save(name_length: u32) -> Vec<u8> {
        let empty = vec![0; FILE];
        [4, 5, 2]
            .map(|count| bank(&JAK_AND_DAXTER_FIXTURE, count, name_length))
            .into_iter()
            .chain(std::iter::repeat_n(empty, 5))
            .flatten()
            .collect()
    }

    fn run(fixture: &Fixture, bytes: &[u8], edits: &[(&str, u32)]) -> Result<Vec<u8>> {
        let edits: Vec<_> = edits
            .iter()
            .map(|(field, value)| (*field, SaveValue::U32(*value)))
            .collect();
        test_run(schemas, fixture.profile, &test_input(bytes), &edits)
    }

    /// `bytes` with `value` as a float at the value offset and its load screen copies.
    fn expected(bytes: &[u8], bank: usize, offsets: (usize, Option<usize>), value: u32) -> Vec<u8> {
        let mut bytes = bytes.to_vec();
        let size = bytes.len() / 8;
        let file = &mut bytes[bank * size..(bank + 1) * size];
        let (offset, preview) = offsets;
        let bits = (value as f32).to_bits();
        put(file, offset, bits);
        if let Some(index) = preview {
            for copy in [0x410, 0x0c, size - FOOTER_FROM_END + 0x0c] {
                put(file, copy + index * 4, bits);
            }
        }
        seal(file);
        bytes
    }

    #[test]
    fn values_follow_the_continue_name_into_the_newest_bank() {
        for (name_length, shift) in [(5, 0), (16, 0), (17, 0x10), (40, 0x20), (64, 0x30)] {
            let bytes = save(name_length);
            for (field, offset, preview, value) in [
                ("orbs", 0x510, None, 2000),
                ("orbs_collected", 0x520, Some(2), 2000),
                ("power_cells", 0x4f0, Some(1), 101),
                ("scout_flies", 0x4e0, Some(3), 112),
            ] {
                for (slot, bank) in [(1, 1), (2, 2)] {
                    let id = format!("slot_{slot}.{field}");
                    let output =
                        run(&JAK_AND_DAXTER_FIXTURE, &bytes, &[(id.as_str(), value)]).unwrap();
                    let offsets = (offset + shift, preview);
                    assert_eq!(
                        output,
                        expected(&bytes, bank, offsets, value),
                        "{name_length} {id}"
                    );
                    assert!(
                        run(&JAK_AND_DAXTER_FIXTURE, &bytes, &[(id.as_str(), value + 1)]).is_err()
                    );
                }
            }
        }
    }

    /// A Jak II save whose first slot has one bank.
    fn jak_ii_save(name_length: u32) -> Vec<u8> {
        let mut bytes = bank(&JAK_II_FIXTURE, 1, name_length);
        bytes.resize(8 * JAK_II_FIXTURE.file_size, 0);
        bytes
    }

    #[test]
    fn jak_ii_values_and_load_screen_copies_are_written_at_their_offsets() {
        for (name_length, shift) in [(5, 0), (17, 0x10)] {
            let bytes = jak_ii_save(name_length);
            for (field, offset, preview, maximum) in [
                ("precursor_orbs", 0x610, Some(2), 9999),
                ("skull_gems", 0x630, Some(1), 9999),
                ("dark_eco", 0x660, None, 100),
                ("yellow_ammo", 0x6e0, None, 200),
                ("red_ammo", 0x6e4, None, 100),
                ("blue_ammo", 0x6e8, None, 200),
                ("dark_ammo", 0x6ec, None, 10),
            ] {
                let id = format!("slot_1.{field}");
                let run_with = |value| run(&JAK_II_FIXTURE, &bytes, &[(id.as_str(), value)]);
                assert_eq!(
                    run_with(maximum).unwrap(),
                    expected(&bytes, 0, (offset + shift, preview), maximum),
                    "{name_length} {id}"
                );
                assert!(run_with(maximum + 1).is_err(), "{name_length} {id}");
            }
        }
    }

    #[test]
    fn a_damaged_bank_falls_back_and_a_dead_slot_is_left_alone() {
        let mut bytes = save(5);
        bytes[FILE + 0x9000] ^= 1;
        let output = run(&JAK_AND_DAXTER_FIXTURE, &bytes, &[("slot_1.orbs", 9)]).unwrap();
        assert_eq!(output, expected(&bytes, 0, (0x510, None), 9));
        bytes[0x9000] ^= 1;
        assert!(run(&JAK_AND_DAXTER_FIXTURE, &bytes, &[("slot_1.orbs", 9)]).is_err());
        assert!(run(&JAK_AND_DAXTER_FIXTURE, &bytes, &[("slot_3.orbs", 9)]).is_err());
        let output = run(&JAK_AND_DAXTER_FIXTURE, &bytes, &[("slot_2.orbs", 9)]).unwrap();
        assert_eq!(output, expected(&bytes, 2, (0x510, None), 9));
    }

    #[test]
    fn blank_and_foreign_bytes_are_refused() {
        for fill in [0, 0xff, 0xa5] {
            assert!(
                run(
                    &JAK_AND_DAXTER_FIXTURE,
                    &vec![fill; 8 * FILE],
                    &[("slot_1.orbs", 1)]
                )
                .is_err()
            );
        }
        assert!(run(&JAK_AND_DAXTER_FIXTURE, &save(65), &[("slot_1.orbs", 1)]).is_err());
    }
}
