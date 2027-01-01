use super::*;
use pokemon_tables::{
    FieldTable, GENDER, KANTO_BADGES, MONEY_MESSAGE, at_most, check, failure, gender_check,
    play_time_checks, recovery, save_layout,
};

const DEX_ENTRIES: usize = 386;
/// The first copies of the Pokédex flags. Each game keeps two more copies of the seen flags.
const DEX_OWNED: usize = 40;
const DEX_SEEN: usize = 92;
/// Data bytes in a save section. The first section is read with its unused tail and footer.
const SECTION_DATA: usize = 3968;
const SECTION_SIZE: usize = 4096;
const PLAY_TIME: usize = 14;

/// Slots of four bytes each: an item, then its quantity.
struct Pocket {
    name: &'static str,
    offset: usize,
    slots: usize,
    max_quantity: i64,
}

const fn pocket(name: &'static str, offset: usize, slots: usize, max_quantity: i64) -> Pocket {
    Pocket {
        name,
        offset,
        slots,
        max_quantity,
    }
}

/// What one pair of games, or Emerald, stores differently from the others.
struct Tables {
    family: &'static str,
    /// Offset of the key that masks the money, the coins, and the quantities in the bag.
    security_key: Option<usize>,
    /// The coins follow the money.
    money: usize,
    highest_item: i64,
    /// The PC comes first. Its quantities are not masked.
    pockets: [Pocket; 6],
    seen_copies: [usize; 2],
    battle_points: Option<usize>,
    /// Byte and bit of the first badge.
    first_badge: (usize, usize),
    badges: [&'static str; 8],
    /// Checksummed bytes in sections 0 and 4. Sections 0 to 12 otherwise checksum all their data.
    checksum_sizes: (usize, usize),
}

const HOENN_BADGES: [&str; 8] = [
    "Stone", "Knuckle", "Dynamo", "Heat", "Balance", "Feather", "Mind", "Rain",
];

static RUBY_SAPPHIRE: Tables = Tables {
    family: "pokemon-gen3-rs",
    security_key: None,
    money: 5264,
    highest_item: 348,
    pockets: [
        pocket("pc", 5272, 50, 999),
        pocket("items", 5472, 20, 99),
        pocket("key_items", 5552, 20, 1),
        pocket("balls", 5632, 16, 99),
        pocket("tm_hm", 5696, 64, 99),
        pocket("berries", 5952, 46, 999),
    ],
    seen_copies: [6456, 19084],
    battle_points: None,
    first_badge: (8992, 7),
    badges: HOENN_BADGES,
    checksum_sizes: (2192, 3136),
};

static EMERALD: Tables = Tables {
    family: "pokemon-gen3-emerald",
    security_key: Some(172),
    money: 5264,
    highest_item: 376,
    pockets: [
        pocket("pc", 5272, 50, 999),
        pocket("items", 5472, 30, 99),
        pocket("key_items", 5592, 30, 1),
        pocket("balls", 5712, 16, 99),
        pocket("tm_hm", 5776, 64, 99),
        pocket("berries", 6032, 46, 999),
    ],
    seen_copies: [6536, 19236],
    battle_points: Some(3768),
    first_badge: (9084, 7),
    badges: HOENN_BADGES,
    checksum_sizes: (3884, 3848),
};

static FIRERED_LEAFGREEN: Tables = Tables {
    family: "pokemon-gen3-frlg",
    security_key: Some(3872),
    money: 4752,
    highest_item: 374,
    pockets: [
        pocket("pc", 4760, 30, 999),
        pocket("items", 4880, 42, 999),
        pocket("key_items", 5048, 30, 1),
        pocket("balls", 5168, 13, 999),
        pocket("tm_hm", 5220, 58, 999),
        pocket("berries", 5452, 43, 999),
    ],
    seen_copies: [5624, 18968],
    battle_points: None,
    first_badge: (8164, 0),
    badges: KANTO_BADGES,
    checksum_sizes: (3876, 3816),
};

/// The save section that holds `offset`, and the offset inside that section.
fn section_place(offset: usize) -> (u8, u16) {
    match offset.checked_sub(SECTION_SIZE) {
        Some(rest) => (
            (1 + rest / SECTION_DATA) as u8,
            (rest % SECTION_DATA) as u16,
        ),
        None => (0, offset as u16),
    }
}

impl Tables {
    fn fields(&self) -> Vec<FieldDefinition> {
        let table = FieldTable {
            place: &section_place,
        };
        let mut fields = self.trainer(&table);
        fields.extend(options(&table));
        for (index, pocket) in self.pockets.iter().enumerate() {
            let security_key = self.security_key.filter(|_| index > 0);
            for slot in 0..pocket.slots {
                fields.extend(self.inventory_slot(&table, pocket, slot, security_key));
            }
        }
        fields.extend((0..DEX_ENTRIES).map(|entry| self.dex_owned(&table, entry)));
        fields.extend((0..DEX_ENTRIES).map(|entry| self.dex_seen(&table, entry)));
        if let Some(offset) = self.battle_points {
            fields.push(table.number(
                "progress.battle_points",
                "Battle Points",
                "Battle Frontier points",
                (offset, Storage::U16Le),
                9999,
            ));
        }
        if let Some(offset) = self.security_key {
            let security_key = table
                .field(
                    "trainer.security_key",
                    "Security key",
                    "Key used to mask money",
                    (offset, Storage::U32Le),
                )
                .editable(false)
                .presentation(
                    table
                        .presentation(offset)
                        .constraints(SaveConstraint::default())
                        .step(None)
                        .warnings(vec!["Read-only".into()]),
                );
            fields.push(security_key);
        }
        fields.extend(table.badges(1, self.first_badge, &self.badges));
        fields
    }

