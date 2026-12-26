use super::super::rules::{Check, Condition, ReadValue, Scalar, Store};
use super::*;
use tracing::{debug, trace};

// Slot layout, checksum, linked writes, and item tables MUST follow the pinned MIT source.
// https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/legend-of-zelda-the-majora-s-mask/saveEditor
// Only the Nintendo 64 Europe and USA FlashRAM layout is exposed. Left out: the Japanese release (three slots,
// no owl save, different offsets), name, trading items, C-buttons, and event flags.
const FLASH_SIZE: usize = 0x20000;
const SLOT_SIZE: usize = 0x4000;
const SAVE_SIZE: usize = 0x2000;
const LOGICAL_SIZE: usize = 0x1000;
const SLOTS: usize = 2;
const CHECKSUM_OFFSET: usize = 0x100a;
const OWL_FLAG: usize = 0x23;
const SIGNATURE_OFFSET: usize = 0x24;
const SIGNATURE: &[u8; 6] = b"ZELDA3";
const OWL_BASES: [usize; SLOTS] = [0x8000, 0x10000];

const WALLET_MAX: [i64; 3] = [99, 200, 500];
const ARROWS_MAX: [i64; 4] = [0, 30, 40, 50];
const BOMBS_MAX: [i64; 4] = [0, 20, 30, 40];
const MAGIC_MAX: [i64; 3] = [0, 48, 96];
// A new game starts with 48 magic while the magic level is still 0.
const NEW_GAME_MAGIC: i64 = 48;

const ITEMS: [(usize, &str); 15] = [
    (0x70, "Ocarina of Time"),
    (0x71, "Hero's Bow"),
    (0x72, "Fire Arrow"),
    (0x73, "Ice Arrow"),
    (0x74, "Light Arrow"),
    (0x76, "Bomb"),
    (0x77, "Bombchu"),
    (0x78, "Deku Stick"),
    (0x79, "Deku Nut"),
    (0x7a, "Magic Beans"),
    (0x7c, "Powder Keg"),
    (0x7d, "Pictograph Box"),
    (0x7e, "Lens of Truth"),
    (0x7f, "Hookshot"),
    (0x80, "Great Fairy's Sword"),
];
// The stored value of an owned item is its slot number relative to 0x70, except masks.
const ITEM_BASE: usize = 0x70;

const MASKS: [(usize, &str, i64); 24] = [
    (0x88, "Postman's Hat", 0x3e),
    (0x89, "All-Night Mask", 0x38),
    (0x8a, "Blast Mask", 0x47),
    (0x8b, "Stone Mask", 0x45),
    (0x8c, "Great Fairy's Mask", 0x40),
    (0x8d, "Deku Mask", 0x32),
    (0x8e, "Keaton Mask", 0x3a),
    (0x8f, "Bremen Mask", 0x46),
    (0x90, "Bunny Hood", 0x39),
    (0x91, "Don Gero's Mask", 0x42),
    (0x92, "Mask of Scents", 0x48),
    (0x93, "Goron Mask", 0x33),
    (0x94, "Romani's Mask", 0x3c),
    (0x95, "Circus Leader's Mask", 0x3d),
    (0x96, "Kafei's Mask", 0x37),
    (0x97, "Couple's Mask", 0x3f),
    (0x98, "Mask of Truth", 0x36),
    (0x99, "Zora Mask", 0x34),
    (0x9a, "Kamaro's Mask", 0x43),
    (0x9b, "Gibdo Mask", 0x41),
    (0x9c, "Garo's Mask", 0x3b),
    (0x9d, "Captain's Hat", 0x44),
    (0x9e, "Giant's Mask", 0x49),
    (0x9f, "Fierce Deity's Mask", 0x35),
];

const BOTTLES: [(&str, i64); 21] = [
    ("none", 0xff),
    ("empty_bottle", 0x12),
    ("red_potion", 0x13),
    ("green_potion", 0x14),
    ("blue_potion", 0x15),
    ("fairy", 0x16),
    ("deku_princess", 0x17),
    ("milk", 0x18),
    ("milk_half", 0x19),
    ("fish", 0x1a),
    ("bug", 0x1b),
    ("blue_fire", 0x1c),
    ("poe", 0x1d),
    ("big_poe", 0x1e),
    ("spring_water", 0x1f),
    ("hot_spring_water", 0x20),
    ("zora_egg", 0x21),
    ("gold_dust", 0x22),
    ("magical_mushroom", 0x23),
    ("sea_horse", 0x24),
    ("chateau_romani", 0x25),
];

