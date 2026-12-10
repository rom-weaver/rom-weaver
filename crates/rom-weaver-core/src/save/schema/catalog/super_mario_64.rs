use super::*;

fn backup_records(file_offset: usize) -> Vec<MirrorDefinition> {
    // Edits MUST update backups because game-over reload restores both records.
    // https://github.com/n64decomp/sm64/blob/master/src/game/save_file.c#L315
    vec![
        MirrorDefinition {
            source: file_offset,
            target: file_offset + 56,
            length: 56,
            validate: Some(false),
        },
        MirrorDefinition {
            source: 448,
            target: 480,
            length: 32,
            validate: Some(false),
        },
    ]
}

// Fresh image from the game's own blank-save path.
// Source: n64decomp/sm64 @ 9921382a68bb0c865e5e45eb594d9c64db59b1af, src/game/save_file.c:
//   calc_checksum L113-119 and add_save_block_signature L140-146 (16-bit byte sum, magic + sum
//   in the last four bytes of each block), wipe_main_menu_data L178-188 (coinScoreAges =
//   0x3FFFFFFF/0x2AAAAAAA/0x15555555, magic 0x4849, written to both copies by
//   save_main_menu_data L162-175), save_file_erase L271-277 + save_file_do_save L252-269
//   (zeroed file, magic 0x4441, both copies), save_file_load_all L291-339 (invoked for each
//   file when neither copy verifies). Erasing the four files runs touch_high_score_ages L216-222
//   on the options block; the four rotations of the 3/2/1/0 ages return to the initial ages.
// The image is 512 bytes; the 2 KiB padded form's tail is unwritten EEPROM and stays outside it.
fn fresh_generation() -> generation::GenerationDefinition {
    let mut patches = Vec::new();
    for file in 0..4usize {
        for copy in 0..2usize {
            patches.push(generation::InitialPatch {
                offset: file * 112 + copy * 56 + 52,
                bytes: vec![0x44, 0x41, 0x00, 0x85],
            });
        }
    }
    for copy in 0..2usize {
        patches.push(generation::InitialPatch {
            offset: 448 + copy * 32,
            bytes: vec![
                0x3f, 0xff, 0xff, 0xff, 0x2a, 0xaa, 0xaa, 0xaa, 0x15, 0x55, 0x55, 0x55, 0, 0, 0, 0,
                0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x48, 0x49, 0x07, 0x09,
            ],
        });
    }
    generation::GenerationDefinition {
        fill: 0,
        patches,
        values: BTreeMap::new(),
    }
}

