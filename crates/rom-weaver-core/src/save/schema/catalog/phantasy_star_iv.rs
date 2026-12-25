use super::super::rules::{Check, Condition, ReadValue, Scalar, Store};
use super::*;

// Layout, checksum, and limits: https://github.com/squidfeatures/ps4disasm/blob/8a658314850904c6888969f90177779845133a7e/ps4.asm
// (SaveGame, TransferToSRAM, loc_64EE4, UpdateCharModStats) and ps4.constants.asm (RAM map, character record).
// BlastEm writes only the used SRAM lane: https://github.com/libretro/blastem/blob/ef8917cf581954fe19ced558a0fa4f7dc17665d6/romdb.c

/// How a save file holds the odd-address cartridge SRAM.
#[derive(Clone, Copy)]
pub(super) enum Lane {
    /// Every SRAM byte has an unused byte before it.
    Odd,
    /// Only the used bytes are stored.
    Packed,
}

impl Lane {
    pub(super) fn physical(self, offset: usize) -> usize {
        match self {
            Self::Odd => offset * 2 + 1,
            Self::Packed => offset,
        }
    }

    pub(super) fn read(self, save: &[u8], offset: usize, length: usize) -> Vec<u8> {
        (offset..offset + length)
            .map(|offset| save[self.physical(offset)])
            .collect()
    }

    /// Maps SRAM bytes from `source` to the logical offset `target`.
    pub(super) fn spans(self, target: usize, source: usize, length: usize) -> Vec<layout::Span> {
        (0..length)
            .map(|index| layout::Span {
                logical_offset: target + index,
                physical_offset: self.physical(source + index),
                length: 1,
            })
            .collect()
    }

    /// The part of a profile ID that names this file form and size.
    pub(super) fn id_suffix(self, size: usize) -> String {
        match self {
            Self::Odd => size.to_string(),
            Self::Packed => format!("packed-{size}"),
        }
    }
}

/// Refuses an edit that leaves `current` above `maximum`, but not a pair the save already held.
pub(super) fn within_maximum(current: Scalar, maximum: Scalar) -> Store {
    Store {
        when: None,
        destination: current.clone(),
        value: ReadValue::with_original(move |original, bytes| {
            let after = (current.read(bytes)?, maximum.read(bytes)?);
            let before = (current.read(original)?, maximum.read(original)?);
            if after.0 > after.1 && after != before {
                return Err(RomWeaverError::ValidationCode(
                    crate::ValidationCodeError::new("phantasy_star_current_above_maximum")
                        .with_message("current HP or TP cannot be more than its maximum"),
                ));
            }
            Ok(after.0)
        }),
    }
}

const SIGNATURE: &[u8] = b"PHANTASY STAR 4";
const HEADER_SIZE: usize = 0x100;
const SLOT_SIZE: usize = 0xa00;
const SLOTS: usize = 3;
const MESETA: usize = 0x338;
const CHARACTERS: usize = 0x400;
const CHARACTER_SIZE: usize = 0x80;
const STATUS: usize = 0x16;
const DEAD: u8 = 0x44;
const NAMES: [&str; 11] = [
    "Chaz", "Alys", "Hahn", "Rune", "Gryz", "Rika", "Demi", "Wren", "Raja", "Kyra", "Seth",
];
// A stat byte plus four equipment bonuses of at most 10 stays in one byte.
const MAX_STAT: i64 = 200;
// Each base stat with the combat values the game derives from it.
const STATS: [(&str, &str, usize, Option<usize>); 4] = [
    ("strength", "strength", 0x18, Some(0x24)),
    ("mental", "mental", 0x1b, Some(0x2c)),
    ("agility", "agility", 0x1e, Some(0x28)),
    ("dexterity", "dexterity", 0x21, None),
];

fn slot_base(slot: usize) -> usize {
    HEADER_SIZE + slot * SLOT_SIZE
}

fn checksum(bytes: &[u8], slot: usize) -> u16 {
    bytes[slot_base(slot)..slot_base(slot) + SLOT_SIZE]
        .iter()
        .fold(0u16, |sum, byte| sum.wrapping_add(u16::from(*byte)))
}

