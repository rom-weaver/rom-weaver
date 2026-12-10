use super::checked_file::{Sum, runtime};
use super::*;

// Layout, fields, and checksum follow this MIT-licensed source at Game Tools Collection revision ea24938c403e5e6b54a14d701b791f654080faa5:
// https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/super-smash-bros-brawl/saveEditor
// Only the decrypted files are read: `autosv0.bin` (main data) and `advsv0.bin` (The Subspace Emissary, 51 slots).
// Upstream refreshes one checksum for `advsv0.bin`.
// The game keeps a CRC-32 in every slot, so this port repairs all 51.
// Unlocks, records, trophies, and stickers are not exposed.
// Neither file names the game, so the caller MUST pick it.
const GAME_NAME: &str = "Super Smash Bros. Brawl";
const MAIN_SIZE: usize = 0xc680;
const MAIN_CHECKSUM: usize = 0xc67c;
const COINS: usize = 0x2d0;
const TARGET_SMASH_LEVEL: usize = 0x289;
const SLOTS: usize = 0x33;
const SLOT_SIZE: usize = 0x4934;
const SLOT_CHECKSUM: usize = 0x4930;
/// The slots are followed by four bytes the game keeps outside any checksum.
const SUBSPACE_SIZE: usize = SLOTS * SLOT_SIZE + 4;
const HIGH_SCORE: usize = 0x62c;

fn checksum(bytes: &[u8], start: usize, end: usize) -> i64 {
    i64::from(crc32(&bytes[start..end]))
}

/// The main file's CRC-32 covers everything before it.
fn main_checksum(bytes: &[u8]) -> i64 {
    checksum(bytes, 0, MAIN_CHECKSUM)
}

/// A slot's CRC-32 covers the slot up to its own stored value.
fn slot_checksum(bytes: &[u8], base: usize) -> i64 {
    checksum(bytes, base, base + SLOT_CHECKSUM)
}

/// Coins are stored in tenths: the game shows the stored value divided by ten.
fn coins() -> FieldDefinition {
    let mut field = catalog_field("coins", "Coins", COINS, Storage::U32Be)
        .min(0)
        .max(9999);
    field.behavior.read = Some(rules::ReadValue::new(|bytes| {
        Ok(rules::Scalar {
            offset: COINS,
            storage: Storage::U32Be,
            mask: None,
        }
        .read(bytes)?
            / 10)
    }));
    field.behavior.on_edit = vec![rules::Store {
        when: None,
        destination: rules::Scalar {
            offset: COINS,
            storage: Storage::U32Be,
            mask: None,
        },
        value: rules::ReadValue::new(|bytes| {
            Ok(rules::Scalar {
                offset: COINS,
                storage: Storage::U32Be,
                mask: None,
            }
            .read(bytes)?
                * 10)
        }),
    }];
    field
}

fn main_game() -> GameDefinition {
    GameDefinition {
        fields: vec![
            coins(),
            catalog_field(
                "target_smash_level",
                "Target Smash!! level",
                TARGET_SMASH_LEVEL,
                Storage::U8,
            )
            .min(1)
            .max(5),
        ],
        description: "Edits the coins and Target Smash!! level in a decrypted Brawl autosv0.bin and repairs its CRC-32. Unlocks, records, and trophies are unsupported.".into(),
        runtime: runtime(
            "brawl_main",
            "Super Smash Bros. Brawl",
            |_| true,
            vec![Sum::new(MAIN_CHECKSUM, Storage::U32Be, main_checksum)],
        ),
        ..GameDefinition::new(
            "super-smash-bros-brawl".into(),
            format!("{GAME_NAME} (autosv0.bin, File 1)"),
            "wii".into(),
            MAIN_SIZE,
        )
        .file_of(GAME_NAME, 1)
    }
}

