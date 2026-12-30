use super::ps2_slots::{checksum_store, slot_field, slot_group};
use super::*;

// Section checksums and the value offsets follow Slim's Editor (GPL-3.0, facts only).
// https://github.com/RatchetModding/slimseditor/blob/e4cd47d2bb65566dca66799669f2672fd7a5f395/slimscbindings.c
// https://github.com/RatchetModding/slimseditor/tree/e4cd47d2bb65566dca66799669f2672fd7a5f395/slimseditor/game
// A slot file starts with its global and level section sizes, headers included.
// Each section has a u32 length, a u32 checksum, and tagged blocks. Each block has a u32 type and
// length.
// Ammunition and experience are arrays indexed by the item's number.
// Going Commando weapons that do not level up use the limits on which Slim's Editor and
// https://ratchet-galaxy.com/en/games/ps2/ratchet-and-clank-going-commando/inventory/weapons agree.
// The others accept up to MAX_AMMO, because the sources do not agree on an upgraded limit.
const FIRST_SECTION: usize = 8;
const SECTION_HEADER: usize = 8;
const GLOBAL_DATA: usize = FIRST_SECTION + SECTION_HEADER;
/// The block that holds the current planet. It is -1 in an unused slot.
const PLANET: usize = GLOBAL_DATA;
const UNUSED: u32 = u32::MAX;

/// A tagged block of the global section.
struct Block {
    kind: u32,
    header: usize,
    length: usize,
}

impl Block {
    const fn data(&self) -> usize {
        self.header + 8
    }
    fn present(&self, save: &[u8]) -> bool {
        layout::read_u32(save, self.header) == self.kind
            && layout::read_u32(save, self.header + 4) as usize == self.length
    }
}

/// Numbers with one shared limit in one block.
struct Array {
    block: Block,
    prefix: &'static str,
    suffix: &'static str,
    /// ID, label, index in the block, and limit.
    items: &'static [(&'static str, &'static str, usize, i64)],
}

struct Game {
    id: &'static str,
    title: &'static str,
    slots: usize,
    file_size: usize,
    global_size: usize,
    level_size: usize,
    arrays: &'static [Array],
    summary: &'static str,
}

const MAX_BOLTS: i64 = 99_999_999;
const MAX_AMMO: i64 = 999;
const MAX_EXPERIENCE: i64 = 9_999_999;

const RATCHET_AND_CLANK: Game = Game {
    id: "ratchet-and-clank-ps2",
    title: "Ratchet & Clank",
    slots: 5,
    file_size: 59912,
    global_size: 0x1530,
    level_size: 0xaa4,
    arrays: &[
        Array {
            block: Block {
                kind: 1,
                header: 0x1c,
                length: 4,
            },
            prefix: "",
            suffix: "",
            items: &[("bolts", "Bolts", 0, MAX_BOLTS)],
        },
        Array {
            block: Block {
                kind: 9,
                header: 0x114,
                length: 0x94,
            },
            prefix: "ammo_",
            suffix: " ammo",
            items: &[
                ("bomb_glove", "Bomb Glove", 10, 40),
                ("devastator", "Devastator", 11, 20),
                ("visibomb", "Visibomb Gun", 13, 20),
                ("blaster", "Blaster", 15, 200),
                ("pyrocitor", "Pyrocitor", 16, 240),
                ("mine_glove", "Mine Glove", 17, 50),
                ("tesla_claw", "Tesla Claw", 19, 240),
                ("glove_of_doom", "Glove of Doom", 20, 10),
                ("ryno", "R.Y.N.O.", 23, 50),
                ("drone_device", "Drone Device", 24, 10),
                ("decoy_glove", "Decoy Glove", 25, 20),
            ],
        },
    ],
    summary: "bolts and ammunition",
};

