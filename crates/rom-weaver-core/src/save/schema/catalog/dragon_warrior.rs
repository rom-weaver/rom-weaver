use super::super::crc16_ccitt;
use super::*;

// Facts from two sources that share no code; none of their code is copied.
// dwsrame (layout, CRC, value and name tables):
// https://github.com/jdratlif/dwsrame/tree/8cac8c24e33bc6ff400acd6991b60d7748d2e128
// Disassembly (copy selection, load and save routines, game limits):
// https://github.com/nmikstas/dragon-warrior-disassembly/tree/ebe6a13da77a3593c67300f54d95ed49c23effc2

const SLOT_COUNT: usize = 3;
const SLOT_BASE: usize = 0x68;
const SLOT_STRIDE: usize = 0x140;
const COPY_COUNT: usize = 10;
const RECORD_LENGTH: usize = 32;
const CRC_OFFSET: usize = 30;
const CRC_INIT: u16 = 0x1d1d;
const SLOT_FLAGS: usize = 0x35;
const SLOT_USED: u8 = 0xc8;
// The game erases every slot only when both strings are damaged.
const OWNER_STRINGS: [usize; 2] = [0x3b, 0x428];
const OWNER: &[u8] = b"KEN MASUTA";

const EXPERIENCE: usize = 0x00;
const GOLD: usize = 0x02;
const ITEMS: usize = 0x04;
const KEYS: usize = 0x08;
const HERBS: usize = 0x09;
const EQUIPMENT: usize = 0x0a;
const ITEM_FLAGS: usize = 0x0b;
const PLAYER_FLAGS: usize = 0x0c;
const STORY_FLAGS: usize = 0x0d;
const NAME: usize = 0x0e;
const NAME_LENGTH: u8 = 8;
const MESSAGE_SPEED: usize = 0x16;
const HIT_POINTS: usize = 0x17;
const MAGIC_POINTS: usize = 0x18;
const RESTART_STATUS: usize = 0x19;
// This restart status makes the game refill hit points and magic points on load.
const RESTART_REFILLS: u8 = 0x78;
const CURSED_MASK: u8 = 0xc0;
const GWAELIN_MASK: u8 = 0x03;

// The highest maximums of any level, from the game's base stat table.
const MAX_HIT_POINTS: i64 = 210;
const MAX_MAGIC_POINTS: i64 = 200;
const MAX_HELD: i64 = 6;

const ITEM_CHOICES: &[(&str, i64)] = &[
    ("None", 0),
    ("Torch", 1),
    ("Fairy Water", 2),
    ("Wings", 3),
    ("Dragon's Scale", 4),
    ("Fairy Flute", 5),
    ("Fighter's Ring", 6),
    ("Erdrick's Token", 7),
    ("Gwaelin's Love", 8),
    ("Cursed Belt", 9),
    ("Silver Harp", 10),
    ("Death Necklace", 11),
    ("Stones of Sunlight", 12),
    ("Staff of Rain", 13),
    ("Rainbow Drop", 14),
];
const WEAPON_CHOICES: &[(&str, i64)] = &[
    ("None", 0),
    ("Bamboo Pole", 1),
    ("Club", 2),
    ("Copper Sword", 3),
    ("Hand Axe", 4),
    ("Broad Sword", 5),
    ("Flame Sword", 6),
    ("Erdrick's Sword", 7),
];
const ARMOR_CHOICES: &[(&str, i64)] = &[
    ("None", 0),
    ("Clothes", 1),
    ("Leather Armor", 2),
    ("Chain Mail", 3),
    ("Half Plate", 4),
    ("Full Plate", 5),
    ("Magic Armor", 6),
    ("Erdrick's Armor", 7),
];
const SHIELD_CHOICES: &[(&str, i64)] = &[
    ("None", 0),
    ("Small Shield", 1),
    ("Large Shield", 2),
    ("Silver Shield", 3),
];
const MESSAGE_SPEED_CHOICES: &[(&str, i64)] = &[("Fast", 0), ("Normal", 1), ("Slow", 2)];

