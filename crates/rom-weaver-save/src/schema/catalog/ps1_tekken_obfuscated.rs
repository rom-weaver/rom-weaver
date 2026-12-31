use super::playstation_card::{self, BLOCK_SIZE};
use super::*;
use tracing::trace;

// Fields, the chained byte obfuscation, and the checksum MUST follow these pinned game layouts.
// https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/tekken-2/saveEditor
// https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/tekken-3/saveEditor

/// Offset of the obfuscated payload from the start of the save block.
const PAYLOAD: usize = 0x200;
const PAYLOAD_SIZE: usize = 0x200;

fn deobfuscate(data: &mut [u8]) {
    let mut previous = data[0];
    for byte in &mut data[1..] {
        let obfuscated = *byte;
        *byte = obfuscated.wrapping_sub(previous.wrapping_mul(5).wrapping_add(1));
        previous = obfuscated;
    }
}

fn obfuscate(data: &mut [u8]) {
    let mut previous = data[0];
    for byte in &mut data[1..] {
        *byte = byte.wrapping_add(previous.wrapping_mul(5).wrapping_add(1));
        previous = *byte;
    }
}

/// Two's complement of the byte sum of the payload after its checksum byte.
fn checksum(payload: &[u8]) -> u32 {
    let sum = payload[1..]
        .iter()
        .fold(0u32, |sum, byte| sum.wrapping_add(u32::from(*byte)));
    sum.wrapping_neg() & 0xff
}

const OPTION_BOOLEAN: &[(&str, i64)] = &[("No", 0), ("Yes", 1)];
const DIFFICULTIES: &[(&str, i64)] = &[("Easy", 0), ("Medium", 1), ("Hard", 2)];
const ROUND_TIMES: &[(&str, i64)] = &[
    ("20", 0),
    ("30", 1),
    ("40", 2),
    ("50", 3),
    ("60", 4),
    ("Infinite", 5),
];
const SPEAKERS: &[(&str, i64)] = &[("Mono", 0), ("Stereo", 1)];
const WIN_INDICATORS: &[(&str, i64)] = &[("Fruit", 0), ("Number", 1)];
const KEY_PRESETS: &[(&str, i64)] = &[("Preset 1", 0), ("Preset 2", 1), ("Free Settings", 2)];
const TEKKEN_2_BGMS: &[(&str, i64)] = &[("Arrange", 0), ("Original", 1), ("Silent", 2)];
const TEKKEN_3_BGMS: &[(&str, i64)] = &[("Remixed", 0), ("Arcade", 1), ("Silent", 2)];
const TEKKEN_3_KEYS: &[(&str, i64)] = &[
    ("-", 0),
    ("Copper Key", 1),
    ("Silver Key", 2),
    ("Gold Key", 3),
];
const TEKKEN_2_KEY_ACTIONS: &[(&str, i64)] = &[
    ("Left Punch", 0),
    ("Left Kick", 1),
    ("Right Punch", 2),
    ("Right Kick", 3),
    ("Left Punch + Left Kick", 4),
    ("Left Punch + Right Punch", 5),
    ("Left Punch + Right Kick", 6),
    ("Left Kick + Right Punch", 7),
    ("Left Kick + Right Kick", 8),
    ("Right Punch + Right Kick", 9),
    ("No Use", 10),
];
const TEKKEN_3_KEY_ACTIONS: &[(&str, i64)] = &[
    ("Left Punch", 0),
    ("Right Punch", 1),
    ("Left Kick", 2),
    ("Right Kick", 3),
    ("Left Punch + Right Punch", 4),
    ("Left Kick + Right Kick", 5),
    ("Left Punch + Left Kick", 6),
    ("Right Punch + Right Kick", 7),
    ("Left Punch + Right Kick", 8),
    ("Left Kick + Right Punch", 9),
    ("Step Up", 10),
    ("Step Down", 11),
    ("No Use", 12),
];
const TEKKEN_2_CHARACTERS: &[&str] = &[
    "Kazuya",
    "Paul",
    "Law",
    "Jack-2",
    "Nina",
    "King",
    "Yoshimitsu",
    "Michelle",
    "Wang",
    "Heihachi",
    "Lee",
    "Prototype Jack",
    "Armor King",
    "Anna",
    "Ganryu",
    "Kuma",
    "Kunimitsu",
    "Devil",
    "Lei",
    "Jun",
    "Bruce",
    "Baek",
    "Roger",
];
const TEKKEN_3_CHARACTERS: &[&str] = &[
    "Paul",
    "Law",
    "Lei",
    "King",
    "Yoshimitsu",
    "Nina",
    "Hwoarang",
    "Xiaoyu",
    "Eddy",
    "Jin",
    "Julia",
    "Kuma",
    "Bryan",
    "Heihachi",
    "Ogre",
    "Mokujin",
    "Gun Jack",
    "Gon",
    "Anna",
    "Doctor B.",
    "True Ogre",
];
/// Costumes the template leaves editable; the other flags are `disabled` upstream.
const TEKKEN_3_COSTUMES: &[usize] = &[1, 7, 8, 9, 16, 18];

