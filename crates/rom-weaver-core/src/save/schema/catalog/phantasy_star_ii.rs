use super::super::rules::{Check, Condition, ReadValue, Store};
use super::genesis_sram::Lane;
use super::phantasy_star_iv::points_within_maximum;
use super::*;

// Layout, checksum, backup rule, and limits: https://github.com/jon13doe/SEGA_ps2_disasm/blob/9a83e6afd4e0592a310392fde9c0d43724c7485a/ps2.asm
// (SaveData, loc_D676, loc_D20E, LoadSavedData, SetCharEquipment) and ps2.constants.asm.

const SIGNATURE: &[u8] = b"SEGA MEGA DRIVE (C)SEGA 1988.NOVPHANTASY STAR 2";
const BLOCK_SIZE: usize = 0x400;
const SLOTS: usize = 4;
const IN_USE: usize = 0x39c;
const CHECKSUM: usize = 0x39e;
const SIGNATURE_OFFSET: usize = 0x3a0;
const MESETA: usize = 0x320;
const CHARACTER_SIZE: usize = 0x40;
const NAMES: [&str; 8] = ["Rolf", "Nei", "Rudo", "Amy", "Hugh", "Anna", "Kain", "Shir"];

fn checksum(block: &[u8]) -> u16 {
    block[..CHECKSUM]
        .iter()
        .fold(0u16, |sum, byte| sum.wrapping_add(u16::from(*byte)))
}

fn is_valid_block(block: &[u8]) -> bool {
    block[SIGNATURE_OFFSET..].starts_with(SIGNATURE)
        && block[CHECKSUM..CHECKSUM + 2] == checksum(block).to_be_bytes()
}

fn is_used(bytes: &[u8], slot: usize) -> bool {
    let base = slot * BLOCK_SIZE;
    is_valid_block(&bytes[base..base + BLOCK_SIZE])
        && bytes[base + IN_USE..base + IN_USE + 2] != [0, 0]
}

// Block `slot + 4` is the backup. The game writes both and loads the backup when the first fails.
fn slot_group(slot: usize, lane: Lane) -> layout::Group {
    let base = slot * BLOCK_SIZE;
    let candidates = [base, base + SLOTS * BLOCK_SIZE]
        .into_iter()
        .map(|start| layout::Candidate {
            spans: lane.spans(base, start, BLOCK_SIZE),
            predicates: vec![Condition::new(move |save| {
                Ok(is_valid_block(&lane.read(save, start, BLOCK_SIZE)))
            })],
            ..Default::default()
        })
        .collect();
    layout::Group {
        id: format!("block_{}", slot + 1),
        logical_offset: base,
        logical_length: BLOCK_SIZE,
        copies: layout::Copies::Fixed { candidates },
        selection: layout::Selection::FirstValid,
        write: layout::WritePolicy::CloneSelectedToAll,
        empty: vec![0, 0xff],
        empty_if_no_signature: false,
    }
}

// A block with no valid copy holds unrelated file bytes, so it MUST keep them.
fn checksum_store(slot: usize) -> Store {
    let base = slot * BLOCK_SIZE;
    let stored = scalar(base + CHECKSUM, Storage::U16Be);
    Store {
        when: None,
        destination: stored.clone(),
        value: ReadValue::with_original(move |original, bytes| {
            if is_used(original, slot) {
                Ok(i64::from(checksum(&bytes[base..base + BLOCK_SIZE])))
            } else {
                stored.read(original)
            }
        }),
    }
}

fn character_fields(slot: usize, index: usize) -> Vec<FieldDefinition> {
    let base = slot * BLOCK_SIZE + index * CHARACTER_SIZE;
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
    let word = |id: &str, label: &str, offset: usize, min: i64| {
        field(id, label, offset, Storage::U16Be).min(min).max(999)
    };
    vec![
        field("experience", "experience", 0x0c, Storage::U32Be)
            .min(0)
            .max(9_999_999),
        word("current_hp", "current HP", 0x02, 0),
        word("max_hp", "maximum HP", 0x04, 1),
        word("current_tp", "current TP", 0x06, 0),
        word("max_tp", "maximum TP", 0x08, 0),
        word("strength", "strength", 0x10, 1),
        word("mental", "mental", 0x12, 1),
        // Removing boots subtracts up to 10, so a lower value could wrap.
        word("agility", "agility", 0x14, 10),
        word("luck", "luck", 0x16, 1),
        word("dexterity", "dexterity", 0x18, 1),
    ]
}

fn character_stores(base: usize) -> [Store; 2] {
    [
        points_within_maximum(
            scalar(base + 0x02, Storage::U16Be),
            scalar(base + 0x04, Storage::U16Be),
        ),
        points_within_maximum(
            scalar(base + 0x06, Storage::U16Be),
            scalar(base + 0x08, Storage::U16Be),
        ),
    ]
}

