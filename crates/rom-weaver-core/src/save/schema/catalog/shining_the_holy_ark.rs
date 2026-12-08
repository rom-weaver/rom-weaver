use super::*;
use crate::save::schema::{rules::Scalar, saturn_backup_ram::max_files};

// The general fields, party statistics, and checksum MUST follow this MIT-licensed source.
// https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/shining-the-holy-ark/saveEditor
// The save file is read from Saturn internal backup RAM (32 KiB, or 64 KiB with the bytes interleaved), as
// the upstream backup RAM reader does. Upstream's per-file slot tabs and raw hook files are not exposed.
// The names, classes, level and experience (their writes also change hidden totals), items, spells,
// formation, location (its write also changes four hidden words), and hidden counters are not exposed.
const SAVE_FORMAT: &str = "saturn_backup_ram";
const NAME_PREFIX: &str = "HOLY_ARK_";
const CHECKSUM_START: usize = 0x20;
const CHECKSUM_OFFSET: usize = 0xbd8;
const WINDOW_SIZE: usize = CHECKSUM_OFFSET + 4;
/// Each matching backup RAM file is one slot; this many windows fit in the 511 usable blocks.
const SLOTS: usize = max_files(WINDOW_SIZE);
const GOLD: usize = 0xb80;
const PLAYTIME: usize = 0xb84;
/// 99 hours 59 minutes 59 seconds at 60 frames per second, plus the last frame.
const PLAYTIME_LIMIT: i64 = (99 * 3600 + 3599) * 60 + 59;
const MEMBERS: usize = 8;
const MEMBER_SIZE: usize = 0xcc;
const HP_MAX: usize = 0x2c;
const HP: usize = 0xa0;
const MP_MAX: usize = 0x2e;
const MP: usize = 0xa2;

const STATS: [(&str, &str, usize); 10] = [
    ("attack", "Attack", 0x30),
    ("defense", "Defense", 0x32),
    ("agility", "Agility", 0x34),
    ("critical", "Critical", 0x36),
    ("technique", "Technique", 0x38),
    ("luck", "Luck", 0x3a),
    ("magic_defense", "Magic defense", 0x3c),
    ("breath_defense", "Breath defense", 0x3e),
    ("hp_max", "Maximum HP", HP_MAX),
    ("mp_max", "Maximum MP", MP_MAX),
];

fn fields() -> Vec<FieldDefinition> {
    let mut fields = vec![
        catalog_field("gold", "Gold", GOLD, Storage::U32Be).max(999_999),
        catalog_field(
            "playtime_frames",
            "Playtime in frames (60 per second)",
            PLAYTIME,
            Storage::U32Be,
        )
        .max(PLAYTIME_LIMIT),
    ];
    for member in 0..MEMBERS {
        let base = member * MEMBER_SIZE;
        let number = member + 1;
        for (id, label, offset) in STATS {
            let mut field = catalog_field(
                &format!("party_{number}.{id}"),
                &format!("Party member {number}: {label}"),
                base + offset,
                Storage::U16Be,
            )
            .max(999);
            if id == "hp_max" {
                field = field.min(1);
            }
            fields.push(field);
        }
        fields.push(
            catalog_field(
                &format!("party_{number}.hp"),
                &format!("Party member {number}: HP"),
                base + HP,
                Storage::U16Be,
            )
            .max(999),
        );
        fields.push(
            catalog_field(
                &format!("party_{number}.mp"),
                &format!("Party member {number}: MP"),
                base + MP,
                Storage::U16Be,
            )
            .max(999),
        );
    }
    fields
}

fn capacity() -> rules::Check {
    let scalar = |offset| Scalar {
        offset,
        storage: Storage::U16Be,
        mask: None,
    };
    capacity_check(
        "A Shining the Holy Ark party member's HP or MP exceeds its maximum.".into(),
        (0..MEMBERS)
            .flat_map(|member| {
                let base = member * MEMBER_SIZE;
                [
                    (scalar(base + HP), scalar(base + HP_MAX)),
                    (scalar(base + MP), scalar(base + MP_MAX)),
                ]
            })
            .collect(),
    )
}

