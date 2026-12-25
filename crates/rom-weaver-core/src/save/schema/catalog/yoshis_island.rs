//! Super Mario World 2: Yoshi's Island (SNES).
//!
//! Source (no license, facts only):
//! https://github.com/brunovalads/yoshisisland-disassembly/blob/fb79f7994fb19146de35c02fb98fee8af5877372/disassembly/bank10.asm
//! `save_game` gives the layout. The code at `$10:8000` gives the checksums and backups.
use super::*;
use rules::{Condition, ReadValue, Store};

const SIZE: usize = 0x8000;
// Some emulators write 64 KiB for the 32 KiB of cartridge RAM.
const PADDED_SIZE: usize = 0x10000;
const SLOT_COUNT: usize = 3;
const RECORD_SIZE: usize = 0x68;
const FILES: usize = 0x7c00;
const BACKUPS: usize = 0x7d38;
const FILE_CHECKSUMS: usize = 0x7e70;
const BACKUP_CHECKSUMS: usize = 0x7e76;
const CHECKSUM_SEED: u16 = 0x7777;
// The game loads only the low byte of the life count.
const LIVES_MAXIMUM: i64 = 0xff;
const SCORES: usize = 3;
const SCORE_MAXIMUM: i64 = 100;
const WORLD_COUNT: usize = 6;
// Each world has eight stages, one Extra stage, and three other map tiles.
const WORLD_STRIDE: usize = 12;
const STAGES_PER_WORLD: usize = 9;
const UNLOCKED: u8 = 0x80;

fn record(slot: usize) -> usize {
    FILES + slot * RECORD_SIZE
}

/// The stored checksum words of a file and of its backup.
fn checksum_words(slot: usize) -> [usize; 2] {
    [FILE_CHECKSUMS + slot * 2, BACKUP_CHECKSUMS + slot * 2]
}

/// The seed minus the sum of the record's words.
fn checksum(bytes: &[u8], start: usize) -> u16 {
    bytes[start..start + RECORD_SIZE]
        .chunks_exact(2)
        .fold(CHECKSUM_SEED, |sum, word| {
            sum.wrapping_sub(u16::from_le_bytes([word[0], word[1]]))
        })
}

fn matches(bytes: &[u8], start: usize, stored: usize) -> bool {
    bytes[stored..stored + 2] == checksum(bytes, start).to_le_bytes()
}

/// Whether the record at the file's offset matches either stored checksum.
fn is_valid(bytes: &[u8], slot: usize) -> bool {
    checksum_words(slot)
        .into_iter()
        .any(|stored| matches(bytes, record(slot), stored))
}

fn group(slot: usize) -> layout::Group {
    let start = record(slot);
    backed_up_group(
        format!("slot_{}", slot + 1),
        &[start, BACKUPS + slot * RECORD_SIZE],
        RECORD_SIZE,
        move |bytes, copy| {
            let [file, backup] = checksum_words(slot);
            matches(bytes, copy, if copy == start { file } else { backup })
        },
    )
}

/// Writes both checksums of an edited file. The layout writes the record to both copies.
fn checksum_stores(slot: usize) -> [Store; 2] {
    let start = record(slot);
    checksum_words(slot).map(|stored| {
        let word = scalar(stored, Storage::U16Le);
        Store {
            when: None,
            destination: word.clone(),
            value: ReadValue::with_original(move |original, bytes| {
                if bytes[start..start + RECORD_SIZE] == original[start..start + RECORD_SIZE] {
                    word.read(bytes)
                } else {
                    Ok(checksum(bytes, start).into())
                }
            }),
        }
    })
}

fn shown_while(
    mut field: FieldDefinition,
    present: impl Fn(&[u8]) -> bool + Send + Sync + 'static,
) -> FieldDefinition {
    field.behavior.present_when = Some(Condition::new(move |bytes| Ok(present(bytes))));
    field
}

