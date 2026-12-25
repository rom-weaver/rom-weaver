use super::super::rules::Store;
use super::famicom_final_fantasy::{SealedSlot, follow_base_stat, shown_from_one};
use super::*;

// Offsets, the slot check, and limits come from everything8215's disassembly.
// It has no licence, so only facts are used. field-ram.txt lists the layout.
// ff3j.asm writes and checks a slot at 3D/AE5C and 3D/AE97.
// https://github.com/everything8215/ff3/tree/1acef8117120ff891003de249b1a74bc8d94d674
// Stats cap at 99 (3D/AD45), HP at 9999 (35/BEF7), and gil at 9999999 (3F/F618).
// A save of an English-patched cartridge confirms the layout and the check.
// https://archive.org/details/ffiii-famicom-save-file

const SLOT_COUNT: usize = 3;
const SLOT_LENGTH: usize = 0x400;
const MARKER: usize = 0x19;

// Offsets inside a slot.
const CAPACITY_POINTS: usize = 0x1b;
const GIL: usize = 0x1c;
const CHARACTERS: usize = 0x100;
const CHARACTER_LENGTH: usize = 0x40;
const MEMBER_COUNT: usize = 4;

// Offsets inside a character record.
const JOB: usize = 0x00;
const LEVEL: usize = 0x01;
const EXPERIENCE: usize = 0x03;
const HP: usize = 0x0c;
const MAX_HP: usize = 0x0e;
const JOB_LEVEL: usize = 0x10;
const JOB_EXPERIENCE: usize = 0x11;
const BASE_STATS: usize = 0x12;
const MODIFIED_STATS: usize = 0x17;
const MP: usize = 0x30;
const MP_LEVELS: usize = 8;

const JOB_COUNT: u8 = 22;
// Levels are stored from 0 to 98.
const TOP_STORED_LEVEL: u8 = 98;

const STATS: [(&str, &str); 5] = [
    ("strength", "strength"),
    ("agility", "agility"),
    ("vitality", "vitality"),
    ("intelligence", "intelligence"),
    ("spirit", "spirit"),
];

#[derive(Clone, Copy)]
struct Slot {
    number: usize,
    block: SealedSlot,
}

impl Slot {
    fn new(index: usize) -> Self {
        Self {
            number: index + 1,
            block: SealedSlot {
                start: (index + 1) * SLOT_LENGTH,
                length: SLOT_LENGTH,
                marker: MARKER,
            },
        }
    }

    fn all() -> impl Iterator<Item = Self> + Clone {
        (0..SLOT_COUNT).map(Self::new)
    }

    fn record(self, member: usize) -> usize {
        self.block.start + CHARACTERS + member * CHARACTER_LENGTH
    }