struct Layout {
    base: usize,
}

impl Layout {
    fn field(&self, id: &str, label: &str, offset: usize, storage: Storage) -> FieldDefinition {
        catalog_field(id, label, self.base + PAYLOAD + offset, storage)
    }

    fn choice(
        &self,
        id: &str,
        label: &str,
        offset: usize,
        entries: &[(&str, i64)],
    ) -> FieldDefinition {
        let last = entries.iter().map(|entry| entry.1).max().unwrap_or(0);
        self.field(id, label, offset, Storage::U8)
            .min(0)
            .max(last)
            .choices(choices(entries))
    }

    fn flag(&self, id: &str, label: &str, offset: usize, bit: u8) -> FieldDefinition {
        self.field(id, label, offset, Storage::Bit).bit(bit)
    }

    /// Flags laid out bit by bit from `offset`, one per name in `names`.
    fn flags(
        &self,
        prefix: &str,
        title: &str,
        offset: usize,
        names: &[&str],
    ) -> Vec<FieldDefinition> {
        names
            .iter()
            .enumerate()
            .map(|(index, name)| {
                self.flag(
                    &format!("character_{index}.{prefix}"),
                    &format!("{name} {title}"),
                    offset + index / 8,
                    (index % 8) as u8,
                )
            })
            .collect()
    }

    fn key_config(
        &self,
        fields: &mut Vec<FieldDefinition>,
        player: u8,
        first_key: usize,
        actions: &[(&str, i64)],
    ) {
        for (index, button) in [
            "L2", "R2", "L1", "R1", "Triangle", "Circle", "Cross", "Square",
        ]
        .into_iter()
        .enumerate()
        {
            fields.push(self.choice(
                &format!("player_{player}.button_{}", button.to_lowercase()),
                &format!("Player {player} {button}"),
                first_key + index,
                actions,
            ));
        }
    }

    /// Per-character records of four u16 values, eight bytes apart.
    fn usage(&self, fields: &mut Vec<FieldDefinition>, characters: &[&str], offset: usize) {
        for (index, name) in characters.iter().enumerate() {
            for (part, label, shift) in [
                ("arcade_usage", "arcade usage", 0),
                ("vs_wins", "VS wins", 2),
                ("vs_losses", "VS losses", 4),
                ("vs_draws", "VS draws", 6),
            ] {
                fields.push(
                    self.field(
                        &format!("character_{index}.{part}"),
                        &format!("{name} {label}"),
                        offset + index * 8 + shift,
                        Storage::U16Le,
                    )
                    .min(0)
                    .max(65535),
                );
            }
        }
    }

    /// Survivor ranking entries: a character and its win count.
    fn survivors(&self, fields: &mut Vec<FieldDefinition>, characters: &[&str], offset: usize) {
        let entries: Vec<(&str, i64)> = characters
            .iter()
            .enumerate()
            .map(|(index, name)| (*name, index as i64))
            .collect();
        for place in 0..10 {
            fields.push(
                self.field(
                    &format!("survivor_{place}.character"),
                    &format!("Survivor place {} character", place + 1),
                    offset + place * 8,
                    Storage::U16Le,
                )
                .min(0)
                .max(characters.len() as i64 - 1)
                .choices(choices(&entries)),
            );
            fields.push(
                self.field(
                    &format!("survivor_{place}.wins"),
                    &format!("Survivor place {} wins", place + 1),
                    offset + place * 8 + 2,
                    Storage::U16Le,
                )
                .min(0)
                .max(999),
            );
        }
    }
}

