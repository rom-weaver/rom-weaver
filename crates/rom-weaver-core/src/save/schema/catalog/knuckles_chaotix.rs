use super::super::rules::{Check, Condition, ReadValue, Scalar, Store};
use super::*;

// Offsets, the checksum, and copy fallback follow the game code as disassembled (facts only, no license):
// https://github.com/sonicretro/chaotix/blob/46300f42849ba83f440d4d7e06e70e5c88bb0674/src/main.asm
// Character names follow the disassembly. Act and time-of-day names also follow https://github.com/jcfieldsdev/chaotix-save-editor/blob/08326f7f3bf7d3e9e571f9448831d24d60353700/save%20format.md
const COPY_SIZE: usize = 0x100;
const CHECKSUM_OFFSET: usize = 2;
const SLOT_BASES: [usize; 3] = [0x04, 0x24, 0x44];
// The game treats a slot as unused when its Botanic Base act, the top three bits, is zero.
const FIRST_ACT_BITS: u8 = 0xe0;
// The data load screen has one digit for hours (disassembly routine sub_8BEBD8). Time is stored in 1/64 seconds.
const MAX_PLAY_TIME: i64 = 10 * 60 * 60 * 64 - 1;
const MAX_SCORE: i64 = 9_999_999;

fn checksum(copy: &[u8]) -> u16 {
    let data = &copy[4..COPY_SIZE];
    data.iter()
        .zip((0..data.len() as u16).rev())
        .fold(0x4b52, |sum, (byte, counter)| {
            // The 68000 adds the byte to the low byte only, then adds its carry with the counter.
            let (low, carry) = (sum as u8).overflowing_add(*byte);
            (sum & 0xff00 | u16::from(low))
                .wrapping_add(counter)
                .wrapping_add(u16::from(carry))
        })
}

fn has_valid_checksum(copy: &[u8]) -> bool {
    copy[CHECKSUM_OFFSET..CHECKSUM_OFFSET + 2] == checksum(copy).to_be_bytes()
}

// Slots 1 to 3 never reach this part of the fill pattern that the game writes once.
fn has_fill_pattern(copy: &[u8]) -> bool {
    copy[0x54..0xc0]
        .chunks_exact(6)
        .all(|chunk| chunk == [0x9e, 0xfb, 0, 0, 0, 1])
}

// A stride of 2 is the padded form, with each data byte at an odd offset.
fn copy_candidate(index: usize, stride: usize) -> layout::Candidate {
    let spans: Vec<_> = (0..COPY_SIZE)
        .map(|offset| layout::Span {
            logical_offset: offset,
            physical_offset: (index * COPY_SIZE + offset) * stride + stride - 1,
            length: 1,
        })
        .collect();
    let data = spans.clone();
    layout::Candidate {
        spans,
        predicates: vec![Condition::new(move |save| {
            let copy: Vec<u8> = data.iter().map(|span| save[span.physical_offset]).collect();
            Ok(has_valid_checksum(&copy))
        })],
        ..Default::default()
    }
}

fn slot_fields(number: usize, base: usize) -> Vec<FieldDefinition> {
    let field = |id: &str, label: &str, offset: usize, storage: Storage| {
        let mut field = catalog_field(
            &format!("slot_{number}.{id}"),
            &format!("Slot {number}: {label}"),
            base + offset,
            storage,
        );
        field.behavior.present_when = Some(Condition::new(move |bytes| {
            Ok(bytes[base] & FIRST_ACT_BITS != 0)
        }));
        field
    };
    let acts = [
        ("acts.botanic_base", "Botanic Base act", 0xe000),
        ("acts.speed_slider", "Speed Slider act", 0x1c00),
        ("acts.amazing_arena", "Amazing Arena act", 0x0380),
        ("acts.techno_tower", "Techno Tower act", 0x0070),
        ("acts.marina_madness", "Marina Madness act", 0x000e),
    ];
    let act_choices = choices(&[
        ("Act 1", 1),
        ("Act 2", 2),
        ("Act 3", 3),
        ("Act 4", 4),
        ("Act 5", 5),
        ("Clear", 6),
    ]);
    let mut fields: Vec<_> = acts
        .into_iter()
        .map(|(id, label, mask)| {
            field(id, label, 0, Storage::U16Be)
                .mask(mask)
                .choices(act_choices.clone())
                .min(1)
                .max(6)
        })
        .collect();
    fields.extend([
        field("state.character", "Previous character", 2, Storage::U8)
            .mask(0xe0)
            .choices(choices(&[
                ("Mighty", 0),
                ("Knuckles", 2),
                ("Vector", 3),
                ("Charmy", 4),
                ("Heavy", 5),
                ("Bomb", 6),
                ("Espio", 7),
            ]))
            .min(0)
            .max(7),
        field("state.time_of_day", "Time of day", 2, Storage::U8)
            .mask(0x18)
            .choices(choices(&[
                ("Morning", 0),
                ("Day", 1),
                ("Sunset", 2),
                ("Night", 3),
            ]))
            .min(0)
            .max(3),
        field(
            "state.time_changes_next",
            "Time of day changes after the next act",
            2,
            Storage::Bit,
        )
        .bit(2),
        // Values from 6 up mean all six Chaos Rings. After stage 11 the game returns to 6.
        field(
            "progress.special_stage",
            "Special stage (6 or more: all Chaos Rings)",
            3,
            Storage::U8,
        )
        .min(0)
        .max(11),
        field("progress.score", "Score", 4, Storage::U32Be)
            .min(0)
            .max(MAX_SCORE),
        field(
            "progress.play_time",
            "Play time (1/64 seconds)",
            8,
            Storage::U32Be,
        )
        .min(0)
        .max(MAX_PLAY_TIME),
    ]);
    fields
}