fn definition((size, lane): (usize, Lane)) -> GameDefinition {
    let mut fields = Vec::new();
    let mut stores = Vec::new();
    for slot in 0..SLOTS {
        fields.push(
            FieldDefinition::new(
                format!("slot_{}.party.meseta", slot + 1),
                format!("Slot {} meseta", slot + 1),
                slot * BLOCK_SIZE + MESETA,
                Storage::U32Be,
            )
            .min(0)
            .max(99_999_999)
            .behavior(field::FieldBehavior {
                present_when: Some(Condition::new(move |bytes| Ok(is_used(bytes, slot)))),
                ..Default::default()
            }),
        );
        for index in 0..NAMES.len() {
            fields.extend(character_fields(slot, index));
            stores.extend(character_stores(slot * BLOCK_SIZE + index * CHARACTER_SIZE));
        }
    }
    // Checksums are stored last so they cover every other write.
    stores.extend((0..SLOTS).map(checksum_store));
    let check = Check::new(
        "phantasy_star_ii_checksum",
        "no Phantasy Star II slot in use has a valid signature and checksum",
        |bytes| (0..SLOTS).any(|slot| is_used(bytes, slot)),
    );
    let mut runtime = recognized_runtime(check);
    runtime.verifies_checksums = true;
    runtime.logical_size = Some(SLOTS * BLOCK_SIZE);
    runtime.layout = Some(layout::Layout {
        groups: (0..SLOTS).map(|slot| slot_group(slot, lane)).collect(),
    });
    runtime.recovery = Some(backed_up_recovery("Slot {slot}"));
    runtime.after_edit = stores;
    GameDefinition {
        fields,
        description: "Edits meseta and character values in Phantasy Star II cartridge SRAM, and writes each edited slot and its backup with a new checksum. Level, names, equipment, items, attack, and defense are not edited. Requires a game-made save.".into(),
        runtime,
        ..GameDefinition::new(
            format!("phantasy-star-ii-{}", lane.id_suffix(size)),
            "Phantasy Star II".into(),
            "genesis".into(),
            size,
        )
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(
        [(8192, Lane::Packed), (16384, Lane::Odd), (65536, Lane::Odd)]
            .into_iter()
            .map(definition)
            .collect(),
        BTreeMap::new(),
        false,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    const PACKED: usize = 0;
    const ODD_16K: usize = 1;

    fn put(bytes: &mut [u8], offset: usize, value: u32, width: usize) {
        bytes[offset..offset + width].copy_from_slice(&value.to_be_bytes()[4 - width..]);
    }

    fn reseal(bytes: &mut [u8]) {
        for block in bytes.chunks_mut(0x400) {
            let sum: u32 = block[..0x39e].iter().map(|&byte| u32::from(byte)).sum();
            put(block, 0x39e, sum & 0xffff, 2);
        }
    }

    // Slots 1 and 2 are in use. Slots 3 and 4 are formatted and empty. Unknown bytes are not zero.
    fn image() -> Vec<u8> {
        let mut block = vec![0x11; 0x400];
        block[0x3a0..0x3cf].copy_from_slice(b"SEGA MEGA DRIVE (C)SEGA 1988.NOVPHANTASY STAR 2");
        put(&mut block, 0x320, 200, 4);
        for index in 0..8 {
            let character = index * 0x40;
            for (offset, value) in [(0x02, 19), (0x04, 25), (0x06, 10), (0x08, 15)] {
                put(&mut block, character + offset, value, 2);
            }
            put(&mut block, character + 0x0c, 0, 4);
            for offset in (0x10..0x1a).step_by(2) {
                put(&mut block, character + offset, 20, 2);
            }
        }
        let mut blocks = vec![block; 4];
        for (slot, block) in blocks.iter_mut().enumerate() {
            put(block, 0x39c, if slot < 2 { 0xffff } else { 0 }, 2);
        }
        let mut bytes = [blocks.concat(), blocks.concat()].concat();
        reseal(&mut bytes);
        bytes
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
    fn writes_the_slot_and_its_backup_in_every_file_form() {
        let logical = image();
        for (index, file) in [
            logical.clone(),
            odd(&logical),
            odd(&[logical.clone(), vec![0xff; 0x6000]].concat()),
        ]
        .into_iter()
        .enumerate()
        {
            let edit = [("slot_2.party.meseta", number(99_999_999))];
            let output = test_run(schemas, index, &test_input(&file), &edit).unwrap();
            let stride = if index == PACKED { 1 } else { 2 };
            let changed = changed_offsets(&file, &output);
            assert!(changed.iter().all(|offset| offset % stride == stride - 1));
            let lane = if index == PACKED {
                output
            } else {
                used_lane(&output)
            };
            for start in [0x400, 0x1400] {
                let block = &lane[start..start + 0x400];
                assert_eq!(block[0x320..0x324], 99_999_999u32.to_be_bytes());
                let sum: u32 = block[..0x39e].iter().map(|&byte| u32::from(byte)).sum();
                assert_eq!(block[0x39e..0x3a0], (sum as u16).to_be_bytes());
            }
            for untouched in [0..0x400, 0x800..0x1400, 0x1800..0x2000] {
                assert_eq!(lane[untouched.clone()], logical[untouched]);
            }
        }
    }

    #[test]
    fn writes_each_field_at_its_offset_within_its_limits() {
        // ID, offset in the used lane, width, minimum, maximum.
        let table = [
            ("slot_1.party.meseta", 0x320, 4, 0, 99_999_999),
            ("slot_1.rolf.experience", 0x00c, 4, 0, 9_999_999),
            ("slot_1.rolf.current_hp", 0x002, 2, 0, 25),
            ("slot_1.rolf.max_hp", 0x004, 2, 19, 999),
            ("slot_1.rolf.current_tp", 0x006, 2, 0, 15),
            ("slot_1.rolf.max_tp", 0x008, 2, 10, 999),
            ("slot_1.rolf.strength", 0x010, 2, 1, 999),
            ("slot_1.rolf.mental", 0x012, 2, 1, 999),
            ("slot_1.rolf.agility", 0x014, 2, 10, 999),
            ("slot_1.rolf.luck", 0x016, 2, 1, 999),
            ("slot_1.rolf.dexterity", 0x018, 2, 1, 999),
            ("slot_1.nei.experience", 0x04c, 4, 0, 9_999_999),
            ("slot_2.shir.dexterity", 0x5d8, 2, 1, 999),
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
            ("slot_1.party.meseta", 100_000_000),
            ("slot_1.rolf.experience", 10_000_000),
            ("slot_1.rolf.max_hp", 1000),
            ("slot_1.rolf.agility", 9),
            ("slot_1.rolf.luck", 0),
        ] {
            assert_eq!(code(&file, id, value), "save_value_range", "{id}");
        }
        for (id, value) in [("slot_1.rolf.current_hp", 26), ("slot_1.rolf.max_tp", 9)] {
            assert_eq!(
                code(&file, id, value),
                "phantasy_star_current_above_maximum"
            );
        }
        for edits in [[0, 1], [1, 0]] {
            let pair = [
                ("slot_1.rolf.current_hp", number(900)),
                ("slot_1.rolf.max_hp", number(900)),
            ];
            run(&file, &edits.map(|index| pair[index].clone())).unwrap();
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
        assert!(values.contains_key("slot_2.shir.luck"));
        assert!(!values.keys().any(|id| id.starts_with("slot_3.")));
    }

    #[test]
    fn reads_the_backup_of_a_damaged_slot() {
        let mut logical = image();
        put(&mut logical, 0x1320, 700, 4);
        reseal(&mut logical);
        logical[0x320] ^= 1;
        let file = odd(&logical);
        let values = test_values(schemas, ODD_16K, &file);
        assert_eq!(values["slot_1.party.meseta"], number(700));
        let output = used_lane(&run(&file, &[("slot_1.rolf.luck", number(9))]).unwrap());
        assert_eq!(output[..0x400], output[0x1000..0x1400]);
        assert_eq!(output[0x320..0x324], 700u32.to_be_bytes());
    }

    #[test]
    fn refuses_lost_slots_and_foreign_saves() {
        let mut logical = image();
        logical[0x320] ^= 1;
        logical[0x1320] ^= 1;
        let file = odd(&logical);
        assert_eq!(code(&file, "slot_1.party.meseta", 1), "save_field_unknown");
        let output = run(&file, &[("slot_2.party.meseta", number(1))]).unwrap();
        assert_eq!(output[..0x800], file[..0x800]);

        let mut foreign = image();
        for block in foreign.chunks_mut(0x400) {
            block[0x3a0] = b'Q';
        }
        reseal(&mut foreign);
        let mut empty = image();
        for block in empty.chunks_mut(0x400) {
            put(block, 0x39c, 0, 2);
        }
        reseal(&mut empty);
        for (refused, error) in [
            // No block is valid at all.
            (odd(&foreign), "save_checksum"),
            (vec![0; 0x4000], "save_checksum"),
            // Every block is valid but no slot is in use.
            (odd(&empty), "phantasy_star_ii_checksum"),
        ] {
            assert_eq!(code(&refused, "slot_2.party.meseta", 1), error);
        }
        assert!(run(&odd(&image())[1..], &[]).is_err());
    }

    #[test]
    fn each_file_form_is_recognized_by_one_profile_across_the_catalog() {
        let registry = crate::save::SaveGameRegistry::default();
        let padded = |logical: &[u8]| {
            let mut bytes = odd(logical);
            bytes.resize(0x10000, 0xff);
            bytes
        };
        let ii = image();
        let iv = super::super::phantasy_star_iv::tests::image();
        for (bytes, profile) in [
            (ii.clone(), "phantasy-star-ii-packed-8192"),
            (odd(&ii), "phantasy-star-ii-16384"),
            (padded(&ii), "phantasy-star-ii-65536"),
            (iv.clone(), "phantasy-star-iv-packed-8192"),
            (odd(&iv[..0x1000]), "phantasy-star-iv-8192"),
            (odd(&iv), "phantasy-star-iv-16384"),
            (padded(&iv), "phantasy-star-iv-65536"),
        ] {
            let found: Vec<_> = registry
                .detect(&test_input(&bytes))
                .candidates
                .into_iter()
                .map(|candidate| candidate.identity.id)
                .collect();
            assert_eq!(found, [profile]);
        }
    }
}
