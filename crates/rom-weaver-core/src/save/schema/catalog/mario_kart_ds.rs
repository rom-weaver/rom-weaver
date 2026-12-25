//! Mario Kart DS.
//!
//! The game encrypts each section of the save. Each section ends with a CRC-16 of its plain bytes.
//! The first encrypted word holds a known magic, which gives the section key.
//! The codec leaves that word encrypted, so an edit keeps the key.
//!
//! Facts only:
//! - `save_Base.hpp`, `save_Crypto.cpp`, `save_Format.cpp`, and the save editor in
//!   <https://github.com/XorTroll/mkds-re/tree/4124540cfc0526f4febed62fe3227518f0f64f47/tools>:
//!   the sections, key tables, CRC, records, and unlock flags.
//! - `SavEncryptor.cs` in
//!   <https://github.com/SuuperW/MKDS-Save-Editor/tree/fb5ee28c75e3c133ee8b836447d610dd901955f2>:
//!   the same cipher.

use super::checked_file::{Sum, runtime};
use super::*;
use tracing::debug;

const SAVE_SIZE: usize = 0x4_0000;
const SIGNATURE: &[u8] = b"MKDSSV10";

#[derive(Clone, Copy)]
struct Section {
    start: usize,
    length: usize,
    magic: &'static [u8; 4],
    /// Offset of the magic. Encryption starts here.
    key_at: usize,
}

const HEADER: Section = Section {
    start: 0,
    length: 0x100,
    magic: b"NKSY",
    key_at: 8,
};
const GRAND_PRIX: Section = Section {
    start: 0x400,
    length: 0x400,
    magic: b"NKGP",
    key_at: 0,
};
const MISSIONS: Section = Section {
    start: 0x1e00,
    length: 0x100,
    magic: b"NKMR",
    key_at: 0,
};
const SECTIONS: [Section; 3] = [HEADER, GRAND_PRIX, MISSIONS];
/// The codec covers every section in [`SECTIONS`].
const CODED_LENGTH: usize = 0x1f00;

const NICKNAME: usize = 0x0c;
const NICKNAME_UNITS: usize = 10;
const UNLOCKS: usize = 0x20;
const CUP_RECORDS: usize = GRAND_PRIX.start + 4;
const CUP_RECORD_SIZE: usize = 0x1c;
/// Offset of the rank in a cup record. Bit 0 of the first byte marks a saved record.
const CUP_RANK: usize = 3;
const MISSION_RESULTS: usize = MISSIONS.start + 4;

const KEY_TABLE: [u32; 29] = [
    0xb6f2_ba0c,
    0x1a88_bef7,
    0x0ddc_276b,
    0xb000_f810,
    0x6d25_4a35,
    0x4c69_572c,
    0x0e49_cfc2,
    0xa439_1d94,
    0x98e1_99e1,
    0x10f8_8349,
    0xa7cc_e380,
    0xf428_7c11,
    0x9385_7987,
    0xf1f1_171f,
    0x3487_b1fa,
    0x65b8_8727,
    0xa171_1a9c,
    0x2338_b1fe,
    0xf742_b4df,
    0xa332_35ec,
    0x5350_d303,
    0xc9c1_be55,
    0xc4fd_2e1d,
    0x8039_e1db,
    0xb638_6f71,
    0x34cb_b389,
    0x1224_001a,
    0x59cd_ea11,
    0x5371_f238,
];
const TABLE_A: [u32; 19] = [
    0x83f3_e485,
    0x1f85_4511,
    0x33fa_e87b,
    0xa694_9a1e,
    0xdb1d_a3c5,
    0xd598_6a2f,
    0xaf6c_c662,
    0xfb04_bd0f,
    0x573f_3084,
    0xdfb9_a74f,
    0xf60a_05b6,
    0xdf57_e7c7,
    0x1172_3659,
    0x8eae_9859,
    0xe08e_b664,
    0xd310_802a,
    0x498b_2fa5,
    0x5554_52f1,
    0xe557_5c26,
];
const TABLE_B: [u32; 11] = [
    0xc0a2_cfb9,
    0xfca4_f59a,
    0xd87e_2588,
    0xb615_dd30,
    0xeacc_91ee,
    0xb6a8_f95d,
    0x7bd8_b080,
    0xcec1_1555,
    0x59ce_f8ce,
    0xfff8_8db3,
    0xa867_f2a3,
];
const TABLE_C: [u32; 17] = [
    0x54e8_5ea2,
    0xde7c_e656,
    0xd252_61b4,
    0x401d_1ec4,
    0x220d_ece2,
    0x1f0c_f6f4,
    0x7176_b2a6,
    0x58d6_02ec,
    0x859d_5b49,
    0xe525_8b0c,
    0xb31a_2910,
    0x2dde_04b1,
    0xeeef_a031,
    0x5b85_2490,
    0x44ad_6965,
    0x8e32_06a5,
    0x5e22_b868,
];

