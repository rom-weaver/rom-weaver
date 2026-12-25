//! Pikmin (GameCube `.gci`, Europe and USA).
//!
//! Layout and checksum follow the CC0 [Pikmin decompilation](https://github.com/projectPiki/pikmin/tree/9a2163626a269ae7c699fc195cf91a5ca791044d):
//! [`memoryCard.cpp`](https://github.com/projectPiki/pikmin/blob/9a2163626a269ae7c699fc195cf91a5ca791044d/src/plugPikiColin/memoryCard.cpp),
//! [`gamePrefs.cpp`](https://github.com/projectPiki/pikmin/blob/9a2163626a269ae7c699fc195cf91a5ca791044d/src/plugPikiColin/gamePrefs.cpp), and
//! [`playerState.cpp`](https://github.com/projectPiki/pikmin/blob/9a2163626a269ae7c699fc195cf91a5ca791044d/src/plugPikiKando/playerState.cpp).

use super::gamecube_card::{self, be32};
use super::pikmin_slots::{Blocks, SLOTS, numbered_field, store_when_changed};
use super::*;
use rules::{Check, Condition};

/// The banner block ends in its own checksum.
const BANNER: usize = gamecube_card::HEADER_SIZE;
const FILE_LENGTH: usize = 0x8000;
/// The checksum stops before the save count and itself.
const CHECKED: usize = FILE_LENGTH - 8;
// Offsets within a save-file block.
/// 1 for a file that was never played, 2 once it holds a game.
const STATUS: usize = 0;
const SLOT: usize = 1;
const DAY: usize = 2;
/// Red, yellow, and blue totals shown on the file select screen; -1 before the Onion is found.
const TOTALS: usize = 4;
const CONTAINER_TAG: usize = 20;
/// Onion counts: blue, red, then yellow, each as leaf, bud, and flower.
const ONIONS: usize = 24;
const PLAYED: u8 = 2;

const BLOCKS: Blocks = Blocks {
    first: gamecube_card::HEADER_SIZE + 0x6000,
    length: FILE_LENGTH,
    checked: CHECKED,
    save_count: FILE_LENGTH - 8,
    slot: block_slot,
};

static SPEC: gamecube_card::Spec = gamecube_card::Spec {
    id: "pikmin",
    title: "Pikmin",
    description: "Edits each played file's day and the Pikmin stored in its Onions in a GameCube .gci save and repairs the checksum. Europe and USA.",
    prefixes: &[b"GPIP01\xff", b"GPIE01\xff"],
    size: gamecube_card::file_size(19),
    extra: None,
};

/// Onion colors in file-select total order, with each one's index in the count table.
const COLORS: [(&str, &str, usize); 3] = [
    ("red_pikmin", "red", 1),
    ("yellow_pikmin", "yellow", 2),
    ("blue_pikmin", "blue", 0),
];

const STAGES: [(&str, &str); 3] = [("leaf", "leaf"), ("bud", "bud"), ("flower", "flower")];

fn checksum(bytes: &[u8]) -> u32 {
    let sum = bytes
        .chunks_exact(4)
        .enumerate()
        .fold(0x3254_6532u32, |sum, (index, word)| {
            let step = index as u8;
            let pattern = u32::from_be_bytes([
                step,
                step.wrapping_add(1),
                step.wrapping_sub(1),
                step.wrapping_add(2),
            ]);
            sum.wrapping_add(pattern).wrapping_add(be32(word, 0))
        });
    0x3254_6532u32.wrapping_sub(sum)
}

/// Whether the block's last word is the checksum of its first `checked` bytes.
fn sealed(block: &[u8], checked: usize) -> bool {
    checksum(&block[..checked]) == be32(block, block.len() - 4)
}

fn block_slot(block: &[u8]) -> Option<usize> {
    let slot = usize::from(block[SLOT]);
    (slot < SLOTS && block[STATUS] != 0 && sealed(block, CHECKED)).then_some(slot)
}

fn played(block: &[u8]) -> bool {
    block[STATUS] == PLAYED && &block[CONTAINER_TAG..ONIONS] == b"tnoc"
}

fn onion_offset(color: usize, stage: usize) -> usize {
    ONIONS + (color * STAGES.len() + stage) * 4
}

