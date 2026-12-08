use super::rules::{Check, Condition, ReadValue, Scalar, Store};
use super::*;

// The slot layout, location encoding, item and spirit tables, and option values MUST follow this MIT-licensed source.
// https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/holy-magic-century/saveEditor
// The game saves one slot per Controller Pak note. The schema reads every note of the region serial
// joined in note-table order, so a raw image is those notes back to back (16 slots of 0x200 bytes).
// The game keeps no checksum, so none is verified or repaired. Hidden chest flags and both spirit flag sets are not exposed.
// With the 150 inventory fields, 16 slots of them would exceed the 4096-field schema limit.
const SLOTS: usize = 16;
const SLOT_SIZE: usize = 0x200;
const SAVE_SIZE: usize = SLOTS * SLOT_SIZE;
const LOCATION_HIGH: usize = 0x3c;
const LOCATION_LOW: usize = 0x40;
const INVENTORY: usize = 0xb0;
const INVENTORY_SLOTS: usize = 150;
const SAVE_FORMAT: &str = "n64_controller_pak_32k";

const REGIONS: [(&str, &str, &str); 5] = [
    ("europe", "Europe", "NETP"),
    ("usa", "USA", "NETE"),
    ("japan", "Japan", "NETJ"),
    ("france", "France", "NETF"),
    ("germany", "Germany", "NETD"),
];

// Id, label, offset, storage, maximum (none for the full range).
const STATS: [(&str, &str, usize, Storage, Option<i64>); 15] = [
    ("defense", "Defense", 0xe, Storage::U16Be, Some(255)),
    ("agility", "Agility", 0xc, Storage::U16Be, Some(255)),
    ("fire", "Fire element", 0x24, Storage::U8, Some(50)),
    ("earth", "Earth element", 0x25, Storage::U8, Some(50)),
    ("water", "Water element", 0x26, Storage::U8, Some(50)),
    ("wind", "Wind element", 0x27, Storage::U8, Some(50)),
    (
        "experience_hp",
        "Experience: HP",
        0x28,
        Storage::U16Be,
        None,
    ),
    (
        "experience_mp",
        "Experience: MP",
        0x2a,
        Storage::U16Be,
        None,
    ),
    (
        "experience_defense",
        "Experience: Defense",
        0x2e,
        Storage::U16Be,
        None,
    ),
    (
        "experience_agility",
        "Experience: Agility",
        0x2c,
        Storage::U16Be,
        None,
    ),
    (
        "experience_elements",
        "Experience: Elements",
        0x10,
        Storage::U16Be,
        None,
    ),
    ("current_hp", "HP", 0x4, Storage::U16Be, None),
    ("max_hp", "Maximum HP", 0x6, Storage::U16Be, Some(500)),
    ("current_mp", "MP", 0x8, Storage::U16Be, None),
    ("max_mp", "Maximum MP", 0xa, Storage::U16Be, Some(500)),
];
const CURRENT_HP: usize = 0x4;
const MAX_HP: usize = 0x6;
const CURRENT_MP: usize = 0x8;
const MAX_MP: usize = 0xa;

const ITEMS: [(&str, i64); 27] = [
    ("Spirit Light", 0x0),
    ("Fresh Bread", 0x1),
    ("Honey Bread", 0x2),
    ("Healing Potion", 0x3),
    ("Dragon's Potion", 0x4),
    ("Dew Drop", 0x5),
    ("Mint Leaves", 0x6),
    ("Heroes Drink", 0x7),
    ("Silent Flute", 0x8),
    ("Celine's Bell", 0x9),
    ("Replica", 0xa),
    ("Giant's Shoes", 0xb),
    ("Silver Amulet", 0xc),
    ("Golden Amulet", 0xd),
    ("White Wings", 0xe),
    ("Yellow Wings", 0xf),
    ("Blue Wings", 0x10),
    ("Green Wings", 0x11),
    ("Red Wings", 0x12),
    ("Black Wings", 0x13),
    ("Earth Orb", 0x14),
    ("Wind Jade", 0x15),
    ("Water Jewel", 0x16),
    ("Fire Ruby", 0x17),
    ("Eletale's Book", 0x18),
    ("Dark Gaol Key", 0x19),
    ("-", 0xff),
];

