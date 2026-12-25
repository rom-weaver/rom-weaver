//! Tomodachi Collection, Nintendo DS, Japan.
//!
//! The save has two halves of 0x40000 bytes. Each block starts with a 16-byte text. It ends with
//! the complement of the sum of its other 32-bit words. The islanders are 100 such blocks. The
//! halves can hold different saves. Each header has the time of its save. The later half is shown.
//! An edit writes each changed byte to both halves.
//!
//! Facts only, from `SaveBlocks.h`, `GameData.h`, and `Character.h` in
//! <https://github.com/manta89640/tomocolle/tree/fdf19a6>.

use super::*;
use tracing::debug;

const SAVE_SIZE: usize = 0x80000;
const HALVES: [usize; 2] = [0, 0x40000];
const HEADER_MAGIC: &[u8] = b"TOMODACHI-FAIRY\0";
const HEADER_LENGTH: usize = 0x100;
/// The console clock at the time of the save, in seconds since 2000.
const SAVE_TIME: usize = 0x34;
const ISLANDER_MAGIC: &[u8] = b"MaaMiiMuuMeeMoo\0";
const ISLANDERS: usize = 0x1000;
const ISLANDER_COUNT: usize = 100;
const ISLANDER_LENGTH: usize = 0x300;
/// The record follows the magic text. These offsets are from the block start.
const RECORD: usize = 0x10;
const NAME: usize = RECORD + 0x58;
const NAME_CHARACTERS: u8 = 11;
const METER: usize = RECORD + 0xfa;
const LEVEL: usize = RECORD + 0xfb;
const FULLNESS: usize = RECORD + 0x244;
const LEVEL_MAXIMUM: i64 = 99;
const METER_MAXIMUM: i64 = 99;
const FULLNESS_MAXIMUM: i64 = 100;
const NAME_CODEC: &str = "tomodachi_collection_utf16le";

/// The block of `length` bytes at `start` ends with a matching checksum.
fn checksum(start: usize, length: usize) -> ChecksumDefinition {
    ChecksumDefinition {
        algorithm: ChecksumAlgorithm::Sum32Le,
        start: Some(start),
        length: Some(length - 4),
        spans: Vec::new(),
        offset: start + length - 4,
        target: Some(u32::MAX),
        unit: ChecksumUnit::U32Le,
        exclude: Vec::new(),
    }
}

fn has_header(bytes: &[u8]) -> bool {
    HALVES.iter().any(|&half| {
        let header = &bytes[half..half + HEADER_LENGTH];
        let (words, stored) = header.split_at(HEADER_LENGTH - 4);
        let sum = words.chunks_exact(4).fold(0u32, |sum, word| {
            sum.wrapping_add(u32::from_le_bytes([word[0], word[1], word[2], word[3]]))
        });
        header.starts_with(HEADER_MAGIC) && stored == (!sum).to_le_bytes()
    })
}

fn islander_start(index: usize) -> usize {
    ISLANDERS + index * ISLANDER_LENGTH
}

fn islander_group(index: usize) -> layout::Group {
    let start = islander_start(index);
    let candidates = HALVES
        .map(|half| layout::Candidate {
            spans: vec![layout::Span {
                logical_offset: start,
                physical_offset: half + start,
                length: ISLANDER_LENGTH,
            }],
            signatures: vec![layout::Signature {
                offset: half + start,
                bytes: ISLANDER_MAGIC.to_vec(),
            }],
            checksums: vec![
                checksum(half, HEADER_LENGTH),
                checksum(half + start, ISLANDER_LENGTH),
            ],
            counter: Some(scalar(half + SAVE_TIME, Storage::U32Le)),
            ..Default::default()
        })
        .to_vec();
    layout::Group {
        id: format!("islander_{:03}", index + 1),
        logical_offset: start,
        logical_length: ISLANDER_LENGTH,
        copies: layout::Copies::Fixed { candidates },
        selection: layout::Selection::NewestCounter,
        write: layout::WritePolicy::PatchAllValid,
        empty: Vec::new(),
        empty_if_no_signature: false,
    }
}

