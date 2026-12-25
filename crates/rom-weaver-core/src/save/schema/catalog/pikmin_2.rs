//! Pikmin 2 (GameCube `.gci`, USA).
//!
//! Layout and checksum follow the CC0 [Pikmin 2 decompilation](https://github.com/projectPiki/pikmin2/tree/33278d4d1bae66b2acad12e02b9dfb9e84350285):
//! [`pikmin2MemoryCardMgr.cpp`](https://github.com/projectPiki/pikmin2/blob/33278d4d1bae66b2acad12e02b9dfb9e84350285/src/sysGCU/pikmin2MemoryCardMgr.cpp)
//! and [`gamePlayDataMemCard.cpp`](https://github.com/projectPiki/pikmin2/blob/33278d4d1bae66b2acad12e02b9dfb9e84350285/src/plugProjectKandoU/gamePlayDataMemCard.cpp).

use super::gamecube_card::{self, be32, word_sum_pair};
use super::pikmin_slots::{Blocks, SLOTS, numbered_field, store_when_changed};
use super::*;
use rules::{Check, Condition};

const OPTIONS: usize = gamecube_card::HEADER_SIZE + gamecube_card::BLOCK_SIZE;
const FILE_LENGTH: usize = 0xc000;
// Offsets within a save-file block: the summary shown on the file select screen.
const SUMMARY_RED: usize = 0x18;
const SUMMARY_POKOS: usize = 0x2c;
/// Nonzero while the file was saved inside a cave; the summary then counts the cave squad.
const SUMMARY_CAVE: usize = 0x34;
// Offsets within a save-file block: the game data.
const VERSION: usize = 0x40;
/// One bit per color: the game has Pikmin of it in storage.
const HAS_COLOR: usize = 0x4c;
/// The enemy count, fixed by the game.
const ENEMY_COUNT: usize = 0x4f;
/// Stored counts per color, each as leaf, bud, and flower.
const STORAGE: usize = 0x479;
/// The treasure count, fixed by the game.
const TREASURE_KINDS: usize = 0x4cd;
const SPICY_SPRAY: usize = 0x7d3;
const BITTER_SPRAY: usize = 0x7d7;
const POKOS: usize = 0x834;

const BLOCKS: Blocks = Blocks {
    first: gamecube_card::HEADER_SIZE + 0x6000,
    length: FILE_LENGTH,
    checked: FILE_LENGTH - 4,
    save_count: 0x10,
    slot: block_slot,
};

static SPEC: gamecube_card::Spec = gamecube_card::Spec {
    id: "pikmin-2",
    title: "Pikmin 2",
    description: "Edits each file's Pokos, sprays, and stored Pikmin in a GameCube .gci save and repairs the checksum. USA.",
    prefixes: &[b"GPVE01\xff"],
    size: gamecube_card::file_size(27),
    extra: None,
};

/// Storage colors in their stored order, with the position of each in the summary.
const COLORS: [(&str, &str, usize); 5] = [
    ("blue_pikmin", "blue", 1),
    ("red_pikmin", "red", 0),
    ("yellow_pikmin", "yellow", 2),
    ("purple_pikmin", "purple", 4),
    ("white_pikmin", "white", 3),
];

const STAGES: [(&str, &str); 3] = [("leaf", "leaf"), ("bud", "bud"), ("flower", "flower")];

fn sealed(block: &[u8]) -> bool {
    word_sum_pair(&block[..block.len() - 4]) == be32(block, block.len() - 4)
}

fn block_slot(block: &[u8]) -> Option<usize> {
    let slot = usize::from(block[8]);
    (block.starts_with(b"PlVa0003") && slot < SLOTS && sealed(block)).then_some(slot)
}

/// Whether the game data has the version and fixed counts the field offsets depend on.
fn known_layout(block: &[u8]) -> bool {
    &block[VERSION..VERSION + 4] == b"900j"
        && be32(block, ENEMY_COUNT) == 102
        && block[TREASURE_KINDS..TREASURE_KINDS + 2] == [0, 188]
}

fn storage_offset(color: usize, stage: usize) -> usize {
    STORAGE + (color * STAGES.len() + stage) * 4
}

fn slot_fields(slot: usize) -> Vec<FieldDefinition> {
    let start = BLOCKS.region(slot).start;
    let supply = |id: &str, label: &str, offset: usize, max: i64| {
        BLOCKS.field(
            slot,
            numbered_field(
                slot,
                &format!("supplies.{id}"),
                label,
                start + offset,
                Storage::U32Be,
            )
            .min(0)
            .max(max),
            known_layout,
        )
    };
    let mut fields = vec![
        supply("pokos", "Pokos", POKOS, 999_999),
        supply("spicy_spray", "ultra-spicy sprays", SPICY_SPRAY, 99),
        supply("bitter_spray", "ultra-bitter sprays", BITTER_SPRAY, 99),
    ];
    for (color, (group, name, _)) in COLORS.iter().enumerate() {
        for (stage, (stage_id, stage_name)) in STAGES.iter().enumerate() {
            let definition = numbered_field(
                slot,
                &format!("{group}.{stage_id}"),
                &format!("stored {name} Pikmin ({stage_name})"),
                start + storage_offset(color, stage),
                Storage::U32Be,
            )
            .min(0)
            .max(999);
            fields.push(BLOCKS.field(slot, definition, move |block| {
                known_layout(block) && block[HAS_COLOR] & (1 << color) != 0
            }));
        }
    }
    fields
}

