//! Pokémon Box: Ruby & Sapphire (GameCube `.gci`, USA and Europe).
//!
//! Two sets of 23 blocks hold the storage system, and each save writes the older set.
//! A block is a checksum, its number, the save count, and 0x1ff0 bytes of data.
//! The layout follows PKHeX
//! [`SAV3RSBox.cs`](https://github.com/kwsch/PKHeX/blob/393742353e7f679f5be8838b30acfd362e05bf98/PKHeX.Core/Saves/SAV3RSBox.cs)
//! and [`BlockInfoRSBOX.cs`](https://github.com/kwsch/PKHeX/blob/393742353e7f679f5be8838b30acfd362e05bf98/PKHeX.Core/Saves/Blocks/BlockInfoRSBOX.cs).
//! Japanese saves use another character set and are not recognized.

use super::gamecube_card::{self, Region, be32};
use super::*;

const SIZE: usize = gamecube_card::file_size(59);
const BLOCK: usize = gamecube_card::BLOCK_SIZE;
/// The sets follow the file's first block.
const SETS_START: usize = gamecube_card::HEADER_SIZE + BLOCK;
const SET_BLOCKS: usize = 23;
const BLOCK_ID: usize = 0x04;
const SAVE_COUNT: usize = 0x08;
const BLOCK_DATA: usize = 0x0c;
const BLOCK_DATA_LENGTH: usize = 0x1ff0;
/// The checksum at the start of a block covers the bytes from 4 up to here.
const CHECKED_END: usize = 0x1ffc;
/// Box names start at this offset of the storage data, the joined data of blocks 0 to 22.
const NAMES: usize = 0x1ec38;
const BOXES: usize = 25;
/// Eight characters and the terminator.
const NAME_LENGTH: u8 = 9;
const WALLPAPERS: usize = NAMES + BOXES * NAME_LENGTH as usize;
const CURRENT_BOX: usize = 4;
/// The blocks that hold an editable field.
const EDITED_BLOCKS: [usize; 2] = [0, NAMES / BLOCK_DATA_LENGTH];
const CODEC: &str = "pokemon_box_english";
/// A stored name that starts with one of these bytes is the default name.
const DEFAULT_NAME_STARTS: [u8; 2] = [0x00, 0xff];

static SPEC: gamecube_card::Spec = gamecube_card::Spec {
    id: "pokemon-box-ruby-sapphire",
    title: "Pokémon Box: Ruby & Sapphire",
    description: "Edits the box names, wallpapers, and open box in the newest block set of a \
        GameCube .gci save and repairs the block checksums. USA and Europe.",
    prefixes: &[b"GPXE01\xff", b"GPXP01\xff"],
    size: SIZE,
    extra: None,
};

/// Where block `number` shows in the logical image: its place in the first set.
const fn block_start(number: usize) -> usize {
    SETS_START + number * BLOCK
}

/// The logical offset of an offset in the storage data.
const fn storage(offset: usize) -> usize {
    block_start(offset / BLOCK_DATA_LENGTH) + BLOCK_DATA + offset % BLOCK_DATA_LENGTH
}

fn checksum(block: &[u8]) -> u32 {
    gamecube_card::word_sum_pair(&block[BLOCK_ID..CHECKED_END])
}

fn block_valid(block: &[u8]) -> bool {
    be32(block, 0) == checksum(block)
}

/// The set with the higher save count among its intact blocks.
fn newest_set(save: &[u8]) -> usize {
    let count = |set: usize| {
        (0..SET_BLOCKS)
            .map(|index| &save[block_start(set * SET_BLOCKS + index)..][..BLOCK])
            .filter(|block| block_valid(block))
            .map(|block| be32(block, SAVE_COUNT))
            .max()
    };
    usize::from(count(1) > count(0))
}

