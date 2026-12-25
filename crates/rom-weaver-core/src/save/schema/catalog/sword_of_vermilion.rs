//! Sword of Vermilion (Sega Genesis).
//!
//! Battery RAM holds three slots, each followed by a backup. A slot is 670 data bytes and a
//! 16-bit shift-and-XOR checksum. The game treats a slot with four zero name bytes as unused.
//!
//! Layout, checksum, and limits, facts only:
//! <https://github.com/RAMPKORV/sword-of-vermilion-disassembly/tree/95cb975454ba5be5358dafbb926d8c89f5bacb00>
//! (`src/sram.asm`, `constants.asm`, `src/items.asm`, `src/script.asm`). Its `sram_format.md`
//! puts the checksum at 0x2A8. The code and a game-made save put it at 0x29E.

use super::genesis_sram::Lane;
use super::*;

const SLOT_STRIDE: usize = 0x540;
const COPY_SIZE: usize = 0x2a0;
const SLOTS: usize = 3;
const LOGICAL_SIZE: usize = SLOTS * SLOT_STRIDE;
const CHECKSUM: usize = 0x29e;
const POLYNOMIAL: u16 = 0x8810;

// Offsets inside a slot.
const NAME_START: std::ops::Range<usize> = 0..4;
/// Lengths of the item, magic, and equipment lists.
const LIST_LENGTHS: [usize; 3] = [0x26, 0x3c, 0x52];
const LIST_CAPACITY: u8 = 8;
/// Gold and experience are BCD longs.
const GOLD: usize = 0x78;
const EXPERIENCE: usize = 0x7c;
const HEALTH: usize = 0x84;
const MAX_HEALTH: usize = 0x86;
const MAX_MAGIC: usize = 0x88;
const MAGIC: usize = 0x8a;
const LEVEL: usize = 0x98;
const LEVEL_MAXIMUM: u16 = 30;
const BCD_MAXIMUM: i64 = 999_999;

fn checksum(copy: &[u8]) -> u16 {
    copy[..CHECKSUM].chunks_exact(2).fold(0u16, |sum, pair| {
        let mixed = sum ^ u16::from_be_bytes([pair[0], pair[1]]);
        let shifted = mixed >> 1;
        if mixed & 1 == 0 {
            shifted
        } else {
            shifted ^ POLYNOMIAL
        }
    })
}

fn word(copy: &[u8], offset: usize) -> u16 {
    u16::from_be_bytes([copy[offset], copy[offset + 1]])
}

// The checksum alone is 16 bits, so the lists and the level MUST also be possible.
fn is_valid_copy(copy: &[u8]) -> bool {
    let is_named = copy[NAME_START].iter().any(|&byte| byte != 0);
    let has_possible_lists = LIST_LENGTHS
        .iter()
        .all(|&offset| word(copy, offset) <= u16::from(LIST_CAPACITY));
    is_named
        && has_possible_lists
        && word(copy, LEVEL) <= LEVEL_MAXIMUM
        && word(copy, CHECKSUM) == checksum(copy)
}

fn is_used(bytes: &[u8], slot: usize) -> bool {
    let base = slot * SLOT_STRIDE;
    is_valid_copy(&bytes[base..base + COPY_SIZE])
}

// The game writes both copies and loads the backup when the first fails.
fn slot_group(slot: usize, lane: Lane) -> layout::Group {
    let base = slot * SLOT_STRIDE;
    let candidates = [base, base + COPY_SIZE]
        .into_iter()
        .map(|start| layout::Candidate {
            spans: lane.spans(base, start, COPY_SIZE),
            predicates: vec![rules::Condition::new(move |save| {
                Ok(is_valid_copy(&lane.read(save, start, COPY_SIZE)))
            })],
            ..Default::default()
        })
        .collect();
    layout::Group {
        id: format!("slot_{}", slot + 1),
        logical_offset: base,
        logical_length: COPY_SIZE,
        copies: layout::Copies::Fixed { candidates },
        selection: layout::Selection::FirstValid,
        write: layout::WritePolicy::CloneSelectedToAll,
        empty: vec![0, 0xff],
        empty_if_no_signature: false,
    }
}

// A slot with no valid copy MUST keep its bytes.
fn checksum_store(slot: usize) -> rules::Store {
    let base = slot * SLOT_STRIDE;
    let stored = scalar(base + CHECKSUM, Storage::U16Be);
    rules::Store {
        when: None,
        destination: stored.clone(),
        value: rules::ReadValue::with_original(move |original, bytes| {
            if is_used(original, slot) {
                Ok(i64::from(checksum(&bytes[base..base + COPY_SIZE])))
            } else {
                stored.read(original)
            }
        }),
    }
}