const FLAGS: [(&str, usize, u8); 22] = [
    ("owl.great_bay_coast", 0x47, 0),
    ("owl.zora_cape", 0x47, 1),
    ("owl.snowhead", 0x47, 2),
    ("owl.mountain_village", 0x47, 3),
    ("owl.clock_town", 0x47, 4),
    ("owl.milk_road", 0x47, 5),
    ("owl.woodfall", 0x47, 6),
    ("owl.southern_swamp", 0x47, 7),
    ("owl.ikana_canyon", 0x46, 0),
    ("owl.stone_tower", 0x46, 1),
    ("remains.odolwa", 0xbf, 0),
    ("remains.goht", 0xbf, 1),
    ("remains.gyorg", 0xbf, 2),
    ("remains.twinmold", 0xbf, 3),
    ("song.time", 0xbe, 4),
    ("song.healing", 0xbe, 5),
    ("song.epona", 0xbe, 6),
    ("song.soaring", 0xbe, 7),
    ("song.storms", 0xbd, 0),
    ("song.awakening", 0xbf, 6),
    ("song.goron_lullaby", 0xbf, 7),
    ("bombers_notebook", 0xbd, 2),
];
// Songs whose flags the template lists after the first group above.
const MORE_SONGS: [(&str, usize, u8); 4] = [
    ("song.lullaby_intro", 0xbc, 0),
    ("song.new_wave_bossa_nova", 0xbe, 0),
    ("song.elegy_of_emptiness", 0xbe, 1),
    ("song.oath_to_order", 0xbe, 2),
];

fn named_choices(entries: &[(&str, i64)]) -> Vec<FieldChoice> {
    entries
        .iter()
        .map(|(name, value)| FieldChoice {
            name: id_part(name),
            value: *value,
        })
        .collect()
}

fn u8_scalar(offset: usize, mask: Option<u32>) -> Scalar {
    Scalar {
        offset,
        storage: Storage::U8,
        mask,
    }
}

fn store(destination: Scalar, value: impl Fn(&[u8]) -> i64 + Send + Sync + 'static) -> Store {
    Store::new(destination, move |bytes| Ok(value(bytes)))
}

fn word(bytes: &[u8], offset: usize) -> i64 {
    i64::from(u16::from_be_bytes([bytes[offset], bytes[offset + 1]]))
}

fn upgrade(bytes: &[u8], offset: usize, mask: u8) -> usize {
    usize::from((bytes[offset] & mask) >> mask.trailing_zeros())
}

fn max_of(table: &[i64], index: usize) -> Result<i64> {
    table
        .get(index)
        .copied()
        .ok_or_else(|| invalid("a Majora's Mask upgrade level is outside the known range"))
}

// The double-defense health border mirrors the heart count only while double defense is owned.
fn health_border() -> Store {
    store(u8_scalar(0xd3, None), |bytes| {
        if bytes[0x42] == 1 {
            word(bytes, 0x34) / 16
        } else {
            0
        }
    })
}

// Lowering an upgrade lowers the carried quantity to the new maximum.
fn clamp_quantity(quantity: Scalar, level: usize, mask: u8, table: &'static [i64]) -> Store {
    let quantity_offset = quantity.offset;
    let storage = quantity.storage;
    Store {
        when: None,
        destination: quantity,
        value: ReadValue::new(move |bytes| {
            let current = Scalar {
                offset: quantity_offset,
                storage,
                mask: None,
            }
            .read(bytes)?;
            Ok(current.min(max_of(table, upgrade(bytes, level, mask))?))
        }),
    }
}

fn magic_level_field(base: usize) -> FieldDefinition {
    catalog_field("magic_level", "Magic level", base + 0x38, Storage::U8)
        .choices(choices(&[("none", 0), ("normal", 1), ("double", 2)]))
        .behavior(field::FieldBehavior {
            on_edit: vec![
                store(u8_scalar(base + 0x41, None), move |bytes| {
                    i64::from(bytes[base + 0x38] == 2)
                }),
                store(u8_scalar(base + 0x40, None), move |bytes| {
                    i64::from(bytes[base + 0x38] >= 1)
                }),
                Store {
                    when: None,
                    destination: u8_scalar(base + 0x39, None),
                    value: ReadValue::new(move |bytes| {
                        let level = usize::from(bytes[base + 0x38]);
                        Ok(i64::from(bytes[base + 0x39]).min(max_of(&MAGIC_MAX, level)?))
                    }),
                },
            ],
            ..Default::default()
        })
}

