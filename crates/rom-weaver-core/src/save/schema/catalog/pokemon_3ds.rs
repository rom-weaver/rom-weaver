//! Pokémon X/Y and Omega Ruby/Alpha Sapphire trainer values.
//!
//! The decrypted `main` file holds blocks at 0x200 boundaries and a table in its last 0x200 bytes.
//! The table has one length, ID, and CRC-16 per block.
//! Block lengths, offsets, and limits are facts from PKHeX (GPL-3.0) at revision 3937423; no code
//! is copied: https://github.com/kwsch/PKHeX/tree/3937423/PKHeX.Core/Saves

use super::*;
use crate::save::schema::crc16_ccitt;

const TABLE_SIZE: usize = 0x200;
const BLOCK_ALIGNMENT: usize = 0x200;
// Offsets inside the table.
const MAGIC_OFFSET: usize = 0x10;
// "BEEF" as a little-endian word.
const MAGIC: &[u8] = b"FEEB";
const ENTRIES_OFFSET: usize = 0x14;
const ENTRY_SIZE: usize = 8;
const CRC_IN_ENTRY: usize = 6;

const MISC_BLOCK: usize = 11;
const MONEY_OFFSET: usize = 0x8;
const RECORD_BLOCK: usize = 44;

const MAX_MONEY: i64 = 9_999_999;
const MAX_BATTLE_POINTS: i64 = 9_999;
const MAX_POKE_MILES: i64 = 9_999_999;

#[rustfmt::skip]
const XY_BLOCKS: &[usize] = &[
    0x2c8, 0xb88, 0x2c, 0x38, 0x150, 0x4, 0x8, 0x1c0, 0xbe, 0x24, 0x2100, 0x140, 0x440, 0x574,
    0x4e28, 0x4e28, 0x4e28, 0x170, 0x61c, 0x504, 0x6a0, 0x644, 0x104, 0x4, 0x420, 0x64, 0x3f0,
    0x70c, 0x180, 0x4, 0xc, 0x48, 0x54, 0x644, 0x5c8, 0x2f8, 0x1b40, 0x1f4, 0x1f0, 0x216, 0x390,
    0x1a90, 0x308, 0x618, 0x25c, 0x834, 0x318, 0x7d0, 0xc48, 0x78, 0x200, 0xc84, 0x628, 0x34ad0,
    0xe058,
];
#[rustfmt::skip]
const ORAS_BLOCKS: &[usize] = &[
    0x2c8, 0xb90, 0x2c, 0x38, 0x150, 0x4, 0x8, 0x1c0, 0xbe, 0x24, 0x2100, 0x130, 0x440, 0x574,
    0x4e28, 0x4e28, 0x4e28, 0x170, 0x61c, 0x504, 0x11cc, 0x644, 0x104, 0x4, 0x420, 0x64, 0x3f0,
    0x70c, 0x180, 0x4, 0xc, 0x48, 0x54, 0x644, 0x5c8, 0x2f8, 0x1b40, 0x1f4, 0x3e0, 0x216, 0x640,
    0x1a90, 0x400, 0x618, 0x25c, 0x834, 0x318, 0x7d0, 0xc48, 0x78, 0x200, 0xc84, 0x628, 0x400,
    0x7ad0, 0x78b0, 0x34ad0, 0xe058,
];

#[derive(Clone, Copy)]
struct Layout {
    blocks: &'static [usize],
}

const XY: Layout = Layout { blocks: XY_BLOCKS };
const ORAS: Layout = Layout {
    blocks: ORAS_BLOCKS,
};

impl Layout {
    /// The start of `block`; the block count gives the start of the table.
    fn offset(self, block: usize) -> usize {
        self.blocks[..block]
            .iter()
            .map(|length| length.next_multiple_of(BLOCK_ALIGNMENT))
            .sum()
    }

    fn table(self) -> usize {
        self.offset(self.blocks.len())
    }

    fn size(self) -> usize {
        self.table() + TABLE_SIZE
    }

    fn entry(self, block: usize) -> usize {
        self.table() + ENTRIES_OFFSET + block * ENTRY_SIZE
    }