// Listed in the upstream display order.
const LOCATIONS: [(&str, i64); 17] = [
    ("Melrode Inn", 0xf05),
    ("Dondoran Inn", 0x1007),
    ("Dondoran Flats Inn", 0x100f),
    ("Larapool Inn", 0x1100),
    ("West Carmagh Inn", 0x1206),
    ("Cull Hazard Cottage", 0x1207),
    ("Normoon Inn", 0x1405),
    ("Seagoing Ship", 0x1903),
    ("Epona's Cottage", 0x1a03),
    ("Limelin Wharf", 0x1616),
    ("Limelin Inn", 0x160e),
    ("Dindom Dries Hut", 0x1713),
    ("Greenoch Inn", 0x1700),
    ("Baragoon Moor House", 0x1716),
    ("Brannoch Inn", 0x1708),
    ("Brannoch Castle", 0x1e0f),
    ("Floating Monastery", 0xf0d),
];

const BOSSES: [&str; 8] = [
    "Solvaring",
    "Zelse",
    "Nepty",
    "Shilf",
    "Fargo",
    "Guilty",
    "Beigis",
    "Mammon",
];

fn u32_be(bytes: &[u8], offset: usize) -> u32 {
    u32::from_be_bytes(bytes[offset..offset + 4].try_into().unwrap())
}

/// The upstream editor joins the two words as `(high << 8) | low`.
fn location_id(bytes: &[u8], base: usize) -> i64 {
    i64::from((u32_be(bytes, base + LOCATION_HIGH) << 8) | u32_be(bytes, base + LOCATION_LOW))
}

/// Writes the low word first: the field write put the whole location id in the high word.
fn location_stores(base: usize) -> Vec<Store> {
    let word = |offset| Scalar {
        offset: base + offset,
        storage: Storage::U32Be,
        mask: None,
    };
    vec![
        Store {
            when: None,
            destination: word(LOCATION_LOW),
            value: ReadValue::new(move |bytes| {
                Ok(i64::from(u32_be(bytes, base + LOCATION_HIGH) & 0xff))
            }),
        },
        Store {
            when: None,
            destination: word(LOCATION_HIGH),
            value: ReadValue::new(move |bytes| {
                Ok(i64::from(u32_be(bytes, base + LOCATION_HIGH) >> 8))
            }),
        },
    ]
}

struct Slot {
    base: usize,
    number: usize,
}

impl Slot {
    /// A slot is used when its note exists; the notes join over zero padding.
    fn when_used(&self) -> Condition {
        OccupiedSlot {
            base: self.base,
            number: self.number,
            size: SLOT_SIZE,
        }
        .when_occupied()
    }

    fn field(&self, id: &str, label: &str, offset: usize, storage: Storage) -> FieldDefinition {
        let (base, number) = (self.base, self.number);
        let mut field = catalog_field(
            &format!("slot_{number}.{id}"),
            &format!("Slot {number}: {label}"),
            base + offset,
            storage,
        );
        field.behavior.present_when = Some(self.when_used());
        field
    }

    fn choice(
        &self,
        id: &str,
        label: &str,
        (offset, storage): (usize, Storage),
        entries: &[(&str, i64)],
    ) -> FieldDefinition {
        let max = entries.iter().map(|(_, value)| *value).max().unwrap_or(0);
        self.field(id, label, offset, storage)
            .choices(choices(entries))
            .min(0)
            .max(max)
    }

    fn bit_field(&self, id: &str, label: &str, (offset, bit): (usize, u8)) -> FieldDefinition {
        self.field(id, label, offset, Storage::Bit).bit(bit)
    }

    fn status_fields(&self) -> Vec<FieldDefinition> {
        let mut fields = vec![
            // The two upstream playtime fields show hours (0 to 99) and minutes (0 to 59) of this one counter.
            self.field(
                "playtime_minutes",
                "Playtime in minutes (99:59 at most)",
                0x38,
                Storage::U16Be,
            )
            .max(99 * 60 + 59),
            self.field("days", "Days", 0x3a, Storage::U16Be)
                .min(1)
                .max(999),
        ];
        for (id, label, offset, storage, max) in STATS {
            let mut field = self.field(id, label, offset, storage);
            if let Some(max) = max {
                field = field.max(max);
            }
            fields.push(if id == "current_hp" || id == "max_hp" {
                field.min(1)
            } else {
                field
            });
        }
        fields
    }

