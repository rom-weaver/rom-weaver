//! The Legend of Zelda: Spirit Tracks.
//!
//! A raw 1 MiB save holds two files, 0x7A700 bytes apart. Each file stores every block twice,
//! one copy after the other, and each copy ends with its CRC-16. A header after the files marks
//! the save as this game's.
//!
//! Facts only, from `SaveFile.hpp`, `019_SaveManager.cpp`, `ItemManager.hpp`, `Item.hpp`, and
//! `TreasureManager.cpp` in
//! <https://github.com/zeldaret/st/tree/1ef177200ad1bcedba7c09ec745eb6da05e113c0>.

use super::super::crc16_ccitt;
use super::*;
use std::num::NonZeroUsize;
use tracing::debug;

const SAVE_SIZE: usize = 0x10_0000;
const SLOT_STRIDE: usize = 0x7_a700;
/// The information, treasure, and profile blocks.
const GROUPS_PER_FILE: usize = 3;
/// The two 32-byte headers that the game writes after the files.
const HEADERS: [usize; 2] = [0xf_4e00, 0xf_4e20];
const HEADER_START: [u8; 6] = [0x3f, 0x2e, 0x1d, 0x0c, 0x1a, 0x00];
const HEADER_END: [u8; 4] = [0xc7, 0xd6, 0xe5, 0xf4];
const HEADER_LENGTH: usize = 0x20;

/// Offsets in the information block of a file.
const AMMUNITION: usize = 0xc0;
const ITEM_FLAGS: usize = 0xc4;
const RUPEES: usize = 0xcc;
const NAME: usize = 0xda2;
/// Eight UTF-16 characters and a terminator.
const NAME_BYTES: usize = 18;
/// The second copy of the name, in the profile block.
const PROFILE_NAME: usize = 0x3c4;
const TREASURE_COUNTS: usize = 0x3c;

const RUPEES_MAXIMUM: i64 = 9999;
const TREASURE_MAXIMUM: i64 = 99;
const AMMUNITION_KINDS: [Ammunition; 2] = [
    Ammunition {
        name: "arrows",
        item_bit: 3,
        amount_mask: 0x3f0,
        capacity_mask: 0x3,
        capacities: [20, 30, 50],
    },
    Ammunition {
        name: "bombs",
        item_bit: 4,
        amount_mask: 0xfc00,
        capacity_mask: 0xc,
        capacities: [10, 20, 30],
    },
];
const POTION_BITS: [u32; 2] = [0x3000_0000, 0xc000_0000];
const TREASURES: [&str; 16] = [
    "Demon Fossil",
    "Stalfos Skull",
    "Star Fragment",
    "Bee Larvae",
    "Wood Heart",
    "Dark Pearl Loop",
    "White Pearl Loop",
    "Ruto Crown",
    "Dragon Scale",
    "Pirate Necklace",
    "Palace Dish",
    "Goron Amber",
    "Mystic Jade",
    "Ancient Coin",
    "Priceless Stone",
    "Regal Ring",
];
const NAME_CODEC: &str = "zelda_spirit_tracks_name";
const NAME_SYMBOLS: &str = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 .,!?-'&";

/// Arrows or bombs, with their bits in the ammunition word.
#[derive(Clone, Copy)]
struct Ammunition {
    name: &'static str,
    /// The item flag of the bow or bombs.
    item_bit: u8,
    amount_mask: u32,
    capacity_mask: u32,
    /// The capacity of each quiver or bag tier.
    capacities: [i64; 3],
}

/// A block that is stored twice. `start` is its first copy.
#[derive(Clone, Copy)]
struct Block {
    start: usize,
    length: usize,
}

impl Block {
    fn checksum(self, bytes: &[u8], start: usize) -> u16 {
        crc16_ccitt(
            0xffff,
            bytes[start..start + self.length - 2].iter().copied(),
        )
    }

    fn is_valid(self, bytes: &[u8], start: usize) -> bool {
        bytes[start + self.length - 2..start + self.length]
            == self.checksum(bytes, start).to_le_bytes()
    }

    fn group(self, id: String) -> layout::Group {
        backed_up_group(
            id,
            &[self.start, self.start + self.length],
            self.length,
            move |bytes, start| self.is_valid(bytes, start),
        )
    }

