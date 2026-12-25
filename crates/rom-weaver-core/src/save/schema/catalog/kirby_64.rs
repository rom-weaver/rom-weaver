use super::*;

// A 16-byte header and three 88-byte files, big-endian. Each ends with the sum of its earlier
// words plus a constant. Two independent sources agree on this:
// https://github.com/shygoo/k64cs-project/blob/f81346f08d84e17021bc7871f408666891a18807/notes/kirby64.txt
// https://github.com/farisawan-2000/kirby64/blob/2844ceae4b9e61c56176851038bdb90fd26513e7/src/ovl1/save_file.c
// The shard bytes follow the decompiled load and save routine of the game:
// https://github.com/JR3DFUL/kirby64_decomp/blob/ea8acdc001187851a574135358843292117b7fe1/src/ovl1/save_file.c
const SAVE_SIZE: usize = 0x200;
/// Emulators also write the save as a full 2 KiB EEPROM.
const PADDED_SIZE: usize = 0x800;
const HEADER_SIZE: usize = 0x10;
const HEADER_CHECKSUM: usize = 0x0c;
const FILES: usize = 3;
const FILE_SIZE: usize = 0x58;
const FILE_CHECKSUM: usize = 0x54;
const CHECKSUM_SEED: u32 = 0x9753_8642;
const WORLD: usize = 0;
/// The word an erased file holds in every field.
const ERASED: [u8; 4] = [0x99; 4];
const PERCENT: usize = 0x10;
const SHARDS: usize = 0x3c;
const SHARD_BYTES_PER_WORLD: usize = 4;
const SHARDS_PER_STAGE: u8 = 3;

/// `(id, name, stages)` of the worlds that hold crystal shards.
const WORLDS: [(&str, &str, usize); 6] = [
    ("pop_star", "Pop Star", 3),
    ("rock_star", "Rock Star", 4),
    ("aqua_star", "Aqua Star", 4),
    ("neo_star", "Neo Star", 4),
    ("shiver_star", "Shiver Star", 4),
    ("ripple_star", "Ripple Star", 3),
];

fn checksum(bytes: &[u8]) -> u32 {
    bytes.chunks_exact(4).fold(CHECKSUM_SEED, |sum, word| {
        sum.wrapping_add(u32::from_be_bytes([word[0], word[1], word[2], word[3]]))
    })
}

fn is_sealed(bytes: &[u8], start: usize, checksum_offset: usize) -> bool {
    let stored = start + checksum_offset;
    bytes[stored..stored + 4] == checksum(&bytes[start..stored]).to_be_bytes()
}

const fn file_start(file: usize) -> usize {
    HEADER_SIZE + file * FILE_SIZE
}

fn is_used(bytes: &[u8], file: usize) -> bool {
    let start = file_start(file);
    bytes[start + WORLD..start + WORLD + 4] != ERASED && is_sealed(bytes, start, FILE_CHECKSUM)
}