fn slot_fields(slot: usize) -> Vec<FieldDefinition> {
    let number = slot + 1;
    let start = record(slot);
    let lives = catalog_field(
        &format!("slot_{number}.status.lives"),
        &format!("Slot {number} lives"),
        start,
        Storage::U16Le,
    )
    .max(LIVES_MAXIMUM);
    let mut fields = vec![shown_while(lives, move |bytes| is_valid(bytes, slot))];
    for world in 1..=WORLD_COUNT {
        for stage in 0..STAGES_PER_WORLD {
            let offset = start + SCORES + (world - 1) * WORLD_STRIDE + stage;
            let (id, name) = if stage == STAGES_PER_WORLD - 1 {
                ("extra".to_owned(), format!("{world}-Extra"))
            } else {
                (
                    format!("stage_{}", stage + 1),
                    format!("{world}-{}", stage + 1),
                )
            };
            let score = catalog_field(
                &format!("slot_{number}.world_{world}.{id}_score"),
                &format!("Slot {number} stage {name} high score"),
                offset,
                Storage::U8,
            )
            .mask(0x7f)
            .max(SCORE_MAXIMUM);
            // The game keeps a score only for an open stage.
            fields.push(shown_while(score, move |bytes| {
                is_valid(bytes, slot) && bytes[offset] & UNLOCKED != 0
            }));
        }
    }
    fields
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    // A game-made save has at least one file whose two checksums both match.
    let mut runtime = recognized_runtime(rules::Check::new(
        "save_checksum",
        "the save has no Yoshi's Island file with valid checksums",
        |bytes| {
            (0..SLOT_COUNT).any(|slot| {
                checksum_words(slot)
                    .into_iter()
                    .all(|stored| matches(bytes, record(slot), stored))
            })
        },
    ));
    runtime.verifies_checksums = true;
    runtime.layout = Some(layout::Layout {
        groups: (0..SLOT_COUNT).map(group).collect(),
    });
    runtime.recovery = Some(backed_up_recovery("File {slot}"));
    runtime.after_edit = (0..SLOT_COUNT).flat_map(checksum_stores).collect();
    let game = GameDefinition {
        description: "Edits the lives, and the high score of each open stage, in all three \
            files. Stage unlocks, items, and settings stay unchanged. Requires a game-made \
            template."
            .into(),
        fields: (0..SLOT_COUNT).flat_map(slot_fields).collect(),
        padded_sizes: vec![PADDED_SIZE],
        runtime,
        ..GameDefinition::new(
            "yoshis-island".into(),
            "Super Mario World 2: Yoshi's Island".into(),
            "snes".into(),
            SIZE,
        )
    };
    build(vec![game], BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seal(bytes: &mut [u8], slot: usize) {
        let start = record(slot);
        let backup = BACKUPS + slot * RECORD_SIZE;
        bytes.copy_within(start..start + RECORD_SIZE, backup);
        let sum = checksum(bytes, start).to_le_bytes();
        for stored in checksum_words(slot) {
            bytes[stored..stored + 2].copy_from_slice(&sum);
        }
    }

    // Each file has three lives and two open stages.
    fn save() -> Vec<u8> {
        let mut bytes = vec![0u8; SIZE];
        for slot in 0..SLOT_COUNT {
            bytes[record(slot)] = 3;
            bytes[record(slot) + SCORES] = 0x80 | 50;
            bytes[record(slot) + SCORES + 68] = 0x80;
            bytes[record(slot) + 0x60] = 7;
            seal(&mut bytes, slot);
        }
        bytes
    }

    fn run(bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, 0, &test_input(bytes), edits)
    }

    #[test]
    fn the_checksum_subtracts_each_word() {
        let mut bytes = vec![0u8; SIZE];
        bytes[..4].copy_from_slice(&[0x77, 0x77, 0x01, 0x00]);
        assert_eq!(checksum(&bytes, 0), 0xffff);
    }

    #[test]
    fn fields_write_both_copies_and_both_checksums() {
        let cases = [
            ("slot_1.status.lives", 255, 0x7c00, 255),
            ("slot_1.world_1.stage_1_score", 100, 0x7c03, 0x80 | 100),
            ("slot_1.world_6.extra_score", 9, 0x7c47, 0x80 | 9),
            ("slot_3.status.lives", 0, 0x7cd0, 0),
        ];
        let original = save();
        for (field, value, offset, stored) in cases {
            let edited = run(&original, &[(field, SaveValue::U32(value))]).unwrap();
            let mut expected = original.clone();
            expected[offset] = stored;
            seal(&mut expected, (offset - FILES) / RECORD_SIZE);
            assert_eq!(edited, expected, "{field}");
        }
    }

    #[test]
    fn a_locked_stage_has_no_score() {
        let values = test_values(schemas, 0, &save());
        assert!(values.contains_key("slot_1.world_1.stage_1_score"));
        assert!(!values.contains_key("slot_1.world_1.stage_2_score"));
    }

    #[test]
    fn a_damaged_copy_is_read_from_the_other_one() {
        for damaged_copy in [FILES, BACKUPS] {
            let mut damaged = save();
            damaged[damaged_copy] = 200;
            let values = test_values(schemas, 0, &damaged);
            assert_eq!(values["slot_1.status.lives"], SaveValue::U32(3));
            // An edit to another file leaves the damaged copy alone.
            let edit = ("slot_2.status.lives", SaveValue::U32(9));
            let edited = run(&damaged, &[edit]).unwrap();
            assert_eq!(edited[damaged_copy], 200);
        }
    }

    #[test]
    fn an_edit_repairs_the_damaged_copy_of_its_file() {
        let mut damaged = save();
        damaged[FILES] = 200;
        let edit = ("slot_1.status.lives", SaveValue::U32(9));
        let edited = run(&damaged, &[edit]).unwrap();
        let mut expected = save();
        expected[FILES] = 9;
        seal(&mut expected, 0);
        assert_eq!(edited, expected);
    }

    #[test]
    fn padding_is_kept_and_an_unchanged_save_is_identical() {
        let mut padded = save();
        padded.resize(PADDED_SIZE, 0xff);
        let edit = ("slot_1.status.lives", SaveValue::U32(3));
        assert_eq!(run(&padded, &[edit]).unwrap(), padded);
    }

    #[test]
    fn saves_without_a_valid_file_are_refused() {
        let mut bad = save();
        for slot in 0..SLOT_COUNT {
            bad[record(slot)] ^= 1;
            bad[BACKUPS + slot * RECORD_SIZE] ^= 1;
        }
        // One matching checksum per file is not enough to recognize a save.
        let mut single = save();
        for slot in 0..SLOT_COUNT {
            single[checksum_words(slot)[1]] ^= 1;
        }
        let (handler, identity) = test_handler(schemas, 0);
        for bytes in [
            bad,
            single,
            vec![0; SIZE],
            vec![0xff; SIZE],
            vec![0xa5; SIZE],
        ] {
            assert!(handler.parse(&test_input(&bytes), &identity).is_err());
        }
    }
}
