use super::*;
use pokemon_tables::{
    FieldTable, KANTO_BADGES, at_most, check, play_time_format, recovery, save_layout,
};

const SAVE_SIZE: usize = 32768;
/// The one checksummed block that holds every editable value.
const DATA: usize = 9624;
const CHECKSUM: usize = 13603;
const DEX_ENTRIES: usize = 151;
const DEX_OWNED: usize = 9635;
const DEX_SEEN: usize = 9654;
const MONEY: usize = 9715;
const COINS: usize = 10320;
const OPTIONS: usize = 9729;
const CURRENT_BOX: usize = 10316;
const PLAY_TIME: usize = 11501;
const PIKACHU_FRIENDSHIP: usize = 10012;
const TEXT_SPEEDS: &[(&str, i64)] = &[("fast", 1), ("medium", 3), ("slow", 5)];

/// An item list: its length, two bytes for each item, then a byte of 255.
struct ItemList {
    id: &'static str,
    label: &'static str,
    count: usize,
    capacity: usize,
}

const ITEM_LISTS: [ItemList; 2] = [
    ItemList {
        id: "bag",
        label: "Bag",
        count: 9673,
        capacity: 20,
    },
    ItemList {
        id: "pc",
        label: "PC",
        count: 10214,
        capacity: 50,
    },
];

impl ItemList {
    fn fields(&self, table: &FieldTable) -> Vec<FieldDefinition> {
        let slot_fields = |index: usize| {
            let id = format!("inventory.{}.{}", self.id, index + 1);
            let label = format!("{} slot {}", self.label, index + 1);
            let offset = self.count + 1 + index * 2;
            let description = "Inventory item slot value";
            let item = table
                .field(
                    &format!("{id}.item_id"),
                    &format!("{label} Item ID"),
                    description,
                    (offset, Storage::U8),
                )
                .min(1)
                .presentation(table.presentation(offset).range(1, 255));
            let quantity = table
                .number(
                    &format!("{id}.quantity"),
                    &format!("{label} Quantity"),
                    description,
                    (offset + 1, Storage::U8),
                    99,
                )
                .min(1);
            [item, quantity].map(|mut field| {
                field.array_guards.push(field::ArrayGuard {
                    count: scalar(self.count, Storage::U8),
                    index,
                    capacity: self.capacity,
                });
                field
            })
        };
        (0..self.capacity).flat_map(slot_fields).collect()
    }

    fn checks(&self) -> [rules::Check; 2] {
        let count = scalar(self.count, Storage::U8);
        let items = self.count as i64 + 1;
        [
            layout_check(count.clone(), self.capacity as i64),
            check("save_layout", LAYOUT_MESSAGE, move |bytes| {
                let end = items + count.read(bytes)? * 2;
                Ok(read_at(bytes, end, Storage::U8)? == 255)
            }),
        ]
    }
}

const LAYOUT_MESSAGE: &str = "the save does not contain valid English inventory layout markers";

fn layout_check(value: rules::Scalar, max: i64) -> rules::Check {
    at_most(value, max, "save_layout", LAYOUT_MESSAGE)
}

fn masked_byte(offset: usize, mask: u32) -> rules::Scalar {
    rules::Scalar {
        mask: Some(mask),
        ..scalar(offset, Storage::U8)
    }
}

fn name_field(table: &FieldTable, id: &str, label: &str, offset: usize) -> FieldDefinition {
    table
        .field(
            id,
            label,
            "Use { for the PK glyph and } for the MN glyph. Each uses one game character.",
            (offset, Storage::Ascii),
        )
        .length(11)
        .text_codec("pokemon_gen1_english")
        .presentation(
            table
                .presentation(offset)
                .text_length(7)
                .step(None)
                .encoding(Some("pokemon_gen1_english")),
        )
}

/// A number that reports the range from 0 to `max`.
fn ranged(
    table: &FieldTable,
    id: &str,
    label: &str,
    description: &str,
    at: (usize, Storage),
    max: i64,
) -> FieldDefinition {
    table
        .field(id, label, description, at)
        .presentation(table.presentation(at.0).range(0, max))
}

/// A decimal number of `length` bytes with two digits in each.
fn decimal(
    table: &FieldTable,
    id: &str,
    label: &str,
    description: &str,
    (offset, length): (usize, u8),
) -> FieldDefinition {
    let max = 100i64.pow(length.into()) - 1;
    ranged(table, id, label, description, (offset, Storage::BcdBe), max)
        .length(length)
        .max(max)
        .presentation(
            table
                .presentation(offset)
                .range(0, max)
                .encoding(Some(&format!("pokemon_gen1_bcd_be_u{}", length * 8))),
        )
}