fn file_fields(file: usize) -> Vec<FieldDefinition> {
    let start = file_start(file);
    let number = file + 1;
    let field = |group: &str, id: &str, label: &str, offset: usize, storage: Storage| {
        catalog_field(
            &format!("slot_{number}.{group}.{id}"),
            &format!("File {number} {label}"),
            start + offset,
            storage,
        )
        .behavior(field::FieldBehavior {
            present_when: Some(rules::Condition::new(move |bytes| Ok(is_used(bytes, file)))),
            ..Default::default()
        })
    };
    let mut fields = vec![
        field(
            "file",
            "percent_complete",
            "percent complete",
            PERCENT,
            Storage::U8,
        )
        .max(100),
    ];
    for (world, &(world_id, world_name, stages)) in WORLDS.iter().enumerate() {
        for stage in 0..stages {
            let offset = SHARDS + world * SHARD_BYTES_PER_WORLD + stage;
            fields.extend((0..SHARDS_PER_STAGE).map(|shard| {
                let (stage, piece) = (stage + 1, shard + 1);
                field(
                    world_id,
                    &format!("stage_{stage}_shard_{piece}"),
                    &format!("{world_name} stage {stage} crystal shard {piece}"),
                    offset,
                    Storage::Bit,
                )
                .bit(shard)
            }));
        }
    }
    fields
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut runtime = recognized_runtime(rules::Check::new(
        "save_checksum",
        "the Kirby 64 header or file checksums do not match",
        |bytes| is_sealed(bytes, 0, HEADER_CHECKSUM) && (0..FILES).any(|file| is_used(bytes, file)),
    ));
    runtime.verifies_checksums = true;
    runtime.after_edit = (0..FILES)
        .map(|file| {
            let start = file_start(file);
            valid_block_checksum_store(
                scalar(start + FILE_CHECKSUM, Storage::U32Be),
                move |bytes| is_used(bytes, file),
                move |bytes| i64::from(checksum(&bytes[start..start + FILE_CHECKSUM])),
            )
        })
        .collect();
    runtime.save_format = Some("n64_eeprom_512".into());
    let game = GameDefinition {
        fields: (0..FILES).flat_map(file_fields).collect(),
        description: "Edits the crystal shards and the percent complete of each used file. World \
            progress, enemy cards, records, and settings stay unchanged. The game keeps a backup of \
            each file and renews it from the edited one. Requires a game-made template."
            .into(),
        runtime,
        padded_sizes: vec![PADDED_SIZE],
        ..GameDefinition::new(
            "kirby-64-the-crystal-shards".into(),
            "Kirby 64: The Crystal Shards".into(),
            "nintendo-64".into(),
            SAVE_SIZE,
        )
    };
    build(vec![game], BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seal(bytes: &mut [u8], start: usize, length: usize) {
        let sum = bytes[start..start + length]
            .chunks(4)
            .map(|word| u64::from(u32::from_be_bytes(word.try_into().unwrap())))
            .sum::<u64>();
        let sum = (sum + 0x9753_8642) as u32;
        bytes[start + length..start + length + 4].copy_from_slice(&sum.to_be_bytes());
    }

    // File 1 is used, file 2 is erased, and file 3 is damaged.
    fn save(size: usize) -> Vec<u8> {
        let mut bytes: Vec<u8> = (0..size).map(|index| (index * 29 + 5) as u8).collect();
        bytes[..12].copy_from_slice(&[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
        seal(&mut bytes, 0, 12);
        bytes[0x10 + 0x10] = 42;
        bytes[0x10 + 0x3c..0x10 + 0x54].fill(0);
        bytes[0x10 + 0x3c] = 0x05;
        bytes[0x10 + 0x3c + 21] = 0x80;
        seal(&mut bytes, 0x10, 0x54);
        bytes[0x68..0xbc].fill(0x99);
        seal(&mut bytes, 0x68, 0x54);
        seal(&mut bytes, 0xc0, 0x54);
        bytes[0xc8] ^= 1;
        bytes
    }

    fn set(bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, 0, &test_input(bytes), edits)
    }

    #[test]
    fn reads_only_the_used_file() {
        let values = test_values(schemas, 0, &save(SAVE_SIZE));
        assert_eq!(values.len(), 1 + 22 * 3);
        assert_eq!(values["slot_1.file.percent_complete"], SaveValue::U32(42));
        for (id, held) in [
            ("slot_1.pop_star.stage_1_shard_1", true),
            ("slot_1.pop_star.stage_1_shard_2", false),
            ("slot_1.pop_star.stage_1_shard_3", true),
        ] {
            assert_eq!(values[id], SaveValue::Bool(held), "{id}");
        }
    }

    #[test]
    fn each_shard_changes_one_bit_and_the_file_checksum() {
        // Byte offsets of the first and last stages of worlds, typed from the source layout.
        for (size, id, offset, bit) in [
            (SAVE_SIZE, "slot_1.pop_star.stage_1_shard_2", 0x4c, 1),
            (SAVE_SIZE, "slot_1.pop_star.stage_3_shard_1", 0x4e, 0),
            (PADDED_SIZE, "slot_1.rock_star.stage_1_shard_3", 0x50, 2),
            (PADDED_SIZE, "slot_1.ripple_star.stage_3_shard_1", 0x62, 0),
        ] {
            let bytes = save(size);
            let output = set(&bytes, &[(id, SaveValue::Bool(true))]).unwrap();
            assert_eq!(output[offset], bytes[offset] | (1 << bit), "{id}");
            for changed in changed_offsets(&bytes, &output) {
                assert!(changed == offset || (0x64..0x68).contains(&changed), "{id}");
            }
            assert!(is_sealed(&output, 0x10, 0x54), "{id}");
        }
    }

    #[test]
    fn percent_is_limited_and_current_values_change_nothing() {
        let bytes = save(SAVE_SIZE);
        let edit = |value| {
            set(
                &bytes,
                &[("slot_1.file.percent_complete", SaveValue::U32(value))],
            )
        };
        assert_eq!(edit(100).unwrap()[0x20], 100);
        assert_eq!(edit(0).unwrap()[0x20], 0);
        assert!(edit(101).is_err());
        let values = test_values(schemas, 0, &bytes);
        let edits: Vec<_> = values
            .iter()
            .map(|(id, value)| (id.as_str(), value.clone()))
            .collect();
        assert_eq!(set(&bytes, &edits).unwrap(), bytes);
        for id in [
            "slot_2.file.percent_complete",
            "slot_3.file.percent_complete",
        ] {
            assert!(set(&bytes, &[(id, SaveValue::U32(1))]).is_err(), "{id}");
        }
    }

    #[test]
    fn refuses_blank_damaged_and_empty_saves() {
        let (handler, _) = test_handler(schemas, 0);
        let recognized = |bytes: &[u8]| {
            let outcome = handler.recognize(&test_input(bytes)).outcome;
            matches!(outcome, SaveRecognitionOutcome::Recognized { .. })
        };
        assert!(recognized(&save(SAVE_SIZE)));
        for fill in [0x00, 0xff, 0xa5] {
            assert!(!recognized(&vec![fill; SAVE_SIZE]), "{fill:#x}");
            assert!(!recognized(&vec![fill; PADDED_SIZE]), "{fill:#x}");
        }
        for offset in [0x02, 0x30] {
            let mut bytes = save(SAVE_SIZE);
            bytes[offset] ^= 1;
            assert!(!recognized(&bytes), "{offset:#x}");
        }
        assert!(!recognized(&save(0x400)));
    }
}