fn islander_fields(index: usize) -> Vec<FieldDefinition> {
    let start = islander_start(index);
    let number = index + 1;
    let field = |id: &str, label: &str, offset: usize, storage: Storage| {
        catalog_field(
            &format!("islander_{number:03}.{id}"),
            &format!("Islander {number} {label}"),
            start + offset,
            storage,
        )
    };
    let fields = [
        name_text(
            field("name", "name", NAME, Storage::Ascii),
            NAME_CHARACTERS * 2,
            NAME_CHARACTERS - 1,
            NAME_CODEC,
        )
        .editable(false),
        field("level", "level", LEVEL, Storage::U8)
            .min(1)
            .max(LEVEL_MAXIMUM),
        field("level_meter", "level meter", METER, Storage::U8).max(METER_MAXIMUM),
        field("fullness", "fullness", FULLNESS, Storage::U8).max(FULLNESS_MAXIMUM),
    ];
    // An empty room has no name.
    let present =
        rules::Condition::new(move |bytes| Ok(bytes[start + NAME..start + NAME + 2] != [0, 0]));
    fields
        .into_iter()
        .map(|field| {
            let mut behavior = field.behavior.clone();
            behavior.group = Some(format!("islander_{number:03}"));
            behavior.present_when = Some(present.clone());
            field.behavior(behavior)
        })
        .collect()
}