fn trainer(table: &FieldTable) -> Vec<FieldDefinition> {
    let hours = scalar(PLAY_TIME, Storage::U8);
    let maxed_out = rules::Store::new(scalar(PLAY_TIME + 1, Storage::U8), move |bytes| {
        Ok(if hours.read(bytes)? == 255 { 255 } else { 0 })
    });
    vec![
        name_field(table, "trainer.name", "Trainer name", DATA),
        name_field(table, "trainer.rival_name", "Rival name", 9718),
        ranged(
            table,
            "trainer.id",
            "Trainer ID",
            "Public trainer identifier",
            (9733, Storage::U16Be),
            65535,
        ),
        decimal(
            table,
            "trainer.money",
            "Money",
            "Money carried by the player",
            (MONEY, 3),
        ),
        decimal(
            table,
            "trainer.coins",
            "Coins",
            "Coins carried by the player",
            (COINS, 2),
        ),
        table
            .field(
                "trainer.play_time",
                "Play time",
                "Time played",
                (PLAY_TIME, Storage::U8),
            )
            .editable(false)
            .behavior(field::FieldBehavior {
                format: play_time_format(&[0, 2, 3, 4].map(|part| (PLAY_TIME + part, Storage::U8))),
                ..Default::default()
            })
            .presentation(
                table
                    .presentation(PLAY_TIME)
                    .constraints(SaveConstraint::default())
                    .kind(SaveFieldKind::ReadOnlyText)
                    .step(None)
                    .encoding(Some("pokemon_gen1_english"))
                    .warnings(vec!["Read-only".into()]),
            ),
        ranged(
            table,
            "trainer.play_time.hours",
            "Play time hours",
            "Hours played",
            (PLAY_TIME, Storage::U8),
            255,
        )
        .behavior(field::FieldBehavior {
            on_edit: vec![maxed_out],
            ..Default::default()
        }),
        ranged(
            table,
            "trainer.play_time.minutes",
            "Play time minutes",
            "Minutes played",
            (PLAY_TIME + 2, Storage::U8),
            59,
        )
        .max(59),
        ranged(
            table,
            "trainer.play_time.seconds",
            "Play time seconds",
            "Seconds played",
            (PLAY_TIME + 3, Storage::U8),
            59,
        )
        .max(59),
        ranged(
            table,
            "trainer.play_time.frames",
            "Play time frames",
            "Frames played",
            (PLAY_TIME + 4, Storage::U8),
            59,
        )
        .max(59),
    ]
}

/// Whether the save holds one of the named text speeds.
fn has_known_text_speed(bytes: &[u8]) -> Result<bool> {
    let speed = masked_byte(OPTIONS, 7).read(bytes)?;
    Ok(TEXT_SPEEDS.iter().any(|(_, value)| *value == speed))
}

fn options(table: &FieldTable, is_yellow: bool) -> Vec<FieldDefinition> {
    let inverted_flag = |id, label, description, bit| {
        table
            .flag(id, label, description, (OPTIONS, bit))
            .inverted(true)
            .presentation(
                table
                    .presentation(OPTIONS)
                    .kind(SaveFieldKind::Boolean)
                    .step(None),
            )
    };
    let mut fields = vec![
        table
            .choice(
                "options.text_speed",
                "Text speed",
                "Text delay setting",
                (OPTIONS, Storage::U8),
                TEXT_SPEEDS,
            )
            .mask(7)
            .behavior(field::FieldBehavior {
                editable_when: Some(rules::Condition::new(has_known_text_speed)),
                value_override: Some(field::ValueOverride {
                    when: rules::Condition::new(|bytes| Ok(!has_known_text_speed(bytes)?)),
                    value: SaveValue::Enum("unknown".into()),
                    read_only: true,
                    description: None,
                    warnings: None,
                }),
                ..Default::default()
            }),
        inverted_flag(
            "options.battle_scene",
            "Battle scene",
            "Show battle animations",
            7,
        ),
        inverted_flag(
            "options.battle_style",
            "Battle style",
            "Prompt before switching Pokémon",
            6,
        ),
    ];
    if is_yellow {
        let sound = table.choice(
            "options.sound",
            "Sound",
            "Sound output mode",
            (OPTIONS, Storage::U8),
            &[
                ("mono", 0),
                ("earphone_1", 1),
                ("earphone_2", 2),
                ("earphone_3", 3),
            ],
        );
        fields.push(sound.mask(48));
    }
    fields
}