fn tekken_2_fields(layout: &Layout) -> Vec<FieldDefinition> {
    let mut fields = layout.flags("unlocked", "unlocked", 1, TEKKEN_2_CHARACTERS);
    for (index, name) in TEKKEN_2_CHARACTERS.iter().enumerate() {
        let (offset, bit) = match index {
            0 => (7, 7),
            1..=7 => (5, index),
            8..=15 => (6, index - 8),
            _ => (7, index - 16),
        };
        fields.push(layout.flag(
            &format!("character_{index}.defeated"),
            &format!("{name} defeated"),
            offset,
            bit as u8,
        ));
    }
    layout.survivors(&mut fields, TEKKEN_2_CHARACTERS, 0xed);
    layout.usage(&mut fields, TEKKEN_2_CHARACTERS, 0x13d);
    fields.extend([
        layout.choice("difficulty", "Difficulty level", 0xf, DIFFICULTIES),
        layout
            .field(
                "fight_count",
                "Fight count (stored value, shown as +1)",
                0x10,
                Storage::U8,
            )
            .min(0)
            .max(3),
        layout.choice("round_time", "Round time", 0x11, ROUND_TIMES),
        layout.choice(
            "character_change_at_continue",
            "Character change at continue",
            0x14,
            OPTION_BOOLEAN,
        ),
        layout.choice("guard_damage", "Guard damage", 0x12, OPTION_BOOLEAN),
        layout.choice(
            "vs_wins_shown_by",
            "VS game wins shown by",
            0x13,
            WIN_INDICATORS,
        ),
        layout.choice("quick_select", "Quick select", 0x16, OPTION_BOOLEAN),
        layout.choice("bgm", "BGM select", 0xe, TEKKEN_2_BGMS),
        layout.choice("speaker_out", "Speaker out", 0xd, SPEAKERS),
        layout.choice("auto_save", "Auto save", 0x18, OPTION_BOOLEAN),
        layout.choice("player_1.preset", "Player 1 key preset", 0x2b, KEY_PRESETS),
        layout.choice("player_2.preset", "Player 2 key preset", 0x2c, KEY_PRESETS),
    ]);
    layout.key_config(&mut fields, 1, 0x1b, TEKKEN_2_KEY_ACTIONS);
    layout.key_config(&mut fields, 2, 0x23, TEKKEN_2_KEY_ACTIONS);
    fields
}

fn tekken_3_fields(layout: &Layout) -> Vec<FieldDefinition> {
    let mut fields = layout.flags("unlocked", "unlocked", 1, TEKKEN_3_CHARACTERS);
    for &index in TEKKEN_3_COSTUMES {
        fields.push(layout.flag(
            &format!("character_{index}.costume_unlocked"),
            &format!("{} costume unlocked", TEKKEN_3_CHARACTERS[index]),
            5 + index / 8,
            (index % 8) as u8,
        ));
    }
    fields.extend(layout.flags(
        "arcade_completed",
        "arcade completed",
        9,
        TEKKEN_3_CHARACTERS,
    ));
    fields.extend([
        layout.flag(
            "tekken_ball_mode_unlocked",
            "Tekken Ball mode unlocked",
            0x37,
            0,
        ),
        layout.flag("theatre_mode_unlocked", "Theatre mode unlocked", 0x38, 0),
        layout.flag("panda_movie_unlocked", "Panda extra movie unlocked", 0xe, 3),
        layout.flag("tiger_movie_unlocked", "Tiger extra movie unlocked", 0xe, 0),
        layout.flag(
            "gun_jack_movie_unlocked",
            "Gun Jack extra movie unlocked",
            0xf,
            0,
        ),
        layout.choice("tekken_force_key", "Tekken Force key", 0x29, TEKKEN_3_KEYS),
        layout
            .field(
                "tekken_force_hi_score",
                "Tekken Force hi-score",
                0x25,
                Storage::U32Le,
            )
            .min(0)
            .max(99_999_999),
    ]);
    layout.survivors(&mut fields, TEKKEN_3_CHARACTERS, 0xf9);
    layout.usage(&mut fields, TEKKEN_3_CHARACTERS, 0x149);
    fields.extend([
        layout.choice("difficulty", "Difficulty level", 0x17, DIFFICULTIES),
        layout
            .field(
                "fight_count",
                "Fight count (stored value, shown as +1)",
                0x18,
                Storage::U8,
            )
            .min(0)
            .max(4),
        layout.choice("round_time", "Round time", 0x19, ROUND_TIMES),
        layout.choice(
            "character_change_at_continue",
            "Character change at continue",
            0x1b,
            OPTION_BOOLEAN,
        ),
        layout.choice("guard_damage", "Guard damage", 0x1a, OPTION_BOOLEAN),
        layout.choice(
            "select_cursor_hold",
            "Select cursor hold",
            0x2a,
            OPTION_BOOLEAN,
        ),
        layout.choice("quick_select", "Quick select", 0x21, OPTION_BOOLEAN),
        layout.choice("bgm", "BGM select", 0x16, TEKKEN_3_BGMS),
        layout.choice("speaker_out", "Speaker out", 0x15, SPEAKERS),
        layout.choice("auto_save", "Auto save", 0x22, OPTION_BOOLEAN),
        layout.choice(
            "player_1.vibration",
            "Player 1 vibration",
            0x1d,
            OPTION_BOOLEAN,
        ),
        layout.choice(
            "player_2.vibration",
            "Player 2 vibration",
            0x1e,
            OPTION_BOOLEAN,
        ),
        layout
            .field(
                "display_position_x",
                "Display position X",
                0x35,
                Storage::I8,
            )
            .min(-8)
            .max(12),
        layout
            .field(
                "display_position_y",
                "Display position Y",
                0x36,
                Storage::I8,
            )
            .min(4)
            .max(44),
    ]);
    layout.key_config(&mut fields, 1, 0x39, TEKKEN_3_KEY_ACTIONS);
    layout.key_config(&mut fields, 2, 0x41, TEKKEN_3_KEY_ACTIONS);
    fields
}