/// A group that shows block `number` of the newest set at its place in the first set.
fn block_group(number: usize) -> layout::Group {
    let candidates = (0..2 * SET_BLOCKS)
        .map(|index| {
            let start = block_start(index);
            layout::Candidate {
                spans: vec![layout::Span {
                    logical_offset: block_start(number),
                    physical_offset: start,
                    length: BLOCK,
                }],
                predicates: vec![rules::Condition::new(move |save| {
                    let block = &save[start..start + BLOCK];
                    Ok(be32(block, BLOCK_ID) as usize == number
                        && block_valid(block)
                        && index / SET_BLOCKS == newest_set(save))
                })],
                ..Default::default()
            }
        })
        .collect();
    layout::Group {
        id: format!("block_{number}"),
        logical_offset: block_start(number),
        logical_length: BLOCK,
        copies: layout::Copies::Fixed { candidates },
        selection: layout::Selection::FirstValid,
        write: layout::WritePolicy::Selected,
        empty: Vec::new(),
        empty_if_no_signature: false,
    }
}

/// The logical offset of box `index`'s name.
const fn name_start(index: usize) -> usize {
    storage(NAMES + index * NAME_LENGTH as usize)
}

/// Shows a default name as empty, whatever bytes follow its first one.
fn default_name_reads_empty(start: usize) -> field::FieldBehavior {
    field::FieldBehavior {
        value_override: Some(field::ValueOverride {
            when: rules::Condition::new(move |bytes| {
                Ok(DEFAULT_NAME_STARTS.contains(&bytes[start]))
            }),
            value: SaveValue::Text(String::new()),
            read_only: false,
            description: None,
            warnings: None,
        }),
        ..Default::default()
    }
}

/// The byte to store at `offset` of the name at `start`.
///
/// A default name keeps its bytes, and a cleared name becomes zeros.
/// A leading space marks a default name, so a new name MUST NOT start with one.
fn stored_name_byte(original: &[u8], bytes: &[u8], start: usize, offset: usize) -> Result<i64> {
    let name = start..start + usize::from(NAME_LENGTH);
    if bytes[start] == 0 && bytes[name.clone()] != original[name] {
        return Err(validation(
            "save_name_start",
            "a box name cannot start with a space",
        ));
    }
    let byte = if bytes[start] != 0xff {
        bytes[offset]
    } else if DEFAULT_NAME_STARTS.contains(&original[start]) {
        original[offset]
    } else {
        0
    };
    Ok(byte.into())
}

fn empty_name_stores() -> Vec<rules::Store> {
    let store = |start, offset| {
        byte_store_from_original(offset, None, move |original, bytes| {
            stored_name_byte(original, bytes, start, offset)
        })
    };
    // The first byte goes last, because every store of this name reads it.
    (0..BOXES)
        .map(name_start)
        .flat_map(|start| {
            (0..usize::from(NAME_LENGTH))
                .rev()
                .map(move |index| store(start, start + index))
        })
        .collect()
}

fn fields() -> Vec<FieldDefinition> {
    let box_names: Vec<String> = (1..=BOXES).map(|number| format!("Box {number}")).collect();
    let open_box: Vec<(&str, i64)> = box_names.iter().map(String::as_str).zip(0..).collect();
    let mut fields = vec![
        catalog_field(
            "storage.current_box",
            "Open box",
            storage(CURRENT_BOX),
            Storage::U8,
        )
        .choices(choices(&open_box)),
    ];
    for (index, box_name) in box_names.iter().enumerate() {
        let number = index + 1;
        let name = catalog_field(
            &format!("box_{number}.name"),
            &format!("{box_name} name"),
            name_start(index),
            Storage::Ascii,
        )
        .behavior(default_name_reads_empty(name_start(index)))
        .description("Up to 8 characters. An empty name shows the default name.".into());
        fields.push(name_text(name, NAME_LENGTH, NAME_LENGTH - 1, CODEC));
        fields.push(
            catalog_field(
                &format!("box_{number}.wallpaper"),
                &format!("{box_name} wallpaper"),
                storage(WALLPAPERS + index),
                Storage::U8,
            )
            .description("Wallpaper number, 0 to 19.".into())
            .min(0)
            .max(19),
        );
    }
    fields
}