fn slot_fields(slot: usize) -> Vec<FieldDefinition> {
    let start = BLOCKS.region(slot).start;
    let mut fields = vec![
        BLOCKS.field(
            slot,
            numbered_field(slot, "journey.day", "day", start + DAY, Storage::U8)
                .min(2)
                .max(30),
            played,
        ),
    ];
    for (total, (group, color, index)) in COLORS.iter().enumerate() {
        for (stage, (stage_id, stage_name)) in STAGES.iter().enumerate() {
            let definition = numbered_field(
                slot,
                &format!("{group}.{stage_id}"),
                &format!("{color} Pikmin in the Onion ({stage_name})"),
                start + onion_offset(*index, stage),
                Storage::U32Be,
            )
            .min(0)
            .max(999);
            fields.push(BLOCKS.field(slot, definition, move |block| {
                played(block) && be32(block, TOTALS + total * 4) != u32::MAX
            }));
        }
    }
    fields
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let fields = (0..SLOTS).flat_map(slot_fields).collect();
    let mut game = gamecube_card::definition(&SPEC, fields);
    game.runtime.layout = Some(BLOCKS.layout());
    gamecube_card::register_check(
        &mut game,
        Check {
            when: None,
            assert: Condition::new(|bytes| {
                Ok(sealed(
                    &bytes[BANNER..BANNER + gamecube_card::BLOCK_SIZE],
                    gamecube_card::BLOCK_SIZE - 4,
                ))
            }),
            code: "pikmin_banner_checksum".into(),
            message: "the Pikmin banner checksum is invalid".into(),
            section_id: None,
            warning: None,
        },
    );
    // The totals are part of the checked bytes, so they are written first.
    for slot in 0..SLOTS {
        let start = BLOCKS.region(slot).start;
        for (total, (_, _, index)) in COLORS.iter().enumerate() {
            let counts = start + onion_offset(*index, 0)..start + onion_offset(*index + 1, 0);
            game.runtime.after_edit.push(store_when_changed(
                counts.clone(),
                start + TOTALS + total * 4,
                move |bytes| {
                    bytes[counts.clone()]
                        .chunks_exact(4)
                        .fold(0u32, |sum, word| sum.wrapping_add(be32(word, 0)))
                },
            ));
        }
    }
    BLOCKS.repair_checksums(&mut game, checksum);
    build(vec![game], BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::gamecube_card::testing::{apply, edit, fixture, put, recognized};
    use super::*;

    const ID: &str = "pikmin";
    const SIZE: usize = 0x26040;

    fn block(index: usize) -> usize {
        0x6040 + index * 0x8000
    }

    fn reference_checksum(bytes: &[u8]) -> u32 {
        let mut sum = 0x3254_6532u32;
        for (index, word) in bytes.chunks(4).enumerate() {
            let index = index as u32;
            let pattern = ((index % 256) << 24)
                | (((index + 1) % 256) << 16)
                | (((index + 255) % 256) << 8)
                | ((index + 2) % 256);
            sum = sum
                .wrapping_add(pattern)
                .wrapping_add(u32::from_be_bytes(word.try_into().unwrap()));
        }
        0x3254_6532u32.wrapping_sub(sum)
    }

    fn seal(save: &mut [u8], start: usize, length: usize) {
        // A save-file block leaves its save count out of the sum; the banner has none.
        let checked = if length == 0x8000 { 0x7ff8 } else { 0x1ffc };
        let value = reference_checksum(&save[start..start + checked]);
        put(save, start + length - 4, 4, value);
    }

    /// Writes a file of `slot` with `count` saves into `index`, with nine counts of 1 to 9.
    fn write_file(save: &mut [u8], index: usize, (status, slot, count): (u8, u8, u32)) {
        let start = block(index);
        save[start..start + 4].copy_from_slice(&[status, slot, 12, 3]);
        // Red 4+5+6, yellow 7+8+9, and blue not found yet.
        for (offset, total) in [(4, 15), (8, 24), (12, u32::MAX)] {
            put(save, start + offset, 4, total);
        }
        save[start + 20..start + 24].copy_from_slice(b"tnoc");
        for cell in 0..9 {
            put(save, start + 24 + cell * 4, 4, cell as u32 + 1);
        }
        put(save, start + 0x7ff8, 4, count);
        seal(save, start, 0x8000);
    }

    /// File 1 is newest in block 3, file 2 is in block 1, and file 3 was never played.
    fn input() -> Vec<u8> {
        let mut save = fixture(b"GPIE01\xff", SIZE);
        write_file(&mut save, 0, (2, 0, 5));
        write_file(&mut save, 1, (2, 1, 6));
        write_file(&mut save, 2, (1, 2, 7));
        write_file(&mut save, 3, (2, 0, 8));
        seal(&mut save, 0x40, 0x2000);
        save
    }

    #[test]
    fn fields_are_written_to_the_newest_block_of_their_file() {
        // (field, block, offset, width, value, total offset, new total)
        let table = [
            ("slot_1.journey.day", 3, 2, 1, 2, 4, 15),
            ("slot_1.journey.day", 3, 2, 1, 30, 4, 15),
            ("slot_1.red_pikmin.leaf", 3, 36, 4, 999, 4, 1010),
            ("slot_1.red_pikmin.bud", 3, 40, 4, 0, 4, 10),
            ("slot_1.red_pikmin.flower", 3, 44, 4, 100, 4, 109),
            ("slot_2.yellow_pikmin.leaf", 1, 48, 4, 100, 8, 117),
            ("slot_2.yellow_pikmin.flower", 1, 56, 4, 100, 8, 115),
        ];
        let input = input();
        for (field, index, offset, width, value, total, sum) in table {
            let output = apply(schemas, ID, &input, &[edit(field, value)]).unwrap();
            let mut want = input.clone();
            put(&mut want, block(index) + offset, width, value);
            put(&mut want, block(index) + total, 4, sum);
            seal(&mut want, block(index), 0x8000);
            assert_eq!(output, want, "{field} {value}");
        }
    }

    #[test]
    fn the_third_file_and_blue_pikmin_are_addressed() {
        let mut save = input();
        write_file(&mut save, 2, (2, 2, 9));
        // Blue 1+2+3.
        put(&mut save, block(2) + 12, 4, 6);
        seal(&mut save, block(2), 0x8000);
        for (field, offset, total) in [
            ("slot_3.blue_pikmin.leaf", 24, 15),
            ("slot_3.blue_pikmin.flower", 32, 13),
        ] {
            let output = apply(schemas, ID, &save, &[edit(field, 10)]).unwrap();
            let mut want = save.clone();
            put(&mut want, block(2) + offset, 4, 10);
            put(&mut want, block(2) + 12, 4, total);
            seal(&mut want, block(2), 0x8000);
            assert_eq!(output, want, "{field}");
        }
    }

    #[test]
    fn a_total_that_differs_from_its_counts_survives_an_unrelated_edit() {
        let mut save = input();
        put(&mut save, block(1) + 4, 4, 500);
        seal(&mut save, block(1), 0x8000);
        let output = apply(schemas, ID, &save, &[edit("slot_2.journey.day", 9)]).unwrap();
        assert_eq!(output[block(1) + 4..block(1) + 8], 500u32.to_be_bytes());
        let same = [edit("slot_2.journey.day", 12)];
        assert_eq!(apply(schemas, ID, &save, &same).unwrap(), save);
    }

    #[test]
    fn refused_values_colors_and_files() {
        let input = input();
        for (field, value) in [
            ("slot_1.journey.day", 1),
            ("slot_1.journey.day", 31),
            ("slot_1.red_pikmin.leaf", 1000),
            ("slot_1.blue_pikmin.leaf", 1),
            ("slot_3.journey.day", 5),
        ] {
            assert!(
                apply(schemas, ID, &input, &[edit(field, value)]).is_err(),
                "{field} {value}"
            );
        }
    }

    #[test]
    fn a_damaged_file_does_not_block_the_others() {
        let mut save = input();
        save[block(1) + 0x200] ^= 1;
        assert!(recognized(schemas, ID, &save));
        assert!(apply(schemas, ID, &save, &[edit("slot_2.journey.day", 9)]).is_err());
        let output = apply(schemas, ID, &save, &[edit("slot_1.journey.day", 9)]).unwrap();
        assert_eq!(output[block(1)..block(2)], save[block(1)..block(2)]);
        // With its newest block damaged, file 1 falls back to the older one.
        save[block(3) + 0x200] ^= 1;
        let output = apply(schemas, ID, &save, &[edit("slot_1.journey.day", 9)]).unwrap();
        assert_eq!(output[block(0) + 2], 9);
        assert_eq!(output[block(3)..], save[block(3)..]);
    }

    #[test]
    fn a_newer_unplayed_file_hides_the_older_game() {
        let mut save = input();
        write_file(&mut save, 2, (1, 0, 9));
        assert!(apply(schemas, ID, &save, &[edit("slot_1.journey.day", 9)]).is_err());
        // The game skips a block with status 0, so the older game shows again.
        write_file(&mut save, 2, (0, 0, 9));
        apply(schemas, ID, &save, &[edit("slot_1.journey.day", 9)]).unwrap();
    }

    #[test]
    fn unproven_files_are_refused() {
        let valid = input();
        assert!(recognized(schemas, ID, &valid));
        for offset in [0, 0x100] {
            let mut bytes = valid.clone();
            bytes[offset] ^= 1;
            assert!(!recognized(schemas, ID, &bytes), "{offset:#x}");
        }
        let mut blocks_damaged = valid.clone();
        for index in 0..4 {
            blocks_damaged[block(index) + 0x200] ^= 1;
        }
        assert!(!recognized(schemas, ID, &blocks_damaged));
        for fill in [0x00, 0xff, 0xa5] {
            assert!(!recognized(schemas, ID, &vec![fill; SIZE]), "{fill:#x}");
            let mut bytes = valid.clone();
            bytes[0x40..].fill(fill);
            assert!(!recognized(schemas, ID, &bytes), "body {fill:#x}");
        }
        assert!(!recognized(schemas, ID, &valid[..SIZE - 0x2000]));
    }
}