fn default() -> GameDefinition {
    {
        let fields = vec![
            FieldDefinition::new(
                "mario_a.secret_star_flags".into(),
                "Castle secret-star flags".into(),
                8,
                Storage::U8,
            ),
            FieldDefinition::new(
                "mario_a.door_event_flags".into(),
                "Castle door event flags".into(),
                9,
                Storage::U8,
            ),
            FieldDefinition::new(
                "mario_a.castle_event_flags".into(),
                "Castle event flags".into(),
                10,
                Storage::U8,
            ),
            FieldDefinition::new(
                "mario_a.key_and_cap_flags".into(),
                "Key and cap-switch flags".into(),
                11,
                Storage::U8,
            ),
            FieldDefinition::new(
                "mario_a.course_flags_01".into(),
                "Course 1 stars and adjacent cannon flags".into(),
                12,
                Storage::U8,
            ),
            FieldDefinition::new(
                "mario_a.course_flags_02".into(),
                "Course 2 stars and adjacent cannon flags".into(),
                13,
                Storage::U8,
            ),
            FieldDefinition::new(
                "mario_a.course_flags_03".into(),
                "Course 3 stars and adjacent cannon flags".into(),
                14,
                Storage::U8,
            ),
            FieldDefinition::new(
                "mario_a.course_flags_04".into(),
                "Course 4 stars and adjacent cannon flags".into(),
                15,
                Storage::U8,
            ),
            FieldDefinition::new(
                "mario_a.course_flags_05".into(),
                "Course 5 stars and adjacent cannon flags".into(),
                16,
                Storage::U8,
            ),
            FieldDefinition::new(
                "mario_a.course_flags_06".into(),
                "Course 6 stars and adjacent cannon flags".into(),
                17,
                Storage::U8,
            ),
            FieldDefinition::new(
                "mario_a.course_flags_07".into(),
                "Course 7 stars and adjacent cannon flags".into(),
                18,
                Storage::U8,
            ),
            FieldDefinition::new(
                "mario_a.course_flags_08".into(),
                "Course 8 stars and adjacent cannon flags".into(),
                19,
                Storage::U8,
            ),
            FieldDefinition::new(
                "mario_a.course_flags_09".into(),
                "Course 9 stars and adjacent cannon flags".into(),
                20,
                Storage::U8,
            ),
            FieldDefinition::new(
                "mario_a.course_flags_10".into(),
                "Course 10 stars and adjacent cannon flags".into(),
                21,
                Storage::U8,
            ),
            FieldDefinition::new(
                "mario_a.course_flags_11".into(),
                "Course 11 stars and adjacent cannon flags".into(),
                22,
                Storage::U8,
            ),
            FieldDefinition::new(
                "mario_a.course_flags_12".into(),
                "Course 12 stars and adjacent cannon flags".into(),
                23,
                Storage::U8,
            ),
            FieldDefinition::new(
                "mario_a.course_flags_13".into(),
                "Course 13 stars and adjacent cannon flags".into(),
                24,
                Storage::U8,
            ),
            FieldDefinition::new(
                "mario_a.course_flags_14".into(),
                "Course 14 stars and adjacent cannon flags".into(),
                25,
                Storage::U8,
            ),
            FieldDefinition::new(
                "mario_a.course_flags_15".into(),
                "Course 15 stars and adjacent cannon flags".into(),
                26,
                Storage::U8,
            ),
            FieldDefinition::new(
                "mario_a.score.bob_omb_battlefield".into(),
                "Bob-omb Battlefield coin score".into(),
                37,
                Storage::U8,
            ),
            FieldDefinition::new(
                "mario_a.score.whomps_fortress".into(),
                "Whomp's Fortress coin score".into(),
                38,
                Storage::U8,
            ),
            FieldDefinition::new(
                "mario_a.score.jolly_roger_bay".into(),
                "Jolly Roger Bay coin score".into(),
                39,
                Storage::U8,
            ),
            FieldDefinition::new(
                "mario_a.score.cool_cool_mountain".into(),
                "Cool, Cool Mountain coin score".into(),
                40,
                Storage::U8,
            ),
            FieldDefinition::new(
                "mario_a.score.big_boos_haunt".into(),
                "Big Boo's Haunt coin score".into(),
                41,
                Storage::U8,
            ),
            FieldDefinition::new(
                "mario_a.score.hazy_maze_cave".into(),
                "Hazy Maze Cave coin score".into(),
                42,
                Storage::U8,
            ),
            FieldDefinition::new(
                "mario_a.score.lethal_lava_land".into(),
                "Lethal Lava Land coin score".into(),
                43,
                Storage::U8,
            ),
            FieldDefinition::new(
                "mario_a.score.shifting_sand_land".into(),
                "Shifting Sand Land coin score".into(),
                44,
                Storage::U8,
            ),
            FieldDefinition::new(
                "mario_a.score.dire_dire_docks".into(),
                "Dire, Dire Docks coin score".into(),
                45,
                Storage::U8,
            ),
            FieldDefinition::new(
                "mario_a.score.snowmans_land".into(),
                "Snowman's Land coin score".into(),
                46,
                Storage::U8,
            ),
            FieldDefinition::new(
                "mario_a.score.wet_dry_world".into(),
                "Wet-Dry World coin score".into(),
                47,
                Storage::U8,
            ),
            FieldDefinition::new(
                "mario_a.score.tall_tall_mountain".into(),
                "Tall, Tall Mountain coin score".into(),
                48,
                Storage::U8,
            ),
            FieldDefinition::new(
                "mario_a.score.tiny_huge_island".into(),
                "Tiny-Huge Island coin score".into(),
                49,
                Storage::U8,
            ),
            FieldDefinition::new(
                "mario_a.score.tick_tock_clock".into(),
                "Tick Tock Clock coin score".into(),
                50,
                Storage::U8,
            ),
            FieldDefinition::new(
                "mario_a.score.rainbow_ride".into(),
                "Rainbow Ride coin score".into(),
                51,
                Storage::U8,
            ),
            FieldDefinition::new(
                "options.sound".into(),
                "Sound mode".into(),
                465,
                Storage::U8,
            ),
            FieldDefinition::new(
                "options.language".into(),
                "Language".into(),
                467,
                Storage::U8,
            ),
            FieldDefinition::new(
                "mario_a.secret_course_flags_01".into(),
                "Bowser in the Dark World flags".into(),
                27,
                Storage::U8,
            ),
            FieldDefinition::new(
                "mario_a.secret_course_flags_02".into(),
                "Bowser in the Fire Sea flags".into(),
                28,
                Storage::U8,
            ),
            FieldDefinition::new(
                "mario_a.secret_course_flags_03".into(),
                "Bowser in the Sky flags".into(),
                29,
                Storage::U8,
            ),
            FieldDefinition::new(
                "mario_a.secret_course_flags_04".into(),
                "The Princess’s Secret Slide flags".into(),
                30,
                Storage::U8,
            ),
            FieldDefinition::new(
                "mario_a.secret_course_flags_05".into(),
                "Cavern of the Metal Cap flags".into(),
                31,
                Storage::U8,
            ),
            FieldDefinition::new(
                "mario_a.secret_course_flags_06".into(),
                "Tower of the Wing Cap flags".into(),
                32,
                Storage::U8,
            ),
            FieldDefinition::new(
                "mario_a.secret_course_flags_07".into(),
                "Vanish Cap Under the Moat flags".into(),
                33,
                Storage::U8,
            ),
            FieldDefinition::new(
                "mario_a.secret_course_flags_08".into(),
                "Wing Mario Over the Rainbow flags".into(),
                34,
                Storage::U8,
            ),
            FieldDefinition::new(
                "mario_a.secret_course_flags_09".into(),
                "The Secret Aquarium flags".into(),
                35,
                Storage::U8,
            ),
        ];
        GameDefinition {
            fields,
            description: concat!(
                "Edits Mario A in a 512-byte big-endian EEPROM image, optionally ",
                "padded to 2 KiB. Repairs both file and options copies. Other ",
                "slots and padding stay unchanged. Byte-swapped files, ",
                "bit-packed score rankings, derived total stars, and conditional ",
                "cap coordinates are omitted."
            )
            .into(),
            signatures: vec![
                SignatureDefinition {
                    offset: 52,
                    bytes: vec![68, 65],
                },
                SignatureDefinition {
                    offset: 476,
                    bytes: vec![72, 73],
                },
            ],
            checksums: vec![
                ChecksumDefinition {
                    start: Some(0),
                    length: Some(54),
                    unit: ChecksumUnit::U8,
                    ..ChecksumDefinition::new(ChecksumAlgorithm::Add16Be, 54)
                },
                ChecksumDefinition {
                    start: Some(448),
                    length: Some(30),
                    unit: ChecksumUnit::U8,
                    ..ChecksumDefinition::new(ChecksumAlgorithm::Add16Be, 478)
                },
            ],
            padded_sizes: vec![2048],
            mirrors: backup_records(0),
            ..GameDefinition::new("".into(), "".into(), "n64".into(), 512)
        }
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let codecs = BTreeMap::from([]);

    let games = vec![
        game_super_mario_64_canonical_eeprom_mario_a(),
        game_super_mario_64_canonical_eeprom_mario_b(),
        game_super_mario_64_canonical_eeprom_mario_c(),
        game_super_mario_64_canonical_eeprom_mario_d(),
    ];

    build(games, codecs, true)
}

fn game_super_mario_64_canonical_eeprom_mario_a() -> GameDefinition {
    let mut game = default();
    game.id = "super-mario-64-canonical-eeprom-mario-a".into();
    game.name = "Super Mario 64 (EEPROM, Mario A)".into();
    game.generation = Some(fresh_generation());
    game
}

fn game_super_mario_64_canonical_eeprom_mario_b() -> GameDefinition {
    let mut game = default();
    game.id = "super-mario-64-canonical-eeprom-mario-b".into();
    game.name = "Super Mario 64 (EEPROM, Mario B)".into();
    game.mirrors = backup_records(112);
    game.description = concat!(
        "Edits Mario B in a 512-byte big-endian EEPROM image, optionally ",
        "padded to 2 KiB. Repairs both file and options copies. Other ",
        "slots and padding stay unchanged. Byte-swapped files, ",
        "bit-packed score rankings, derived total stars, and conditional ",
        "cap coordinates are omitted."
    )
    .into();
    game.signatures = vec![
        SignatureDefinition {
            offset: 164,
            bytes: vec![68, 65],
        },
        SignatureDefinition {
            offset: 476,
            bytes: vec![72, 73],
        },
    ];
    game.checksums = vec![
        ChecksumDefinition {
            start: Some(112),
            length: Some(54),
            unit: ChecksumUnit::U8,
            ..ChecksumDefinition::new(ChecksumAlgorithm::Add16Be, 166)
        },
        ChecksumDefinition {
            start: Some(448),
            length: Some(30),
            unit: ChecksumUnit::U8,
            ..ChecksumDefinition::new(ChecksumAlgorithm::Add16Be, 478)
        },
    ];
    relocate_slot_fields(&mut game.fields, "mario_b", 112);
    game
}

fn game_super_mario_64_canonical_eeprom_mario_c() -> GameDefinition {
    let mut game = default();
    game.id = "super-mario-64-canonical-eeprom-mario-c".into();
    game.name = "Super Mario 64 (EEPROM, Mario C)".into();
    game.mirrors = backup_records(224);
    game.description = concat!(
        "Edits Mario C in a 512-byte big-endian EEPROM image, optionally ",
        "padded to 2 KiB. Repairs both file and options copies. Other ",
        "slots and padding stay unchanged. Byte-swapped files, ",
        "bit-packed score rankings, derived total stars, and conditional ",
        "cap coordinates are omitted."
    )
    .into();
    game.signatures = vec![
        SignatureDefinition {
            offset: 276,
            bytes: vec![68, 65],
        },
        SignatureDefinition {
            offset: 476,
            bytes: vec![72, 73],
        },
    ];
    game.checksums = vec![
        ChecksumDefinition {
            start: Some(224),
            length: Some(54),
            unit: ChecksumUnit::U8,
            ..ChecksumDefinition::new(ChecksumAlgorithm::Add16Be, 278)
        },
        ChecksumDefinition {
            start: Some(448),
            length: Some(30),
            unit: ChecksumUnit::U8,
            ..ChecksumDefinition::new(ChecksumAlgorithm::Add16Be, 478)
        },
    ];
    relocate_slot_fields(&mut game.fields, "mario_c", 224);
    game
}

fn game_super_mario_64_canonical_eeprom_mario_d() -> GameDefinition {
    let mut game = default();
    game.id = "super-mario-64-canonical-eeprom-mario-d".into();
    game.name = "Super Mario 64 (EEPROM, Mario D)".into();
    game.mirrors = backup_records(336);
    game.description = concat!(
        "Edits Mario D in a 512-byte big-endian EEPROM image, optionally ",
        "padded to 2 KiB. Repairs both file and options copies. Other ",
        "slots and padding stay unchanged. Byte-swapped files, ",
        "bit-packed score rankings, derived total stars, and conditional ",
        "cap coordinates are omitted."
    )
    .into();
    game.signatures = vec![
        SignatureDefinition {
            offset: 388,
            bytes: vec![68, 65],
        },
        SignatureDefinition {
            offset: 476,
            bytes: vec![72, 73],
        },
    ];
    game.checksums = vec![
        ChecksumDefinition {
            start: Some(336),
            length: Some(54),
            unit: ChecksumUnit::U8,
            ..ChecksumDefinition::new(ChecksumAlgorithm::Add16Be, 390)
        },
        ChecksumDefinition {
            start: Some(448),
            length: Some(30),
            unit: ChecksumUnit::U8,
            ..ChecksumDefinition::new(ChecksumAlgorithm::Add16Be, 478)
        },
    ];
    relocate_slot_fields(&mut game.fields, "mario_d", 336);
    game
}

fn relocate_slot_fields(fields: &mut [FieldDefinition], prefix: &str, base: usize) {
    for field in fields {
        if let Some(suffix) = field.id.strip_prefix("mario_a.") {
            field.id = format!("{prefix}.{suffix}");
            field.offset += base;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // GTC tests/saves/super-mario-64/nintendo-64/empty.eep (MIT, GTC ea24938c403e5e6b54a14d701b791f654080faa5),
    // a 2 KiB EEPROM from the game's first boot. Bytes 512.. are unwritten EEPROM (0xff), outside the 512-byte payload.
    const EMPTY: &[u8] =
        include_bytes!("../../../../tests/fixtures/saves/super-mario-64-empty.eep");

    #[test]
    fn fresh_generation_matches_game_made_empty_eeprom() {
        let handler = schemas().remove(0);
        let identity = handler.definitions().remove(0).identity;
        let generated = handler.generate(&identity).unwrap();
        assert_eq!(EMPTY.len(), 2048);
        assert_eq!(generated.len(), 512);
        assert_eq!(generated, EMPTY[..512]);
        assert!(EMPTY[512..].iter().all(|byte| *byte == 0xff));
        let input = SaveDetectionInput {
            bytes: generated.clone(),
            selected_game: Some(identity.id.clone()),
            rom_sha1: None,
        };
        handler.parse(&input, &identity).unwrap();
        let edits = [SaveEdit {
            field: "mario_a.course_flags_01".into(),
            value: SaveValue::U32(0x7f),
        }];
        let edited = handler
            .apply(&input, &identity, &edits, false)
            .unwrap()
            .bytes
            .unwrap();
        assert_eq!(edited[12], 0x7f);
        assert_eq!(edited[56 + 12], 0x7f);
        assert_eq!(edited[54..56], [0x01, 0x04]);
        let reparsed = SaveDetectionInput {
            bytes: edited,
            ..input
        };
        let document = handler.parse(&reparsed, &identity).unwrap();
        assert!(
            document
                .fields
                .iter()
                .any(|f| f.id == "mario_a.course_flags_01" && f.value == SaveValue::U32(0x7f))
        );
    }
}
