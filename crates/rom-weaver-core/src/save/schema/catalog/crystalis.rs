use super::super::rules::{Condition, Store};
use super::*;

// Offsets and the slot check come from two disassemblies. Neither has a licence.
// Only facts are used. crystalisdisassembly: prg_0xB copies and stamps a save,
// prg_0xF compares both copies at reset, and prg_0xD shows money and experience.
// https://github.com/crystalisdisassembly/crystalisdisassembly/tree/b049e8be6238b6b790dd0ffdae41dd1d6048b9b2
// crystalis-randomizer: notes/save and notes/ram agree on the layout.
// https://github.com/crystalis-randomizer/crystalis-randomizer/tree/497731dfe666fd51f6e6335d8dcd67385c0b696b
// No real save was available.
// The stored 8-bit sum is read only when the copies differ, and it never matches.

const SLOT_COUNT: usize = 2;
// Each slot is stored twice.
const COPIES: [[usize; 2]; SLOT_COUNT] = [[0x1100, 0x1400], [0x1700, 0x1a00]];
const SLOT_LENGTH: usize = 0x300;
const MAGIC_AT: usize = 0x2fd;
const MAGIC: &[u8; 3] = b"AMI";

// Offsets inside a slot.
const MONEY: usize = 0x80;
const EXPERIENCE: usize = 0x82;
const MP: usize = 0x86;
const MAX_MP: usize = 0x87;
const MAX_HP: usize = 0xf5;
const HP: usize = 0xf6;
const LEVEL: usize = 0xf7;

// ID, label, slot offset, storage, lowest and highest values
type Row = (&'static str, &'static str, usize, Storage, (i64, i64));

const FIELDS: [Row; 7] = [
    ("money", "Money", MONEY, Storage::U16Le, (0, 65535)),
    (
        "experience",
        "Experience",
        EXPERIENCE,
        Storage::U16Le,
        (0, 65535),
    ),
    ("level", "Level", LEVEL, Storage::U8, (1, 16)),
    ("hp", "HP", HP, Storage::U8, (1, 255)),
    ("max_hp", "Max HP", MAX_HP, Storage::U8, (1, 255)),
    ("mp", "MP", MP, Storage::U8, (0, 255)),
    ("max_mp", "Max MP", MAX_MP, Storage::U8, (0, 255)),
];

#[derive(Clone, Copy)]
struct Slot(usize);

impl Slot {
    fn all() -> impl Iterator<Item = Self> + Clone {
        (0..SLOT_COUNT).map(Self)
    }

    fn start(self) -> usize {
        COPIES[self.0][0]
    }

    fn mirror(self) -> usize {
        COPIES[self.0][1]
    }

    // Both copies carry the marker and agree, as the game leaves them.
    fn is_intact(self, bytes: &[u8]) -> bool {
        let first = &bytes[self.start()..self.start() + SLOT_LENGTH];
        first[MAGIC_AT..] == *MAGIC && first == &bytes[self.mirror()..self.mirror() + SLOT_LENGTH]
    }
}

fn slot_fields(slot: Slot) -> impl Iterator<Item = FieldDefinition> {
    let number = slot.0 + 1;
    FIELDS
        .iter()
        .map(move |&(id, label, offset, storage, (min, max))| {
            let mut field = catalog_field(
                &format!("slot_{number}.hero.{id}"),
                &format!("Slot {number}: {label}"),
                slot.start() + offset,
                storage,
            )
            .min(min)
            .max(max);
            field.behavior.present_when =
                Some(Condition::new(move |bytes| Ok(slot.is_intact(bytes))));
            field
        })
}

fn slot_stores(slot: Slot) -> Vec<Store> {
    let start = slot.start();
    let mut stores: Vec<_> = [(HP, MAX_HP), (MP, MAX_MP)]
        .into_iter()
        .map(|(current, maximum)| {
            within_maximum(
                scalar(start + current, Storage::U8),
                scalar(start + maximum, Storage::U8),
                "crystalis_maximum",
                "current HP and MP cannot be above their maximum",
            )
        })
        .collect();
    // The second copy MUST be written last, from the finished first copy.
    stores.extend(FIELDS.iter().map(|&(_, _, offset, storage, _)| {
        copied_when_changed(
            scalar(start + offset, storage),
            scalar(slot.mirror() + offset, storage),
        )
    }));
    stores
}

