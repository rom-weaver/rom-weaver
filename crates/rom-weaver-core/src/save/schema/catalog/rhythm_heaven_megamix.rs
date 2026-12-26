use super::checked_file::runtime;
use super::*;

// Offsets follow marcrobledo's editor at revision 2afd6b7; no code is copied.
// https://github.com/marcrobledo/savegame-editors/blob/2afd6b7/rhythm-paradise-megamix/rhythm-paradise-megamix.js
// The editor writes no checksum.
// The second word holds the file size, but nothing names the game.
// The caller MUST pick it.
const SAVE_SIZE: usize = 30_040;
const COINS: usize = 0x2dbc;

fn fields() -> Vec<FieldDefinition> {
    [
        ("coins", "Coins", COINS, Storage::U16Le, 9999),
        ("flow_balls", "Flow Balls", 0x2dbe, Storage::U16Le, 255),
        ("food_1", "Food item 1", 0x3006, Storage::U8, 255),
        ("food_2", "Food item 2", 0x3007, Storage::U8, 255),
        ("food_3", "Food item 3", 0x3008, Storage::U8, 255),
    ]
    .map(|(id, label, offset, storage, max)| {
        catalog_field(id, label, offset, storage).min(0).max(max)
    })
    .into()
}

fn plausible(bytes: &[u8]) -> bool {
    bytes[4..8] == (SAVE_SIZE as u32).to_le_bytes()
        && u16::from_le_bytes([bytes[COINS], bytes[COINS + 1]]) <= 9999
}

fn game() -> GameDefinition {
    GameDefinition {
        fields: fields(),
        description: "Edits the coins, Flow Balls, and food items in a decrypted Rhythm Heaven Megamix savedataArc.txt.".into(),
        runtime: runtime("rhythm_heaven_megamix", "Rhythm Heaven Megamix", plausible, Vec::new()),
        ..GameDefinition::new(
            "rhythm-heaven-megamix".into(),
            "Rhythm Heaven Megamix".into(),
            "nintendo-3ds".into(),
            SAVE_SIZE,
        )
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(vec![game()], BTreeMap::new(), true)
}

#[cfg(test)]
mod tests {
    use super::super::checked_file::test_support::{apply, assert_contract, assert_refuses_blank};
    use super::*;

    fn save() -> Vec<u8> {
        let mut bytes = vec![0u8; 30_040];
        bytes[4..8].copy_from_slice(&[0x58, 0x75, 0, 0]);
        bytes
    }

    #[test]
    fn contract_holds() {
        assert_contract(
            schemas,
            &save(),
            &[],
            &[
                ("coins", SaveValue::U32(9999), 0x2dbc..0x2dbe),
                ("flow_balls", SaveValue::U32(255), 0x2dbe..0x2dc0),
                ("food_1", SaveValue::U32(255), 0x3006..0x3007),
                ("food_2", SaveValue::U32(255), 0x3007..0x3008),
                ("food_3", SaveValue::U32(255), 0x3008..0x3009),
            ],
        );
        assert_refuses_blank(schemas, 30_040);
    }

    #[test]
    fn each_guard_is_needed() {
        for (offset, value) in [(4, 0), (0x2dbd, 0x28)] {
            let mut bytes = save();
            bytes[offset] = value;
            assert!(apply(schemas, &bytes, &[]).is_err(), "{offset:#x}");
        }
    }
}