/// The Ruby and Sapphire character set, for an 8-character box name padded with 0xff.
fn name_codec() -> text::TextCodec {
    let mut codec = builtin_pokemon_gen3::english_name_codec();
    codec.max_chars = usize::from(NAME_LENGTH) - 1;
    codec.max_units = Some(usize::from(NAME_LENGTH) - 1);
    codec.fill = 0xff;
    // An unknown byte must not be saved back as another character.
    codec.decode_invalid = text::DecodeInvalid::Replacement {
        character: char::REPLACEMENT_CHARACTER,
    };
    codec.errors.encode_invalid.message = "the box name uses unsupported text".into();
    codec.errors.too_long.message = "the box name is longer than 8 characters".into();
    codec
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut game = gamecube_card::definition(&SPEC, fields());
    game.runtime.layout = Some(layout::Layout {
        groups: EDITED_BLOCKS.map(block_group).into(),
    });
    // These MUST run before the checksum repairs.
    game.runtime.after_edit = empty_name_stores();
    for number in EDITED_BLOCKS {
        let start = block_start(number);
        gamecube_card::integrity(
            &mut game,
            &Region {
                code: "pokemon_box_block_checksum",
                message: "a Pokémon Box block of the newest save is missing or damaged",
                stored: &[(start, Storage::U32Be)],
            },
            |_| true,
            move |bytes| vec![checksum(&bytes[start..start + BLOCK])],
        );
        gamecube_card::register_check(
            &mut game,
            rules::Check::new(
                "pokemon_box_block_missing",
                "a Pokémon Box block of the newest save is missing or damaged",
                move |bytes| {
                    let other_set = (SET_BLOCKS..2 * SET_BLOCKS)
                        .map(|index| &bytes[block_start(index)..][..BLOCK])
                        .filter(|block| block_valid(block))
                        .map(|block| be32(block, SAVE_COUNT))
                        .max();
                    be32(bytes, start + BLOCK_ID) as usize == number
                        && Some(be32(bytes, start + SAVE_COUNT)) >= other_set
                },
            ),
        );
    }
    let codecs = BTreeMap::from([(CODEC.into(), name_codec())]);
    build(vec![game], codecs, false)
}

#[cfg(test)]
mod tests {
    use super::super::pokemon_gamecube;
    use super::gamecube_card::testing::{apply, edit, fixture, put, recognized};
    use super::*;

    const ID: &str = "pokemon-box-ruby-sapphire";

    /// The physical start of block `index` of set `set`.
    fn at(set: usize, index: usize) -> usize {
        0x2040 + (set * 23 + index) * 0x2000
    }

    fn seal(bytes: &mut [u8], start: usize) {
        let checksum =
            gamecube_card::testing::reference_word_sum_pair(&bytes[start + 4..start + 0x1ffc]);
        put(bytes, start, 4, checksum);
    }

    /// Set 1 is the newest; it stores block `n` at index `n + 1`.
    fn input() -> Vec<u8> {
        let mut bytes = fixture(b"GPXE01\xff", SIZE);
        for index in 0..23 {
            for (set, number, count) in [(0, index, 4), (1, (index + 22) % 23, 5)] {
                let start = at(set, index);
                bytes[start..start + 0x2000].fill(0);
                put(&mut bytes, start + 4, 4, number as u32);
                put(&mut bytes, start + 8, 4, count);
                if number == 15 {
                    // Names are blank, and box 25 has wallpaper 4.
                    bytes[start + 0x0c + 0xd28..][..225].fill(0xff);
                    bytes[start + 0x0c + 0xe09 + 24] = 4;
                }
                seal(&mut bytes, start);
            }
        }
        bytes
    }

