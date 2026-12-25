use super::checked_file::{Sum, runtime};
use super::*;

// Facts come from two MIT projects; no code is copied.
// Block checksums and offsets:
// https://github.com/marcrobledo/acnl-editor/blob/4db2946/js/checksum.js
// https://github.com/marcrobledo/acnl-editor/blob/4db2946/js/editor_garden.js
// Encrypted integers:
// https://github.com/marcrobledo/acnl-editor/blob/4db2946/js/data_types.js
// https://github.com/Cuyler36/ACSE/blob/23563b1/ACSE.Core/Encryption/NewLeafInt32.cs
// Player offsets, including the loan:
// https://github.com/Cuyler36/ACSE/blob/23563b1/ACSE.Core/Players/PlayerInfo.cs
// The decrypted `garden.dat` and Welcome amiibo `garden_plus.dat` are read.
const PLAYERS: usize = 4;
const FIRST_PLAYER: usize = 0xa0;
// UTF-16 player name, relative to a player.
const NAME: usize = 0x55a8;
const INTEGER_KEY: u32 = 0x8f18_7432;

struct Release {
    id: &'static str,
    name: &'static str,
    file: &'static str,
    size: usize,
    player_size: usize,
    // The second checked block of a player, then the length of each block.
    second: usize,
    lengths: [usize; 2],
    town: &'static [(usize, usize)],
    values: &'static [(&'static str, &'static str, usize, i64)],
}

const ORIGINAL: Release = Release {
    id: "animal-crossing-new-leaf",
    name: "Animal Crossing: New Leaf",
    file: "garden.dat",
    size: 0x7fa00,
    player_size: 0x9f10,
    second: 0x6b68,
    lengths: [0x6b64, 0x33a4],
    town: &[
        (0x80, 0x1c),
        (0x2_7ce0, 0x2_18b0),
        (0x4_95a0, 0x44b8),
        (0x4_da5c, 0x1_e420),
        (0x6_be80, 0x20),
        (0x6_bea4, 0x1_3af8),
    ],
    values: &[
        ("wallet", "wallet", 0x6e38, 999_999),
        ("savings", "savings", 0x6b6c, 999_999_999),
        ("loan", "loan", 0x6b74, 999_999_999),
        ("island_medals", "island medals", 0x6b7c, 99_999),
    ],
};

const WELCOME_AMIIBO: Release = Release {
    id: "animal-crossing-new-leaf-welcome-amiibo",
    name: "Animal Crossing: New Leaf - Welcome amiibo",
    file: "garden_plus.dat",
    size: 0x8_9b00,
    player_size: 0xa480,
    second: 0x6b88,
    lengths: [0x6b84, 0x38f4],
    town: &[
        (0x80, 0x1c),
        (0x2_92a0, 0x2_2bc8),
        (0x4_be80, 0x44b8),
        (0x5_3424, 0x1_e4d8),
        (0x7_1900, 0x20),
        (0x7_1924, 0xbe4),
        (0x7_3954, 0x1_6188),
    ],
    values: &[
        ("wallet", "wallet", 0x6f08, 999_999),
        ("savings", "savings", 0x6b8c, 999_999_999),
        ("loan", "loan", 0x6b94, 999_999_999),
        ("island_medals", "island medals", 0x6b9c, 99_999),
        ("meow_coupons", "MEOW coupons", 0x8d1c, 99_999),
    ],
};

// CRC-32C (Castagnoli), reflected, with the usual initial and final inversion.
fn crc32c(bytes: &[u8]) -> u32 {
    !bytes.iter().fold(!0, |mut crc: u32, &byte| {
        crc ^= u32::from(byte);
        for _ in 0..8 {
            crc = (crc >> 1) ^ (0x82f6_3b78 & (crc & 1).wrapping_neg());
        }
        crc
    })
}

// An encrypted integer is a scrambled word, a `u16` salt, a rotation byte, and a check byte.
fn word(bytes: &[u8], offset: usize) -> u32 {
    u32::from_le_bytes([
        bytes[offset],
        bytes[offset + 1],
        bytes[offset + 2],
        bytes[offset + 3],
    ])
}

fn rotation(bytes: &[u8], offset: usize) -> u32 {
    0x1c_u32.wrapping_sub(u32::from(bytes[offset + 6])) % 32
}

fn salt(bytes: &[u8], offset: usize) -> u32 {
    INTEGER_KEY.wrapping_add(word(bytes, offset + 4) & 0xffff)
}

fn check_byte(bytes: &[u8], offset: usize) -> u8 {
    bytes[offset..offset + 4]
        .iter()
        .fold(0xba, |sum: u8, &byte| sum.wrapping_add(byte))
}

fn decrypt(bytes: &[u8], offset: usize) -> u32 {
    word(bytes, offset)
        .rotate_left(rotation(bytes, offset))
        .wrapping_sub(salt(bytes, offset))
}

// An integer field writes its plain value first. These stores then scramble it.
fn encrypt_stores(offset: usize) -> Vec<rules::Store> {
    vec![
        rules::Store::new(scalar(offset, Storage::U32Le), move |bytes| {
            let plain = word(bytes, offset).wrapping_add(salt(bytes, offset));
            Ok(plain.rotate_right(rotation(bytes, offset)).into())
        }),
        byte_store(offset + 7, None, move |bytes| {
            check_byte(bytes, offset).into()
        }),
    ]
}

