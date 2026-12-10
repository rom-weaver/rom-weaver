use super::checked_file::{Sum, runtime};
use super::*;

// Layout, fields, and checksum follow this MIT-licensed source at Game Tools Collection revision ea24938c403e5e6b54a14d701b791f654080faa5:
// https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/legend-of-zelda-the-twilight-princess/saveEditor
// This is the Wii `zeldaTp.dat`: three slots of 0xa94 bytes.
// Upstream reads it with the 0x4040 GameCube header offset removed.
// Each slot's 8-byte checksum is a byte sum, then a sum of the complemented bytes.
// It sits right after the slot, in the first bytes of the next one.
// Only the death count is exposed.
// Upstream's health, rupee, and item edits depend on linked wallet and upgrade values.
// The GameCube `.gci` is a separate port.
const SLOTS: usize = 3;
const SLOT_SIZE: usize = 0xa94;
const SAVE_SIZE: usize = 0x4000;
const CHECKSUMMED_FROM: usize = 8;
const NAME: usize = 0x1bc;
const DEATH_COUNT: usize = 0x1ba;

/// The byte sum and the sum of complemented bytes of one slot's data, both modulo 2^32.
fn slot_sums(bytes: &[u8], slot: usize) -> (u32, u32) {
    let start = slot * SLOT_SIZE + CHECKSUMMED_FROM;
    bytes[start..(slot + 1) * SLOT_SIZE]
        .iter()
        .fold((0u32, 0u32), |(high, low), byte| {
            (
                high.wrapping_add(u32::from(*byte)),
                low.wrapping_add(!u32::from(*byte)),
            )
        })
}

fn sums() -> Vec<Sum> {
    (0..SLOTS)
        .flat_map(|slot| {
            let stored = (slot + 1) * SLOT_SIZE;
            [
                Sum::new(stored, Storage::U32Be, move |bytes| {
                    i64::from(slot_sums(bytes, slot).0)
                }),
                Sum::new(stored + 4, Storage::U32Be, move |bytes| {
                    i64::from(slot_sums(bytes, slot).1)
                }),
            ]
        })
        .collect()
}

fn fields() -> Vec<FieldDefinition> {
    (0..SLOTS)
        .map(|slot| {
            let base = slot * SLOT_SIZE;
            let mut field = catalog_field(
                &format!("slot{}.death_count", slot + 1),
                &format!("Slot {} death count", slot + 1),
                base + DEATH_COUNT,
                Storage::U16Be,
            );
            field.behavior.present_when = Some(rules::Condition::new(move |bytes| {
                Ok(bytes[base + NAME] != 0)
            }));
            field
        })
        .collect()
}

fn game() -> GameDefinition {
    GameDefinition {
        fields: fields(),
        description: "Edits each used slot's death count in a Wii zeldaTp.dat and repairs the slot checksums. Health, rupees, and items are unsupported.".into(),
        runtime: runtime("twilight_princess_wii", "Twilight Princess (Wii)", |_| true, sums()),
        ..GameDefinition::new(
            "legend-of-zelda-the-twilight-princess-wii".into(),
            "The Legend of Zelda: Twilight Princess (Wii)".into(),
            "wii".into(),
            SAVE_SIZE,
        )
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    // Nothing in the file names the game, so the caller MUST pick it.
    build(vec![game()], BTreeMap::new(), true)
}

#[cfg(test)]
mod tests {
    use super::super::checked_file::test_support::assert_contract;
    use super::*;

    fn save() -> Vec<u8> {
        let mut bytes = vec![0u8; SAVE_SIZE];
        bytes[SLOT_SIZE + NAME] = b'L';
        bytes[SLOT_SIZE + 0x40] = 0x12;
        for slot in 0..SLOTS {
            let (high, low) = slot_sums(&bytes, slot);
            let stored = (slot + 1) * SLOT_SIZE;
            bytes[stored..stored + 4].copy_from_slice(&high.to_be_bytes());
            bytes[stored + 4..stored + 8].copy_from_slice(&low.to_be_bytes());
        }
        bytes
    }

    #[test]
    fn contract_holds() {
        let checksums: Vec<_> = (1..=SLOTS).map(|n| (n * SLOT_SIZE, 8)).collect();
        let second = SLOT_SIZE;
        assert_contract(
            schemas,
            &save(),
            &checksums,
            &[(
                "slot2.death_count",
                SaveValue::U32(65535),
                second + DEATH_COUNT..second + DEATH_COUNT + 2,
            )],
        );
    }

    #[test]
    fn slot_checksum_matches_a_hand_computed_value() {
        let mut bytes = vec![0u8; SAVE_SIZE];
        bytes[7] = 9; // before the range
        bytes[8] = 1;
        bytes[SLOT_SIZE - 1] = 2; // last counted byte
        bytes[SLOT_SIZE] = 0x77; // after the range
        // high: 1 + 2 = 3; low: 2^32 - 2, 2^32 - 3, and 2698 times 2^32 - 1, which sum to
        // -(2 + 3 + 2698) = -2703 modulo 2^32, so 0xffff_f571
        assert_eq!(slot_sums(&bytes, 0), (3, 0xffff_f571));
        // The second slot starts one slot later; its header, including the 0x77, is outside the
        // range, leaving 2700 zero bytes: -2700 modulo 2^32.
        assert_eq!(slot_sums(&bytes, 1), (0, 0xffff_f574));
    }
}