    fn location_field(&self) -> FieldDefinition {
        let base = self.base;
        let mut field = self.choice(
            "location",
            "Location",
            (LOCATION_HIGH, Storage::U32Be),
            &LOCATIONS,
        );
        field.behavior.read = Some(ReadValue::new(move |bytes| Ok(location_id(bytes, base))));
        field.behavior.on_edit = location_stores(base);
        field
    }

    fn inventory_fields(&self) -> Vec<FieldDefinition> {
        (0..INVENTORY_SLOTS)
            .map(|index| {
                self.choice(
                    &format!("item_{}", index + 1),
                    &format!("Item {}", index + 1),
                    (INVENTORY + index, Storage::U8),
                    &ITEMS,
                )
            })
            .collect()
    }

    /// Mammon's flag is read-only in the template.
    fn boss_fields(&self) -> Vec<FieldDefinition> {
        BOSSES
            .iter()
            .enumerate()
            .map(|(bit, name)| {
                let id = name.to_lowercase();
                self.bit_field(
                    &format!("defeated_{id}"),
                    &format!("Defeated: {name}"),
                    (0x147, bit as u8),
                )
                .editable(*name != "Mammon")
            })
            .collect()
    }

    fn option_fields(&self) -> Vec<FieldDefinition> {
        vec![
            self.choice(
                "message",
                "Message",
                (0x62, Storage::U8),
                &[("4", 0), ("3", 1), ("2", 2), ("1", 3), ("0", 4)],
            ),
            self.choice(
                "bgm",
                "BGM",
                (0x63, Storage::U8),
                &[("0", 0), ("1", 1), ("2", 2), ("3", 3), ("4", 4)],
            ),
        ]
    }

    fn fields(&self) -> Vec<FieldDefinition> {
        let mut fields = self.status_fields();
        fields.push(self.location_field());
        fields.extend(self.inventory_fields());
        fields.extend(self.boss_fields());
        fields.extend(self.option_fields());
        fields
    }

    /// The template links each current value to its maximum.
    fn capacity_check(&self) -> Check {
        let base = self.base;
        let scalar = |offset| Scalar {
            offset: base + offset,
            storage: Storage::U16Be,
            mask: None,
        };
        Check {
            when: Some(self.when_used()),
            ..capacity_check(
                format!(
                    "Holy Magic Century slot {} HP or MP exceeds its maximum.",
                    self.number
                ),
                vec![
                    (scalar(CURRENT_HP), scalar(MAX_HP)),
                    (scalar(CURRENT_MP), scalar(MAX_MP)),
                ],
            )
        }
    }
}

