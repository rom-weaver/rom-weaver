use super::*;
use crate::save::schema::{rules::Scalar, saturn_backup_ram::max_files};

// The general fields, party statistics, and checksum MUST follow this MIT-licensed source.
// https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/shining-force-3/saveEditor
// The save file is read from Saturn internal backup RAM (32 KiB, or 64 KiB with the bytes interleaved), as
// the upstream backup RAM reader does. The three scenarios have their own save files and layouts, so each
// is its own game. Upstream's per-file slot tabs, raw hook files, names, locations, items, spells,
// conditions, resistances, friendship, formation, and headquarters inventory are not exposed. The
// scenario 3 party sits at a shifted base that is not verifiable here, so only its general fields are.
const SAVE_FORMAT: &str = "saturn_backup_ram";
const CHECKSUM_OFFSET: usize = 0x24;
const CHECKSUM_START: usize = 0x28;
const PLAYTIME: usize = 0x30;
const GOLD: usize = 0x38;
const MEMBER_SIZE: usize = 0xb0;
/// 999 hours 59 minutes 59 seconds at 60 frames per second, plus the last frame.
const PLAYTIME_LIMIT: i64 = (999 * 3600 + 3599) * 60 + 59;

struct Scenario {
    number: u8,
    name_prefix: &'static str,
    checksum_end: usize,
    members: usize,
}

const SCENARIOS: [Scenario; 3] = [
    Scenario {
        number: 1,
        name_prefix: "SFORCE31_",
        checksum_end: 0x3288,
        members: 20,
    },
    Scenario {
        number: 2,
        name_prefix: "SFORCE32_",
        checksum_end: 0x3f98,
        members: 40,
    },
    Scenario {
        number: 3,
        name_prefix: "SFORCE33_",
        checksum_end: 0x5f38,
        members: 0,
    },
];

struct Stat {
    id: &'static str,
    label: &'static str,
    offset: usize,
    storage: Storage,
    min: i64,
    max: i64,
}

const fn stat(
    id: &'static str,
    label: &'static str,
    (offset, storage): (usize, Storage),
    (min, max): (i64, i64),
) -> Stat {
    Stat {
        id,
        label,
        offset,
        storage,
        min,
        max,
    }
}

const STATS: [Stat; 12] = [
    stat("level", "Level", (0x242b, Storage::U8), (1, 99)),
    stat("experience", "Experience", (0x24ad, Storage::U8), (0, 99)),
    stat("hp_max", "Maximum HP", (0x2428, Storage::U16Be), (1, 999)),
    stat("hp", "HP", (0x249a, Storage::U16Be), (0, 65535)),
    stat("mp_max", "Maximum MP", (0x242a, Storage::U8), (0, 255)),
    stat("mp", "MP", (0x249c, Storage::U8), (0, 255)),
    stat("attack", "Attack", (0x242c, Storage::U8), (0, 255)),
    stat("defense", "Defense", (0x242d, Storage::U8), (0, 255)),
    stat("agility", "Agility", (0x242e, Storage::U8), (0, 255)),
    stat("speed", "Speed", (0x242f, Storage::U8), (0, 255)),
    stat("luck", "Luck", (0x2430, Storage::U8), (0, 255)),
    stat("move", "Move", (0x24a0, Storage::U8), (0, 15)),
];

fn scalar(offset: usize, storage: Storage) -> Scalar {
    Scalar {
        offset,
        storage,
        mask: None,
    }
}

fn fields(scenario: &Scenario) -> Vec<FieldDefinition> {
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
    for member in 0..scenario.members {
        let base = member * MEMBER_SIZE;
        for stat in &STATS {
            fields.push(
                catalog_field(
                    &format!("party_{}.{}", member + 1, stat.id),
                    &format!("Party member {}: {}", member + 1, stat.label),
                    base + stat.offset,
                    stat.storage,
                )
                .min(stat.min)
                .max(stat.max),
            );
        }
    }
    fields
}