    /// Recomputes the checksum of a valid block. MUST run after every other store of the block.
    fn checksum_store(self) -> rules::Store {
        valid_block_checksum_store(
            scalar(self.start + self.length - 2, Storage::U16Le),
            move |original| self.is_valid(original, self.start),
            move |bytes| self.checksum(bytes, self.start).into(),
        )
    }
}

/// The blocks of one file that hold fields.
#[derive(Clone, Copy)]
struct File {
    information: Block,
    treasures: Block,
    profile: Block,
}

fn file(slot: usize) -> File {
    let base = slot * SLOT_STRIDE;
    File {
        information: Block {
            start: base,
            length: 0xe00,
        },
        treasures: Block {
            start: base + 0x1c00,
            length: 0x80,
        },
        profile: Block {
            start: base + 0x1d00,
            length: 0x400,
        },
    }
}

fn has_header(bytes: &[u8]) -> bool {
    HEADERS.iter().any(|&start| {
        let header = &bytes[start..start + HEADER_LENGTH];
        header.starts_with(&HEADER_START) && header.ends_with(&HEADER_END)
    })
}

fn is_recognized(bytes: &[u8]) -> bool {
    has_header(bytes)
        && (0..2).any(|slot| {
            let block = file(slot).information;
            [block.start, block.start + block.length]
                .into_iter()
                .any(|start| block.is_valid(bytes, start))
        })
}

fn name_codec() -> text::TextCodec {
    let mut codec = ascii_name_codec(NAME_SYMBOLS, 8, 0, true, "Spirit Tracks name");
    codec.unit = text::TextUnit::U16Le;
    // A character outside the list MUST NOT be saved back as another one.
    codec.decode_invalid = text::DecodeInvalid::Replacement {
        character: char::REPLACEMENT_CHARACTER,
    };
    codec
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut runtime = recognized_runtime(rules::Check::new(
        "save_checksum",
        "the game's header or a file with a valid checksum is missing",
        is_recognized,
    ));
    runtime.verifies_checksums = true;
    let mut recovery = backed_up_recovery("Slot {slot}");
    if let Some(outcome) = &mut recovery.unrecoverable {
        // A slot has three blocks, so the others can still be shown.
        outcome.warning = Some("Part of slot {slot} is damaged. That part stays unchanged.".into());
    }
    runtime.recovery = Some(recovery);
    runtime.groups_per_slot = NonZeroUsize::new(GROUPS_PER_FILE);
    runtime.layout = Some(layout::Layout {
        groups: (0..2)
            .flat_map(|slot| -> [layout::Group; GROUPS_PER_FILE] {
                let number = slot + 1;
                let file = file(slot);
                [
                    file.information.group(format!("slot_{number}")),
                    file.treasures.group(format!("slot_{number}_treasures")),
                    file.profile.group(format!("slot_{number}_profile")),
                ]
            })
            .collect(),
    });
    // The checksums run after the limits and the name copy.
    let files = [file(0), file(1)];
    runtime.after_edit = files
        .into_iter()
        .flat_map(|file| {
            let limits = AMMUNITION_KINDS.map(|kind| capacity_limit(file.information, kind));
            limits.into_iter().chain(copied_name(file)).chain([
                refuse_blank_name(
                    file.information.start + NAME..file.information.start + NAME + NAME_BYTES,
                    &[0, b' '],
                    "save_name_blank",
                ),
                file.information.checksum_store(),
                file.treasures.checksum_store(),
                file.profile.checksum_store(),
            ])
        })
        .collect();
    let mut game = GameDefinition {
        runtime,
        ..GameDefinition::new(
            "zelda-spirit-tracks".into(),
            "The Legend of Zelda: Spirit Tracks".into(),
            "nintendo-ds".into(),
            SAVE_SIZE,
        )
    };
    game.description = "Edits the name, rupees, arrows, bombs, potions, and treasures of both \
        files in a raw 1 MiB save. Hearts, items, bags, quiver, track maps, stamps, and rabbits \
        stay unchanged. Requires a game-made template."
        .into();
    game.fields = (0..2).flat_map(slot_fields).collect();
    debug!(
        fields = game.fields.len(),
        "built Spirit Tracks save schema"
    );
    let codecs = BTreeMap::from([(NAME_CODEC.into(), name_codec())]);
    build(vec![game], codecs, false)
}

