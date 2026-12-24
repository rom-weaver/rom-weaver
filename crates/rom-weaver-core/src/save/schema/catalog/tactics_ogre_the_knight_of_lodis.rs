use std::ops::{Range, RangeInclusive};

use super::*;
use tracing::debug;

const SAVE_SIZE: usize = 0x1_0000;
const SLOT_COUNT: usize = 3;
const SLOT_SIZE: usize = 0x1420;

// Offsets inside one slot.
const HEADER_LEADER_NAME: usize = 0x14;
const HEADER_LEADER_LEVEL: usize = 0x24;
const ROSTER: usize = 0x30;
const GOTH: usize = 0x1184;

const RECORD_COUNT: usize = 32;
const RECORD_SIZE: usize = 0x68;

// Offsets inside one roster record.
const NAME: usize = 0x30;
const HP: usize = 0x40;
const MAXIMUM_HP: usize = 0x42;
const MP: usize = 0x44;
const MAXIMUM_MP: usize = 0x46;
const STRENGTH: usize = 0x48;
const INTELLIGENCE: usize = 0x4a;
const AGILITY: usize = 0x4c;
const CLASS: usize = 0x4f;
const ALTERNATE_CLASS: usize = 0x50;
const LEVEL: usize = 0x52;
const EXPERIENCE: usize = 0x53;
const ELEMENT: usize = 0x54;
const ALIGNMENT: usize = 0x55;

const NAME_BYTES: usize = 16;
const NAME_END: u8 = 0xff;
const NAME_CHARACTERS: u8 = 8;
const NAME_CODEC: &str = "knight_of_lodis_name";

// The Alphonse and Eleanor classes, whose class name the alternate class byte holds.
const HERO_CLASSES: [u8; 2] = [64, 65];

// Class numbers and names that both of these sources give: the Character Hacking Guide v0.7 and
// https://github.com/hobohyperborian/to-tkol-sheets/blob/557d3f18db4151214de101f36abc2ab0f324059f/classes.ods
// The third item, when set, tells apart classes that share a name.
const CLASSES: &[(u8, &str, &str)] = &[
    (1, "Soldier", "male"),
    (2, "Soldier", "female"),
    (3, "Ninja", "male"),
    (4, "Ninja", "female"),
    (5, "Archer", "male"),
    (6, "Archer", "female"),
    (7, "Wizard", "male"),
    (8, "Wizard", "female"),
    (9, "Cleric", "male"),
    (10, "Cleric", "female"),
    (11, "Knight", "male"),
    (12, "Knight", "female"),
    (13, "Swordmaster", ""),
    (14, "Dragoon", ""),
    (15, "Valkyrie", ""),
    (16, "Siren", ""),
    (17, "Warlock", ""),
    (18, "Witch", ""),
    (19, "Priest", "male"),
    (20, "Priest", "female"),
    (21, "Dragon Tamer", ""),
    (22, "Beast Tamer", ""),
    (23, "Hawkman", ""),
    (24, "Mermaid", ""),
    (25, "Fairy", ""),
    (26, "Lich", ""),
    (27, "Angel Knight", "male"),
    (28, "Angel Knight", "female"),
    (29, "Ghost", ""),
    (30, "Gorgon", ""),
    (31, "Gremlin", ""),
    (32, "Daemon", ""),
    (33, "Duke Knight", ""),
    (34, "Dark Angel", "male"),
    (35, "Dark Angel", "female"),
    (36, "Thunder Dragon", ""),
    (37, "Red Dragon", ""),
    (38, "Earth Dragon", ""),
    (39, "Blue Dragon", ""),
    (40, "Mushus", ""),
    (41, "Naga", ""),
    (42, "Vrtra", ""),
    (43, "Dragon Zombie", ""),
    (44, "Griffin", ""),
    (45, "Cockatrice", ""),
    (46, "Octopus", ""),
    (47, "Cerberus", ""),
    (48, "Giant", ""),
    (49, "Bandit", ""),
    (50, "Undead Soldier", "male"),
    (51, "Undead Soldier", "female"),
    (52, "Undead Wizard", "male"),
    (53, "Undead Wizard", "female"),
    (54, "Undead Knight", "male"),
    (55, "Undead Knight", "female"),
    (56, "Doll", ""),
    (57, "Dark Stalker", ""),
    (58, "Hell Gigantes", ""),
    (59, "Predator", ""),
    (66, "Sorceress", ""),
    (67, "High Priest", ""),
    (68, "Mermaid", "story"),
    (69, "Summoner", ""),
    (70, "Shaman", ""),
    (71, "Angel Knight", "story"),
    (72, "Fairy", "story 1"),
    (73, "Fairy", "story 2"),
    (74, "Lesser Daemon", ""),
    (75, "Ench", ""),
    (76, "Witch", "story"),
    (77, "General", ""),
    (78, "Esquire", ""),
    (79, "Swordmaster", "story"),
    (80, "Venefic", ""),
    (81, "Venefica", ""),
    (82, "Unknown", ""),
    (83, "Fallen Angel", ""),
    (84, "Sacred Demon", ""),
];
const ELEMENTS: [&str; 7] = ["None", "Wind", "Fire", "Earth", "Water", "Virtue", "Bane"];
const ALIGNMENTS: [&str; 4] = ["None", "Lawful", "Neutral", "Chaotic"];

