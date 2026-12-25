use super::super::rules::{Condition, ReadValue, Scalar, Store};
use super::*;

// Offsets, the slot signature, and the check come from Nathan-R-Og's disassembly (no licence).
// Only facts are used. src/global/ram.asm names the fields.
// Game_Begin in src/global/prg/overworld.asm writes and checks a slot.
// https://github.com/Nathan-R-Og/mother/tree/e62bf5c433d13baf28e196e30fd951256c373dd3
// Data Crystal gives the same slots, offsets, and check (GFDL 1.2, facts only).
// https://datacrystal.tcrf.net/wiki/EarthBound_Beginnings/RAM_map
// No real save was available.

const SLOT_COUNT: usize = 3;
const SLOTS: usize = 0x1700;
const SLOT_LENGTH: usize = 0x300;

// Offsets inside a slot.
const SLOT_MARK: usize = 0x02;
const SLOT_STATE: usize = 0x03;
const WRITTEN: u8 = 0xe9;
const CASH: usize = 0x10;
const BANK: usize = 0x12;
const RECORDS: usize = 0x40;
const RECORD_LENGTH: usize = 0x40;

// Offsets inside a character record.
const MAX_HP: usize = 0x03;
const MAX_PP: usize = 0x05;
const FIGHT: usize = 0x0b;
const LEVEL: usize = 0x10;
const EXPERIENCE: usize = 0x11;
const HP: usize = 0x14;
const PP: usize = 0x16;

// The records that level up, in save order. Guests follow them.
const MEMBERS: [(&str, &str); 4] = [
    ("ninten", "Ninten"),
    ("ana", "Ana"),
    ("lloyd", "Lloyd"),
    ("teddy", "Teddy"),
];

// Record offsets 0x0B to 0x0F.
const STATS: [(&str, &str); 5] = [
    ("fight", "fight"),
    ("speed", "speed"),
    ("wisdom", "wisdom"),
    ("strength", "strength"),
    ("force", "force"),
];

#[derive(Clone, Copy)]
struct Slot(usize);

impl Slot {
    fn all() -> impl Iterator<Item = Self> + Clone {
        (0..SLOT_COUNT).map(Self)
    }

    fn start(self) -> usize {
        SLOTS + self.0 * SLOT_LENGTH
    }

    fn record(self, member: usize) -> usize {
        self.start() + RECORDS + member * RECORD_LENGTH
    }

    // The sum of the little-endian words after the first one.
    fn sum(self, bytes: &[u8]) -> u16 {
        bytes[self.start() + 2..self.start() + SLOT_LENGTH]
            .chunks_exact(2)
            .fold(0, |sum, pair| {
                sum.wrapping_add(u16::from_le_bytes([pair[0], pair[1]]))
            })
    }

    fn check_word(self, bytes: &[u8]) -> u16 {
        u16::from_le_bytes([bytes[self.start()], bytes[self.start() + 1]])
    }

    fn is_intact(self, bytes: &[u8]) -> bool {
        bytes[self.start() + SLOT_MARK] & 0xf0 == 0xb0
            && bytes[self.start() + SLOT_STATE] == WRITTEN
            && self.sum(bytes).wrapping_add(self.check_word(bytes)) == 0
    }

    // All words of an intact slot sum to zero.
    fn seal(self) -> Store {
        let start = self.start();
        Store {
            when: None,
            destination: Scalar {
                offset: start,
                storage: Storage::U16Le,
                mask: None,
            },
            value: ReadValue::with_original(move |original, bytes| {
                let range = start..start + SLOT_LENGTH;
                let keep = bytes[range.clone()] == original[range] || !self.is_intact(original);
                Ok(if keep {
                    self.check_word(bytes)
                } else {
                    0u16.wrapping_sub(self.sum(bytes))
                }
                .into())
            }),
        }
    }

    fn field(
        self,
        (id, label): (&str, &str),
        (offset, storage): (usize, Storage),
    ) -> FieldDefinition {
        let number = self.0 + 1;
        let mut field = catalog_field(
            &format!("slot_{number}.{id}"),
            &format!("Slot {number}: {label}"),
            offset,
            storage,
        );
        field.behavior.present_when = Some(Condition::new(move |bytes| Ok(self.is_intact(bytes))));
        field
    }
}