const GOING_COMMANDO: Game = Game {
    id: "ratchet-and-clank-going-commando-ps2",
    title: "Ratchet & Clank: Going Commando",
    slots: 4,
    file_size: 99264,
    global_size: 0x1cf8,
    level_size: 0xcd0,
    arrays: &[
        Array {
            block: Block {
                kind: 39,
                header: 0x1c,
                length: 0x40,
            },
            prefix: "",
            suffix: "",
            items: &[
                ("bolts", "Bolts", 0, MAX_BOLTS),
                ("raritanium", "Raritanium", 1, 999_999),
            ],
        },
        Array {
            block: Block {
                kind: 9,
                header: 0x1a0,
                length: 0xe0,
            },
            prefix: "ammo_",
            suffix: " ammo",
            items: &[
                ("clank_zapper", "Clank Zapper", 9, 30),
                ("bomb_glove", "Bomb Glove", 12, 40),
                ("visibomb", "Visibomb Gun", 14, 20),
                ("decoy_glove", "Decoy Glove", 17, 20),
                ("tesla_claw", "Tesla Claw", 18, 300),
                ("chopper", "Chopper", 22, MAX_AMMO),
                ("pulse_rifle", "Pulse Rifle", 23, MAX_AMMO),
                ("seeker_gun", "Seeker Gun", 24, MAX_AMMO),
                ("hoverbomb_gun", "Hoverbomb Gun", 25, MAX_AMMO),
                ("blitz_gun", "Blitz Gun", 26, MAX_AMMO),
                ("minirocket_tube", "Minirocket Tube", 27, MAX_AMMO),
                ("plasma_coil", "Plasma Coil", 28, MAX_AMMO),
                ("lava_gun", "Lava Gun", 29, MAX_AMMO),
                ("lancer", "Lancer", 30, MAX_AMMO),
                ("synthenoid", "Synthenoid", 31, MAX_AMMO),
                ("spiderbot_glove", "Spiderbot Glove", 32, MAX_AMMO),
                ("bouncer", "Bouncer", 37, MAX_AMMO),
                ("miniturret_glove", "Miniturret Glove", 41, MAX_AMMO),
                ("zodiac", "Zodiac", 43, 4),
                ("ryno_ii", "RYNO II", 44, 100),
                ("shield_charger", "Shield Charger", 45, MAX_AMMO),
            ],
        },
    ],
    summary: "bolts, raritanium, and ammunition",
};

const UP_YOUR_ARSENAL: Game = Game {
    id: "ratchet-and-clank-up-your-arsenal-ps2",
    title: "Ratchet & Clank: Up Your Arsenal",
    slots: 4,
    file_size: 134_992,
    global_size: 0x3788,
    level_size: 0xcc0,
    arrays: &[
        Array {
            block: Block {
                kind: 39,
                header: 0x1c,
                length: 0x80,
            },
            prefix: "",
            suffix: "",
            items: &[("bolts", "Bolts", 0, MAX_BOLTS)],
        },
        Array {
            block: Block {
                kind: 40,
                header: 0x5e8,
                length: 0x270,
            },
            prefix: "experience_",
            suffix: " experience",
            items: &[
                ("shock_blaster", "Shock Blaster", 39, MAX_EXPERIENCE),
                ("n60_storm", "N60 Storm", 47, MAX_EXPERIENCE),
                ("infector", "Infector", 55, MAX_EXPERIENCE),
                ("annihilator", "Annihilator", 63, MAX_EXPERIENCE),
                ("spitting_hydra", "Spitting Hydra", 71, MAX_EXPERIENCE),
                ("disc_blade_gun", "Disc Blade Gun", 79, MAX_EXPERIENCE),
                ("agents_of_doom", "Agents of Doom", 87, MAX_EXPERIENCE),
                ("rift_inducer", "Rift Inducer", 95, MAX_EXPERIENCE),
                ("holoshield", "Holoshield", 103, MAX_EXPERIENCE),
                ("flux_rifle", "Flux Rifle", 111, MAX_EXPERIENCE),
                ("nitro_launcher", "Nitro Launcher", 119, MAX_EXPERIENCE),
                ("plasma_whip", "Plasma Whip", 127, MAX_EXPERIENCE),
                ("quack_o_ray", "Quack-O-Ray", 135, MAX_EXPERIENCE),
                ("ry3no", "R3YNO", 151, MAX_EXPERIENCE),
            ],
        },
    ],
    summary: "bolts and weapon experience",
};

/// The section checksum, a CRC-16 with polynomial 0x1f45 and start value 0x8320.
fn checksum(data: &[u8]) -> u32 {
    let crc = data.iter().fold(0x8320u16, |crc, byte| {
        (0..8).fold(crc ^ (u16::from(*byte) << 8), |crc, _| {
            let shifted = crc << 1;
            if crc & 0x8000 == 0 {
                shifted
            } else {
                shifted ^ 0x1f45
            }
        })
    });
    u32::from(crc)
}

/// Whether `slot` is a used slot file whose global section passes its checksum.
fn slot_valid(file: &[u8], game: &Game) -> bool {
    let length = game.global_size - SECTION_HEADER;
    let sizes_match = layout::read_u32(file, 0) as usize == game.global_size
        && layout::read_u32(file, 4) as usize == game.level_size
        && layout::read_u32(file, FIRST_SECTION) as usize == length;
    sizes_match
        && game.arrays.iter().all(|array| array.block.present(file))
        && layout::read_u32(file, PLANET + 8) != UNUSED
        && layout::read_u32(file, FIRST_SECTION + 4)
            == checksum(&file[GLOBAL_DATA..GLOBAL_DATA + length])
}