struct Edition {
    id: &'static str,
    title: &'static str,
    region: &'static str,
    product: &'static str,
}

fn definition(edition: &Edition, block: usize) -> GameDefinition {
    let Edition {
        id,
        title,
        region,
        product,
    } = *edition;
    let base = block * BLOCK_SIZE;
    let mut game = playstation_card::definition(id, title, region, product, block, 1, Vec::new());
    game.runtime.codec = Some(runtime::ByteCodec {
        region: base + PAYLOAD..base + PAYLOAD + PAYLOAD_SIZE,
        decode: deobfuscate,
        encode: obfuscate,
    });
    trace!(id, region, block, "built obfuscated Tekken card definition");
    playstation_card::integrity(
        &mut game,
        base,
        &playstation_card::Integrity {
            code: "tekken_checksum",
            message: "selected Tekken block checksum is invalid",
            storage: Storage::U8,
            offsets: &[PAYLOAD],
            span: PAYLOAD + PAYLOAD_SIZE,
        },
        |_| true,
        |block| checksum(&block[PAYLOAD..]),
    );
    game
}

/// The releases of one title share one field list in each block.
struct Title {
    id: &'static str,
    name: &'static str,
    releases: [(&'static str, &'static str); 3],
    fields: fn(&Layout) -> Vec<FieldDefinition>,
}

const TITLES: [Title; 2] = [
    Title {
        id: "tekken-2",
        name: "Tekken 2",
        releases: [
            ("europe", "SCES-00255"),
            ("usa", "SLUS-00213"),
            ("japan", "SLPS-00300"),
        ],
        fields: tekken_2_fields,
    },
    Title {
        id: "tekken-3",
        name: "Tekken 3",
        releases: [
            ("europe-australia", "SCES-01237"),
            ("usa", "SLUS-00402"),
            ("japan", "SLPS-01300"),
        ],
        fields: tekken_3_fields,
    },
];

fn title_block(title: &Title, block: usize) -> Vec<SchemaSaveHandler> {
    let layout = Layout {
        base: block * BLOCK_SIZE,
    };
    let games = title
        .releases
        .iter()
        .map(|&(region, product)| {
            let edition = Edition {
                id: title.id,
                title: title.name,
                region,
                product,
            };
            definition(&edition, block)
        })
        .collect();
    // The directory product code and checksum identify the game, so a card is recognized unselected.
    build_shared_fields(games, BTreeMap::new(), false, &|_| (title.fields)(&layout))
}