// Sector links and checksum: https://github.com/jiangzhengwenjz/totkol/blob/49567c614e581e83030234da5274dd964e267349/asm/code_080008EC.s
// Roster fields: the Character Hacking Guide v0.7 by Soren Kanzaki,
// https://web.archive.org/web/20251120120158id_/https://gamefaqs.gamespot.com/gba/468482-tactics-ogre-the-knight-of-lodis/faqs/17186
// Those fields are checked against real saves and
// https://github.com/lucdubois/KnightOfLodisRecomp/blob/39db6a9ebd1dc0675d536692548e5212f015e400/src/kol_unit_data.cpp
// Name codes also match https://github.com/drkninja64/tactics-kol-editor/blob/a36a3c340f160e352bfb80cb7785ac249c0e1045/src/app/constants/char-map.constants.ts
pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(
        vec![game()],
        BTreeMap::from([(NAME_CODEC.into(), name_codec())]),
        false,
    )
}

// The game writes 137 for a space. The character table's small space (85) and full spaces (86, 87)
// decode to distinct Unicode spaces, so each keeps its code.
fn name_codec() -> text::TextCodec {
    let mut codec = with_glyphs(
        ascii_name_codec(
            "",
            usize::from(NAME_CHARACTERS),
            NAME_END.into(),
            false,
            "character name",
        ),
        &glyph_runs(&[
            (0, "ABCDEFGHIJKLMNOPQRSTUVWXYZ"),
            (26, "abcdefghijklmnopqrstuvwxyz"),
            (52, "0123456789!?.,:&_%'()<>+-*/="),
            (85, "\u{2009}\u{2002}\u{2003}"),
            (137, " "),
        ]),
    );
    codec.terminators = vec![NAME_END.into()];
    codec.write_terminator = Some(NAME_END.into());
    codec.decode_invalid = text::DecodeInvalid::Replacement {
        character: char::REPLACEMENT_CHARACTER,
    };
    codec
}

fn game() -> GameDefinition {
    let mut game = GameDefinition::new(
        "tactics-ogre-the-knight-of-lodis".into(),
        "Tactics Ogre: The Knight of Lodis".into(),
        "game-boy-advance".into(),
        SAVE_SIZE,
    );
    game.description = concat!(
        "Edits Goth and the characters in the three normal save slots of a 64 KiB USA save ",
        "(product code ATOE), and repairs each edited slot's CRC-32. ",
        "Japanese saves cannot be told apart from USA saves and are untested. ",
        "The suspend save is left out: a suspended battle keeps its own copy of its units, ",
        "so edits do not reach it. ",
        "Names take up to 8 letters, digits, spaces, or ! ? . , : & _ % ' ( ) < > + - * / =. ",
        "Class is shown but not editable; items, equipment, skills, medals, and emblems are not shown. ",
        "A SharkPort or GameShark SP wrapper is preserved."
    )
    .into();
    game.runtime.logical_size = Some(SLOT_COUNT * SLOT_SIZE);
    game.runtime.verifies_checksums = true;
    game.runtime.layout = Some(layout::Layout {
        groups: (0..SLOT_COUNT)
            .map(|slot| linked_slot(slot as u8).into_group(group_id(slot), slot_range(slot)))
            .collect(),
    });
    game.runtime.recognition = Some(recognition());
    game.runtime.recovery = Some(recovery());
    for slot in 0..SLOT_COUNT {
        add_slot(&mut game, slot);
    }
    debug!(
        fields = game.fields.len(),
        "built Knight of Lodis save schema"
    );
    game
}

fn group_id(slot: usize) -> String {
    format!("slot_{}", slot + 1)
}

fn slot_range(slot: usize) -> Range<usize> {
    slot * SLOT_SIZE..(slot + 1) * SLOT_SIZE
}

fn linked_slot(slot: u8) -> linked_sectors::LinkedSectors {
    linked_sectors::LinkedSectors {
        sector_size: 0x1000,
        signature: b"TOGQST02".to_vec(),
        slot_offset: 0x11,
        slot,
        counter_offset: 8,
        crc_offset: 0x0c,
        crc_zeroed: vec![0x0c..0x10, 0x12..0x14],
        links: vec![0x12],
    }
}

fn recognition() -> runtime::Recognition {
    runtime::Recognition {
        checks: Vec::new(),
        reasons: vec![
            SaveRecognitionReason::SignatureValid,
            SaveRecognitionReason::ChecksumValid,
        ],
        confidence: SaveRecognitionConfidence::High,
        incomplete_confidence: None,
        selected_reason: true,
        empty_top_level_reasons: false,
    }
}

