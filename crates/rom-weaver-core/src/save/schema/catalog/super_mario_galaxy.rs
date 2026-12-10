use super::checked_file::{Sum, runtime};
use super::*;

// Layout, fields, and checksum follow these MIT-licensed sources at Game Tools Collection revision ea24938c403e5e6b54a14d701b791f654080faa5:
// https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/super-mario-galaxy/saveEditor
// https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/super-mario-galaxy-2/saveEditor
// Only the decrypted `GameData.bin` is read; the console-encrypted `data.bin` is not.
// Upstream finds each section by walking a block table.
// Every retail file has the same table.
// This port requires the upstream table and section order, and reads fixed offsets.
// Power Stars, scores, race times, and flags are not exposed.
const TABLE_OFFSET: usize = 0x10;
const TABLE_ENTRY: usize = 0x10;
const NAME_LENGTH: usize = 12;
/// Offset of the "occupied" byte inside the config block's `CONF` section.
const CONF_USED: usize = 0xc;

struct Galaxy {
    id: &'static str,
    name: &'static str,
    size: usize,
    slots: usize,
    first_block: usize,
    slot_stride: usize,
    /// Block name prefix and offset from the slot start for each character block.
    characters: &'static [(&'static str, usize)],
    config_offset: usize,
    /// Section name and length, in block order.
    sections: &'static [(&'static str, usize)],
    /// Sections whose length differs in some regional builds.
    alternate_sizes: &'static [(&'static str, usize)],
    fields: fn(&Galaxy, &Block) -> Vec<FieldDefinition>,
    stashed: bool,
}