fn slot_fields(slot: usize) -> Vec<FieldDefinition> {
    let file = file(slot);
    let number = slot + 1;
    let information = file.information.start;
    let used = rules::Condition::new(move |bytes| {
        Ok(bytes[information + NAME..information + NAME + 2] != [0, 0])
    });
    let in_block = |mut field: FieldDefinition, group: String, present: rules::Condition| {
        field.behavior.group = Some(group);
        field.behavior.present_when = Some(present.clone());
        field.behavior.editable_when = Some(present);
        field
    };
    let field = |id: &str, label: &str, offset: usize, storage: Storage| {
        catalog_field(
            &format!("slot_{number}.{id}"),
            &format!("Slot {number} {label}"),
            offset,
            storage,
        )
    };
    let information_group = format!("slot_{number}");
    let name = name_text(
        field("player.name", "name", information + NAME, Storage::Ascii),
        NAME_BYTES as u8,
        8,
        NAME_CODEC,
    );
    let rupees = field(
        "player.rupees",
        "rupees",
        information + RUPEES,
        Storage::U16Le,
    )
    .max(RUPEES_MAXIMUM);
    let mut fields = vec![
        in_block(name, information_group.clone(), used.clone()),
        in_block(rupees, information_group.clone(), used.clone()),
    ];
    for kind in AMMUNITION_KINDS {
        let Ammunition {
            name,
            item_bit,
            capacities,
            ..
        } = kind;
        let owned = rules::Condition::new(move |bytes| {
            Ok(bytes[information + NAME..information + NAME + 2] != [0, 0]
                && bytes[information + ITEM_FLAGS] & (1 << item_bit) != 0)
        });
        let amount = field(
            &format!("items.{name}"),
            name,
            information + AMMUNITION,
            Storage::U32Le,
        )
        .mask(kind.amount_mask)
        .max(capacities[2])
        .description(format!(
            "At most the {name} capacity: {}, {}, or {}.",
            capacities[0], capacities[1], capacities[2]
        ));
        fields.push(in_block(amount, information_group.clone(), owned));
    }
    for (index, mask) in POTION_BITS.into_iter().enumerate() {
        let potion = field(
            &format!("items.potion_{}", index + 1),
            &format!("potion {}", index + 1),
            information + AMMUNITION,
            Storage::U32Le,
        )
        .mask(mask)
        .choices(choices(&[
            ("none", 0),
            ("red", 1),
            ("purple", 2),
            ("yellow", 3),
        ]));
        fields.push(in_block(potion, information_group.clone(), used.clone()));
    }
    for (index, treasure) in TREASURES.into_iter().enumerate() {
        let count = field(
            &format!("treasures.{}", id_part(treasure)),
            treasure,
            file.treasures.start + TREASURE_COUNTS + index * 2,
            Storage::I16Le,
        )
        .min(-1)
        .max(TREASURE_MAXIMUM)
        .description("-1 means never found.".into());
        fields.push(in_block(
            count,
            format!("slot_{number}_treasures"),
            used.clone(),
        ));
    }
    fields
}

/// Refuses an edit that holds more ammunition than the bag or quiver can.
fn capacity_limit(information: Block, kind: Ammunition) -> rules::Store {
    let word = scalar(information.start + AMMUNITION, Storage::U32Le);
    let amount = rules::Scalar {
        mask: Some(kind.amount_mask),
        ..word.clone()
    };
    let tier = rules::Scalar {
        mask: Some(kind.capacity_mask),
        ..word
    };
    rules::Store {
        when: None,
        destination: amount.clone(),
        value: rules::ReadValue::with_original(move |original, bytes| {
            let value = amount.read(bytes)?;
            // The unused fourth tier gets the largest capacity.
            let capacity = kind.capacities[usize::try_from(tier.read(bytes)?.min(2)).unwrap_or(2)];
            if value != amount.read(original)? && value > capacity {
                return Err(validation(
                    "save_ammunition_capacity",
                    "the amount is above the capacity of this file",
                ));
            }
            Ok(value)
        }),
    }
}