fn recovery() -> runtime::Recovery {
    runtime::Recovery {
        no_valid: runtime::Failure {
            code: "save_checksum".into(),
            message: "no Knight of Lodis save slot has a valid checksum".into(),
        },
        incomplete: None,
        damaged: None,
        differing: None,
        unrecoverable: Some(runtime::RecoveryOutcome {
            state: SaveIntegrityState::ValidWithWarnings,
            disable_editing: false,
            issue: None,
            warning: Some("Slot {slot} is damaged, so it is not shown.".into()),
            field_warning: None,
            edit_error: None,
            parse_error: None,
            section_id: false,
        }),
        active_group: false,
        zero_counter: false,
    }
}

fn add_slot(game: &mut GameDefinition, slot: usize) {
    let base = slot_range(slot).start;
    let number = slot + 1;
    let mut goth = catalog_field(
        &format!("slot_{number}.army.goth"),
        &format!("Slot {number} Goth"),
        base + GOTH,
        Storage::U32Le,
    )
    .max(99_999_999);
    goth.behavior.group = Some(group_id(slot));
    game.fields.push(goth);
    for index in 0..RECORD_COUNT {
        let character = Character {
            slot,
            number: index + 1,
            record: base + ROSTER + index * RECORD_SIZE,
        };
        game.fields.extend(character.fields());
        game.runtime.after_edit.extend(character.name_tail_stores());
        game.runtime
            .after_edit
            .push(character.current_within_maximum(
                HP,
                MAXIMUM_HP,
                "a character's HP must not exceed their maximum HP",
            ));
        game.runtime
            .after_edit
            .push(character.current_within_maximum(
                MP,
                MAXIMUM_MP,
                "a character's MP must not exceed their maximum MP",
            ));
    }
    game.runtime.after_edit.extend(leader_name_copy(base));
}

#[derive(Clone, Copy)]
struct Character {
    slot: usize,
    number: usize,
    record: usize,
}

impl Character {
    fn fields(self) -> Vec<FieldDefinition> {
        let name = name_text(
            self.field("name", "name", NAME, Storage::Ascii),
            NAME_BYTES as u8,
            NAME_CHARACTERS,
            NAME_CODEC,
        );
        let mut level = self.number_field("level", "level", LEVEL, 1..=50);
        // The first character is the hero, whose level the save menu reads from the slot header.
        if self.number == 1 {
            level = level.copies(vec![slot_range(self.slot).start + HEADER_LEADER_LEVEL]);
        }
        vec![
            name,
            self.class_field(),
            level,
            self.number_field("experience", "experience", EXPERIENCE, 0..=99),
            self.word_field("hp", "HP", HP, 0),
            self.word_field("maximum_hp", "maximum HP", MAXIMUM_HP, 1),
            self.word_field("mp", "MP", MP, 0),
            self.word_field("maximum_mp", "maximum MP", MAXIMUM_MP, 0),
            self.word_field("strength", "strength", STRENGTH, 0),
            self.word_field("intelligence", "intelligence", INTELLIGENCE, 0),
            self.word_field("agility", "agility", AGILITY, 0),
            self.choice_field("element", "element", ELEMENT, &ELEMENTS),
            self.choice_field("alignment", "alignment", ALIGNMENT, &ALIGNMENTS),
        ]
    }

    fn field(self, id: &str, label: &str, offset: usize, storage: Storage) -> FieldDefinition {
        let (slot, number, record) = (self.slot + 1, self.number, self.record);
        let mut field = catalog_field(
            &format!("slot_{slot}.character_{number:02}.{id}"),
            &format!("Slot {slot} character {number} {label}"),
            record + offset,
            storage,
        );
        field.behavior.group = Some(group_id(self.slot));
        field.behavior.present_when = Some(rules::Condition::new(move |bytes| {
            Ok(bytes[record + CLASS] != 0)
        }));
        field
    }

    fn number_field(
        self,
        id: &str,
        label: &str,
        offset: usize,
        limits: RangeInclusive<i64>,
    ) -> FieldDefinition {
        self.field(id, label, offset, Storage::U8)
            .min(*limits.start())
            .max(*limits.end())
    }

    fn word_field(self, id: &str, label: &str, offset: usize, minimum: i64) -> FieldDefinition {
        self.field(id, label, offset, Storage::U16Le)
            .min(minimum)
            .max(999)
    }

    fn choice_field(self, id: &str, label: &str, offset: usize, names: &[&str]) -> FieldDefinition {
        let entries: Vec<_> = names.iter().copied().zip(0..).collect();
        self.field(id, label, offset, Storage::U8)
            .choices(choices(&entries))
    }