struct Upgrade<'a> {
    id: &'a str,
    label: &'a str,
    offset: usize,
    mask: u32,
    entries: &'a [(&'a str, i64)],
}

fn upgrade_field(upgrade: &Upgrade, on_edit: Vec<Store>) -> FieldDefinition {
    catalog_field(upgrade.id, upgrade.label, upgrade.offset, Storage::U8)
        .mask(upgrade.mask)
        .choices(named_choices(upgrade.entries))
        .behavior(field::FieldBehavior {
            on_edit,
            ..Default::default()
        })
}

fn fields(base: usize) -> Vec<FieldDefinition> {
    let at = move |offset: usize| base + offset;
    let mut fields = vec![
        catalog_field(
            "reset_count",
            "Three Day Reset Count",
            at(0x2a),
            Storage::U16Be,
        ),
        catalog_field("bank_deposit", "Bank Deposit", at(0xede), Storage::U16Be).max(5000),
        catalog_field("rupees", "Rupees", at(0x3a), Storage::U16Be).max(500),
        catalog_field(
            "max_health",
            "Maximum health (16 per heart)",
            at(0x34),
            Storage::U16Be,
        )
        .min(16)
        .max(320)
        .behavior(field::FieldBehavior {
            on_edit: vec![health_border()],
            ..Default::default()
        }),
        catalog_field(
            "health",
            "Current health (16 per heart)",
            at(0x36),
            Storage::U16Be,
        )
        .min(4)
        .max(320),
        catalog_field("heart_pieces", "Heart pieces", at(0xbc), Storage::U8)
            .mask(0x30)
            .max(3),
        catalog_field("magic", "Magic", at(0x39), Storage::U8).max(96),
        magic_level_field(base),
        catalog_field("transformation", "Transformation", at(0x20), Storage::U8).choices(choices(
            &[
                ("fierce_deity", 0),
                ("goron", 1),
                ("zora", 2),
                ("deku", 3),
                ("hylian", 4),
            ],
        )),
        catalog_field("double_defense", "Double Defense", at(0x42), Storage::U8)
            .choices(choices(&[("none", 0), ("acquired", 1)]))
            .behavior(field::FieldBehavior {
                on_edit: vec![health_border()],
                ..Default::default()
            }),
        catalog_field(
            "spin_attack_mastered",
            "Spin Attack mastered",
            at(0xf0f),
            Storage::Bit,
        )
        .bit(1),
        catalog_field("is_owl_file", "Is owl file", at(OWL_FLAG), Storage::U8).editable(false),
        catalog_field("day", "Day", at(0x18), Storage::U32Be)
            .min(1)
            .max(3)
            .behavior(field::FieldBehavior {
                on_edit: vec![Store {
                    when: None,
                    destination: Scalar {
                        offset: at(0x1c),
                        storage: Storage::U32Be,
                        mask: None,
                    },
                    value: ReadValue::new(move |bytes| {
                        Ok(i64::from(u32::from_be_bytes(
                            bytes[at(0x18)..at(0x18) + 4]
                                .try_into()
                                .expect("four bytes"),
                        )))
                    }),
                }],
                ..Default::default()
            }),
        catalog_field(
            "time_of_day_raw",
            "Time of day (raw 16-bit clock)",
            at(0xc),
            Storage::U16Be,
        ),
        catalog_field("owl_warp", "Owl warp", at(0xf), Storage::U8).choices(choices(&[
            ("great_bay_coast", 0),
            ("zora_cape", 1),
            ("snowhead", 2),
            ("mountain_village", 3),
            ("clock_town", 4),
            ("milk_road", 5),
            ("woodfall", 6),
            ("southern_swamp", 7),
            ("ikana_canyon", 8),
            ("stone_tower", 9),
        ])),
        catalog_field("sword", "Sword", at(0x6d), Storage::U8)
            .mask(0x0f)
            .choices(choices(&[
                ("none", 0),
                ("kokiri_sword", 1),
                ("razor_sword", 2),
                ("gilded_sword", 3),
            ])),
        catalog_field("shield", "Shield", at(0x6d), Storage::U8)
            .mask(0xf0)
            .choices(choices(&[
                ("none", 0),
                ("heros_shield", 1),
                ("mirror_shield", 2),
            ])),
        upgrade_field(
            &Upgrade {
                id: "wallet",
                label: "Wallet",
                offset: at(0xba),
                mask: 0x30,
                entries: &[("Wallet", 0), ("Adult Wallet", 1), ("Giant Wallet", 2)],
            },
            vec![clamp_quantity(
                Scalar {
                    offset: at(0x3a),
                    storage: Storage::U16Be,
                    mask: None,
                },
                at(0xba),
                0x30,
                &WALLET_MAX,
            )],
        ),
        upgrade_field(
            &Upgrade {
                id: "quiver",
                label: "Quiver",
                offset: at(0xbb),
                mask: 0x03,
                entries: &[
                    ("none", 0),
                    ("Quiver", 1),
                    ("Large Quiver", 2),
                    ("Largest Quiver", 3),
                ],
            },
            vec![clamp_quantity(
                u8_scalar(at(0xa1), None),
                at(0xbb),
                0x03,
                &ARROWS_MAX,
            )],
        ),
        upgrade_field(
            &Upgrade {
                id: "bomb_bag",
                label: "Bomb Bag",
                offset: at(0xbb),
                mask: 0x18,
                entries: &[
                    ("none", 0),
                    ("Bomb Bag", 1),
                    ("Big Bomb Bag", 2),
                    ("Biggest Bomb Bag", 3),
                ],
            },
            vec![clamp_quantity(
                u8_scalar(at(0xa6), None),
                at(0xbb),
                0x18,
                &BOMBS_MAX,
            )],
        ),
        catalog_field("arrows", "Arrows", at(0xa1), Storage::U8).max(50),
        catalog_field("bombs", "Bombs", at(0xa6), Storage::U8).max(40),
        catalog_field("bombchus", "Bombchus", at(0xa7), Storage::U8).max(40),
        catalog_field("deku_sticks", "Deku Sticks", at(0xa8), Storage::U8).max(10),
        catalog_field("deku_nuts", "Deku Nuts", at(0xa9), Storage::U8).max(20),
        catalog_field(
            "magic_beans_count",
            "Magic Beans quantity",
            at(0xaa),
            Storage::U8,
        )
        .max(20),
        catalog_field("powder_kegs", "Powder Kegs", at(0xac), Storage::U8).max(1),
    ];
    for (offset, name) in ITEMS {
        let on = (offset - ITEM_BASE) as i64;
        fields.push(
            catalog_field(
                &format!("item.{}", id_part(name)),
                name,
                at(offset),
                Storage::U8,
            )
            .choices(choices(&[("missing", 0xff), ("owned", on)])),
        );
    }
    for (offset, name, on) in MASKS {
        fields.push(
            catalog_field(
                &format!("mask.{}", id_part(name)),
                name,
                at(offset),
                Storage::U8,
            )
            .choices(choices(&[("missing", 0xff), ("owned", on)])),
        );
    }
    for bottle in 0..6 {
        fields.push(
            catalog_field(
                &format!("bottle_{}", bottle + 1),
                &format!("Bottle {}", bottle + 1),
                at(0x82 + bottle),
                Storage::U8,
            )
            .choices(choices(&BOTTLES)),
        );
    }
    for (id, offset, bit) in FLAGS.into_iter().chain(MORE_SONGS) {
        fields.push(catalog_field(id, id, at(offset), Storage::Bit).bit(bit));
    }
    fields
}