fn name_codec() -> TextCodec {
    let error = |message: &str| text::TextError {
        code: "save_text_codec".into(),
        message: message.into(),
    };
    TextCodec {
        unit: text::TextUnit::U16Le,
        max_chars: usize::from(NAME_CHARACTERS) - 1,
        max_units: Some(usize::from(NAME_CHARACTERS) - 1),
        terminators: vec![0],
        skip: Vec::new(),
        fill: 0,
        trim_fill: false,
        write_terminator: Some(0),
        lane: None,
        mapping: text::TextMapping::Unicode {
            decode_replacements: BTreeMap::new(),
        },
        decode_invalid: text::DecodeInvalid::Replacement {
            character: char::REPLACEMENT_CHARACTER,
        },
        missing_terminator: text::MissingTerminator::Accept,
        errors: text::TextErrors {
            decode_invalid: error("the save has invalid name text"),
            encode_invalid: error("the name has a character the game cannot store"),
            missing_terminator: error("the save has a name without an end"),
            too_long: error("the name is too long"),
        },
        encode_transforms: Vec::new(),
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut runtime = recognized_runtime(rules::Check::new(
        "save_checksum",
        "the save has no Tomodachi Collection header with a valid checksum",
        has_header,
    ));
    runtime.verifies_checksums = true;
    runtime.layout = Some(layout::Layout {
        groups: (0..ISLANDER_COUNT).map(islander_group).collect(),
    });
    let fields: Vec<_> = (0..ISLANDER_COUNT).flat_map(islander_fields).collect();
    debug!(
        fields = fields.len(),
        "built Tomodachi Collection save schema"
    );
    let game = GameDefinition {
        description:
            "Edits each islander's level, level meter, and fullness in a raw 512 KiB save \
            of the Japanese game. Names are shown but not edited. Money, items, relationships, and \
            island progress stay unchanged. Requires a game-made template."
                .into(),
        fields,
        runtime,
        ..GameDefinition::new(
            "tomodachi-collection".into(),
            "Tomodachi Collection".into(),
            "nintendo-ds".into(),
            SAVE_SIZE,
        )
    };
    build(
        vec![game],
        BTreeMap::from([(NAME_CODEC.into(), name_codec())]),
        false,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sign(bytes: &mut [u8], start: usize, length: usize) {
        let mut sum = 0u64;
        for at in (start..start + length - 4).step_by(4) {
            let word = [bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]];
            sum += u64::from(u32::from_le_bytes(word));
        }
        let stored = u32::MAX - (sum % (1 << 32)) as u32;
        bytes[start + length - 4..start + length].copy_from_slice(&stored.to_le_bytes());
    }

    /// Islander 1 is named "あい". The second half holds `second` values for it, and islander 2
    /// is empty. 0x1200 is a byte no field covers.
    fn save(first: &[(usize, u8)], second: &[(usize, u8)]) -> Vec<u8> {
        let mut bytes = vec![0; SAVE_SIZE];
        for (half, values) in [(0, first), (0x40000, second)] {
            bytes[half..half + 16].copy_from_slice(HEADER_MAGIC);
            sign(&mut bytes, half, 0x100);
            for block in [half + 0x1000, half + 0x1300] {
                bytes[block..block + 16].copy_from_slice(ISLANDER_MAGIC);
            }
            bytes[half + 0x1068..half + 0x106c].copy_from_slice(&[0x42, 0x30, 0x44, 0x30]);
            bytes[half + 0x110b] = 3;
            bytes[half + 0x1200] = 0x5a;
            for &(offset, value) in values {
                bytes[half + offset] = value;
            }
            sign(&mut bytes, half + 0x1000, 0x300);
            sign(&mut bytes, half + 0x1300, 0x300);
        }
        bytes
    }

    fn run(bytes: &[u8], field: &str, value: u32) -> Result<Vec<u8>> {
        test_run(
            schemas,
            0,
            &test_input(bytes),
            &[(field, SaveValue::U32(value))],
        )
    }

    #[test]
    fn each_field_writes_both_halves_and_keeps_their_other_differences() {
        let other = [(0x1200, 0x11)];
        let before = save(&[], &other);
        for (field, offset, minimum, maximum) in [
            ("islander_001.level", 0x110b, 1, 99),
            ("islander_001.level_meter", 0x110a, 0, 99),
            ("islander_001.fullness", 0x1254, 0, 100),
        ] {
            let after = run(&before, field, maximum).unwrap();
            let changed = [(offset, maximum as u8)];
            let second = [other[0], changed[0]];
            assert_eq!(after, save(&changed, &second), "{field}");
            assert!(run(&before, field, maximum + 1).is_err(), "{field}");
            if minimum > 0 {
                assert!(run(&before, field, minimum - 1).is_err(), "{field}");
            }
        }
    }

    #[test]
    fn shows_the_name_and_hides_empty_rooms() {
        let before = save(&[], &[]);
        let values = test_values(schemas, 0, &before);
        assert_eq!(values.len(), 4);
        assert_eq!(values["islander_001.name"], SaveValue::Text("あい".into()));
        assert!(run(&before, "islander_002.level", 2).is_err());
        assert!(
            test_run(
                schemas,
                0,
                &test_input(&before),
                &[("islander_001.name", SaveValue::Text("a".into()))]
            )
            .is_err()
        );
        assert_eq!(run(&before, "islander_001.level", 3).unwrap(), before);
    }

    #[test]
    fn shows_the_later_half_even_when_it_holds_less_money() {
        for (half, level) in [(0, 3), (0x40000, 7)] {
            let mut bytes = save(&[], &[(0x110b, 7)]);
            bytes[half + 0x34] = 1;
            bytes[(half ^ 0x40000) + 0x20] = 1;
            sign(&mut bytes, half ^ 0x40000, 0x100);
            sign(&mut bytes, half, 0x100);
            let values = test_values(schemas, 0, &bytes);
            assert_eq!(values["islander_001.level"], SaveValue::U32(level));
        }
    }

    #[test]
    fn a_damaged_copy_stays_as_it_is() {
        let mut bytes = save(&[], &[]);
        bytes[0x1200] ^= 1;
        let after = run(&bytes, "islander_001.level", 9).unwrap();
        assert_eq!(after[..0x40000], bytes[..0x40000]);
        assert_eq!(after[0x4110b], 9);
    }

    #[test]
    fn rejects_bad_headers_fill_and_size() {
        let valid = save(&[], &[]);
        let mut no_header = valid.clone();
        no_header[0x20] ^= 1;
        no_header[0x40020] ^= 1;
        let repeated = [0x00, 0xff, 0xa5].map(|fill| vec![fill; SAVE_SIZE]);
        let sized = [
            valid[..SAVE_SIZE - 1].to_vec(),
            [valid.clone(), vec![0]].concat(),
        ];
        for bytes in [no_header].into_iter().chain(repeated).chain(sized) {
            assert!(run(&bytes, "islander_001.level", 9).is_err());
        }
    }
}