    fn trainer(&self, table: &FieldTable) -> Vec<FieldDefinition> {
        let mut fields = vec![
            table
                .field(
                    "trainer.name",
                    "Trainer name",
                    "English trainer text",
                    (0, Storage::Ascii),
                )
                .length(7)
                .text_codec("pokemon_gen3_english")
                .presentation(
                    table
                        .presentation(0)
                        .step(None)
                        .encoding(Some("pokemon_gen3_english")),
                ),
            table.choice(
                "trainer.gender",
                "Gender",
                "Player gender",
                (8, Storage::U8),
                GENDER,
            ),
            table.identifier(
                "trainer.id",
                "Trainer ID",
                "Public trainer identifier",
                (10, Storage::U16Le),
            ),
            table.identifier(
                "trainer.secret_id",
                "Secret ID",
                "Hidden trainer identifier",
                (12, Storage::U16Le),
            ),
            self.masked(table.number(
                "trainer.money",
                "Money",
                "Money carried by the player",
                (self.money, Storage::U32Le),
                999999,
            )),
            self.masked(table.number(
                "trainer.coins",
                "Coins",
                "Game Corner coins",
                (self.money + 4, Storage::U16Le),
                9999,
            )),
            table.play_time_text(PLAY_TIME, 3),
        ];
        fields.extend(table.play_time(PLAY_TIME));
        fields.push(table.number(
            "trainer.play_time_frames",
            "Play time frames",
            "Frames in the current second",
            (PLAY_TIME + 4, Storage::U8),
            59,
        ));
        fields
    }

    /// Masks `field` with the security key, if the game has one.
    fn masked(&self, field: FieldDefinition) -> FieldDefinition {
        let Some(offset) = self.security_key else {
            return field;
        };
        let key = scalar(offset, field.storage);
        field.behavior(field::FieldBehavior {
            xor: Some(rules::ReadValue::new(move |bytes| key.read(bytes))),
            ..Default::default()
        })
    }

    fn inventory_slot(
        &self,
        table: &FieldTable,
        pocket: &Pocket,
        slot: usize,
        security_key: Option<usize>,
    ) -> [FieldDefinition; 2] {
        let number = slot + 1;
        let id = format!("inventory.{}_{number}", pocket.name);
        let label = format!("{} slot {number}", pocket.name.replace('_', " "));
        let offset = pocket.offset + slot * 4;
        let item = table.number(
            &format!("{id}.item_id"),
            &format!("{label} item ID"),
            "Game item ID. Use an item for this pocket. Set both ID and quantity to zero to clear a slot.",
            (offset, Storage::U16Le),
            self.highest_item,
        );
        let quantity = table.number(
            &format!("{id}.quantity"),
            &format!("{label} quantity"),
            "Set a positive quantity with an item ID to fill a slot; empty slots have quantity zero.",
            (offset + 2, Storage::U16Le),
            pocket.max_quantity,
        );
        let quantity = match security_key {
            Some(key_offset) => {
                let key = scalar(key_offset, Storage::U16Le);
                quantity.behavior(field::FieldBehavior {
                    read: Some(quantity_reader(offset, security_key)),
                    xor: Some(rules::ReadValue::new(move |bytes| key.read(bytes))),
                    ..Default::default()
                })
            }
            None => quantity,
        };
        [item, quantity]
    }