fn options_valid(bytes: &[u8]) -> bool {
    [OPTIONS, OPTIONS + gamecube_card::BLOCK_SIZE]
        .iter()
        .any(|&start| {
            let block = &bytes[start..start + gamecube_card::BLOCK_SIZE];
            block.starts_with(b"OpVa0002") && sealed(block)
        })
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let fields = (0..SLOTS).flat_map(slot_fields).collect();
    let mut game = gamecube_card::definition(&SPEC, fields);
    game.runtime.layout = Some(BLOCKS.layout());
    gamecube_card::register_check(
        &mut game,
        Check {
            when: None,
            assert: Condition::new(|bytes| Ok(options_valid(bytes))),
            code: "pikmin_2_options_checksum".into(),
            message: "neither Pikmin 2 options block has a valid checksum".into(),
            section_id: None,
            warning: None,
        },
    );
    // The summary is part of the checked bytes, so it is written first.
    for slot in 0..SLOTS {
        let start = BLOCKS.region(slot).start;
        let pokos = start + POKOS..start + POKOS + 4;
        game.runtime.after_edit.push(store_when_changed(
            pokos,
            start + SUMMARY_POKOS,
            move |bytes| be32(bytes, start + POKOS),
        ));
        for (color, (_, _, summary)) in COLORS.iter().enumerate() {
            let counts = start + storage_offset(color, 0)..start + storage_offset(color + 1, 0);
            let offset = start + SUMMARY_RED + summary * 4;
            game.runtime.after_edit.push(store_when_changed(
                counts.clone(),
                offset,
                move |bytes| {
                    if be32(bytes, start + SUMMARY_CAVE) != 0 {
                        return be32(bytes, offset);
                    }
                    bytes[counts.clone()]
                        .chunks_exact(4)
                        .fold(0u32, |sum, word| sum.wrapping_add(be32(word, 0)))
                },
            ));
        }
    }
    BLOCKS.repair_checksums(&mut game, word_sum_pair);
    build(vec![game], BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::gamecube_card::testing::{
        apply, edit, fixture, put, recognized, reference_word_sum_pair,
    };
    use super::*;

    const ID: &str = "pikmin-2";
    const SIZE: usize = 0x36040;

    fn block(index: usize) -> usize {
        0x6040 + index * 0xc000
    }

    fn seal(save: &mut [u8], start: usize, length: usize) {
        let value = reference_word_sum_pair(&save[start..start + length - 4]);
        put(save, start + length - 4, 4, value);
    }

    /// Writes a file of `slot` with `count` saves into `index`.
    /// Every color but white is in storage.
    fn write_file(save: &mut [u8], index: usize, slot: u8, count: u32) {
        let start = block(index);
        save[start..start + 8].copy_from_slice(b"PlVa0003");
        save[start + 8] = slot;
        put(save, start + 0x10, 4, count);
        put(save, start + 0x34, 4, 0);
        save[start + 0x40..start + 0x44].copy_from_slice(b"900j");
        save[start + 0x4c] = 0x0f;
        put(save, start + 0x4f, 4, 102);
        for cell in 0..15 {
            put(save, start + 0x479 + cell * 4, 4, cell as u32 + 1);
        }
        put(save, start + 0x4cd, 2, 188);
        seal(save, start, 0xc000);
    }

    /// File 1 is newest in block 2, file 2 is in block 1, and file 3 was deleted.
    fn input() -> Vec<u8> {
        let mut save = fixture(b"GPVE01\xff", SIZE);
        write_file(&mut save, 0, 0, 5);
        write_file(&mut save, 1, 1, 6);
        write_file(&mut save, 2, 0, 8);
        save[block(3)..block(3) + 4].copy_from_slice(b"PlIn");
        save[0x2040..0x2048].copy_from_slice(b"OpVa0002");
        seal(&mut save, 0x2040, 0x2000);
        save
    }

    fn sealed_copy(input: &[u8], index: usize, change: impl Fn(&mut [u8])) -> Vec<u8> {
        let mut save = input.to_vec();
        change(&mut save[block(index)..block(index) + 0xc000]);
        seal(&mut save, block(index), 0xc000);
        save
    }

    #[test]
    fn fields_and_their_summary_are_written_to_the_newest_block() {
        // (field, block, offset, value, summary offset, summary)
        let table = [
            ("slot_1.supplies.pokos", 2, 0x834, 999_999, 0x2c, 999_999),
            ("slot_1.supplies.spicy_spray", 2, 0x7d3, 99, 0, 0),
            ("slot_2.supplies.bitter_spray", 1, 0x7d7, 0, 0, 0),
            ("slot_1.blue_pikmin.leaf", 2, 0x479, 999, 0x1c, 1004),
            ("slot_1.red_pikmin.bud", 2, 0x489, 0, 0x18, 10),
            ("slot_1.yellow_pikmin.flower", 2, 0x499, 100, 0x20, 115),
            ("slot_2.purple_pikmin.flower", 1, 0x4a5, 100, 0x28, 121),
        ];
        let input = input();
        for (field, index, offset, value, summary, sum) in table {
            let output = apply(schemas, ID, &input, &[edit(field, value)]).unwrap();
            let want = sealed_copy(&input, index, |file| {
                put(file, offset, 4, value);
                if summary != 0 {
                    put(file, summary, 4, sum);
                }
            });
            assert_eq!(output, want, "{field}");
        }
    }

    #[test]
    fn white_pikmin_are_the_fifth_stored_color() {
        let mut save = input();
        save[block(1) + 0x4c] = 0x10;
        seal(&mut save, block(1), 0xc000);
        let output = apply(schemas, ID, &save, &[edit("slot_2.white_pikmin.flower", 7)]).unwrap();
        let want = sealed_copy(&save, 1, |file| {
            put(file, 0x4b1, 4, 7);
            put(file, 0x24, 4, 13 + 14 + 7);
        });
        assert_eq!(output, want);
    }

    #[test]
    fn the_third_file_is_addressed() {
        let mut save = input();
        write_file(&mut save, 3, 2, 1);
        let output = apply(schemas, ID, &save, &[edit("slot_3.supplies.pokos", 9)]).unwrap();
        let want = sealed_copy(&save, 3, |file| {
            put(file, 0x834, 4, 9);
            put(file, 0x2c, 4, 9);
        });
        assert_eq!(output, want);
    }

    #[test]
    fn a_cave_save_keeps_its_squad_summary() {
        let mut save = input();
        put(&mut save, block(1) + 0x34, 4, 0x6c5f_3031);
        seal(&mut save, block(1), 0xc000);
        let output = apply(schemas, ID, &save, &[edit("slot_2.red_pikmin.leaf", 50)]).unwrap();
        assert_eq!(
            output,
            sealed_copy(&save, 1, |file| put(file, 0x485, 4, 50))
        );
    }

    #[test]
    fn unchanged_values_leave_the_file_identical() {
        let input = input();
        let edits = [
            edit("slot_1.red_pikmin.leaf", 4),
            edit("slot_2.blue_pikmin.bud", 2),
        ];
        assert_eq!(apply(schemas, ID, &input, &edits).unwrap(), input);
    }

    #[test]
    fn refused_values_colors_and_files() {
        let input = input();
        for (field, value) in [
            ("slot_1.supplies.pokos", 1_000_000),
            ("slot_1.supplies.spicy_spray", 100),
            ("slot_1.red_pikmin.leaf", 1000),
            ("slot_1.white_pikmin.leaf", 1),
            ("slot_3.supplies.pokos", 1),
        ] {
            assert!(
                apply(schemas, ID, &input, &[edit(field, value)]).is_err(),
                "{field} {value}"
            );
        }
        // An unknown data version moves the fields, so none is offered.
        let other = sealed_copy(&input, 1, |file| file[0x40] = b'8');
        assert!(apply(schemas, ID, &other, &[edit("slot_2.supplies.pokos", 1)]).is_err());
    }

    #[test]
    fn a_damaged_file_does_not_block_the_others() {
        let mut save = input();
        save[block(1) + 0x200] ^= 1;
        assert!(recognized(schemas, ID, &save));
        assert!(apply(schemas, ID, &save, &[edit("slot_2.supplies.pokos", 9)]).is_err());
        let output = apply(schemas, ID, &save, &[edit("slot_1.supplies.pokos", 9)]).unwrap();
        assert_eq!(output[block(1)..block(2)], save[block(1)..block(2)]);
    }

    #[test]
    fn unproven_files_are_refused() {
        let valid = input();
        assert!(recognized(schemas, ID, &valid));
        for offset in [0, 0x2100] {
            let mut bytes = valid.clone();
            bytes[offset] ^= 1;
            assert!(!recognized(schemas, ID, &bytes), "{offset:#x}");
        }
        for fill in [0x00, 0xff, 0xa5] {
            assert!(!recognized(schemas, ID, &vec![fill; SIZE]), "{fill:#x}");
            let mut bytes = valid.clone();
            bytes[0x40..].fill(fill);
            assert!(!recognized(schemas, ID, &bytes), "body {fill:#x}");
        }
        assert!(!recognized(schemas, ID, &valid[..SIZE - 0x2000]));
    }
}