    fn open_box(name: &str) -> SaveEdit {
        SaveEdit {
            field: "storage.current_box".into(),
            value: SaveValue::Enum(name.into()),
        }
    }

    /// Blocks 0 and 15 of the newest set.
    const BLOCK_0: usize = 1;
    const BLOCK_15: usize = 16;

    #[test]
    fn each_field_writes_its_bytes_in_the_newest_set() {
        let bytes = input();
        let name = SaveEdit {
            field: "box_25.name".into(),
            value: SaveValue::Text("Zz9".into()),
        };
        let cases: [(SaveEdit, usize, usize, Vec<u8>); 4] = [
            (open_box("Box 25"), BLOCK_0, 0x0c + 4, vec![24]),
            (
                edit("box_1.wallpaper", 19),
                BLOCK_15,
                0x0c + 0xe09,
                vec![19],
            ),
            (
                edit("box_25.wallpaper", 0),
                BLOCK_15,
                0x0c + 0xe09 + 24,
                vec![0],
            ),
            (
                name,
                BLOCK_15,
                0x0c + 0xd28 + 24 * 9,
                vec![0xd4, 0xee, 0xaa, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff],
            ),
        ];
        for (change, block, offset, stored) in cases {
            let field = change.field.clone();
            let output = apply(schemas, ID, &bytes, &[change]).expect("edit");
            let mut expected = bytes.clone();
            let start = at(1, block);
            expected[start + offset..][..stored.len()].copy_from_slice(&stored);
            seal(&mut expected, start);
            assert_eq!(output, expected, "{field}");
        }
        assert!(apply(schemas, ID, &bytes, &[edit("box_1.wallpaper", 20)]).is_err());
        assert!(apply(schemas, ID, &bytes, &[open_box("Box 26")]).is_err());
    }

    #[test]
    fn names_take_up_to_eight_characters_and_refuse_others() {
        let bytes = input();
        let name = |value: &str| {
            let edit = SaveEdit {
                field: "box_1.name".into(),
                value: SaveValue::Text(value.into()),
            };
            apply(schemas, ID, &bytes, &[edit])
        };
        for value in ["A", "ABCDEFGH", "a b!?.-/"] {
            let output = name(value).expect(value);
            let start = at(1, BLOCK_15) + 0x0c + 0xd28;
            assert_eq!(output[start + value.chars().count()], 0xff, "{value}");
        }
        assert_eq!(name("").expect("default name"), bytes);
        assert_eq!(test_error_code(name("ABCDEFGHI")), "save_name_length");
        assert!(name("Ü").is_err());
    }

    #[test]
    fn an_apostrophe_in_a_name_saves_as_the_curly_one_with_the_other_edits() {
        let bytes = input();
        let write = |name: &str| {
            let name = SaveEdit {
                field: "box_1.name".into(),
                value: SaveValue::Text(name.into()),
            };
            apply(schemas, ID, &bytes, &[name, edit("box_1.wallpaper", 3)]).expect("edit")
        };
        assert_eq!(write("DAD'S"), write("DAD’S"));
    }

    #[test]
    fn the_preview_of_an_apostrophe_shows_the_stored_name() {
        let handler = gamecube_card::testing::handler(schemas, ID);
        let identity = handler.definitions()[0].identity.clone();
        let preview = |bytes: Vec<u8>| {
            let input = SaveDetectionInput {
                bytes,
                selected_game: None,
                rom_sha1: None,
            };
            let name = SaveEdit {
                field: "box_1.name".into(),
                value: SaveValue::Text("DAD'S".into()),
            };
            handler
                .apply(&input, &identity, &[name], true)
                .expect("preview")
                .preview
        };
        let curly = SaveEdit {
            field: "box_1.name".into(),
            value: SaveValue::Text("DAD’S".into()),
        };
        let first = preview(input());
        assert!(first.changed);
        assert_eq!(first.changes[0].new_value, curly.value);
        let named = apply(schemas, ID, &input(), &[curly]).expect("edit");
        assert!(!preview(named).changed);
    }

