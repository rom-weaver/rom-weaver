use super::super::rules::{Condition, Store};
use super::famicom_final_fantasy::{SealedSlot, follow_base_stat, shown_from_one};
use super::*;

// Offsets, the slot check, and limits of gil and stats come from everything8215's disassembly.
// It has no licence, so only facts are used. ram-map.txt lists the layout.
// ff2j.asm writes and checks a slot at 0F/DA9E and 0F/DAC1.
// https://github.com/everything8215/ff2/tree/8d26190877e02151c57fd9124a7831377ab0d57b
// The weapon skill order and the HP, MP and level caps come from SaveForge (facts only).
// https://github.com/Noxxionmurph/SaveForge
// A save of the English Final Fantasy I & II cartridge confirms all five blocks.
// https://github.com/topcatromhacking-lgtm/FFI-II-Famicom-English-Restoration

const SLOT_COUNT: usize = 4;
const SLOT_LENGTH: usize = 0x300;
const MARKER: usize = 0x2fe;
// The combined cartridge keeps Final Fantasy II in its fourth 8 KiB bank.
const COMBINED_BANK: usize = 0x6000;

// Offsets inside a slot.
const GIL: usize = 0x1c;
const CHARACTERS: usize = 0x100;
const SKILLS: usize = 0x200;
const CHARACTER_LENGTH: usize = 0x40;
const GUEST: usize = 3;

// Offsets inside a character record.
const ID: usize = 0x00;
const HP: usize = 0x08;
const MAX_HP: usize = 0x0a;
const MP: usize = 0x0c;
const MAX_MP: usize = 0x0e;
const BASE_STATS: usize = 0x10;
const MODIFIED_STATS: usize = 0x20;
const SPELL_LIST: usize = 0x30;

// Offsets inside a character's skill record. Each level precedes its experience.
const SPELL_LEVELS: usize = 0x10;
const SPELL_COUNT: usize = 16;
const PRESENCE: usize = 0x35;
const ABSENT: u8 = 0x80;

const MEMBERS: [(&str, &str); 4] = [
    ("firion", "Firion"),
    ("maria", "Maria"),
    ("guy", "Guy"),
    ("guest", "Guest"),
];

const STATS: [(&str, &str); 6] = [
    ("strength", "strength"),
    ("agility", "agility"),
    ("stamina", "stamina"),
    ("intellect", "intellect"),
    ("spirit", "spirit"),
    ("magic_power", "magic power"),
];

// ID, label, skill record offset
const SKILL_LEVELS: [(&str, &str, usize); 10] = [
    ("unarmed_level", "unarmed level", 0x00),
    ("shield_level", "shield level", 0x02),
    ("knife_level", "knife level", 0x04),
    ("sword_level", "sword level", 0x06),
    ("staff_level", "staff level", 0x08),
    ("spear_level", "spear level", 0x0a),
    ("axe_level", "axe level", 0x0c),
    ("bow_level", "bow level", 0x0e),
    ("evade_level", "evade level", 0x30),
    ("magic_evade_level", "magic evade level", 0x32),
];

#[derive(Clone, Copy)]
struct Slot {
    number: usize,
    block: SealedSlot,
}

impl Slot {
    fn new(bank: usize, index: usize) -> Self {
        Self {
            number: index + 1,
            block: SealedSlot {
                start: bank + (index + 1) * SLOT_LENGTH,
                length: SLOT_LENGTH,
                marker: MARKER,
            },
        }
    }

    fn all(bank: usize) -> impl Iterator<Item = Self> + Clone {
        (0..SLOT_COUNT).map(move |index| Self::new(bank, index))
    }

    fn record(self, member: usize) -> usize {
        self.block.start + CHARACTERS + member * CHARACTER_LENGTH
    }

    fn skills(self, member: usize) -> usize {
        self.block.start + SKILLS + member * CHARACTER_LENGTH
    }

    // A real slot keeps the three fixed heroes in the first three places.
    fn holds_party(self, bytes: &[u8]) -> bool {
        self.block.is_intact(bytes)
            && (0..GUEST)
                .all(|member| usize::from(bytes[self.record(member) + ID] & 0x0f) == member)
    }

    fn field(
        self,
        (id, label): (&str, &str),
        (offset, storage): (usize, Storage),
    ) -> FieldDefinition {
        let number = self.number;
        let mut field = catalog_field(
            &format!("slot_{number}.{id}"),
            &format!("Slot {number}: {label}"),
            offset,
            storage,
        );
        field.behavior.present_when = Some(self.block.when_intact());
        field
    }