    /// The class name, shown only when both class bytes agree on it or the first names a hero.
    fn class_field(self) -> FieldDefinition {
        let choices = CLASSES
            .iter()
            .map(|&(value, name, qualifier)| FieldChoice {
                name: if qualifier.is_empty() {
                    name.into()
                } else {
                    format!("{name} ({qualifier})")
                },
                value: value.into(),
            })
            .collect();
        let record = self.record;
        let mut field = self
            .field("class", "class", ALTERNATE_CLASS, Storage::U8)
            .choices(choices);
        field.behavior.present_when = Some(rules::Condition::new(move |bytes| {
            Ok(shows_class(
                bytes[record + CLASS],
                bytes[record + ALTERNATE_CLASS],
            ))
        }));
        field.behavior.editable_when = Some(rules::Condition::new(|_| Ok(false)));
        field
    }

    /// Restores the bytes after the name's end, which the text writer fills, and rejects an edit
    /// that empties a name.
    fn name_tail_stores(self) -> impl Iterator<Item = rules::Store> {
        let start = self.record + NAME;
        (0..NAME_BYTES).map(move |index| {
            byte_store_from_original(start + index, None, move |original, bytes| {
                let name = &bytes[start..start + NAME_BYTES];
                if index == 0 && name[0] == NAME_END && original[start] != NAME_END {
                    return Err(validation("save_name_empty", "a character name is empty"));
                }
                let after_end = name[..index].contains(&NAME_END);
                Ok(i64::from(if after_end {
                    original[start + index]
                } else {
                    bytes[start + index]
                }))
            })
        })
    }

    /// Rejects a new HP or MP pair whose current value is above its maximum.
    fn current_within_maximum(
        self,
        current: usize,
        maximum: usize,
        message: &'static str,
    ) -> rules::Store {
        let current = self.record + current;
        let maximum = self.record + maximum;
        rules::Store {
            when: None,
            destination: rules::Scalar {
                offset: current,
                storage: Storage::U16Le,
                mask: None,
            },
            value: rules::ReadValue::with_original(move |original, bytes| {
                let word = |bytes: &[u8], offset: usize| {
                    u16::from_le_bytes([bytes[offset], bytes[offset + 1]])
                };
                let value = word(bytes, current);
                let changed = value != word(original, current)
                    || word(bytes, maximum) != word(original, maximum);
                if changed && value > word(bytes, maximum) {
                    return Err(validation("save_resource_capacity", message));
                }
                Ok(value.into())
            }),
        }
    }
}

/// Copies an edited hero name to the slot header, which the save menu reads.
fn leader_name_copy(base: usize) -> impl Iterator<Item = rules::Store> {
    let name = base + ROSTER + NAME;
    (0..NAME_BYTES).map(move |index| {
        let copy = base + HEADER_LEADER_NAME + index;
        byte_store_from_original(copy, None, move |original, bytes| {
            let edited = bytes[name..name + NAME_BYTES] != original[name..name + NAME_BYTES];
            let source = if edited { name + index } else { copy };
            Ok(i64::from(bytes[source]))
        })
    })
}

fn shows_class(class: u8, alternate: u8) -> bool {
    let name = |number: u8| {
        CLASSES
            .iter()
            .find(|(value, ..)| *value == number)
            .map(|(_, name, _)| *name)
    };
    name(alternate).is_some() && (HERO_CLASSES.contains(&class) || name(class) == name(alternate))
}

#[cfg(test)]
mod tests {
    use super::*;

    // Header and second-part sectors of the two used slots, out of order as wear levelling leaves them.
    const SECTORS: [(u8, usize, usize); 2] = [(0, 3, 1), (1, 9, 14)];

    // Field ID, slot offset, width; typed from the sources, not from the module's constants.
    const OFFSETS: &[(&str, usize, usize)] = &[
        ("army.goth", 0x1184, 4),
        ("character_01.experience", 0x83, 1),
        ("character_01.hp", 0x70, 2),
        ("character_01.maximum_hp", 0x72, 2),
        ("character_01.mp", 0x74, 2),
        ("character_01.maximum_mp", 0x76, 2),
        ("character_01.strength", 0x78, 2),
        ("character_01.intelligence", 0x7a, 2),
        ("character_01.agility", 0x7c, 2),
        ("character_01.element", 0x84, 1),
        ("character_01.alignment", 0x85, 1),
        ("character_32.experience", 0xd1b, 1),
        ("character_32.level", 0xd1a, 1),
        ("character_32.hp", 0xd08, 2),
        ("character_32.maximum_hp", 0xd0a, 2),
        ("character_32.mp", 0xd0c, 2),
        ("character_32.maximum_mp", 0xd0e, 2),
        ("character_32.strength", 0xd10, 2),
        ("character_32.intelligence", 0xd12, 2),
        ("character_32.agility", 0xd14, 2),
        ("character_32.element", 0xd1c, 1),
        ("character_32.alignment", 0xd1d, 1),
    ];

    fn physical(header: usize, second: usize, offset: usize) -> usize {
        if offset < 0x1000 {
            header * 0x1000 + offset
        } else {
            second * 0x1000 + offset - 0x1000
        }
    }

    fn crc32_bitwise(bytes: &[u8]) -> u32 {
        !bytes.iter().fold(!0u32, |crc, byte| {
            (0..8).fold(crc ^ u32::from(*byte), |crc, _| {
                (crc >> 1) ^ (0xedb8_8320 & 0u32.wrapping_sub(crc & 1))
            })
        })
    }

