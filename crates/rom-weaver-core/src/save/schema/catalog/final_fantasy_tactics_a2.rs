//! Final Fantasy Tactics A2: Grimoire of the Rift.
//!
//! A bank starts with two copies of a slot table. Four records follow it. A table entry names the
//! record that holds a load-screen slot, so a slot moves to another record on each save. Each
//! record is encrypted with a byte stream seeded from its header. A 512 KiB save holds the bank
//! twice, at 0 and 0x40000.
//!
//! Facts only, from `docs/save_architecture.md` and `ffta2_tool/crypto.py` in
//! <https://github.com/izaac/ffta2-tool/tree/defcc7d2f873bf83e9635f2370059b13a32ff4b9>.
//! The document quotes the game's own cipher, checksum, and table code. `docs/save_format_map.md`
//! gives the order of current and maximum HP.

use super::super::runtime::ByteCodec;
use super::*;
use tracing::debug;

const BANK_SIZE: usize = 0x10000;
const MIRRORED_SIZE: usize = 0x80000;
const SECOND_BANK: usize = 0x40000;
const TABLES: [usize; 2] = [0, 0xdc];
const TABLE_LENGTH: usize = 0xdc;
const TABLE_COUNTER: usize = 4;
const ENTRIES: usize = 0x2c;
const ENTRY_LENGTH: usize = 0x2c;
const ENTRY_MAGIC: [u8; 4] = 0x1234_5678u32.to_le_bytes();
const RECORDS: usize = 4;
const RECORD_START: usize = 0x1b8;
const RECORD_LENGTH: usize = 0x3408;
/// A 32-bit checksum, a 16-bit version, and the 8-bit seed of the byte stream.
const RECORD_HEADER: usize = 8;
const RECORD_SEED: usize = 6;
const RECORD_VERSION: [u8; 2] = 2u16.to_le_bytes();
/// The load screen also has a quicksave, which this definition leaves alone.
const SLOTS: usize = 2;

const GIL: usize = 0x2664;
const CLAN_POINTS: usize = 0x2668;
const UNITS: usize = 0x80;
const UNIT_COUNT: usize = 24;
const UNIT_STRIDE: usize = 0x11c;
const CHARACTER_ID: usize = 0x0d;
const JOB_ID: usize = 0x0e;
const LEVEL: usize = 0x22;
const EXPERIENCE: usize = 0x23;
const SPEED: usize = 0x24;
const CURRENT_HP: usize = 0x3c;
const MAXIMUM_HP: usize = 0x3e;
const GIL_MAXIMUM: i64 = 99_999_999;
const CLAN_POINTS_MAXIMUM: i64 = 9_999;
const LEVEL_MAXIMUM: i64 = 99;
const EXPERIENCE_MAXIMUM: i64 = 99;
const STAT_MAXIMUM: i64 = 999;
const STATS: [(&str, &str, usize); 4] = [
    ("attack", "attack", 0x44),
    ("defense", "defense", 0x46),
    ("magick", "magick", 0x48),
    ("resistance", "resistance", 0x4a),
];

/// Each byte counts as a signed value plus its distance from the end. The first four count as 0.
fn weighted_sum(block: &[u8]) -> u32 {
    block.iter().enumerate().fold(0u32, |sum, (index, &byte)| {
        let byte = if index < 4 { 0 } else { i32::from(byte as i8) };
        sum.wrapping_add((block.len() - index) as u32)
            .wrapping_add(byte as u32)
    })
}

fn is_summed(bytes: &[u8], start: usize, length: usize) -> bool {
    layout::read_u32(bytes, start) == weighted_sum(&bytes[start..start + length])
}

/// The byte stream repeats every 256 bytes.
fn apply_stream(record: &mut [u8], combine: fn(u8, u8) -> u8) {
    let mut state = record[RECORD_SEED];
    for byte in &mut record[RECORD_HEADER..] {
        state = state.wrapping_mul(5).wrapping_add(1);
        *byte = combine(*byte, state);
    }
}

fn apply_streams(bank: &mut [u8], combine: fn(u8, u8) -> u8) {
    let records = &mut bank[RECORD_START..RECORD_START + RECORDS * RECORD_LENGTH];
    for record in records.chunks_exact_mut(RECORD_LENGTH) {
        apply_stream(record, combine);
    }
}

