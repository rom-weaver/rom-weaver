use super::playstation_card::{self, BLOCK_SIZE, Integrity};
use super::*;
use rules::Condition;

// Slot fields follow PSDX (Unlicense). tonyhax (WTFPL) gives the checksum and the USA data offset.
// https://github.com/giuse94/PSDX/blob/bc99b5ba6921d5ee466fff0291519e2b6f8b4a31/PSDX/PsxSaveData.cs
// https://github.com/socram8888/tonyhax/blob/6c9d18ccbdfd3ffc3dc5f0eb373a50600199e208/entrypoints/fix-crash-checksum.sh
// The four slots follow the block's title and icon frames, so more icon frames move them.
// One word-sum checksum, stored in the first slot, covers all of them.
const TITLE: &str = "Crash Bandicoot 2: Cortex Strikes Back";
const SLOTS: usize = 4;
const SLOT_SIZE: usize = 0x2a4;
const DATA_SIZE: usize = SLOTS * SLOT_SIZE;
const CHECKSUM: usize = 0x24;
const CHECKSUM_SEED: u32 = 0x1234_5678;
const EMPTY: usize = 4;
const NAME: usize = 0x0c;
const NAME_LENGTH: u8 = 9;
const NAME_CHARACTERS: u8 = 8;
/// A space is written as `[`.
const SPACE: u32 = 0x5b;
const CODEC: &str = "crash-bandicoot-2";
/// Data offset in the block, and the releases that use it.
const LAYOUTS: [(usize, &[(&str, &str)]); 2] = [
    (0x100, &[("europe", "SCES-00967")]),
    (0x200, &[("usa", "SCUS-94154"), ("japan", "SCPS-10047")]),
];
/// ID, label, slot offset, and limit.
const COUNTERS: [(&str, &str, usize, i64); 3] = [
    ("lives", "lives", 0x2c, 99),
    ("wumpa_fruit", "wumpa fruit", 0x30, 99),
    ("aku_aku", "Aku Aku masks", 0x34, 2),
];

fn checksum(data: &[u8]) -> u32 {
    let stored = le_word_sum(&data[CHECKSUM..CHECKSUM + 4]);
    CHECKSUM_SEED
        .wrapping_add(le_word_sum(data))
        .wrapping_sub(stored)
}

fn slot_fields(slot: usize, start: usize) -> Vec<FieldDefinition> {
    let number = slot + 1;
    let mut fields = vec![name_text(
        catalog_field(
            &format!("slot_{number}.name"),
            &format!("Slot {number} name"),
            start + NAME,
            Storage::Ascii,
        ),
        NAME_LENGTH,
        NAME_CHARACTERS,
        CODEC,
    )];
    for (id, label, offset, max) in COUNTERS {
        fields.push(
            catalog_field(
                &format!("slot_{number}.{id}"),
                &format!("Slot {number} {label}"),
                start + offset,
                Storage::U32Le,
            )
            .min(0)
            .max(max),
        );
    }
    let used = Condition::new(move |bytes| Ok(bytes[start + EMPTY..start + EMPTY + 4] == [0; 4]));
    for field in &mut fields {
        field.behavior.present_when = Some(used.clone());
    }
    fields
}

fn fields(base: usize) -> Vec<FieldDefinition> {
    (0..SLOTS)
        .flat_map(|slot| slot_fields(slot, base + slot * SLOT_SIZE))
        .collect()
}

fn profile(block: usize, data: usize, region: &str, product: &'static str) -> GameDefinition {
    let base = block * BLOCK_SIZE + data;
    let mut game = playstation_card::definition(
        "crash-bandicoot-2-ps1",
        TITLE,
        region,
        product,
        block,
        1,
        Vec::new(),
    );
    game.description.push_str(
        " Edits each used slot's name, lives, wumpa fruit, and Aku Aku masks, and rewrites the \
         checksum.",
    );
    playstation_card::integrity(
        &mut game,
        base,
        &Integrity {
            code: "crash_bandicoot_2_checksum",
            message: "the Crash Bandicoot 2 save checksum is invalid",
            storage: Storage::U32Le,
            offsets: &[CHECKSUM],
            span: DATA_SIZE,
        },
        // Every slot's empty flag is 0 or 1 in a game-made save.
        |data| {
            data.chunks_exact(SLOT_SIZE)
                .all(|slot| le_word_sum(&slot[EMPTY..EMPTY + 4]) <= 1)
        },
        checksum,
    );
    for slot in 0..SLOTS {
        let start = base + slot * SLOT_SIZE + NAME;
        game.runtime.after_edit.insert(
            0,
            refuse_blank_name(
                start..start + usize::from(NAME_CHARACTERS),
                &[0, SPACE as u8],
                "crash_bandicoot_2_name",
            ),
        );
    }
    game
}