pub(crate) fn schemas() -> Vec<SchemaSaveHandler> {
    (1..=playstation_card::BLOCKS)
        .flat_map(|block| {
            TITLES
                .iter()
                .flat_map(move |title| title_block(title, block))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    const BLOCK: usize = 3;
    const BASE: usize = BLOCK * BLOCK_SIZE;

    fn handler(id: &str) -> SchemaSaveHandler {
        schemas()
            .into_iter()
            .find(|handler| handler.definitions()[0].identity.id == id)
            .unwrap()
    }

    /// Obfuscates independently of `obfuscate`: each byte adds five times the previous stored byte plus one.
    fn stored(plain: &[u8]) -> Vec<u8> {
        let mut out = plain.to_vec();
        for index in 1..out.len() {
            out[index] = plain[index]
                .wrapping_add(out[index - 1].wrapping_mul(5))
                .wrapping_add(1);
        }
        out
    }

    fn plain_payload() -> Vec<u8> {
        let mut plain: Vec<u8> = (0..PAYLOAD_SIZE)
            .map(|index| (index * 7 + 3) as u8)
            .collect();
        plain[0] = checksum(&plain) as u8;
        plain
    }

    fn card(product: &str, plain: &[u8]) -> Vec<u8> {
        let mut bytes = playstation_card::fixture(product, BLOCK);
        bytes[BASE + PAYLOAD..BASE + PAYLOAD + PAYLOAD_SIZE].copy_from_slice(&stored(plain));
        bytes
    }

    fn plain_of(card: &[u8]) -> Vec<u8> {
        let mut payload = card[BASE + PAYLOAD..BASE + PAYLOAD + PAYLOAD_SIZE].to_vec();
        deobfuscate(&mut payload);
        payload
    }

    const CASES: [(&str, &str); 6] = [
        ("tekken-2-europe-block-3", "SCES-00255"),
        ("tekken-2-usa-block-3", "SLUS-00213"),
        ("tekken-2-japan-block-3", "SLPS-00300"),
        ("tekken-3-europe-australia-block-3", "SCES-01237"),
        ("tekken-3-usa-block-3", "SLUS-00402"),
        ("tekken-3-japan-block-3", "SLPS-01300"),
    ];

    fn run(id: &str, bytes: &[u8], edits: &[SaveEdit]) -> rom_weaver_core::Result<Vec<u8>> {
        playstation_card::apply(schemas, id, bytes, edits)
    }

    #[test]
    fn obfuscation_matches_a_hand_computed_vector() {
        let mut data = [1, 0, 0, 7];
        obfuscate(&mut data);
        assert_eq!(data, [1, 6, 31, 163]);
        deobfuscate(&mut data);
        assert_eq!(data, [1, 0, 0, 7]);
        assert_eq!(checksum(&[0, 1, 2, 3]), 250);
    }

    #[test]
    fn edits_round_trip_repair_the_checksum_and_preserve_other_bytes() {
        // (field, value, decoded payload offset, width)
        let edits = [
            ("tekken-2", "difficulty", 2, 0xf, 1),
            ("tekken-2", "character_22.unlocked", 1, 0x3, 1),
            ("tekken-2", "character_0.defeated", 1, 0x7, 1),
            ("tekken-2", "survivor_9.wins", 999, 0xef + 72, 2),
            ("tekken-2", "player_2.button_square", 10, 0x2a, 1),
            ("tekken-3", "tekken_force_hi_score", 99_999_999, 0x25, 4),
            ("tekken-3", "character_16.costume_unlocked", 1, 0x7, 1),
            ("tekken-3", "display_position_x", 12, 0x35, 1),
            ("tekken-3", "character_20.arcade_completed", 1, 0xb, 1),
            (
                "tekken-3",
                "character_20.vs_draws",
                4321,
                0x149 + 160 + 6,
                2,
            ),
        ];
        for (game, field, value, offset, width) in edits {
            let (id, product) = CASES
                .iter()
                .find(|(id, _)| id.starts_with(game) && id.contains("usa"))
                .unwrap();
            let plain = plain_payload();
            let input = card(product, &plain);
            let is_flag = field.ends_with("unlocked")
                || field.ends_with("defeated")
                || field.ends_with("completed");
            let edit = if is_flag {
                playstation_card::flag(field, value != 0)
            } else if let Some(name) = match field {
                "difficulty" => Some("Hard"),
                "player_2.button_square" => Some("No Use"),
                _ => None,
            } {
                SaveEdit {
                    field: field.into(),
                    value: SaveValue::Enum(name.into()),
                }
            } else if field.starts_with("display_position") {
                SaveEdit {
                    field: field.into(),
                    value: SaveValue::I32(value as i32),
                }
            } else {
                playstation_card::edit(field, value)
            };
            let output = run(id, &input, std::slice::from_ref(&edit)).expect(field);
            let mut expected = plain.clone();
            let bytes = value.to_le_bytes();
            if is_flag {
                let bit = match (field, game) {
                    ("character_22.unlocked", _) => 6,
                    ("character_0.defeated", _) => 7,
                    ("character_16.costume_unlocked", _) => 0,
                    _ => 4,
                };
                expected[offset] = (expected[offset] & !(1 << bit)) | ((value as u8) << bit);
            } else {
                expected[offset..offset + width].copy_from_slice(&bytes[..width]);
            }
            expected[0] = checksum(&expected) as u8;
            assert_eq!(plain_of(&output), expected, "{field}");
            assert_eq!(
                &output[..BASE + PAYLOAD],
                &input[..BASE + PAYLOAD],
                "{field}"
            );
            assert_eq!(
                output[BASE + PAYLOAD + PAYLOAD_SIZE..],
                input[BASE + PAYLOAD + PAYLOAD_SIZE..],
                "{field}"
            );
            assert_eq!(run(id, &output, &[edit]).unwrap(), output, "{field}");
        }
    }

    #[test]
    fn survivor_places_sit_eight_bytes_apart_and_take_only_listed_characters() {
        // (id, product, upstream last character, upstream character count, upstream survivor base)
        for (id, product, last, characters, base) in [
            ("tekken-2-usa-block-3", "SLUS-00213", "Roger", 23, 0xed),
            ("tekken-3-usa-block-3", "SLUS-00402", "True Ogre", 21, 0xf9),
        ] {
            let plain = plain_payload();
            let input = card(product, &plain);
            let edit = SaveEdit {
                field: "survivor_6.character".into(),
                value: SaveValue::Enum(last.into()),
            };
            let output = run(id, &input, &[edit]).expect(id);
            let mut expected = plain.clone();
            expected[base + 48..base + 50].copy_from_slice(&(characters as u16 - 1).to_le_bytes());
            expected[0] = checksum(&expected) as u8;
            assert_eq!(plain_of(&output), expected, "{id}");
            let handler = handler(id);
            let identity = handler.definitions()[0].identity.clone();
            let document = handler
                .parse(
                    &SaveDetectionInput {
                        bytes: input,
                        selected_game: Some(id.into()),
                        rom_sha1: None,
                    },
                    &identity,
                )
                .unwrap();
            let field = document
                .fields
                .iter()
                .find(|field| field.id == "survivor_6.character")
                .unwrap();
            assert_eq!(field.constraints.max, Some(characters - 1), "{id}");
        }
    }

    #[test]
    fn tekken_3_display_position_x_takes_negative_values() {
        let id = "tekken-3-usa-block-3";
        let plain = plain_payload();
        let input = card("SLUS-00402", &plain);
        for value in [-8, 0] {
            let edit = SaveEdit {
                field: "display_position_x".into(),
                value: SaveValue::I32(value),
            };
            let output = run(id, &input, &[edit]).expect("in range");
            let mut expected = plain.clone();
            expected[0x35] = value as i8 as u8;
            expected[0] = checksum(&expected) as u8;
            assert_eq!(plain_of(&output), expected, "{value}");
        }
    }

    #[test]
    fn noops_are_byte_identical_and_bad_input_is_rejected() {
        for (id, product) in CASES {
            let input = card(product, &plain_payload());
            assert_eq!(run(id, &input, &[]).unwrap(), input, "{id}");
            let handler = handler(id);
            let identity = handler.definitions()[0].identity.clone();
            let detect = |bytes: Vec<u8>| {
                handler.parse(
                    &SaveDetectionInput {
                        bytes,
                        selected_game: Some(id.into()),
                        rom_sha1: None,
                    },
                    &identity,
                )
            };
            assert!(detect(input.clone()).is_ok(), "{id}");
            let mut bad = plain_payload();
            bad[0] ^= 1;
            assert!(detect(card(product, &bad)).is_err(), "{id} checksum");
            assert!(detect(input[..0x1000].to_vec()).is_err(), "{id} size");
            assert!(detect(vec![0xa5; 0x20000]).is_err(), "{id} garbage");
            assert!(detect(vec![0; 0x20000]).is_err(), "{id} zeros");
            assert!(
                detect(playstation_card::fixture(product, BLOCK)).is_err(),
                "{id} plain"
            );
        }
    }
}