fn game(region: &(&str, &str, &'static str)) -> GameDefinition {
    let (id, name, serial) = region;
    let slots: Vec<Slot> = (0..SLOTS)
        .map(|index| Slot {
            base: index * SLOT_SIZE,
            number: index + 1,
        })
        .collect();
    GameDefinition {
        fields: slots.iter().flat_map(Slot::fields).collect(),
        description: "Edits the status, location, inventory, bosses, and options of each used slot in a Controller Pak or in its notes joined into a raw image. Unused slots show no fields. The game stores no checksum. The chest and spirit flags are unsupported. Requires a game-made template.".into(),
        runtime: runtime::Runtime {
            checks: vec![Check {
                when: None,
                assert: Condition::new(|bytes| Ok(bytes.iter().any(|byte| *byte != 0))),
                code: "holy_magic_century_no_slot".into(),
                message: "The save has no used Holy Magic Century slot.".into(),
                section_id: None,
                warning: None,
            }],
            edit_checks: slots.iter().map(Slot::capacity_check).collect(),
            controller_pak: Some((*serial).into()),
            controller_pak_slots: Some(runtime::PakSlots {
                note_size: SLOT_SIZE,
                skip_other_sizes: true,
            }),
            save_format: Some(SAVE_FORMAT.into()),
            ..Default::default()
        },
        ..GameDefinition::new(
            format!("holy-magic-century-controller-pak-{id}"),
            format!("Holy Magic Century (Controller Pak, {name})"),
            "nintendo-64".into(),
            SAVE_SIZE,
        )
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    // The region note serial identifies the game, so a pak is recognized unselected.
    build(REGIONS.iter().map(game).collect(), BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::save::schema::controller_pak::{ControllerPakNote, test_support::pak};

    const SERIAL: &str = "NETE";
    const OTHER_SERIAL: &str = "OTHR";
    const SECOND_NOTE_PAGES: [usize; 2] = [6, 31];
    const NOTES: [(&str, &[usize]); 4] = [
        (OTHER_SERIAL, &[5, 8]),
        (SERIAL, &[9, 30]),
        // A note of another length with the same serial is not a slot.
        (SERIAL, &[10, 11, 12]),
        (SERIAL, &SECOND_NOTE_PAGES),
    ];

    /// Two used slots over zero padding, as the notes join.
    fn image() -> Vec<u8> {
        let mut image = vec![0u8; SAVE_SIZE];
        for slot in 0..2 {
            let base = slot * SLOT_SIZE;
            for (index, byte) in image[base..base + SLOT_SIZE].iter_mut().enumerate() {
                *byte = (index * 5 + slot) as u8;
            }
            // Game-made slots start with zero bytes, as in the upstream USA test save.
            image[base..base + 4].fill(0);
            image[base + CURRENT_HP..base + CURRENT_HP + 2].copy_from_slice(&40u16.to_be_bytes());
            image[base + MAX_HP..base + MAX_HP + 2].copy_from_slice(&100u16.to_be_bytes());
            image[base + CURRENT_MP..base + CURRENT_MP + 2].copy_from_slice(&5u16.to_be_bytes());
            image[base + MAX_MP..base + MAX_MP + 2].copy_from_slice(&50u16.to_be_bytes());
            image[base + LOCATION_HIGH..base + LOCATION_HIGH + 4]
                .copy_from_slice(&0x10u32.to_be_bytes());
            image[base + LOCATION_LOW..base + LOCATION_LOW + 4]
                .copy_from_slice(&7u32.to_be_bytes());
            image[base + 0x62] = 1;
            image[base + 0xb0] = 0x19;
        }
        image
    }

    fn pak_with(image: &[u8]) -> Vec<u8> {
        let empty = pak(&NOTES);
        ControllerPakNote::write_all(&slot_notes(&empty), &empty, &image[..2 * SLOT_SIZE]).unwrap()
    }

    fn handler() -> SchemaSaveHandler {
        schemas().remove(1)
    }

    fn input(bytes: Vec<u8>) -> SaveDetectionInput {
        SaveDetectionInput {
            bytes,
            selected_game: Some("holy-magic-century-controller-pak-usa".into()),
            rom_sha1: None,
        }
    }

    fn edit(field: &str, value: SaveValue) -> SaveEdit {
        SaveEdit {
            field: field.into(),
            value,
        }
    }

    fn apply(bytes: &[u8], edits: &[SaveEdit]) -> Result<Option<Vec<u8>>> {
        let handler = handler();
        let game = handler.definitions().remove(0).identity;
        Ok(handler
            .apply(&input(bytes.to_vec()), &game, edits, false)?
            .bytes)
    }

    fn fields(bytes: &[u8]) -> Result<Vec<SaveField>> {
        let handler = handler();
        let game = handler.definitions().remove(0).identity;
        Ok(handler.parse(&input(bytes.to_vec()), &game)?.fields)
    }

    fn value(bytes: &[u8], field: &str) -> SaveValue {
        fields(bytes)
            .unwrap()
            .into_iter()
            .find(|candidate| candidate.id == field)
            .unwrap_or_else(|| panic!("{field} is missing"))
            .value
    }

    fn error_code(result: Result<Option<Vec<u8>>>) -> String {
        match result {
            Err(RomWeaverError::ValidationCode(error)) => error.code().to_owned(),
            other => panic!("expected a validation code error, got {other:?}"),
        }
    }

    /// The slot notes of a pak joined in note-table order.
    fn joined(pak: &[u8]) -> Vec<u8> {
        slot_notes(pak)
            .iter()
            .flat_map(|note| note.read(pak))
            .collect()
    }

    fn slot_notes(pak: &[u8]) -> Vec<ControllerPakNote> {
        let mut notes = ControllerPakNote::find_all(pak, SERIAL).expect("the pak lists the notes");
        notes.retain(|note| note.len() == SLOT_SIZE);
        notes
    }

    #[test]
    fn five_regional_profiles_use_their_note_serials() {
        let ids: Vec<_> = schemas()
            .iter()
            .map(|handler| handler.definitions().remove(0))
            .map(|definition| (definition.identity.id, definition.supported_save_sizes))
            .collect();
        assert_eq!(ids.len(), 5);
        assert_eq!(ids[1].0, "holy-magic-century-controller-pak-usa");
        assert!(
            ids.iter()
                .all(|(_, sizes)| *sizes == [SAVE_SIZE as u32, 0x8000])
        );
    }

    #[test]
    fn a_pak_note_serial_is_recognized_without_a_selection_but_a_raw_image_is_not() {
        let handler = handler();
        let unselected = |bytes: Vec<u8>| SaveDetectionInput {
            selected_game: None,
            ..input(bytes)
        };
        let recognized = handler.recognize(&unselected(pak_with(&image())));
        let SaveRecognitionOutcome::Recognized { candidate } = recognized.outcome else {
            panic!("a pak with the note serial must be recognized");
        };
        assert_eq!(
            candidate.identity.id,
            "holy-magic-century-controller-pak-usa"
        );
        assert_eq!(candidate.confidence, SaveRecognitionConfidence::High);
        // The same bytes without the note carry no evidence of the game.
        let raw = handler.recognize(&unselected(image()));
        assert!(matches!(
            raw.outcome,
            SaveRecognitionOutcome::Unsupported { .. }
        ));
        // Another region's note serial does not name this profile.
        let other = pak(&[(OTHER_SERIAL, &[5, 8])]);
        assert!(matches!(
            handler.recognize(&unselected(other)).outcome,
            SaveRecognitionOutcome::Unsupported { .. }
        ));
    }

    #[test]
    fn a_raw_image_and_a_fragmented_pak_load_the_same_used_slots() {
        let image = image();
        let pak = pak_with(&image);
        assert_eq!(joined(&pak), image[..2 * SLOT_SIZE]);
        let from_raw = fields(&image).unwrap();
        assert_eq!(fields(&pak).unwrap(), from_raw);
        let ids: Vec<_> = from_raw.iter().map(|field| field.id.as_str()).collect();
        assert!(ids.contains(&"slot_1.max_hp") && ids.contains(&"slot_2.max_hp"));
        assert!(!ids.iter().any(|id| id.starts_with("slot_3.")));
        assert_eq!(value(&pak, "slot_2.max_hp"), SaveValue::U32(100));
        assert_eq!(
            value(&pak, "slot_1.location"),
            SaveValue::Enum("Dondoran Inn".into())
        );
        assert_eq!(
            value(&pak, "slot_1.item_1"),
            SaveValue::Enum("Dark Gaol Key".into())
        );
    }

    #[test]
    fn edits_round_trip_and_leave_other_pak_bytes() {
        let image = image();
        let pak = pak_with(&image);
        let edits = [
            edit("slot_2.location", SaveValue::Enum("Limelin Inn".into())),
            edit("slot_2.current_hp", SaveValue::U32(99)),
            edit("slot_1.item_3", SaveValue::Enum("Fresh Bread".into())),
            edit("slot_1.defeated_zelse", SaveValue::Bool(true)),
            edit("slot_1.message", SaveValue::Enum("0".into())),
            edit("slot_1.days", SaveValue::U32(999)),
        ];
        let edited = apply(&pak, &edits).unwrap().unwrap();
        let mut expected = image[..2 * SLOT_SIZE].to_vec();
        let base = SLOT_SIZE;
        expected[base + LOCATION_HIGH..base + LOCATION_HIGH + 4]
            .copy_from_slice(&0x16u32.to_be_bytes());
        expected[base + LOCATION_LOW..base + LOCATION_LOW + 4]
            .copy_from_slice(&0xeu32.to_be_bytes());
        expected[base + CURRENT_HP..base + CURRENT_HP + 2].copy_from_slice(&99u16.to_be_bytes());
        expected[INVENTORY + 2] = 1;
        expected[0x147] |= 1 << 1;
        expected[0x62] = 4;
        expected[0x3a..0x3c].copy_from_slice(&999u16.to_be_bytes());
        assert_eq!(joined(&edited), expected);
        for page in (0..0x80).filter(|page| ![9, 30, 6, 31].contains(page)) {
            assert_eq!(
                edited[page * 0x100..(page + 1) * 0x100],
                pak[page * 0x100..(page + 1) * 0x100]
            );
        }
        assert_eq!(
            value(&edited, "slot_2.location"),
            SaveValue::Enum("Limelin Inn".into())
        );
        assert_eq!(
            value(&edited, "slot_1.defeated_zelse"),
            SaveValue::Bool(true)
        );
        // The raw image edits the same bytes.
        let raw = apply(&image, &edits).unwrap().unwrap();
        assert_eq!(raw[..2 * SLOT_SIZE], expected[..]);
        assert_eq!(raw[2 * SLOT_SIZE..], image[2 * SLOT_SIZE..]);
    }

    #[test]
    fn a_no_edit_write_is_byte_identical() {
        let image = image();
        let pak = pak_with(&image);
        for bytes in [&image, &pak] {
            assert_eq!(apply(bytes, &[]).unwrap(), None);
            for field in ["slot_1.location", "slot_1.max_hp", "slot_1.message"] {
                let current = value(bytes, field);
                assert_eq!(
                    apply(bytes, &[edit(field, current)]).unwrap(),
                    None,
                    "{field}"
                );
            }
        }
    }

    #[test]
    fn unused_slots_have_no_fields_and_reject_edits() {
        let image = image();
        assert!(apply(&image, &[edit("slot_3.days", SaveValue::U32(5))]).is_err());
        assert!(
            apply(
                &pak_with(&image),
                &[edit("slot_16.days", SaveValue::U32(5))]
            )
            .is_err()
        );
    }

    #[test]
    fn wrong_sizes_an_empty_image_and_a_pak_without_notes_are_rejected() {
        let image = image();
        for length in [0, SAVE_SIZE - 1, SAVE_SIZE + 1, SLOT_SIZE, 0x8001] {
            let mut bytes = vec![0u8; length];
            let copied = length.min(image.len());
            bytes[..copied].copy_from_slice(&image[..copied]);
            assert_eq!(
                error_code(apply(&bytes, &[])),
                "save_wrong_size",
                "{length}"
            );
        }
        assert_eq!(
            error_code(apply(&vec![0u8; SAVE_SIZE], &[])),
            "holy_magic_century_no_slot"
        );
        let no_notes = pak(&[(OTHER_SERIAL, &[5, 8])]);
        assert_eq!(error_code(apply(&no_notes, &[])), "save_note_missing");
        let odd_only = pak(&[(SERIAL, &[10, 11, 12])]);
        assert_eq!(error_code(apply(&odd_only, &[])), "save_note_missing");
    }

    #[test]
    fn out_of_range_values_are_rejected() {
        let image = image();
        for (field, value) in [
            ("slot_1.days", SaveValue::U32(0)),
            ("slot_1.days", SaveValue::U32(1000)),
            ("slot_1.max_hp", SaveValue::U32(501)),
            ("slot_1.fire", SaveValue::U32(51)),
            ("slot_1.playtime_minutes", SaveValue::U32(6000)),
            ("slot_1.current_hp", SaveValue::U32(101)),
            ("slot_1.current_mp", SaveValue::U32(51)),
            ("slot_1.defeated_mammon", SaveValue::Bool(true)),
        ] {
            assert!(apply(&image, &[edit(field, value)]).is_err(), "{field}");
        }
    }
}
