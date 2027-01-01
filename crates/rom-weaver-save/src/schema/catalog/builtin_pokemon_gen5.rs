use super::*;
use pokemon_tables::{
    FieldTable, GENDER, MONEY_MESSAGE, at_most, equals, gender_check, play_time_checks, recovery,
    save_layout,
};

const SAVE_SIZE: usize = 524288;
const INVENTORY: usize = 99328;
const TRAINER: usize = 103424;
const BADGES: [&str; 8] = [
    "Trio", "Basic", "Insect", "Bolt", "Quake", "Jet", "Freeze", "Legend",
];

/// What Black and White store differently from Black 2 and White 2.
struct Tables {
    family: &'static str,
    key_item_slots: usize,
    highest_item: i64,
    money: usize,
    battle_points: usize,
    /// Start and length of each checksummed block after the 25 that every game has.
    blocks: &'static [(usize, usize)],
}

static BLACK_WHITE: Tables = Tables {
    family: "pokemon-gen5-bw",
    key_item_slots: 19,
    highest_item: 632,
    money: 135680,
    battle_points: 138496,
    blocks: &[
        (99328, 2496),
        (101888, 1332),
        (103424, 104),
        (103680, 156),
        (103936, 4920),
        (109056, 1988),
        (111104, 3412),
        (114688, 44),
        (114944, 1624),
        (116736, 2708),
        (119552, 428),
        (120064, 1004),
        (121088, 92),
        (121344, 480),
        (121856, 168),
        (122112, 1120),
        (123392, 5120),
        (128768, 676),
        (129536, 732),
        (130304, 844),
        (131328, 1004),
        (132352, 248),
        (132608, 764),
        (133376, 148),
        (133632, 860),
        (134656, 460),
        (135168, 360),
        (135680, 236),
        (135936, 432),
        (136448, 28),
        (136704, 1236),
        (137984, 52),
        (138240, 60),
        (138496, 428),
        (139008, 2960),
        (142080, 156),
        (142336, 2128),
        (144640, 40),
        (144896, 644),
        (145664, 16),
        (145920, 92),
        (146176, 364),
        (146688, 64),
        (146944, 252),
        (147200, 140),
    ],
};

static BLACK_2_WHITE_2: Tables = Tables {
    family: "pokemon-gen5-b2w2",
    key_item_slots: 27,
    highest_item: 638,
    money: 135424,
    battle_points: 137984,
    blocks: &[
        (99328, 2540),
        (101888, 1332),
        (103424, 176),
        (103680, 168),
        (103936, 4920),
        (109056, 1988),
        (111104, 3412),
        (114688, 148),
        (114944, 1624),
        (116736, 2708),
        (119552, 428),
        (120064, 1004),
        (121088, 92),
        (121344, 480),
        (121856, 168),
        (122112, 1120),
        (123392, 5120),
        (128768, 676),
        (129536, 224),
        (129792, 844),
        (130816, 1248),
        (132096, 248),
        (132352, 764),
        (133120, 148),
        (133376, 860),
        (134400, 468),
        (134912, 480),
        (135424, 240),
        (135680, 436),
        (136192, 1244),
        (137472, 52),
        (137728, 60),
        (137984, 428),
        (138496, 2960),
        (141568, 172),
        (141824, 2128),
        (144128, 644),
        (144896, 16),
        (145152, 168),
        (145408, 364),
        (145920, 128),
        (146176, 252),
        (146432, 5800),
        (152320, 1176),
        (153600, 96),
        (153856, 252),
        (154112, 996),
        (155136, 240),
        (155392, 148),
    ],
};

impl Tables {
    fn blocks(&self) -> Vec<(usize, usize)> {
        let boxes = (0..24).map(|index| (1024 + index * 4096, 4080));
        let mut blocks = vec![(0, 992)];
        blocks.extend(boxes);
        blocks.extend(self.blocks);
        blocks
    }

    /// The checksum follows each block, and the last block mirrors the checksums of the others.
    fn checksum_blocks(&self) -> Vec<layout::ChecksumBlock> {
        let blocks = self.blocks();
        let last = blocks.len() - 1;
        let mirrors = blocks[last].0;
        let block = |(index, (start, length)): (usize, (usize, usize))| {
            let end = start + length;
            let (offset, mirror) = if index == last {
                (end + 14, end + 14)
            } else {
                (end + 2, mirrors + index * 2)
            };
            layout::ChecksumBlock {
                start,
                length,
                offset,
                mirror: Some(mirror),
            }
        };
        blocks.into_iter().enumerate().map(block).collect()
    }