fn slot_fields(slot: usize) -> impl Iterator<Item = FieldDefinition> {
    let number = |id: &'static str, label: &'static str, offset: usize, min: i64, max: i64| {
        (id, label, offset, Storage::U16Be, min, max)
    };
    let decimal = |id: &'static str, label: &'static str, offset: usize| {
        (id, label, offset, Storage::BcdBe, 0, BCD_MAXIMUM)
    };
    [
        decimal("gold", "kims", GOLD),
        decimal("experience", "experience", EXPERIENCE),
        number("current_health", "current HP", HEALTH, 0, 1200),
        number("max_health", "maximum HP", MAX_HEALTH, 1, 1200),
        number("current_magic", "current MP", MAGIC, 0, 600),
        number("max_magic", "maximum MP", MAX_MAGIC, 0, 600),
        number("strength", "strength", 0x8c, 0, 1500),
        number("armor_class", "armor class", 0x8e, 0, 1500),
        number("intelligence", "intelligence", 0x90, 0, 500),
        number("dexterity", "dexterity", 0x92, 0, 2000),
        number("luck", "luck", 0x94, 0, 700),
    ]
    .into_iter()
    .map(move |(id, label, offset, storage, minimum, maximum)| {
        let field = FieldDefinition::new(
            format!("slot_{}.hero.{id}", slot + 1),
            format!("Slot {} {label}", slot + 1),
            slot * SLOT_STRIDE + offset,
            storage,
        )
        .behavior(field::FieldBehavior {
            present_when: Some(rules::Condition::new(move |bytes| Ok(is_used(bytes, slot)))),
            ..Default::default()
        })
        .min(minimum)
        .max(maximum);
        if matches!(storage, Storage::BcdBe) {
            field.length(4)
        } else {
            field
        }
    })
}

fn point_stores(slot: usize) -> [rules::Store; 2] {
    let base = slot * SLOT_STRIDE;
    [(HEALTH, MAX_HEALTH), (MAGIC, MAX_MAGIC)].map(|(current, maximum)| {
        within_maximum(
            scalar(base + current, Storage::U16Be),
            scalar(base + maximum, Storage::U16Be),
            "sword_of_vermilion_current_above_maximum",
            "current HP or MP cannot be more than its maximum",
        )
    })
}

