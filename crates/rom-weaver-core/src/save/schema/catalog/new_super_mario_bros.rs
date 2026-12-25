//! New Super Mario Bros.
//!
//! Each of the three files is one block of `nds_mirrored_block`. The minigame and option blocks
//! stay unchanged.
//!
//! Facts only:
//! - `MainSave` and `PowerupState` in
//!   <https://github.com/MammaMiaTeam/NSMB-Code-Reference/tree/f0d558928cc0ba879c0f7f822251788773e89254>:
//!   offsets, powerup values, and the score modulo 50,000.
//! - `Form1.cs` in
//!   <https://github.com/newluigidev/New-Super-Mario-Bros-Save-Editor/tree/3d7360e>:
//!   the same offsets and the stored item values.
//! - `save_blocks.cpp` in
//!   <https://github.com/tylzars/nsmbds/tree/64a58d0c1b11c236cf0486a13df0820d34dfa0da>: the game
//!   reads a slot with `ReadBackupBlockWithFallback` and writes both copies.

use super::nds_mirrored_block::{Block, game};
use super::*;
use tracing::debug;

const SLOT_STARTS: [usize; 3] = [0x100, 0x380, 0x600];
/// Bit 0 is set once the game saves the file.
const SAVED_FLAGS: usize = 0x04;
const LIVES: usize = 0x0c;
const COINS: usize = 0x10;
const STAR_COINS: usize = 0x18;
const STAR_COINS_SPENT: usize = 0x1c;
const POWERUP: usize = 0x30;
const STORED_ITEM: usize = 0x5c;
const LIVES_MAXIMUM: i64 = 99;
const COINS_MAXIMUM: i64 = 99;
// Three in each of the 80 levels.
const STAR_COINS_MAXIMUM: i64 = 240;