    fn fields(&self) -> Vec<FieldDefinition> {
        let blocks = self.blocks();
        let table = FieldTable {
            place: &|offset| {
                let block = blocks.partition_point(|(start, _)| *start <= offset) - 1;
                (block as u8, (offset - blocks[block].0) as u16)
            },
        };
        let mut fields = self.trainer(&table);
        let mut pocket = |name: &str, offset: usize, slots: usize, max: i64| {
            for slot in 0..slots {
                fields.extend(self.inventory_slot(&table, name, slot, offset + slot * 4, max));
            }
        };
        pocket("items", INVENTORY, 261, 999);
        pocket("key_items", INVENTORY + 1240, self.key_item_slots, 1);
        pocket("tm_hm", INVENTORY + 1572, 105, 1);
        pocket("medicine", INVENTORY + 2008, 47, 999);
        pocket("berries", INVENTORY + 2200, 64, 999);
        fields.extend(table.badges(1, (self.money + 4, 0), &BADGES));
        fields
    }

    fn trainer(&self, table: &FieldTable) -> Vec<FieldDefinition> {
        vec![
            table
                .field(
                    "trainer.name",
                    "Trainer Name",
                    "Player trainer name",
                    (TRAINER + 4, Storage::Ascii),
                )
                .length(16)
                .text_codec("pokemon_gen5_utf16le")
                .presentation(
                    table
                        .presentation(TRAINER + 4)
                        .text_length(7)
                        .step(None)
                        .encoding(Some("utf16le")),
                ),
            table.number(
                "trainer.id",
                "Trainer ID",
                "Public trainer identifier",
                (TRAINER + 20, Storage::U16Le),
                65535,
            ),
            table.number(
                "trainer.secret_id",
                "Secret ID",
                "Secret trainer identifier",
                (TRAINER + 22, Storage::U16Le),
                65535,
            ),
            table.number(
                "trainer.money",
                "Money",
                "Current money",
                (self.money, Storage::U32Le),
                9999999,
            ),
            table.choice(
                "trainer.gender",
                "Gender",
                "Player gender",
                (TRAINER + 33, Storage::U8),
                GENDER,
            ),
            table.number(
                "trainer.play_time_hours",
                "Play Time Hours",
                "Recorded play-time hours",
                (TRAINER + 36, Storage::U16Le),
                65535,
            ),
            table.number(
                "trainer.play_time_minutes",
                "Play Time Minutes",
                "Recorded play-time minutes",
                (TRAINER + 38, Storage::U8),
                59,
            ),
            table.number(
                "trainer.play_time_seconds",
                "Play Time Seconds",
                "Recorded play-time seconds",
                (TRAINER + 39, Storage::U8),
                59,
            ),
            table.number(
                "progress.battle_points",
                "Battle Points",
                "Battle Subway points",
                (self.battle_points, Storage::U16Le),
                65535,
            ),
        ]
    }

    /// The item and the quantity in one slot of the `pocket`.
    fn inventory_slot(
        &self,
        table: &FieldTable,
        pocket: &str,
        slot: usize,
        offset: usize,
        max: i64,
    ) -> [FieldDefinition; 2] {
        let id = format!("inventory.{pocket}.slot_{slot}");
        let label = format!("Inventory {} slot {}", pocket.replace('_', " "), slot + 1);
        [
            table.number(
                &format!("{id}.item_id"),
                &format!("{label} item"),
                "Inventory item identifier; zero marks an empty slot",
                (offset, Storage::U16Le),
                self.highest_item,
            ),
            table.number(
                &format!("{id}.quantity"),
                &format!("{label} quantity"),
                "Inventory item quantity",
                (offset + 2, Storage::U16Le),
                max,
            ),
        ]
    }

