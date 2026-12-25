//! Super Mario 64 DS.
//!
//! Each of the three files is one block of `nds_mirrored_block`. The minigame block, shared by
//! the files, stays unchanged.
//!
//! Facts only, from `SaveBlock.h`, `SaveData.cpp`, `SublevelToLevel.cpp`, and `d_a_coin.cpp`.
//! The last file shows that the 100-coin star is star 0.
//! <https://github.com/tangosdev/sm64ds-decomp/tree/3d7a941a1a6ac1c88f5b706ec2a058fdc69b65f0>.

use super::nds_mirrored_block::{Block, game};
use super::*;
use tracing::debug;

const SLOTS: usize = 3;
const BLOCK_STRIDE: usize = 0x80;
/// Bit 0 is set once the game saves the file.
const SAVED_FLAGS: usize = 0x04;
const CHARACTER_FLAGS: usize = 0x08;
const CANNON_FLAGS: usize = 0x10;
const STARS: usize = 0x14;
const COIN_RECORDS: usize = 0x32;
/// Yoshi is bit 3 and always unlocked.
const CHARACTERS: [&str; 3] = ["Mario", "Luigi", "Wario"];
/// The main courses in save order, and whether each has a cannon.
const COURSES: [(&str, bool); 15] = [
    ("Bob-omb Battlefield", true),
    ("Whomp's Fortress", true),
    ("Jolly Roger Bay", true),
    ("Cool Cool Mountain", true),
    ("Big Boo's Haunt", false),
    ("Hazy Maze Cave", false),
    ("Lethal Lava Land", false),
    ("Shifting Sand Land", true),
    ("Dire Dire Docks", false),
    ("Snowman's Land", true),
    ("Wet-Dry World", true),
    ("Tall Tall Mountain", true),
    ("Tiny-Huge Island", true),
    ("Tick Tock Clock", false),
    ("Rainbow Ride", true),
];