fn checks(base: usize) -> Vec<Check> {
    let capacity = move |bytes: &[u8]| -> Result<bool> {
        let rupees = word(bytes, base + 0x3a);
        let arrows = i64::from(bytes[base + 0xa1]);
        let bombs = i64::from(bytes[base + 0xa6]);
        let magic = i64::from(bytes[base + 0x39]);
        trace!(
            rupees,
            arrows, bombs, magic, "checking Majora's Mask quantities against upgrades"
        );
        Ok(
            rupees <= max_of(&WALLET_MAX, upgrade(bytes, base + 0xba, 0x30))?
                && arrows <= max_of(&ARROWS_MAX, upgrade(bytes, base + 0xbb, 0x03))?
                && bombs <= max_of(&BOMBS_MAX, upgrade(bytes, base + 0xbb, 0x18))?
                && magic
                    <= max_of(&MAGIC_MAX, usize::from(bytes[base + 0x38]))?.max(NEW_GAME_MAGIC),
        )
    };
    let health = move |bytes: &[u8]| -> Result<bool> {
        let maximum = word(bytes, base + 0x34);
        Ok(maximum % 16 == 0 && word(bytes, base + 0x36) <= maximum)
    };
    [
        ("save_resource_capacity", "A Majora's Mask quantity exceeds what its upgrade allows.", Condition::new(capacity)),
        ("save_health_invalid", "Majora's Mask maximum health must be whole hearts and current health cannot exceed it.", Condition::new(health)),
    ]
    .into_iter()
    .map(|(code, message, assert)| Check {
        when: None,
        assert,
        code: code.into(),
        message: message.into(),
        section_id: None,
        warning: None,
    })
    .collect()
}