    fn block_crc(self, bytes: &[u8], block: usize) -> u16 {
        let start = self.offset(block);
        let data = &bytes[start..start + self.blocks[block]];
        crc16_ccitt(0xffff, data.iter().copied())
    }

    /// Whether the table names every block of this layout and each CRC holds.
    fn holds(self, bytes: &[u8]) -> bool {
        let magic = self.table() + MAGIC_OFFSET;
        &bytes[magic..magic + MAGIC.len()] == MAGIC
            && (0..self.blocks.len()).all(|block| {
                let entry = &bytes[self.entry(block)..self.entry(block) + ENTRY_SIZE];
                entry[..4] == (self.blocks[block] as u32).to_le_bytes()
                    && entry[4..6] == (block as u16).to_le_bytes()
                    && entry[CRC_IN_ENTRY..] == self.block_crc(bytes, block).to_le_bytes()
            })
    }

    /// Rewrites the table CRC of `block` after an edit.
    fn crc_store(self, block: usize) -> rules::Store {
        rules::Store {
            when: None,
            destination: scalar(self.entry(block) + CRC_IN_ENTRY, Storage::U16Le),
            value: rules::ReadValue::new(move |bytes| Ok(self.block_crc(bytes, block).into())),
        }
    }
}

/// The trainer values of one pair of games.
struct Title {
    id: &'static str,
    name: &'static str,
    layout: Layout,
    /// Battle Points offset in the misc block.
    battle_points: usize,
}

const TITLES: [Title; 2] = [
    Title {
        id: "pokemon-x-y",
        name: "Pokémon X and Y",
        layout: XY,
        battle_points: 0x3c,
    },
    Title {
        id: "pokemon-omega-ruby-alpha-sapphire",
        name: "Pokémon Omega Ruby and Alpha Sapphire",
        layout: ORAS,
        battle_points: 0x30,
    },
];

fn trainer_field(id: &str, label: &str, offset: usize, storage: Storage) -> FieldDefinition {
    catalog_field(&format!("trainer.{id}"), label, offset, storage).min(0)
}

/// A second copy that follows `source` only when an edit changes it.
fn follow(
    source: rules::Scalar,
    copy: rules::Scalar,
    update: impl Fn(&[u8], i64) -> Result<i64> + Send + Sync + 'static,
) -> rules::Store {
    rules::Store {
        when: None,
        destination: copy.clone(),
        value: rules::ReadValue::with_original(move |original, bytes| {
            let value = source.read(bytes)?;
            if value == source.read(original)? {
                copy.read(bytes)
            } else {
                update(bytes, value)
            }
        }),
    }
}