    fn game(&self, id: &str, name: &str, version: i64) -> GameDefinition {
        let version_field = scalar(TRAINER + 31, Storage::U8);
        let version_check = equals(
            version_field.clone(),
            version,
            "save_game_version",
            "the trainer data does not match the selected game",
        );
        let mut checks = vec![version_check.clone(), gender_check(TRAINER + 33)];
        checks.extend(play_time_checks(TRAINER + 38));
        checks.push(at_most(
            scalar(self.money, Storage::U32Le),
            9999999,
            "save_money",
            MONEY_MESSAGE,
        ));
        let candidate = layout::Candidate {
            spans: vec![layout::Span {
                logical_offset: 0,
                physical_offset: 0,
                length: SAVE_SIZE,
            }],
            checksum_blocks: Some(layout::ChecksumBlocks {
                algorithm: ChecksumAlgorithm::Crc16CcittFalseLe,
                signature: Some(version_field),
                blocks: self.checksum_blocks(),
            }),
            ..Default::default()
        };
        GameDefinition {
            fields: self.fields(),
            runtime: runtime::Runtime {
                verifies_checksums: true,
                family: Some(self.family.into()),
                handler_id: Some("pokemon-gen5".into()),
                save_format: Some("nintendo_ds_512k".into()),
                save_format_name: Some("Nintendo DS save 512 KiB".into()),
                logical_size: Some(SAVE_SIZE),
                layout: Some(save_layout(
                    0,
                    SAVE_SIZE,
                    layout::Copies::Fixed {
                        candidates: vec![candidate],
                    },
                    layout::Selection::FirstValid,
                    vec![],
                )),
                recognition: Some(runtime::Recognition {
                    checks: vec![version_check],
                    reasons: vec![
                        SaveRecognitionReason::ChecksumValid,
                        SaveRecognitionReason::SignatureValid,
                    ],
                    confidence: SaveRecognitionConfidence::High,
                    incomplete_confidence: None,
                    selected_reason: true,
                    empty_top_level_reasons: true,
                }),
                checks,
                recovery: Some(recovery(
                    "a Pokémon Generation V save block checksum is invalid",
                )),
                ..Default::default()
            },
            ..GameDefinition::new(id.into(), name.into(), "nds".into(), SAVE_SIZE)
        }
    }
}

pub(crate) fn schemas() -> Vec<SchemaSaveHandler> {
    let codecs = BTreeMap::from([(
        "pokemon_gen5_utf16le".into(),
        text::TextCodec {
            unit: text::TextUnit::U16Le,
            max_chars: 7,
            max_units: Some(7),
            terminators: vec![0, 65535],
            skip: vec![],
            fill: 0,
            trim_fill: false,
            write_terminator: Some(65535),
            lane: None,
            mapping: text::TextMapping::Unicode {
                decode_replacements: BTreeMap::from([("9325".into(), 9794), ("9326".into(), 9792)]),
            },
            decode_invalid: text::DecodeInvalid::Error,
            missing_terminator: text::MissingTerminator::Accept,
            errors: text::TextErrors {
                decode_invalid: text::TextError {
                    code: "save_text_codec".into(),
                    message: "the save has invalid UTF-16 trainer text".into(),
                },
                encode_invalid: text::TextError {
                    code: "save_text_codec".into(),
                    message: "the trainer name uses invalid UTF-16 text".into(),
                },
                missing_terminator: text::TextError {
                    code: "save_text_codec".into(),
                    message: "the trainer name has no terminator".into(),
                },
                too_long: text::TextError {
                    code: "save_name_length".into(),
                    message: "the trainer name is longer than seven UTF-16 code units".into(),
                },
            },
            encode_transforms: vec![text::ConditionalReplacement {
                when_all: vec![
                    text::CodepointSet::Range { min: 0, max: 4095 },
                    text::CodepointSet::Range {
                        min: 57344,
                        max: 61439,
                    },
                    text::CodepointSet::Values {
                        values: vec![9792, 9794],
                    },
                ],
                replacements: BTreeMap::from([("9792".into(), 9326), ("9794".into(), 9325)]),
            }],
        },
    )]);

    let games = vec![
        BLACK_WHITE.game("pokemon-black", "Pokémon Black", 21),
        BLACK_WHITE.game("pokemon-white", "Pokémon White", 20),
        BLACK_2_WHITE_2.game("pokemon-black-2", "Pokémon Black 2", 23),
        BLACK_2_WHITE_2.game("pokemon-white-2", "Pokémon White 2", 22),
    ];

    build(games, codecs, false)
}