struct Block {
    slot: usize,
    character: &'static str,
    start: usize,
    galaxy_sections: Vec<(&'static str, usize)>,
}

impl Block {
    fn section(&self, name: &str) -> usize {
        self.galaxy_sections
            .iter()
            .find(|(section, _)| *section == name)
            .map(|(_, start)| *start)
            .expect("the block has this section")
    }
}

fn section_starts(block: usize, sections: &[(&'static str, usize)]) -> Vec<(&'static str, usize)> {
    let mut start = block + 4;
    sections
        .iter()
        .map(|(name, length)| {
            let entry = (*name, start);
            start += length;
            entry
        })
        .collect()
}

impl Galaxy {
    fn config_block(&self, slot: usize) -> usize {
        self.first_block + slot * self.slot_stride + self.config_offset
    }

    fn sysconf_block(&self) -> usize {
        self.first_block + self.slots * self.slot_stride
    }

    /// Block names and offsets in the order the table lists them.
    fn table(&self) -> Vec<(String, usize)> {
        let mut table = Vec::new();
        for slot in 0..self.slots {
            let base = self.first_block + slot * self.slot_stride;
            for (prefix, offset) in self.characters {
                table.push((format!("{prefix}{}", slot + 1), base + offset));
            }
            table.push((format!("config{}", slot + 1), self.config_block(slot)));
        }
        table.push(("sysconf".into(), self.sysconf_block()));
        table
    }

    fn blocks(&self) -> Vec<Block> {
        let mut blocks = Vec::new();
        for slot in 0..self.slots {
            let base = self.first_block + slot * self.slot_stride;
            for (prefix, offset) in self.characters {
                blocks.push(Block {
                    slot,
                    character: prefix,
                    start: base + offset,
                    galaxy_sections: section_starts(base + offset, self.sections),
                });
            }
        }
        blocks
    }

    /// Whether the block table and every read section header match the upstream layout.
    fn has_layout(&self, bytes: &[u8]) -> bool {
        let table = self.table();
        let table_ok = table.iter().enumerate().all(|(index, (name, offset))| {
            let entry = TABLE_OFFSET + index * TABLE_ENTRY;
            let mut expected = [0u8; NAME_LENGTH];
            expected[..name.len()].copy_from_slice(name.as_bytes());
            bytes[entry..entry + NAME_LENGTH] == expected
                && bytes[entry + NAME_LENGTH..entry + TABLE_ENTRY] == (*offset as u32).to_be_bytes()
        });
        let sections_ok = self.blocks().iter().all(|block| {
            bytes[block.start + 1] == self.sections.len() as u8 && self.walks_sections(bytes, block)
        });
        let config_ok =
            (0..self.slots).all(|slot| bytes[self.config_block(slot) + 4..][..4] == *b"CONF");
        table_ok && sections_ok && config_ok
    }

    /// Follows the block's real section sizes.
    /// A section listed in `alternate_sizes` may also have that length.
    /// Sections after it start later, and no field here reads them.
    fn walks_sections(&self, bytes: &[u8], block: &Block) -> bool {
        let mut start = block.start + 4;
        for (name, length) in self.sections {
            let alternate = self
                .alternate_sizes
                .iter()
                .find(|(section, _)| section == name)
                .map(|(_, size)| *size);
            let stored = &bytes[start + 8..start + 12];
            let known = [Some(*length), alternate]
                .into_iter()
                .flatten()
                .find(|size| stored == (*size as u32).to_be_bytes());
            let Some(size) = known else { return false };
            if bytes[start..start + 4] != *name.as_bytes() {
                return false;
            }
            start += size;
        }
        true
    }

    fn occupied(&self, slot: usize) -> rules::Condition {
        let used = self.config_block(slot) + 4 + CONF_USED;
        rules::Condition::new(move |bytes| Ok(bytes[used] != 0))
    }

    fn definition(&'static self) -> GameDefinition {
        let mut fields = Vec::new();
        for block in self.blocks() {
            let present = self.occupied(block.slot);
            fields.extend((self.fields)(self, &block).into_iter().map(|mut field| {
                field.behavior.present_when = Some(present.clone());
                field
            }));
        }
        if self.stashed {
            let sysconf = self.sysconf_block() + 4;
            fields.push(
                catalog_field(
                    "stashed_star_bits",
                    "Stashed Star Bits",
                    sysconf + 0x39,
                    Storage::U16Be,
                )
                .max(9999),
            );
            fields.push(
                catalog_field(
                    "highest_stashed_star_bits",
                    "Highest amount stashed",
                    sysconf + 0x3b,
                    Storage::U16Be,
                )
                .max(9999),
            );
        }
        GameDefinition {
            fields,
            description: "Edits the Star Bits, deaths, and Hungry Luma counts of each used slot in a decrypted GameData.bin and repairs its checksum. Power Stars, scores, and flags are unsupported.".into(),
            runtime: runtime(
                self.id,
                self.name,
                move |bytes| self.has_layout(bytes),
                vec![Sum::new(0, Storage::U32Be, file_checksum)],
            ),
            ..GameDefinition::new(self.id.into(), self.name.into(), "wii".into(), self.size)
        }
    }
}

/// The checksum stored in the first word covers everything after it.
fn file_checksum(bytes: &[u8]) -> i64 {
    checksum(&bytes[4..])
}

/// Sum of the big-endian words and of their complements, as upstream stores them.
fn checksum(bytes: &[u8]) -> i64 {
    let (mut sum, mut complement) = (0u32, 0u32);
    for word in bytes.chunks_exact(2) {
        let value = u32::from(u16::from_be_bytes([word[0], word[1]]));
        sum = sum.wrapping_add(value);
        complement = complement.wrapping_add(!value);
    }
    i64::from((sum << 16) | (complement & 0xffff))
}

fn galaxy_fields(_: &Galaxy, block: &Block) -> Vec<FieldDefinition> {
    let prefix = format!("slot{}.{}", block.slot + 1, block.character);
    let label = format!("Slot {}, {}", block.slot + 1, block.character);
    let field = |id: &str, name: &str, offset: usize, max: i64| {
        catalog_field(
            &format!("{prefix}.{id}"),
            &format!("{label}: {name}"),
            offset,
            Storage::U16Be,
        )
        .max(max)
    };
    let play = block.section("PLAY");
    let lumas = block.section("PCE1");
    let mut fields = vec![
        field("star_bits", "Star Bits", play + 0xf, 9999),
        field("deaths", "Death Count", block.section("VLE1") + 0x52, 9999),
    ];
    for (id, name, offset, max) in [
        ("lumas.sweet_sweet", "Sweet Sweet Galaxy Lumas", 0x1c, 400),
        ("lumas.sling_pod", "Sling Pod Galaxy Lumas", 0x1e, 400),
        ("lumas.drip_drop", "Drip Drop Galaxy Lumas", 0x20, 600),
        ("lumas.bigmouth", "Bigmouth Galaxy Lumas", 0x28, 800),
        ("lumas.sand_spiral", "Sand Spiral Galaxy Lumas", 0x26, 1000),
        (
            "lumas.boos_boneyard",
            "Boo's Boneyard Galaxy Lumas",
            0x22,
            1200,
        ),
        ("lumas.snow_cap", "Snow Cap Galaxy Lumas", 0x24, 1600),
    ] {
        fields.push(field(id, name, lumas + offset, max));
    }
    fields
}

fn galaxy_2_fields(_: &Galaxy, block: &Block) -> Vec<FieldDefinition> {
    let prefix = format!("slot{}", block.slot + 1);
    let label = format!("Slot {}", block.slot + 1);
    let field = |id: &str, name: &str, offset: usize, max: i64| {
        catalog_field(
            &format!("{prefix}.{id}"),
            &format!("{label}: {name}"),
            offset,
            Storage::U16Be,
        )
        .max(max)
    };
    let play = block.section("PLAY");
    vec![
        field("star_bits", "Star Bits", play + 0x25, 9999),
        field("coins", "Coins", play + 0x27, 9999),
        field("deaths", "Death Count", block.section("VLE1") + 0x6e, 9999),
        field(
            "hungry_lumas",
            "Hungry Lumas",
            block.section("STF1") + 0xc,
            300,
        ),
    ]
}

static GALAXY: Galaxy = Galaxy {
    id: "super-mario-galaxy",
    name: "Super Mario Galaxy",
    size: 0xbe00,
    slots: 6,
    first_block: 0x140,
    slot_stride: 0x1f60,
    characters: &[("mario", 0), ("luigi", 0xf80)],
    config_offset: 0x1f00,
    sections: &[
        ("PLAY", 0x13),
        ("FLG1", 0x7e),
        ("PCE1", 0x2c),
        ("SPN1", 0x28f),
        ("VLE1", 0x6c),
        ("GALA", 0x36a),
    ],
    // The Korean release stores a 0x70-byte VLE1; every field here sits before the sections that shift.
    alternate_sizes: &[("VLE1", 0x70)],
    fields: galaxy_fields,
    stashed: false,
};

static GALAXY_2: Galaxy = Galaxy {
    id: "super-mario-galaxy-2",
    name: "Super Mario Galaxy 2",
    size: 0x30a0,
    slots: 3,
    first_block: 0x80,
    slot_stride: 0xfe0,
    characters: &[("user", 0)],
    config_offset: 0xf80,
    sections: &[
        ("PLAY", 0x2c),
        ("FLG1", 0x82),
        ("STF1", 0x8c),
        ("VLE1", 0x9c),
        ("GALA", 0x739),
        ("SSWM", 0x15),
    ],
    alternate_sizes: &[],
    fields: galaxy_2_fields,
    stashed: true,
};

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(
        vec![GALAXY.definition(), GALAXY_2.definition()],
        BTreeMap::new(),
        false,
    )
}

#[cfg(test)]
mod tests {
    use super::super::checked_file::test_support::assert_contract;
    use super::*;

    fn save(galaxy: &Galaxy) -> Vec<u8> {
        let mut bytes = vec![0u8; galaxy.size];
        for (index, (name, offset)) in galaxy.table().iter().enumerate() {
            let entry = TABLE_OFFSET + index * TABLE_ENTRY;
            bytes[entry..entry + name.len()].copy_from_slice(name.as_bytes());
            bytes[entry + NAME_LENGTH..entry + TABLE_ENTRY]
                .copy_from_slice(&(*offset as u32).to_be_bytes());
        }
        for block in galaxy.blocks() {
            bytes[block.start + 1] = galaxy.sections.len() as u8;
            for ((name, start), (_, length)) in block.galaxy_sections.iter().zip(galaxy.sections) {
                bytes[*start..*start + 4].copy_from_slice(name.as_bytes());
                bytes[start + 8..start + 12].copy_from_slice(&(*length as u32).to_be_bytes());
            }
        }
        for slot in 0..galaxy.slots {
            let config = galaxy.config_block(slot) + 4;
            bytes[config..config + 4].copy_from_slice(b"CONF");
            bytes[config + CONF_USED] = (slot == 0) as u8;
        }
        let sum = checksum(&bytes[4..]) as u32;
        bytes[..4].copy_from_slice(&sum.to_be_bytes());
        bytes
    }

    #[test]
    fn super_mario_galaxy_contract_holds() {
        let bytes = save(&GALAXY);
        let play = GALAXY.blocks()[1].section("PLAY") + 0xf;
        assert_contract(
            || build(vec![GALAXY.definition()], BTreeMap::new(), false),
            &bytes,
            &[(0, 4)],
            &[
                (
                    "slot1.luigi.star_bits",
                    SaveValue::U32(9999),
                    play..play + 2,
                ),
                (
                    "slot1.mario.lumas.snow_cap",
                    SaveValue::U32(1600),
                    GALAXY.blocks()[0].section("PCE1") + 0x24
                        ..GALAXY.blocks()[0].section("PCE1") + 0x26,
                ),
            ],
        );
    }

    #[test]
    fn super_mario_galaxy_2_contract_holds() {
        let bytes = save(&GALAXY_2);
        let sysconf = GALAXY_2.sysconf_block() + 4 + 0x39;
        assert_contract(
            || build(vec![GALAXY_2.definition()], BTreeMap::new(), false),
            &bytes,
            &[(0, 4)],
            &[
                (
                    "slot1.hungry_lumas",
                    SaveValue::U32(300),
                    GALAXY_2.blocks()[0].section("STF1") + 0xc
                        ..GALAXY_2.blocks()[0].section("STF1") + 0xe,
                ),
                (
                    "stashed_star_bits",
                    SaveValue::U32(9999),
                    sysconf..sysconf + 2,
                ),
            ],
        );
    }

    #[test]
    fn checksum_matches_a_hand_computed_value() {
        // words 0x0001 and 0x0002: sum 3; complements 0xfffffffe + 0xfffffffd, low half 0xfffb
        assert_eq!(checksum(&[0, 1, 0, 2]), 0x0003_fffb);
        // The stored word itself is outside the range.
        assert_eq!(file_checksum(&[9, 9, 9, 9, 0, 1, 0, 2]), 0x0003_fffb);
        // A trailing odd byte is not part of a word.
        assert_eq!(file_checksum(&[9, 9, 9, 9, 0, 1, 0, 2, 0x77]), 0x0003_fffb);
    }

    #[test]
    fn the_korean_longer_death_section_is_recognized() {
        let mut bytes = save(&GALAXY);
        let vle1 = GALAXY.blocks()[0].section("VLE1");
        let gala = GALAXY.blocks()[0].section("GALA");
        let header = bytes[gala..gala + 12].to_vec();
        bytes[gala..gala + 12].fill(0);
        bytes[vle1 + 0x70..vle1 + 0x70 + 12].copy_from_slice(&header);
        bytes[vle1 + 8..vle1 + 12].copy_from_slice(&0x70u32.to_be_bytes());
        assert!(GALAXY.has_layout(&bytes));
        bytes[vle1 + 8..vle1 + 12].copy_from_slice(&0x71u32.to_be_bytes());
        assert!(!GALAXY.has_layout(&bytes));
    }

    #[test]
    fn a_moved_section_table_is_not_recognized() {
        let mut bytes = save(&GALAXY);
        bytes[TABLE_OFFSET + NAME_LENGTH + 3] ^= 4;
        let sum = checksum(&bytes[4..]) as u32;
        bytes[..4].copy_from_slice(&sum.to_be_bytes());
        assert!(!GALAXY.has_layout(&bytes));
    }
}
