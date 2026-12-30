//! Landstalker: The Treasures of King Nole (Sega Genesis).
//!
//! Battery RAM holds a magic word and four slots. A slot ends with the byte sum of the rest.
//! An erased slot is all zero.
//!
//! Layout, checksum, and item rules, facts only:
//! <https://github.com/lordmir/landstalker_disasm/tree/2193834022afcdf646c4c4083c4b33aa20ced31a>
//! (`savegame.asm`, `sram.inc`, `ram.inc`, `items.inc`, `scriptfuncs_items.asm`,
//! `playerstats.asm`, `inventorymenu.asm`). A second disassembly has the same slot checksum:
//! <https://github.com/LandstalkerCentral/LSUSDISASM/tree/09099fe72a1de8012518d0891bcf3893dc196b88>.

use super::super::rules::{Check, Condition, ReadValue};
use super::genesis_sram::{Lane, sram_layout};
use super::*;

const MAGIC: &[u8] = b"KAN&MAKIKO";
const MAGIC_OFFSET: usize = 8;
const FIRST_SLOT: usize = 0x18;
const SLOT_SIZE: usize = 0x400;
const SLOTS: usize = 4;
const LOGICAL_SIZE: usize = FIRST_SLOT + SLOTS * SLOT_SIZE;
/// Gens writes only the address range that the cartridge header names.
const GENS_SIZE: usize = 2 * LOGICAL_SIZE;

// Offsets inside a slot.
const INVENTORY: usize = 0x20;
const GOLD: usize = 0xa5;
/// Health is 8.8 fixed point. [`shown_hearts`] gives the number the game shows.
const CURRENT_HEALTH: usize = 0xa9;
const MAX_HEALTH: usize = 0xad;
/// Item numbers of the worn sword, armor, boots, and ring.
const EQUIPPED: std::ops::Range<usize> = 0x115..0x119;
const CHECKSUM: usize = SLOT_SIZE - 1;

const GOLD_MAXIMUM: i64 = 0xffff;
const HEARTS_MAXIMUM: i64 = 99;
const ITEM_COUNT_MAXIMUM: i64 = 9;

/// Items the game counts, by item number.
const COUNTED: [(u8, &str); 10] = [
    (0, "EkeEke"),
    (18, "Detox Grass"),
    (19, "Gaia Statue"),
    (20, "Golden Statue"),
    (21, "Mind Repair"),
    (22, "Casino Ticket"),
    (28, "Anti Paralyze"),
    (45, "Dahl"),
    (46, "Restoration"),
    (50, "Key"),
];

/// Swords, boots, armor, and rings, by item number.
const EQUIPMENT: [(u8, &str); 16] = [
    (1, "Magic Sword"),
    (2, "Sword of Ice"),
    (3, "Thunder Sword"),
    (4, "Sword of Gaia"),
    (5, "Fireproof Boots"),
    (6, "Iron Boots"),
    (7, "Healing Boots"),
    (8, "Snow Spikes"),
    (9, "Steel Breast"),
    (10, "Chrome Breast"),
    (11, "Shell Breast"),
    (12, "Hyper Breast"),
    (13, "Mars Stone"),
    (14, "Moon Stone"),
    (15, "Saturn Stone"),
    (16, "Venus Stone"),
];

fn slot_base(slot: usize) -> usize {
    FIRST_SLOT + slot * SLOT_SIZE
}

fn checksum(bytes: &[u8], slot: usize) -> u8 {
    let base = slot_base(slot);
    bytes[base..base + CHECKSUM]
        .iter()
        .fold(0, |sum, byte| sum.wrapping_add(*byte))
}

fn is_used(bytes: &[u8], slot: usize) -> bool {
    let base = slot_base(slot);
    checksum(bytes, slot) == bytes[base + CHECKSUM]
        && bytes[base..base + CHECKSUM].iter().any(|&byte| byte != 0)
}

/// One item's half of an inventory byte. The game stores zero or the count plus one.
#[derive(Clone, Copy)]
struct Nibble {
    offset: usize,
    shift: u8,
    owned_only: bool,
}

impl Nibble {
    fn new(slot: usize, item: u8, owned_only: bool) -> Self {
        Self {
            offset: slot_base(slot) + INVENTORY + usize::from(item / 2),
            shift: 4 * (item % 2),
            owned_only,
        }
    }