fn subspace_game() -> GameDefinition {
    let fields = (0..SLOTS)
        .map(|slot| {
            let base = slot * SLOT_SIZE;
            let mut field = catalog_field(
                &format!("slot{:02}.high_score", slot + 1),
                &format!("Slot {} high score", slot + 1),
                base + HIGH_SCORE,
                Storage::U32Be,
            )
            .min(0)
            .max(999_999_999);
            // The first word, little-endian, is zero in an unused slot.
            field.behavior.present_when = Some(rules::Condition::new(move |bytes| {
                Ok(bytes[base..base + 4] != [0; 4])
            }));
            field
        })
        .collect();
    let sums = (0..SLOTS)
        .map(|slot| {
            let base = slot * SLOT_SIZE;
            Sum::new(base + SLOT_CHECKSUM, Storage::U32Be, move |bytes| {
                slot_checksum(bytes, base)
            })
        })
        .collect();
    GameDefinition {
        fields,
        description: "Edits the high score of each used slot in a decrypted Brawl advsv0.bin (The Subspace Emissary) and repairs every slot CRC-32. Progression and playtime are unsupported.".into(),
        runtime: runtime("brawl_subspace", "Super Smash Bros. Brawl Subspace Emissary", |_| true, sums),
        ..GameDefinition::new(
            "super-smash-bros-brawl-subspace-emissary".into(),
            format!("{GAME_NAME} (advsv0.bin, The Subspace Emissary, File 2)"),
            "wii".into(),
            SUBSPACE_SIZE,
        )
        .file_of(GAME_NAME, 2)
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(vec![main_game(), subspace_game()], BTreeMap::new(), true)
}

#[cfg(test)]
mod tests {
    use super::super::checked_file::test_support::assert_contract;
    use super::*;

    #[test]
    fn checksum_is_the_standard_crc32() {
        // The CRC-32 catalogue check value.
        assert_eq!(checksum(b"123456789", 0, 9), 0xcbf4_3926);
    }

    #[test]
    fn main_checksum_covers_exactly_the_bytes_before_it() {
        let mut bytes = vec![0u8; MAIN_SIZE];
        bytes[0] = 0x11;
        bytes[MAIN_CHECKSUM - 1] = 0x22;
        bytes[MAIN_CHECKSUM..].fill(0xee);
        // `python3 -c 'import zlib;b=bytearray(0xc67c);b[0]=0x11;b[-1]=0x22;print(hex(zlib.crc32(bytes(b))))'`
        assert_eq!(main_checksum(&bytes), 0x9ce6_0fe3);
    }

    #[test]
    fn every_subspace_slot_checksum_covers_exactly_its_slot() {
        // `python3 -c 'import zlib;b=bytearray(0x4930);b[0]=0x11;b[-1]=0x22;print(hex(zlib.crc32(bytes(b))))'`
        let mut bytes = vec![0xaau8; SUBSPACE_SIZE];
        for slot in 0..SLOTS {
            let base = slot * SLOT_SIZE;
            bytes[base..base + SLOT_CHECKSUM].fill(0);
            bytes[base] = 0x11;
            bytes[base + SLOT_CHECKSUM - 1] = 0x22;
        }
        for slot in 0..SLOTS {
            assert_eq!(
                slot_checksum(&bytes, slot * SLOT_SIZE),
                0x6992_9bae,
                "slot {slot}"
            );
        }
    }

    fn main_save() -> Vec<u8> {
        let mut bytes = vec![0u8; MAIN_SIZE];
        bytes[COINS..COINS + 4].copy_from_slice(&1230u32.to_be_bytes());
        bytes[TARGET_SMASH_LEVEL] = 2;
        let sum = checksum(&bytes, 0, MAIN_CHECKSUM) as u32;
        bytes[MAIN_CHECKSUM..].copy_from_slice(&sum.to_be_bytes());
        bytes
    }

    fn subspace_save() -> Vec<u8> {
        let mut bytes = vec![0u8; SUBSPACE_SIZE];
        bytes[4 * SLOT_SIZE] = 1;
        bytes[SUBSPACE_SIZE - 1] = 0x77;
        for slot in 0..SLOTS {
            let base = slot * SLOT_SIZE;
            let sum = checksum(&bytes, base, base + SLOT_CHECKSUM) as u32;
            bytes[base + SLOT_CHECKSUM..base + SLOT_SIZE].copy_from_slice(&sum.to_be_bytes());
        }
        bytes
    }

    fn only(index: usize) -> Vec<SchemaSaveHandler> {
        vec![schemas().remove(index)]
    }

    #[test]
    fn main_contract_holds() {
        assert_contract(
            || only(0),
            &main_save(),
            &[(MAIN_CHECKSUM, 4)],
            &[
                ("coins", SaveValue::U32(9999), COINS..COINS + 4),
                (
                    "target_smash_level",
                    SaveValue::U32(5),
                    TARGET_SMASH_LEVEL..TARGET_SMASH_LEVEL + 1,
                ),
            ],
        );
    }

    #[test]
    fn coins_are_shown_in_whole_coins_and_stored_in_tenths() {
        let out = super::super::checked_file::test_support::apply(
            || only(0),
            &main_save(),
            &[("coins", SaveValue::U32(7))],
        )
        .unwrap();
        assert_eq!(
            u32::from_be_bytes(out[COINS..COINS + 4].try_into().unwrap()),
            70
        );
    }

    #[test]
    fn subspace_contract_holds() {
        let checksums: Vec<_> = (0..SLOTS)
            .map(|slot| (slot * SLOT_SIZE + SLOT_CHECKSUM, 4))
            .collect();
        let base = 4 * SLOT_SIZE;
        assert_contract(
            || only(1),
            &subspace_save(),
            &checksums,
            &[(
                "slot05.high_score",
                SaveValue::U32(999_999_999),
                base + HIGH_SCORE..base + HIGH_SCORE + 4,
            )],
        );
    }
}