const CLASSES: [(&str, &str); 4] = [
    ("50cc", "50cc"),
    ("100cc", "100cc"),
    ("150cc", "150cc"),
    ("mirror", "Mirror"),
];
const CUPS: [&str; 8] = [
    "Mushroom",
    "Flower",
    "Star",
    "Special",
    "Shell",
    "Banana",
    "Leaf",
    "Lightning",
];
const RANKS: [&str; 8] = [
    "E",
    "D",
    "C",
    "B",
    "A",
    "One star",
    "Two stars",
    "Three stars",
];
const MISSION_LEVELS: usize = 7;
const MISSION_STAGES: usize = 9;
/// Unlock flags in bit order, as (field ID, label).
const UNLOCK_FLAGS: [(&str, &str); 24] = [
    (
        "mushroom_flower_50cc",
        "Mushroom and Flower cups won at 50cc",
    ),
    (
        "mushroom_flower_100cc",
        "Mushroom and Flower cups won at 100cc",
    ),
    (
        "mushroom_flower_150cc",
        "Mushroom and Flower cups won at 150cc",
    ),
    (
        "mushroom_flower_mirror",
        "Mushroom and Flower cups won in Mirror",
    ),
    ("star_50cc", "Star Cup won at 50cc"),
    ("star_100cc", "Star Cup won at 100cc"),
    ("star_150cc", "Star Cup won at 150cc"),
    ("star_mirror", "Star Cup won in Mirror"),
    ("shell_banana_50cc", "Shell and Banana cups won at 50cc"),
    ("shell_banana_100cc", "Shell and Banana cups won at 100cc"),
    ("shell_banana_150cc", "Shell and Banana cups won at 150cc"),
    ("shell_banana_mirror", "Shell and Banana cups won in Mirror"),
    ("leaf_50cc", "Leaf Cup won at 50cc"),
    ("leaf_100cc", "Leaf Cup won at 100cc"),
    ("leaf_150cc", "Leaf Cup won at 150cc"),
    ("leaf_mirror", "Leaf Cup won in Mirror"),
    (
        "special_lightning_150cc",
        "Special and Lightning cups won at 150cc",
    ),
    ("kart_set_1", "Extra kart set 1"),
    ("kart_set_2", "Extra kart set 2"),
    ("kart_set_3", "Extra kart set 3"),
    ("dry_bones", "Dry Bones"),
    ("daisy", "Daisy"),
    ("waluigi", "Waluigi"),
    ("rob", "R.O.B."),
];

/// Returns the word to XOR with word `index` of a section whose first key is `first`.
fn key_word(first: usize, index: usize) -> u32 {
    let a = index / (TABLE_B.len() * TABLE_C.len());
    KEY_TABLE[(first + a / TABLE_A.len()) % KEY_TABLE.len()]
        .wrapping_add(TABLE_A[a % TABLE_A.len()])
        .wrapping_add(TABLE_B[index % TABLE_B.len()])
        .wrapping_add(TABLE_C[index / TABLE_B.len() % TABLE_C.len()])
}

/// Returns the first key that decrypts the magic of `section`.
fn first_key(bytes: &[u8], section: Section) -> Option<usize> {
    let at = section.start + section.key_at;
    let cipher = u32::from_le_bytes(*bytes[at..].first_chunk()?);
    let plain = u32::from_le_bytes(*section.magic);
    (0..KEY_TABLE.len()).find(|&first| cipher ^ key_word(first, 0) == plain)
}