fn dex(table: &FieldTable, kind: &str, offset: usize) -> Vec<FieldDefinition> {
    let entry = |index: usize| {
        let number = format!("{:03}", index + 1);
        table.flag(
            &format!("progress.pokedex_{kind}_{number}"),
            &format!("Pokédex {kind} #{number}"),
            &format!("Pokédex {kind} flag"),
            (offset + index / 8, (index % 8) as u8),
        )
    };
    (0..DEX_ENTRIES).map(entry).collect()
}

fn yellow_extras(table: &FieldTable) -> [FieldDefinition; 3] {
    [
        ranged(
            table,
            "yellow.pikachu_friendship",
            "Pikachu friendship",
            "Yellow's starter Pikachu friendship",
            (PIKACHU_FRIENDSHIP, Storage::U8),
            255,
        ),
        ranged(
            table,
            "yellow.pikachu_beach_score",
            "Pikachu Beach score",
            "Pokémon Yellow Pikachu Beach high score",
            (10049, Storage::BcdLe),
            9999,
        )
        .length(2)
        .max(9999),
        ranged(
            table,
            "yellow.printer_brightness",
            "Printer brightness",
            "Game Boy Printer brightness",
            (10052, Storage::U8),
            127,
        )
        .max(127),
    ]
}

fn fields(is_yellow: bool) -> Vec<FieldDefinition> {
    let table = FieldTable {
        place: &|offset| (0, offset as u16),
    };
    let mut fields = trainer(&table);
    fields.extend(options(&table, is_yellow));
    fields.extend(table.badges(1, (9730, 0), &KANTO_BADGES));
    fields.extend(dex(&table, "owned", DEX_OWNED));
    fields.extend(dex(&table, "seen", DEX_SEEN));
    for list in &ITEM_LISTS {
        fields.extend(list.fields(&table));
    }
    let current_box = ranged(
        &table,
        "storage.current_box",
        "Current PC box",
        "Current PC box number. Changing boxes requires moving their Pokémon data.",
        (CURRENT_BOX, Storage::U8),
        11,
    );
    fields.push(
        current_box.max(11).editable(false).mask(127).presentation(
            table
                .presentation(CURRENT_BOX)
                .kind(SaveFieldKind::UnsignedInteger)
                .range(0, 11),
        ),
    );
    if is_yellow {
        fields.extend(yellow_extras(&table));
    }
    fields
}

fn checks() -> Vec<rules::Check> {
    let mut checks: Vec<_> = ITEM_LISTS.iter().flat_map(ItemList::checks).collect();
    checks.push(layout_check(masked_byte(CURRENT_BOX, 127), 11));
    for offset in (MONEY..MONEY + 3).chain(COINS..COINS + 2) {
        for (digit, max) in [(0x0f, 0x09), (0xf0, 0x90)] {
            checks.push(check(
                "save_bcd",
                "the save contains an invalid packed decimal value",
                move |bytes| Ok(scalar(offset, Storage::U8).read(bytes)? & digit <= max),
            ));
        }
    }
    let message = "play time must use values below 60 and stop at 255:00:00";
    let parts = [2, 3, 4].map(|part| scalar(PLAY_TIME + part, Storage::U8));
    for part in parts.clone() {
        checks.push(at_most(part, 59, "save_play_time", message));
    }
    checks.push(check("save_play_time", message, move |bytes| {
        if scalar(PLAY_TIME, Storage::U8).read(bytes)? != 255 {
            return Ok(true);
        }
        for part in &parts {
            if part.read(bytes)? != 0 {
                return Ok(false);
            }
        }
        Ok(true)
    }));
    checks
}

/// Yellow marks its save. An older one has no mark, but it has a friendly starter Pikachu.
fn is_yellow_save(bytes: &[u8]) -> Result<bool> {
    let mark = scalar(10691, Storage::U8).read(bytes)?;
    Ok(mark == 84 || (mark == 0 && scalar(PIKACHU_FRIENDSHIP, Storage::U8).read(bytes)? > 0))
}

fn game_check(is_yellow: bool, message: &str) -> rules::Check {
    check("save_game_mismatch", message, move |bytes| {
        Ok(is_yellow_save(bytes)? == is_yellow)
    })
}