fn definition((size, lane): (usize, Lane)) -> GameDefinition {
    let mut stores: Vec<_> = (0..SLOTS).flat_map(point_stores).collect();
    // Checksums are stored last so they cover every other write.
    stores.extend((0..SLOTS).map(checksum_store));
    let check = rules::Check::new(
        "sword_of_vermilion_checksum",
        "no Sword of Vermilion slot in use has a valid checksum",
        |bytes| (0..SLOTS).any(|slot| is_used(bytes, slot)),
    );
    let mut runtime = recognized_runtime(check);
    runtime.verifies_checksums = true;
    runtime.logical_size = Some(LOGICAL_SIZE);
    runtime.layout = Some(layout::Layout {
        groups: (0..SLOTS).map(|slot| slot_group(slot, lane)).collect(),
    });
    runtime.recovery = Some(backed_up_recovery("Slot {slot}"));
    runtime.after_edit = stores;
    GameDefinition {
        fields: (0..SLOTS).flat_map(slot_fields).collect(),
        description: "Edits kims, experience, HP, MP, and stats in Sword of Vermilion cartridge SRAM, and writes each edited slot and its backup with a new checksum. Level, name, items, magic, equipment, and story progress are not edited. Requires a game-made save.".into(),
        runtime,
        ..GameDefinition::new(
            format!("sword-of-vermilion-{}", lane.id_suffix(size)),
            "Sword of Vermilion".into(),
            "genesis".into(),
            size,
        )
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(
        [
            (8192, Lane::Packed),
            (16384, Lane::Odd),
            (32768, Lane::Odd),
            (65536, Lane::Odd),
        ]
        .into_iter()
        .map(definition)
        .collect(),
        BTreeMap::new(),
        false,
    )
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;

    const ODD_16K: usize = 1;

    fn put(bytes: &mut [u8], offset: usize, value: u16) {
        bytes[offset..offset + 2].copy_from_slice(&value.to_be_bytes());
    }

    // The checksum of the data below, worked out with a separate Python script.
    const SEED_CHECKSUM: u16 = 0x2810;

    // Slot 1 is in use. Slots 2 and 3 are erased. Unknown bytes are not zero.
    pub(in super::super) fn image() -> Vec<u8> {
        let mut copy = vec![0x11; 0x2a0];
        copy[..4].copy_from_slice(&[0xff, 0, 0, 0]);
        for offset in [0x26, 0x3c, 0x52] {
            put(&mut copy, offset, 1);
        }
        copy[0x78..0x84].copy_from_slice(&[0, 0, 0x12, 0x34, 0, 0, 0, 0x90, 0, 0, 1, 0]);
        for (index, value) in [33, 40, 20, 10, 32, 21, 7, 103, 6].into_iter().enumerate() {
            put(&mut copy, 0x84 + 2 * index, value);
        }
        put(&mut copy, 0x98, 3);
        put(&mut copy, 0x29e, SEED_CHECKSUM);
        let mut bytes = vec![0; 0xfc0];
        bytes[..0x2a0].copy_from_slice(&copy);
        bytes[0x2a0..0x540].copy_from_slice(&copy);
        bytes
    }

    fn odd(logical: &[u8], size: usize) -> Vec<u8> {
        let mut file: Vec<u8> = logical.iter().flat_map(|&byte| [0, byte]).collect();
        file.resize(size, 0);
        file
    }

    fn lane(file: &[u8]) -> Vec<u8> {
        file.iter().skip(1).step_by(2).copied().collect()
    }

    fn run(file: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, ODD_16K, &test_input(file), edits)
    }

    fn number(value: u32) -> SaveValue {
        SaveValue::U32(value)
    }

    fn code(file: &[u8], field: &str, value: u32) -> String {
        test_error_code(run(file, &[(field, number(value))]))
    }

    #[test]
    fn writes_each_field_in_both_copies_with_a_new_checksum() {
        // ID, offset, width, minimum, maximum, stored maximum.
        let table: [(&str, usize, usize, u32, u32, u32); 11] = [
            ("gold", 0x78, 4, 0, 999_999, 0x99_9999),
            ("experience", 0x7c, 4, 0, 999_999, 0x99_9999),
            ("current_health", 0x84, 2, 0, 40, 40),
            ("max_health", 0x86, 2, 33, 1200, 1200),
            ("max_magic", 0x88, 2, 10, 600, 600),
            ("current_magic", 0x8a, 2, 0, 20, 20),
            ("strength", 0x8c, 2, 0, 1500, 1500),
            ("armor_class", 0x8e, 2, 0, 1500, 1500),
            ("intelligence", 0x90, 2, 0, 500, 500),
            ("dexterity", 0x92, 2, 0, 2000, 2000),
            ("luck", 0x94, 2, 0, 700, 700),
        ];
        let file = odd(&image(), 0x4000);
        for (name, offset, width, minimum, maximum, stored) in table {
            let id = format!("slot_1.hero.{name}");
            run(&file, &[(&id, number(minimum))]).unwrap();
            let output = lane(&run(&file, &[(&id, number(maximum))]).unwrap());
            assert_eq!(
                output[offset..offset + width],
                stored.to_be_bytes()[4 - width..],
                "{id}"
            );
            assert_eq!(output[..0x2a0], output[0x2a0..0x540], "{id}");
            assert_eq!(output[0x29e..0x2a0], checksum(&output).to_be_bytes());
            assert_eq!(output[0x540..], lane(&file)[0x540..], "{id}");
            let above = if name.starts_with("current_") {
                "sword_of_vermilion_current_above_maximum"
            } else {
                "save_value_range"
            };
            assert_eq!(code(&file, &id, maximum + 1), above, "{id}");
        }
    }

    #[test]
    fn matches_the_games_checksum_in_every_file_form() {
        let logical = image();
        assert_eq!(checksum(&logical), SEED_CHECKSUM);
        let edit = [("slot_1.hero.gold", number(5))];
        let packed = [logical.clone(), vec![0; 0x2000 - 0xfc0]].concat();
        for (index, file) in [
            packed,
            odd(&logical, 0x4000),
            odd(&logical, 0x8000),
            odd(&logical, 0x10000),
        ]
        .into_iter()
        .enumerate()
        {
            let output = test_run(schemas, index, &test_input(&file), &edit).unwrap();
            let stride = if index == 0 { 1 } else { 2 };
            assert!(
                changed_offsets(&file, &output)
                    .iter()
                    .all(|offset| offset % stride == stride - 1)
            );
        }
    }

    #[test]
    fn keeps_every_byte_for_current_values() {
        let file = odd(&image(), 0x4000);
        let values = test_values(schemas, ODD_16K, &file);
        assert_eq!(values["slot_1.hero.gold"], number(1234));
        assert_eq!(values.len(), 11);
        let edits: Vec<_> = values
            .iter()
            .map(|(id, value)| (id.as_str(), value.clone()))
            .collect();
        assert_eq!(run(&file, &edits).unwrap(), file);
    }

    #[test]
    fn reads_the_backup_of_a_damaged_slot_and_refuses_foreign_files() {
        let mut logical = image();
        logical[0x8d] ^= 1;
        let file = odd(&logical, 0x4000);
        let output = lane(&run(&file, &[("slot_1.hero.gold", number(1))]).unwrap());
        assert_eq!(output[..0x2a0], output[0x2a0..0x540]);
        assert_eq!(output[0x8c..0x8e], [0, 32]);

        logical[0x2a0 + 0x8d] ^= 1;
        let lost = odd(&logical, 0x4000);
        let mut unnamed = image();
        for base in [0, 0x2a0] {
            unnamed[base] = 0;
            let sum = checksum(&unnamed[base..]);
            put(&mut unnamed, base + 0x29e, sum);
        }
        let mut crowded = image();
        for base in [0, 0x2a0] {
            put(&mut crowded, base + 0x26, 9);
            let sum = checksum(&crowded[base..]);
            put(&mut crowded, base + 0x29e, sum);
        }
        for refused in [
            lost,
            odd(&unnamed, 0x4000),
            odd(&crowded, 0x4000),
            vec![0; 0x4000],
            vec![0xff; 0x4000],
            vec![0xa5; 0x4000],
        ] {
            assert_eq!(code(&refused, "slot_1.hero.gold", 1), "save_checksum");
        }
    }
}