/// Encrypts or decrypts every section after its magic. It is its own inverse.
fn transform(bytes: &mut [u8]) {
    for section in SECTIONS {
        let Some(first) = first_key(bytes, section) else {
            continue;
        };
        let encrypted = &mut bytes[section.start + section.key_at..section.start + section.length];
        for (index, word) in encrypted.chunks_exact_mut(4).enumerate().skip(1) {
            for (byte, key) in word.iter_mut().zip(key_word(first, index).to_le_bytes()) {
                *byte ^= key;
            }
        }
    }
}

/// The CRC-16 of a decoded section, with the two words at its end read as zero.
fn checksum(bytes: &[u8], section: Section) -> i64 {
    let mut plain = bytes[section.start..section.start + section.length - 4].to_vec();
    plain[section.key_at..section.key_at + 4].copy_from_slice(section.magic);
    plain.extend([0, 0]);
    i64::from(crate::save::schema::crc16_ccitt(0, plain))
}

fn signature(bytes: &[u8]) -> bool {
    let recognized = bytes.starts_with(SIGNATURE)
        && SECTIONS
            .iter()
            .all(|&section| first_key(bytes, section).is_some());
    if !recognized {
        debug!("Mario Kart DS signature or section key not found");
    }
    recognized
}

fn name_codec() -> text::TextCodec {
    // Printable ASCII, Latin-1 letters, and the button glyphs of the DS system font.
    let characters: String = (' '..='~')
        .chain('\u{c0}'..='\u{ff}')
        .chain('\u{e000}'..='\u{e028}')
        .collect();
    let mut codec = ascii_name_codec(&characters, NICKNAME_UNITS, 0, true, "nickname");
    codec.unit = text::TextUnit::U16Le;
    codec.max_units = Some(NICKNAME_UNITS);
    codec.decode_invalid = text::DecodeInvalid::Replacement {
        character: char::REPLACEMENT_CHARACTER,
    };
    codec
}

fn nickname_field() -> FieldDefinition {
    name_text(
        catalog_field("profile.nickname", "Nickname", NICKNAME, Storage::Ascii),
        (NICKNAME_UNITS * 2) as u8,
        NICKNAME_UNITS as u8,
        "nickname",
    )
}

fn unlock_fields() -> impl Iterator<Item = FieldDefinition> {
    UNLOCK_FLAGS.iter().enumerate().map(|(bit, (id, label))| {
        catalog_field(
            &format!("unlocks.{id}"),
            label,
            UNLOCKS + bit / 8,
            Storage::Bit,
        )
        .bit((bit % 8) as u8)
    })
}

fn rank_field(class: usize, cup: usize) -> FieldDefinition {
    let (class_id, class_name) = CLASSES[class];
    let record = CUP_RECORDS + (class * CUPS.len() + cup) * CUP_RECORD_SIZE;
    let ranks: Vec<_> = RANKS.into_iter().zip(0..).collect();
    let mut field = catalog_field(
        &format!("grand_prix_{class_id}.{}_rank", id_part(CUPS[cup])),
        &format!("{class_name} {} Cup rank", CUPS[cup]),
        record + CUP_RANK,
        Storage::U8,
    )
    .choices(choices(&ranks));
    field.behavior.present_when = Some(rules::Condition::new(move |bytes| {
        Ok(bytes[record] & 1 != 0)
    }));
    field
}

fn mission_field(level: usize, stage: usize) -> FieldDefinition {
    // Bit 0 marks a cleared mission. The other bits hold the rank.
    let mut results = vec![("Not cleared", 0)];
    results.extend(RANKS.into_iter().zip((1..).step_by(2)));
    catalog_field(
        &format!("missions_level_{}.stage_{}", level + 1, stage + 1),
        &format!("Level {} mission {} rank", level + 1, stage + 1),
        MISSION_RESULTS + level * MISSION_STAGES + stage,
        Storage::U8,
    )
    .choices(choices(&results))
}