// `(id, label, record offset, bit)`
const FLAGS: [(&str, &str, usize, u8); 12] = [
    (
        "equipment.dragon_scale_worn",
        "Dragon's Scale worn",
        ITEM_FLAGS,
        4,
    ),
    (
        "equipment.fighters_ring_worn",
        "Fighter's Ring worn",
        ITEM_FLAGS,
        5,
    ),
    (
        "equipment.cursed_belt_worn",
        "Cursed Belt worn",
        ITEM_FLAGS,
        6,
    ),
    (
        "equipment.death_necklace_worn",
        "Death Necklace worn",
        ITEM_FLAGS,
        7,
    ),
    (
        "quest.hidden_stairs_found",
        "Charlock hidden stairs found",
        ITEM_FLAGS,
        2,
    ),
    (
        "quest.rainbow_bridge_built",
        "Rainbow Bridge built",
        ITEM_FLAGS,
        3,
    ),
    (
        "quest.carrying_gwaelin",
        "Carrying Gwaelin",
        PLAYER_FLAGS,
        0,
    ),
    (
        "quest.gwaelin_returned",
        "Gwaelin returned",
        PLAYER_FLAGS,
        1,
    ),
    (
        "quest.left_throne_room",
        "Left the throne room",
        PLAYER_FLAGS,
        3,
    ),
    ("quest.golem_defeated", "Golem defeated", STORY_FLAGS, 1),
    (
        "quest.dragonlord_defeated",
        "Dragonlord defeated",
        STORY_FLAGS,
        2,
    ),
    (
        "quest.green_dragon_defeated",
        "Green Dragon defeated",
        STORY_FLAGS,
        6,
    ),
];

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(
        vec![game()],
        BTreeMap::from([("name".to_string(), name_codec())]),
        false,
    )
}

fn game() -> GameDefinition {
    let mut recognized = recognized_runtime(rules::Check::new(
        "dragon_warrior_save",
        "this is not a USA Dragon Warrior save with a used slot",
        |bytes| {
            OWNER_STRINGS
                .iter()
                .any(|&at| &bytes[at..at + OWNER.len()] == OWNER)
                && (0..SLOT_COUNT).any(|slot| is_used(bytes, slot))
        },
    ));
    recognized.verifies_checksums = true;
    recognized.after_edit = (0..SLOT_COUNT).flat_map(linked_stores).collect();
    recognized.layout = Some(layout::Layout {
        groups: (0..SLOT_COUNT).map(slot_group).collect(),
    });
    GameDefinition {
        fields: (0..SLOT_COUNT).flat_map(slot_fields).collect(),
        description: "Edits the three slots of the USA cartridge save. An edit writes \
            all 10 copies of the slot with new checksums. Level and base stats are not stored: the game \
            computes them from experience and name, so a new name can change stats."
            .into(),
        runtime: recognized,
        ..GameDefinition::new(
            "dragon-warrior-nes".into(),
            "Dragon Warrior (USA)".into(),
            "nes".into(),
            8192,
        )
    }
}

fn slot_base(slot: usize) -> usize {
    SLOT_BASE + slot * SLOT_STRIDE
}

// The save stores each half of the name backwards. The logical record holds it in reading
// order, and the same swap converts an offset either way.
fn swap_name_order(offset: usize) -> usize {
    match offset.checked_sub(NAME) {
        Some(index @ 0..4) => NAME + 3 - index,
        Some(index @ 4..8) => NAME + 11 - index,
        _ => offset,
    }
}

// The game runs CRC-16 over the stored record from its last data byte down to its first.
fn record_crc(stored_byte: impl Fn(usize) -> u8) -> [u8; 2] {
    crc16_ccitt(CRC_INIT, (0..CRC_OFFSET).rev().map(stored_byte)).to_le_bytes()
}

// The game loads the first of the 10 copies whose CRC matches.
fn slot_group(slot: usize) -> layout::Group {
    let base = slot_base(slot);
    let candidates = (0..COPY_COUNT)
        .map(|copy| {
            let at = base + copy * RECORD_LENGTH;
            layout::Candidate {
                spans: (0..RECORD_LENGTH)
                    .map(|offset| layout::Span {
                        logical_offset: base + offset,
                        physical_offset: at + swap_name_order(offset),
                        length: 1,
                    })
                    .collect(),
                predicates: vec![rules::Condition::new(move |bytes| {
                    let crc = record_crc(|offset| bytes[at + offset]);
                    Ok(bytes[at + CRC_OFFSET..at + RECORD_LENGTH] == crc)
                })],
                ..Default::default()
            }
        })
        .collect();
    layout::Group {
        id: format!("slot_{}", slot + 1),
        logical_offset: base,
        logical_length: RECORD_LENGTH,
        copies: layout::Copies::Fixed { candidates },
        selection: layout::Selection::FirstValid,
        write: layout::WritePolicy::CloneSelectedToAll,
        empty: Vec::new(),
        empty_if_no_signature: false,
    }
}

