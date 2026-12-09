use super::super::rules::{Check, Condition, ReadValue, Scalar, Store};
use super::*;
use tracing::{debug, trace};

// Slot layout, region offsets, item flag links, and checksums MUST follow the pinned MIT source.
// https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/castlevania/saveEditor
// The Japanese release (a 0x10 header, one slot, and item links that disagree with its shifted offsets upstream) is not exposed.
// Europe and USA carts have no EEPROM. Their save is one 0x900-byte Controller Pak note: four 0x200 slots,
// then a 0x100 trailer that repeats the note header, so the serial sits at 0x86c. Upstream (`unpackMpk`)
// hands the note to the slot layout unshifted and has no raw USA/Europe path.
const SLOT_SIZE: usize = 0x200;
const SLOTS: usize = 4;
const NOTE_SIZE: usize = SLOT_SIZE * SLOTS + 0x100;
const SIGNATURE_OFFSET: usize = 0x86c;
// Offsets in this range sit four bytes earlier in the USA release.
const SHIFTED_START: usize = 0x58;

#[derive(Clone, Copy)]
struct Region {
    id: &'static str,
    name: &'static str,
    signature: &'static [u8],
    usa: bool,
}

const REGIONS: [Region; 2] = [
    Region {
        id: "europe",
        name: "Europe",
        signature: b"ND3P",
        usa: false,
    },
    Region {
        id: "usa",
        name: "USA",
        signature: b"ND3E",
        usa: true,
    },
];

struct Item {
    index: usize,
    name: &'static str,
    max: i64,
    // (obtained flag, used flag) as slot offset and bit.
    flags: Option<[(usize, u8); 2]>,
}

const fn item(index: usize, name: &'static str, max: i64) -> Item {
    Item {
        index,
        name,
        max,
        flags: None,
    }
}

const fn flagged(index: usize, name: &'static str, flags: [(usize, u8); 2]) -> Item {
    Item {
        index,
        name,
        max: 1,
        flags: Some(flags),
    }
}

fn items(usa: bool) -> Vec<Item> {
    let mut items = vec![flagged(0, "Special1", [(0x0, 5), (0x42, 0)])];
    if usa {
        items.push(flagged(1, "Special2", [(0x12, 7), (0x42, 1)]));
        items.extend(
            [
                "Roast chicken",
                "Roast Beef",
                "Healing kit",
                "Purifying",
                "Cure ampoule",
            ]
            .into_iter()
            .enumerate()
            .map(|(index, name)| item(index + 2, name, 10)),
        );
        items.push(item(7, "pot-pourri", 1));
    } else {
        items.push(flagged(1, "Special2", [(0x13, 7), (0x42, 1)]));
        items.push(flagged(2, "Special3", [(0x12, 7), (0x42, 2)]));
        items.extend(
            [
                "Roast chicken",
                "Roast Beef",
                "Healing kit",
                "Purifying",
                "Cure ampoule",
            ]
            .into_iter()
            .enumerate()
            .map(|(index, name)| item(index + 3, name, 10)),
        );
    }
    items.extend([
        item(0x8, "PowerUp", 1),
        item(0xf, "The contract", 1),
        item(0x10, "Engagement ring", 1),
        item(0x11, "Magical Nitro", 10),
        item(0x12, "Mandragora", 10),
        item(0x13, "Sun card", 10),
        item(0x14, "Moon card", 10),
        item(0x15, "Incandescent gaze", 1),
        flagged(0x16, "Archives key", [(0x4, 4), (0x4, 7)]),
        flagged(0x17, "Left Tower Key", [(0x2b, 6), (0x2a, 5)]),
        flagged(0x18, "Storeroom Key", [(0x4, 1), (0x4, 5)]),
        flagged(0x19, "Garden Key", [(0x4, 3), (0x4, 6)]),
        flagged(0x1a, "Copper Key", [(0x2f, 5), (0x2d, 0)]),
        flagged(0x1b, "Chamber Key", [(0xd, 6), (0xd, 7)]),
        flagged(0x1c, "Execution Key", [(0x12, 0), (0x13, 6)]),
        flagged(0x1d, "Science Key1", [(0x3f, 0), (0x3e, 1)]),
        flagged(0x1e, "Science Key2", [(0x3f, 1), (0x3e, 2)]),
        flagged(0x1f, "Science Key3", [(0x3f, 2), (0x3e, 3)]),
        flagged(0x20, "Clocktower Key1", [(0x15, 2), (0x15, 5)]),
        flagged(0x21, "Clocktower Key2", [(0x15, 3), (0x15, 6)]),
        flagged(0x22, "Clocktower Key3", [(0x15, 4), (0x15, 7)]),
    ]);
    items
}

