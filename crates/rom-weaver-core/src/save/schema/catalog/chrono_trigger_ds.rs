//! Chrono Trigger (Nintendo DS).
//!
//! A raw 64 KiB save holds a 0x28-byte header and then three slots of 0x2800 bytes.
//! A slot starts with the sum of its other bytes.
//! An edit rewrites the sum of a valid slot. A damaged or unused slot keeps its bytes.
//! The system data after the slots stays unchanged.
//!
//! Facts only, from `SaveData.cs`, `Character.cs`, and `General.cs`:
//! <https://github.com/turtle-insect/ChronoTrigger/tree/c8330043ff458b2722a545db6d705729c5d86aaa/ChronoTrigger>.
//! It sums a shorter range. Real North American saves prove the range used here.
//! They also prove that names are full-width Shift-JIS.

use super::chrono_trigger::CHARACTERS;
use super::*;
use tracing::debug;

const SAVE_SIZE: usize = 0x1_0000;
/// Shift-JIS for "formatted file data", at offset 4.
const SIGNATURE: &[u8] =
    b"\x83t\x83H\x81[\x83}\x83b\x83g\x8d\xcf\x82\xdd\x83t\x83@\x83C\x83\x8b\x83f\x81[\x83^\x81I";
const HEADER_LENGTH: usize = 0x28;
const SLOTS: usize = 3;
const SLOT_LENGTH: usize = 0x2800;
const SILVER_POINTS: usize = 0x27a;
const CAT_FOOD: usize = 0x287;
const NAMES: usize = 0xc98;
const NAME_STRIDE: usize = 0x10;
const EPOCH_NAME: usize = 0xd08;
const NAME_UNITS: usize = 5;
const GOLD: usize = 0xd44;

fn slot_start(slot: usize) -> usize {
    HEADER_LENGTH + slot * SLOT_LENGTH
}

fn sum(bytes: &[u8], start: usize) -> u32 {
    bytes[start + 4..start + SLOT_LENGTH]
        .iter()
        .map(|&byte| u32::from(byte))
        .sum()
}

fn is_valid(bytes: &[u8], start: usize) -> bool {
    // A zero-filled slot has a zero sum, so zero marks an unused slot.
    let sum = sum(bytes, start);
    sum != 0 && bytes[start..].starts_with(&sum.to_le_bytes())
}

fn checksum_store(start: usize) -> rules::Store {
    let stored = scalar(start, Storage::U32Le);
    rules::Store {
        when: None,
        destination: stored.clone(),
        value: rules::ReadValue::with_original(move |original, bytes| {
            if is_valid(original, start) {
                Ok(i64::from(sum(bytes, start)))
            } else {
                stored.read(bytes)
            }
        }),
    }
}

fn name_codec() -> text::TextCodec {
    let glyphs = glyph_runs(&[
        (0x824f, "0123456789"),
        (0x8260, "ABCDEFGHIJKLMNOPQRSTUVWXYZ"),
        (0x8281, "abcdefghijklmnopqrstuvwxyz"),
        (0x8148, "?!"),
    ]);
    let mut codec = with_glyphs(ascii_name_codec("", NAME_UNITS, 0, true, "name"), &glyphs);
    codec.unit = text::TextUnit::U16Be;
    codec.max_units = Some(NAME_UNITS);
    codec.decode_invalid = text::DecodeInvalid::Replacement {
        character: char::REPLACEMENT_CHARACTER,
    };
    codec
}

/// Returns the ID, label, and slot offset of each name.
fn names() -> impl Iterator<Item = (&'static str, &'static str, usize)> {
    CHARACTERS
        .into_iter()
        .enumerate()
        .map(|(index, (id, name))| (id, name, NAMES + index * NAME_STRIDE))
        .chain([("epoch", "Epoch", EPOCH_NAME)])
}