fn logical_crc(bytes: &[u8], base: usize) -> [u8; 2] {
    record_crc(|offset| bytes[base + swap_name_order(offset)])
}

// True when the slot is marked used and its logical record passes its CRC.
fn is_used(bytes: &[u8], slot: usize) -> bool {
    let base = slot_base(slot);
    bytes[SLOT_FLAGS + slot] == SLOT_USED
        && bytes[base + CRC_OFFSET..base + RECORD_LENGTH] == logical_crc(bytes, base)
}

// Refuses an edit that leaves Gwaelin both carried and returned.
fn linked_stores(slot: usize) -> Vec<rules::Store> {
    let base = slot_base(slot);
    let gwaelin = base + PLAYER_FLAGS;
    let mut stores = vec![byte_store_from_original(
        gwaelin,
        None,
        move |original, bytes| {
            let conflicts = |flags: u8| flags & GWAELIN_MASK == GWAELIN_MASK;
            if conflicts(bytes[gwaelin]) && !conflicts(original[gwaelin]) {
                return Err(validation(
                    "save_gwaelin_state",
                    "Gwaelin cannot be both carried and returned to the castle",
                ));
            }
            Ok(i64::from(bytes[gwaelin]))
        },
    )];
    let hit_points = base + HIT_POINTS;
    stores.push(byte_store_from_original(
        hit_points,
        None,
        move |original, bytes| {
            let cursed = bytes[base + ITEM_FLAGS] & CURSED_MASK != 0;
            if cursed && bytes[hit_points] != original[hit_points] {
                return Err(validation(
                    "save_cursed_hit_points",
                    "a cursed hero loads with 1 hit point, so hit points cannot be changed",
                ));
            }
            Ok(i64::from(bytes[hit_points]))
        },
    ));
    // The field's `editable_when` sees the curse before the edit, which the same edit can lift.
    let magic_points = base + MAGIC_POINTS;
    stores.push(byte_store_from_original(
        magic_points,
        None,
        move |original, bytes| {
            let refills = bytes[base + RESTART_STATUS] == RESTART_REFILLS
                && bytes[base + ITEM_FLAGS] & CURSED_MASK == 0;
            if refills && bytes[magic_points] != original[magic_points] {
                return Err(validation(
                    "save_refilled_magic_points",
                    "loading the game would refill the magic points, so they cannot be changed",
                ));
            }
            Ok(i64::from(bytes[magic_points]))
        },
    ));
    stores.extend((0..2).map(|index| {
        byte_store_from_original(base + CRC_OFFSET + index, None, move |original, bytes| {
            let data = base..base + CRC_OFFSET;
            if original[data.clone()] == bytes[data] {
                return Ok(i64::from(original[base + CRC_OFFSET + index]));
            }
            Ok(i64::from(logical_crc(bytes, base)[index]))
        })
    }));
    stores
}

fn slot_fields(slot: usize) -> Vec<FieldDefinition> {
    let base = slot_base(slot);
    let number = slot + 1;
    let field = |id: &str, label: &str, offset: usize, storage: Storage| {
        let mut field = catalog_field(
            &format!("slot_{number}.{id}"),
            &format!("Slot {number}: {label}"),
            base + offset,
            storage,
        );
        field.behavior.present_when =
            Some(rules::Condition::new(move |bytes| Ok(is_used(bytes, slot))));
        field
    };
    let number_field = |id: &str, label: &str, (offset, storage), max| {
        field(id, label, offset, storage).min(0).max(max)
    };
    let choice_field = |id: &str, label: &str, offset, entries: &[(&str, i64)]| {
        field(id, label, offset, Storage::U8).choices(choices(entries))
    };

    let mut fields = vec![
        name_text(
            field("character.name", "Name", NAME, Storage::Ascii),
            NAME_LENGTH,
            NAME_LENGTH,
            "name",
        )
        .description("The first four characters set stat bonuses and penalties.".into()),
        number_field(
            "character.experience",
            "Experience",
            (EXPERIENCE, Storage::U16Le),
            0xffff,
        )
        .description("The game computes the level from this value.".into()),
        number_field("character.gold", "Gold", (GOLD, Storage::U16Le), 0xffff),
        vital_field(
            field(
                "character.hit_points",
                "Hit points",
                HIT_POINTS,
                Storage::U8,
            )
            .min(1)
            .max(MAX_HIT_POINTS),
            base,
            move |refills, _| !refills,
        ),
        vital_field(
            field(
                "character.magic_points",
                "Magic points",
                MAGIC_POINTS,
                Storage::U8,
            )
            .min(0)
            .max(MAX_MAGIC_POINTS),
            base,
            // The curse path skips the refill of magic points.
            move |refills, cursed| !refills || cursed,
        ),
        choice_field(
            "character.message_speed",
            "Message speed",
            MESSAGE_SPEED,
            MESSAGE_SPEED_CHOICES,
        ),
        number_field(
            "inventory.magic_keys",
            "Magic keys",
            (KEYS, Storage::U8),
            MAX_HELD,
        ),
        number_field("inventory.herbs", "Herbs", (HERBS, Storage::U8), MAX_HELD),
    ];
    fields.extend((0..8).map(|index| {
        let item = index + 1;
        choice_field(
            &format!("inventory.item_{item}"),
            &format!("Item {item}"),
            ITEMS + index / 2,
            ITEM_CHOICES,
        )
        .mask(if index % 2 == 0 { 0x0f } else { 0xf0 })
    }));
    fields.extend(
        [
            ("equipment.weapon", "Weapon", 0xe0, WEAPON_CHOICES),
            ("equipment.armor", "Armor", 0x1c, ARMOR_CHOICES),
            ("equipment.shield", "Shield", 0x03, SHIELD_CHOICES),
        ]
        .map(|(id, label, mask, entries)| choice_field(id, label, EQUIPMENT, entries).mask(mask)),
    );
    fields.extend(
        FLAGS.map(|(id, label, offset, bit)| field(id, label, offset, Storage::Bit).bit(bit)),
    );
    fields
}