    fn holds_party(self, bytes: &[u8]) -> bool {
        self.block.is_intact(bytes)
            && (0..MEMBER_COUNT).all(|member| {
                let record = self.record(member);
                bytes[record + JOB] < JOB_COUNT && bytes[record + LEVEL] <= TOP_STORED_LEVEL
            })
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
}

fn member_fields(slot: Slot, member: usize) -> Vec<FieldDefinition> {
    let number = member + 1;
    let record = slot.record(member);
    let field = |id: &str, label: &str, (offset, storage): (usize, Storage)| {
        slot.field(
            (
                &format!("character_{number}.{id}"),
                &format!("character {number} {label}"),
            ),
            (record + offset, storage),
        )
    };
    let level = |id: &str, label: &str, offset: usize| {
        shown_from_one(field(id, label, (offset, Storage::U8)), record + offset, 99)
    };
    let number_field = |(id, label): (&str, &str), place, (min, max): (i64, i64)| {
        field(id, label, place).min(min).max(max)
    };
    let mut fields = vec![
        level("level", "level", LEVEL),
        number_field(
            ("experience", "experience"),
            (EXPERIENCE, Storage::U24Le),
            (0, 9_999_999),
        ),
        number_field(("hp", "HP"), (HP, Storage::U16Le), (0, 9999)),
        number_field(("max_hp", "max HP"), (MAX_HP, Storage::U16Le), (1, 9999)),
        level("job_level", "job level", JOB_LEVEL),
        number_field(
            ("job_experience", "job experience"),
            (JOB_EXPERIENCE, Storage::U8),
            (0, 99),
        ),
    ];
    fields.extend(
        (BASE_STATS..)
            .zip(STATS)
            .map(|(offset, ids)| number_field(ids, (offset, Storage::U8), (0, 99))),
    );
    for spell_level in 0..MP_LEVELS {
        let offset = MP + spell_level * 2;
        let shown = spell_level + 1;
        fields.push(number_field(
            (&format!("mp_{shown}"), &format!("level {shown} MP")),
            (offset, Storage::U8),
            (0, 99),
        ));
        fields.push(number_field(
            (&format!("max_mp_{shown}"), &format!("level {shown} max MP")),
            (offset + 1, Storage::U8),
            (0, 99),
        ));
    }
    fields
}

fn slot_fields(slot: Slot) -> Vec<FieldDefinition> {
    let start = slot.block.start;
    let mut fields = vec![
        slot.field(("party.gil", "Gil"), (start + GIL, Storage::U24Le))
            .min(0)
            .max(9_999_999),
        slot.field(
            ("party.capacity_points", "Capacity points"),
            (start + CAPACITY_POINTS, Storage::U8),
        )
        .min(0)
        .max(255),
    ];
    fields.extend((0..MEMBER_COUNT).flat_map(|member| member_fields(slot, member)));
    fields
}

fn current_within(current: usize, maximum: usize, storage: Storage) -> Store {
    within_maximum(
        scalar(current, storage),
        scalar(maximum, storage),
        "final_fantasy_iii_maximum",
        "current HP and MP cannot be above their maximum",
    )
}

fn slot_stores(slot: Slot) -> Vec<Store> {
    let mut stores = Vec::new();
    for member in 0..MEMBER_COUNT {
        let record = slot.record(member);
        stores.extend((0..STATS.len()).map(|stat| {
            follow_base_stat(record + BASE_STATS + stat, record + MODIFIED_STATS + stat)
        }));
        stores.push(current_within(record + HP, record + MAX_HP, Storage::U16Le));
        stores.extend((0..MP_LEVELS).map(|level| {
            let current = record + MP + level * 2;
            current_within(current, current + 1, Storage::U8)
        }));
    }
    // The check byte MUST be last, after every other store.
    stores.push(slot.block.seal());
    stores
}

fn definition() -> GameDefinition {
    let signature = rules::Check::new(
        "final_fantasy_iii_save",
        "this file is not a save of the Famicom Final Fantasy III: no save slot passes its check",
        |bytes| Slot::all().any(|slot| slot.holds_party(bytes)),
    );
    let mut runtime = recognized_runtime(signature);
    runtime.verifies_checksums = true;
    runtime.after_edit = Slot::all().flat_map(slot_stores).collect();
    GameDefinition {
        fields: Slot::all().flat_map(slot_fields).collect(),
        description: "Edits the three save slots of the Famicom Final Fantasy III and repairs each edited slot's check byte. The quick working copy is left alone, so load a slot after editing. An edited base stat keeps its equipment bonus. The game recalculates stats and max MP when a level or job changes.".into(),
        runtime,
        ..GameDefinition::new(
            "final-fantasy-iii-famicom".into(),
            "Final Fantasy III (Famicom)".into(),
            "nes".into(),
            8192,
        )
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(vec![definition()], BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::*;

    // ID, slot 1 offset, width, lowest and highest accepted values.
    type Row = (&'static str, usize, usize, u32, u32);

    const ROWS: [Row; 17] = [
        ("party.gil", 0x41c, 3, 0, 9_999_999),
        ("party.capacity_points", 0x41b, 1, 0, 255),
        ("character_1.level", 0x501, 1, 1, 99),
        ("character_1.experience", 0x503, 3, 0, 9_999_999),
        ("character_1.hp", 0x50c, 2, 0, 500),
        ("character_1.max_hp", 0x50e, 2, 500, 9999),
        ("character_1.job_level", 0x510, 1, 1, 99),
        ("character_1.job_experience", 0x511, 1, 0, 99),
        ("character_1.strength", 0x512, 1, 0, 99),
        ("character_1.spirit", 0x516, 1, 0, 99),
        ("character_1.mp_1", 0x530, 1, 0, 9),
        ("character_1.max_mp_8", 0x53f, 1, 9, 99),
        ("character_2.agility", 0x553, 1, 0, 99),
        ("character_3.vitality", 0x594, 1, 0, 99),
        ("character_4.intelligence", 0x5d5, 1, 0, 99),
        ("character_4.mp_8", 0x5fe, 1, 0, 9),
        ("character_4.max_mp_1", 0x5f1, 1, 9, 99),
    ];

    fn number(value: u32) -> SaveValue {
        SaveValue::U32(value)
    }

    fn total(bytes: &[u8], start: usize) -> u8 {
        bytes[start..start + 0x400]
            .iter()
            .fold(0u8, |sum, byte| sum.wrapping_add(*byte))
    }

    fn reseal(bytes: &mut [u8], start: usize) {
        bytes[start + 0x1a] = 0;
        bytes[start + 0x1a] = 0xff - total(bytes, start);
    }

    fn write_slot(bytes: &mut [u8], start: usize) {
        bytes[start..start + 0x400].fill(0x11);
        for member in 0..4 {
            let record = start + 0x100 + member * 0x40;
            bytes[record + 0x0c..record + 0x10].copy_from_slice(&[10, 0, 0xf4, 1]);
            bytes[record + 0x12..record + 0x1c].fill(20);
            bytes[record + 0x30..record + 0x40].fill(9);
        }
        bytes[start + 0x19] = 0x5a;
        reseal(bytes, start);
    }

    fn save() -> Vec<u8> {
        let mut bytes = vec![0x22; 8192];
        write_slot(&mut bytes, 0x400);
        bytes
    }

    fn run(bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, 0, &test_input(bytes), edits)
    }

    fn recognizes(bytes: &[u8]) -> bool {
        let (handler, _) = test_handler(schemas, 0);
        matches!(
            handler.recognize(&test_input(bytes)).outcome,
            SaveRecognitionOutcome::Recognized { .. }
        )
    }

    #[test]
    fn recognizes_only_a_written_slot_with_real_characters() {
        assert!(recognizes(&save()));
        for fill in [0x00, 0xff, 0xa5, 0x5a] {
            assert!(!recognizes(&vec![fill; 8192]), "{fill:#x}");
        }
        for size in [8191, 8193, 32768] {
            let mut bytes = save();
            bytes.resize(size, 0);
            assert!(!recognizes(&bytes), "{size}");
        }
        // A changed byte, a missing marker, an unknown job, and a level above 99.
        for (offset, value, sealed) in [
            (0x41c, 1, false),
            (0x419, 0, true),
            (0x540, 22, true),
            (0x581, 99, true),
        ] {
            let mut bytes = save();
            bytes[offset] = value;
            if sealed {
                reseal(&mut bytes, 0x400);
            }
            assert!(!recognizes(&bytes), "{offset:#x}");
            let result = run(&bytes, &[("slot_1.party.gil", number(1))]);
            assert_eq!(test_error_code(result), "final_fantasy_iii_save");
        }
    }

    #[test]
    fn every_field_writes_its_bytes_and_the_check_byte() {
        let bytes = save();
        for (id, offset, width, low, high) in ROWS {
            for value in [low, high] {
                let id = format!("slot_1.{id}");
                let output = run(&bytes, &[(&id, number(value))]).unwrap();
                let stored = if id.ends_with("level") {
                    value - 1
                } else {
                    value
                };
                assert_eq!(
                    output[offset..offset + width],
                    stored.to_le_bytes()[..width],
                    "{id}"
                );
                assert_eq!(total(&output, 0x400), 0xff, "{id}");
                let stray = changed_offsets(&bytes, &output).into_iter().any(|changed| {
                    !(offset..offset + width).contains(&changed)
                        && changed != offset + 5
                        && changed != 0x41a
                });
                assert!(!stray, "{id}");
            }
        }
    }

    #[test]
    fn writing_current_values_changes_no_bytes() {
        let bytes = save();
        let fields = test_values(schemas, 0, &bytes);
        assert_eq!(fields.len(), 2 + 4 * 27);
        assert_eq!(fields["slot_1.character_1.level"], number(18));
        let edits: Vec<_> = fields
            .iter()
            .map(|(id, value)| (id.as_str(), value.clone()))
            .collect();
        assert_eq!(run(&bytes, &edits).unwrap(), bytes);
    }

    #[test]
    fn an_edited_stat_keeps_the_equipment_bonus() {
        let mut bytes = save();
        bytes[0x517] = 25;
        reseal(&mut bytes, 0x400);
        for (value, modified) in [(40, 45), (99, 99)] {
            let output = run(&bytes, &[("slot_1.character_1.strength", number(value))]).unwrap();
            assert_eq!(output[0x517], modified);
        }
    }

    #[test]
    fn refuses_values_the_game_cannot_hold() {
        for (id, value) in [("character_1.hp", 501), ("character_1.mp_1", 10)] {
            let result = run(&save(), &[(&format!("slot_1.{id}"), number(value))]);
            assert_eq!(test_error_code(result), "final_fantasy_iii_maximum", "{id}");
        }
        for (id, value) in [("party.gil", 10_000_000), ("character_1.level", 100)] {
            assert!(run(&save(), &[(&format!("slot_1.{id}"), number(value))]).is_err());
        }
    }

    #[test]
    fn a_damaged_slot_stays_unchanged() {
        let mut bytes = save();
        write_slot(&mut bytes, 0x800);
        bytes[0x820] ^= 1;
        assert!(!test_values(schemas, 0, &bytes).contains_key("slot_2.party.gil"));
        let output = run(&bytes, &[("slot_1.party.gil", number(7))]).unwrap();
        assert_eq!(output[0x800..], bytes[0x800..]);
        assert_eq!(total(&output, 0x400), 0xff);
    }
}