    fn seal(save: &mut [u8], header: usize, second: usize) {
        let mut joined = save[header * 0x1000..][..0x1000].to_vec();
        joined.extend_from_slice(&save[second * 0x1000..][..0x420]);
        for offset in [0x0c, 0x0d, 0x0e, 0x0f, 0x12, 0x13] {
            joined[offset] = 0;
        }
        let crc = crc32_bitwise(&joined);
        save[header * 0x1000 + 0x0c..][..4].copy_from_slice(&crc.to_le_bytes());
    }

    fn word(save: &mut [u8], (header, second): (usize, usize), offset: usize, value: u16) {
        for (index, byte) in value.to_le_bytes().into_iter().enumerate() {
            save[physical(header, second, offset + index)] = byte;
        }
    }

    /// Characters 1 and 32 are used in slots 1 and 2; slot 3 is empty; character 2 is empty.
    fn template() -> Vec<u8> {
        let mut save: Vec<u8> = (0..SAVE_SIZE)
            .map(|index| (index * 7 % 251) as u8)
            .collect();
        for (slot, header, second) in SECTORS {
            let at = header * 0x1000;
            save[at..at + 8].copy_from_slice(b"TOGQST02");
            save[at + 8..at + 12].copy_from_slice(&(u32::from(slot) + 5).to_le_bytes());
            save[at + 0x10..at + 0x14].copy_from_slice(&[0x77, slot, second as u8, 0x99]);
            for record in 1..31 {
                save[at + 0x30 + record * 0x68 + 0x4f] = 0;
            }
            for record in [0, 31] {
                let base = at + 0x30 + record * 0x68;
                save[base + 0x30..base + 0x40].copy_from_slice(b"\x00\x1b\x1c\xffTAILBYTESxyz");
                save[base + 0x4f] = 11;
                save[base + 0x50] = 11;
                save[base + 0x52] = 9;
                save[base + 0x53] = 8;
                save[base + 0x54] = 1;
                save[base + 0x55] = 1;
                for offset in (0x40..0x4e).step_by(2) {
                    word(
                        &mut save,
                        (header, second),
                        0x30 + record * 0x68 + offset,
                        500,
                    );
                }
            }
            save[at + 0x24] = 9;
            for (index, byte) in 4321u32.to_le_bytes().into_iter().enumerate() {
                save[second * 0x1000 + 0x184 + index] = byte;
            }
            seal(&mut save, header, second);
        }
        save
    }

    fn input(bytes: Vec<u8>) -> SaveDetectionInput {
        SaveDetectionInput {
            bytes,
            selected_game: None,
            rom_sha1: None,
        }
    }