// Makes a hit or magic point field read-only while loading the game would replace its value.
fn vital_field(
    field: FieldDefinition,
    base: usize,
    keeps_value: impl Fn(bool, bool) -> bool + Send + Sync + 'static,
) -> FieldDefinition {
    let mut field =
        field.description("Read-only while loading the game would replace this value.".into());
    field.behavior.editable_when = Some(rules::Condition::new(move |bytes| {
        Ok(keeps_value(
            bytes[base + RESTART_STATUS] == RESTART_REFILLS,
            bytes[base + ITEM_FLAGS] & CURSED_MASK != 0,
        ))
    }));
    field
}

// The name entry screen accepts only these characters. Both sources list these codes.
fn name_codec() -> text::TextCodec {
    let mut codec = with_glyphs(
        ascii_name_codec("", NAME_LENGTH.into(), 0x60, false, "name"),
        &glyph_runs(&[
            (0x0a, "abcdefghijklmnopqrstuvwxyz"),
            (0x24, "ABCDEFGHIJKLMNOPQRSTUVWXYZ"),
            (0x40, "'"),
            (0x47, ".,-"),
            (0x4b, "?!"),
            (0x4e, ")("),
            (0x60, " "),
        ]),
    );
    codec.trim_fill = true;
    // Names can hold a real `?`. Other codes MUST decode to a character no name accepts.
    codec.decode_invalid = text::DecodeInvalid::Replacement {
        character: char::REPLACEMENT_CHARACTER,
    };
    codec
}

#[cfg(test)]
mod tests {
    use super::*;

    const SLOTS: [usize; 3] = [0x68, 0x1a8, 0x2e8];

    // Bit-by-bit form of the game's routine, independent of the module.
    fn source_crc(record: &[u8]) -> [u8; 2] {
        let mut register = 0x1d1d_u16;
        for byte in record[..30].iter().rev() {
            for bit in (0..8).rev() {
                let feedback = (register >> 15) ^ u16::from((byte >> bit) & 1);
                register <<= 1;
                if feedback != 0 {
                    register ^= 0x1021;
                }
            }
        }
        register.to_le_bytes()
    }

    // Writes `record` with a fresh CRC to all 10 copies of a slot.
    fn store(bytes: &mut [u8], slot: usize, mut record: [u8; 32]) {
        let crc = source_crc(&record);
        record[30..].copy_from_slice(&crc);
        for copy in 0..10 {
            bytes[SLOTS[slot] + copy * 32..][..32].copy_from_slice(&record);
        }
    }

    fn record(bytes: &[u8], slot: usize) -> [u8; 32] {
        bytes[SLOTS[slot]..][..32].try_into().unwrap()
    }