fn save_data_layout() -> layout::Layout {
    let checksum = ChecksumDefinition {
        start: Some(DATA),
        length: Some(CHECKSUM - DATA),
        target: Some(255),
        ..ChecksumDefinition::new(ChecksumAlgorithm::Sum8, CHECKSUM)
    };
    let length = CHECKSUM + 1 - DATA;
    let candidate = layout::Candidate {
        spans: vec![layout::Span {
            logical_offset: DATA,
            physical_offset: DATA,
            length,
        }],
        checksums: vec![checksum.clone()],
        sections: vec![layout::FixedSection {
            id: 0,
            physical_offset: DATA,
            checksum,
            signature: None,
            counter: None,
        }],
        ..Default::default()
    };
    save_layout(
        DATA,
        length,
        layout::Copies::Fixed {
            candidates: vec![candidate],
        },
        layout::Selection::FirstValid,
        vec![],
    )
}

fn game(id: &str, title: &str, is_yellow: bool) -> GameDefinition {
    let mut recognition_checks = checks();
    recognition_checks.push(game_check(is_yellow, "game discriminator mismatch"));
    let mismatch = if is_yellow {
        "the save does not contain the Pokémon Yellow starter marker"
    } else {
        "the save contains the Pokémon Yellow starter marker"
    };
    GameDefinition {
        fields: fields(is_yellow),
        description: format!("Pokémon {title}, English 32 KiB SRAM."),
        runtime: runtime::Runtime {
            verifies_checksums: true,
            family: Some("pokemon-gen1".into()),
            handler_id: Some("pokemon-gen1".into()),
            save_format: Some("game_boy_sram_32k".into()),
            save_format_name: Some("Battery SRAM 32 KiB".into()),
            logical_size: Some(SAVE_SIZE),
            layout: Some(save_data_layout()),
            recognition: Some(runtime::Recognition {
                checks: recognition_checks,
                reasons: vec![SaveRecognitionReason::ChecksumValid],
                confidence: SaveRecognitionConfidence::High,
                incomplete_confidence: None,
                selected_reason: false,
                empty_top_level_reasons: true,
            }),
            checks: checks(),
            document_checks: vec![game_check(is_yellow, mismatch)],
            recovery: Some(runtime::Recovery {
                zero_counter: true,
                ..recovery("the save checksum is invalid")
            }),
            ..Default::default()
        },
        ..GameDefinition::new(
            id.into(),
            format!("Pokémon {title}"),
            "game-boy".into(),
            SAVE_SIZE,
        )
    }
}

fn english_codec() -> text::TextCodec {
    let range = |first, last, first_code| text::GlyphRange {
        first,
        last,
        first_code,
    };
    let unsupported =
        "the requested name contains a character unsupported by the English save encoding";
    text::TextCodec {
        unit: text::TextUnit::U8,
        max_chars: 7,
        max_units: Some(11),
        terminators: vec![80],
        skip: vec![],
        fill: 80,
        trim_fill: false,
        write_terminator: None,
        lane: None,
        mapping: text::TextMapping::Table {
            ranges: vec![
                range('A', 'Z', 128),
                range('a', 'z', 160),
                range('0', '9', 246),
            ],
            glyphs: BTreeMap::from([
                (' ', 127),
                ('(', 154),
                (')', 155),
                (':', 156),
                (';', 157),
                ('[', 158),
                (']', 159),
                ('é', 186),
                ('\'', 224),
                ('{', 225),
                ('}', 226),
                ('-', 227),
                ('?', 230),
                ('!', 231),
                ('.', 232),
                ('♂', 239),
                ('¥', 240),
                ('×', 241),
                ('/', 243),
                (',', 244),
                ('♀', 245),
            ]),
            aliases: BTreeMap::new(),
        },
        decode_invalid: text::DecodeInvalid::Literal {
            template: "Unsupported Gen I character byte {code:#x}".into(),
        },
        missing_terminator: text::MissingTerminator::Accept,
        errors: text::TextErrors {
            decode_invalid: text_error("save_text_codec", "the save has unsupported trainer text"),
            encode_invalid: text_error("save_name_character", unsupported),
            missing_terminator: text_error("save_text_codec", "Trainer name has no terminator"),
            too_long: text_error(
                "save_name_length",
                "the trainer name is longer than seven characters",
            ),
        },
        encode_transforms: vec![],
    }
}

fn text_error(code: &str, message: &str) -> text::TextError {
    text::TextError {
        code: code.into(),
        message: message.into(),
    }
}

pub(crate) fn schemas() -> Vec<SchemaSaveHandler> {
    let codecs = BTreeMap::from([("pokemon_gen1_english".into(), english_codec())]);

    let games = vec![
        game("pokemon-red", "Red", false),
        game("pokemon-blue", "Blue", false),
        game("pokemon-yellow", "Yellow", true),
    ];

    build(games, codecs, false)
}