    // A field that needs one more condition than an intact slot.
    fn guarded(
        self,
        mut field: FieldDefinition,
        shown: impl Fn(&[u8]) -> bool + Send + Sync + 'static,
    ) -> FieldDefinition {
        let block = self.block;
        field.behavior.present_when = Some(Condition::new(move |bytes| {
            Ok(block.is_intact(bytes) && shown(bytes))
        }));
        field
    }
}

fn member_fields(slot: Slot, member: usize) -> Vec<FieldDefinition> {
    let (key, name) = MEMBERS[member];
    let record = slot.record(member);
    let skills = slot.skills(member);
    let field = |id: &str, label: &str, place: (usize, Storage)| {
        slot.field((&format!("{key}.{id}"), &format!("{name} {label}")), place)
    };
    let mut fields: Vec<_> = [
        ("hp", "HP", HP, (0, 9999)),
        ("max_hp", "max HP", MAX_HP, (1, 9999)),
        ("mp", "MP", MP, (0, 999)),
        ("max_mp", "max MP", MAX_MP, (0, 999)),
    ]
    .into_iter()
    .map(|(id, label, offset, (min, max))| {
        field(id, label, (record + offset, Storage::U16Le))
            .min(min)
            .max(max)
    })
    .collect();
    fields.extend((BASE_STATS..).zip(STATS).map(|(offset, (id, label))| {
        field(id, label, (record + offset, Storage::U8))
            .min(0)
            .max(99)
    }));
    fields.extend(SKILL_LEVELS.iter().map(|&(id, label, offset)| {
        let offset = skills + offset;
        shown_from_one(field(id, label, (offset, Storage::U8)), offset, 16)
    }));
    fields.extend((0..SPELL_COUNT).map(|spell| {
        let offset = skills + SPELL_LEVELS + spell * 2;
        let id = format!("spell_{:02}_level", spell + 1);
        let label = format!("spell {} level", spell + 1);
        let level = shown_from_one(field(&id, &label, (offset, Storage::U8)), offset, 16);
        let learned = record + SPELL_LIST + spell;
        slot.guarded(level, move |bytes| bytes[learned] != 0)
    }));
    if member == GUEST {
        let presence = skills + PRESENCE;
        fields = fields
            .into_iter()
            .map(|field| guest_field(field, presence))
            .collect();
    }
    fields
}

// The guest's fields exist only while a guest is in the party.
fn guest_field(mut field: FieldDefinition, presence: usize) -> FieldDefinition {
    let shown = field.behavior.present_when.take();
    field.behavior.present_when = Some(Condition::new(move |bytes| {
        let slot = shown.as_ref().map_or(Ok(true), |shown| shown.test(bytes))?;
        Ok(slot && bytes[presence] & ABSENT == 0)
    }));
    field
}

fn slot_fields(slot: Slot) -> Vec<FieldDefinition> {
    let gil = slot.block.start + GIL;
    let mut fields = vec![
        slot.field(("party.gil", "Gil"), (gil, Storage::U24Le))
            .min(0)
            .max(9_999_999),
    ];
    fields.extend((0..MEMBERS.len()).flat_map(|member| member_fields(slot, member)));
    fields
}

fn slot_stores(slot: Slot) -> Vec<Store> {
    let mut stores = Vec::new();
    for member in 0..MEMBERS.len() {
        let record = slot.record(member);
        stores.extend((0..STATS.len()).map(|stat| {
            follow_base_stat(record + BASE_STATS + stat, record + MODIFIED_STATS + stat)
        }));
        for (current, maximum) in [(HP, MAX_HP), (MP, MAX_MP)] {
            stores.push(within_maximum(
                scalar(record + current, Storage::U16Le),
                scalar(record + maximum, Storage::U16Le),
                "final_fantasy_ii_maximum",
                "current HP and MP cannot be above their maximum",
            ));
        }
    }
    // The check byte MUST be last, after every other store.
    stores.push(slot.block.seal());
    stores
}