    // Three used slots named "Ab", with restart status 0xAB.
    fn fixture() -> Vec<u8> {
        let mut bytes = vec![0; 8192];
        bytes[0x35..0x38].fill(0xc8);
        bytes[0x3b..0x45].copy_from_slice(b"KEN MASUTA");
        bytes[0x428..0x432].copy_from_slice(b"KEN MASUTA");
        for slot in 0..3 {
            let mut record = [0; 32];
            record[0x0e..0x16].copy_from_slice(&[0x60, 0x60, 0x0b, 0x24, 0x60, 0x60, 0x60, 0x60]);
            record[0x17] = 10;
            record[0x19] = 0xab;
            record[0x1a..0x1e].fill(0xc8);
            store(&mut bytes, slot, record);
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

    fn run(bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, 0, &input(bytes), edits)
    }

    fn fields(bytes: &[u8]) -> Vec<SaveField> {
        let (handler, identity) = test_handler(schemas, 0);
        handler.parse(&input(bytes), &identity).unwrap().fields
    }

    fn field(bytes: &[u8], id: &str) -> SaveField {
        fields(bytes).into_iter().find(|f| f.id == id).unwrap()
    }

    fn number(value: u32) -> SaveValue {
        SaveValue::U32(value)
    }

    fn choice(name: &str) -> SaveValue {
        SaveValue::Enum(name.into())
    }

    fn text(value: &str) -> SaveValue {
        SaveValue::Text(value.into())
    }

    fn flag(value: bool) -> SaveValue {
        SaveValue::Bool(value)
    }

    fn recognized(bytes: &[u8]) -> bool {
        let (handler, _) = test_handler(schemas, 0);
        matches!(
            handler.recognize(&input(bytes)).outcome,
            SaveRecognitionOutcome::Recognized { .. }
        )
    }

    #[test]
    fn every_field_writes_its_source_bytes_to_all_ten_copies() {
        let on = |bit: u8| vec![(0x0b, 1 << bit)];
        let player = |bit: u8| vec![(0x0c, 1 << bit)];
        let story = |bit: u8| vec![(0x0d, 1 << bit)];
        // `(field, value, [(record offset, stored byte)])`
        type Case = (&'static str, SaveValue, Vec<(usize, u8)>);
        let table: Vec<Case> = vec![
            (
                "character.name",
                text("Z"),
                vec![(0x11, 0x3d), (0x10, 0x60)],
            ),
            (
                "character.experience",
                number(65535),
                vec![(0x00, 0xff), (0x01, 0xff)],
            ),
            (
                "character.gold",
                number(65535),
                vec![(0x02, 0xff), (0x03, 0xff)],
            ),
            ("character.hit_points", number(1), vec![(0x17, 1)]),
            ("character.hit_points", number(210), vec![(0x17, 210)]),
            ("character.magic_points", number(200), vec![(0x18, 200)]),
            ("character.message_speed", choice("Slow"), vec![(0x16, 2)]),
            ("inventory.magic_keys", number(6), vec![(0x08, 6)]),
            ("inventory.herbs", number(6), vec![(0x09, 6)]),
            ("inventory.item_1", choice("Torch"), vec![(0x04, 0x01)]),
            (
                "inventory.item_2",
                choice("Rainbow Drop"),
                vec![(0x04, 0xe0)],
            ),
            ("inventory.item_3", choice("Wings"), vec![(0x05, 0x03)]),
            ("inventory.item_4", choice("Wings"), vec![(0x05, 0x30)]),
            ("inventory.item_5", choice("Wings"), vec![(0x06, 0x03)]),
            ("inventory.item_6", choice("Wings"), vec![(0x06, 0x30)]),
            ("inventory.item_7", choice("Wings"), vec![(0x07, 0x03)]),
            (
                "inventory.item_8",
                choice("Staff of Rain"),
                vec![(0x07, 0xd0)],
            ),
            (
                "equipment.weapon",
                choice("Erdrick's Sword"),
                vec![(0x0a, 0xe0)],
            ),
            (
                "equipment.armor",
                choice("Erdrick's Armor"),
                vec![(0x0a, 0x1c)],
            ),
            (
                "equipment.shield",
                choice("Silver Shield"),
                vec![(0x0a, 0x03)],
            ),
            ("equipment.dragon_scale_worn", flag(true), on(4)),
            ("equipment.fighters_ring_worn", flag(true), on(5)),
            ("equipment.cursed_belt_worn", flag(true), on(6)),
            ("equipment.death_necklace_worn", flag(true), on(7)),
            ("quest.hidden_stairs_found", flag(true), on(2)),
            ("quest.rainbow_bridge_built", flag(true), on(3)),
            ("quest.carrying_gwaelin", flag(true), player(0)),
            ("quest.gwaelin_returned", flag(true), player(1)),
            ("quest.left_throne_room", flag(true), player(3)),
            ("quest.golem_defeated", flag(true), story(1)),
            ("quest.dragonlord_defeated", flag(true), story(2)),
            ("quest.green_dragon_defeated", flag(true), story(6)),
        ];
        let original = fixture();
        for slot in 0..3 {
            for (name, value, stored) in &table {
                let id = format!("slot_{}.{name}", slot + 1);
                let edited = run(&original, &[(&id, value.clone())]).unwrap();
                let mut expected = original.clone();
                let mut changed = record(&original, slot);
                for &(offset, byte) in stored {
                    changed[offset] = byte;
                }
                store(&mut expected, slot, changed);
                assert_eq!(
                    changed_offsets(&expected, &edited),
                    [] as [usize; 0],
                    "{id}"
                );
                assert_eq!(field(&edited, &id).value, *value, "{id}");
            }
        }
        assert_eq!(fields(&original).len(), 3 * 31);
    }

    #[test]
    fn numbers_accept_their_minimum_and_refuse_values_past_a_limit() {
        let original = fixture();
        for (name, min, max) in [
            ("character.experience", 0, 65535),
            ("character.gold", 0, 65535),
            ("character.hit_points", 1, 210),
            ("character.magic_points", 0, 200),
            ("inventory.magic_keys", 0, 6),
            ("inventory.herbs", 0, 6),
        ] {
            let id = format!("slot_1.{name}");
            let full = run(&original, &[(&id, number(max))]).unwrap();
            let low = run(&full, &[(&id, number(min))]).unwrap();
            assert_eq!(field(&low, &id).value, number(min), "{id}");
            let mut refused = vec![max + 1];
            refused.extend(min.checked_sub(1));
            for value in refused {
                let code = test_error_code(run(&original, &[(&id, number(value))]));
                assert_eq!(code, "save_value_range", "{id} {value}");
            }
        }
        for name in ["inventory.item_1", "equipment.shield"] {
            let id = format!("slot_1.{name}");
            let code = test_error_code(run(&original, &[(&id, choice("raw:15"))]));
            assert_eq!(code, "save_value_choice", "{id}");
        }
    }

    #[test]
    fn stored_values_outside_a_limit_survive_and_accept_a_new_value() {
        let mut original = fixture();
        let mut odd = record(&original, 0);
        odd[0x04] = 0x1f;
        odd[0x08] = 200;
        odd[0x16] = 9;
        odd[0x17] = 255;
        store(&mut original, 0, odd);
        let edited = run(&original, &[("slot_1.character.gold", number(5))]).unwrap();
        for offset in [0x04, 0x08, 0x16, 0x17] {
            assert_eq!(record(&edited, 0)[offset], odd[offset]);
        }
        let repaired = run(
            &original,
            &[
                ("slot_1.inventory.item_1", choice("None")),
                ("slot_1.inventory.magic_keys", number(1)),
                ("slot_1.character.message_speed", choice("Fast")),
                ("slot_1.character.hit_points", number(20)),
            ],
        )
        .unwrap();
        let fixed = record(&repaired, 0);
        assert_eq!(
            [fixed[0x04], fixed[0x08], fixed[0x16], fixed[0x17]],
            [0x10, 1, 0, 20]
        );
    }

    #[test]
    fn hit_and_magic_points_are_read_only_while_loading_would_replace_them() {
        const READ_ONLY: Option<&str> = Some("save_field_read_only");
        const CURSED: Option<&str> = Some("save_cursed_hit_points");
        // `(restart status, item flags, hit points refusal, magic points refusal)`
        for (status, flags, hit, magic) in [
            (0xab, 0x00, None, None),
            (0x78, 0x00, READ_ONLY, READ_ONLY),
            (0xab, 0x40, CURSED, None),
            (0xab, 0x80, CURSED, None),
            (0x78, 0x40, READ_ONLY, None),
        ] {
            let mut bytes = fixture();
            let mut changed = record(&bytes, 0);
            changed[0x19] = status;
            changed[0x0b] = flags;
            store(&mut bytes, 0, changed);
            for (name, offset, refusal) in
                [("hit_points", 0x17, hit), ("magic_points", 0x18, magic)]
            {
                let id = format!("slot_1.character.{name}");
                let editable = refusal != READ_ONLY;
                assert_eq!(
                    field(&bytes, &id).editable,
                    editable,
                    "{status:x} {flags:x}"
                );
                let result = run(&bytes, &[(&id, number(7))]);
                match refusal {
                    Some(code) => assert_eq!(test_error_code(result), code, "{id} {flags:x}"),
                    None => assert_eq!(record(&result.unwrap(), 0)[offset], 7, "{id}"),
                }
            }
        }
    }

    #[test]
    fn hit_points_follow_the_curse_of_the_edited_save() {
        let belt = "slot_1.equipment.cursed_belt_worn";
        let points = ("slot_1.character.hit_points", number(7));
        let original = fixture();
        let code = test_error_code(run(&original, &[(belt, flag(true)), points.clone()]));
        assert_eq!(code, "save_cursed_hit_points");
        let cursed = run(&original, &[(belt, flag(true))]).unwrap();
        assert_eq!(record(&cursed, 0)[0x0b], 0x40);
        let lifted = run(&cursed, &[(belt, flag(false)), points]).unwrap();
        assert_eq!([record(&lifted, 0)[0x0b], record(&lifted, 0)[0x17]], [0, 7]);
    }

    #[test]
    fn magic_points_follow_the_curse_of_the_edited_save() {
        let lift = ("slot_1.equipment.cursed_belt_worn", flag(false));
        let points = ("slot_1.character.magic_points", number(7));
        let cursed = |status| {
            let mut bytes = fixture();
            let mut changed = record(&bytes, 0);
            changed[0x19] = status;
            changed[0x0b] = 0x40;
            store(&mut bytes, 0, changed);
            bytes
        };
        let refills = cursed(0x78);
        let code = test_error_code(run(&refills, &[lift.clone(), points.clone()]));
        assert_eq!(code, "save_refilled_magic_points");
        let kept = run(&refills, std::slice::from_ref(&points)).unwrap();
        assert_eq!([record(&kept, 0)[0x0b], record(&kept, 0)[0x18]], [0x40, 7]);
        let lifted = run(&refills, std::slice::from_ref(&lift)).unwrap();
        assert_eq!(record(&lifted, 0)[0x0b], 0);
        let normal = run(&cursed(0xab), &[lift, points]).unwrap();
        assert_eq!([record(&normal, 0)[0x0b], record(&normal, 0)[0x18]], [0, 7]);
    }

    #[test]
    fn gwaelin_cannot_be_newly_both_carried_and_returned() {
        let carried = ("slot_2.quest.carrying_gwaelin", flag(true));
        let returned = ("slot_2.quest.gwaelin_returned", flag(true));
        let original = fixture();
        let code = test_error_code(run(&original, &[carried.clone(), returned.clone()]));
        assert_eq!(code, "save_gwaelin_state");

        let mut both = original.clone();
        let mut odd = record(&both, 1);
        odd[0x0c] = 0x03;
        store(&mut both, 1, odd);
        let edited = run(&both, &[("slot_2.character.gold", number(5))]).unwrap();
        assert_eq!(record(&edited, 1)[0x0c], 0x03);
    }

    #[test]
    fn the_first_valid_copy_is_read_and_cloned_over_damaged_ones() {
        let mut bytes = fixture();
        // Copies 0 and 1 fail their CRC; copy 2 holds 7 gold and copy 3 holds 9.
        bytes[0x68 + 0x02] = 1;
        bytes[0x68 + 32 + 0x02] = 2;
        for (copy, gold) in [(2, 7), (3, 9)] {
            let mut other = record(&fixture(), 0);
            other[0x02] = gold;
            let crc = source_crc(&other);
            other[30..].copy_from_slice(&crc);
            bytes[0x68 + copy * 32..][..32].copy_from_slice(&other);
        }
        assert_eq!(field(&bytes, "slot_1.character.gold").value, number(7));
        assert_eq!(run(&bytes, &[]).unwrap(), bytes);
        let same = [("slot_1.character.gold", number(7))];
        assert_eq!(run(&bytes, &same).unwrap(), bytes);
        let other_slot = run(&bytes, &[("slot_2.character.gold", number(5))]).unwrap();
        assert_eq!(&other_slot[0x68..0x1a8], &bytes[0x68..0x1a8]);

        let edited = run(&bytes, &[("slot_1.inventory.herbs", number(2))]).unwrap();
        for copy in 1..10 {
            assert_eq!(edited[0x68 + copy * 32..][..32], edited[0x68..][..32]);
        }
        assert_eq!([edited[0x68 + 0x02], edited[0x68 + 0x09]], [7, 2]);
        assert_eq!(edited[0x68 + 30..][..2], source_crc(&record(&edited, 0)));
    }

    #[test]
    fn unused_and_damaged_slots_show_no_fields_and_block_nothing_else() {
        let mut unused = fixture();
        unused[0x36] = 0;
        let mut damaged = fixture();
        for copy in 0..10 {
            damaged[0x1a8 + copy * 32] ^= 1;
        }
        for bytes in [unused, damaged] {
            assert!(recognized(&bytes));
            assert!(fields(&bytes).iter().all(|f| !f.id.starts_with("slot_2.")));
            let code = test_error_code(run(&bytes, &[("slot_2.character.gold", number(5))]));
            assert_eq!(code, "save_field_unknown");
            let edited = run(&bytes, &[("slot_3.character.gold", number(5))]).unwrap();
            assert_eq!(&edited[..0x2e8], &bytes[..0x2e8]);
            assert_eq!(&edited[0x428..], &bytes[0x428..]);
        }
    }

    #[test]
    fn recognition_needs_the_owner_string_and_a_used_valid_slot() {
        let original = fixture();
        assert!(recognized(&original));
        for at in [0x3b, 0x428] {
            let mut one_string = original.clone();
            one_string[at] = 0;
            assert!(recognized(&one_string), "{at:x}");
        }
        let mut no_string = original.clone();
        no_string[0x3b] = 0;
        no_string[0x428] = 0;
        let mut no_used_slot = original.clone();
        no_used_slot[0x35..0x38].fill(0);
        let mut no_valid_copy = original.clone();
        for slot in SLOTS {
            for copy in 0..10 {
                no_valid_copy[slot + copy * 32] ^= 1;
            }
        }
        let cases = [
            (no_string, "dragon_warrior_save"),
            (no_used_slot, "dragon_warrior_save"),
            (no_valid_copy, "save_integrity_invalid"),
            (vec![0; 8192], "save_integrity_invalid"),
            (vec![0xff; 8192], "save_integrity_invalid"),
            (original[..8191].to_vec(), "save_wrong_size"),
            ([original.clone(), vec![0]].concat(), "save_wrong_size"),
        ];
        for (index, (bytes, expected)) in cases.iter().enumerate() {
            assert!(!recognized(bytes), "case {index}");
            let code = test_error_code(run(bytes, &[("slot_1.character.gold", number(5))]));
            assert_eq!(code, *expected, "case {index}");
        }
    }

    #[test]
    fn names_of_every_length_are_padded_and_stored_in_two_reversed_halves() {
        let original = fixture();
        let id = "slot_1.character.name";
        assert_eq!(field(&original, id).value, text("Ab"));
        for length in 0..=8 {
            let name = &"ABCDEFGH"[..length];
            let edited = run(&original, &[(id, text(name))]).unwrap();
            let mut expected = [0x60; 8];
            for (index, code) in (0x24..).take(length).enumerate() {
                expected[[3, 2, 1, 0, 7, 6, 5, 4][index]] = code;
            }
            assert_eq!(edited[0x68 + 0x0e..][..8], expected, "{name}");
            assert_eq!(field(&edited, id).value, text(name));
        }
        let symbols = run(&original, &[(id, text("z '.,-?!"))]).unwrap();
        let brackets = run(&original, &[(id, text(")("))]).unwrap();
        assert_eq!(
            symbols[0x68 + 0x0e..][..8],
            [0x47, 0x40, 0x60, 0x23, 0x4c, 0x4b, 0x49, 0x48]
        );
        assert_eq!(brackets[0x68 + 0x10..][..2], [0x4f, 0x4e]);
        for (name, code) in [
            ("ABCDEFGHI", "save_name_length"),
            ("A1", "save_name_charset"),
            ("A_", "save_name_charset"),
            ("A\u{fffd}", "save_name_charset"),
        ] {
            assert_eq!(test_error_code(run(&original, &[(id, text(name))])), code);
        }
    }

    #[test]
    fn unknown_name_codes_read_as_replacement_characters_and_are_preserved() {
        let mut bytes = fixture();
        let mut odd = record(&bytes, 0);
        odd[0x11] = 0x01;
        store(&mut bytes, 0, odd);
        let name = field(&bytes, "slot_1.character.name").value;
        assert_eq!(name, text("\u{fffd}b"));
        let edited = run(&bytes, &[("slot_1.character.gold", number(5))]).unwrap();
        assert_eq!(record(&edited, 0)[0x0e..0x16], odd[0x0e..0x16]);
    }
}