fn block(start: usize) -> Block {
    Block {
        magic: b"Mario2d\0",
        tag: b"7000",
        start,
        data_length: 0x248,
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut game = game(
        "new-super-mario-bros",
        "New Super Mario Bros.",
        SLOT_STARTS.map(block).to_vec(),
    );
    game.description = "Edits lives, coins, spent Star Coins, the powerup, and the stored item in \
        each saved file of a raw 8 KiB save. World map progress, collected Star Coins, score, and \
        minigames stay unchanged. Requires a game-made template."
        .into();
    game.fields = SLOT_STARTS
        .into_iter()
        .enumerate()
        .flat_map(|(slot, start)| slot_fields(slot, block(start)))
        .collect();
    // Spent Star Coins are checked before the checksums.
    let mut stores: Vec<_> = SLOT_STARTS.map(|start| spent_limit(block(start))).to_vec();
    stores.append(&mut game.runtime.after_edit);
    game.runtime.after_edit = stores;
    debug!(
        fields = game.fields.len(),
        "built New Super Mario Bros. save schema"
    );
    build(vec![game], BTreeMap::new(), false)
}

fn slot_fields(slot: usize, block: Block) -> Vec<FieldDefinition> {
    let number = slot + 1;
    let field = |id: &str, label: &str, offset: usize, storage: Storage| {
        catalog_field(
            &format!("slot_{number}.{id}"),
            &format!("Slot {number} {label}"),
            block.data(offset),
            storage,
        )
    };
    let fields = [
        field("player.lives", "lives", LIVES, Storage::U32Le).max(LIVES_MAXIMUM),
        field("player.coins", "coins", COINS, Storage::U32Le).max(COINS_MAXIMUM),
        field("player.powerup", "powerup", POWERUP, Storage::U32Le).choices(choices(&[
            ("small", 0),
            ("super", 1),
            ("fire", 2),
            ("mini", 4),
            ("blue_shell", 5),
        ])),
        field(
            "player.stored_item",
            "stored item",
            STORED_ITEM,
            Storage::U8,
        )
        .choices(choices(&[
            ("none", 0),
            ("super_mushroom", 1),
            ("fire_flower", 2),
            ("blue_shell", 3),
            ("mini_mushroom", 4),
            ("mega_mushroom", 5),
        ])),
        field(
            "star_coins.collected",
            "Star Coins collected",
            STAR_COINS,
            Storage::U32Le,
        )
        .max(STAR_COINS_MAXIMUM)
        .editable(false),
        field(
            "star_coins.spent",
            "Star Coins spent",
            STAR_COINS_SPENT,
            Storage::U32Le,
        )
        .max(STAR_COINS_MAXIMUM)
        .description(
            "Lower it to spend those Star Coins again. At most the collected count.".into(),
        ),
    ];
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

/// Rejects an edit that spends more Star Coins than were collected.
fn spent_limit(block: Block) -> rules::Store {
    let spent = scalar(block.data(STAR_COINS_SPENT), Storage::U32Le);
    let collected = scalar(block.data(STAR_COINS), Storage::U32Le);
    rules::Store {
        when: None,
        destination: spent.clone(),
        value: rules::ReadValue::with_original(move |original, bytes| {
            let value = spent.read(bytes)?;
            if value != spent.read(original)? && value > collected.read(bytes)? {
                return Err(validation(
                    "save_star_coins_overspent",
                    "spent Star Coins cannot be above the collected count",
                ));
            }
            Ok(value)
        }),
    }
}

#[cfg(test)]
mod tests {
    use super::super::nds_mirrored_block::test_support::write_block;
    use super::*;

    /// Files 1 and 3 are saved with 50 of 120 Star Coins spent; file 2 is unused.
    fn save(edits: &[(usize, usize, u8)]) -> Vec<u8> {
        let mut bytes = vec![0; 0x2000];
        for (slot, start) in SLOT_STARTS.into_iter().enumerate() {
            let mut data = [0; 0x248];
            data[..4].copy_from_slice(b"7000");
            data[0x0c] = 5;
            if slot != 1 {
                data[0x04] = 1;
                data[0x18] = 120;
                data[0x1c] = 50;
                // Score and world map bytes that no field covers.
                data[0x14] = 0x5a;
                data[0x247] = 0xa5;
            }
            for &(_, offset, value) in edits.iter().filter(|edit| edit.0 == slot) {
                data[offset] = value;
            }
            write_block(&mut bytes, block(start), &data);
        }
        bytes
    }

    fn run(bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, 0, &test_input(bytes), edits)
    }

    fn choice(name: &str) -> SaveValue {
        SaveValue::Enum(name.into())
    }

    #[test]
    fn fields_write_their_literal_offsets() {
        let mut edits = vec![
            ("slot_1.player.lives", SaveValue::U32(99), 0, 0x0c, 99),
            ("slot_1.player.lives", SaveValue::U32(0), 0, 0x0c, 0),
            ("slot_3.player.coins", SaveValue::U32(99), 2, 0x10, 99),
            ("slot_1.star_coins.spent", SaveValue::U32(0), 0, 0x1c, 0),
            ("slot_3.star_coins.spent", SaveValue::U32(120), 2, 0x1c, 120),
        ];
        for (name, stored) in [("super", 1), ("fire", 2), ("mini", 4), ("blue_shell", 5)] {
            edits.push(("slot_1.player.powerup", choice(name), 0, 0x30, stored));
        }
        for (name, stored) in [
            ("super_mushroom", 1),
            ("fire_flower", 2),
            ("blue_shell", 3),
            ("mini_mushroom", 4),
            ("mega_mushroom", 5),
        ] {
            edits.push(("slot_3.player.stored_item", choice(name), 2, 0x5c, stored));
        }
        for (field, value, slot, offset, stored) in edits {
            let after = run(&save(&[]), &[(field, value)]).unwrap();
            assert_eq!(after, save(&[(slot, offset, stored)]), "{field} {stored}");
        }
    }

    #[test]
    fn current_values_change_nothing_and_an_unused_file_has_no_fields() {
        let before = save(&[]);
        let values = test_values(schemas, 0, &before);
        assert_eq!(values.len(), 2 * 6);
        assert_eq!(values["slot_3.star_coins.collected"], SaveValue::U32(120));
        let unchanged: Vec<_> = values
            .iter()
            .filter(|(id, _)| !id.ends_with("collected"))
            .map(|(id, value)| (id.as_str(), value.clone()))
            .collect();
        assert_eq!(run(&before, &unchanged).unwrap(), before);
        assert_eq!(
            test_error_code(run(&before, &[("slot_2.player.lives", SaveValue::U32(1))])),
            "save_field_unknown"
        );
    }

    #[test]
    fn rejects_values_the_game_cannot_hold() {
        for (field, value, code) in [
            (
                "slot_1.player.lives",
                SaveValue::U32(100),
                "save_value_range",
            ),
            (
                "slot_1.player.coins",
                SaveValue::U32(100),
                "save_value_range",
            ),
            ("slot_1.player.powerup", choice("mega"), "save_value_choice"),
            (
                "slot_1.player.stored_item",
                choice("star"),
                "save_value_choice",
            ),
            (
                "slot_1.star_coins.collected",
                SaveValue::U32(1),
                "save_field_read_only",
            ),
            (
                "slot_1.star_coins.spent",
                SaveValue::U32(121),
                "save_star_coins_overspent",
            ),
        ] {
            assert_eq!(
                test_error_code(run(&save(&[]), &[(field, value)])),
                code,
                "{field}"
            );
        }
    }

    #[test]
    fn a_stored_overspent_count_does_not_block_other_edits() {
        let bytes = save(&[(0, 0x1c, 200)]);
        let after = run(&bytes, &[("slot_1.player.lives", SaveValue::U32(6))]).unwrap();
        assert_eq!(after, save(&[(0, 0x1c, 200), (0, 0x0c, 6)]));
        let fixed = run(&bytes, &[("slot_1.star_coins.spent", SaveValue::U32(120))]).unwrap();
        assert_eq!(fixed, save(&[(0, 0x1c, 120)]));
    }
}