fn capacity(scenario: &Scenario) -> Vec<rules::Check> {
    let pairs = (0..scenario.members)
        .flat_map(|member| {
            let base = member * MEMBER_SIZE;
            [
                (0x249a, Storage::U16Be, 0x2428),
                (0x249c, Storage::U8, 0x242a),
            ]
            .map(|(current, storage, maximum)| {
                (
                    scalar(base + current, storage),
                    scalar(base + maximum, storage),
                )
            })
        })
        .collect::<Vec<_>>();
    if pairs.is_empty() {
        return Vec::new();
    }
    vec![capacity_check(
        format!(
            "A Shining Force III scenario {} party member's HP or MP exceeds its maximum.",
            scenario.number
        ),
        pairs,
    )]
}

fn game((scenario, slot): (&Scenario, usize)) -> GameDefinition {
    GameDefinition {
        fields: fields(scenario),
        checksums: vec![ChecksumDefinition {
            start: Some(CHECKSUM_START),
            length: Some(scenario.checksum_end - CHECKSUM_START),
            ..ChecksumDefinition::new(ChecksumAlgorithm::Add32Be, CHECKSUM_OFFSET)
        }],
        description: if scenario.members == 0 {
            "Edits the gold and playtime of the scenario save file in Saturn internal backup RAM and repairs its checksum. The party and every other record are unsupported.".into()
        } else {
            "Edits the gold, playtime, and party statistics of the scenario save file in Saturn internal backup RAM and repairs its checksum. Names, classes, items, spells, locations, and the other records are unsupported.".into()
        },
        runtime: runtime::Runtime {
            edit_checks: capacity(scenario),
            saturn_backup_file: Some(scenario.name_prefix.into()),
            saturn_backup_slot: slot,
            save_format: Some(SAVE_FORMAT.into()),
            ..Default::default()
        },
        ..GameDefinition::new(
            if slot == 0 {
                format!("shining-force-3-scenario-{}", scenario.number)
            } else {
                format!(
                    "shining-force-3-scenario-{}-slot-{}",
                    scenario.number,
                    slot + 1
                )
            },
            if slot == 0 {
                format!(
                    "Shining Force III (Scenario {}, Saturn backup RAM)",
                    scenario.number
                )
            } else {
                format!(
                    "Shining Force III (Scenario {}, Saturn backup RAM, Slot {})",
                    scenario.number,
                    slot + 1
                )
            },
            "saturn".into(),
            scenario.checksum_end,
        )
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(
        SCENARIOS
            .iter()
            .flat_map(|scenario| {
                // Each matching backup RAM file is one slot; this many windows fit in the 511 usable blocks.
                (0..max_files(scenario.checksum_end)).map(move |slot| (scenario, slot))
            })
            .map(game)
            .collect(),
        BTreeMap::new(),
        true,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::save::schema::saturn_backup_ram::{
        FileLookup as SaturnLookup, SaturnBackupFile,
        test_support::{TestFile, ram},
    };

    fn window(scenario: &Scenario) -> Vec<u8> {
        let mut bytes: Vec<u8> = (0..scenario.checksum_end)
            .map(|index| (index * 13 + 5) as u8)
            .collect();
        bytes[GOLD..GOLD + 4].copy_from_slice(&5000u32.to_be_bytes());
        bytes[PLAYTIME..PLAYTIME + 4].copy_from_slice(&90_000u32.to_be_bytes());
        for member in 0..scenario.members {
            let base = member * MEMBER_SIZE;
            bytes[base + 0x2428..base + 0x242a].copy_from_slice(&200u16.to_be_bytes());
            bytes[base + 0x249a..base + 0x249c].copy_from_slice(&150u16.to_be_bytes());
            bytes[base + 0x242a] = 40;
            bytes[base + 0x249c] = 30;
        }
        let sum = bytes[CHECKSUM_START..]
            .iter()
            .fold(0u32, |sum, byte| sum.wrapping_add(u32::from(*byte)));
        bytes[CHECKSUM_OFFSET..CHECKSUM_OFFSET + 4].copy_from_slice(&sum.to_be_bytes());
        bytes
    }

    /// The scenario file, a decoy file, and an unrelated file in one image.
    fn image(scenario: &Scenario, interleave: bool) -> Vec<u8> {
        let blocks = scenario.checksum_end / 0x3c + 40;
        ram(
            &[
                TestFile {
                    name: "OTHER_GAME",
                    window: vec![0x11; 0x80],
                    first: 2,
                    data: vec![3, 4],
                },
                TestFile {
                    name: &format!("{}01", scenario.name_prefix),
                    window: window(scenario),
                    first: 20,
                    data: (100..100 + blocks).rev().filter(|b| *b < 512).collect(),
                },
            ],
            interleave,
        )
    }

    fn game_id(scenario: usize, slot: usize) -> String {
        if slot == 0 {
            format!("shining-force-3-scenario-{}", scenario + 1)
        } else {
            format!(
                "shining-force-3-scenario-{}-slot-{}",
                scenario + 1,
                slot + 1
            )
        }
    }

    fn slot_handler(scenario: usize, slot: usize) -> SchemaSaveHandler {
        let id = game_id(scenario, slot);
        schemas()
            .into_iter()
            .find(|handler| handler.definitions()[0].identity.id == id)
            .unwrap_or_else(|| panic!("{id} is missing"))
    }

    fn handler(scenario: usize) -> SchemaSaveHandler {
        slot_handler(scenario, 0)
    }

    fn input(scenario: usize, bytes: Vec<u8>) -> SaveDetectionInput {
        SaveDetectionInput {
            bytes,
            selected_game: Some(game_id(scenario, 0)),
            rom_sha1: None,
        }
    }

    fn edit(field: &str, value: u32) -> SaveEdit {
        SaveEdit {
            field: field.into(),
            value: SaveValue::U32(value),
        }
    }

    fn apply(scenario: usize, bytes: &[u8], edits: &[SaveEdit]) -> Result<Option<Vec<u8>>> {
        let handler = handler(scenario);
        let game = handler.definitions().remove(0).identity;
        Ok(handler
            .apply(&input(scenario, bytes.to_vec()), &game, edits, false)?
            .bytes)
    }

    fn value(scenario: usize, bytes: &[u8], field: &str) -> SaveValue {
        let handler = handler(scenario);
        let game = handler.definitions().remove(0).identity;
        handler
            .parse(&input(scenario, bytes.to_vec()), &game)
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
    fn each_scenario_edits_round_trip_in_plain_and_interleaved_images() {
        for (index, scenario) in SCENARIOS.iter().enumerate() {
            for interleave in [false, true] {
                let bytes = image(scenario, interleave);
                let edits = [edit("gold", 123_456), edit("playtime_frames", 7_654_321)];
                let out = apply(index, &bytes, &edits).unwrap().unwrap();
                assert_eq!(out.len(), bytes.len());
                assert_eq!(value(index, &out, "gold"), SaveValue::U32(123_456));
                assert_eq!(
                    value(index, &out, "playtime_frames"),
                    SaveValue::U32(7_654_321)
                );
                // The checksum is repaired and nothing outside the file's blocks or the odd bytes moved.
                let handler = handler(index);
                let game = handler.definitions().remove(0).identity;
                let document = handler.parse(&input(index, out.clone()), &game).unwrap();
                assert!(
                    document.integrity.issues.is_empty(),
                    "{:?}",
                    document.integrity
                );
                if interleave {
                    assert!(
                        bytes
                            .iter()
                            .zip(&out)
                            .enumerate()
                            .all(|(offset, (a, b))| a == b || offset % 2 == 1)
                    );
                }
                let changed = bytes.iter().zip(&out).filter(|(a, b)| a != b).count();
                assert!((2..=12).contains(&changed), "{changed}");
            }
        }
    }

    #[test]
    fn party_edits_round_trip_and_hp_cannot_exceed_its_maximum() {
        for (index, scenario) in SCENARIOS.iter().enumerate().take(2) {
            let bytes = image(scenario, false);
            let last = scenario.members;
            for member in [1, last] {
                let out = apply(
                    index,
                    &bytes,
                    &[
                        edit(&format!("party_{member}.level"), 42),
                        edit(&format!("party_{member}.hp_max"), 321),
                        edit(&format!("party_{member}.hp"), 300),
                        edit(&format!("party_{member}.move"), 15),
                    ],
                )
                .unwrap()
                .unwrap();
                assert_eq!(
                    value(index, &out, &format!("party_{member}.level")),
                    SaveValue::U32(42)
                );
                assert_eq!(
                    value(index, &out, &format!("party_{member}.hp")),
                    SaveValue::U32(300)
                );
            }
            assert!(apply(index, &bytes, &[edit("party_1.hp", 201)]).is_err());
            assert!(apply(index, &bytes, &[edit("party_1.level", 100)]).is_err());
            assert!(apply(index, &bytes, &[edit("party_1.move", 16)]).is_err());
            assert!(
                apply(
                    index,
                    &bytes,
                    &[edit(&format!("party_{}.level", last + 1), 1)]
                )
                .is_err()
            );
        }
        let third = &SCENARIOS[2];
        assert!(apply(2, &image(third, false), &[edit("party_1.level", 5)]).is_err());
    }

    #[test]
    fn a_no_edit_write_is_byte_identical() {
        for (index, scenario) in SCENARIOS.iter().enumerate() {
            for interleave in [false, true] {
                let bytes = image(scenario, interleave);
                assert_eq!(apply(index, &bytes, &[]).unwrap(), None);
                let gold = value(index, &bytes, "gold");
                let same = SaveEdit {
                    field: "gold".into(),
                    value: gold,
                };
                assert_eq!(apply(index, &bytes, &[same]).unwrap(), None);
            }
        }
    }

    /// The image with one checksum byte of the scenario file flipped.
    fn stale(scenario: &Scenario, interleave: bool) -> Vec<u8> {
        let bytes = image(scenario, interleave);
        let SaturnLookup::Found(file) = SaturnBackupFile::find(
            &bytes,
            &format!("{}01", scenario.name_prefix),
            0,
            scenario.checksum_end,
        ) else {
            panic!("the scenario file is missing");
        };
        let mut window = file.read(&bytes);
        window[CHECKSUM_OFFSET + 3] ^= 1;
        file.write(&bytes, &window).unwrap()
    }

    #[test]
    fn a_wrong_checksum_is_reported_and_blocks_edits() {
        for (index, scenario) in SCENARIOS.iter().enumerate() {
            for interleave in [false, true] {
                let bytes = stale(scenario, interleave);
                let handler = handler(index);
                let game = handler.definitions().remove(0).identity;
                let document = handler.parse(&input(index, bytes.clone()), &game).unwrap();
                assert!(!document.integrity.issues.is_empty());
                assert_eq!(
                    error_code(apply(index, &bytes, &[edit("gold", 5)])),
                    "save_integrity_invalid"
                );
            }
        }
    }

    #[test]
    fn missing_and_short_files_are_rejected() {
        let scenario = &SCENARIOS[0];
        let wrong = image(&SCENARIOS[1], false);
        assert_eq!(error_code(apply(0, &wrong, &[])), "save_file_missing");
        let short = ram(
            &[TestFile {
                name: "SFORCE31_01",
                window: window(scenario)[..0x100].to_vec(),
                first: 20,
                data: vec![100, 101, 102, 103],
            }],
            false,
        );
        assert_eq!(error_code(apply(0, &short, &[])), "save_size_invalid");
    }

    /// Two scenario 1 files, in name order `_2` then `_10`, with distinct gold.
    fn twin_image(interleave: bool) -> Vec<u8> {
        let scenario = &SCENARIOS[0];
        let file = |name: &'static str, gold: u32, first: usize, data: Vec<usize>| {
            let mut bytes = window(scenario);
            bytes[GOLD..GOLD + 4].copy_from_slice(&gold.to_be_bytes());
            let sum = bytes[CHECKSUM_START..]
                .iter()
                .fold(0u32, |sum, byte| sum.wrapping_add(u32::from(*byte)));
            bytes[CHECKSUM_OFFSET..CHECKSUM_OFFSET + 4].copy_from_slice(&sum.to_be_bytes());
            TestFile {
                name,
                window: bytes,
                first,
                data,
            }
        };
        ram(
            &[
                file("SFORCE31_10", 700, 1, (10..230).collect()),
                file("SFORCE31_2", 300, 232, (250..470).rev().collect()),
            ],
            interleave,
        )
    }

    #[test]
    fn each_slot_reads_and_edits_only_its_own_file() {
        assert_eq!(max_files(SCENARIOS[0].checksum_end), 2);
        for interleave in [false, true] {
            let bytes = twin_image(interleave);
            for (slot, gold) in [(0, 300), (1, 700)] {
                let handler = slot_handler(0, slot);
                let game = handler.definitions().remove(0).identity;
                let selected = SaveDetectionInput {
                    bytes: bytes.clone(),
                    selected_game: Some(game_id(0, slot)),
                    rom_sha1: None,
                };
                let read = handler.parse(&selected, &game).unwrap();
                let current = read.fields.iter().find(|field| field.id == "gold").unwrap();
                assert_eq!(current.value, SaveValue::U32(gold));
                let untouched = handler.apply(&selected, &game, &[], false).unwrap();
                assert!(untouched.bytes.is_none_or(|out| out == bytes));
                let edited = handler
                    .apply(&selected, &game, &[edit("gold", 42)], false)
                    .unwrap()
                    .bytes
                    .unwrap();
                let other = twin_image(interleave);
                let changed = edited.iter().zip(&other).filter(|(a, b)| a != b).count();
                assert!(changed > 0 && changed <= 8, "{changed} bytes changed");
                let again = SaveDetectionInput {
                    bytes: edited.clone(),
                    ..selected
                };
                let read = handler.parse(&again, &game).unwrap();
                let current = read.fields.iter().find(|field| field.id == "gold").unwrap();
                assert_eq!(current.value, SaveValue::U32(42));
                // The other slot still reads its original gold.
                let other_slot = 1 - slot;
                let other_gold = if other_slot == 0 { 300 } else { 700 };
                let handler = slot_handler(0, other_slot);
                let game = handler.definitions().remove(0).identity;
                let selected = SaveDetectionInput {
                    bytes: edited,
                    selected_game: Some(game_id(0, other_slot)),
                    rom_sha1: None,
                };
                let read = handler.parse(&selected, &game).unwrap();
                let current = read.fields.iter().find(|field| field.id == "gold").unwrap();
                assert_eq!(current.value, SaveValue::U32(other_gold));
            }
        }
    }

    #[test]
    fn a_slot_without_a_file_is_rejected() {
        let handler = slot_handler(0, 1);
        let game = handler.definitions().remove(0).identity;
        let selected = SaveDetectionInput {
            bytes: image(&SCENARIOS[0], false),
            selected_game: Some(game_id(0, 1)),
            rom_sha1: None,
        };
        match handler.apply(&selected, &game, &[], false) {
            Err(RomWeaverError::ValidationCode(error)) => {
                assert_eq!(error.code(), "save_file_missing");
            }
            other => panic!("expected save_file_missing, got {other:?}"),
        }
    }

    #[test]
    fn garbage_and_raw_windows_are_rejected() {
        let scenario = &SCENARIOS[0];
        for bytes in [
            vec![0u8; 0x8000],
            vec![0xff; 0x10000],
            window(scenario),
            vec![0; 1],
        ] {
            assert_eq!(error_code(apply(0, &bytes, &[])), "save_backup_ram_invalid");
        }
    }
}