    fn run(save: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, 0, &input(save.to_vec()), edits)
    }

    fn document(save: &[u8]) -> SaveDocument {
        let (handler, identity) = test_handler(schemas, 0);
        handler.parse(&input(save.to_vec()), &identity).unwrap()
    }

    fn value(save: &[u8], id: &str) -> Option<SaveValue> {
        document(save)
            .fields
            .into_iter()
            .find(|field| field.id == id)
            .map(|field| field.value)
    }

    fn number(value: u32) -> SaveValue {
        SaveValue::U32(value)
    }

    fn text(value: &str) -> SaveValue {
        SaveValue::Text(value.into())
    }

    fn choice(value: &str) -> SaveValue {
        SaveValue::Enum(value.into())
    }

    #[test]
    fn every_field_writes_its_offset_and_repairs_only_its_slot() {
        let save = template();
        for (slot, header, second) in SECTORS {
            for &(name, offset, width) in OFFSETS {
                let id = format!("slot_{}.{name}", slot + 1);
                let new = match name.rsplit('.').next().unwrap() {
                    "element" => choice("Bane"),
                    "alignment" => choice("Chaotic"),
                    "hp" | "mp" => number(2),
                    "maximum_hp" | "maximum_mp" => number(501),
                    _ => number(3),
                };
                let out = run(&save, &[(&id, new.clone())]).unwrap();
                assert_eq!(value(&out, &id), Some(new), "{id}");
                let allowed: Vec<_> = (offset..offset + width)
                    .map(|offset| physical(header, second, offset))
                    .chain(header * 0x1000 + 0x0c..header * 0x1000 + 0x10)
                    .collect();
                let changed = changed_offsets(&save, &out);
                assert!(changed.contains(&physical(header, second, offset)), "{id}");
                assert!(changed.iter().all(|at| allowed.contains(at)), "{id}");
                let mut sealed = out.clone();
                seal(&mut sealed, header, second);
                assert_eq!(sealed, out, "{id}");
            }
        }
    }

    #[test]
    fn writing_current_values_back_changes_only_the_edited_field() {
        let mut save = template();
        save[0x3000 + 0x60..][..6].copy_from_slice(&[0, 137, 85, 86, 87, 0xff]);
        seal(&mut save, 3, 1);
        assert_eq!(
            value(&save, "slot_1.character_01.name"),
            Some(text("A \u{2009}\u{2002}\u{2003}"))
        );
        assert_eq!(value(&save, "slot_1.army.goth"), Some(number(4321)));
        let fields = document(&save).fields;
        let edits: Vec<_> = fields
            .iter()
            .filter(|field| field.editable)
            .map(|field| match field.id.as_str() {
                id @ "slot_1.army.goth" => (id, number(7)),
                id => (id, field.value.clone()),
            })
            .collect();
        assert_eq!(edits.len(), 2 * (1 + 2 * 12));
        let mut expected = save.clone();
        expected[physical(3, 1, 0x1184)..][..4].copy_from_slice(&7u32.to_le_bytes());
        seal(&mut expected, 3, 1);
        assert_eq!(run(&save, &edits).unwrap(), expected);
    }

    #[test]
    fn every_slot_updates_its_header_copies() {
        let mut save = template();
        let second_slot_1 = save[0x1000..0x2000].to_vec();
        let header_slot_1 = save[0x3000..0x4000].to_vec();
        save[0x7000..0x8000].copy_from_slice(&second_slot_1);
        save[0xc000..0xd000].copy_from_slice(&header_slot_1);
        save[0xc011] = 2;
        save[0xc012] = 7;
        seal(&mut save, 12, 7);
        for (slot, header) in [(1, 3), (2, 9), (3, 12)] {
            let at = header * 0x1000;
            let name = format!("slot_{slot}.character_01.name");
            let out = run(&save, &[(&name, text("Bo"))]).unwrap();
            assert_eq!(out[at + 0x14..at + 0x18], [1, 40, 0xff, 0xff], "{name}");
            let level = format!("slot_{slot}.character_01.level");
            let out = run(&save, &[(&level, number(42))]).unwrap();
            assert_eq!(out[at + 0x24], 42, "{level}");
        }
    }

    #[test]
    fn a_name_with_a_space_can_be_edited() {
        let mut save = template();
        // "Master J" as a real save stores it.
        save[0x3000 + 0x60..][..9].copy_from_slice(&[12, 26, 44, 45, 30, 43, 137, 9, 0xff]);
        seal(&mut save, 3, 1);
        let id = "slot_1.character_01.name";
        assert_eq!(value(&save, id), Some(text("Master J")));
        let out = run(&save, &[(id, text("Master K"))]).unwrap();
        assert_eq!(
            out[0x3000 + 0x60..][..9],
            [12, 26, 44, 45, 30, 43, 137, 10, 0xff]
        );
    }

    #[test]
    fn limits_are_accepted_and_one_past_them_is_refused() {
        let save = template();
        for (name, minimum, maximum) in [
            ("army.goth", 0, 99_999_999),
            ("character_01.level", 1, 50),
            ("character_01.experience", 0, 99),
            ("character_01.maximum_hp", 1, 999),
            ("character_01.maximum_mp", 0, 999),
            ("character_01.strength", 0, 999),
            ("character_01.intelligence", 0, 999),
            ("character_01.agility", 0, 999),
            ("character_32.hp", 0, 999),
            ("character_32.mp", 0, 999),
        ] {
            let id = format!("slot_1.{name}");
            // Current and maximum move together so that the capacity rule is met.
            let edits = |amount: u32| match name.rsplit('.').next().unwrap() {
                "maximum_hp" => vec![
                    (id.clone(), number(amount)),
                    ("slot_1.character_01.hp".into(), number(0)),
                ],
                "maximum_mp" => vec![
                    (id.clone(), number(amount)),
                    ("slot_1.character_01.mp".into(), number(0)),
                ],
                "hp" => vec![
                    (id.clone(), number(amount)),
                    ("slot_1.character_32.maximum_hp".into(), number(999)),
                ],
                "mp" => vec![
                    (id.clone(), number(amount)),
                    ("slot_1.character_32.maximum_mp".into(), number(999)),
                ],
                _ => vec![(id.clone(), number(amount))],
            };
            let apply = |amount: u32| {
                let edits = edits(amount);
                let edits: Vec<_> = edits
                    .iter()
                    .map(|(id, value)| (id.as_str(), value.clone()))
                    .collect();
                run(&save, &edits)
            };
            for amount in [minimum, maximum] {
                assert_eq!(
                    value(&apply(amount).unwrap(), &id),
                    Some(number(amount)),
                    "{id}"
                );
            }
            assert_eq!(
                test_error_code(apply(maximum + 1)),
                "save_value_range",
                "{id}"
            );
            if minimum > 0 {
                assert_eq!(
                    test_error_code(apply(minimum - 1)),
                    "save_value_range",
                    "{id}"
                );
            }
        }
        for (name, names) in [
            (
                "element",
                &["None", "Wind", "Fire", "Earth", "Water", "Virtue", "Bane"][..],
            ),
            ("alignment", &["None", "Lawful", "Neutral", "Chaotic"][..]),
        ] {
            let id = format!("slot_1.character_01.{name}");
            let offset = if name == "element" { 0x84 } else { 0x85 };
            for (stored, entry) in names.iter().enumerate() {
                let out = run(&save, &[(&id, choice(entry))]).unwrap();
                assert_eq!(usize::from(out[physical(3, 1, offset)]), stored, "{entry}");
            }
            assert_eq!(
                test_error_code(run(&save, &[(&id, choice("raw:9"))])),
                "save_value_choice"
            );
        }
    }

    #[test]
    fn a_stored_value_above_the_limit_stays_until_edited() {
        let mut save = template();
        save[physical(3, 1, 0x82)] = 99;
        word(&mut save, (3, 1), 0x70, 600);
        seal(&mut save, 3, 1);
        // Neither the high level nor the HP above its maximum blocks another edit.
        let out = run(&save, &[("slot_1.character_01.strength", number(1))]).unwrap();
        assert_eq!(value(&out, "slot_1.character_01.level"), Some(number(99)));
        assert_eq!(value(&out, "slot_1.character_01.hp"), Some(number(600)));
        let out = run(&save, &[("slot_1.character_01.level", number(50))]).unwrap();
        assert_eq!(value(&out, "slot_1.character_01.level"), Some(number(50)));
    }

    #[test]
    fn new_current_values_stay_at_or_below_the_maximum() {
        let save = template();
        for (current, maximum) in [("hp", "maximum_hp"), ("mp", "maximum_mp")] {
            let current = format!("slot_2.character_01.{current}");
            let maximum = format!("slot_2.character_01.{maximum}");
            for edits in [
                vec![(current.as_str(), number(501))],
                vec![(maximum.as_str(), number(499))],
            ] {
                assert_eq!(
                    test_error_code(run(&save, &edits)),
                    "save_resource_capacity"
                );
            }
            let up = [
                (current.as_str(), number(900)),
                (maximum.as_str(), number(900)),
            ];
            let reversed = [up[1].clone(), up[0].clone()];
            assert_eq!(run(&save, &up).unwrap(), run(&save, &reversed).unwrap());
        }
    }

    #[test]
    fn names_end_with_ff_keep_the_tail_and_update_the_hero_header() {
        let save = template();
        let name = 0x3000 + 0x60;
        for (entry, codes) in [
            ("A", &[0u8][..]),
            ("Za", &[25, 26]),
            ("z09", &[51, 52, 61]),
            ("!?.,", &[62, 63, 64, 65]),
            (":&_%'", &[66, 67, 68, 69, 70]),
            ("()<>AB", &[71, 72, 73, 74, 0, 1]),
            ("ABCDEFG", &[0, 1, 2, 3, 4, 5, 6]),
            ("ABCDEFGH", &[0, 1, 2, 3, 4, 5, 6, 7]),
            ("+-*/=", &[75, 76, 77, 78, 79]),
            ("A B", &[0, 137, 1]),
        ] {
            let out = run(&save, &[("slot_1.character_01.name", text(entry))]).unwrap();
            let mut expected = save[name..name + 16].to_vec();
            expected[..codes.len()].copy_from_slice(codes);
            expected[codes.len()] = 0xff;
            assert_eq!(&out[name..name + 16], expected, "{entry}");
            assert_eq!(&out[0x3014..0x3024], expected, "{entry}");
            assert_eq!(
                value(&out, "slot_1.character_01.name"),
                Some(text(entry)),
                "{entry}"
            );
            let allowed: Vec<_> = (name..name + 16)
                .chain(0x3014..0x3024)
                .chain(0x300c..0x3010)
                .collect();
            assert!(
                changed_offsets(&save, &out)
                    .iter()
                    .all(|at| allowed.contains(at))
            );
        }
        for (entry, code) in [
            ("ABCDEFGHI", "save_name_length"),
            ("", "save_name_empty"),
            ("a$b", "save_name_charset"),
        ] {
            let result = run(&save, &[("slot_1.character_01.name", text(entry))]);
            assert_eq!(test_error_code(result), code, "{entry:?}");
        }
        let last = 0x3000 + 0x30 + 31 * 0x68 + 0x30;
        let out = run(&save, &[("slot_1.character_32.name", text("Bo"))]).unwrap();
        assert_eq!(&out[last..last + 4], [1, 40, 0xff, 0xff]);
        assert_eq!(out[0x3014..0x3024], save[0x3014..0x3024]);
    }

    #[test]
    fn an_unknown_name_byte_shows_as_a_replacement_and_cannot_be_typed() {
        let mut save = template();
        save[0x3000 + 0x60 + 1] = 200;
        seal(&mut save, 3, 1);
        let shown = "A\u{fffd}c";
        assert_eq!(value(&save, "slot_1.character_01.name"), Some(text(shown)));
        let result = run(&save, &[("slot_1.character_01.name", text("A\u{fffd}d"))]);
        assert_eq!(test_error_code(result), "save_name_charset");
        let out = run(&save, &[("slot_1.army.goth", number(1))]).unwrap();
        assert_eq!(out[0x3000 + 0x61], 200);
    }

    #[test]
    fn only_the_hero_level_is_copied_to_the_header() {
        let save = template();
        let out = run(&save, &[("slot_1.character_01.level", number(42))]).unwrap();
        assert_eq!(
            changed_offsets(&save, &out)
                .into_iter()
                .filter(|at| !(0x300c..0x3010).contains(at))
                .collect::<Vec<_>>(),
            [0x3024, 0x3000 + 0x82]
        );
        assert_eq!((out[0x3024], out[0x3000 + 0x82]), (42, 42));
        let out = run(&save, &[("slot_1.character_32.level", number(42))]).unwrap();
        assert_eq!(out[0x3024], save[0x3024]);
    }

    #[test]
    fn the_class_is_read_only_and_hidden_when_its_two_bytes_disagree() {
        for (class, alternate, shown) in [
            (11, 11, Some("Knight (male)")),
            (64, 13, Some("Swordmaster")),
            (65, 2, Some("Soldier (female)")),
            (72, 25, Some("Fairy")),
            (68, 24, Some("Mermaid")),
            (27, 1, None),
            (11, 62, None),
            (62, 62, None),
            (0, 11, None),
        ] {
            let mut save = template();
            save[physical(3, 1, 0x7f)] = class;
            save[physical(3, 1, 0x80)] = alternate;
            seal(&mut save, 3, 1);
            assert_eq!(
                value(&save, "slot_1.character_01.class"),
                shown.map(choice),
                "{class} {alternate}"
            );
        }
        let result = run(
            &template(),
            &[("slot_1.character_01.class", choice("Ninja (male)"))],
        );
        assert_eq!(test_error_code(result), "save_field_read_only");
    }

    #[test]
    fn empty_characters_and_slots_show_no_fields() {
        let save = template();
        let fields = document(&save).fields;
        assert!(fields.iter().all(|field| {
            !field.id.starts_with("slot_3.") && !field.id.contains(".character_02.")
        }));
        for id in ["slot_3.army.goth", "slot_1.character_02.level"] {
            let result = run(&save, &[(id, number(1))]);
            assert_eq!(test_error_code(result), "save_field_unknown", "{id}");
        }
    }

    #[test]
    fn the_newest_copy_wins_and_a_damaged_slot_does_not_block_the_others() {
        // An older copy of slot 1 is left alone.
        let mut save = template();
        let older = save[0x3000..0x4000].to_vec();
        save[0x6000..0x7000].copy_from_slice(&older);
        save[0x6008] = 1;
        seal(&mut save, 6, 1);
        let out = run(&save, &[("slot_1.army.goth", number(7))]).unwrap();
        assert_eq!(out[0x6000..0x7000], save[0x6000..0x7000]);

        let mut damaged = template();
        damaged[0x3000 + 0x200] ^= 1;
        let shown = document(&damaged);
        assert_eq!(shown.warnings, ["Slot 1 is damaged, so it is not shown."]);
        assert!(
            shown
                .fields
                .iter()
                .all(|field| field.id.starts_with("slot_2."))
        );
        let out = run(&damaged, &[("slot_2.army.goth", number(7))]).unwrap();
        assert_eq!(out[0x3000..0x4000], damaged[0x3000..0x4000]);
        assert_eq!(out[0x1000..0x2000], damaged[0x1000..0x2000]);
        let result = run(&damaged, &[("slot_1.army.goth", number(7))]);
        assert_eq!(test_error_code(result), "save_field_unknown");

        damaged[0x9000 + 0x200] ^= 1;
        let result = run(&damaged, &[("slot_2.army.goth", number(7))]);
        assert_eq!(test_error_code(result), "save_checksum");
    }

    #[test]
    fn recognition_needs_the_size_signature_and_checksum() {
        let (handler, _) = test_handler(schemas, 0);
        let recognized = |bytes: Vec<u8>| {
            matches!(
                handler.recognize(&input(bytes)).outcome,
                SaveRecognitionOutcome::Recognized { .. }
            )
        };
        assert!(recognized(template()));
        let mut short = template();
        short.pop();
        let mut long = template();
        long.push(0);
        let mut other_signature = template();
        other_signature[0x3000 + 7] = b'3';
        seal(&mut other_signature, 3, 1);
        other_signature[0x9000 + 7] = b'3';
        seal(&mut other_signature, 9, 14);
        let mut bad_checksum = template();
        bad_checksum[0x300c] ^= 1;
        bad_checksum[0x900c] ^= 1;
        // Only a suspend save.
        let mut suspend = template();
        suspend[0x3011] = 3;
        suspend[0x9011] = 3;
        seal(&mut suspend, 3, 1);
        seal(&mut suspend, 9, 14);
        for bytes in [
            short,
            long,
            other_signature,
            bad_checksum,
            suspend,
            vec![0; SAVE_SIZE],
            vec![0xff; SAVE_SIZE],
        ] {
            assert!(!recognized(bytes));
        }
    }
}