fn block(slot: usize) -> Block {
    Block {
        magic: b"ds mario",
        tag: b"8000",
        start: slot * BLOCK_STRIDE,
        data_length: 0x44,
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut game = game(
        "super-mario-64-ds",
        "Super Mario 64 DS",
        (0..SLOTS).map(block).collect(),
    );
    game.description = "Edits the stars, coin records, and cannons of the 15 main courses, and \
        unlocks Mario, Luigi, and Wario in each saved file of a raw 8 KiB save. Castle secret \
        stars, rabbits, caps, and minigames stay unchanged. Requires a game-made template."
        .into();
    game.fields = (0..SLOTS).flat_map(slot_fields).collect();
    debug!(
        fields = game.fields.len(),
        "built Super Mario 64 DS save schema"
    );
    build(vec![game], BTreeMap::new(), false)
}

fn slot_fields(slot: usize) -> Vec<FieldDefinition> {
    let block = block(slot);
    let number = slot + 1;
    let field = |id: String, label: String, offset: usize, storage: Storage| {
        catalog_field(
            &format!("slot_{number}.{id}"),
            &format!("Slot {number} {label}"),
            block.data(offset),
            storage,
        )
    };
    let flag = |id: String, label: String, offset: usize, bit: usize| {
        field(id, label, offset + bit / 8, Storage::Bit).bit((bit % 8) as u8)
    };
    let mut fields: Vec<_> = CHARACTERS
        .iter()
        .enumerate()
        .map(|(bit, name)| {
            flag(
                format!("characters.{}", id_part(name)),
                format!("{name} unlocked"),
                CHARACTER_FLAGS,
                bit,
            )
        })
        .collect();
    for (course, &(name, cannon)) in COURSES.iter().enumerate() {
        let group = id_part(name);
        for star in 0..8 {
            let (id, label) = match star {
                0 => ("coin_star".into(), "100-coin star".into()),
                _ => (format!("star_{star}"), format!("star {star}")),
            };
            fields.push(flag(
                format!("{group}.{id}"),
                format!("{name} {label}"),
                STARS + course,
                star,
            ));
        }
        fields.push(field(
            format!("{group}.coin_record"),
            format!("{name} coin record"),
            COIN_RECORDS + course,
            Storage::U8,
        ));
        if cannon {
            fields.push(flag(
                format!("{group}.cannon_open"),
                format!("{name} cannon open"),
                CANNON_FLAGS,
                course,
            ));
        }
    }
    let saved = block.data(SAVED_FLAGS);
    let saved = rules::Condition::new(move |bytes| Ok(bytes[saved] & 1 != 0));
    let behavior = field::FieldBehavior {
        group: Some(format!("slot_{number}")),
        present_when: Some(saved.clone()),
        editable_when: Some(saved),
        ..Default::default()
    };
    fields
        .into_iter()
        .map(|field| field.behavior(behavior.clone()))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::super::nds_mirrored_block::test_support::write_block;
    use super::*;

    /// Files 1 and 3 are saved; file 2 is erased.
    fn save(edits: &[(usize, usize, u8)]) -> Vec<u8> {
        let mut bytes = vec![0xff; 0x2000];
        for slot in [0, 2] {
            let mut data = [0; 0x44];
            data[..4].copy_from_slice(b"8000");
            data[4] = 1;
            // Yoshi unlocked, plus bytes that no field covers.
            data[8] = 0x88;
            data[0x0c] = 0x5a;
            data[0x41] = 3;
            for &(_, offset, value) in edits.iter().filter(|edit| edit.0 == slot) {
                data[offset] = value;
            }
            write_block(&mut bytes, block(slot), &data);
        }
        bytes
    }

    fn run(bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, 0, &test_input(bytes), edits)
    }

    #[test]
    fn fields_write_their_literal_offsets() {
        // File, data offset, stored byte.
        let on = SaveValue::Bool(true);
        for (field, value, slot, offset, stored) in [
            ("slot_1.characters.mario", on.clone(), 0, 0x08, 0x89),
            ("slot_1.characters.wario", on.clone(), 0, 0x08, 0x8c),
            (
                "slot_1.bob_omb_battlefield.coin_star",
                on.clone(),
                0,
                0x14,
                0x01,
            ),
            (
                "slot_1.bob_omb_battlefield.star_7",
                on.clone(),
                0,
                0x14,
                0x80,
            ),
            ("slot_3.rainbow_ride.star_1", on.clone(), 2, 0x22, 0x02),
            (
                "slot_1.bob_omb_battlefield.cannon_open",
                on.clone(),
                0,
                0x10,
                0x01,
            ),
            (
                "slot_1.shifting_sand_land.cannon_open",
                on.clone(),
                0,
                0x10,
                0x80,
            ),
            ("slot_3.rainbow_ride.cannon_open", on, 2, 0x11, 0x40),
            (
                "slot_1.bob_omb_battlefield.coin_record",
                SaveValue::U32(255),
                0,
                0x32,
                0xff,
            ),
            (
                "slot_3.rainbow_ride.coin_record",
                SaveValue::U32(146),
                2,
                0x40,
                146,
            ),
        ] {
            let after = run(&save(&[]), &[(field, value)]).unwrap();
            assert_eq!(after, save(&[(slot, offset, stored)]), "{field}");
        }
    }

    #[test]
    fn every_field_round_trips_and_current_values_change_nothing() {
        let before = save(&[]);
        let values = test_values(schemas, 0, &before);
        // Two saved files of 3 characters, 15 courses of 9 values, and 10 cannons.
        assert_eq!(values.len(), 2 * (3 + 15 * 9 + 10));
        let unchanged: Vec<_> = values
            .iter()
            .map(|(id, value)| (id.as_str(), value.clone()))
            .collect();
        assert_eq!(run(&before, &unchanged).unwrap(), before);
        for (id, value) in &values {
            let maximum = match value {
                SaveValue::Bool(_) => SaveValue::Bool(true),
                _ => SaveValue::U32(255),
            };
            let after = run(&before, &[(id, maximum.clone())]).unwrap();
            assert_eq!(test_values(schemas, 0, &after)[id], maximum, "{id}");
            let restored = run(&after, &[(id, value.clone())]).unwrap();
            assert_eq!(restored, before, "{id}");
            if id.ends_with("coin_record") {
                assert_eq!(
                    test_error_code(run(&before, &[(id, SaveValue::U32(256))])),
                    "save_value_range"
                );
            }
        }
    }

    #[test]
    fn a_file_the_game_never_saved_has_no_fields() {
        // The game sets flag bit 0 on every file it saves.
        let bytes = save(&[(2, 4, 0)]);
        assert!(!test_values(schemas, 0, &bytes).contains_key("slot_3.characters.mario"));
        assert_eq!(
            test_error_code(run(
                &bytes,
                &[("slot_3.characters.mario", SaveValue::Bool(true))]
            )),
            "save_field_unknown"
        );
    }
}