fn slot_fields(slot: usize) -> Vec<FieldDefinition> {
    let (start, number) = (slot_start(slot), slot + 1);
    let amount = |id: &str, label: &str, offset: usize, storage: Storage| {
        catalog_field(
            &format!("slot{number}_party.{id}"),
            &format!("Slot {number} {label}"),
            start + offset,
            storage,
        )
        .min(0)
    };
    let mut fields = vec![
        amount("gold", "gold", GOLD, Storage::U32Le).max(9_999_999),
        amount("silver_points", "Silver Points", SILVER_POINTS, Storage::U8).max(255),
        amount("cat_food", "cat food", CAT_FOOD, Storage::U8).max(255),
    ];
    fields.extend(names().map(|(id, name, offset)| {
        name_text(
            catalog_field(
                &format!("slot{number}_names.{id}"),
                &format!("Slot {number} name of {name}"),
                start + offset,
                Storage::Ascii,
            ),
            (NAME_UNITS * 2) as u8,
            NAME_UNITS as u8,
            "name",
        )
    }));
    for field in &mut fields {
        field.behavior.present_when = Some(rules::Condition::new(move |bytes| {
            Ok(is_valid(bytes, start))
        }));
    }
    fields
}

fn after_edit() -> Vec<rules::Store> {
    let mut stores: Vec<_> = (0..SLOTS)
        .flat_map(|slot| {
            names().map(move |(_, _, offset)| {
                let name = slot_start(slot) + offset;
                refuse_blank_name(name..name + NAME_UNITS * 2, &[0], "save_name_empty")
            })
        })
        .collect();
    stores.extend((0..SLOTS).map(|slot| checksum_store(slot_start(slot))));
    stores
}