fn member_fields(slot: Slot, member: usize) -> Vec<FieldDefinition> {
    let (key, name) = MEMBERS[member];
    let record = slot.record(member);
    let field = |(id, label): (&str, &str), (offset, storage), (min, max): (i64, i64)| {
        let mut field = slot
            .field(
                (&format!("{key}.{id}"), &format!("{name} {label}")),
                (record + offset, storage),
            )
            .min(min)
            .max(max);
        // A record without max HP holds no character yet.
        field.behavior.present_when = Some(Condition::new(move |bytes| {
            Ok(slot.is_intact(bytes) && bytes[record + MAX_HP..record + MAX_PP] != [0, 0])
        }));
        field
    };
    let mut fields = vec![
        field(("level", "level"), (LEVEL, Storage::U8), (1, 99)),
        field(
            ("experience", "experience"),
            (EXPERIENCE, Storage::U24Le),
            (0, 999_999),
        ),
        field(("hp", "HP"), (HP, Storage::U16Le), (0, 999)),
        field(("max_hp", "max HP"), (MAX_HP, Storage::U16Le), (1, 999)),
        field(("pp", "PP"), (PP, Storage::U16Le), (0, 999)),
        field(("max_pp", "max PP"), (MAX_PP, Storage::U16Le), (0, 999)),
    ];
    fields.extend(
        (FIGHT..)
            .zip(STATS)
            .map(|(offset, ids)| field(ids, (offset, Storage::U8), (0, 255))),
    );
    fields
}

fn slot_fields(slot: Slot) -> Vec<FieldDefinition> {
    let start = slot.start();
    let mut fields = vec![
        slot.field(("party.cash", "Cash"), (start + CASH, Storage::U16Le))
            .min(0)
            .max(65535),
        slot.field(("party.bank", "Bank money"), (start + BANK, Storage::U24Le))
            .min(0)
            .max(999_999),
    ];
    fields.extend((0..MEMBERS.len()).flat_map(|member| member_fields(slot, member)));
    fields
}

fn slot_stores(slot: Slot) -> Vec<Store> {
    let mut stores = Vec::new();
    for member in 0..MEMBERS.len() {
        let record = slot.record(member);
        for (current, maximum) in [(HP, MAX_HP), (PP, MAX_PP)] {
            stores.push(within_maximum(
                scalar(record + current, Storage::U16Le),
                scalar(record + maximum, Storage::U16Le),
                "earthbound_beginnings_maximum",
                "current HP and PP cannot be above their maximum",
            ));
        }
    }
    // The check word MUST be last, after every other store.
    stores.push(slot.seal());
    stores
}

