use super::*;
use pokemon_tables::{
    FieldTable, GENDER, KANTO_BADGES, MONEY_MESSAGE, at_most, equals, failure, gender_check,
    play_time_checks, recovery, save_layout,
};

const SAVE_SIZE: usize = 524288;
/// Each half of the save holds one whole copy of it.
const COPY_SIZE: usize = 262144;
/// The last word of each block's footer before its index and checksum.
const FOOTER_MAGIC: i64 = 537265699;

/// What one pair of games stores differently from the others.
struct Tables {
    family: &'static str,
    trainer: usize,
    battle_points: usize,
    badges: [&'static str; 8],
    /// Badges that HeartGold and SoulSilver add for the second region.
    more_badges: &'static [&'static str],
    /// Start and length of the two checksummed blocks. A 16-byte footer follows each of them.
    blocks: [(usize, usize); 2],
}

const SINNOH_BADGES: [&str; 8] = [
    "Coal", "Forest", "Cobble", "Fen", "Relic", "Mine", "Icicle", "Beacon",
];

static DIAMOND_PEARL: Tables = Tables {
    family: "pokemon-gen4-dppt",
    trainer: 116,
    battle_points: 26104,
    badges: SINNOH_BADGES,
    more_badges: &[],
    blocks: [(0, 49392), (49408, 74192)],
};

static PLATINUM: Tables = Tables {
    family: "pokemon-gen4-dppt",
    trainer: 120,
    battle_points: 29236,
    badges: SINNOH_BADGES,
    more_badges: &[],
    blocks: [(0, 53020), (53036, 74196)],
};

static HEARTGOLD_SOULSILVER: Tables = Tables {
    family: "pokemon-gen4-hgss",
    trainer: 116,
    battle_points: 23480,
    badges: [
        "Zephyr", "Hive", "Plain", "Fog", "Storm", "Mineral", "Glacier", "Rising",
    ],
    more_badges: &KANTO_BADGES,
    blocks: [(0, 63000), (63232, 74496)],
};

impl Tables {
    fn fields(&self) -> Vec<FieldDefinition> {
        let table = FieldTable {
            place: &|offset| (0, offset as u16),
        };
        let trainer = self.trainer;
        let mut fields = vec![
            table.identifier(
                "trainer.id",
                "Trainer ID",
                "Public trainer identifier",
                (trainer, Storage::U16Le),
            ),
            table.identifier(
                "trainer.secret_id",
                "Secret ID",
                "Hidden trainer identifier",
                (trainer + 2, Storage::U16Le),
            ),
            table.choice(
                "trainer.gender",
                "Gender",
                "Player gender",
                (trainer + 8, Storage::U8),
                GENDER,
            ),
            table.number(
                "trainer.money",
                "Money",
                "Money carried by the player",
                (trainer + 4, Storage::U32Le),
                999999,
            ),
            table.play_time_text(trainer + 18, 2),
            table.number(
                "trainer.coins",
                "Coins",
                "Game Corner coins",
                (trainer + 16, Storage::U16Le),
                50000,
            ),
        ];
        fields.extend(table.play_time(trainer + 18));
        fields.push(table.number(
            "progress.battle_points",
            "Battle Points",
            "Battle Frontier points",
            (self.battle_points, Storage::U16Le),
            9999,
        ));
        fields.extend(table.badges(1, (trainer + 10, 0), &self.badges));
        fields.extend(table.badges(9, (trainer + 15, 0), self.more_badges));
        fields
    }

    fn checks(&self) -> Vec<rules::Check> {
        let mut checks = vec![
            gender_check(self.trainer + 8),
            at_most(
                scalar(self.trainer + 4, Storage::U32Le),
                999999,
                "save_money",
                MONEY_MESSAGE,
            ),
            at_most(
                scalar(self.trainer + 16, Storage::U16Le),
                50000,
                "save_coins",
                "the save has coins above the game limit",
            ),
            at_most(
                scalar(self.battle_points, Storage::U16Le),
                9999,
                "save_battle_points",
                "the save has battle points above the game limit",
            ),
        ];
        checks.extend(play_time_checks(self.trainer + 20));
        checks
    }