fn decrypt(bank: &mut [u8]) {
    apply_streams(bank, u8::wrapping_sub);
}

fn encrypt(bank: &mut [u8]) {
    apply_streams(bank, u8::wrapping_add);
}

/// Leaves the difference from the first bank in the second, so equal banks become zeros.
fn compare_banks(save: &mut [u8]) {
    let (first, second) = save.split_at_mut(SECOND_BANK);
    for (copy, &byte) in second.iter_mut().zip(first.iter()) {
        *copy ^= byte;
    }
}

fn decrypt_mirrored(save: &mut [u8]) {
    compare_banks(save);
    decrypt(save);
}

fn encrypt_mirrored(save: &mut [u8]) {
    encrypt(save);
    compare_banks(save);
}

/// The table the game reads: the valid one, or of two valid ones the one with the higher counter.
fn current_table(bytes: &[u8]) -> Option<usize> {
    let [first, second] =
        TABLES.map(|start| is_summed(bytes, start, TABLE_LENGTH).then_some(start));
    match (first, second) {
        (Some(first), Some(second)) => {
            let counter = |start: usize| layout::read_u32(bytes, start + TABLE_COUNTER);
            Some(if counter(first) > counter(second) {
                first
            } else {
                second
            })
        }
        _ => first.or(second),
    }
}

/// The record that holds `slot`, if its checksum is valid.
fn record_start(bytes: &[u8], slot: usize) -> Option<usize> {
    let table = current_table(bytes)?;
    let position = (0..RECORDS).find(|&position| {
        let entry = &bytes[table + ENTRIES + position * ENTRY_LENGTH..][..ENTRY_LENGTH];
        // Offset 4 is set on a used entry, 5 on a replaced one, and 6 names the slot.
        entry.starts_with(&ENTRY_MAGIC)
            && entry[4] != 0
            && entry[5] == 0
            && usize::from(entry[6]) == slot
    })?;
    let start = RECORD_START + position * RECORD_LENGTH;
    (bytes[start + 4..].starts_with(&RECORD_VERSION) && is_summed(bytes, start, RECORD_LENGTH))
        .then_some(start)
}

/// MUST run after every other store. It writes the checksum of the record at its slot position.
fn checksum_store(start: usize) -> rules::Store {
    valid_block_checksum_store(
        scalar(start, Storage::U32Le),
        move |original| is_summed(original, start, RECORD_LENGTH),
        move |bytes| weighted_sum(&bytes[start..start + RECORD_LENGTH]).into(),
    )
}

fn slot_start(slot: usize) -> usize {
    RECORD_START + slot * RECORD_LENGTH
}

fn unit_fields(slot: usize, unit: usize) -> Vec<FieldDefinition> {
    let start = slot_start(slot) + UNITS + unit * UNIT_STRIDE;
    let (slot, unit) = (slot + 1, unit + 1);
    let field = |id: &str, label: &str, offset: usize, storage: Storage| {
        catalog_field(
            &format!("slot_{slot}.unit_{unit:02}.{id}"),
            &format!("Slot {slot} unit {unit} {label}"),
            start + offset,
            storage,
        )
    };
    let mut fields = vec![
        field("level", "level", LEVEL, Storage::U8)
            .min(1)
            .max(LEVEL_MAXIMUM),
        field("experience", "experience", EXPERIENCE, Storage::U8).max(EXPERIENCE_MAXIMUM),
        field("speed", "speed", SPEED, Storage::U8),
        field("maximum_hp", "maximum HP", MAXIMUM_HP, Storage::U16Le)
            .min(1)
            .max(STAT_MAXIMUM),
    ];
    fields.extend(
        STATS.map(|(id, label, offset)| field(id, label, offset, Storage::U16Le).max(STAT_MAXIMUM)),
    );
    // A member has a character or a job.
    let present = rules::Condition::new(move |bytes| {
        Ok(bytes[start + CHARACTER_ID] != 0 || bytes[start + JOB_ID] != 0)
    });
    let behavior = field::FieldBehavior {
        group: Some(format!("slot_{slot}")),
        present_when: Some(present),
        ..Default::default()
    };
    fields
        .into_iter()
        .map(|field| field.behavior(behavior.clone()))
        .collect()
}

