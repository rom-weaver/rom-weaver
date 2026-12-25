//! Shining in the Darkness (Sega Genesis).
//!
//! Battery RAM holds three slots. Each copies 0xA00 bytes of work RAM and has a one-byte
//! additive checksum outside the slot.
//!
//! Layout and checksum, facts only:
//! <https://github.com/ShiningForceCentral/SITDDISASM/blob/d790e3c8ac2d9c723266140ea9c6cdabf4a602df/disasm/sitd-01.asm>.
//! The gold, level, experience, HP, and MP offsets also match the save-state editor
//! <https://github.com/Fuindin/ShiningEditor/tree/57a87b9ce25e2adabd5783d01cf5a5558642bd45>.

use super::genesis_sram::{Lane, sram_layout};
use super::*;

const MAGIC: &[u8] = b"Kan & Makiko";
const MAGIC_OFFSET: usize = 0x80;
/// One byte per slot: 0xFF marks a saved game.
const SLOT_FLAGS: usize = 0x90;
/// One checksum byte per slot.
const CHECKSUMS: usize = 0xae;
const FIRST_SLOT: usize = 0x180;
const SLOT_SIZE: usize = 0xa00;
const SLOTS: usize = 3;
const LOGICAL_SIZE: usize = FIRST_SLOT + SLOTS * SLOT_SIZE;

// Offsets inside a slot. Each hero table has one entry per hero.
const GOLD: usize = 0xa4;
const HEALTH: usize = 0xa8;
const MAGIC_POINTS: usize = 0xae;
const MAX_HEALTH: usize = 0xb4;
const MAX_MAGIC_POINTS: usize = 0xba;
const ATTACK: usize = 0xc0;
const SPEED: usize = 0xc6;
const LUCK: usize = 0xcc;
const IQ: usize = 0xd2;
const EXPERIENCE: usize = 0xde;

/// The first hero casts no spells.
const HEROES: [&str; 3] = ["Hiro", "Milo", "Pyra"];
const NUMBER_MAXIMUM: i64 = 9_999_999;
const STAT_MAXIMUM: i64 = 999;

fn slot_base(slot: usize) -> usize {
    FIRST_SLOT + slot * SLOT_SIZE
}

fn checksum(bytes: &[u8], slot: usize) -> u8 {
    let base = slot_base(slot);
    bytes[base..base + SLOT_SIZE]
        .iter()
        .fold(0, |sum, byte| sum.wrapping_add(*byte))
}

fn is_used(bytes: &[u8], slot: usize) -> bool {
    bytes[SLOT_FLAGS + slot] == 0xff && checksum(bytes, slot) == bytes[CHECKSUMS + slot]
}

// A hero who has not joined has no hit points.
fn has_hero(bytes: &[u8], slot: usize, hero: usize) -> bool {
    let health = slot_base(slot) + MAX_HEALTH + 2 * hero;
    is_used(bytes, slot) && bytes[health..health + 2] != [0, 0]
}

fn hero_fields(slot: usize, hero: usize) -> Vec<FieldDefinition> {
    let name = HEROES[hero];
    let field = |id: &str, label: &str, offset: usize, storage: Storage| {
        FieldDefinition::new(
            format!("slot_{}.{}.{id}", slot + 1, id_part(name)),
            format!("Slot {} {name} {label}", slot + 1),
            slot_base(slot) + offset,
            storage,
        )
        .behavior(field::FieldBehavior {
            present_when: Some(rules::Condition::new(move |bytes| {
                Ok(has_hero(bytes, slot, hero))
            })),
            ..Default::default()
        })
    };
    let word = |id: &str, label: &str, table: usize, min: i64| {
        field(id, label, table + 2 * hero, Storage::U16Be)
            .min(min)
            .max(STAT_MAXIMUM)
    };
    let mut fields = vec![
        field(
            "experience",
            "experience",
            EXPERIENCE + 4 * hero,
            Storage::U32Be,
        )
        .min(0)
        .max(NUMBER_MAXIMUM),
        word("current_health", "current HP", HEALTH, 0),
        word("max_health", "maximum HP", MAX_HEALTH, 1),
        word("attack", "attack", ATTACK, 0),
        word("speed", "speed", SPEED, 0),
        word("luck", "luck", LUCK, 0),
        word("iq", "IQ", IQ, 0),
    ];
    if hero > 0 {
        fields.push(word("current_magic", "current MP", MAGIC_POINTS, 0));
        fields.push(word("max_magic", "maximum MP", MAX_MAGIC_POINTS, 0));
    }
    fields
}

fn slot_fields(slot: usize) -> Vec<FieldDefinition> {
    let gold = FieldDefinition::new(
        format!("slot_{}.party.gold", slot + 1),
        format!("Slot {} gold", slot + 1),
        slot_base(slot) + GOLD,
        Storage::U32Be,
    )
    .min(0)
    .max(NUMBER_MAXIMUM)
    .behavior(field::FieldBehavior {
        present_when: Some(rules::Condition::new(move |bytes| Ok(is_used(bytes, slot)))),
        ..Default::default()
    });
    std::iter::once(gold)
        .chain((0..HEROES.len()).flat_map(|hero| hero_fields(slot, hero)))
        .collect()
}