    /// The copy of the save at `base`. Both of its blocks must come from the same save.
    fn candidate(&self, base: usize) -> layout::Candidate {
        let mut predicates = Vec::new();
        let mut sections = Vec::new();
        for (index, (start, length)) in self.blocks.into_iter().enumerate() {
            let start = base + start;
            let footer = start + length;
            let magic = scalar(footer + 8, Storage::U32Le);
            for (value, expected) in [
                (scalar(footer + 4, Storage::U32Le), (length + 16) as i64),
                (magic.clone(), FOOTER_MAGIC),
                (scalar(footer + 12, Storage::U16Le), index as i64),
            ] {
                predicates.push(rules::Condition::new(move |bytes| {
                    Ok(value.read(bytes)? == expected)
                }));
            }
            sections.push(layout::FixedSection {
                id: index as u8,
                physical_offset: start,
                checksum: ChecksumDefinition {
                    start: Some(start),
                    length: Some(length),
                    ..ChecksumDefinition::new(ChecksumAlgorithm::Crc16CcittFalseLe, footer + 14)
                },
                signature: Some(magic),
                counter: Some(scalar(footer, Storage::U32Le)),
            });
        }
        let [first, second] = self
            .blocks
            .map(|(start, length)| scalar(base + start + length, Storage::U32Le));
        let counter = first.clone();
        predicates.push(rules::Condition::new(move |bytes| {
            Ok(first.read(bytes)? == second.read(bytes)?)
        }));
        let checksums: Vec<_> = sections.iter().map(|s| s.checksum.clone()).collect();
        layout::Candidate {
            spans: vec![layout::Span {
                logical_offset: 0,
                physical_offset: base,
                length: COPY_SIZE,
            }],
            predicates,
            sections,
            counter: Some(counter),
            ..Default::default()
        }
        .with_checksums(checksums)
    }

    fn game(&self, id: &str, name: &str) -> GameDefinition {
        GameDefinition {
            fields: self.fields(),
            runtime: runtime::Runtime {
                verifies_checksums: true,
                family: Some(self.family.into()),
                handler_id: Some("pokemon-gen4".into()),
                save_format: Some("nintendo_ds_512k".into()),
                save_format_name: Some("Nintendo DS save 512 KiB".into()),
                logical_size: Some(COPY_SIZE),
                layout: Some(save_layout(
                    0,
                    COPY_SIZE,
                    layout::Copies::Fixed {
                        candidates: vec![self.candidate(0), self.candidate(COPY_SIZE)],
                    },
                    layout::Selection::NewestCounterMaxToZero,
                    vec![255],
                )),
                recognition: Some(runtime::Recognition {
                    checks: Vec::new(),
                    reasons: vec![
                        SaveRecognitionReason::ChecksumValid,
                        SaveRecognitionReason::SignatureValid,
                        SaveRecognitionReason::CounterUniform,
                    ],
                    confidence: SaveRecognitionConfidence::High,
                    incomplete_confidence: None,
                    selected_reason: true,
                    empty_top_level_reasons: true,
                }),
                checks: self.checks(),
                recovery: Some(two_copy_recovery()),
                ..Default::default()
            },
            ..GameDefinition::new(id.into(), name.into(), "nds".into(), SAVE_SIZE)
        }
    }
}

/// Edits need both copies of the save.
fn two_copy_recovery() -> runtime::Recovery {
    let outcome = |state, issue, warning: &str| runtime::RecoveryOutcome {
        state,
        disable_editing: true,
        issue: Some(issue),
        warning: Some(warning.into()),
        field_warning: None,
        edit_error: Some(failure(
            "save_integrity_partial",
            "normal edits need two valid Pokémon HeartGold or SoulSilver save copies",
        )),
        parse_error: None,
        section_id: false,
    };
    runtime::Recovery {
        incomplete: Some(outcome(
            SaveIntegrityState::ValidWithWarnings,
            failure("redundant_slot_empty", "The redundant save copy is empty"),
            "The redundant save copy is empty; the editor preserves it",
        )),
        damaged: Some(outcome(
            SaveIntegrityState::PartiallyRecoverable,
            failure(
                "redundant_slot_invalid",
                "One redundant save copy failed integrity checks",
            ),
            "One redundant save copy is invalid; normal editing is disabled",
        )),
        ..recovery("the main save block checksum is invalid")
    }
}

/// HeartGold and SoulSilver also store which of the two games wrote the save.
fn heartgold_soulsilver(id: &str, name: &str, version: i64) -> GameDefinition {
    let mut game = HEARTGOLD_SOULSILVER.game(id, name);
    let version_check = equals(
        scalar(HEARTGOLD_SOULSILVER.trainer + 12, Storage::U8),
        version,
        "save_game_version",
        "the trainer profile does not match the selected game",
    );
    if let Some(recognition) = &mut game.runtime.recognition {
        recognition.checks.push(version_check.clone());
    }
    game.runtime.checks.insert(0, version_check);
    game
}

pub(crate) fn schemas() -> Vec<SchemaSaveHandler> {
    let games = vec![
        DIAMOND_PEARL.game("pokemon-diamond", "Pokémon Diamond"),
        DIAMOND_PEARL.game("pokemon-pearl", "Pokémon Pearl"),
        PLATINUM.game("pokemon-platinum", "Pokémon Platinum"),
        heartgold_soulsilver("pokemon-heartgold", "Pokémon HeartGold", 7),
        heartgold_soulsilver("pokemon-soulsilver", "Pokémon SoulSilver", 8),
    ];

    build(games, BTreeMap::new(), false)
}