fn add_slot(definition: &mut GameDefinition, game: &'static Game, slot: usize) {
    let start = slot * game.file_size;
    for array in game.arrays {
        for (id, label, index, max) in array.items {
            let offset = start + array.block.data() + index * 4;
            let field = catalog_field(
                &format!("{}{id}", array.prefix),
                &format!("{label}{}", array.suffix),
                offset,
                Storage::U32Le,
            )
            .min(0)
            .max(*max);
            definition.fields.push(slot_field(slot, field));
        }
    }
    let data = start + GLOBAL_DATA..start + FIRST_SECTION + game.global_size;
    definition.runtime.after_edit.push(checksum_store(
        data.clone(),
        start + FIRST_SECTION + 4,
        move |bytes| checksum(&bytes[data.clone()]),
    ));
}

fn group(game: &'static Game, slot: usize) -> layout::Group {
    let size = game.file_size;
    let start = slot * size;
    let candidate = layout::Candidate {
        spans: vec![layout::Span {
            logical_offset: start,
            physical_offset: start,
            length: size,
        }],
        predicates: vec![rules::Condition::new(move |bytes| {
            Ok(slot_valid(&bytes[start..start + size], game))
        })],
        ..Default::default()
    };
    layout::Group {
        selection: layout::Selection::FirstValid,
        ..slot_group(slot, size, vec![candidate])
    }
}