fn point_stores(slot: usize) -> Vec<rules::Store> {
    let points = |current: usize, maximum: usize, hero: usize| {
        let base = slot_base(slot) + 2 * hero;
        within_maximum(
            scalar(base + current, Storage::U16Be),
            scalar(base + maximum, Storage::U16Be),
            "shining_in_the_darkness_current_above_maximum",
            "current HP or MP cannot be more than its maximum",
        )
    };
    (0..HEROES.len())
        .flat_map(|hero| {
            [
                points(HEALTH, MAX_HEALTH, hero),
                points(MAGIC_POINTS, MAX_MAGIC_POINTS, hero),
            ]
        })
        .collect()
}

// A slot with a wrong checksum MUST keep it, so the game still rejects it.
fn checksum_store(slot: usize) -> rules::Store {
    byte_store_from_original(CHECKSUMS + slot, None, move |original, bytes| {
        Ok(i64::from(if is_used(original, slot) {
            checksum(bytes, slot)
        } else {
            bytes[CHECKSUMS + slot]
        }))
    })
}

fn definition((size, lane): (usize, Lane)) -> GameDefinition {
    let mut stores: Vec<_> = (0..SLOTS).flat_map(point_stores).collect();
    // Checksums are stored last so they cover every other write.
    stores.extend((0..SLOTS).map(checksum_store));
    let check = rules::Check::new(
        "shining_in_the_darkness_checksum",
        "no Shining in the Darkness signature with a valid slot in use",
        |bytes| {
            bytes[MAGIC_OFFSET..].starts_with(MAGIC) && (0..SLOTS).any(|slot| is_used(bytes, slot))
        },
    );
    let mut runtime = recognized_runtime(check);
    runtime.verifies_checksums = true;
    runtime.logical_size = Some(LOGICAL_SIZE);
    runtime.layout = Some(sram_layout(LOGICAL_SIZE, lane));
    runtime.after_edit = stores;
    GameDefinition {
        fields: (0..SLOTS).flat_map(slot_fields).collect(),
        description: "Edits gold and each hero's experience, HP, MP, attack, speed, luck, and IQ in Shining in the Darkness cartridge SRAM, and repairs the checksum of each edited slot. Level, names, items, spells, defense, and story progress are not edited. Requires a game-made save.".into(),
        runtime,
        ..GameDefinition::new(
            format!("shining-in-the-darkness-{}", lane.id_suffix(size)),
            "Shining in the Darkness".into(),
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
mod tests {
    use super::*;

    const ODD_16K: usize = 1;

    fn put(bytes: &mut [u8], offset: usize, value: u32, width: usize) {
        bytes[offset..offset + width].copy_from_slice(&value.to_be_bytes()[4 - width..]);
    }

    fn reseal(bytes: &mut [u8], slot: usize) {
        let base = 0x180 + slot * 0xa00;
        let sum: u32 = bytes[base..base + 0xa00]
            .iter()
            .map(|&b| u32::from(b))
            .sum();
        bytes[0xae + slot] = sum as u8;
    }

    // Slots 1 and 3 are saved. Pyra has joined only in slot 1. Unknown bytes are not zero.
    pub(in super::super) fn image() -> Vec<u8> {
        let mut bytes = vec![0; 0x1f80];
        bytes[0x80..0x8c].copy_from_slice(b"Kan & Makiko");
        for (slot, heroes) in [(0, 3), (2, 2)] {
            let base = 0x180 + slot * 0xa00;
            bytes[0x90 + slot] = 0xff;
            bytes[base..base + 0xa00].fill(0x11);
            put(&mut bytes, base + 0xa4, 500, 4);
            for hero in 0..3 {
                let at = base + 2 * hero;
                let points = [(0xa8, 20), (0xae, 8), (0xb4, 30), (0xba, 12)];
                let stats = [(0xc0, 40), (0xc6, 41), (0xcc, 42), (0xd2, 43)];
                for (table, value) in points.into_iter().chain(stats) {
                    put(&mut bytes, at + table, value, 2);
                }
                if hero >= heroes {
                    put(&mut bytes, at + 0xb4, 0, 2);
                }
                put(&mut bytes, base + 0xde + 4 * hero, 100, 4);
            }
            reseal(&mut bytes, slot);
        }
        bytes
    }

    fn odd(logical: &[u8]) -> Vec<u8> {
        let mut file: Vec<u8> = logical.iter().flat_map(|&byte| [0, byte]).collect();
        file.resize(0x4000, 0);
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
    fn writes_each_field_at_its_offset_within_its_limits() {
        // ID, offset in the used lane, width, minimum, maximum.
        let table = [
            ("slot_1.party.gold", 0x224, 4, 0, 9_999_999),
            ("slot_1.hiro.experience", 0x25e, 4, 0, 9_999_999),
            ("slot_1.hiro.current_health", 0x228, 2, 0, 30),
            ("slot_1.hiro.max_health", 0x234, 2, 20, 999),
            ("slot_1.hiro.attack", 0x240, 2, 0, 999),
            ("slot_1.hiro.speed", 0x246, 2, 0, 999),
            ("slot_1.hiro.luck", 0x24c, 2, 0, 999),
            ("slot_1.hiro.iq", 0x252, 2, 0, 999),
            ("slot_1.milo.current_magic", 0x230, 2, 0, 12),
            ("slot_1.pyra.max_magic", 0x23e, 2, 8, 999),
            ("slot_1.pyra.experience", 0x266, 4, 0, 9_999_999),
            ("slot_3.milo.iq", 0x1654, 2, 0, 999),
        ];
        let file = odd(&image());
        for (id, offset, width, minimum, maximum) in table {
            for value in [minimum, maximum] {
                let output = lane(&run(&file, &[(id, number(value))]).unwrap());
                assert_eq!(
                    output[offset..offset + width],
                    value.to_be_bytes()[4 - width..],
                    "{id}"
                );
            }
        }
        assert_eq!(
            code(&file, "slot_1.party.gold", 10_000_000),
            "save_value_range"
        );
        for (id, value) in [
            ("slot_1.hiro.max_health", 0),
            ("slot_1.hiro.attack", 1000),
            ("slot_1.hiro.experience", 10_000_000),
        ] {
            assert_eq!(code(&file, id, value), "save_value_range", "{id}");
        }
        for (id, value) in [
            ("slot_1.hiro.current_health", 31),
            ("slot_1.milo.current_magic", 13),
        ] {
            assert_eq!(
                code(&file, id, value),
                "shining_in_the_darkness_current_above_maximum"
            );
        }
        let values = test_values(schemas, ODD_16K, &file);
        assert!(!values.contains_key("slot_1.hiro.max_magic"));
        assert!(!values.contains_key("slot_3.pyra.max_health"));
        assert!(!values.keys().any(|id| id.starts_with("slot_2.")));
    }

    #[test]
    fn changes_only_the_value_and_its_checksum_in_every_file_form() {
        let logical = image();
        let packed = [logical.clone(), vec![0xff; 0x2000 - 0x1f80]].concat();
        let mut padded = odd(&logical);
        padded.resize(0x8000, 0xff);
        let mut large = odd(&logical);
        large.resize(0x10000, 0xff);
        for (index, file) in [packed, odd(&logical), padded, large]
            .into_iter()
            .enumerate()
        {
            let edit = [("slot_3.party.gold", number(501))];
            let output = test_run(schemas, index, &test_input(&file), &edit).unwrap();
            let (position, stride) = if index == 0 { (0, 1) } else { (1, 2) };
            let checksum = position + stride * 0xb0;
            let gold = position + stride * (0x1580 + 0xa7);
            assert_eq!(changed_offsets(&file, &output), [checksum, gold]);
            assert_eq!(output[checksum], file[checksum].wrapping_add(1));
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
    }

    #[test]
    fn keeps_a_damaged_slot_and_refuses_foreign_files() {
        let mut logical = image();
        logical[0x200] ^= 1;
        let file = odd(&logical);
        assert_eq!(code(&file, "slot_1.party.gold", 1), "save_field_unknown");
        let output = lane(&run(&file, &[("slot_3.party.gold", number(1))]).unwrap());
        assert_eq!(output[..0xb0], logical[..0xb0]);
        assert_eq!(output[0x180..0xb80], logical[0x180..0xb80]);

        let mut foreign = image();
        foreign[0x81] = b'A';
        let mut empty = image();
        empty[0x90] = 0;
        empty[0x92] = 0;
        for refused in [
            odd(&foreign),
            odd(&empty),
            vec![0; 0x4000],
            vec![0xff; 0x4000],
            vec![0xa5; 0x4000],
        ] {
            assert_eq!(
                code(&refused, "slot_3.party.gold", 1),
                "shining_in_the_darkness_checksum"
            );
        }
    }

    #[test]
    fn each_genesis_image_is_recognized_by_one_profile_across_the_catalog() {
        let registry = crate::save::SaveGameRegistry::default();
        let landstalker = super::super::landstalker::tests::image();
        let vermilion = super::super::sword_of_vermilion::tests::image();
        let mut vermilion_file = odd(&vermilion);
        vermilion_file.resize(0x4000, 0);
        for (bytes, profile) in [
            (odd(&image()), "shining-in-the-darkness-16384"),
            (
                super::super::landstalker::tests::odd(&landstalker),
                "landstalker-8240",
            ),
            (vermilion_file, "sword-of-vermilion-16384"),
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