    /// Marking an entry as owned also marks it as seen in every copy.
    fn dex_owned(&self, table: &FieldTable, entry: usize) -> FieldDefinition {
        let owned = dex_flag(DEX_OWNED, entry);
        let [first, second] = self.seen_copies;
        let stores = [DEX_SEEN, first, second].map(|copy| {
            let owned = owned.clone();
            rules::Store {
                when: Some(rules::Condition::new(move |bytes| {
                    Ok(owned.read(bytes)? == 1)
                })),
                ..rules::Store::new(dex_flag(copy, entry), |_| Ok(1))
            }
        });
        dex_field(table, "owned", DEX_OWNED, entry, stores.into())
    }

    /// Clearing a seen entry also clears it as owned.
    fn dex_seen(&self, table: &FieldTable, entry: usize) -> FieldDefinition {
        let seen = dex_flag(DEX_SEEN, entry);
        let is_unseen = {
            let seen = seen.clone();
            rules::Condition::new(move |bytes| Ok(seen.read(bytes)? == 0))
        };
        let mut stores = vec![rules::Store {
            when: Some(is_unseen),
            ..rules::Store::new(dex_flag(DEX_OWNED, entry), |_| Ok(0))
        }];
        stores.extend(self.seen_copies.map(|copy| {
            let seen = seen.clone();
            rules::Store::new(dex_flag(copy, entry), move |bytes| seen.read(bytes))
        }));
        dex_field(table, "seen", DEX_SEEN, entry, stores)
    }

    fn checks(&self) -> Vec<rules::Check> {
        let money = scalar(self.money, Storage::U32Le);
        let key = self
            .security_key
            .map(|offset| scalar(offset, Storage::U32Le));
        let mut checks = vec![
            gender_check(8),
            check("save_money", MONEY_MESSAGE, move |bytes| {
                let mask = key.as_ref().map_or(Ok(0), |key| key.read(bytes))?;
                Ok(money.read(bytes)? ^ mask <= 999999)
            }),
        ];
        checks.extend(play_time_checks(PLAY_TIME + 2));
        for (option, max) in [
            (scalar(19, Storage::U8), 2),
            (option_bits(7), 2),
            (option_bits(248), 19),
        ] {
            checks.push(at_most(
                option,
                max,
                "save_options",
                "the save has an invalid Generation III option value",
            ));
        }
        for (index, pocket) in self.pockets.iter().enumerate() {
            let security_key = self.security_key.filter(|_| index > 0);
            let max = pocket.max_quantity;
            checks.extend((0..pocket.slots).map(|slot| {
                let offset = pocket.offset + slot * 4;
                let item = scalar(offset, Storage::U16Le);
                let quantity = quantity_reader(offset, security_key);
                check(
                    "save_inventory_quantity",
                    "an occupied inventory slot has an invalid quantity",
                    move |bytes| {
                        Ok(item.read(bytes)? == 0 || (1..=max).contains(&quantity.eval(bytes)?))
                    },
                )
            }));
        }
        if let Some(offset) = self.battle_points {
            checks.push(at_most(
                scalar(offset, Storage::U16Le),
                9999,
                "save_battle_points",
                "the save has battle points above the game limit",
            ));
        }
        checks
    }

    fn checksum_sizes(&self) -> [usize; 14] {
        let mut sizes = [SECTION_DATA; 14];
        (sizes[0], sizes[4]) = self.checksum_sizes;
        sizes[13] = 2000;
        sizes
    }

    fn layout(&self) -> layout::Layout {
        let sizes = self.checksum_sizes().into_iter().enumerate();
        let sections = sizes.map(|(index, checksum_length)| layout::TaggedSection {
            id: index as u8,
            logical_offset: match index {
                0 => 0,
                _ => SECTION_SIZE + (index - 1) * SECTION_DATA,
            },
            length: if index == 0 {
                SECTION_SIZE
            } else {
                SECTION_DATA
            },
            checksum_length,
        });
        let copies = layout::Copies::Tagged {
            candidates: [0, 57344]
                .map(|offset| layout::TaggedCandidate {
                    offset,
                    section_count: 14,
                })
                .into(),
            sections: sections.collect(),
            section_size: SECTION_SIZE,
            id_offset: 4084,
            checksum_offset: 4086,
            checksum_algorithm: None,
            checksum_unit: None,
            signature_offset: 4088,
            counter_offset: 4092,
            signature: 134291493,
        };
        let mut layout = save_layout(
            0,
            55680,
            copies,
            layout::Selection::NewestCounterMaxToZeroErrorOnTie,
            vec![255],
        );
        layout.groups[0].empty_if_no_signature = true;
        layout
    }