fn fields(release: &Release) -> Vec<FieldDefinition> {
    let mut fields = Vec::new();
    for player in 0..PLAYERS {
        let base = FIRST_PLAYER + player * release.player_size;
        for &(id, label, offset, max) in release.values {
            let at = base + offset;
            let mut field = catalog_field(
                &format!("slot_{}.{id}", player + 1),
                &format!("Player {} {label}", player + 1),
                at,
                Storage::U32Le,
            )
            .min(0)
            .max(max);
            field.behavior.present_when = Some(rules::Condition::new(move |bytes| {
                Ok(bytes[base + NAME..base + NAME + 2] != [0, 0]
                    && bytes[at + 7] == check_byte(bytes, at))
            }));
            field.behavior.read = Some(rules::ReadValue::new(move |bytes| {
                Ok(decrypt(bytes, at).into())
            }));
            field.behavior.on_edit = encrypt_stores(at);
            fields.push(field);
        }
    }
    fields
}

// Each block is a stored CRC-32C followed by the bytes it covers.
fn sums(release: &Release) -> Vec<Sum> {
    let players = (0..PLAYERS).flat_map(|player| {
        let base = FIRST_PLAYER + player * release.player_size;
        [
            (base, release.lengths[0]),
            (base + release.second, release.lengths[1]),
        ]
    });
    release
        .town
        .iter()
        .copied()
        .chain(players)
        .map(|(offset, length)| {
            Sum::new(offset, Storage::U32Le, move |bytes| {
                i64::from(crc32c(&bytes[offset + 4..offset + 4 + length]))
            })
        })
        .collect()
}

fn game(release: &Release) -> GameDefinition {
    GameDefinition {
        fields: fields(release),
        description: format!(
            "Edits each player's wallet, savings, loan, and island currencies in a decrypted {} {}. The console may still reject a restored save through its secure value.",
            release.name, release.file
        ),
        runtime: runtime(
            "animal_crossing_new_leaf",
            release.name,
            |_| true,
            sums(release),
        ),
        ..GameDefinition::new(
            release.id.into(),
            release.name.into(),
            "nintendo-3ds".into(),
            release.size,
        )
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(
        vec![game(&WELCOME_AMIIBO), game(&ORIGINAL)],
        BTreeMap::new(),
        false,
    )
}

#[cfg(test)]
mod tests {
    use super::super::checked_file::test_support::{assert_contract, assert_refuses_blank};
    use super::*;

    // One named player whose every integer holds zero with salt 0 and rotation byte 0.
    fn save(release: &Release) -> Vec<u8> {
        let mut bytes = vec![0u8; release.size];
        bytes[0xa0 + 0x55a8] = b'M';
        for &(_, _, offset, _) in release.values {
            let at = 0xa0 + offset;
            // rotl(word, 28) equals the key.
            bytes[at..at + 4].copy_from_slice(&0xf187_4328_u32.to_le_bytes());
            bytes[at + 7] = 0xf187_4328_u32
                .to_le_bytes()
                .iter()
                .fold(0xba, |sum: u8, &byte| sum.wrapping_add(byte));
        }
        for sum in sums(release) {
            let value = (sum.compute)(&bytes) as u32;
            bytes[sum.offset..sum.offset + 4].copy_from_slice(&value.to_le_bytes());
        }
        bytes
    }

    #[test]
    fn crc32c_matches_its_check_value() {
        assert_eq!(crc32c(b"123456789"), 0xe306_9283);
    }

    #[test]
    fn integers_decrypt_a_value_the_editor_wrote() {
        // Stored pair for 83991 with salt 0x1234 and rotation byte 5.
        let plain = 83_991_u32
            .wrapping_add(0x8f18_7432 + 0x1234)
            .rotate_right(0x17);
        let mut bytes = [0u8; 8];
        bytes[..4].copy_from_slice(&plain.to_le_bytes());
        bytes[4..7].copy_from_slice(&[0x34, 0x12, 5]);
        assert_eq!(decrypt(&bytes, 0), 83_991);
    }

    #[test]
    fn contract_holds() {
        // Player 1 blocks start at 0xa0 and 0xa0 + 0x6b88.
        assert_contract(
            schemas,
            &save(&WELCOME_AMIIBO),
            &[(0xa0, 4), (0x6c28, 4)],
            &[
                ("slot_1.wallet", SaveValue::U32(999_999), 0x6fa8..0x6fb0),
                (
                    "slot_1.savings",
                    SaveValue::U32(999_999_999),
                    0x6c2c..0x6c34,
                ),
                ("slot_1.loan", SaveValue::U32(1), 0x6c34..0x6c3c),
                (
                    "slot_1.island_medals",
                    SaveValue::U32(99_999),
                    0x6c3c..0x6c44,
                ),
                (
                    "slot_1.meow_coupons",
                    SaveValue::U32(99_999),
                    0x8dbc..0x8dc4,
                ),
            ],
        );
        assert_refuses_blank(schemas, 0x8_9b00);
    }

    #[test]
    fn both_releases_read_back_an_edit() {
        for (index, release, wallet) in [(0, &WELCOME_AMIIBO, 0x6fa8), (1, &ORIGINAL, 0x6ed8)] {
            let bytes = save(release);
            assert_eq!(bytes.len(), release.size);
            let edits = [("slot_1.wallet", SaveValue::U32(123_456))];
            let out = test_run(schemas, index, &test_input(&bytes), &edits).unwrap();
            assert_eq!(decrypt(&out, wallet), 123_456, "{}", release.id);
            assert_eq!(out[wallet + 7], check_byte(&out, wallet));
            assert_eq!(
                test_values(schemas, index, &out)["slot_1.wallet"],
                SaveValue::U32(123_456)
            );
            assert!(!test_values(schemas, index, &out).contains_key("slot_2.wallet"));
        }
    }
}