fn definition(id: &str, title: &str, bank: usize) -> GameDefinition {
    let signature = rules::Check::new(
        "final_fantasy_ii_save",
        "this file is not a save of the Famicom Final Fantasy II: no save slot passes its check",
        move |bytes| Slot::all(bank).any(|slot| slot.holds_party(bytes)),
    );
    let mut runtime = recognized_runtime(signature);
    runtime.verifies_checksums = true;
    runtime.after_edit = Slot::all(bank).flat_map(slot_stores).collect();
    GameDefinition {
        fields: Slot::all(bank).flat_map(slot_fields).collect(),
        description: "Edits the four save slots of the Famicom Final Fantasy II and repairs each edited slot's check byte. The quick working copy is left alone, so load a slot after editing. An edited base stat keeps its equipment bonus. Spell levels follow the order of each character's spell list.".into(),
        runtime,
        ..GameDefinition::new(id.into(), title.into(), "nes".into(), bank + 8192)
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(
        vec![
            definition("final-fantasy-ii-famicom", "Final Fantasy II (Famicom)", 0),
            definition(
                "final-fantasy-i-ii-famicom",
                "Final Fantasy I & II (Famicom): Final Fantasy II saves",
                COMBINED_BANK,
            ),
        ],
        BTreeMap::new(),
        false,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    // ID, slot 1 offset, width, lowest and highest accepted values.
    type Row = (&'static str, usize, usize, u32, u32);

    const ROWS: [Row; 24] = [
        ("party.gil", 0x31c, 3, 0, 9_999_999),
        ("firion.hp", 0x408, 2, 0, 500),
        ("firion.max_hp", 0x40a, 2, 500, 9999),
        ("firion.mp", 0x40c, 2, 0, 50),
        ("firion.max_mp", 0x40e, 2, 50, 999),
        ("firion.strength", 0x410, 1, 0, 99),
        ("firion.magic_power", 0x415, 1, 0, 99),
        ("firion.unarmed_level", 0x500, 1, 1, 16),
        ("firion.bow_level", 0x50e, 1, 1, 16),
        ("firion.evade_level", 0x530, 1, 1, 16),
        ("firion.magic_evade_level", 0x532, 1, 1, 16),
        ("firion.spell_01_level", 0x510, 1, 1, 16),
        ("firion.spell_16_level", 0x52e, 1, 1, 16),
        ("maria.hp", 0x448, 2, 0, 500),
        ("maria.agility", 0x451, 1, 0, 99),
        ("maria.shield_level", 0x542, 1, 1, 16),
        ("guy.stamina", 0x492, 1, 0, 99),
        ("guy.knife_level", 0x584, 1, 1, 16),
        ("guy.sword_level", 0x586, 1, 1, 16),
        ("guest.intellect", 0x4d3, 1, 0, 99),
        ("guest.spirit", 0x4d4, 1, 0, 99),
        ("guest.staff_level", 0x5c8, 1, 1, 16),
        ("guest.spear_level", 0x5ca, 1, 1, 16),
        ("guest.axe_level", 0x5cc, 1, 1, 16),
    ];

    fn number(value: u32) -> SaveValue {
        SaveValue::U32(value)
    }

    fn reseal(bytes: &mut [u8], start: usize) {
        bytes[start + 0x2ff] = 0;
        let sum = bytes[start..start + 0x300]
            .iter()
            .fold(0u8, |sum, byte| sum.wrapping_add(*byte));
        bytes[start + 0x2ff] = 0xff - sum;
    }

    // One written slot with three heroes and a guest. Unknown bytes are nonzero.
    fn write_slot(bytes: &mut [u8], start: usize) {
        bytes[start..start + 0x300].fill(0x11);
        for member in 0..4 {
            let record = start + 0x100 + member * 0x40;
            bytes[record] = member as u8;
            bytes[record + 0x08..record + 0x10].copy_from_slice(&[10, 0, 0xf4, 1, 5, 0, 50, 0]);
            bytes[record + 0x10..record + 0x16].fill(20);
            bytes[record + 0x20..record + 0x26].fill(20);
            bytes[record + 0x30..record + 0x40].fill(0xc0);
            let skills = start + 0x200 + member * 0x40;
            bytes[skills..skills + 0x34].fill(3);
            bytes[skills + 0x35] = 0;
        }
        bytes[start + 0x2fe] = 0x5a;
        reseal(bytes, start);
    }

    fn save() -> Vec<u8> {
        let mut bytes = vec![0x22; 8192];
        write_slot(&mut bytes, 0x300);
        bytes
    }

    fn run(bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, 0, &test_input(bytes), edits)
    }

    fn recognizes(index: usize, bytes: &[u8]) -> bool {
        let (handler, _) = test_handler(schemas, index);
        matches!(
            handler.recognize(&test_input(bytes)).outcome,
            SaveRecognitionOutcome::Recognized { .. }
        )
    }

    fn sealed(bytes: &[u8], start: usize) -> bool {
        bytes[start..start + 0x300]
            .iter()
            .fold(0u8, |sum, byte| sum.wrapping_add(*byte))
            == 0xff
    }

    #[test]
    fn recognizes_only_a_written_slot_with_the_three_heroes() {
        assert!(recognizes(0, &save()));
        for fill in [0x00, 0xff, 0xa5, 0x5a] {
            assert!(!recognizes(0, &vec![fill; 8192]), "{fill:#x}");
        }
        for size in [8191, 8193] {
            let mut bytes = save();
            bytes.resize(size, 0);
            assert!(!recognizes(0, &bytes), "{size}");
        }
        for (offset, value) in [(0x31c, 1), (0x5fe, 0), (0x440, 7)] {
            let mut bytes = save();
            bytes[offset] = value;
            if offset == 0x440 {
                reseal(&mut bytes, 0x300);
            }
            assert!(!recognizes(0, &bytes), "{offset:#x}");
            let result = run(&bytes, &[("slot_1.party.gil", number(1))]);
            assert_eq!(test_error_code(result), "final_fantasy_ii_save");
        }
    }

    #[test]
    fn the_combined_cartridge_keeps_its_slots_in_the_last_bank() {
        let mut bytes = vec![0x22; 32768];
        write_slot(&mut bytes, 0x6300);
        assert!(recognizes(1, &bytes));
        assert!(!recognizes(1, &{
            let mut early = vec![0x22; 32768];
            write_slot(&mut early, 0x300);
            early
        }));
        let output = test_run(
            schemas,
            1,
            &test_input(&bytes),
            &[("slot_1.party.gil", number(0))],
        )
        .unwrap();
        assert_eq!(output[0x631c..0x631f], [0, 0, 0]);
        assert!(sealed(&output, 0x6300));
        assert_eq!(changed_offsets(&bytes, &output).len(), 4);
    }

    #[test]
    fn every_field_writes_its_bytes_and_the_check_byte() {
        let bytes = save();
        for (id, offset, width, low, high) in ROWS {
            for value in [low, high] {
                let id = format!("slot_1.{id}");
                let output = run(&bytes, &[(&id, number(value))]).unwrap();
                let stored = if id.ends_with("_level") {
                    value - 1
                } else {
                    value
                };
                assert_eq!(
                    output[offset..offset + width],
                    stored.to_le_bytes()[..width],
                    "{id}"
                );
                assert!(sealed(&output, 0x300), "{id}");
                let modified = offset + 0x10..offset + 0x11;
                let stray = changed_offsets(&bytes, &output).into_iter().any(|changed| {
                    !(offset..offset + width).contains(&changed)
                        && !modified.contains(&changed)
                        && changed != 0x5ff
                });
                assert!(!stray, "{id}");
            }
        }
    }

    #[test]
    fn writing_current_values_changes_no_bytes() {
        let bytes = save();
        let fields = test_values(schemas, 0, &bytes);
        // 1 gil, 4 characters of 4 pools, 6 stats, and 26 levels.
        assert_eq!(fields.len(), 1 + 4 * 36);
        let edits: Vec<_> = fields
            .iter()
            .map(|(id, value)| (id.as_str(), value.clone()))
            .collect();
        assert_eq!(run(&bytes, &edits).unwrap(), bytes);
    }

    #[test]
    fn an_edited_stat_keeps_the_equipment_bonus() {
        let mut bytes = save();
        bytes[0x421] = 30;
        reseal(&mut bytes, 0x300);
        for (value, modified) in [(40, 50), (95, 99)] {
            let output = run(&bytes, &[("slot_1.firion.agility", number(value))]).unwrap();
            assert_eq!(output[0x421], modified);
        }
    }

    #[test]
    fn refuses_bad_values_and_hides_absent_characters_and_spells() {
        let bytes = save();
        for (id, value) in [("firion.hp", 501), ("firion.mp", 51)] {
            let result = run(&bytes, &[(&format!("slot_1.{id}"), number(value))]);
            assert_eq!(test_error_code(result), "final_fantasy_ii_maximum", "{id}");
        }
        for (id, value) in [("firion.strength", 100), ("firion.bow_level", 17)] {
            assert!(run(&bytes, &[(&format!("slot_1.{id}"), number(value))]).is_err());
        }
        let mut bytes = save();
        bytes[0x430] = 0;
        bytes[0x5f5] = 0x80;
        reseal(&mut bytes, 0x300);
        let fields = test_values(schemas, 0, &bytes);
        assert!(!fields.contains_key("slot_1.firion.spell_01_level"));
        assert!(fields.contains_key("slot_1.firion.spell_02_level"));
        assert!(!fields.keys().any(|id| id.starts_with("slot_1.guest.")));
        assert!(!fields.keys().any(|id| id.starts_with("slot_2.")));
    }

    #[test]
    fn a_damaged_slot_stays_unchanged() {
        let mut bytes = save();
        write_slot(&mut bytes, 0x600);
        bytes[0x620] ^= 1;
        let output = run(&bytes, &[("slot_1.party.gil", number(7))]).unwrap();
        assert_eq!(output[0x600..0x900], bytes[0x600..0x900]);
        assert!(sealed(&output, 0x300));
    }
}