fn stored_checksum(slot: usize) -> Scalar {
    scalar(0x14 + slot * 2, Storage::U16Be)
}

// The game treats a zero sum as an empty slot.
fn is_used(bytes: &[u8], slot: usize) -> bool {
    let sum = checksum(bytes, slot);
    sum != 0 && stored_checksum(slot).read(bytes).ok() == Some(i64::from(sum))
}

fn checksum_store(slot: usize) -> Store {
    Store {
        when: None,
        destination: stored_checksum(slot),
        value: ReadValue::with_original(move |original, bytes| {
            if is_used(original, slot) {
                Ok(i64::from(checksum(bytes, slot)))
            } else {
                stored_checksum(slot).read(original)
            }
        }),
    }
}

// Moves a derived value by the same amount as its base stat.
fn follow_stat(copy: Scalar, stat: Scalar, limit: i64) -> Store {
    Store {
        when: None,
        destination: copy.clone(),
        value: ReadValue::with_original(move |original, bytes| {
            let change = stat.read(bytes)? - stat.read(original)?;
            Ok((copy.read(original)? + change).clamp(0, limit))
        }),
    }
}

fn character_fields(slot: usize, index: usize) -> Vec<FieldDefinition> {
    let base = slot_base(slot) + CHARACTERS + index * CHARACTER_SIZE;
    let name = NAMES[index];
    let field = |id: &str, label: &str, offset: usize, storage: Storage| {
        FieldDefinition::new(
            format!("slot_{}.{}.{id}", slot + 1, id_part(name)),
            format!("Slot {} {name} {label}", slot + 1),
            base + offset,
            storage,
        )
        .behavior(field::FieldBehavior {
            present_when: Some(Condition::new(move |bytes| Ok(is_used(bytes, slot)))),
            ..Default::default()
        })
    };
    let mut current_hp = field("current_hp", "current HP", 0x0e, Storage::U16Be)
        .min(1)
        .max(999);
    current_hp.behavior.editable_when = Some(Condition::new(move |bytes| {
        Ok(bytes[base + STATUS] & DEAD == 0)
    }));
    let mut fields = vec![
        field("experience", "experience", 0x0a, Storage::U32Be)
            .min(0)
            .max(9_999_999),
        current_hp,
        field("max_hp", "maximum HP", 0x10, Storage::U16Be)
            .min(1)
            .max(999),
        field("current_tp", "current TP", 0x12, Storage::U16Be)
            .min(0)
            .max(999),
        field("max_tp", "maximum TP", 0x14, Storage::U16Be)
            .min(0)
            .max(999),
    ];
    fields.extend(
        STATS.iter().map(|&(id, label, offset, _)| {
            field(id, label, offset, Storage::U8).min(1).max(MAX_STAT)
        }),
    );
    fields
}

fn character_stores(base: usize) -> Vec<Store> {
    let mut stores = vec![
        within_maximum(
            scalar(base + 0x0e, Storage::U16Be),
            scalar(base + 0x10, Storage::U16Be),
        ),
        within_maximum(
            scalar(base + 0x12, Storage::U16Be),
            scalar(base + 0x14, Storage::U16Be),
        ),
    ];
    for (_, _, offset, combat) in STATS {
        let stat = scalar(base + offset, Storage::U8);
        // The equipped and in-battle copies follow the base byte.
        for copy in [base + offset + 1, base + offset + 2] {
            stores.push(follow_stat(
                scalar(copy, Storage::U8),
                stat.clone(),
                u8::MAX.into(),
            ));
        }
        if let Some(combat) = combat {
            for copy in [base + combat, base + combat + 2] {
                stores.push(follow_stat(
                    scalar(copy, Storage::U16Be),
                    stat.clone(),
                    u16::MAX.into(),
                ));
            }
        }
    }
    stores
}

fn layout_group(id: String, offset: usize, length: usize, lane: Lane) -> layout::Group {
    layout::Group {
        id,
        logical_offset: offset,
        logical_length: length,
        copies: layout::Copies::Fixed {
            candidates: vec![layout::Candidate {
                spans: lane.spans(offset, offset, length),
                ..Default::default()
            }],
        },
        selection: layout::Selection::FirstValid,
        write: layout::WritePolicy::Selected,
        empty: Vec::new(),
        empty_if_no_signature: false,
    }
}