/// Writes a changed name to the profile block too, when that block is valid.
fn copied_name(file: File) -> impl Iterator<Item = rules::Store> {
    let name = file.information.start + NAME;
    let copy = file.profile.start + PROFILE_NAME;
    (0..NAME_BYTES).map(move |index| {
        byte_store_from_original(copy + index, None, move |original, bytes| {
            let renamed = original[name..name + NAME_BYTES] != bytes[name..name + NAME_BYTES];
            let source = if renamed && file.profile.is_valid(original, file.profile.start) {
                name
            } else {
                copy
            };
            Ok(bytes[source + index].into())
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Writes both copies of a block, computing the CRC-16 independently.
    fn seal(bytes: &mut [u8], start: usize, length: usize) {
        let mut crc: u32 = 0xffff;
        for &byte in &bytes[start..start + length - 2] {
            for bit in (0..8).rev() {
                let carry = (crc >> 15) ^ u32::from(byte >> bit & 1);
                crc = (crc << 1) & 0xffff;
                if carry != 0 {
                    crc ^= 0x1021;
                }
            }
        }
        bytes[start + length - 2..start + length].copy_from_slice(&(crc as u16).to_le_bytes());
        bytes.copy_within(start..start + length, start + length);
    }

    fn utf16(name: &str) -> Vec<u8> {
        name.encode_utf16().flat_map(u16::to_le_bytes).collect()
    }

    /// File 1 is used with a bow, bombs, and the middle tiers. File 2 is new.
    /// `edits` are (offset in the save, byte), applied before the checksums.
    fn save(edits: &[(usize, u8)]) -> Vec<u8> {
        let mut bytes = vec![0; 0x10_0000];
        for start in [0xf_4e00, 0xf_4e20] {
            bytes[start..start + 6].copy_from_slice(&[0x3f, 0x2e, 0x1d, 0x0c, 0x1a, 0]);
            bytes[start + 28..start + 32].copy_from_slice(&[0xc7, 0xd6, 0xe5, 0xf4]);
        }
        bytes[0xda2..0xdaa].copy_from_slice(&utf16("Link"));
        bytes[0x1d00 + 0x3c4..0x1d00 + 0x3cc].copy_from_slice(&utf16("Link"));
        // Quiver and bag tier 1, 7 arrows, 5 bombs, a red potion, and unknown bits.
        bytes[0xc0..0xc4].copy_from_slice(&0x1a34_1475_u32.to_le_bytes());
        bytes[0xc4] = 0x18;
        bytes[0xcc..0xce].copy_from_slice(&100_u16.to_le_bytes());
        bytes[0x1c3c..0x1c5c].fill(0xff);
        // Bytes that no field covers.
        for offset in [0x10, 0xd0, 0x1c00, 0x1c60, 0x1d00, 0x7_a710] {
            bytes[offset] = 0x5a;
        }
        for &(offset, value) in edits {
            bytes[offset] = value;
        }
        for base in [0, 0x7_a700] {
            seal(&mut bytes, base, 0xe00);
            seal(&mut bytes, base + 0x1c00, 0x80);
            seal(&mut bytes, base + 0x1d00, 0x400);
        }
        bytes
    }

    fn run(bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, 0, &test_input(bytes), edits)
    }

    fn number(value: u32) -> SaveValue {
        SaveValue::U32(value)
    }

    fn choice(name: &str) -> SaveValue {
        SaveValue::Enum(name.into())
    }

    #[test]
    fn fields_write_their_literal_offsets() {
        // Field, value, and the stored bytes at an offset.
        let cases: [(&str, SaveValue, usize, &[u8]); 10] = [
            ("slot_1.player.rupees", number(9999), 0xcc, &[0x0f, 0x27]),
            ("slot_1.player.rupees", number(0), 0xcc, &[0, 0]),
            ("slot_1.items.arrows", number(30), 0xc0, &[0xe5, 0x15]),
            ("slot_1.items.bombs", number(20), 0xc0, &[0x75, 0x50]),
            ("slot_1.items.potion_1", choice("yellow"), 0xc3, &[0x3a]),
            ("slot_1.items.potion_2", choice("purple"), 0xc3, &[0x9a]),
            ("slot_1.items.potion_1", choice("none"), 0xc3, &[0x0a]),
            (
                "slot_1.treasures.demon_fossil",
                SaveValue::I32(99),
                0x1c3c,
                &[99, 0],
            ),
            (
                "slot_1.treasures.regal_ring",
                SaveValue::I32(0),
                0x1c5a,
                &[0, 0],
            ),
            (
                "slot_1.treasures.goron_amber",
                SaveValue::I32(12),
                0x1c52,
                &[12, 0],
            ),
        ];
        for (field, value, offset, stored) in cases {
            let edits: Vec<_> = stored
                .iter()
                .enumerate()
                .map(|(index, &byte)| (offset + index, byte))
                .collect();
            let after = run(&save(&[]), &[(field, value)]).unwrap();
            assert_eq!(after, save(&edits), "{field}");
        }
    }

    #[test]
    fn a_name_reaches_both_blocks_at_every_length() {
        for name in [
            "A", "Ab", "Abc", "Abcd", "Abcde", "Abcdef", "Abcdefg", "Abcdefgh",
        ] {
            let mut stored = utf16(name);
            stored.resize(18, 0);
            let edits: Vec<_> = [0xda2, 0x1d00 + 0x3c4]
                .into_iter()
                .flat_map(|start| (start..).zip(stored.clone()))
                .collect();
            let value = SaveValue::Text(name.into());
            let after = run(&save(&[]), &[("slot_1.player.name", value)]).unwrap();
            assert_eq!(after, save(&edits), "{name}");
        }
        for (name, code) in [
            ("", "save_name_blank"),
            ("  ", "save_name_blank"),
            ("Abcdefghi", "save_name_length"),
            ("Li\u{e9}", "save_name_charset"),
        ] {
            let value = SaveValue::Text(name.into());
            assert_eq!(
                test_error_code(run(&save(&[]), &[("slot_1.player.name", value)])),
                code,
                "{name}"
            );
        }
    }

    #[test]
    fn current_values_change_nothing_and_a_new_file_has_no_fields() {
        let before = save(&[]);
        let values = test_values(schemas, 0, &before);
        // Name, rupees, 2 kinds of ammunition, 2 potions, and 16 treasures.
        assert_eq!(values.len(), 22);
        assert_eq!(values["slot_1.items.arrows"], number(7));
        assert_eq!(values["slot_1.items.bombs"], number(5));
        assert_eq!(values["slot_1.items.potion_1"], choice("red"));
        assert_eq!(values["slot_1.treasures.wood_heart"], SaveValue::I32(-1));
        let unchanged: Vec<_> = values
            .iter()
            .map(|(id, value)| (id.as_str(), value.clone()))
            .collect();
        assert_eq!(run(&before, &unchanged).unwrap(), before);
        assert_eq!(
            test_error_code(run(&before, &[("slot_2.player.rupees", number(1))])),
            "save_field_unknown"
        );
        // Without the bow and bombs there is no ammunition to edit.
        let without = test_values(schemas, 0, &save(&[(0xc4, 0)]));
        assert!(!without.contains_key("slot_1.items.arrows"));
        assert!(!without.contains_key("slot_1.items.bombs"));
    }

    #[test]
    fn rejects_values_the_game_cannot_hold() {
        for (field, value, code) in [
            ("slot_1.player.rupees", number(10000), "save_value_range"),
            (
                "slot_1.items.arrows",
                number(31),
                "save_ammunition_capacity",
            ),
            ("slot_1.items.bombs", number(21), "save_ammunition_capacity"),
            ("slot_1.items.arrows", number(51), "save_value_range"),
            ("slot_1.items.potion_1", choice("blue"), "save_value_choice"),
            (
                "slot_1.treasures.ruto_crown",
                SaveValue::I32(100),
                "save_value_range",
            ),
        ] {
            assert_eq!(
                test_error_code(run(&save(&[]), &[(field, value)])),
                code,
                "{field}"
            );
        }
        // A stored amount above the capacity does not block other edits.
        let bytes = save(&[(0xc1, 0x17), (0xc0, 0xf5)]);
        let after = run(&bytes, &[("slot_1.player.rupees", number(5))]).unwrap();
        assert_eq!(after, save(&[(0xc1, 0x17), (0xc0, 0xf5), (0xcc, 5)]));
    }

    #[test]
    fn a_damaged_copy_is_replaced_and_a_damaged_file_stays() {
        // The first copy is damaged, so the second one is read and written to both.
        let mut bytes = save(&[]);
        bytes[0xcc] = 1;
        assert_eq!(
            test_values(schemas, 0, &bytes)["slot_1.player.rupees"],
            number(100)
        );
        let after = run(&bytes, &[("slot_1.player.rupees", number(8))]).unwrap();
        assert_eq!(after, save(&[(0xcc, 8)]));
        // A damaged profile block is left alone by a new name.
        let mut bytes = save(&[]);
        bytes[0x1d00] ^= 1;
        bytes[0x2100] ^= 1;
        let value = SaveValue::Text("Zed".into());
        let after = run(&bytes, &[("slot_1.player.name", value)]).unwrap();
        assert_eq!(after[0x1d00..0x2500], bytes[0x1d00..0x2500]);
        // A file with two damaged copies stays as it is when the other one changes.
        let mut bytes = save(&[(0x7_a700 + 0xda2, b'Q')]);
        bytes[0] ^= 1;
        bytes[0xe00] ^= 1;
        let after = run(&bytes, &[("slot_2.player.rupees", number(3))]).unwrap();
        assert_eq!(after[..0x1c00], bytes[..0x1c00]);
        assert_eq!(
            test_values(schemas, 0, &after)["slot_2.player.rupees"],
            number(3)
        );
    }

    #[test]
    fn a_damaged_block_keeps_the_rest_of_its_slot() {
        let mut bytes = save(&[]);
        for copy in [0x1c00, 0x1c80] {
            bytes[copy + 0x10] ^= 1;
        }
        let (handler, identity) = test_handler(schemas, 0);
        let document = handler.parse(&test_input(&bytes), &identity).unwrap();
        assert_eq!(
            document.warnings,
            ["Part of slot 1 is damaged. That part stays unchanged."]
        );
        let shows = |prefix: &str| {
            document
                .fields
                .iter()
                .any(|field| field.id.starts_with(prefix))
        };
        assert!(!shows("slot_1.treasures."));
        assert!(shows("slot_1.player."));
    }

    #[test]
    fn a_damaged_copy_warning_names_its_slot() {
        let mut bytes = save(&[(0x7_a700 + 0xda2, b'Q')]);
        // One information copy of file 2 and one treasure copy of file 1.
        bytes[0x7_a700 + 0xcc] ^= 1;
        bytes[0x1c00 + 0x10] ^= 1;
        let (handler, identity) = test_handler(schemas, 0);
        let document = handler.parse(&test_input(&bytes), &identity).unwrap();
        assert_eq!(
            document.warnings,
            [
                "Slot 1 has a damaged copy. The other copy is used.",
                "Slot 2 has a damaged copy. The other copy is used.",
            ]
        );
        for field in &document.fields {
            let file = u8::from(field.id.starts_with("slot_2."));
            assert_eq!(field.section_id, file, "{}", field.id);
        }
        // With no readable block in file 1, file 2 is the active one.
        for (offset, length) in [(0, 0xe00), (0x1c00, 0x80), (0x1d00, 0x400)] {
            bytes[offset] ^= 1;
            bytes[offset + length] ^= 1;
        }
        let document = handler.parse(&test_input(&bytes), &identity).unwrap();
        assert_eq!(document.active_slot, 1);
    }

    #[test]
    fn rejects_other_saves() {
        let valid = save(&[]);
        let mut without_header = valid.clone();
        without_header[0xf_4e00] = 0;
        without_header[0xf_4e20] = 0;
        let mut without_checksums = valid.clone();
        for offset in [0, 0xe00, 0x7_a700, 0x7_b500] {
            without_checksums[offset] ^= 1;
        }
        for bytes in [
            without_header,
            without_checksums,
            vec![0; 0x10_0000],
            vec![0xff; 0x10_0000],
            vec![0xa5; 0x10_0000],
        ] {
            assert_eq!(
                test_error_code(run(&bytes, &[("slot_1.player.rupees", number(1))])),
                "save_checksum"
            );
        }
        for size in [0, 0x4_0000, 0x10_0001] {
            let mut bytes = valid.clone();
            bytes.resize(size, 0);
            assert!(run(&bytes, &[("slot_1.player.rupees", number(1))]).is_err());
        }
    }
}
