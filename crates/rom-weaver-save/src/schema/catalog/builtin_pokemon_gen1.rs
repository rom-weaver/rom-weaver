use super::*;
use pokemon_game_boy_tables::{
    ItemList, TEXT_SPEEDS, battle_options, dex, english_codec, name_field, play_time_text,
};
use pokemon_tables::{FieldTable, KANTO_BADGES, at_most, check, flat_place, recovery, save_layout};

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
const CODEC: &str = "pokemon_gen1_english";

const ITEM_LISTS: [ItemList; 2] = [
    ItemList {
        id: "bag",
        label: "Bag",
        count: 9673,
        capacity: 20,
        item_size: 2,
    },
    ItemList {
        id: "pc",
        label: "PC",
        count: 10214,
        capacity: 50,
        item_size: 2,
    },
];

fn item_fields(table: &FieldTable, list: &ItemList) -> Vec<FieldDefinition> {
    list.fields(|id, label, offset| {
        let description = "Inventory item slot value";
        vec![
            table
                .field(
                    &format!("{id}.item_id"),
                    &format!("{label} Item ID"),
                    description,
                    (offset, Storage::U8),
                )
                .min(1)
                .presentation(table.presentation(offset).range(1, 255)),
            table
                .field(
                    &format!("{id}.quantity"),
                    &format!("{label} Quantity"),
                    description,
                    (offset + 1, Storage::U8),
                )
                .min(1)
                .max(99),
        ]
    })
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

/// A number that reports the range from 0 to `max`.
fn ranged(
    table: &FieldTable,
    (id, label): (&str, &str),
    description: &str,
    (at, max): ((usize, Storage), i64),
) -> FieldDefinition {
    table
        .field(id, label, description, at)
        .presentation(table.presentation(at.0).range(0, max))
}

/// A decimal number of `length` bytes with two digits in each.
fn decimal(
    table: &FieldTable,
    (id, label): (&str, &str),
    description: &str,
    (offset, length): (usize, u8),
) -> FieldDefinition {
    let max = 100i64.pow(length.into()) - 1;
    table
        .field(id, label, description, (offset, Storage::BcdBe))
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
        name_field(table, ("trainer.name", "Trainer name"), DATA, CODEC),
        name_field(table, ("trainer.rival_name", "Rival name"), 9718, CODEC),
        ranged(
            table,
            ("trainer.id", "Trainer ID"),
            "Public trainer identifier",
            ((9733, Storage::U16Be), 65535),
        ),
        decimal(
            table,
            ("trainer.money", "Money"),
            "Money carried by the player",
            (MONEY, 3),
        ),
        decimal(
            table,
            ("trainer.coins", "Coins"),
            "Coins carried by the player",
            (COINS, 2),
        ),
        play_time_text(
            table,
            PLAY_TIME,
            &[0, 2, 3, 4].map(|part| (PLAY_TIME + part, Storage::U8)),
            CODEC,
        ),
        ranged(
            table,
            ("trainer.play_time.hours", "Play time hours"),
            "Hours played",
            ((PLAY_TIME, Storage::U8), 255),
        )
        .behavior(field::FieldBehavior {
            on_edit: vec![maxed_out],
            ..Default::default()
        }),
        ranged(
            table,
            ("trainer.play_time.minutes", "Play time minutes"),
            "Minutes played",
            ((PLAY_TIME + 2, Storage::U8), 59),
        )
        .max(59),
        ranged(
            table,
            ("trainer.play_time.seconds", "Play time seconds"),
            "Seconds played",
            ((PLAY_TIME + 3, Storage::U8), 59),
        )
        .max(59),
        ranged(
            table,
            ("trainer.play_time.frames", "Play time frames"),
            "Frames played",
            ((PLAY_TIME + 4, Storage::U8), 59),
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
    let text_speed = table
        .choice(
            "options.text_speed",
            "Text speed",
            "Text delay setting",
            ((OPTIONS, Storage::U8), TEXT_SPEEDS),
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
        });
    let mut fields = vec![text_speed];
    fields.extend(battle_options(table, OPTIONS));
    if is_yellow {
        let sound = table.choice(
            "options.sound",
            "Sound",
            "Sound output mode",
            (
                (OPTIONS, Storage::U8),
                &[
                    ("mono", 0),
                    ("earphone_1", 1),
                    ("earphone_2", 2),
                    ("earphone_3", 3),
                ],
            ),
        );
        fields.push(sound.mask(48));
    }
    fields
}

fn yellow_extras(table: &FieldTable) -> [FieldDefinition; 3] {
    [
        ranged(
            table,
            ("yellow.pikachu_friendship", "Pikachu friendship"),
            "Yellow's starter Pikachu friendship",
            ((PIKACHU_FRIENDSHIP, Storage::U8), 255),
        ),
        ranged(
            table,
            ("yellow.pikachu_beach_score", "Pikachu Beach score"),
            "Pokémon Yellow Pikachu Beach high score",
            ((10049, Storage::BcdLe), 9999),
        )
        .length(2)
        .max(9999),
        ranged(
            table,
            ("yellow.printer_brightness", "Printer brightness"),
            "Game Boy Printer brightness",
            ((10052, Storage::U8), 127),
        )
        .max(127),
    ]
}

fn fields(is_yellow: bool) -> Vec<FieldDefinition> {
    let table = FieldTable { place: &flat_place };
    let mut fields = trainer(&table);
    fields.extend(options(&table, is_yellow));
    fields.extend(table.badges(1, (9730, 0), &KANTO_BADGES));
    fields.extend(dex(&table, "owned", DEX_OWNED, DEX_ENTRIES));
    fields.extend(dex(&table, "seen", DEX_SEEN, DEX_ENTRIES));
    for list in &ITEM_LISTS {
        fields.extend(item_fields(&table, list));
    }
    let current_box = table.field(
        "storage.current_box",
        "Current PC box",
        "Current PC box number. Changing boxes requires moving their Pokémon data.",
        (CURRENT_BOX, Storage::U8),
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
    let mut checks: Vec<_> = ITEM_LISTS
        .iter()
        .flat_map(|list| list.checks("save_layout", LAYOUT_MESSAGE))
        .collect();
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
        DATA..DATA + length,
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

pub(crate) fn schemas() -> Vec<SchemaSaveHandler> {
    let codecs = BTreeMap::from([(
        CODEC.into(),
        english_codec("Gen I", &[('é', 186)], text::MissingTerminator::Accept),
    )]);

    let games = vec![
        game("pokemon-red", "Red", false),
        game("pokemon-blue", "Blue", false),
        game("pokemon-yellow", "Yellow", true),
    ];

    build(games, codecs, false)
}