const LOCATIONS: [(&str, i64); 35] = [
    ("game_cleared", 0x0),
    ("forest_of_silence_near_the_castle_wall", 0x1),
    ("forest_of_silence_near_the_2nd_grate", 0x2),
    ("forest_of_silence_near_the_1st_grate", 0x3),
    ("castle_wall_after_meeting_dracula", 0x204),
    ("castle_wall_near_the_white_dragons", 0x205),
    ("castle_wall_entrance", 0x206),
    ("villa_yard", 0x307),
    ("villa_servants_entrance", 0x408),
    ("villa_storeroom", 0x509),
    ("villa_near_the_crypt", 0x60a),
    ("tunnel_near_the_red_gondola", 0x70b),
    ("tunnel_near_the_blue_gondola", 0x70c),
    ("tunnel_near_the_first_elevator", 0x70d),
    ("tunnel_near_the_castle_center", 0x70e),
    ("underground_waterway_near_the_1st_waterfall", 0x80f),
    ("underground_waterway_near_the_2nd_waterfall", 0x810),
    ("castle_center_entrance", 0x911),
    ("castle_center_demon_bull_room", 0x912),
    ("castle_center_near_the_lizard_men_room", 0xc13),
    ("castle_center_astral_room", 0xd14),
    ("castle_center_magical_nitro_room_2nd_side", 0xe15),
    ("castle_center_magical_nitro_room_1st_side", 0xe16),
    ("castle_center_top_of_the_elevator", 0xf17),
    ("tower_of_execution_entrance", 0x1018),
    ("tower_of_execution_middle", 0x1019),
    ("tower_of_sorcery", 0x111a),
    ("tower_of_science_near_the_tower_of_sorcery", 0x121b),
    ("tower_of_science_near_the_turrets_room", 0x121c),
    ("tower_of_science_near_the_2nd_locked_door", 0x121d),
    ("clock_tower_near_the_1st_locked_door", 0x171f),
    ("clock_tower_near_the_castle_keep", 0x1720),
    ("castle_keep", 0x151e),
    ("room_of_wall_clock", 0x1b21),
    ("debug", 0x1d00),
];

fn bit_scalar(offset: usize, bit: u8) -> Scalar {
    Scalar {
        offset,
        storage: Storage::U8,
        mask: Some(1 << bit),
    }
}

fn bit_set(bytes: &[u8], (offset, bit): (usize, u8)) -> bool {
    bytes[offset] & (1 << bit) != 0
}

fn bit_store(
    destination: Scalar,
    when: Option<Condition>,
    value: impl Fn(&[u8]) -> bool + Send + Sync + 'static,
) -> Store {
    Store {
        when,
        destination,
        value: ReadValue::new(move |bytes| Ok(i64::from(value(bytes)))),
    }
}

fn character_is(offset: usize, character: u16) -> Condition {
    Condition::new(move |bytes| {
        Ok(u16::from_be_bytes([bytes[offset], bytes[offset + 1]]) == character)
    })
}

/// Where an item's count and the selected character live in a save slot.
struct ItemSlot {
    base: usize,
    at: usize,
    character: usize,
    usa: bool,
}

/// Linked flag writes after an item edit. The USA second special item picks its flags from the
/// selected character; other special items set the matching bonus flag when obtained; keys keep
/// their obtained flag while the used flag is set.
fn item_links(slot: &ItemSlot, item: &Item) -> Vec<Store> {
    let ItemSlot {
        base,
        at,
        character,
        usa,
    } = *slot;
    let Some([first, second]) = item.flags else {
        return Vec::new();
    };
    let obtained = move |bytes: &[u8]| bytes[at] != 0;
    let first = (base + first.0, first.1);
    let second = (base + second.0, second.1);
    if item.index > 2 {
        return vec![bit_store(
            bit_scalar(first.0, first.1),
            None,
            move |bytes| bit_set(bytes, second) || obtained(bytes),
        )];
    }
    let character = base + character;
    if usa && item.index == 1 {
        return (0..2u16)
            .flat_map(|selected| {
                let shift = usize::from(selected);
                [
                    bit_store(
                        bit_scalar(first.0 + 1 - shift, first.1),
                        Some(character_is(character, selected)),
                        obtained,
                    ),
                    bit_store(
                        bit_scalar(second.0, second.1 + selected as u8),
                        Some(Condition::new(move |bytes| {
                            Ok(bytes[at] != 0 && character_is(character, selected).test(bytes)?)
                        })),
                        |_| true,
                    ),
                ]
            })
            .collect();
    }
    vec![
        bit_store(bit_scalar(first.0, first.1), None, obtained),
        bit_store(
            bit_scalar(second.0, second.1),
            Some(Condition::new(move |bytes| Ok(bytes[at] != 0))),
            |_| true,
        ),
    ]
}