fn definition((size, lane): (usize, Lane)) -> GameDefinition {
    let capacity = match lane {
        Lane::Odd => size / 2,
        Lane::Packed => size,
    };
    // An 8 KiB odd-byte file ends before slot 2.
    let slots = (0..SLOTS)
        .filter(|slot| slot_base(*slot) + SLOT_SIZE <= capacity)
        .count();
    let logical_size = slot_base(slots);
    let mut groups = vec![layout_group("header".into(), 0, HEADER_SIZE, lane)];
    let mut fields = Vec::new();
    let mut stores = Vec::new();
    for slot in 0..slots {
        groups.push(layout_group(
            format!("block_{}", slot + 1),
            slot_base(slot),
            SLOT_SIZE,
            lane,
        ));
        fields.push(
            FieldDefinition::new(
                format!("slot_{}.party.meseta", slot + 1),
                format!("Slot {} meseta", slot + 1),
                slot_base(slot) + MESETA,
                Storage::U32Be,
            )
            .min(0)
            .max(9_999_999)
            .behavior(field::FieldBehavior {
                present_when: Some(Condition::new(move |bytes| Ok(is_used(bytes, slot)))),
                ..Default::default()
            }),
        );
        for index in 0..NAMES.len() {
            fields.extend(character_fields(slot, index));
            stores.extend(character_stores(
                slot_base(slot) + CHARACTERS + index * CHARACTER_SIZE,
            ));
        }
    }
    // Checksums are stored last so they cover every other write.
    stores.extend((0..slots).map(checksum_store));
    let check = Check::new(
        "phantasy_star_iv_checksum",
        "no Phantasy Star IV slot has a valid signature and checksum",
        move |bytes| {
            bytes[2..2 + SIGNATURE.len()] == *SIGNATURE
                && (0..slots).any(|slot| is_used(bytes, slot))
        },
    );
    GameDefinition {
        fields,
        description: "Edits meseta and character values in Phantasy Star IV cartridge SRAM and repairs the slot checksums. Level, equipment, and items are not edited. Requires a game-made save.".into(),
        runtime: runtime::Runtime {
            verifies_checksums: true,
            logical_size: Some(logical_size),
            layout: Some(layout::Layout { groups }),
            after_edit: stores,
            ..recognized_runtime(check)
        },
        ..GameDefinition::new(
            format!("phantasy-star-iv-{}", lane.id_suffix(size)),
            "Phantasy Star IV".into(),
            "genesis".into(),
            size,
        )
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(
        [
            (8192, Lane::Odd),
            (8192, Lane::Packed),
            (16384, Lane::Odd),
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

    const PACKED: usize = 1;
    const ODD_16K: usize = 2;

    fn put(bytes: &mut [u8], offset: usize, value: u32, width: usize) {
        bytes[offset..offset + width].copy_from_slice(&value.to_be_bytes()[4 - width..]);
    }

    // Slots 1 and 2 are in use and slot 3 is empty. Unknown bytes are not zero.
    pub(in super::super) fn image() -> Vec<u8> {
        let mut bytes = vec![0x11; 0x2000];
        bytes[2..17].copy_from_slice(b"PHANTASY STAR 4");
        bytes[0x1500..0x1f00].fill(0);
        for slot in 0..2 {
            let base = 0x100 + slot * 0xa00;
            put(&mut bytes, base + 0x338, 500, 4);
            for index in 0..11 {
                let character = base + 0x400 + index * 0x80;
                put(&mut bytes, character + 0x0a, 278, 4);
                for (offset, value) in [(0x0e, 31), (0x10, 34), (0x12, 17), (0x14, 17)] {
                    put(&mut bytes, character + offset, value, 2);
                }
                bytes[character + 0x16] = 0;
                // Strength 11 with a bonus of 3, then the other stats without one.
                bytes[character + 0x18..character + 0x24]
                    .copy_from_slice(&[11, 14, 14, 8, 8, 8, 9, 9, 9, 7, 7, 7]);
                for (offset, value) in [(0x24, 25), (0x28, 14), (0x2c, 8)] {
                    put(&mut bytes, character + offset, value, 2);
                    put(&mut bytes, character + offset + 2, value, 2);
                }
            }
        }
        reseal(&mut bytes);
        bytes
    }

    fn reseal(bytes: &mut [u8]) {
        for slot in 0..3 {
            let base = 0x100 + slot * 0xa00;
            let sum = bytes[base..base + 0xa00]
                .iter()
                .map(|&byte| u32::from(byte))
                .sum::<u32>();
            put(bytes, 0x14 + slot * 2, sum & 0xffff, 2);
        }
    }

    fn odd(logical: &[u8]) -> Vec<u8> {
        logical.iter().flat_map(|&byte| [0xa7, byte]).collect()
    }

    fn used_lane(file: &[u8]) -> Vec<u8> {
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
    fn edits_every_file_form_and_keeps_the_unused_bytes() {
        let logical = image();
        let mut trimmed = odd(&logical[..0x1000]);
        for (index, file) in [
            std::mem::take(&mut trimmed),
            logical.clone(),
            odd(&logical),
            odd(&[logical.clone(), vec![0xff; 0x6000]].concat()),
        ]
        .into_iter()
        .enumerate()
        {
            let edit = [("slot_1.party.meseta", number(9_999_999))];
            let output = test_run(schemas, index, &test_input(&file), &edit).unwrap();
            let stride = if index == PACKED { 1 } else { 2 };
            let expected: Vec<_> = [0x15, 0x14, 0x438, 0x439, 0x43a, 0x43b]
                .iter()
                .map(|offset| offset * stride + stride - 1)
                .collect();
            let changed = changed_offsets(&file, &output);
            assert!(!changed.is_empty());
            assert!(changed.iter().all(|offset| expected.contains(offset)));
            let lane = if index == PACKED {
                output
            } else {
                used_lane(&output)
            };
            assert_eq!(lane[0x438..0x43c], 9_999_999u32.to_be_bytes());
            let sum: u32 = lane[0x100..0xb00].iter().map(|&byte| u32::from(byte)).sum();
            assert_eq!(lane[0x14..0x16], (sum as u16).to_be_bytes());
        }
    }

    #[test]
    fn writes_each_field_at_its_offset_within_its_limits() {
        // ID, offset in the used lane, width, minimum, maximum.
        let table = [
            ("slot_1.party.meseta", 0x438, 4, 0, 9_999_999),
            ("slot_2.party.meseta", 0xe38, 4, 0, 9_999_999),
            ("slot_1.chaz.experience", 0x50a, 4, 0, 9_999_999),
            ("slot_1.chaz.current_hp", 0x50e, 2, 1, 34),
            ("slot_1.chaz.max_hp", 0x510, 2, 31, 999),
            ("slot_1.chaz.current_tp", 0x512, 2, 0, 17),
            ("slot_1.chaz.max_tp", 0x514, 2, 17, 999),
            ("slot_1.chaz.strength", 0x518, 1, 1, 200),
            ("slot_1.chaz.mental", 0x51b, 1, 1, 200),
            ("slot_1.chaz.agility", 0x51e, 1, 1, 200),
            ("slot_1.chaz.dexterity", 0x521, 1, 1, 200),
            ("slot_1.alys.experience", 0x58a, 4, 0, 9_999_999),
            ("slot_2.seth.dexterity", 0x1421, 1, 1, 200),
        ];
        let file = odd(&image());
        for (id, offset, width, minimum, maximum) in table {
            for value in [minimum, maximum] {
                let output = used_lane(&run(&file, &[(id, number(value))]).unwrap());
                assert_eq!(
                    output[offset..offset + width],
                    value.to_be_bytes()[4 - width..],
                    "{id}"
                );
            }
        }
        for (id, value) in [
            ("slot_1.party.meseta", 10_000_000),
            ("slot_1.chaz.experience", 10_000_000),
            ("slot_1.chaz.current_hp", 0),
            ("slot_1.chaz.max_hp", 1000),
            ("slot_1.chaz.max_tp", 1000),
            ("slot_1.chaz.strength", 0),
            ("slot_1.chaz.strength", 201),
        ] {
            assert_eq!(code(&file, id, value), "save_value_range", "{id}");
        }
        for (id, value) in [("slot_1.chaz.current_hp", 35), ("slot_1.chaz.max_tp", 16)] {
            assert_eq!(
                code(&file, id, value),
                "phantasy_star_current_above_maximum"
            );
        }
        for edits in [[0, 1], [1, 0]] {
            let pair = [
                ("slot_1.chaz.current_hp", number(900)),
                ("slot_1.chaz.max_hp", number(900)),
            ];
            run(&file, &edits.map(|index| pair[index].clone())).unwrap();
        }
    }

    #[test]
    fn moves_the_derived_stats_with_the_base_stat() {
        let file = odd(&image());
        for (field, expected) in [
            // Stat bytes from 0x518, then attack, defense, and magic defense pairs.
            (
                "strength",
                ([21, 24, 24, 8, 8, 8, 9, 9, 9, 7, 7, 7], [35, 14, 8]),
            ),
            (
                "mental",
                ([11, 14, 14, 21, 21, 21, 9, 9, 9, 7, 7, 7], [25, 14, 21]),
            ),
            (
                "agility",
                ([11, 14, 14, 8, 8, 8, 21, 21, 21, 7, 7, 7], [25, 26, 8]),
            ),
            (
                "dexterity",
                ([11, 14, 14, 8, 8, 8, 9, 9, 9, 21, 21, 21], [25, 14, 8]),
            ),
        ] {
            let id = format!("slot_1.chaz.{field}");
            let output = used_lane(&run(&file, &[(id.as_str(), number(21))]).unwrap());
            assert_eq!(output[0x518..0x524], expected.0, "{field}");
            let combat: Vec<_> = [0x524, 0x528, 0x52c]
                .iter()
                .flat_map(|&offset| [offset, offset + 2])
                .map(|offset| u16::from_be_bytes([output[offset], output[offset + 1]]))
                .collect();
            let doubled: Vec<_> = expected.1.iter().flat_map(|&value| [value; 2]).collect();
            assert_eq!(combat, doubled, "{field}");
        }
    }

    #[test]
    fn keeps_every_byte_for_current_values() {
        let file = odd(&image());
        let values = test_values(schemas, ODD_16K, &file);
        let edits: Vec<_> = values
            .iter()
            .map(|(id, value)| (id.as_str(), value.clone()))
            .collect();
        assert_eq!(run(&file, &edits).unwrap(), file);
        assert!(values.contains_key("slot_2.seth.strength"));
        assert!(!values.keys().any(|id| id.starts_with("slot_3.")));
    }

    #[test]
    fn skips_dead_characters_damaged_slots_and_foreign_saves() {
        let mut logical = image();
        // Chaz is dead, and Alys already holds more HP than her maximum.
        logical[0x516] = 0x04;
        put(&mut logical, 0x58e, 800, 2);
        reseal(&mut logical);
        let file = odd(&logical);
        assert_eq!(
            code(&file, "slot_1.chaz.current_hp", 5),
            "save_field_read_only"
        );
        run(&file, &[("slot_1.alys.experience", number(1))]).unwrap();

        let mut damaged = file.clone();
        damaged[2 * 0x438 + 1] ^= 1;
        assert_eq!(
            code(&damaged, "slot_1.party.meseta", 1),
            "save_field_unknown"
        );
        let output = run(&damaged, &[("slot_2.party.meseta", number(1))]).unwrap();
        assert_eq!(output[..2 * 0x16], damaged[..2 * 0x16]);
        assert_eq!(output[2 * 0x100..2 * 0xb00], damaged[2 * 0x100..2 * 0xb00]);

        let mut both = damaged;
        both[2 * 0xe38 + 1] ^= 1;
        let mut foreign = file.clone();
        foreign[2 * 2 + 1] = b'Q';
        let empty = odd(&[&logical[..0x100], &[0u8; 0x1f00][..]].concat());
        for refused in [both, foreign, empty] {
            assert_eq!(
                code(&refused, "slot_2.party.meseta", 1),
                "phantasy_star_iv_checksum"
            );
        }
        assert!(run(&file[..file.len() - 1], &[]).is_err());
    }
}