fn definition() -> GameDefinition {
    let signature = rules::Check::new(
        "crystalis_save",
        "this file is not a save of Crystalis: no save slot has two matching marked copies",
        |bytes| Slot::all().any(|slot| slot.is_intact(bytes)),
    );
    let mut runtime = recognized_runtime(signature);
    if let Some(recognition) = &mut runtime.recognition {
        recognition.reasons = vec![SaveRecognitionReason::SignatureValid];
    }
    runtime.after_edit = Slot::all().flat_map(slot_stores).collect();
    GameDefinition {
        fields: Slot::all().flat_map(slot_fields).collect(),
        description: "Edits the two save slots of Crystalis and writes both copies of each. Not tested with a save from a real cartridge or emulator. A changed level does not change max HP, max MP or the experience needed for the next level.".into(),
        runtime,
        ..GameDefinition::new("crystalis".into(), "Crystalis".into(), "nes".into(), 8192)
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(vec![definition()], BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::*;

    // ID, offset in a slot, width, lowest and highest accepted values.
    const ROWS: [(&str, usize, usize, u32, u32); 7] = [
        ("money", 0x80, 2, 0, 65535),
        ("experience", 0x82, 2, 0, 65535),
        ("level", 0xf7, 1, 1, 16),
        ("hp", 0xf6, 1, 1, 100),
        ("max_hp", 0xf5, 1, 100, 255),
        ("mp", 0x86, 1, 0, 40),
        ("max_mp", 0x87, 1, 40, 255),
    ];

    fn number(value: u32) -> SaveValue {
        SaveValue::U32(value)
    }

    fn write_slot(bytes: &mut [u8], [start, mirror]: [usize; 2]) {
        bytes[start..start + 0x300].fill(0x11);
        bytes[start + 0x86..start + 0x88].copy_from_slice(&[20, 40]);
        bytes[start + 0xf5..start + 0xf8].copy_from_slice(&[100, 50, 3]);
        bytes[start + 0x2fd..start + 0x300].copy_from_slice(b"AMI");
        bytes.copy_within(start..start + 0x300, mirror);
    }

    fn save() -> Vec<u8> {
        let mut bytes = vec![0x22; 8192];
        write_slot(&mut bytes, [0x1100, 0x1400]);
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
    fn recognizes_only_matching_marked_copies() {
        assert!(recognizes(&save()));
        for fill in [0x00, 0xff, 0xa5] {
            assert!(!recognizes(&vec![fill; 8192]), "{fill:#x}");
        }
        for size in [8191, 8193, 32768] {
            let mut bytes = save();
            bytes.resize(size, 0);
            assert!(!recognizes(&bytes), "{size}");
        }
        // A copy that differs, then a wrong marker in both copies.
        for offsets in [&[0x1480][..], &[0x13fd, 0x16fd]] {
            let mut bytes = save();
            for &offset in offsets {
                bytes[offset] ^= 1;
            }
            assert!(!recognizes(&bytes), "{offsets:x?}");
            let result = run(&bytes, &[("slot_1.hero.money", number(1))]);
            assert_eq!(test_error_code(result), "crystalis_save");
        }
    }

    #[test]
    fn every_field_writes_both_copies_and_nothing_else() {
        let bytes = save();
        for (id, offset, width, low, high) in ROWS {
            for value in [low, high] {
                let id = format!("slot_1.hero.{id}");
                let output = run(&bytes, &[(&id, number(value))]).unwrap();
                let copies = [0x1100 + offset, 0x1400 + offset];
                for start in copies {
                    assert_eq!(
                        output[start..start + width],
                        value.to_le_bytes()[..width],
                        "{id}"
                    );
                }
                let stray = changed_offsets(&bytes, &output).into_iter().any(|changed| {
                    !copies
                        .iter()
                        .any(|&start| (start..start + width).contains(&changed))
                });
                assert!(!stray, "{id}");
            }
        }
    }

    #[test]
    fn writing_current_values_changes_no_bytes() {
        let bytes = save();
        let fields = test_values(schemas, 0, &bytes);
        assert_eq!(fields.len(), 7);
        let edits: Vec<_> = fields
            .iter()
            .map(|(id, value)| (id.as_str(), value.clone()))
            .collect();
        assert_eq!(run(&bytes, &edits).unwrap(), bytes);
    }

    #[test]
    fn refuses_values_above_their_limits() {
        for (id, value) in [("hp", 101), ("mp", 41)] {
            let result = run(&save(), &[(&format!("slot_1.hero.{id}"), number(value))]);
            assert_eq!(test_error_code(result), "crystalis_maximum", "{id}");
        }
        assert!(run(&save(), &[("slot_1.hero.level", number(17))]).is_err());
    }

    #[test]
    fn a_damaged_slot_stays_unchanged() {
        let mut bytes = save();
        write_slot(&mut bytes, [0x1700, 0x1a00]);
        bytes[0x1a20] ^= 1;
        let output = run(&bytes, &[("slot_1.hero.money", number(7))]).unwrap();
        assert_eq!(output[0x1700..], bytes[0x1700..]);
    }
}