fn definition() -> GameDefinition {
    let signature = rules::Check::new(
        "earthbound_beginnings_save",
        "this file is not a save of EarthBound Beginnings or Mother: no save slot passes its check",
        |bytes| Slot::all().any(|slot| slot.is_intact(bytes)),
    );
    let mut runtime = recognized_runtime(signature);
    runtime.verifies_checksums = true;
    runtime.after_edit = Slot::all().flat_map(slot_stores).collect();
    GameDefinition {
        fields: Slot::all().flat_map(slot_fields).collect(),
        description: "Edits the three save slots of EarthBound Beginnings (Mother) and repairs each edited slot's check word. Not tested with a save from a real cartridge or emulator. The last-save copy is left alone, so load a slot after editing. Offense, defense, names and items are not edited.".into(),
        runtime,
        ..GameDefinition::new(
            "earthbound-beginnings".into(),
            "EarthBound Beginnings / Mother".into(),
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

    const ROWS: [Row; 15] = [
        ("party.cash", 0x1710, 2, 0, 65535),
        ("party.bank", 0x1712, 3, 0, 999_999),
        ("ninten.level", 0x1750, 1, 1, 99),
        ("ninten.experience", 0x1751, 3, 0, 999_999),
        ("ninten.hp", 0x1754, 2, 0, 500),
        ("ninten.max_hp", 0x1743, 2, 500, 999),
        ("ninten.pp", 0x1756, 2, 0, 50),
        ("ninten.max_pp", 0x1745, 2, 50, 999),
        ("ninten.fight", 0x174b, 1, 0, 255),
        ("ana.speed", 0x178c, 1, 0, 255),
        ("ana.wisdom", 0x178d, 1, 0, 255),
        ("lloyd.strength", 0x17ce, 1, 0, 255),
        ("teddy.force", 0x180f, 1, 0, 255),
        ("teddy.hp", 0x1814, 2, 0, 500),
        ("lloyd.level", 0x17d0, 1, 1, 99),
    ];

    fn number(value: u32) -> SaveValue {
        SaveValue::U32(value)
    }

    fn total(bytes: &[u8], start: usize) -> u16 {
        bytes[start..start + 0x300]
            .chunks_exact(2)
            .fold(0u16, |sum, pair| {
                sum.wrapping_add(u16::from_le_bytes([pair[0], pair[1]]))
            })
    }

    fn reseal(bytes: &mut [u8], start: usize) {
        bytes[start..start + 2].fill(0);
        let word = 0u16.wrapping_sub(total(bytes, start));
        bytes[start..start + 2].copy_from_slice(&word.to_le_bytes());
    }

    fn write_slot(bytes: &mut [u8], start: usize) {
        bytes[start..start + 0x300].fill(0x11);
        bytes[start + 2] = 0xb0;
        bytes[start + 3] = 0xe9;
        bytes[start + 0x12..start + 0x15].copy_from_slice(&[9, 0, 0]);
        for member in 0..4 {
            let record = start + 0x40 + member * 0x40;
            bytes[record + 0x03..record + 0x07].copy_from_slice(&[0xf4, 1, 50, 0]);
            bytes[record + 0x11..record + 0x14].copy_from_slice(&[7, 0, 0]);
            bytes[record + 0x14..record + 0x18].copy_from_slice(&[10, 0, 5, 0]);
        }
        reseal(bytes, start);
    }

    fn save() -> Vec<u8> {
        let mut bytes = vec![0x22; 8192];
        write_slot(&mut bytes, 0x1700);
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
    fn recognizes_only_a_slot_with_marks_and_a_zero_sum() {
        assert!(recognizes(&save()));
        for fill in [0x00, 0xff, 0xa5] {
            assert!(!recognizes(&vec![fill; 8192]), "{fill:#x}");
        }
        for size in [8191, 8193, 32768] {
            let mut bytes = save();
            bytes.resize(size, 0);
            assert!(!recognizes(&bytes), "{size}");
        }
        for (offset, value, sealed) in [(0x1710, 1, false), (0x1702, 0xa0, true), (0x1703, 0, true)]
        {
            let mut bytes = save();
            bytes[offset] = value;
            if sealed {
                reseal(&mut bytes, 0x1700);
            }
            assert!(!recognizes(&bytes), "{offset:#x}");
            let result = run(&bytes, &[("slot_1.party.cash", number(1))]);
            assert_eq!(test_error_code(result), "earthbound_beginnings_save");
        }
    }

    #[test]
    fn every_field_writes_its_bytes_and_the_check_word() {
        let bytes = save();
        for (id, offset, width, low, high) in ROWS {
            for value in [low, high] {
                let id = format!("slot_1.{id}");
                let output = run(&bytes, &[(&id, number(value))]).unwrap();
                assert_eq!(
                    output[offset..offset + width],
                    value.to_le_bytes()[..width],
                    "{id}"
                );
                assert_eq!(total(&output, 0x1700), 0, "{id}");
                let stray = changed_offsets(&bytes, &output).into_iter().any(|changed| {
                    !(offset..offset + width).contains(&changed)
                        && !(0x1700..0x1702).contains(&changed)
                });
                assert!(!stray, "{id}");
            }
        }
    }

    #[test]
    fn writing_current_values_changes_no_bytes() {
        let bytes = save();
        let fields = test_values(schemas, 0, &bytes);
        assert_eq!(fields.len(), 2 + 4 * 11);
        let edits: Vec<_> = fields
            .iter()
            .map(|(id, value)| (id.as_str(), value.clone()))
            .collect();
        assert_eq!(run(&bytes, &edits).unwrap(), bytes);
    }

    #[test]
    fn refuses_bad_values_and_hides_empty_records_and_slots() {
        for id in ["slot_1.ninten.hp", "slot_1.ninten.pp"] {
            let result = run(&save(), &[(id, number(501))]);
            assert_eq!(
                test_error_code(result),
                "earthbound_beginnings_maximum",
                "{id}"
            );
        }
        assert!(run(&save(), &[("slot_1.ninten.level", number(100))]).is_err());
        let mut bytes = save();
        bytes[0x1783..0x1785].fill(0);
        reseal(&mut bytes, 0x1700);
        let fields = test_values(schemas, 0, &bytes);
        assert!(!fields.keys().any(|id| id.starts_with("slot_1.ana.")));
        assert!(!fields.keys().any(|id| id.starts_with("slot_2.")));
    }

    #[test]
    fn a_damaged_slot_stays_unchanged() {
        let mut bytes = save();
        write_slot(&mut bytes, 0x1a00);
        bytes[0x1a20] ^= 1;
        let output = run(&bytes, &[("slot_1.party.cash", number(7))]).unwrap();
        assert_eq!(output[0x1a00..], bytes[0x1a00..]);
        assert_eq!(total(&output, 0x1700), 0);
    }
}