fn game(slot: usize) -> GameDefinition {
    let (id_suffix, name_suffix) = if slot == 0 {
        (String::new(), String::new())
    } else {
        (
            format!("-slot-{}", slot + 1),
            format!(", Slot {}", slot + 1),
        )
    };
    GameDefinition {
        fields: fields(),
        checksums: vec![ChecksumDefinition {
            start: Some(CHECKSUM_START),
            length: Some(CHECKSUM_OFFSET - CHECKSUM_START),
            ..ChecksumDefinition::new(ChecksumAlgorithm::Add32Be, CHECKSUM_OFFSET)
        }],
        description: "Edits the gold, playtime, and party statistics of the save file in Saturn internal backup RAM and repairs its checksum. Names, classes, levels, items, spells, formation, and location are unsupported.".into(),
        runtime: runtime::Runtime {
            edit_checks: vec![capacity()],
            saturn_backup_file: Some(NAME_PREFIX.into()),
            saturn_backup_slot: slot,
            save_format: Some(SAVE_FORMAT.into()),
            ..Default::default()
        },
        ..GameDefinition::new(
            format!("shining-the-holy-ark{id_suffix}"),
            format!("Shining the Holy Ark (Saturn backup RAM{name_suffix})"),
            "saturn".into(),
            WINDOW_SIZE,
        )
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    // The backup RAM file name identifies the game, so an image is recognized unselected.
    build((0..SLOTS).map(game).collect(), BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::save::schema::saturn_backup_ram::{
        FileLookup, SaturnBackupFile,
        test_support::{TestFile, ram},
    };

    const FILE: &str = "HOLY_ARK_01";

    fn window() -> Vec<u8> {
        let mut bytes: Vec<u8> = (0..WINDOW_SIZE)
            .map(|index| (index * 29 + 1) as u8)
            .collect();
        bytes[GOLD..GOLD + 4].copy_from_slice(&5000u32.to_be_bytes());
        bytes[PLAYTIME..PLAYTIME + 4].copy_from_slice(&90_000u32.to_be_bytes());
        for member in 0..MEMBERS {
            let base = member * MEMBER_SIZE;
            bytes[base + HP_MAX..base + HP_MAX + 2].copy_from_slice(&120u16.to_be_bytes());
            bytes[base + HP..base + HP + 2].copy_from_slice(&100u16.to_be_bytes());
            bytes[base + MP_MAX..base + MP_MAX + 2].copy_from_slice(&60u16.to_be_bytes());
            bytes[base + MP..base + MP + 2].copy_from_slice(&50u16.to_be_bytes());
        }
        let sum = bytes[CHECKSUM_START..CHECKSUM_OFFSET]
            .iter()
            .fold(0u32, |sum, byte| sum.wrapping_add(u32::from(*byte)));
        bytes[CHECKSUM_OFFSET..].copy_from_slice(&sum.to_be_bytes());
        bytes
    }

    fn files(name: &'static str) -> Vec<TestFile<'static>> {
        vec![
            TestFile {
                name: "OTHER",
                window: vec![0x22; 0x60],
                first: 2,
                data: vec![3, 4],
            },
            TestFile {
                name,
                window: window(),
                first: 30,
                data: (200..260).rev().collect(),
            },
        ]
    }

    fn image(interleave: bool) -> Vec<u8> {
        ram(&files(FILE), interleave)
    }

    fn handler() -> SchemaSaveHandler {
        schemas().remove(0)
    }

    fn input(bytes: Vec<u8>) -> SaveDetectionInput {
        SaveDetectionInput {
            bytes,
            selected_game: Some("shining-the-holy-ark".into()),
            rom_sha1: None,
        }
    }

    fn edit(field: &str, value: u32) -> SaveEdit {
        SaveEdit {
            field: field.into(),
            value: SaveValue::U32(value),
        }
    }

    fn apply(bytes: &[u8], edits: &[SaveEdit]) -> Result<Option<Vec<u8>>> {
        let handler = handler();
        let game = handler.definitions().remove(0).identity;
        Ok(handler
            .apply(&input(bytes.to_vec()), &game, edits, false)?
            .bytes)
    }

    fn document(bytes: &[u8]) -> Result<SaveDocument> {
        let handler = handler();
        let game = handler.definitions().remove(0).identity;
        handler.parse(&input(bytes.to_vec()), &game)
    }

    fn value(bytes: &[u8], field: &str) -> SaveValue {
        document(bytes)
            .unwrap()
            .fields
            .into_iter()
            .find(|candidate| candidate.id == field)
            .unwrap_or_else(|| panic!("{field} is missing"))
            .value
    }

    fn error_code(result: Result<Option<Vec<u8>>>) -> String {
        match result {
            Err(RomWeaverError::ValidationCode(error)) => error.code().to_owned(),
            other => panic!("expected a validation code error, got {other:?}"),
        }
    }

    #[test]
    fn edits_round_trip_repair_the_checksum_and_stay_inside_the_file() {
        for interleave in [false, true] {
            let bytes = image(interleave);
            assert!(document(&bytes).unwrap().integrity.issues.is_empty());
            let out = apply(
                &bytes,
                &[
                    edit("gold", 999_999),
                    edit("playtime_frames", 123_456),
                    edit("party_1.attack", 321),
                    edit("party_8.hp_max", 700),
                    edit("party_8.hp", 650),
                    edit("party_3.mp", 55),
                ],
            )
            .unwrap()
            .unwrap();
            assert_eq!(value(&out, "gold"), SaveValue::U32(999_999));
            assert_eq!(value(&out, "party_8.hp"), SaveValue::U32(650));
            assert_eq!(value(&out, "party_3.mp"), SaveValue::U32(55));
            assert!(document(&out).unwrap().integrity.issues.is_empty());
            let changed: Vec<usize> = (0..bytes.len()).filter(|i| bytes[*i] != out[*i]).collect();
            assert!(changed.len() <= 20, "{}", changed.len());
            if interleave {
                assert!(changed.iter().all(|offset| offset % 2 == 1));
            }
        }
    }

    #[test]
    fn limits_and_party_maximums_are_enforced() {
        let bytes = image(false);
        for bad in [
            edit("gold", 1_000_000),
            edit("party_1.attack", 1000),
            edit("party_1.hp_max", 0),
            edit("party_1.hp", 121),
            edit("party_2.mp", 61),
            edit("party_9.attack", 1),
            edit("playtime_frames", 21_600_000),
        ] {
            assert!(apply(&bytes, &[bad]).is_err());
        }
    }

    #[test]
    fn a_no_edit_write_is_byte_identical() {
        for interleave in [false, true] {
            let bytes = image(interleave);
            assert_eq!(apply(&bytes, &[]).unwrap(), None);
            let same = SaveEdit {
                field: "gold".into(),
                value: value(&bytes, "gold"),
            };
            assert_eq!(apply(&bytes, &[same]).unwrap(), None);
        }
    }

    #[test]
    fn a_wrong_checksum_is_reported_and_blocks_edits() {
        for interleave in [false, true] {
            let bytes = image(interleave);
            let FileLookup::Found(file) =
                SaturnBackupFile::find(&bytes, NAME_PREFIX, 0, WINDOW_SIZE)
            else {
                panic!("the save file is missing");
            };
            let mut stale = file.read(&bytes);
            stale[CHECKSUM_OFFSET] ^= 0x80;
            let stale = file.write(&bytes, &stale).unwrap();
            assert!(!document(&stale).unwrap().integrity.issues.is_empty());
            assert_eq!(
                error_code(apply(&stale, &[edit("gold", 1)])),
                "save_integrity_invalid"
            );
        }
    }

    fn slot_game(slot: usize) -> String {
        if slot == 0 {
            "shining-the-holy-ark".into()
        } else {
            format!("shining-the-holy-ark-slot-{}", slot + 1)
        }
    }

    /// One save file per name, gold `(position in names + 1) * 1000`. The files sit in the RAM in
    /// reverse name order (the last name at the lowest block), so reading in block order differs
    /// from the name order the slots follow.
    fn multi_image(names: &[&'static str], interleave: bool) -> Vec<u8> {
        let files: Vec<TestFile> = names
            .iter()
            .enumerate()
            .map(|(index, name)| {
                let position = names.len() - 1 - index;
                let mut bytes = window();
                let gold = (index as u32 + 1) * 1000;
                bytes[GOLD..GOLD + 4].copy_from_slice(&gold.to_be_bytes());
                let sum = bytes[CHECKSUM_START..CHECKSUM_OFFSET]
                    .iter()
                    .fold(0u32, |sum, byte| sum.wrapping_add(u32::from(*byte)));
                bytes[CHECKSUM_OFFSET..].copy_from_slice(&sum.to_be_bytes());
                TestFile {
                    name,
                    window: bytes,
                    first: 1 + position * 100,
                    data: (position * 100 + 20..position * 100 + 80).collect(),
                }
            })
            .collect();
        ram(&files, interleave)
    }

    fn slot_call(
        bytes: &[u8],
        slot: usize,
        edits: &[SaveEdit],
    ) -> Result<(SaveDocument, Option<Vec<u8>>)> {
        let handler = schemas()
            .into_iter()
            .find(|handler| handler.definitions()[0].identity.id == slot_game(slot))
            .unwrap_or_else(|| panic!("slot {slot} has no profile"));
        let game = handler.definitions().remove(0).identity;
        let selected = SaveDetectionInput {
            bytes: bytes.to_vec(),
            selected_game: Some(slot_game(slot)),
            rom_sha1: None,
        };
        let document = handler.parse(&selected, &game)?;
        let out = handler.apply(&selected, &game, edits, false)?.bytes;
        Ok((document, out))
    }

    fn gold(document: &SaveDocument) -> SaveValue {
        document
            .fields
            .iter()
            .find(|field| field.id == "gold")
            .unwrap()
            .value
            .clone()
    }

    fn assert_slot_edits_only_itself(bytes: &[u8], slots: usize, slot: usize) {
        let (document, same) = slot_call(bytes, slot, &[]).unwrap();
        assert_eq!(gold(&document), SaveValue::U32((slot as u32 + 1) * 1000));
        assert!(same.is_none_or(|out| out == bytes));
        let (_, edited) = slot_call(bytes, slot, &[edit("gold", 77)]).unwrap();
        let edited = edited.unwrap();
        for other in 0..slots {
            let (document, _) = slot_call(&edited, other, &[]).unwrap();
            let expected = if other == slot {
                77
            } else {
                (other as u32 + 1) * 1000
            };
            assert_eq!(gold(&document), SaveValue::U32(expected));
        }
        let changed = edited.iter().zip(bytes).filter(|(a, b)| a != b).count();
        assert!(changed > 0 && changed <= 8, "{changed} bytes changed");
    }

    #[test]
    fn each_slot_edits_only_its_own_file_in_name_order() {
        assert_eq!(SLOTS, 9);
        let sets: [&[&str]; 2] = [
            &["HOLY_ARK_2", "HOLY_ARK_10"],
            &["HOLY_ARK_2", "HOLY_ARK_3", "HOLY_ARK_10"],
        ];
        for names in sets {
            for interleave in [false, true] {
                let bytes = multi_image(names, interleave);
                for slot in 0..names.len() {
                    assert_slot_edits_only_itself(&bytes, names.len(), slot);
                }
                assert_eq!(
                    error_code(slot_call(&bytes, names.len(), &[]).map(|(_, out)| out)),
                    "save_file_missing"
                );
            }
        }
    }

    #[test]
    fn missing_short_and_garbage_inputs_are_rejected() {
        let missing = ram(&files("OTHER_ARK"), false);
        assert_eq!(error_code(apply(&missing, &[])), "save_file_missing");
        let short = ram(
            &[TestFile {
                name: FILE,
                window: window()[..0x200].to_vec(),
                first: 30,
                data: vec![200, 201, 202, 203, 204, 205, 206, 207],
            }],
            false,
        );
        assert_eq!(error_code(apply(&short, &[])), "save_size_invalid");
        for bytes in [
            vec![0u8; 0x8000],
            vec![0xff; 0x10000],
            window(),
            image(false)[..0x7fff].to_vec(),
            Vec::new(),
        ] {
            assert_eq!(error_code(apply(&bytes, &[])), "save_backup_ram_invalid");
        }
    }
}