    fn mask(self) -> u8 {
        0x0f << self.shift
    }

    fn stored(self, bytes: &[u8]) -> u8 {
        (bytes[self.offset] & self.mask()) >> self.shift
    }

    /// The count, or 1 for equipment the player has now.
    fn shown(self, bytes: &[u8]) -> u8 {
        let count = self.stored(bytes).saturating_sub(1);
        if self.owned_only { count.min(1) } else { count }
    }

    // Field writes work on the shown value. Every nibble holds it until the stores below.
    fn decode_store(self) -> rules::Store {
        byte_store(self.offset, Some(self.mask().into()), move |bytes| {
            self.shown(bytes).into()
        })
    }

    fn encode_store(self) -> rules::Store {
        let mask = Some(self.mask().into());
        byte_store_from_original(self.offset, mask, move |original, bytes| {
            let value = self.stored(bytes);
            Ok(i64::from(if value == self.shown(original) {
                self.stored(original)
            } else {
                value + 1
            }))
        })
    }

    fn field(self, id: String, label: String, maximum: i64) -> FieldDefinition {
        FieldDefinition::new(id, label, self.offset, Storage::U8)
            .mask(self.mask().into())
            .min(0)
            .max(maximum)
    }
}

fn present(field: FieldDefinition, slot: usize, read: Option<ReadValue>) -> FieldDefinition {
    field.behavior(field::FieldBehavior {
        present_when: Some(Condition::new(move |bytes| Ok(is_used(bytes, slot)))),
        read,
        ..Default::default()
    })
}

/// The high byte plus one, at most 99. A zero health word shows zero.
fn shown_hearts(bytes: &[u8], offset: usize) -> u8 {
    if bytes[offset..offset + 2] == [0, 0] {
        0
    } else {
        bytes[offset].saturating_add(1).min(HEARTS_MAXIMUM as u8)
    }
}

// Field writes work on the shown hearts, held in the high byte until the stores below.
fn hearts_decode_store(offset: usize) -> rules::Store {
    byte_store(offset, None, move |bytes| {
        shown_hearts(bytes, offset).into()
    })
}

fn hearts_encode_stores(offset: usize) -> [rules::Store; 2] {
    // One heart is a zero high byte, so the fraction MUST NOT be zero too. This runs first,
    // while the high byte still holds the shown hearts.
    let fraction = byte_store(offset + 1, None, move |bytes| {
        if bytes[offset..offset + 2] == [1, 0] {
            0xff
        } else {
            bytes[offset + 1].into()
        }
    });
    let hearts = byte_store_from_original(offset, None, move |original, bytes| {
        let value = bytes[offset];
        Ok(i64::from(if value == shown_hearts(original, offset) {
            original[offset]
        } else {
            value - 1
        }))
    });
    [fraction, hearts]
}

fn stat_fields(slot: usize) -> impl Iterator<Item = FieldDefinition> {
    let base = slot_base(slot);
    let field = move |id: &str, label: &str, offset: usize, storage: Storage| {
        FieldDefinition::new(
            format!("slot_{}.nigel.{id}", slot + 1),
            format!("Slot {} {label}", slot + 1),
            base + offset,
            storage,
        )
    };
    let gold = field("gold", "gold", GOLD, Storage::U16Be)
        .min(0)
        .max(GOLD_MAXIMUM);
    let health = [
        ("current_health", "current health in hearts", CURRENT_HEALTH),
        ("max_health", "maximum health in hearts", MAX_HEALTH),
    ]
    .into_iter()
    .map(move |(id, label, offset)| {
        let field = field(id, label, offset, Storage::U8)
            .min(1)
            .max(HEARTS_MAXIMUM);
        let read = ReadValue::new(move |bytes| Ok(shown_hearts(bytes, base + offset).into()));
        present(field, slot, Some(read))
    });
    std::iter::once(present(gold, slot, None)).chain(health)
}

fn item_fields(slot: usize) -> impl Iterator<Item = (Nibble, FieldDefinition)> {
    let counted = COUNTED.iter().map(move |&(item, name)| {
        let nibble = Nibble::new(slot, item, false);
        (nibble, "items", name, ITEM_COUNT_MAXIMUM)
    });
    let equipment = EQUIPMENT.iter().map(move |&(item, name)| {
        let nibble = Nibble::new(slot, item, true);
        (nibble, "equipment", name, 1)
    });
    counted
        .chain(equipment)
        .map(move |(nibble, group, name, maximum)| {
            let field = nibble.field(
                format!("slot_{}.{group}.{}", slot + 1, id_part(name)),
                format!("Slot {} {name}", slot + 1),
                maximum,
            );
            let read = ReadValue::new(move |bytes| Ok(nibble.shown(bytes).into()));
            (nibble, present(field, slot, Some(read)))
        })
}