    #[test]
    fn a_name_starting_with_zero_or_ff_is_the_default_name() {
        let start = at(1, BLOCK_15) + 0x0c + 0xd28;
        for stored in [[0; 9], [0, 0xbb, 0xff, 0, 0, 0, 0, 0, 0]] {
            let mut bytes = input();
            bytes[start..start + 9].copy_from_slice(&stored);
            seal(&mut bytes, at(1, BLOCK_15));
            let handler = gamecube_card::testing::handler(schemas, ID);
            let edits = pokemon_gamecube::testing::current_values(&handler, &bytes);
            let name = edits.iter().find(|edit| edit.field == "box_1.name");
            assert_eq!(name.unwrap().value, SaveValue::Text(String::new()));
            assert_eq!(apply(schemas, ID, &bytes, &edits).expect("no-op"), bytes);
            // Another change writes the empty name back beside it.
            let mut changed = edits.clone();
            changed.retain(|edit| edit.field != "storage.current_box");
            changed.push(open_box("Box 2"));
            let output = apply(schemas, ID, &bytes, &changed).expect("edit");
            assert_eq!(output[start..start + 9], stored);
        }
    }

    #[test]
    fn a_name_cannot_start_with_a_space() {
        let edit = SaveEdit {
            field: "box_1.name".into(),
            value: SaveValue::Text(" Ab".into()),
        };
        let refused = apply(schemas, ID, &input(), &[edit]);
        assert_eq!(test_error_code(refused), "save_name_start");
    }

    #[test]
    fn clearing_a_name_writes_zeros() {
        let start = at(1, BLOCK_15) + 0x0c + 0xd28;
        let name = |value: &str| SaveEdit {
            field: "box_1.name".into(),
            value: SaveValue::Text(value.into()),
        };
        let named = apply(schemas, ID, &input(), &[name("Ab")]).expect("name");
        let cleared = apply(schemas, ID, &named, &[name("")]).expect("clear");
        assert_eq!(cleared[start..start + 9], [0; 9]);
    }

    #[test]
    fn writing_every_current_value_changes_nothing() {
        let bytes = input();
        let handler = gamecube_card::testing::handler(schemas, ID);
        let edits = pokemon_gamecube::testing::current_values(&handler, &bytes);
        assert_eq!(edits.len(), 51);
        assert_eq!(apply(schemas, ID, &bytes, &edits).expect("no-op"), bytes);
    }

    #[test]
    fn damage_in_the_newest_set_refuses_the_save() {
        let edit_box = [open_box("Box 2")];
        let bytes = input();
        assert!(recognized(schemas, ID, &bytes));
        for start in [at(1, BLOCK_0), at(1, BLOCK_15)] {
            let mut damaged = bytes.clone();
            damaged[start + 0x100] ^= 1;
            assert!(!recognized(schemas, ID, &damaged));
            assert!(apply(schemas, ID, &damaged, &edit_box).is_err());
        }
        // Damage in the older set does not matter.
        let mut older = bytes.clone();
        older[at(0, 0) + 0x100] ^= 1;
        assert!(recognized(schemas, ID, &older));
    }

    #[test]
    fn other_games_sizes_and_blank_files_are_refused() {
        let bytes = input();
        let mut wrong_code = bytes.clone();
        wrong_code[3] = b'J';
        let mut bad = vec![wrong_code, bytes[..bytes.len() - 1].to_vec()];
        let mut long = bytes.clone();
        long.push(0);
        bad.push(long);
        for fill in [0x00, 0xff, 0xa5] {
            let mut blank = bytes.clone();
            blank[0x40..].fill(fill);
            bad.push(blank);
            bad.push(vec![fill; bytes.len()]);
        }
        for bytes in bad {
            assert!(!recognized(schemas, ID, &bytes));
            assert!(apply(schemas, ID, &bytes, &[open_box("Box 2")]).is_err());
        }
    }
}