fn game() -> GameDefinition {
    let mut fields = vec![nickname_field()];
    fields.extend(unlock_fields());
    for class in 0..CLASSES.len() {
        fields.extend((0..CUPS.len()).map(|cup| rank_field(class, cup)));
    }
    for level in 0..MISSION_LEVELS {
        fields.extend((0..MISSION_STAGES).map(|stage| mission_field(level, stage)));
    }
    let sums = SECTIONS
        .into_iter()
        .map(|section| {
            Sum::new(
                section.start + section.length - 2,
                Storage::U16Be,
                move |bytes| checksum(bytes, section),
            )
        })
        .collect();
    let mut runtime = runtime("mario_kart_ds", "Mario Kart DS", signature, sums);
    runtime.codec = Some(runtime::ByteCodec {
        region: 0..CODED_LENGTH,
        decode: transform,
        encode: transform,
    });
    runtime.after_edit.insert(
        0,
        refuse_blank_name(
            NICKNAME..NICKNAME + NICKNAME_UNITS * 2,
            &[0, b' '],
            "save_name_empty",
        ),
    );
    GameDefinition {
        fields,
        description: "Edits the nickname, unlock flags, Grand Prix ranks, and mission ranks of a \
            raw 256 KiB save. Time trial records, ghosts, the emblem, friend codes, and trophies \
            are unsupported. Requires a game-made template."
            .into(),
        runtime,
        ..GameDefinition::new(
            "mario-kart-ds".into(),
            "Mario Kart DS".into(),
            "nintendo-ds".into(),
            SAVE_SIZE,
        )
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(
        vec![game()],
        BTreeMap::from([("nickname".into(), name_codec())]),
        false,
    )
}

#[cfg(test)]
mod tests {
    use super::super::checked_file::test_support::assert_contract;
    use super::*;

    const NICK: usize = 0x0c;

    // The record counter of the game, kept separate from `key_word`.
    fn encrypt(bytes: &mut [u8], start: usize, end: usize, mut first: usize) {
        let (mut a, mut b, mut c) = (0, 0, 0);
        for word in bytes[start..end].chunks_exact_mut(4) {
            let key = KEY_TABLE[first]
                .wrapping_add(TABLE_A[a])
                .wrapping_add(TABLE_B[b])
                .wrapping_add(TABLE_C[c]);
            let plain = u32::from_le_bytes(word.try_into().unwrap());
            word.copy_from_slice(&(plain ^ key).to_le_bytes());
            b += 1;
            if b == 11 {
                (b, c) = (0, c + 1);
            }
            if c == 17 {
                (c, a) = (0, a + 1);
            }
            if a == 19 {
                (a, first) = (0, (first + 1) % 29);
            }
        }
    }

    // CRC-16 as the game computes it: data bits enter at the low end.
    fn game_crc(bytes: &[u8]) -> u16 {
        let mut crc = 0u16;
        for &byte in bytes {
            for bit in (0..8).rev() {
                let carry = crc & 0x8000 != 0;
                crc <<= 1;
                if carry {
                    crc ^= 0x1021;
                }
                crc ^= u16::from(byte >> bit & 1);
            }
        }
        crc
    }

    // `place` is the start, length, and encryption start of a section.
    fn seal(bytes: &mut [u8], place: (usize, usize, usize), first: usize) {
        let (start, length, key_at) = place;
        let section = &mut bytes[start..start + length];
        section[length - 4..].fill(0);
        let crc = game_crc(section);
        section[length - 4] = 0x5a;
        section[length - 2..].copy_from_slice(&crc.to_be_bytes());
        encrypt(section, key_at, length, first);
    }

    // A nickname of "Ab", a saved record for every cup but the last, and one cleared mission.
    fn save() -> Vec<u8> {
        let mut bytes = vec![0u8; SAVE_SIZE];
        bytes[..8].copy_from_slice(b"MKDSSV10");
        bytes[8..12].copy_from_slice(b"NKSY");
        bytes[NICK..NICK + 4].copy_from_slice(&[b'A', 0, b'b', 0]);
        bytes[0x400..0x404].copy_from_slice(b"NKGP");
        for record in 0..31 {
            bytes[0x404 + record * 0x1c] = 1;
        }
        bytes[0x1e00..0x1e04].copy_from_slice(b"NKMR");
        bytes[0x1e04] = 0x0b;
        seal(&mut bytes, (0, 0x100, 8), 2);
        seal(&mut bytes, (0x400, 0x400, 0), 28);
        seal(&mut bytes, (0x1e00, 0x100, 0), 19);
        bytes
    }

    fn decoded(mut bytes: Vec<u8>) -> Vec<u8> {
        transform(&mut bytes[..CODED_LENGTH]);
        bytes
    }

    #[test]
    fn key_stream_matches_known_words() {
        let words = [0, 1, 11, 187, 1407, 3553].map(|index| key_word(28, index));
        assert_eq!(
            words,
            [
                0xecf1_0518,
                0x28f3_2af9,
                0x7685_8ccc,
                0x8882_65a4,
                0x7c7b_fd33,
                0x5071_ccec
            ]
        );
    }

    #[test]
    fn edits_change_only_their_section_and_its_checksum() {
        assert_contract(
            schemas,
            &save(),
            &[(0xfe, 2), (0x7fe, 2), (0x1efe, 2)],
            &[
                (
                    "profile.nickname",
                    SaveValue::Text("Zed".into()),
                    0x0c..0x20,
                ),
                (
                    "unlocks.mushroom_flower_50cc",
                    SaveValue::Bool(true),
                    0x20..0x21,
                ),
                ("unlocks.rob", SaveValue::Bool(true), 0x22..0x23),
                (
                    "grand_prix_50cc.mushroom_rank",
                    SaveValue::Enum("Three stars".into()),
                    0x407..0x408,
                ),
                (
                    "grand_prix_mirror.leaf_rank",
                    SaveValue::Enum("D".into()),
                    0x407 + 30 * 0x1c..0x408 + 30 * 0x1c,
                ),
                (
                    "missions_level_1.stage_1",
                    SaveValue::Enum("Three stars".into()),
                    0x1e04..0x1e05,
                ),
                (
                    "missions_level_7.stage_9",
                    SaveValue::Enum("E".into()),
                    0x1e42..0x1e43,
                ),
            ],
        );
    }

    #[test]
    fn the_edited_file_holds_the_values_and_the_game_checksums() {
        let output = test_run(
            schemas,
            0,
            &test_input(&save()),
            &[
                ("profile.nickname", SaveValue::Text("Abcdefghij".into())),
                ("unlocks.daisy", SaveValue::Bool(true)),
                ("missions_level_1.stage_2", SaveValue::Enum("A".into())),
            ],
        )
        .expect("apply");
        let plain = decoded(output);
        let name: Vec<u8> = "Abcdefghij".bytes().flat_map(|byte| [byte, 0]).collect();
        assert_eq!(plain[NICK..NICK + 20], name);
        assert_eq!(plain[0x22], 0x20);
        assert_eq!(plain[0x1e05], 9);
        let mut header = plain[..0x100].to_vec();
        header[8..12].copy_from_slice(b"NKSY");
        header[0xfc..].fill(0);
        assert_eq!(plain[0xfe..0x100], game_crc(&header).to_be_bytes());
        assert_eq!(plain[0xfc], 0x5a, "the unused word stays");
    }

    #[test]
    fn a_cup_without_a_record_has_no_rank() {
        let values = test_values(schemas, 0, &save());
        assert!(values.contains_key("grand_prix_mirror.leaf_rank"));
        assert!(!values.contains_key("grand_prix_mirror.lightning_rank"));
        assert!(
            test_run(
                schemas,
                0,
                &test_input(&save()),
                &[(
                    "grand_prix_mirror.lightning_rank",
                    SaveValue::Enum("E".into())
                )],
            )
            .is_err()
        );
        assert_eq!(
            values["missions_level_1.stage_1"],
            SaveValue::Enum("One star".into())
        );
    }

    #[test]
    fn damaged_and_blank_saves_are_refused() {
        for byte in [0x00, 0xff, 0xa5] {
            let blank = vec![byte; SAVE_SIZE];
            assert!(test_run(schemas, 0, &test_input(&blank), &[]).is_err());
        }
        for offset in [0, 8, 0x50, 0x400, 0x500, 0x1e00, 0x1e80] {
            let mut bytes = save();
            bytes[offset] ^= 1;
            let result = test_run(schemas, 0, &test_input(&bytes), &[]);
            assert!(result.is_err(), "offset {offset:#x}");
        }
    }

    #[test]
    fn a_blank_or_unsupported_nickname_is_refused() {
        for name in ["", " ", "Elevenchars", "\u{3042}"] {
            let edit = [("profile.nickname", SaveValue::Text(name.into()))];
            let result = test_run(schemas, 0, &test_input(&save()), &edit);
            assert!(result.is_err(), "{name:?}");
        }
    }
}