impl Title {
    fn game(&self) -> GameDefinition {
        let layout = self.layout;
        let misc = layout.offset(MISC_BLOCK);
        // Records 63 and 64 hold the current Poké Miles and the total obtained.
        let poke_miles = layout.offset(RECORD_BLOCK) + 63 * 4;
        let poke_miles_total = scalar(poke_miles + 4, Storage::U32Le);
        let stored_total = poke_miles_total.clone();
        let copy = follow(
            scalar(poke_miles, Storage::U32Le),
            poke_miles_total,
            move |bytes, value| Ok(value.max(stored_total.read(bytes)?)),
        );
        let fields = vec![
            trainer_field("money", "Money", misc + MONEY_OFFSET, Storage::U32Le).max(MAX_MONEY),
            trainer_field(
                "battle_points",
                "Battle Points",
                misc + self.battle_points,
                Storage::U16Le,
            )
            .max(MAX_BATTLE_POINTS),
            trainer_field("poke_miles", "Poké Miles", poke_miles, Storage::U32Le)
                .max(MAX_POKE_MILES),
        ];
        let mut runtime = recognized_runtime(rules::Check {
            when: None,
            assert: rules::Condition::new(move |bytes| Ok(layout.holds(bytes))),
            code: "pokemon_3ds_checksum".into(),
            message: format!("the {} save has no valid block table", self.name),
            section_id: None,
            warning: None,
        });
        runtime.after_edit = vec![
            copy,
            layout.crc_store(MISC_BLOCK),
            layout.crc_store(RECORD_BLOCK),
        ];
        runtime.verifies_checksums = true;
        GameDefinition {
            fields,
            description: format!(
                "Edits money, Battle Points, and Poké Miles in a decrypted {} `main` save. \
                 Checks every block CRC-16, then repairs the edited ones. Boxes, the party, \
                 the Pokédex, and items are not exposed.",
                self.name,
            ),
            runtime,
            ..GameDefinition::new(
                self.id.into(),
                self.name.into(),
                "nintendo-3ds".into(),
                layout.size(),
            )
        }
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(
        TITLES.iter().map(Title::game).collect(),
        BTreeMap::new(),
        false,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    // Title, size, money, Battle Points, Poké Miles, and linked total.
    // Then the CRC entries an edit of money and of Poké Miles rewrite.
    struct Expected {
        size: usize,
        money: usize,
        battle_points: usize,
        poke_miles: usize,
        total: usize,
        misc_crc: usize,
        record_crc: usize,
        misc_crc_of_money: u16,
    }

    const EXPECTED: [Expected; 2] = [
        Expected {
            size: 0x65600,
            money: 0x4208,
            battle_points: 0x423c,
            poke_miles: 0x1e4fc,
            total: 0x1e500,
            misc_crc: 0x65400 + 0x14 + 11 * 8 + 6,
            record_crc: 0x65400 + 0x14 + 44 * 8 + 6,
            misc_crc_of_money: 0x2ef2,
        },
        Expected {
            size: 0x76000,
            money: 0x4208,
            battle_points: 0x4230,
            poke_miles: 0x1f4fc,
            total: 0x1f500,
            misc_crc: 0x75e00 + 0x14 + 11 * 8 + 6,
            record_crc: 0x75e00 + 0x14 + 44 * 8 + 6,
            misc_crc_of_money: 0x78e5,
        },
    ];

    fn repair(bytes: &mut [u8], layout: Layout) {
        for block in 0..layout.blocks.len() {
            let crc = layout.block_crc(bytes, block).to_le_bytes();
            let at = layout.entry(block) + 6;
            bytes[at..at + 2].copy_from_slice(&crc);
        }
    }

    fn save(index: usize) -> Vec<u8> {
        let layout = TITLES[index].layout;
        let mut bytes = vec![0; layout.size()];
        bytes[layout.table() + 0x10..layout.table() + 0x14].copy_from_slice(b"FEEB");
        for (block, length) in layout.blocks.iter().enumerate() {
            let at = layout.entry(block);
            bytes[at..at + 4].copy_from_slice(&(*length as u32).to_le_bytes());
            bytes[at + 4..at + 6].copy_from_slice(&(block as u16).to_le_bytes());
        }
        // Unknown bytes that every edit keeps.
        bytes[1] = 0x5a;
        repair(&mut bytes, layout);
        bytes
    }

    fn apply(index: usize, bytes: &[u8], edits: &[(&str, u32)]) -> Result<Vec<u8>> {
        let edits: Vec<_> = edits
            .iter()
            .map(|(field, value)| (*field, SaveValue::U32(*value)))
            .collect();
        test_run(schemas, index, &test_input(bytes), &edits)
    }

    fn word(bytes: &[u8], offset: usize) -> u32 {
        u32::from_le_bytes(bytes[offset..offset + 4].try_into().unwrap())
    }

    fn allowed(offset: usize, ranges: &[(usize, usize)]) -> bool {
        ranges
            .iter()
            .any(|(start, length)| (*start..*start + *length).contains(&offset))
    }

    #[test]
    fn edits_write_at_literal_offsets_and_repair_only_their_blocks() {
        for (index, expected) in EXPECTED.iter().enumerate() {
            let before = save(index);
            assert_eq!(before.len(), expected.size);

            let after = apply(index, &before, &[("trainer.money", 1_234_567)]).unwrap();
            assert_eq!(word(&after, expected.money), 1_234_567);
            assert_eq!(
                after[expected.misc_crc..expected.misc_crc + 2],
                expected.misc_crc_of_money.to_le_bytes()
            );
            let ranges = [(expected.money, 4), (expected.misc_crc, 2)];
            for offset in changed_offsets(&before, &after) {
                assert!(allowed(offset, &ranges), "{index}: {offset:#x}");
            }

            let after = apply(index, &before, &[("trainer.battle_points", 9_999)]).unwrap();
            assert_eq!(word(&after, expected.battle_points), 9_999);
            let ranges = [(expected.battle_points, 2), (expected.misc_crc, 2)];
            for offset in changed_offsets(&before, &after) {
                assert!(allowed(offset, &ranges), "{index}: {offset:#x}");
            }

            let after = apply(index, &before, &[("trainer.poke_miles", 9_999_999)]).unwrap();
            assert_eq!(word(&after, expected.poke_miles), 9_999_999);
            assert_eq!(word(&after, expected.total), 9_999_999);
            // The misc CRC is rewritten with the value it already holds.
            let ranges = [(expected.poke_miles, 8), (expected.record_crc, 2)];
            for offset in changed_offsets(&before, &after) {
                assert!(allowed(offset, &ranges), "{index}: {offset:#x}");
            }
            assert!(TITLES[index].layout.holds(&after));
        }
    }

    #[test]
    fn shows_the_stored_values() {
        for (index, expected) in EXPECTED.iter().enumerate() {
            let layout = TITLES[index].layout;
            let mut bytes = save(index);
            for (offset, value) in [
                (expected.money, 1),
                (expected.battle_points, 2),
                (expected.poke_miles, 3),
            ] {
                bytes[offset] = value;
            }
            repair(&mut bytes, layout);
            let values = test_values(schemas, index, &bytes);
            assert_eq!(values["trainer.money"], SaveValue::U32(1));
            assert_eq!(values["trainer.battle_points"], SaveValue::U32(2));
            assert_eq!(values["trainer.poke_miles"], SaveValue::U32(3));
        }
    }

    #[test]
    fn keeps_a_save_byte_identical_without_a_change() {
        for index in 0..EXPECTED.len() {
            let before = save(index);
            assert_eq!(apply(index, &before, &[]).unwrap(), before);
            for field in ["trainer.money", "trainer.poke_miles"] {
                assert_eq!(apply(index, &before, &[(field, 0)]).unwrap(), before);
            }
        }
    }

    #[test]
    fn refuses_values_above_the_limits() {
        for index in 0..EXPECTED.len() {
            for (field, value) in [
                ("trainer.money", 10_000_000),
                ("trainer.battle_points", 10_000),
                ("trainer.poke_miles", 10_000_000),
            ] {
                let result = apply(index, &save(index), &[(field, value)]);
                assert_eq!(test_error_code(result), "save_value_range", "{field}");
            }
        }
    }

    #[test]
    fn keeps_the_lifetime_total_of_poke_miles() {
        for (index, expected) in EXPECTED.iter().enumerate() {
            let mut bytes = save(index);
            bytes[expected.total] = 200;
            repair(&mut bytes, TITLES[index].layout);
            for (current, total) in [(50, 200), (500, 500)] {
                let after = apply(index, &bytes, &[("trainer.poke_miles", current)]).unwrap();
                assert_eq!(word(&after, expected.total), total);
            }
        }
    }

    #[test]
    fn recognizes_only_an_intact_save() {
        for (index, title) in TITLES.iter().enumerate() {
            let (handler, _) = test_handler(schemas, index);
            let recognized = |bytes: &[u8]| {
                matches!(
                    handler.recognize(&test_input(bytes)).outcome,
                    SaveRecognitionOutcome::Recognized { .. }
                )
            };
            let layout = title.layout;
            let valid = save(index);
            assert!(recognized(&valid));
            for fill in [0x00, 0xff, 0xa5] {
                assert!(!recognized(&vec![fill; layout.size()]), "{fill:#x}");
            }
            // Block data, the table magic, and an entry's length, ID, and CRC.
            let table = layout.table();
            for offset in [1, table + 0x10, table + 0x14, table + 0x18, table + 0x1a] {
                let mut bad = valid.clone();
                bad[offset] ^= 1;
                assert!(!recognized(&bad), "{index}: {offset:#x}");
            }
            for other in (0..EXPECTED.len()).filter(|other| *other != index) {
                assert!(!recognized(&save(other)), "{index} took {other}");
            }
        }
    }
}