fn game() -> GameDefinition {
    let mut runtime = recognized_runtime(rules::Check::new(
        "save_checksum",
        "no save slot has a valid checksum",
        |bytes| {
            let formatted = bytes[4..].starts_with(SIGNATURE);
            let used = (0..SLOTS).any(|slot| is_valid(bytes, slot_start(slot)));
            if !(formatted && used) {
                debug!(formatted, used, "not a Chrono Trigger DS save");
            }
            formatted && used
        },
    ));
    runtime.verifies_checksums = true;
    runtime.after_edit = after_edit();
    GameDefinition {
        fields: (0..SLOTS).flat_map(slot_fields).collect(),
        description: "Edits gold, Silver Points, cat food, and the names of the seven characters \
            and the Epoch in the three save slots of a raw 64 KiB save. Character stats, the \
            party, and items are unsupported. Requires a game-made template."
            .into(),
        runtime,
        ..GameDefinition::new(
            "chrono-trigger-ds".into(),
            "Chrono Trigger (Nintendo DS)".into(),
            "nintendo-ds".into(),
            SAVE_SIZE,
        )
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(
        vec![game()],
        BTreeMap::from([("name".into(), name_codec())]),
        false,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    const SLOT: usize = 0x2800;
    const CRONO: [u8; 10] = [0x82, 0x62, 0x82, 0x92, 0x82, 0x8f, 0x82, 0x8e, 0x82, 0x8f];

    fn seal(bytes: &mut [u8], slot: usize) {
        let start = 0x28 + slot * SLOT;
        let total: u64 = bytes[start + 4..start + SLOT]
            .iter()
            .map(|&byte| u64::from(byte))
            .sum();
        bytes[start..start + 4].copy_from_slice(&(total as u32).to_le_bytes());
    }

    // Slots 1 and 3 are used. Slot 2 is unused.
    fn save() -> Vec<u8> {
        let mut bytes = vec![0u8; SAVE_SIZE];
        bytes[4..4 + SIGNATURE.len()].copy_from_slice(SIGNATURE);
        for slot in [0, 2] {
            let start = 0x28 + slot * SLOT;
            for name in 0..8 {
                let name = start + 0xc98 + name * 0x10;
                bytes[name..name + 10].copy_from_slice(&CRONO);
            }
            seal(&mut bytes, slot);
        }
        bytes
    }

    fn run(bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, 0, &test_input(bytes), edits)
    }

    #[test]
    fn fields_write_their_offsets_and_the_slot_sum() {
        let text = |name: &str| SaveValue::Text(name.into());
        let cases = [
            (
                "slot1_party.gold",
                SaveValue::U32(9_999_999),
                0xd6c,
                vec![0x7f, 0x96, 0x98, 0],
            ),
            (
                "slot1_party.silver_points",
                SaveValue::U32(255),
                0x2a2,
                vec![255],
            ),
            ("slot1_party.cat_food", SaveValue::U32(9), 0x2af, vec![9]),
            (
                "slot1_names.crono",
                text("Ab"),
                0xcc0,
                vec![0x82, 0x60, 0x82, 0x82, 0, 0, 0, 0, 0, 0],
            ),
            (
                "slot1_names.magus",
                text("Z9?!a"),
                0xd20,
                vec![0x82, 0x79, 0x82, 0x58, 0x81, 0x48, 0x81, 0x49, 0x82, 0x81],
            ),
            (
                "slot1_names.epoch",
                text("E"),
                0xd30,
                vec![0x82, 0x64, 0, 0, 0, 0, 0, 0, 0, 0],
            ),
            (
                "slot3_party.gold",
                SaveValue::U32(1),
                0xd6c + 2 * SLOT,
                vec![1, 0, 0, 0],
            ),
        ];
        let original = save();
        for (field, value, offset, expected) in cases {
            let output = run(&original, &[(field, value)]).expect(field);
            assert_eq!(output[offset..offset + expected.len()], expected, "{field}");
            let slot = (offset - 0x28) / SLOT;
            let mut resealed = output.clone();
            seal(&mut resealed, slot);
            assert_eq!(output, resealed, "{field} sum");
            let sum = 0x28 + slot * SLOT..0x2c + slot * SLOT;
            let outside: Vec<_> = changed_offsets(&original, &output)
                .into_iter()
                .filter(|changed| !(offset..offset + expected.len()).contains(changed))
                .filter(|changed| !sum.contains(changed))
                .collect();
            assert!(outside.is_empty(), "{field} changed {outside:?}");
        }
    }

    #[test]
    fn values_and_bad_edits() {
        let original = save();
        assert_eq!(run(&original, &[]).unwrap(), original);
        let values = test_values(schemas, 0, &original);
        assert_eq!(values["slot1_names.crono"], SaveValue::Text("Crono".into()));
        assert!(!values.contains_key("slot2_party.gold"));
        for (field, value) in [
            ("slot1_party.gold", SaveValue::U32(10_000_000)),
            ("slot1_party.cat_food", SaveValue::U32(256)),
            ("slot1_names.crono", SaveValue::Text(String::new())),
            ("slot1_names.crono", SaveValue::Text("Sixsix".into())),
            ("slot1_names.crono", SaveValue::Text("a b".into())),
            ("slot2_party.gold", SaveValue::U32(1)),
        ] {
            assert!(
                run(&original, &[(field, value.clone())]).is_err(),
                "{field} {value:?}"
            );
        }
    }

    #[test]
    fn a_damaged_slot_stays_unchanged_while_another_is_edited() {
        let mut bytes = save();
        bytes[0x28 + 2 * SLOT + 0x100] ^= 1;
        assert!(!test_values(schemas, 0, &bytes).contains_key("slot3_party.gold"));
        let output = run(&bytes, &[("slot1_party.gold", SaveValue::U32(5))]).unwrap();
        assert_eq!(output[0x28 + SLOT..], bytes[0x28 + SLOT..]);
    }

    #[test]
    fn saves_without_a_signature_or_valid_slot_are_refused() {
        for byte in [0x00, 0xff, 0xa5] {
            assert!(run(&vec![byte; SAVE_SIZE], &[]).is_err());
        }
        let mut unsigned = save();
        unsigned[4] ^= 1;
        assert!(run(&unsigned, &[]).is_err());
        let mut damaged = save();
        damaged[0x200] ^= 1;
        damaged[0x200 + 2 * SLOT] ^= 1;
        assert!(run(&damaged, &[]).is_err());
    }
}