fn checksums(base: usize, usa: bool) -> Vec<ChecksumDefinition> {
    let length = if usa { 0xe0 } else { 0xe4 };
    let target = if usa { 0x1c0 } else { 0x1c8 };
    vec![
        ChecksumDefinition {
            start: Some(base),
            length: Some(length),
            ..ChecksumDefinition::new(ChecksumAlgorithm::Add32Be, base + target)
        },
        ChecksumDefinition {
            start: Some(base),
            length: Some(length),
            unit: ChecksumUnit::U32Be,
            ..ChecksumDefinition::new(ChecksumAlgorithm::Xor32Be, base + target + 4)
        },
    ]
}

fn fields(base: usize, usa: bool) -> Vec<FieldDefinition> {
    let at = |offset: usize| {
        base + if usa && offset >= SHIFTED_START {
            offset - 4
        } else {
            offset
        }
    };
    let flag = |id: &str, label: &str, offset: usize, bit: u8| {
        catalog_field(id, label, at(offset), Storage::Bit).bit(bit)
    };
    let location = {
        let (primary, jewel) = (at(0xb0), at(0xb4));
        let save_flag = base + 0x43;
        catalog_field("location", "Location", primary, Storage::U16Be)
            .choices(choices(&LOCATIONS))
            .behavior(field::FieldBehavior {
                read: Some(ReadValue::new(move |bytes| {
                    let place = i64::from(u16::from_be_bytes([bytes[primary], bytes[primary + 1]]));
                    let jewel = i64::from(u16::from_be_bytes([bytes[jewel], bytes[jewel + 1]]));
                    Ok(place << 8 | jewel)
                })),
                // The edit stores the combined value at the location word; these stores split it into the two words and set the white jewel save flag.
                on_edit: vec![
                    Store {
                        when: None,
                        destination: Scalar {
                            offset: jewel,
                            storage: Storage::U16Be,
                            mask: None,
                        },
                        value: ReadValue::new(move |bytes| {
                            Ok(i64::from(
                                u16::from_be_bytes([bytes[primary], bytes[primary + 1]]) & 0xff,
                            ))
                        }),
                    },
                    bit_store(bit_scalar(save_flag, 0), None, move |bytes| {
                        bytes[primary] != 0 || bytes[primary + 1] != 0
                    }),
                    Store {
                        when: None,
                        destination: Scalar {
                            offset: primary,
                            storage: Storage::U16Be,
                            mask: None,
                        },
                        value: ReadValue::new(move |bytes| {
                            Ok(i64::from(
                                u16::from_be_bytes([bytes[primary], bytes[primary + 1]]) >> 8,
                            ))
                        }),
                    },
                ],
                ..Default::default()
            })
    };
    let mut fields = vec![
        catalog_field("difficulty", "Difficulty", base + 0x43, Storage::U8)
            .mask(0x70)
            .choices(choices(&[("easy", 1), ("normal", 2), ("hard", 4)])),
        catalog_field("character", "Character", at(0x5c), Storage::U16Be)
            .choices(choices(&[("reinhardt", 0), ("carrie", 1)])),
        catalog_field("costume", "Costume", base + 0x40, Storage::U8)
            .mask(0x40)
            .choices(choices(&[("normal", 0), ("alternate", 1)])),
        catalog_field(
            "playtime_frames",
            "Playtime (frames; 50 per second in Europe, 60 in USA)",
            base + 0x50,
            Storage::U32Be,
        ),
        location,
        catalog_field("week", "Week", base + 0x44, Storage::U16Be),
        catalog_field("day", "Day", base + 0x46, Storage::U16Be).max(6),
        catalog_field("clock_hour", "Clock hour", base + 0x48, Storage::U16Be).max(23),
        catalog_field("clock_minute", "Clock minute", base + 0x4a, Storage::U16Be).max(59),
        catalog_field("clock_second", "Clock second", base + 0x4c, Storage::U16Be).max(59),
        catalog_field("health", "Health", at(0x5e), Storage::U16Be).max(100),
        catalog_field("condition", "Condition", at(0xa8), Storage::U8)
            .mask(0x18)
            .choices(choices(&[
                ("none", 0),
                ("vampire", 1),
                ("poison", 2),
                ("vampire_poison", 3),
            ])),
        catalog_field("subweapon", "Subweapon", at(0x62), Storage::U16Be).choices(choices(&[
            ("none", 0),
            ("knife", 1),
            ("holy_water", 2),
            ("cross", 3),
            ("axe", 4),
        ])),
        catalog_field("red_jewels", "Red Jewels", at(0x69), Storage::U8).max(99),
        catalog_field("gold", "Gold", at(0x64), Storage::U32Be).max(99999),
        catalog_field("death_count", "Death count", at(0xbc), Storage::U32Be),
        catalog_field(
            "gold_paid_to_renon",
            "Gold paid to Renon",
            at(0xe0),
            Storage::I32Be,
        )
        .min(0),
        flag("ending.reinhardt_good", "Reinhardt good ending", 0x41, 1),
        flag("ending.reinhardt_bad", "Reinhardt bad ending", 0x41, 3),
        flag("ending.carrie_good", "Carrie good ending", 0x41, 2),
        flag("ending.carrie_bad", "Carrie bad ending", 0x41, 4),
        flag("unlock.hard_mode", "Hard Mode", 0x42, 0),
        flag(
            "unlock.reinhardt_alternate_costume",
            "Reinhardt alternate costume",
            0x42,
            1,
        ),
        flag(
            "unlock.carrie_alternate_costume",
            "Carrie alternate costume",
            0x42,
            2,
        ),
        flag(
            "magical_nitro_in_possession",
            "Magical Nitro in possession",
            0x40,
            7,
        ),
    ];
    for item in items(usa) {
        let offset = at(0x6b + item.index);
        fields.push(
            catalog_field(
                &format!("item.{}", id_part(item.name)),
                item.name,
                offset,
                Storage::U8,
            )
            .max(item.max)
            .behavior(field::FieldBehavior {
                on_edit: item_links(
                    &ItemSlot {
                        base,
                        at: offset,
                        character: at(0x5c) - base,
                        usa,
                    },
                    &item,
                ),
                ..Default::default()
            }),
        );
    }
    fields
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let games = REGIONS.into_iter().flat_map(|region| {
        (0..SLOTS).map(move |slot| {
            let base = slot * SLOT_SIZE;
            let empty_word = base + if region.usa { 0x5c } else { 0x60 };
            debug!(region = region.id, slot, "building Castlevania slot schema");
            GameDefinition {
                fields: fields(base, region.usa),
                signatures: vec![SignatureDefinition { offset: SIGNATURE_OFFSET, bytes: region.signature.to_vec() }],
                checksums: checksums(base, region.usa),
                description: format!(
                    "Edits one occupied slot of the {} release in the game's Controller Pak note, including linked item and bonus flags. Event flags are not exposed; the Japanese release is unsupported. Requires a game-made note.",
                    region.name
                ),
                runtime: runtime::Runtime {
                    checks: vec![Check {
                        when: None,
                        assert: Condition::new(move |bytes| {
                            trace!(empty_word, "checking Castlevania slot occupancy");
                            Ok(bytes[empty_word] != 0 || bytes[empty_word + 1] != 0)
                        }),
                        code: "save_slot_empty".into(),
                        message: "The selected Castlevania slot is empty.".into(),
                        section_id: None,
                        warning: None,
                    }],
                    controller_pak: Some(String::from_utf8_lossy(region.signature).into_owned()),
                    save_format: Some("n64_controller_pak_32k".into()),
                    ..Default::default()
                },
                ..GameDefinition::new(
                    format!("castlevania-{}-controller-pak-slot-{}", region.id, slot + 1),
                    format!("Castlevania ({}, Controller Pak note, Slot {})", region.name, slot + 1),
                    "nintendo-64".into(),
                    NOTE_SIZE,
                )
            }
        })
    });
    // The note serial and exact note length identify the game.
    // A pak is recognized unselected.
    build(games.collect(), BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::save::{SaveDetectionInput, SaveEdit, SaveValue};

    // Both sums are written from the upstream algorithm: a byte sum and a big-endian word XOR.
    fn seal(bytes: &mut [u8], base: usize, usa: bool) {
        let end = base + if usa { 0xe0 } else { 0xe4 };
        let target = base + if usa { 0x1c0 } else { 0x1c8 };
        let sum = bytes[base..end]
            .iter()
            .fold(0u32, |sum, b| sum + u32::from(*b));
        let xor = bytes[base..end].chunks(4).fold(0u32, |xor, word| {
            xor ^ u32::from_be_bytes(word.try_into().unwrap())
        });
        bytes[target..target + 4].copy_from_slice(&sum.to_be_bytes());
        bytes[target + 4..target + 8].copy_from_slice(&xor.to_be_bytes());
    }

    fn shifted(usa: bool, offset: usize) -> usize {
        if usa && offset >= 0x58 {
            offset - 4
        } else {
            offset
        }
    }

    fn fixture(usa: bool) -> Vec<u8> {
        let mut bytes: Vec<u8> = (0..NOTE_SIZE)
            .map(|index| (index % 251) as u8 | 0x01)
            .collect();
        bytes[SIGNATURE_OFFSET..SIGNATURE_OFFSET + 4].copy_from_slice(if usa {
            b"ND3E"
        } else {
            b"ND3P"
        });
        for slot in 0..SLOTS {
            let base = slot * SLOT_SIZE;
            // Character Reinhardt, max health 100, a Villa Yard location, and keys and specials unset.
            let character = base + shifted(usa, 0x5c);
            bytes[character..character + 2].copy_from_slice(&0u16.to_be_bytes());
            let place = base + shifted(usa, 0xb0);
            bytes[place..place + 2].copy_from_slice(&3u16.to_be_bytes());
            let jewel = base + shifted(usa, 0xb4);
            bytes[jewel..jewel + 2].copy_from_slice(&7u16.to_be_bytes());
            seal(&mut bytes, base, usa);
        }
        bytes
    }

    fn handler(usa: bool, slot: usize) -> (SchemaSaveHandler, SaveGameIdentity) {
        let handler = schemas().remove(usize::from(usa) * SLOTS + slot);
        let identity = handler.definitions().remove(0).identity;
        (handler, identity)
    }

    fn input(bytes: Vec<u8>) -> SaveDetectionInput {
        SaveDetectionInput {
            bytes,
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

    fn apply(usa: bool, slot: usize, bytes: &[u8], edits: &[SaveEdit]) -> Result<Option<Vec<u8>>> {
        let (handler, identity) = handler(usa, slot);
        handler
            .apply(&input(bytes.to_vec()), &identity, edits, false)
            .map(|result| result.bytes)
    }

    fn value(usa: bool, slot: usize, bytes: &[u8], id: &str) -> SaveValue {
        let (handler, identity) = handler(usa, slot);
        handler
            .parse(&input(bytes.to_vec()), &identity)
            .unwrap()
            .fields
            .into_iter()
            .find(|field| field.id == id)
            .unwrap_or_else(|| panic!("missing field {id}"))
            .value
    }

    #[test]
    fn loads_each_slot_of_both_regions() {
        for usa in [false, true] {
            for slot in 0..SLOTS {
                let bytes = fixture(usa);
                assert_eq!(
                    value(usa, slot, &bytes, "character"),
                    SaveValue::Enum("reinhardt".into())
                );
                assert_eq!(
                    value(usa, slot, &bytes, "location"),
                    SaveValue::Enum("villa_yard".into())
                );
                assert!(apply(usa, slot, &bytes, &[]).unwrap().is_none());
            }
        }
    }

    #[test]
    fn scalar_edits_round_trip_and_repair_both_checksums() {
        for usa in [false, true] {
            for slot in 0..SLOTS {
                let original = fixture(usa);
                let base = slot * SLOT_SIZE;
                let output = apply(
                    usa,
                    slot,
                    &original,
                    &[
                        edit("gold", SaveValue::U32(54_321)),
                        edit("difficulty", SaveValue::Enum("hard".into())),
                        edit("condition", SaveValue::Enum("poison".into())),
                        edit("item.roast_chicken", SaveValue::U32(7)),
                        edit("unlock.hard_mode", SaveValue::Bool(true)),
                    ],
                )
                .unwrap()
                .unwrap();
                let mut expected = original.clone();
                let gold = base + shifted(usa, 0x64);
                expected[gold..gold + 4].copy_from_slice(&54_321u32.to_be_bytes());
                expected[base + 0x43] = expected[base + 0x43] & !0x70 | 0x40;
                let condition = base + shifted(usa, 0xa8);
                expected[condition] = expected[condition] & !0x18 | 0x10;
                expected[base + shifted(usa, 0x6b) + if usa { 2 } else { 3 }] = 7;
                expected[base + 0x42] |= 1;
                seal(&mut expected, base, usa);
                assert_eq!(output, expected);
                assert_eq!(value(usa, slot, &output, "gold"), SaveValue::U32(54_321));
            }
        }
    }

    #[test]
    fn location_edit_splits_words_and_sets_the_white_jewel_save_flag() {
        for usa in [false, true] {
            let mut original = fixture(usa);
            original[0x43] &= !1;
            seal(&mut original, 0, usa);
            let output = apply(
                usa,
                0,
                &original,
                &[edit(
                    "location",
                    SaveValue::Enum("castle_wall_entrance".into()),
                )],
            )
            .unwrap()
            .unwrap();
            let place = shifted(usa, 0xb0);
            assert_eq!(&output[place..place + 2], &[0x00, 0x02]);
            assert_eq!(&output[place + 4..place + 6], &[0x00, 0x06]);
            assert_eq!(output[0x43] & 1, 1);
            let cleared = apply(
                usa,
                0,
                &output,
                &[edit("location", SaveValue::Enum("game_cleared".into()))],
            )
            .unwrap()
            .unwrap();
            assert_eq!(&cleared[place..place + 2], &[0; 2]);
            assert_eq!(&cleared[place + 4..place + 6], &[0; 2]);
            assert_eq!(
                &cleared[place + 2..place + 4],
                &original[place + 2..place + 4],
                "spawn word is untouched"
            );
            assert_eq!(cleared[0x43] & 1, 0);
        }
    }

    #[test]
    fn item_edits_set_linked_jewel_bonus_and_key_flags() {
        let original = fixture(false);
        let output = apply(
            false,
            0,
            &original,
            &[edit("item.special3", SaveValue::U32(1))],
        )
        .unwrap()
        .unwrap();
        assert_eq!(output[0x12] & 0x80, 0x80);
        assert_eq!(output[0x42] & 0x04, 0x04);
        // A key already used keeps its obtained flag even when the item is cleared.
        let mut used = original.clone();
        used[0x4] |= 0x80;
        seal(&mut used, 0, false);
        let output = apply(
            false,
            0,
            &used,
            &[edit("item.archives_key", SaveValue::U32(0))],
        )
        .unwrap()
        .unwrap();
        assert_eq!(output[0x4] & 0x90, 0x90);
        let output = apply(
            false,
            0,
            &original,
            &[edit("item.garden_key", SaveValue::U32(1))],
        )
        .unwrap()
        .unwrap();
        assert_eq!(output[0x4] & 0x08, 0x08);
    }

    #[test]
    fn usa_second_special_follows_the_selected_character() {
        let mut original = fixture(true);
        let character = shifted(true, 0x5c);
        original[character + 1] = 1;
        seal(&mut original, 0, true);
        let output = apply(
            true,
            0,
            &original,
            &[edit("item.special2", SaveValue::U32(1))],
        )
        .unwrap()
        .unwrap();
        assert_eq!(output[0x12] & 0x80, 0x80);
        assert_eq!(output[0x42] & 0x04, 0x04);
        original[character + 1] = 0;
        seal(&mut original, 0, true);
        let output = apply(
            true,
            0,
            &original,
            &[edit("item.special2", SaveValue::U32(1))],
        )
        .unwrap()
        .unwrap();
        assert_eq!(output[0x13] & 0x80, 0x80);
        assert_eq!(output[0x42] & 0x02, 0x02);
    }

    #[test]
    fn rejects_wrong_size_garbage_bad_checksum_and_empty_slots() {
        for usa in [false, true] {
            let good = fixture(usa);
            let mut bad_sum = good.clone();
            bad_sum[0x10] ^= 0xff;
            let mut other_region = good.clone();
            other_region[SIGNATURE_OFFSET + 3] ^= 0x1f;
            let mut empty = good.clone();
            let place = shifted(usa, 0x60);
            empty[place..place + 2].fill(0);
            seal(&mut empty, 0, usa);
            for bytes in [
                good[..NOTE_SIZE - 1].to_vec(),
                vec![0; NOTE_SIZE],
                vec![0xff; NOTE_SIZE],
                bad_sum,
                other_region,
                empty,
            ] {
                assert!(apply(usa, 0, &bytes, &[edit("gold", SaveValue::U32(1))]).is_err());
            }
        }
    }

    #[test]
    fn checksum_of_another_slot_does_not_block_editing() {
        let mut bytes = fixture(false);
        bytes[SLOT_SIZE + 0x10] ^= 0xff;
        assert!(
            apply(false, 0, &bytes, &[edit("gold", SaveValue::U32(1))])
                .unwrap()
                .is_some()
        );
    }

    const SERIALS: [&str; 2] = ["ND3P", "ND3E"];
    const NOTE_PAGES: [usize; 9] = [5, 6, 7, 8, 9, 10, 11, 12, 13];

    /// A pak holding the game's nine-page note after an unrelated one, as the game writes it.
    fn pak_with(usa: bool, note: &[u8]) -> Vec<u8> {
        use crate::save::schema::controller_pak::{ControllerPakNote, test_support::pak};
        let serial = SERIALS[usize::from(usa)];
        let pages = [14usize, 15];
        let notes: Vec<(&str, &[usize])> = vec![("OTHR", &pages), (serial, &NOTE_PAGES)];
        let blank = pak(&notes);
        let found = ControllerPakNote::find_all(&blank, serial).unwrap();
        ControllerPakNote::write_all(&found, &blank, note).unwrap()
    }

    #[test]
    fn real_pak_notes_open_every_slot_and_keep_other_pages() {
        for usa in [false, true] {
            let note = fixture(usa);
            let pak = pak_with(usa, &note);
            for slot in 0..SLOTS {
                assert_eq!(
                    value(usa, slot, &pak, "location"),
                    SaveValue::Enum("villa_yard".into())
                );
                let output = apply(usa, slot, &pak, &[edit("gold", SaveValue::U32(777))])
                    .unwrap()
                    .unwrap();
                let mut expected = note.clone();
                let base = slot * SLOT_SIZE;
                let gold = base + shifted(usa, 0x64);
                expected[gold..gold + 4].copy_from_slice(&777u32.to_be_bytes());
                seal(&mut expected, base, usa);
                assert_eq!(output, pak_with(usa, &expected));
                let touched = |bytes: &[u8]| bytes[0x600..0xe00].to_vec();
                assert_eq!(output.len(), pak.len());
                assert_eq!(output[..0x500], pak[..0x500]);
                assert_eq!(output[0xe00..], pak[0xe00..]);
                assert_ne!(touched(&output), touched(&pak));
            }
        }
    }

    #[test]
    fn pak_without_the_regions_note_is_rejected() {
        use crate::save::schema::controller_pak::test_support::pak;
        for usa in [false, true] {
            let wrong = SERIALS[usize::from(!usa)];
            let other = pak(&[(wrong, &NOTE_PAGES)]);
            assert!(apply(usa, 0, &other, &[edit("gold", SaveValue::U32(1))]).is_err());
            let none = pak(&[]);
            assert!(apply(usa, 0, &none, &[edit("gold", SaveValue::U32(1))]).is_err());
        }
    }

    #[test]
    fn pak_note_of_a_deleted_slot_is_rejected() {
        for usa in [false, true] {
            let mut note = fixture(usa);
            let place = shifted(usa, 0x60);
            note[place..place + 2].fill(0);
            seal(&mut note, 0, usa);
            let pak = pak_with(usa, &note);
            assert!(apply(usa, 0, &pak, &[edit("gold", SaveValue::U32(1))]).is_err());
        }
    }

    #[test]
    fn schemas_are_pak_notes_not_eeprom_images() {
        for handler in schemas() {
            for definition in handler.definitions() {
                let id = &definition.identity.id;
                assert!(id.contains("-controller-pak-slot-"), "{id}");
                assert_eq!(definition.save_format, "n64_controller_pak_32k");
                assert!(
                    definition
                        .supported_save_sizes
                        .contains(&(NOTE_SIZE as u32))
                );
            }
        }
    }
}