// Real FlashRAM dumps store each 32-bit word reversed, so byte `n` sits at `n ^ 3`.
fn physical(offset: usize, swapped: bool) -> usize {
    if swapped { offset ^ 3 } else { offset }
}

// A save marked as the owl save also sums the 0x2000 bytes after the main save.
// Only the first `LOGICAL_SIZE` bytes are exposed, which keeps a swapped copy within the layout span limit.
fn candidate(base: usize, owl: bool, swapped: bool) -> layout::Candidate {
    let length = if owl { SLOT_SIZE } else { SAVE_SIZE };
    let spans = if swapped {
        (0..LOGICAL_SIZE)
            .map(|offset| layout::Span {
                logical_offset: offset,
                physical_offset: base + physical(offset, true),
                length: 1,
            })
            .collect()
    } else {
        vec![layout::Span {
            logical_offset: 0,
            physical_offset: base,
            length: LOGICAL_SIZE,
        }]
    };
    let signatures = (0..SIGNATURE.len())
        .map(|index| layout::Signature {
            offset: base + physical(SIGNATURE_OFFSET + index, swapped),
            bytes: vec![SIGNATURE[index]],
        })
        .collect();
    let checksum_offset =
        base + physical(CHECKSUM_OFFSET, swapped).min(physical(CHECKSUM_OFFSET + 1, swapped));
    layout::Candidate {
        spans,
        signatures,
        predicates: vec![Condition::new(move |bytes| {
            Ok((bytes[base + physical(OWL_FLAG, swapped)] == 1) == owl)
        })],
        checksums: vec![ChecksumDefinition {
            start: Some(base),
            length: Some(length),
            exclude: vec![ChecksumExclusion {
                offset: checksum_offset,
                length: 2,
            }],
            ..ChecksumDefinition::new(
                if swapped {
                    ChecksumAlgorithm::Add16Le
                } else {
                    ChecksumAlgorithm::Add16Be
                },
                checksum_offset,
            )
        }],
        ..Default::default()
    }
}

/// The editable fields of one file.
pub(super) fn file_fields() -> Vec<FieldDefinition> {
    fields(0)
}