fn definition(size: usize) -> GameDefinition {
    let stride = size / (2 * COPY_SIZE);
    let check = Check::new(
        "knuckles_chaotix_checksum",
        "the save does not match the Knuckles' Chaotix checksum and fill pattern",
        |copy| has_valid_checksum(copy) && has_fill_pattern(copy),
    );
    let fields = SLOT_BASES
        .into_iter()
        .enumerate()
        .flat_map(|(index, base)| slot_fields(index + 1, base))
        .collect();
    GameDefinition {
        fields,
        description: "Edits the used slots of Knuckles' Chaotix 32X SRAM, then writes both copies and their checksums. Requires a game-made save.".into(),
        runtime: runtime::Runtime {
            verifies_checksums: true,
            logical_size: Some(COPY_SIZE),
            layout: Some(layout::Layout {
                groups: vec![layout::Group {
                    id: "save".into(),
                    logical_offset: 0,
                    logical_length: COPY_SIZE,
                    copies: layout::Copies::Fixed {
                        candidates: (0..2).map(|index| copy_candidate(index, stride)).collect(),
                    },
                    selection: layout::Selection::FirstValid,
                    write: layout::WritePolicy::CloneSelectedToAll,
                    empty: Vec::new(),
                    empty_if_no_signature: false,
                }],
            }),
            after_edit: vec![Store {
                when: None,
                destination: Scalar {
                    offset: CHECKSUM_OFFSET,
                    storage: Storage::U16Be,
                    mask: None,
                },
                value: ReadValue::new(|copy| Ok(i64::from(checksum(copy)))),
            }],
            ..recognized_runtime(check)
        },
        ..GameDefinition::new(
            format!("knuckles-chaotix-{size}"),
            "Knuckles' Chaotix".into(),
            "genesis".into(),
            size,
        )
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(
        [512, 1024].into_iter().map(definition).collect(),
        BTreeMap::new(),
        false,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    // Slot 1 of the fixture: acts 2, 3, 4, 5, 1; Knuckles; Day, changing next; stage 3.
    const SLOT_1: [u8; 12] = [0x4e, 0x52, 0x4c, 3, 0, 1, 0x02, 0x03, 0, 2, 0x04, 0x06];

    // The default data the game writes, plus one used slot.
    fn copy() -> Vec<u8> {
        let mut copy = vec![0; 0x100];
        for chunk in copy[0x30..0xc0].chunks_exact_mut(6) {
            chunk.copy_from_slice(&[0x9e, 0xfb, 0, 0, 0, 1]);
        }
        copy[0x04..0x10].copy_from_slice(&SLOT_1);
        seal(&mut copy);
        copy
    }

    fn seal(copy: &mut [u8]) {
        let sum = checksum(copy).to_be_bytes();
        copy[2..4].copy_from_slice(&sum);
    }

    fn file(first: &[u8], second: &[u8], stride: usize) -> Vec<u8> {
        let logical = [first, second].concat();
        if stride == 1 {
            return logical;
        }
        logical.iter().flat_map(|byte| [0xff, *byte]).collect()
    }

    fn input(bytes: Vec<u8>) -> SaveDetectionInput {
        SaveDetectionInput {
            bytes,
            selected_game: None,
            rom_sha1: None,
        }
    }

    fn run(bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        let index = usize::from(bytes.len() == 1024);
        test_run(schemas, index, &input(bytes.to_vec()), edits)
    }

    fn values(bytes: Vec<u8>) -> BTreeMap<String, SaveValue> {
        let (handler, identity) = test_handler(schemas, usize::from(bytes.len() == 1024));
        let document = handler.parse(&input(bytes), &identity).unwrap();
        document
            .fields
            .into_iter()
            .map(|field| (field.id, field.value))
            .collect()
    }

    fn recognizes(bytes: Vec<u8>) -> bool {
        schemas().into_iter().any(|handler| {
            matches!(
                handler.recognize(&input(bytes.clone())).outcome,
                SaveRecognitionOutcome::Recognized { .. }
            )
        })
    }

    #[test]
    fn checksum_matches_the_game_default_data() {
        let mut copy = copy();
        copy[0x04..0x10].fill(0);
        assert_eq!(checksum(&copy), 0xca6f);
        copy[0x04..0x10].copy_from_slice(&SLOT_1);
        assert_eq!(checksum(&copy), 0xca71);
    }

    #[test]
    fn recognizes_only_valid_saves_of_this_game() {
        let good = copy();
        let mut bad = copy();
        bad[5] ^= 1;
        let mut other = copy();
        other[0xbf] ^= 1;
        seal(&mut other);
        for stride in [1, 2] {
            assert!(recognizes(file(&good, &good, stride)));
            assert!(recognizes(file(&bad, &good, stride)));
            assert!(recognizes(file(&good, &bad, stride)));
            assert!(!recognizes(file(&bad, &bad, stride)));
            assert!(!recognizes(file(&other, &other, stride)));
            assert!(run(&file(&bad, &bad, stride), &[]).is_err());
            let error = run(&file(&other, &other, stride), &[]).unwrap_err();
            assert!(
                error.to_string().contains("checksum and fill pattern"),
                "{error}"
            );
        }
        for size in [0, 256, 511, 513, 1023, 1025, 2048] {
            let mut bytes = file(&good, &good, 2);
            bytes.resize(size, 0);
            assert!(!recognizes(bytes), "{size}");
        }
    }

    #[test]
    fn decodes_each_character_value() {
        for (byte, character) in [
            (0x00, "Mighty"),
            (0x40, "Knuckles"),
            (0x60, "Vector"),
            (0x80, "Charmy"),
            (0xa0, "Heavy"),
            (0xc0, "Bomb"),
            (0xe0, "Espio"),
        ] {
            let mut template = copy();
            template[0x06] = byte;
            seal(&mut template);
            let decoded = values(file(&template, &template, 1));
            assert_eq!(
                decoded["slot_1.state.character"],
                name(character),
                "{byte:#04x}"
            );
        }
    }

    // Field, offset in the slot, width, mask, both ends of its values.
    type Row = (&'static str, usize, usize, u32, [(u32, Shown); 2]);

    #[derive(Clone, Copy)]
    enum Shown {
        Name(&'static str),
        Flag(bool),
        Number,
    }

    const ACT_ENDS: [(u32, Shown); 2] = [(1, Shown::Name("Act 1")), (6, Shown::Name("Clear"))];

    const FIELDS: [Row; 11] = [
        ("acts.botanic_base", 0, 2, 0xe000, ACT_ENDS),
        ("acts.speed_slider", 0, 2, 0x1c00, ACT_ENDS),
        ("acts.amazing_arena", 0, 2, 0x0380, ACT_ENDS),
        ("acts.techno_tower", 0, 2, 0x0070, ACT_ENDS),
        ("acts.marina_madness", 0, 2, 0x000e, ACT_ENDS),
        (
            "state.character",
            2,
            1,
            0xe0,
            [(0, Shown::Name("Mighty")), (7, Shown::Name("Espio"))],
        ),
        (
            "state.time_of_day",
            2,
            1,
            0x18,
            [(0, Shown::Name("Morning")), (3, Shown::Name("Night"))],
        ),
        (
            "state.time_changes_next",
            2,
            1,
            0x04,
            [(0, Shown::Flag(false)), (1, Shown::Flag(true))],
        ),
        (
            "progress.special_stage",
            3,
            1,
            0xff,
            [(0, Shown::Number), (11, Shown::Number)],
        ),
        (
            "progress.score",
            4,
            4,
            0xffff_ffff,
            [(0, Shown::Number), (9_999_999, Shown::Number)],
        ),
        (
            "progress.play_time",
            8,
            4,
            0xffff_ffff,
            [(0, Shown::Number), (2_303_999, Shown::Number)],
        ),
    ];

    fn name(value: &str) -> SaveValue {
        SaveValue::Enum(value.into())
    }

    fn assert_edits(template: &[u8], stride: usize, slot: usize, row: Row) {
        let (field, offset, width, mask, ends) = row;
        let id = format!("slot_{slot}.{field}");
        let bytes = file(template, template, stride);
        let start = [0x04, 0x24, 0x44][slot - 1] + offset;
        for (value, shown) in ends {
            let edit = match shown {
                Shown::Name(choice) => name(choice),
                Shown::Flag(flag) => SaveValue::Bool(flag),
                Shown::Number => SaveValue::U32(value),
            };
            let output = run(&bytes, &[(&id, edit.clone())]).unwrap();
            let mut expected = template.to_vec();
            let target = &mut expected[start..start + width];
            let mut raw = [0; 4];
            raw[4 - width..].copy_from_slice(target);
            let raw = (u32::from_be_bytes(raw) & !mask) | (value << mask.trailing_zeros());
            target.copy_from_slice(&raw.to_be_bytes()[4 - width..]);
            seal(&mut expected);
            assert_eq!(output, file(&expected, &expected, stride), "{id} {value}");
            assert_eq!(values(output)[&id], edit, "{id} {value}");
        }
    }

    #[test]
    fn every_field_edits_only_its_bits_in_both_copies() {
        for (slot, base) in [(1, 0x04), (2, 0x24), (3, 0x44)] {
            let mut template = copy();
            template[base..base + 12].copy_from_slice(&SLOT_1);
            seal(&mut template);
            for stride in [1, 2] {
                for row in FIELDS {
                    assert_edits(&template, stride, slot, row);
                }
            }
        }
    }

    #[test]
    fn rejects_values_outside_each_range() {
        let bytes = file(&copy(), &copy(), 1);
        for (field, value) in [
            ("acts.botanic_base", name("raw:0")),
            ("acts.botanic_base", name("raw:7")),
            ("acts.marina_madness", name("Act 6")),
            ("state.character", name("raw:8")),
            ("state.character", name("raw:1")),
            ("state.time_of_day", name("raw:4")),
            ("progress.special_stage", SaveValue::U32(12)),
            ("progress.score", SaveValue::U32(10_000_000)),
            ("progress.play_time", SaveValue::U32(2_304_000)),
        ] {
            let id = format!("slot_1.{field}");
            assert!(
                run(&bytes, &[(&id, value.clone())]).is_err(),
                "{id} {value:?}"
            );
        }
    }

    #[test]
    fn unused_slots_have_no_fields_and_do_not_block_edits() {
        let mut template = copy();
        // A deleted slot: acts 1 and 2 are zero; other bytes may be stale.
        template[0x24..0x30].copy_from_slice(&SLOT_1);
        template[0x24..0x26].copy_from_slice(&[0x02, 0x52]);
        seal(&mut template);
        let bytes = file(&template, &template, 1);
        let ids = values(bytes.clone());
        assert_eq!(ids.len(), 11);
        assert!(ids.keys().all(|id| id.starts_with("slot_1.")));
        assert!(run(&bytes, &[("slot_2.progress.score", SaveValue::U32(1))]).is_err());
        assert!(run(&bytes, &[("slot_1.progress.score", SaveValue::U32(1))]).is_ok());
    }

    #[test]
    fn keeps_unlisted_values_through_other_edits() {
        let mut template = copy();
        template[0x04..0x10].copy_from_slice(&[0xfc, 0x01, 0x23, 0xff, 1, 0, 0, 0, 1, 0, 0, 0]);
        seal(&mut template);
        let bytes = file(&template, &template, 1);
        let output = run(&bytes, &[("slot_1.state.time_of_day", name("Sunset"))]).unwrap();
        let mut expected = template.clone();
        expected[0x06] = 0x33;
        seal(&mut expected);
        assert_eq!(output, file(&expected, &expected, 1));
    }

    #[test]
    fn follows_the_game_copy_fallback() {
        let good = copy();
        let mut bad = copy();
        bad[0x0b] ^= 1;
        let mut newer = copy();
        newer[0x0b] = 9;
        seal(&mut newer);
        let edit = [("slot_1.progress.special_stage", SaveValue::U32(5))];
        for stride in [1, 2] {
            for (first, second, source) in [
                (&bad, &good, &good),
                (&good, &bad, &good),
                (&newer, &good, &newer),
                (&good, &newer, &good),
            ] {
                let bytes = file(first, second, stride);
                assert_eq!(run(&bytes, &[]).unwrap(), bytes);
                let mut expected = source.clone();
                expected[0x07] = 5;
                seal(&mut expected);
                assert_eq!(
                    run(&bytes, &edit).unwrap(),
                    file(&expected, &expected, stride)
                );
            }
            assert!(run(&file(&bad, &bad, stride), &edit).is_err());
        }
    }
}