fn equipped_store(slot: usize) -> rules::Store {
    let worn = slot_base(slot) + EQUIPPED.start..slot_base(slot) + EQUIPPED.end;
    byte_store_from_original(worn.start, None, move |original, bytes| {
        for &(item, _) in &EQUIPMENT {
            let nibble = Nibble::new(slot, item, true);
            let removed = nibble.shown(original) == 1 && nibble.shown(bytes) == 0;
            if removed && original[worn.clone()].contains(&item) {
                return Err(validation(
                    "landstalker_equipped_item",
                    "equipment that Nigel wears cannot be removed",
                ));
            }
        }
        Ok(bytes[worn.start].into())
    })
}

// A slot the game would erase MUST keep its bytes.
fn checksum_store(slot: usize) -> rules::Store {
    valid_block_checksum_store(
        scalar(slot_base(slot) + CHECKSUM, Storage::U8),
        move |original| is_used(original, slot),
        move |bytes| checksum(bytes, slot).into(),
    )
}

fn fields() -> Vec<FieldDefinition> {
    (0..SLOTS)
        .flat_map(|slot| stat_fields(slot).chain(item_fields(slot).map(|(_, field)| field)))
        .collect()
}

fn definition((size, lane): (usize, Lane)) -> GameDefinition {
    let mut decode = Vec::new();
    let mut stores = Vec::new();
    for slot in 0..SLOTS {
        for (nibble, _) in item_fields(slot) {
            decode.push(nibble.decode_store());
            stores.push(nibble.encode_store());
        }
        let base = slot_base(slot);
        for offset in [base + CURRENT_HEALTH, base + MAX_HEALTH] {
            decode.push(hearts_decode_store(offset));
            stores.extend(hearts_encode_stores(offset));
        }
        stores.push(within_maximum(
            scalar(base + CURRENT_HEALTH, Storage::U8),
            scalar(base + MAX_HEALTH, Storage::U8),
            "landstalker_current_above_maximum",
            "current health cannot be more than maximum health",
        ));
        stores.push(equipped_store(slot));
    }
    // Checksums are stored last so they cover every other write.
    stores.extend((0..SLOTS).map(checksum_store));
    let check = Check::new(
        "landstalker_checksum",
        "no Landstalker magic word with a valid slot in use",
        |bytes| {
            bytes[MAGIC_OFFSET..].starts_with(MAGIC) && (0..SLOTS).any(|slot| is_used(bytes, slot))
        },
    );
    let mut runtime = recognized_runtime(check);
    runtime.verifies_checksums = true;
    runtime.logical_size = Some(LOGICAL_SIZE);
    runtime.layout = Some(sram_layout(LOGICAL_SIZE, lane));
    runtime.before_edit = decode;
    runtime.after_edit = stores;
    GameDefinition {
        description: "Edits gold, health, item counts, and equipment in Landstalker cartridge SRAM, and repairs the checksum of each edited slot. Attack, defense, the worn equipment, position, and story progress are not edited. Requires a game-made save.".into(),
        runtime,
        ..GameDefinition::new(
            format!("landstalker-{}", lane.id_suffix(size)),
            "Landstalker: The Treasures of King Nole".into(),
            "genesis".into(),
            size,
        )
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build_shared_fields(
        [
            (8192, Lane::Packed),
            (GENS_SIZE, Lane::Odd),
            (16384, Lane::Odd),
            (32768, Lane::Odd),
            (65536, Lane::Odd),
        ]
        .into_iter()
        .map(definition)
        .collect(),
        BTreeMap::new(),
        false,
        &|_| fields(),
    )
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;

    const GENS: usize = 1;
    const ODD_16K: usize = 2;

    // Slots 1 and 2 are in use. Slots 3 and 4 are erased. Unknown bytes are not zero.
    pub(in super::super) fn image() -> Vec<u8> {
        let mut bytes = vec![0; 0x1018];
        bytes[8..18].copy_from_slice(b"KAN&MAKIKO");
        for base in [0x18, 0x418] {
            let slot = &mut bytes[base..base + 0x400];
            slot[..0x142].fill(0x11);
            slot[0x20..0x40].fill(0);
            // EkeEke 4, Magic Sword owned, Sword of Ice used up.
            slot[0x20] = 0x25;
            slot[0x21] = 0x01;
            slot[0xa5..0xa7].copy_from_slice(&[0x01, 0x2c]);
            slot[0xa9..0xab].copy_from_slice(&[10, 0x80]);
            slot[0xad..0xaf].copy_from_slice(&[12, 0xff]);
            slot[0x115..0x119].copy_from_slice(&[1, 0, 0, 0]);
        }
        reseal(&mut bytes);
        bytes
    }

    fn reseal(bytes: &mut [u8]) {
        for base in [0x18, 0x418] {
            let sum: u32 = bytes[base..base + 0x3ff]
                .iter()
                .map(|&b| u32::from(b))
                .sum();
            bytes[base + 0x3ff] = sum as u8;
        }
    }

    pub(in super::super) fn odd(logical: &[u8]) -> Vec<u8> {
        logical.iter().flat_map(|&byte| [0xa7, byte]).collect()
    }

    fn lane(file: &[u8]) -> Vec<u8> {
        file.iter().skip(1).step_by(2).copied().collect()
    }

    fn run(file: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, GENS, &test_input(file), edits)
    }

    fn number(value: u32) -> SaveValue {
        SaveValue::U32(value)
    }

    fn code(file: &[u8], field: &str, value: u32) -> String {
        test_error_code(run(file, &[(field, number(value))]))
    }

    #[test]
    fn writes_each_stat_and_item_within_its_limits() {
        // ID, offset in the used lane, width, minimum, maximum, shown minus stored.
        let stats = [
            ("slot_1.nigel.gold", 0xbd, 2, 0, 65535, 0),
            ("slot_1.nigel.current_health", 0xc1, 1, 1, 13, 1),
            ("slot_1.nigel.max_health", 0xc5, 1, 11, 99, 1),
            ("slot_2.nigel.gold", 0x4bd, 2, 0, 65535, 0),
        ];
        let file = odd(&image());
        for (id, offset, width, minimum, maximum, bias) in stats {
            for value in [minimum, maximum] {
                let output = lane(&run(&file, &[(id, number(value))]).unwrap());
                assert_eq!(
                    output[offset..offset + width],
                    (value - bias).to_be_bytes()[4 - width..],
                    "{id}"
                );
            }
        }
        // ID, offset, mask, stored nibble for the new value.
        let items = [
            ("slot_1.items.ekeeke", 9, 0x38, 0x0f, 0x0a),
            ("slot_1.items.detox_grass", 3, 0x41, 0x0f, 0x04),
            ("slot_1.items.key", 2, 0x51, 0x0f, 0x03),
            ("slot_1.equipment.sword_of_ice", 1, 0x39, 0x0f, 0x02),
            ("slot_1.equipment.thunder_sword", 1, 0x39, 0xf0, 0x20),
            ("slot_1.equipment.venus_stone", 1, 0x40, 0x0f, 0x02),
            ("slot_2.items.dahl", 9, 0x44e, 0xf0, 0xa0),
        ];
        for (id, value, offset, mask, stored) in items {
            let output = lane(&run(&file, &[(id, number(value))]).unwrap());
            assert_eq!(output[offset] & mask, stored, "{id}");
            assert_eq!(output[offset] & !mask, lane(&file)[offset] & !mask, "{id}");
        }
        for (id, value) in [
            ("slot_1.nigel.gold", 65536),
            ("slot_1.nigel.current_health", 0),
            ("slot_1.nigel.max_health", 100),
            ("slot_1.items.ekeeke", 10),
            ("slot_1.equipment.magic_sword", 2),
        ] {
            assert_eq!(code(&file, id, value), "save_value_range", "{id}");
        }
        assert_eq!(
            code(&file, "slot_1.nigel.current_health", 14),
            "landstalker_current_above_maximum"
        );
        assert_eq!(
            code(&file, "slot_1.equipment.magic_sword", 0),
            "landstalker_equipped_item"
        );
    }

    #[test]
    fn shows_and_writes_the_hearts_the_game_draws() {
        // Health words and the hearts they show. `$03FF` is a new game.
        for (word, hearts) in [
            ([0x03, 0xff], 4),
            ([0x00, 0x80], 1),
            ([0x00, 0x00], 0),
            ([0x62, 0xff], 99),
            ([0x70, 0x00], 99),
        ] {
            let mut logical = image();
            logical[0xc1..0xc3].copy_from_slice(&word);
            logical[0xc5..0xc7].copy_from_slice(&[0x70, 0x00]);
            reseal(&mut logical);
            let file = odd(&logical);
            let values = test_values(schemas, GENS, &file);
            assert_eq!(values["slot_1.nigel.current_health"], number(hearts));
            // An edit elsewhere keeps the health words, even ones past the cap.
            let output = lane(&run(&file, &[("slot_1.nigel.gold", number(1))]).unwrap());
            assert_eq!(output[0xc1..0xc3], word);
            assert_eq!(output[0xc5..0xc7], [0x70, 0x00]);
        }
        let mut logical = image();
        logical[0xc1..0xc3].copy_from_slice(&[0x03, 0x00]);
        reseal(&mut logical);
        let file = odd(&logical);
        for (hearts, word) in [(1, [0x00, 0xff]), (2, [0x01, 0x00])] {
            let edit = [("slot_1.nigel.current_health", number(hearts))];
            let output = lane(&run(&file, &edit).unwrap());
            assert_eq!(output[0xc1..0xc3], word, "{hearts}");
        }
        let edit = [("slot_1.nigel.max_health", number(99))];
        assert_eq!(lane(&run(&file, &edit).unwrap())[0xc5..0xc7], [0x62, 0xff]);
    }

    #[test]
    fn changes_only_the_edited_slot_and_its_checksum_in_every_file_form() {
        let logical = image();
        let edit = [("slot_2.items.ekeeke", number(0))];
        let padded = |mut bytes: Vec<u8>| {
            bytes.resize(bytes.len().next_power_of_two().max(0x4000), 0xff);
            bytes
        };
        for (index, file) in [
            padded(logical.clone())[..0x2000].to_vec(),
            odd(&logical),
            padded(odd(&logical)),
        ]
        .into_iter()
        .enumerate()
        {
            let output = test_run(schemas, index, &test_input(&file), &edit).unwrap();
            let (position, stride) = if index == 0 { (0, 1) } else { (1, 2) };
            // EkeEke 0 keeps the "carried before" mark, and the other nibble stays.
            let item = position + stride * 0x438;
            let sum = position + stride * 0x817;
            assert_eq!(changed_offsets(&file, &output), [item, sum]);
            assert_eq!(output[item], 0x21);
            assert_eq!(output[sum], file[sum].wrapping_sub(4));
        }
    }

    #[test]
    fn keeps_every_byte_for_current_values() {
        let file = odd(&image());
        let values = test_values(schemas, GENS, &file);
        let edits: Vec<_> = values
            .iter()
            .map(|(id, value)| (id.as_str(), value.clone()))
            .collect();
        assert_eq!(values["slot_1.items.ekeeke"], number(4));
        assert_eq!(values["slot_1.equipment.sword_of_ice"], number(0));
        assert!(!values.keys().any(|id| id.starts_with("slot_3.")));
        assert_current_values_keep_bytes(run, &file, &edits, ("slot_1.nigel.gold", number(7)));
    }

    #[test]
    fn keeps_a_damaged_slot_and_refuses_foreign_files() {
        let mut logical = image();
        logical[0x100] ^= 1;
        let file = odd(&logical);
        assert_eq!(code(&file, "slot_1.nigel.gold", 1), "save_field_unknown");
        let output = run(&file, &[("slot_2.nigel.gold", number(1))]).unwrap();
        assert_eq!(output[..2 * 0x418], file[..2 * 0x418]);

        let mut foreign = odd(&image());
        foreign[17] = b'Q';
        for refused in [
            foreign,
            vec![0; 0x2030],
            vec![0xff; 0x2030],
            vec![0xa5; 0x2030],
        ] {
            assert_eq!(
                code(&refused, "slot_2.nigel.gold", 1),
                "landstalker_checksum"
            );
        }
        let mut short = odd(&image());
        short.truncate(64);
        assert!(run(&short, &[]).is_err());
        assert!(test_run(schemas, ODD_16K, &test_input(&file), &[]).is_err());
    }
}