fn codecs() -> BTreeMap<String, TextCodec> {
    let mut codec = ascii_name_codec(
        "ABCDEFGHIJKLMNOPQRSTUVWXYZ.",
        usize::from(NAME_CHARACTERS),
        0,
        true,
        "name",
    );
    // A byte outside the table MUST NOT be written back as a question mark.
    codec.decode_invalid = text::DecodeInvalid::Replacement {
        character: char::REPLACEMENT_CHARACTER,
    };
    [(CODEC.into(), with_glyphs(codec, &[(' ', SPACE)]))].into()
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    LAYOUTS
        .iter()
        .flat_map(|&(data, releases)| {
            build_block_releases(
                releases,
                codecs(),
                |block| fields(block * BLOCK_SIZE + data),
                |block, region, product| profile(block, data, region, product),
            )
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::playstation_card::{apply, edit, fixture};
    use super::*;

    const EUROPE: &str = "crash-bandicoot-2-ps1-europe-block-1";
    const USA: &str = "crash-bandicoot-2-ps1-usa-block-1";

    /// A card with a used first slot and three empty ones, sealed with its checksum.
    fn card(product: &str, data: usize) -> Vec<u8> {
        let mut bytes = fixture(product, 1);
        let base = 0x2000 + data;
        bytes[0x2002] = if data == 0x100 { 0x11 } else { 0x13 };
        bytes[base..base + 0xa90].fill(0);
        bytes[0x2000 + 0x200 + 0x1000] = 1;
        for slot in 1..4 {
            bytes[base + slot * 0x2a4 + 4] = 1;
        }
        bytes[base + 0x0c..base + 0x13].copy_from_slice(b"CRASH[B");
        bytes[base + 0x2c] = 4;
        seal(&mut bytes, base);
        bytes
    }

    fn seal(bytes: &mut [u8], base: usize) {
        let sum = (0..676)
            .filter(|word| *word != 9)
            .fold(0x1234_5678u32, |sum, word| {
                let at = base + word * 4;
                sum.wrapping_add(u32::from_le_bytes(bytes[at..at + 4].try_into().unwrap()))
            });
        bytes[base + 0x24..base + 0x28].copy_from_slice(&sum.to_le_bytes());
    }

    #[test]
    fn edits_write_their_slot_offsets_and_the_checksum() {
        for (id, product, data) in [(EUROPE, "SCES-00967", 0x100), (USA, "SCUS-94154", 0x200)] {
            let bytes = card(product, data);
            let base = 0x2000 + data;
            for (field, offset, value) in [
                ("slot_1.lives", 0x2c, 99),
                ("slot_1.wumpa_fruit", 0x30, 98),
                ("slot_1.aku_aku", 0x34, 2),
            ] {
                let output = apply(schemas, id, &bytes, &[edit(field, value)]).unwrap();
                let mut expected = bytes.clone();
                expected[base + offset] = value as u8;
                seal(&mut expected, base);
                assert_eq!(output, expected, "{id} {field}");
            }
        }
    }

    #[test]
    fn a_name_stores_spaces_as_brackets_and_cannot_be_blank() {
        let bytes = card("SCES-00967", 0x100);
        let rename = |name: &str| SaveEdit {
            field: "slot_1.name".into(),
            value: SaveValue::Text(name.into()),
        };
        let output = apply(schemas, EUROPE, &bytes, &[rename("A B")]).unwrap();
        assert_eq!(&output[0x210c..0x2115], b"A[B\0\0\0\0\0\0");
        for name in ["", "   ", "ABCDEFGHI", "a"] {
            assert!(
                apply(schemas, EUROPE, &bytes, &[rename(name)]).is_err(),
                "{name:?}"
            );
        }
    }

    #[test]
    fn limits_empty_slots_and_damage_are_refused() {
        let bytes = card("SCES-00967", 0x100);
        for (field, value) in [
            ("slot_1.lives", 100),
            ("slot_1.wumpa_fruit", 100),
            ("slot_1.aku_aku", 3),
            ("slot_2.lives", 1),
        ] {
            assert!(
                apply(schemas, EUROPE, &bytes, &[edit(field, value)]).is_err(),
                "{field}"
            );
        }
        let lives = [edit("slot_1.lives", 9)];
        let mut damaged = bytes.clone();
        damaged[0x2100 + 0x30] ^= 1;
        assert!(apply(schemas, EUROPE, &damaged, &lives).is_err());
        let mut not_a_slot = bytes.clone();
        not_a_slot[0x2100 + 0x2a4 + 4] = 2;
        seal(&mut not_a_slot, 0x2100);
        assert!(apply(schemas, EUROPE, &not_a_slot, &lives).is_err());
        assert!(apply(schemas, USA, &bytes, &lives).is_err());
        for fill in [0, 0xff, 0xa5] {
            assert!(apply(schemas, EUROPE, &vec![fill; 0x20000], &lives).is_err());
        }
    }
}