    fn game(&self, id: &str, name: &str) -> GameDefinition {
        GameDefinition {
            fields: self.fields(),
            runtime: runtime::Runtime {
                verifies_checksums: true,
                family: Some(self.family.into()),
                handler_id: Some("pokemon-gen3".into()),
                save_format: Some("gba_flash_128k".into()),
                save_format_name: Some("Flash 128 KiB".into()),
                checksum_sizes: self.checksum_sizes().map(|size| size as u16).into(),
                logical_size: Some(55680),
                layout: Some(self.layout()),
                recognition: Some(runtime::Recognition {
                    checks: Vec::new(),
                    reasons: vec![
                        SaveRecognitionReason::ChecksumValid,
                        SaveRecognitionReason::SignatureValid,
                        SaveRecognitionReason::CounterUniform,
                    ],
                    confidence: SaveRecognitionConfidence::High,
                    incomplete_confidence: Some(SaveRecognitionConfidence::Medium),
                    selected_reason: false,
                    empty_top_level_reasons: true,
                }),
                checks: self.checks(),
                recovery: Some(two_slot_recovery()),
                include_implicit_changes: true,
                ..Default::default()
            },
            ..GameDefinition::new(id.into(), name.into(), "gba".into(), 131072)
        }
    }
}

/// Some of the bits in the options word.
fn option_bits(mask: u32) -> rules::Scalar {
    rules::Scalar {
        mask: Some(mask),
        ..scalar(20, Storage::U16Le)
    }
}

fn options(table: &FieldTable) -> Vec<FieldDefinition> {
    let word = (20, Storage::U16Le);
    vec![
        table.choice(
            "options.button_mode",
            "Button mode",
            "A-button and shoulder-button behavior",
            (19, Storage::U8),
            &[("help", 0), ("lr", 1), ("l_equals_a", 2)],
        ),
        table
            .number(
                "options.text_speed",
                "Text speed",
                "Text speed: 0 slow, 1 medium, 2 fast",
                word,
                2,
            )
            .mask(7),
        table
            .number(
                "options.window_frame",
                "Window frame",
                "Text window frame type",
                word,
                19,
            )
            .mask(248),
        table
            .choice(
                "options.sound",
                "Sound",
                "Sound output mode",
                word,
                &[("mono", 0), ("stereo", 1)],
            )
            .mask(256),
        table
            .choice(
                "options.battle_style",
                "Battle style",
                "Whether the game offers a switch after a foe faints",
                word,
                &[("shift", 0), ("set", 1)],
            )
            .mask(512),
        table
            .choice(
                "options.battle_scene",
                "Battle scene",
                "Battle animation mode",
                word,
                &[("on", 0), ("off", 1)],
            )
            .mask(1024),
        table
            .flag(
                "options.region_map_zoom",
                "Region map zoom",
                "Region map zoom state",
                (21, 3),
            )
            .presentation(
                table
                    .presentation(20)
                    .kind(SaveFieldKind::Boolean)
                    .step(None),
            ),
    ]
}

/// Reads the quantity of the slot at `offset`. An empty slot of a masked pocket holds no quantity.
fn quantity_reader(offset: usize, security_key: Option<usize>) -> rules::ReadValue {
    let item = scalar(offset, Storage::U16Le);
    let quantity = scalar(offset + 2, Storage::U16Le);
    let key = security_key.map(|offset| scalar(offset, Storage::U16Le));
    rules::ReadValue::new(move |bytes| match &key {
        Some(_) if item.read(bytes)? == 0 => Ok(0),
        Some(key) => Ok(quantity.read(bytes)? ^ key.read(bytes)?),
        None => quantity.read(bytes),
    })
}

fn dex_flag(offset: usize, entry: usize) -> rules::Scalar {
    rules::Scalar {
        mask: Some(1 << (entry % 8)),
        ..scalar(offset + entry / 8, Storage::U8)
    }
}

fn dex_field(
    table: &FieldTable,
    kind: &str,
    offset: usize,
    entry: usize,
    on_edit: Vec<rules::Store>,
) -> FieldDefinition {
    let number = format!("{:03}", entry + 1);
    table
        .flag(
            &format!("pokedex.{kind}_{number}"),
            &format!("Pokédex {kind} #{number}"),
            "Owned entries are also seen. Clearing seen also clears owned.",
            (offset + entry / 8, (entry % 8) as u8),
        )
        .behavior(field::FieldBehavior {
            on_edit,
            ..Default::default()
        })
}

/// An edit needs both save slots, unless the other slot was never used.
fn two_slot_recovery() -> runtime::Recovery {
    let outcome = |state, issue, warning: &str| runtime::RecoveryOutcome {
        state,
        disable_editing: false,
        issue: Some(issue),
        warning: Some(warning.into()),
        field_warning: None,
        edit_error: None,
        parse_error: None,
        section_id: false,
    };
    runtime::Recovery {
        incomplete: Some(outcome(
            SaveIntegrityState::ValidWithWarnings,
            failure("redundant_slot_empty", "The redundant save slot is empty"),
            "The redundant save slot is empty; the editor preserves it",
        )),
        damaged: Some(runtime::RecoveryOutcome {
            disable_editing: true,
            edit_error: Some(failure(
                "save_integrity_partial",
                "normal edits need two valid Pokémon save slots",
            )),
            ..outcome(
                SaveIntegrityState::PartiallyRecoverable,
                failure(
                    "redundant_slot_invalid",
                    "One redundant save slot failed integrity checks",
                ),
                "One redundant save slot is invalid; normal editing is disabled",
            )
        }),
        ..recovery("the save has an invalid section checksum")
    }
}

/// The international Ruby and Sapphire character set, with a 7-character trainer name.
pub(super) fn english_name_codec() -> text::TextCodec {
    text::TextCodec {
        unit: text::TextUnit::U8,
        max_chars: 7,
        max_units: Some(7),
        terminators: vec![255],
        skip: vec![],
        fill: 0,
        trim_fill: false,
        write_terminator: Some(255),
        lane: None,
        mapping: text::TextMapping::Table {
            ranges: vec![
                text::GlyphRange {
                    first: '0',
                    last: '9',
                    first_code: 161,
                },
                text::GlyphRange {
                    first: 'A',
                    last: 'Z',
                    first_code: 187,
                },
                text::GlyphRange {
                    first: 'a',
                    last: 'z',
                    first_code: 213,
                },
            ],
            glyphs: BTreeMap::from([
                (' ', 0),
                ('!', 171),
                ('?', 172),
                ('.', 173),
                ('-', 174),
                ('…', 176),
                ('“', 177),
                ('”', 178),
                ('‘', 179),
                ('’', 180),
                ('♂', 181),
                ('♀', 182),
                (',', 184),
                ('/', 186),
            ]),
            aliases: BTreeMap::from([('\'', '’')]),
        },
        decode_invalid: text::DecodeInvalid::Error,
        missing_terminator: text::MissingTerminator::Accept,
        errors: text::TextErrors {
            decode_invalid: text::TextError {
                code: "save_text_codec".into(),
                message: "the save has unsupported trainer text".into(),
            },
            encode_invalid: text::TextError {
                code: "save_text_codec".into(),
                message: "the trainer name uses unsupported text".into(),
            },
            missing_terminator: text::TextError {
                code: "save_text_codec".into(),
                message: "the trainer name has no terminator".into(),
            },
            too_long: text::TextError {
                code: "save_name_length".into(),
                message: "the trainer name is longer than seven characters".into(),
            },
        },
        encode_transforms: vec![],
    }
}

pub(crate) fn schemas() -> Vec<SchemaSaveHandler> {
    let codecs = BTreeMap::from([("pokemon_gen3_english".into(), english_name_codec())]);

    let games = vec![
        RUBY_SAPPHIRE.game("pokemon-ruby", "Pokémon Ruby"),
        RUBY_SAPPHIRE.game("pokemon-sapphire", "Pokémon Sapphire"),
        EMERALD.game("pokemon-emerald", "Pokémon Emerald"),
        FIRERED_LEAFGREEN.game("pokemon-firered", "Pokémon FireRed"),
        FIRERED_LEAFGREEN.game("pokemon-leafgreen", "Pokémon LeafGreen"),
    ];

    build(games, codecs, false)
}