fn slot_fields(slot: usize) -> Vec<FieldDefinition> {
    let number = slot + 1;
    let field = |id: &str, label: &str, offset: usize, storage: Storage| {
        let mut field = catalog_field(
            &format!("slot_{number}.{id}"),
            &format!("Slot {number} {label}"),
            slot_start(slot) + offset,
            storage,
        );
        field.behavior.group = Some(format!("slot_{number}"));
        field
    };
    let mut fields = vec![
        field("gil", "gil", GIL, Storage::U32Le).max(GIL_MAXIMUM),
        field("clan_points", "clan points", CLAN_POINTS, Storage::U16Le).max(CLAN_POINTS_MAXIMUM),
    ];
    fields.extend((0..UNIT_COUNT).flat_map(|unit| unit_fields(slot, unit)));
    fields
}

fn definition(
    id: &str,
    name: &str,
    codec: ByteCodec,
    fields: Vec<FieldDefinition>,
) -> GameDefinition {
    // The codec covers the whole save.
    let size = codec.region.end;
    let mirrored = size == MIRRORED_SIZE;
    let mut runtime = recognized_runtime(rules::Check::new(
        "save_checksum",
        "the save has no valid Final Fantasy Tactics A2 slot table, or its two banks differ",
        move |bytes| {
            let banks_match = !mirrored || bytes[SECOND_BANK..].iter().all(|&byte| byte == 0);
            let has_entries = current_table(bytes)
                .is_some_and(|table| bytes[table + ENTRIES..].starts_with(&ENTRY_MAGIC));
            banks_match && has_entries
        },
    ));
    runtime.verifies_checksums = true;
    runtime.codec = Some(codec);
    runtime.layout = Some(layout::Layout {
        groups: (0..SLOTS)
            .map(|slot| layout::Group {
                id: format!("slot_{}", slot + 1),
                logical_offset: slot_start(slot),
                logical_length: RECORD_LENGTH,
                copies: layout::Copies::Located(layout::Locator::new(move |bytes| {
                    record_start(bytes, slot)
                })),
                selection: layout::Selection::FirstValid,
                write: layout::WritePolicy::Selected,
                empty: Vec::new(),
                empty_if_no_signature: false,
            })
            .collect(),
    });
    runtime.after_edit = (0..SLOTS)
        .flat_map(|slot| {
            (0..UNIT_COUNT).map(move |unit| {
                let start = slot_start(slot) + UNITS + unit * UNIT_STRIDE;
                copied_when_changed(
                    scalar(start + MAXIMUM_HP, Storage::U16Le),
                    scalar(start + CURRENT_HP, Storage::U16Le),
                )
            })
        })
        .chain((0..SLOTS).map(|slot| checksum_store(slot_start(slot))))
        .collect();
    GameDefinition {
        description: "Edits the gil, clan points, and each member's level, experience, speed, \
            maximum HP, attack, defense, magick, and resistance in Slot 1 and Slot 2. Current HP \
            follows an edit of the maximum. Jobs, abilities, items, names, the quicksave, and \
            story progress stay unchanged. The load screen shows a new level after the next save \
            in the game. Requires a game-made template."
            .into(),
        fields,
        runtime,
        ..GameDefinition::new(id.into(), name.into(), "nintendo-ds".into(), size)
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let fields: Vec<_> = (0..SLOTS).flat_map(slot_fields).collect();
    debug!(
        fields = fields.len(),
        "built Final Fantasy Tactics A2 save schema"
    );
    let games = vec![
        definition(
            "final-fantasy-tactics-a2",
            "Final Fantasy Tactics A2: Grimoire of the Rift",
            ByteCodec {
                region: 0..BANK_SIZE,
                decode: decrypt,
                encode: encrypt,
            },
            fields.clone(),
        ),
        definition(
            "final-fantasy-tactics-a2-512k",
            "Final Fantasy Tactics A2: Grimoire of the Rift (512 KiB save)",
            ByteCodec {
                region: 0..MIRRORED_SIZE,
                decode: decrypt_mirrored,
                encode: encrypt_mirrored,
            },
            fields,
        ),
    ];
    build(games, BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn reference_sum(block: &[u8]) -> u32 {
        let length = block.len() as i64;
        let bytes: i64 = block[4..]
            .iter()
            .map(|&byte| i64::from(byte) - if byte > 127 { 256 } else { 0 })
            .sum();
        (bytes + length * (length + 1) / 2) as u32
    }

    fn put_sum(bytes: &mut [u8], start: usize, length: usize) {
        let sum = reference_sum(&bytes[start..start + length]);
        bytes[start..start + 4].copy_from_slice(&sum.to_le_bytes());
    }

    /// Writes an encrypted record. `values` are offsets in the plain record.
    fn put_record(bytes: &mut [u8], position: usize, values: &[(usize, u8)]) {
        let start = 0x1b8 + position * 0x3408;
        let mut record = vec![0; 0x3408];
        record[4] = 2;
        record[6] = 7 + position as u8;
        for &(offset, value) in values {
            record[offset] = value;
        }
        put_sum(&mut record, 0, 0x3408);
        let mut state = u32::from(record[6]);
        for byte in &mut record[8..] {
            state = (state * 5 + 1) % 256;
            *byte = (u32::from(*byte) + state) as u8;
        }
        bytes[start..start + 0x3408].copy_from_slice(&record);
    }

    /// Slot 1 is in record 2 and slot 2 in record 0. Record 1 is a replaced copy of slot 1.
    fn bank(first: &[(usize, u8)]) -> Vec<u8> {
        let mut bytes = vec![0; 0x10000];
        // Each entry is (replaced, slot). The older table still names record 1 for slot 1.
        for (table, counter, entries) in [
            (0, 8, [(0, 1), (0, 0), (1, 0)]),
            (0xdc, 9, [(0, 1), (1, 0), (0, 0)]),
        ] {
            bytes[table + 4] = counter;
            for (position, (replaced, slot)) in entries.into_iter().enumerate() {
                let entry = table + 0x2c + position * 0x2c;
                bytes[entry..entry + 7]
                    .copy_from_slice(&[0x78, 0x56, 0x34, 0x12, 1, replaced, slot]);
            }
            put_sum(&mut bytes, table, 0xdc);
        }
        let member = [(0x2664, 40), (0x80 + 0x0d, 1), (0xa2, 5), (0xbe, 30)];
        put_record(&mut bytes, 0, &member);
        put_record(&mut bytes, 1, &[(0x2664, 50)]);
        put_record(&mut bytes, 2, first);
        bytes
    }

    /// One member at level 20 with 200 of 300 HP, 5 gil, and a byte no field covers.
    const PLAYED: &[(usize, u8)] = &[
        (0x2664, 5),
        (0x80 + 0x0e, 9),
        (0x80 + 0x22, 20),
        (0x80 + 0x3c, 200),
        (0x80 + 0x3e, 44),
        (0x80 + 0x3f, 1),
        (0x2000, 0x5a),
    ];

    fn with(values: &[(usize, u8)]) -> Vec<u8> {
        bank(&[PLAYED, values].concat())
    }

    fn mirrored(bank: &[u8]) -> Vec<u8> {
        let mut bytes = vec![0; 0x80000];
        bytes[..bank.len()].copy_from_slice(bank);
        bytes[0x40000..0x40000 + bank.len()].copy_from_slice(bank);
        bytes
    }

    fn run(bytes: &[u8], field: &str, value: u32) -> Result<Vec<u8>> {
        let index = usize::from(bytes.len() == 0x80000);
        test_run(
            schemas,
            index,
            &test_input(bytes),
            &[(field, SaveValue::U32(value))],
        )
    }

    #[test]
    fn each_field_writes_its_slot_record_up_to_its_maximum() {
        // Field, record offset, width, maximum.
        for (field, offset, width, maximum) in [
            ("slot_1.gil", 0x2664, 4, 99_999_999u32),
            ("slot_1.clan_points", 0x2668, 2, 9_999),
            ("slot_1.unit_01.level", 0xa2, 1, 99),
            ("slot_1.unit_01.experience", 0xa3, 1, 99),
            ("slot_1.unit_01.speed", 0xa4, 1, 255),
            ("slot_1.unit_01.attack", 0xc4, 2, 999),
            ("slot_1.unit_01.defense", 0xc6, 2, 999),
            ("slot_1.unit_01.magick", 0xc8, 2, 999),
            ("slot_1.unit_01.resistance", 0xca, 2, 999),
        ] {
            let before = with(&[]);
            let after = run(&before, field, maximum).unwrap();
            let bytes = maximum.to_le_bytes();
            let values: Vec<_> = (0..width).map(|at| (offset + at, bytes[at])).collect();
            assert_eq!(after, with(&values), "{field}");
            assert!(run(&before, field, maximum + 1).is_err(), "{field}");
        }
    }

    #[test]
    fn current_hp_follows_the_maximum_and_both_banks_stay_equal() {
        let expected = with(&[(0xbc, 0xe7), (0xbd, 3), (0xbe, 0xe7), (0xbf, 3)]);
        for (before, expected) in [
            (with(&[]), expected.clone()),
            (mirrored(&with(&[])), mirrored(&expected)),
        ] {
            assert_eq!(
                run(&before, "slot_1.unit_01.maximum_hp", 999).unwrap(),
                expected
            );
            assert!(run(&before, "slot_1.unit_01.maximum_hp", 0).is_err());
            assert!(run(&before, "slot_1.unit_01.maximum_hp", 1000).is_err());
            assert!(run(&before, "slot_1.unit_01.level", 0).is_err());
        }
    }

    #[test]
    fn reads_the_record_each_slot_names_and_changes_nothing_without_an_edit() {
        let before = with(&[]);
        let values = test_values(schemas, 0, &before);
        assert_eq!(values["slot_1.gil"], SaveValue::U32(5));
        assert_eq!(values["slot_2.gil"], SaveValue::U32(40));
        assert_eq!(values["slot_1.unit_01.maximum_hp"], SaveValue::U32(300));
        // Two slots of 2 clan values and one member of 8 values.
        assert_eq!(values.len(), 2 * (2 + 8));
        let edits: Vec<_> = values
            .iter()
            .map(|(id, value)| (id.as_str(), value.clone()))
            .collect();
        assert_eq!(
            test_run(schemas, 0, &test_input(&before), &edits).unwrap(),
            before
        );
    }

    #[test]
    fn a_damaged_record_is_hidden_and_stays_as_it_is() {
        let mut bytes = with(&[]);
        bytes[0x1b8 + 2 * 0x3408 + 100] ^= 1;
        assert!(!test_values(schemas, 0, &bytes).contains_key("slot_1.gil"));
        assert!(run(&bytes, "slot_1.gil", 9).is_err());
        let after = run(&bytes, "slot_2.gil", 9).unwrap();
        let record = 0x1b8 + 2 * 0x3408..0x1b8 + 3 * 0x3408;
        assert_eq!(after[record.clone()], bytes[record]);
    }

    #[test]
    fn a_damaged_table_falls_back_to_the_other_one() {
        let mut bytes = with(&[]);
        bytes[0xdc + 8] ^= 1;
        assert_eq!(
            test_values(schemas, 0, &bytes)["slot_1.gil"],
            SaveValue::U32(50)
        );
    }

    #[test]
    fn rejects_damaged_tables_different_banks_fill_and_size() {
        let valid = with(&[]);
        let mut no_table = valid.clone();
        no_table[8] ^= 1;
        no_table[0xdc + 8] ^= 1;
        assert!(run(&no_table, "slot_2.gil", 9).is_err());
        let mut differing = mirrored(&valid);
        differing[0x40000 + 0x3000] ^= 1;
        assert!(run(&differing, "slot_2.gil", 9).is_err());
        for fill in [0x00, 0xff, 0xa5] {
            for size in [0x10000, 0x80000] {
                assert!(run(&vec![fill; size], "slot_2.gil", 9).is_err(), "{fill}");
            }
        }
        for size in [0xffff, 0x10001] {
            let mut bytes = valid.clone();
            bytes.resize(size, 0);
            assert!(run(&bytes, "slot_2.gil", 9).is_err(), "size {size}");
        }
    }
}