fn definition(game: &'static Game) -> GameDefinition {
    let size = game.file_size;
    let used = rules::Check::new(
        "ratchet_and_clank_slot",
        "the memory card has no used save slot of this game with a valid checksum",
        move |bytes| {
            (0..game.slots)
                .any(|slot| layout::read_u32(bytes, slot * size) as usize == game.global_size)
        },
    );
    let mut runtime = recognized_runtime(used);
    runtime.verifies_checksums = true;
    runtime.layout = Some(layout::Layout {
        groups: (0..game.slots).map(|slot| group(game, slot)).collect(),
    });
    let mut definition = GameDefinition {
        runtime,
        description: format!(
            "Edits {} in each used slot of a PlayStation 2 save (memory card, .psu, or .psv). \
             Rewrites the edited slot's checksum. Requires a game-made save.",
            game.summary
        ),
        ..GameDefinition::new(
            game.id.into(),
            format!("{} (PlayStation 2)", game.title),
            "playstation-2".into(),
            game.slots * size,
        )
    };
    for slot in 0..game.slots {
        add_slot(&mut definition, game, slot);
    }
    definition
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(
        [&RATCHET_AND_CLANK, &GOING_COMMANDO, &UP_YOUR_ARSENAL]
            .map(definition)
            .into(),
        BTreeMap::new(),
        false,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Profile index, slot count, file size, header sizes, and the blocks as
    /// `(type, header offset, length)`.
    type Shape = (usize, usize, usize, [u32; 2], [(u32, usize, u32); 2]);
    const SHAPES: [Shape; 3] = [
        (
            0,
            5,
            59912,
            [0x1530, 0xaa4],
            [(1, 0x1c, 4), (9, 0x114, 0x94)],
        ),
        (
            1,
            4,
            99264,
            [0x1cf8, 0xcd0],
            [(39, 0x1c, 0x40), (9, 0x1a0, 0xe0)],
        ),
        (
            2,
            4,
            134_992,
            [0x3788, 0xcc0],
            [(39, 0x1c, 0x80), (40, 0x5e8, 0x270)],
        ),
    ];

    /// Profile index and its `(field, file offset, limit)` values.
    type Case = (usize, &'static [(&'static str, usize, u32)]);

    fn put(bytes: &mut [u8], offset: usize, value: u32) {
        bytes[offset..offset + 4].copy_from_slice(&value.to_le_bytes());
    }

    fn crc(data: &[u8]) -> u32 {
        let mut crc = 0x8320u32;
        for byte in data {
            crc ^= u32::from(*byte) << 8;
            for _ in 0..8 {
                crc <<= 1;
                if crc & 0x1_0000 != 0 {
                    crc ^= 0x1_1f45;
                }
            }
        }
        crc
    }

    fn seal(file: &mut [u8]) {
        let length = u32::from_le_bytes(file[8..12].try_into().unwrap()) as usize;
        let value = crc(&file[0x10..0x10 + length]);
        put(file, 0xc, value);
    }

    /// Every slot file, with the first two slots in use.
    fn save(shape: &Shape) -> Vec<u8> {
        let (_, slots, size, header, blocks) = *shape;
        let mut bytes = vec![0; slots * size];
        for (slot, file) in bytes.chunks_exact_mut(size).enumerate() {
            put(file, 0, header[0]);
            put(file, 4, header[1]);
            put(file, 8, header[0] - 8);
            put(file, 0x18, if slot < 2 { 3 } else { u32::MAX });
            for (kind, at, length) in blocks {
                put(file, at, kind);
                put(file, at + 4, length);
            }
            seal(file);
        }
        bytes
    }

    fn run(index: usize, bytes: &[u8], edits: &[(&str, u32)]) -> Result<Vec<u8>> {
        let edits: Vec<_> = edits
            .iter()
            .map(|(field, value)| (*field, SaveValue::U32(*value)))
            .collect();
        let input = SaveDetectionInput {
            bytes: bytes.to_vec(),
            selected_game: None,
            rom_sha1: None,
        };
        test_run(schemas, index, &input, &edits)
    }

    #[test]
    fn every_game_writes_its_value_offsets_and_only_the_edited_slot_checksum() {
        let cases: [Case; 3] = [
            (
                0,
                &[
                    ("bolts", 0x24, 99_999_999),
                    ("ammo_bomb_glove", 0x144, 40),
                    ("ammo_decoy_glove", 0x180, 20),
                ],
            ),
            (
                1,
                &[
                    ("bolts", 0x24, 99_999_999),
                    ("raritanium", 0x28, 999_999),
                    ("ammo_clank_zapper", 0x1cc, 30),
                    ("ammo_tesla_claw", 0x1f0, 300),
                    ("ammo_zodiac", 0x254, 4),
                    ("ammo_shield_charger", 0x25c, 999),
                    ("ammo_ryno_ii", 0x258, 100),
                ],
            ),
            (
                2,
                &[
                    ("bolts", 0x24, 99_999_999),
                    ("experience_shock_blaster", 0x68c, 9_999_999),
                    ("experience_ry3no", 0x84c, 9_999_999),
                ],
            ),
        ];
        for (game, fields) in cases {
            let shape = &SHAPES[game];
            let bytes = save(shape);
            let size = shape.2;
            for &(field, offset, value) in fields {
                for slot in 0..2 {
                    let id = format!("slot_{}.{field}", slot + 1);
                    let output = run(shape.0, &bytes, &[(id.as_str(), value)]).unwrap();
                    let mut expected = bytes.clone();
                    let file = &mut expected[slot * size..(slot + 1) * size];
                    put(file, offset, value);
                    seal(file);
                    assert_eq!(output, expected, "{game} {id}");
                    assert!(run(shape.0, &bytes, &[(id.as_str(), value + 1)]).is_err());
                }
            }
        }
    }

    // An earlier editor or a cheat can leave a count above its limit.
    #[test]
    fn an_unedited_count_above_its_limit_is_kept() {
        let shape = &SHAPES[1];
        let mut bytes = save(shape);
        put(&mut bytes, 0x254, 999);
        seal(&mut bytes[..shape.2]);
        let output = run(shape.0, &bytes, &[("slot_1.bolts", 7)]).unwrap();
        assert_eq!(output[0x254..0x258], 999u32.to_le_bytes());
    }

    #[test]
    fn unused_and_damaged_slots_are_left_alone() {
        let shape = &SHAPES[0];
        let mut bytes = save(shape);
        assert!(run(0, &bytes, &[("slot_3.bolts", 1)]).is_err());
        bytes[shape.2 + 0x24] ^= 1;
        assert!(run(0, &bytes, &[("slot_2.bolts", 1)]).is_err());
        let output = run(0, &bytes, &[("slot_1.bolts", 7)]).unwrap();
        assert_eq!(output[shape.2..], bytes[shape.2..]);
        bytes[0x24] ^= 1;
        assert!(run(0, &bytes, &[("slot_1.bolts", 7)]).is_err());
    }

    #[test]
    fn blank_and_foreign_bytes_are_refused() {
        for shape in &SHAPES {
            for fill in [0, 0xff, 0xa5] {
                let bytes = vec![fill; shape.1 * shape.2];
                assert!(run(shape.0, &bytes, &[("slot_1.bolts", 1)]).is_err());
            }
        }
    }
}