/// The owl and main saves of file `slot` in a FlashRAM image at `flash_start`.
/// `byte_orders` lists whether to look for word-reversed copies, unswapped ones, or both.
pub(super) fn file_runtime(
    flash_start: usize,
    slot: usize,
    byte_orders: &[bool],
) -> runtime::Runtime {
    // The owl save area wins only when it holds a valid slot; upstream selects it by signature alone.
    let candidates = [
        (OWL_BASES[slot], true),
        (OWL_BASES[slot], false),
        (slot * SLOT_SIZE, true),
        (slot * SLOT_SIZE, false),
    ]
    .into_iter()
    .flat_map(|(base, owl)| {
        byte_orders
            .iter()
            .map(move |&swapped| candidate(flash_start + base, owl, swapped))
    })
    .collect();
    runtime::Runtime {
        verifies_checksums: true,
        logical_size: Some(LOGICAL_SIZE),
        layout: Some(layout::Layout {
            groups: vec![layout::Group {
                id: "file".into(),
                logical_offset: 0,
                logical_length: LOGICAL_SIZE,
                copies: layout::Copies::Fixed { candidates },
                selection: layout::Selection::FirstValid,
                write: layout::WritePolicy::Selected,
                empty: Vec::new(),
                empty_if_no_signature: false,
            }],
        }),
        // A candidate is valid only with its ZELDA3 signature and checksum.
        // A valid group is the evidence.
        recognition: Some(runtime::Recognition {
            checks: Vec::new(),
            reasons: vec![
                SaveRecognitionReason::SignatureValid,
                SaveRecognitionReason::ChecksumValid,
            ],
            confidence: SaveRecognitionConfidence::High,
            incomplete_confidence: None,
            selected_reason: true,
            empty_top_level_reasons: false,
        }),
        checks: checks(0),
        ..Default::default()
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let games = (0..SLOTS).map(|slot| {
        debug!(slot, "building Majora's Mask slot schema");
        GameDefinition {
            fields: file_fields(),
            description: "Edits core progress, equipment, quantities, items, masks, bottles, songs and owl statues in one file of 128 KiB Europe/USA FlashRAM, canonical or with each 32-bit word reversed as real dumps store it. Prefers the owl save area when it holds a valid file, otherwise the main save area, and repairs that copy's checksum. Other files and unexposed event flags remain unchanged. Japanese saves are unsupported, and GameCube card files use separate profiles. Requires a game-made template.".into(),
            runtime: runtime::Runtime {
                save_format: Some("n64_flashram_128k".into()),
                ..file_runtime(0, slot, &[true, false])
            },
            ..GameDefinition::new(
                format!("zelda-majoras-mask-canonical-flashram-file-{}", slot + 1),
                format!("The Legend of Zelda: Majora's Mask (FlashRAM, File {})", slot + 1),
                "nintendo-64".into(),
                FLASH_SIZE,
            ).file_of("The Legend of Zelda: Majora's Mask (FlashRAM)", slot + 1)
        }
    });
    // The ZELDA3 signature and checksum identify the game, so a dump is recognized unselected.
    build(games.collect(), BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::save::{SaveDetectionInput, SaveEdit, SaveValue};

    // The game sums every byte of the main save, or of both halves for an owl save, with the checksum field read as zero.
    fn seal(bytes: &mut [u8], base: usize) {
        bytes[base + CHECKSUM_OFFSET..base + CHECKSUM_OFFSET + 2].fill(0);
        let length = if bytes[base + OWL_FLAG] == 1 {
            SLOT_SIZE
        } else {
            SAVE_SIZE
        };
        let sum = bytes[base..base + length]
            .iter()
            .fold(0u16, |sum, byte| sum.wrapping_add(u16::from(*byte)));
        bytes[base + CHECKSUM_OFFSET..base + CHECKSUM_OFFSET + 2]
            .copy_from_slice(&sum.to_be_bytes());
    }

    fn write_slot(bytes: &mut [u8], base: usize, owl: bool) {
        for (index, byte) in bytes[base..base + SLOT_SIZE].iter_mut().enumerate() {
            *byte = (index % 7) as u8;
        }
        bytes[base + SIGNATURE_OFFSET..base + SIGNATURE_OFFSET + 6].copy_from_slice(b"ZELDA3");
        bytes[base + OWL_FLAG] = u8::from(owl);
        bytes[base + 0x34..base + 0x36].copy_from_slice(&(3u16 * 16).to_be_bytes());
        bytes[base + 0x36..base + 0x38].copy_from_slice(&(2u16 * 16).to_be_bytes());
        bytes[base + 0x38] = 1;
        bytes[base + 0x39] = 10;
        bytes[base + 0x3a..base + 0x3c].copy_from_slice(&50u16.to_be_bytes());
        bytes[base + 0x42] = 0;
        bytes[base + 0xba] = 0;
        bytes[base + 0xbb] = 0x01 | 0x08;
        bytes[base + 0xa1] = 20;
        bytes[base + 0xa6] = 10;
        bytes[base + 0x71] = 0xff;
        bytes[base + 0x88] = 0xff;
        seal(bytes, base);
    }

    fn fixture() -> Vec<u8> {
        let mut bytes = vec![0x33; FLASH_SIZE];
        for slot in 0..SLOTS {
            write_slot(&mut bytes, slot * SLOT_SIZE, false);
        }
        bytes
    }

    fn input(bytes: &[u8]) -> SaveDetectionInput {
        SaveDetectionInput {
            bytes: bytes.to_vec(),
            selected_game: None,
            rom_sha1: None,
        }
    }

    fn edit(field: &str, value: SaveValue) -> SaveEdit {
        SaveEdit {
            field: field.into(),
            value,
        }
    }

    fn apply(slot: usize, bytes: &[u8], edits: &[SaveEdit]) -> Result<Option<Vec<u8>>> {
        let handler = schemas().remove(slot);
        let identity = handler.definitions().remove(0).identity;
        handler
            .apply(&input(bytes), &identity, edits, false)
            .map(|result| result.bytes)
    }

    fn value(slot: usize, bytes: &[u8], id: &str) -> SaveValue {
        let handler = schemas().remove(slot);
        let identity = handler.definitions().remove(0).identity;
        handler
            .parse(&input(bytes), &identity)
            .unwrap()
            .fields
            .into_iter()
            .find(|field| field.id == id)
            .unwrap_or_else(|| panic!("missing field {id}"))
            .value
    }

    #[test]
    fn loads_main_save_areas_and_keeps_no_op_byte_identical() {
        let bytes = fixture();
        for slot in 0..SLOTS {
            assert_eq!(value(slot, &bytes, "rupees"), SaveValue::U32(50));
            assert_eq!(
                value(slot, &bytes, "magic_level"),
                SaveValue::Enum("normal".into())
            );
            assert_eq!(
                value(slot, &bytes, "quiver"),
                SaveValue::Enum("quiver".into())
            );
            assert_eq!(
                value(slot, &bytes, "item.hero_s_bow"),
                SaveValue::Enum("missing".into())
            );
            assert!(apply(slot, &bytes, &[]).unwrap().is_none());
        }
    }

    #[test]
    fn edits_round_trip_repair_the_checksum_and_leave_other_bytes() {
        let original = fixture();
        let output = apply(
            1,
            &original,
            &[
                edit("rupees", SaveValue::U32(40)),
                edit("item.hero_s_bow", SaveValue::Enum("owned".into())),
                edit("mask.postman_s_hat", SaveValue::Enum("owned".into())),
                edit("bottle_2", SaveValue::Enum("milk".into())),
                edit("song.time", SaveValue::Bool(true)),
                edit("day", SaveValue::U32(2)),
                edit("heart_pieces", SaveValue::U32(3)),
            ],
        )
        .unwrap()
        .unwrap();
        let base = SLOT_SIZE;
        let mut expected = original.clone();
        expected[base + 0x3a..base + 0x3c].copy_from_slice(&40u16.to_be_bytes());
        expected[base + 0x71] = 1;
        expected[base + 0x88] = 0x3e;
        expected[base + 0x83] = 0x18;
        expected[base + 0xbe] |= 0x10;
        expected[base + 0x18..base + 0x1c].copy_from_slice(&2u32.to_be_bytes());
        expected[base + 0x1c..base + 0x20].copy_from_slice(&2u32.to_be_bytes());
        expected[base + 0xbc] |= 0x30;
        seal(&mut expected, base);
        assert_eq!(output, expected);
        assert_eq!(
            value(1, &output, "bottle_2"),
            SaveValue::Enum("milk".into())
        );
    }

    #[test]
    fn linked_health_magic_and_upgrade_writes_follow_the_template() {
        let original = fixture();
        let output = apply(
            0,
            &original,
            &[edit("double_defense", SaveValue::Enum("acquired".into()))],
        )
        .unwrap()
        .unwrap();
        assert_eq!(output[0x42], 1);
        assert_eq!(output[0xd3], 3);
        let output = apply(
            0,
            &output,
            &[
                edit("max_health", SaveValue::U32(5 * 16)),
                edit("health", SaveValue::U32(16)),
            ],
        )
        .unwrap()
        .unwrap();
        assert_eq!(output[0xd3], 5);
        let output = apply(
            0,
            &output,
            &[edit("magic_level", SaveValue::Enum("none".into()))],
        )
        .unwrap()
        .unwrap();
        assert_eq!((output[0x40], output[0x41], output[0x39]), (0, 0, 0));
        let output = apply(
            0,
            &output,
            &[edit("magic_level", SaveValue::Enum("double".into()))],
        )
        .unwrap()
        .unwrap();
        assert_eq!((output[0x40], output[0x41]), (1, 1));
        let output = apply(
            0,
            &original,
            &[edit("bomb_bag", SaveValue::Enum("none".into()))],
        )
        .unwrap()
        .unwrap();
        assert_eq!((output[0xbb] & 0x18, output[0xa6]), (0, 0));
        let output = apply(
            0,
            &original,
            &[edit("quiver", SaveValue::Enum("none".into()))],
        )
        .unwrap()
        .unwrap();
        assert_eq!(
            (output[0xbb] & 0x03, output[0xa1], output[0xbb] & 0x18),
            (0, 0, 0x08)
        );
        let mut rich = original.clone();
        rich[0x3a..0x3c].copy_from_slice(&90u16.to_be_bytes());
        seal(&mut rich, 0);
        let output = apply(
            0,
            &rich,
            &[edit("wallet", SaveValue::Enum("adult_wallet".into()))],
        )
        .unwrap()
        .unwrap();
        assert_eq!(&output[0x3a..0x3c], &90u16.to_be_bytes());
        assert_eq!(output[0xba] & 0x30, 0x10);
    }

    #[test]
    fn owl_save_wins_and_sums_both_halves_while_the_main_save_stays_untouched() {
        let mut bytes = fixture();
        write_slot(&mut bytes, OWL_BASES[0], true);
        assert_eq!(value(0, &bytes, "is_owl_file"), SaveValue::U32(1));
        let output = apply(0, &bytes, &[edit("rupees", SaveValue::U32(7))])
            .unwrap()
            .unwrap();
        let mut expected = bytes.clone();
        expected[OWL_BASES[0] + 0x3a..OWL_BASES[0] + 0x3c].copy_from_slice(&7u16.to_be_bytes());
        seal(&mut expected, OWL_BASES[0]);
        assert_eq!(output, expected);
        assert_eq!(output[..SLOT_SIZE], bytes[..SLOT_SIZE]);
        // The 0x2000-0x4000 half is covered by the owl checksum, so changing it invalidates that copy and the main save is used.
        let mut stale = bytes.clone();
        stale[OWL_BASES[0] + 0x3000] ^= 1;
        let output = apply(0, &stale, &[edit("rupees", SaveValue::U32(7))])
            .unwrap()
            .unwrap();
        assert_eq!(&output[0x3a..0x3c], &7u16.to_be_bytes());
        assert_eq!(output[OWL_BASES[0]..], stale[OWL_BASES[0]..]);
    }

    #[test]
    fn rejects_wrong_size_garbage_bad_checksums_and_inconsistent_edits() {
        let good = fixture();
        let mut bad_sum = good.clone();
        bad_sum[0x100] ^= 0xff;
        for bytes in [
            good[..FLASH_SIZE - 1].to_vec(),
            vec![0; FLASH_SIZE],
            vec![0xff; FLASH_SIZE],
            bad_sum,
        ] {
            assert!(apply(0, &bytes, &[edit("rupees", SaveValue::U32(1))]).is_err());
        }
        assert!(apply(0, &good, &[edit("rupees", SaveValue::U32(150))]).is_err());
        assert!(apply(0, &good, &[edit("health", SaveValue::U32(200))]).is_err());
        assert!(apply(0, &good, &[edit("max_health", SaveValue::U32(40))]).is_err());
        assert!(apply(0, &good, &[edit("magic", SaveValue::U32(60))]).is_err());
    }

    // Real FlashRAM dumps reverse the bytes of every 32-bit word.
    fn swap_words(bytes: &[u8]) -> Vec<u8> {
        bytes
            .chunks(4)
            .flat_map(|word| word.iter().rev().copied())
            .collect()
    }

    #[test]
    fn opens_a_new_game_that_holds_48_magic_at_magic_level_none() {
        let mut bytes = fixture();
        bytes[0x38] = 0;
        bytes[0x39] = 48;
        seal(&mut bytes, 0);
        assert_eq!(value(0, &bytes, "magic"), SaveValue::U32(48));
        bytes[0x39] = 49;
        seal(&mut bytes, 0);
        assert!(apply(0, &bytes, &[edit("rupees", SaveValue::U32(1))]).is_err());
    }

    // Upstream's USA dump: file 1 is word-swapped, file 2 was never saved.
    #[test]
    fn an_unused_file_reports_no_valid_copy() {
        let mut bytes = swap_words(&fixture());
        bytes[SLOT_SIZE..2 * SLOT_SIZE].fill(0xff);
        bytes[OWL_BASES[1]..OWL_BASES[1] + SLOT_SIZE].fill(0);
        let handler = schemas().remove(1);
        let identity = handler.definitions().remove(0).identity;
        let error = handler.parse(&input(&bytes), &identity).unwrap_err();
        assert!(
            error.to_string().contains("the save has no valid copy"),
            "{error}"
        );
    }

    #[test]
    fn word_swapped_dumps_open_edit_and_keep_their_byte_order() {
        let mut canonical = fixture();
        write_slot(&mut canonical, OWL_BASES[1], true);
        let swapped = swap_words(&canonical);
        assert_eq!(value(1, &swapped, "rupees"), SaveValue::U32(50));
        assert_eq!(value(1, &swapped, "is_owl_file"), SaveValue::U32(1));
        assert!(apply(1, &swapped, &[]).unwrap().is_none());
        let output = apply(
            1,
            &swapped,
            &[
                edit("rupees", SaveValue::U32(40)),
                edit("item.hero_s_bow", SaveValue::Enum("owned".into())),
            ],
        )
        .unwrap()
        .unwrap();
        let base = OWL_BASES[1];
        let mut expected = canonical.clone();
        expected[base + 0x3a..base + 0x3c].copy_from_slice(&40u16.to_be_bytes());
        expected[base + 0x71] = 1;
        seal(&mut expected, base);
        assert_eq!(output, swap_words(&expected));
    }
}
