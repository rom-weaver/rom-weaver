//! Shining Force II (Sega Genesis).
//!
//! Battery RAM holds two slots. Each has a one-byte additive checksum outside the slot.
//! Gold, the deals list, and the caravan follow 64 combatant records of 56 bytes each.
//!
//! Layout and rules, facts only:
//! <https://github.com/ShiningForceCentral/SF2DISASM/tree/921163e4912b1d5c1239a46f51c4df848d393a1b>
//! (`sramfunctions.asm`, `sf2const.asm`, `sf2enums.asm`, `gold.asm`, `caravaninventory.asm`,
//! `itemnames.asm`, `nameallyscreen.asm`). The character and gold offsets also match
//! <https://github.com/Fuindin/ShiningEditor/tree/57a87b9ce25e2adabd5783d01cf5a5558642bd45>.
//! Packed saves come from BlastEm, which stores only the odd bytes of odd-lane RAM:
//! <https://github.com/libretro/blastem/blob/ef8917cf581954fe19ced558a0fa4f7dc17665d6/romdb.c>.
//! Genesis Plus GX writes 64 KiB files:
//! <https://github.com/libretro/Genesis-Plus-GX/blob/51348f65738b0c75f4b8b4488fbc67645e3769af/sdl/sdl2/main.c>.

use super::*;
use tracing::debug;

const SRAM_SIZE: usize = 0x2000;
const ODD_LANE_SIZE: usize = 2 * SRAM_SIZE;
const PADDED_SIZE: usize = 0x10000;
const SIGNATURE: &[u8] = b"Taguchi New Supra";
const SIGNATURE_OFFSET: usize = 0x1008;
const SLOT_FLAGS: usize = 0x101a;
const SLOT_SIZE: usize = 0xfb0;
const SLOTS: [Slot; 2] = [
    Slot {
        index: 0,
        base: 0x58,
        checksum: 0x101b,
    },
    Slot {
        index: 1,
        base: 0x101d,
        checksum: 0x101c,
    },
];

// Offsets inside a slot.
const GOLD: usize = 0xe00;
const CARAVAN_COUNT: usize = 0xe44;
const CARAVAN_ITEMS: usize = 0xe46;
const CARAVAN_CAPACITY: usize = 64;
const NO_ITEM: u8 = 0x7f;
const ITEM_INDEX_MASK: u8 = 0x7f;

// Offsets inside a combatant record.
const RECORD_SIZE: usize = 56;
const NAME_BYTES: usize = 10;
const NAME_CHARACTERS: usize = 7;
const CLASS: usize = 10;
const LEVEL: usize = 11;
const MAX_HEALTH: usize = 12;
const CURRENT_HEALTH: usize = 14;
const MAX_MAGIC: usize = 16;
const CURRENT_MAGIC: usize = 17;
const EXPERIENCE: usize = 48;
/// Base stats. The game keeps the value with equipment in the byte after each.
const STATS: [Stat; 4] = [
    Stat {
        id: "attack",
        label: "base attack",
        offset: 18,
        maximum: 200,
        current_mask: 0xff,
    },
    Stat {
        id: "defense",
        label: "base defense",
        offset: 20,
        maximum: 200,
        current_mask: 0xff,
    },
    // The top bit of an agility byte gives a second turn.
    Stat {
        id: "agility",
        label: "base agility",
        offset: 22,
        maximum: 100,
        current_mask: 0x7f,
    },
    Stat {
        id: "movement",
        label: "base movement",
        offset: 24,
        maximum: 200,
        current_mask: 0xff,
    },
];

const GOLD_MAXIMUM: i64 = 9_999_999;
const POINTS_MAXIMUM: i64 = 200;
const EXPERIENCE_MAXIMUM: i64 = 99;
const UNPROMOTED_LEVEL_MAXIMUM: u8 = 40;
const LEVEL_MAXIMUM: i64 = 99;
const LAST_UNPROMOTED_CLASS: u8 = 11;

const NAME_CODEC: &str = "shining_force_ii_name";
const NAME_SET: &str = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789,.-!?#'";

const ALLIES: [&str; 30] = [
    "Bowie", "Sarah", "Chester", "Jaha", "Kazin", "Slade", "Kiwi", "Peter", "May", "Gerhalt",
    "Luke", "Rohde", "Rick", "Elric", "Eric", "Karna", "Randolf", "Tyrin", "Janet", "Higins",
    "Skreech", "Taya", "Frayja", "Jaro", "Gyan", "Sheela", "Zynk", "Chaz", "Lemon", "Claude",
];

/// Item names by item index.
const ITEMS: [&str; 127] = [
    "Medical Herb",
    "Healing Seed",
    "Healing Drop",
    "Antidote",
    "Angel Wing",
    "Fairy Powder",
    "Healing Water",
    "Fairy Tear",
    "Healing Rain",
    "Power Water",
    "Protect Milk",
    "Quick Chicken",
    "Running Pimento",
    "Cheerful Bread",
    "Bright Honey",
    "Brave Apple",
    "Shining Ball",
    "Blizzard",
    "Holy Thunder",
    "Power Ring",
    "Protect Ring",
    "Quick Ring",
    "Running Ring",
    "White Ring",
    "Black Ring",
    "Evil Ring",
    "Leather Glove",
    "Power Glove",
    "Brass Knuckles",
    "Iron Knuckles",
    "Misty Knuckles",
    "Giant Knuckles",
    "Evil Knuckles",
    "Short Axe",
    "Hand Axe",
    "Middle Axe",
    "Power Axe",
    "Battle Axe",
    "Large Axe",
    "Great Axe",
    "Heat Axe",
    "Atlas Axe",
    "Ground Axe",
    "Rune Axe",
    "Evil Axe",
    "Wooden Arrow",
    "Iron Arrow",
    "Steel Arrow",
    "Robin Arrow",
    "Assault Shell",
    "Great Shot",
    "Nazca Cannon",
    "Buster Shot",
    "Hyper Cannon",
    "Grand Cannon",
    "Evil Shot",
    "Wooden Stick",
    "Short Sword",
    "Middle Sword",
    "Long Sword",
    "Steel Sword",
    "Achilles Sword",
    "Broad Sword",
    "Buster Sword",
    "Great Sword",
    "Critical Sword",
    "Battle Sword",
    "Force Sword",
    "Counter Sword",
    "Levanter",
    "Dark Sword",
    "Wooden Sword",
    "Short Spear",
    "Bronze Lance",
    "Spear",
    "Steel Lance",
    "Power Spear",
    "Heavy Lance",
    "Javelin",
    "Chrome Lance",
    "Valkyrie",
    "Holy Lance",
    "Mist Javelin",
    "Halberd",
    "Evil Lance",
    "Wooden Rod",
    "Short Rod",
    "Bronze Rod",
    "Iron Rod",
    "Power Stick",
    "Flail",
    "Guardian Staff",
    "Indra Staff",
    "Mage Staff",
    "Wish Staff",
    "Great Rod",
    "Supply Staff",
    "Holy Staff",
    "Freeze Staff",
    "Goddess Staff",
    "Mystery Staff",
    "Demon Rod",
    "Iron Ball",
    "Short Knife",
    "Dagger",
    "Knife",
    "Thieve's Dagger",
    "Katana",
    "Ninja Katana",
    "Gisarme",
    "Taros Sword",
    "Right of Hope",
    "Wooden Panel",
    "Sky Orb",
    "Cannon",
    "Dry Stone",
    "Dynamite",
    "Arm of Golem",
    "Pegasus Wing",
    "Warrior Pride",
    "Silver Tank",
    "Secret Book",
    "Vigor Ball",
    "Mithril",
    "Life Ring",
    "Cotton Balloon",
    "Chirrup Sandals",
];

// Scratch starts past the largest file, so clearing it never writes a file byte.
const SCRATCH_BASE: usize = ODD_LANE_SIZE;
/// Requested counts, then one "was edited" flag per item.
const CARAVAN_SCRATCH: usize = 2 * ITEMS.len();

#[derive(Clone, Copy)]
struct Slot {
    index: usize,
    base: usize,
    checksum: usize,
}

impl Slot {
    fn is_saved(self, bytes: &[u8]) -> bool {
        bytes[SLOT_FLAGS] & (1 << self.index) != 0
    }

    fn sum(self, bytes: &[u8]) -> u8 {
        bytes[self.base..self.base + SLOT_SIZE]
            .iter()
            .fold(0, |sum, byte| sum.wrapping_add(*byte))
    }

    fn is_intact(self, bytes: &[u8]) -> bool {
        self.is_saved(bytes) && self.sum(bytes) == bytes[self.checksum]
    }

    fn scratch(self) -> usize {
        SCRATCH_BASE + self.index * CARAVAN_SCRATCH
    }

    fn caravan_count(self, bytes: &[u8]) -> usize {
        let count = self.base + CARAVAN_COUNT;
        usize::from(u16::from_be_bytes([bytes[count], bytes[count + 1]]))
    }

    /// The stored caravan items, in the game's order.
    fn caravan(self, bytes: &[u8]) -> &[u8] {
        let items = self.base + CARAVAN_ITEMS;
        &bytes[items..items + self.caravan_count(bytes).min(CARAVAN_CAPACITY)]
    }

    fn field(self, id: &str, label: &str, offset: usize, storage: Storage) -> FieldDefinition {
        let number = self.index + 1;
        let mut field = catalog_field(
            &format!("slot_{number}.{id}"),
            &format!("Slot {number}: {label}"),
            offset,
            storage,
        );
        field.behavior.present_when =
            Some(rules::Condition::new(
                move |bytes| Ok(self.is_intact(bytes)),
            ));
        field
    }
}

#[derive(Clone, Copy)]
struct Stat {
    id: &'static str,
    label: &'static str,
    offset: usize,
    maximum: i64,
    current_mask: u8,
}

/// Maps battery RAM bytes to the file. `stride` is 1 for packed files and 2 for files that keep
/// the RAM on their odd bytes.
pub(super) fn genesis_sram_layout(logical_length: usize, stride: usize) -> layout::Layout {
    // A candidate holds at most 4096 spans.
    const GROUP_LENGTH: usize = 0x1000;
    let groups = (0..logical_length)
        .step_by(GROUP_LENGTH)
        .map(|start| {
            let length = (logical_length - start).min(GROUP_LENGTH);
            let spans = (start..start + length)
                .map(|offset| layout::Span {
                    logical_offset: offset,
                    physical_offset: offset * stride + stride - 1,
                    length: 1,
                })
                .collect();
            layout::Group {
                id: format!("data_{start:x}"),
                logical_offset: start,
                logical_length: length,
                copies: layout::Copies::Fixed {
                    candidates: vec![layout::Candidate {
                        spans,
                        ..Default::default()
                    }],
                },
                selection: layout::Selection::FirstValid,
                write: layout::WritePolicy::Selected,
                empty: vec![0xff],
                empty_if_no_signature: false,
            }
        })
        .collect();
    layout::Layout { groups }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut codec = ascii_name_codec(NAME_SET, NAME_CHARACTERS, 0, true, "character name");
    codec.decode_invalid = text::DecodeInvalid::Replacement {
        character: char::REPLACEMENT_CHARACTER,
    };
    let odd_lane = {
        let mut game = definition("shining-force-ii", "Shining Force II", ODD_LANE_SIZE, 2);
        game.padded_sizes = vec![PADDED_SIZE];
        game
    };
    let packed = definition(
        "shining-force-ii-packed",
        "Shining Force II (packed save)",
        SRAM_SIZE,
        1,
    );
    debug!(
        fields = odd_lane.fields.len(),
        "built Shining Force II save schema"
    );
    build(
        vec![odd_lane, packed],
        BTreeMap::from([(NAME_CODEC.into(), codec)]),
        false,
    )
}

fn definition(id: &str, name: &str, save_size: usize, stride: usize) -> GameDefinition {
    let check = rules::Check::new(
        "shining_force_ii_checksum",
        "no Shining Force II slot has a valid signature and checksum",
        |bytes| {
            bytes[SIGNATURE_OFFSET..].starts_with(SIGNATURE)
                && SLOTS.iter().any(|slot| slot.is_intact(bytes))
        },
    );
    let mut runtime = recognized_runtime(check);
    runtime.verifies_checksums = true;
    runtime.logical_size = Some(SCRATCH_BASE + SLOTS.len() * CARAVAN_SCRATCH);
    runtime.layout = Some(genesis_sram_layout(SRAM_SIZE, stride));
    let mut fields = Vec::new();
    for slot in SLOTS {
        fields.push(
            slot.field("force.gold", "gold", slot.base + GOLD, Storage::U32Be)
                .min(0)
                .max(GOLD_MAXIMUM),
        );
        for (number, ally) in ALLIES.iter().enumerate() {
            let record = slot.base + number * RECORD_SIZE;
            fields.extend(character_fields(slot, ally, record));
            runtime.after_edit.extend(character_stores(record));
        }
        fields.extend(caravan_fields(slot));
        runtime.after_edit.extend(caravan_stores(slot));
    }
    // Checksums go last, after every store that changes a slot.
    runtime
        .after_edit
        .extend(SLOTS.into_iter().map(checksum_store));
    GameDefinition {
        fields,
        runtime,
        description: "Edits gold, the caravan, and character names, levels, experience, health, \
            magic, and base stats in both slots. Characters who have not joined yet are listed too. \
            Classes, carried items, spells, deals, and story progress stay unchanged. Requires a \
            game-made template."
            .into(),
        ..GameDefinition::new(id.into(), name.into(), "genesis".into(), save_size)
    }
}

fn character_fields(slot: Slot, ally: &str, record: usize) -> Vec<FieldDefinition> {
    let key = id_part(ally);
    let field = |id: &str, label: &str, offset: usize, storage: Storage| {
        slot.field(
            &format!("{key}.{id}"),
            &format!("{ally} {label}"),
            record + offset,
            storage,
        )
    };
    let number = |id: &str, label: &str, offset: usize, max: i64| {
        field(id, label, offset, Storage::U8).min(0).max(max)
    };
    let health = |id: &str, label: &str, offset: usize| {
        field(id, label, offset, Storage::U16Be)
            .min(0)
            .max(POINTS_MAXIMUM)
    };
    let mut fields = vec![
        name_text(
            field("name", "name", 0, Storage::Ascii),
            NAME_BYTES as u8,
            NAME_CHARACTERS as u8,
            NAME_CODEC,
        ),
        number("level", "level", LEVEL, LEVEL_MAXIMUM).min(1),
        number("experience", "experience", EXPERIENCE, EXPERIENCE_MAXIMUM),
        health("max_health", "maximum health", MAX_HEALTH).min(1),
        health("current_health", "current health", CURRENT_HEALTH),
        number("max_magic", "maximum magic", MAX_MAGIC, POINTS_MAXIMUM),
        number(
            "current_magic",
            "current magic",
            CURRENT_MAGIC,
            POINTS_MAXIMUM,
        ),
    ];
    fields.extend(
        STATS
            .iter()
            .map(|stat| number(stat.id, stat.label, stat.offset, stat.maximum)),
    );
    fields
}

fn character_stores(record: usize) -> Vec<rules::Store> {
    let mut stores = vec![
        level_store(record),
        points_store(record + MAX_HEALTH, record + CURRENT_HEALTH, 2),
        points_store(record + MAX_MAGIC, record + CURRENT_MAGIC, 1),
        name_store(record),
    ];
    stores.extend(STATS.iter().map(|stat| equipped_stat_store(record, *stat)));
    stores
}

fn level_store(record: usize) -> rules::Store {
    let level = record + LEVEL;
    byte_store_from_original(level, None, move |original, bytes| {
        let unpromoted = bytes[record + CLASS] <= LAST_UNPROMOTED_CLASS;
        if bytes[level] != original[level] && unpromoted && bytes[level] > UNPROMOTED_LEVEL_MAXIMUM
        {
            return Err(validation(
                "shining_force_ii_level",
                "a character who is not promoted cannot be above level 40",
            ));
        }
        Ok(i64::from(bytes[level]))
    })
}

// Refuses a changed pair whose current points pass the maximum. Both are `width` bytes.
fn points_store(maximum: usize, current: usize, width: usize) -> rules::Store {
    byte_store_from_original(current, None, move |original, bytes| {
        let read = |bytes: &[u8], offset: usize| {
            bytes[offset..offset + width]
                .iter()
                .fold(0u32, |value, byte| value << 8 | u32::from(*byte))
        };
        let changed = [maximum, current]
            .into_iter()
            .any(|offset| read(bytes, offset) != read(original, offset));
        if changed && read(bytes, current) > read(bytes, maximum) {
            return Err(validation(
                "shining_force_ii_points",
                "current health and magic cannot be above their maximums",
            ));
        }
        Ok(i64::from(bytes[current]))
    })
}

fn name_store(name: usize) -> rules::Store {
    byte_store_from_original(name, None, move |original, bytes| {
        if bytes[name] == 0 && original[name] != 0 {
            return Err(validation(
                "shining_force_ii_name",
                "a character name cannot be empty",
            ));
        }
        Ok(i64::from(bytes[name]))
    })
}

// Moves the equipped value by the same amount as its base. The game recomputes it later.
fn equipped_stat_store(record: usize, stat: Stat) -> rules::Store {
    let base = record + stat.offset;
    let equipped = base + 1;
    byte_store_from_original(equipped, None, move |original, bytes| {
        let change = i16::from(bytes[base]) - i16::from(original[base]);
        if change == 0 {
            return Ok(i64::from(bytes[equipped]));
        }
        let limit = i16::from(stat.current_mask);
        let value = (i16::from(bytes[equipped] & stat.current_mask) + change).clamp(0, limit);
        Ok(i64::from(value) | i64::from(bytes[equipped] & !stat.current_mask))
    })
}

fn checksum_store(slot: Slot) -> rules::Store {
    byte_store_from_original(slot.checksum, None, move |original, bytes| {
        Ok(i64::from(if slot.is_intact(original) {
            slot.sum(bytes)
        } else {
            bytes[slot.checksum]
        }))
    })
}

fn owned(bytes: &[u8], slot: Slot, item: usize) -> usize {
    slot.caravan(bytes)
        .iter()
        .filter(|stored| usize::from(**stored & ITEM_INDEX_MASK) == item)
        .count()
}

fn caravan_fields(slot: Slot) -> impl Iterator<Item = FieldDefinition> {
    ITEMS.iter().enumerate().map(move |(item, name)| {
        let request = slot.scratch() + item;
        let mut field = slot
            .field(
                &format!("caravan.{}", id_part(name)),
                &format!("caravan {name}"),
                request,
                Storage::U8,
            )
            .min(0)
            .max(CARAVAN_CAPACITY as i64);
        field.behavior.read = Some(rules::ReadValue::new(move |bytes| {
            Ok(owned(bytes, slot, item) as i64)
        }));
        field.behavior.editable_when = Some(rules::Condition::new(move |bytes| {
            Ok(slot.caravan_count(bytes) <= CARAVAN_CAPACITY)
        }));
        field.behavior.on_edit = vec![byte_store(request + ITEMS.len(), None, |_| 1)];
        field
    })
}

fn has_requests(bytes: &[u8], slot: Slot) -> bool {
    let flags = slot.scratch() + ITEMS.len();
    bytes[flags..flags + ITEMS.len()].contains(&1)
}

/// The original caravan after the requested counts apply. Extra copies leave from the end and new
/// copies join the end, as the game adds them.
fn planned_caravan(original: &[u8], bytes: &[u8], slot: Slot) -> Result<Vec<u8>> {
    let mut caravan = slot.caravan(original).to_vec();
    let mut added = Vec::new();
    for item in 0..ITEMS.len() {
        if bytes[slot.scratch() + ITEMS.len() + item] == 0 {
            continue;
        }
        let wanted = usize::from(bytes[slot.scratch() + item]);
        let have = owned(original, slot, item);
        for _ in wanted..have {
            let last = caravan
                .iter()
                .rposition(|stored| usize::from(*stored & ITEM_INDEX_MASK) == item)
                .expect("counted caravan item");
            caravan.remove(last);
        }
        added.extend(std::iter::repeat_n(item as u8, wanted.saturating_sub(have)));
    }
    caravan.extend(added);
    if caravan.len() > CARAVAN_CAPACITY {
        return Err(validation(
            "shining_force_ii_caravan_full",
            "the caravan holds at most 64 items",
        ));
    }
    Ok(caravan)
}

// Writes the planned caravan and its count, then zeroes the requests.
fn caravan_stores(slot: Slot) -> impl Iterator<Item = rules::Store> {
    let items = slot.base + CARAVAN_ITEMS;
    // The count is a big-endian word of at most 64, so only its low byte changes.
    let count = slot.base + CARAVAN_COUNT + 1;
    let entries = (0..CARAVAN_CAPACITY).map(move |entry| {
        byte_store_from_original(items + entry, None, move |original, bytes| {
            if !has_requests(bytes, slot) {
                return Ok(i64::from(bytes[items + entry]));
            }
            let planned = planned_caravan(original, bytes, slot)?;
            Ok(i64::from(match planned.get(entry) {
                Some(item) => *item,
                None if entry < slot.caravan_count(original) => NO_ITEM,
                None => bytes[items + entry],
            }))
        })
    });
    let total = byte_store_from_original(count, None, move |original, bytes| {
        if !has_requests(bytes, slot) {
            return Ok(i64::from(bytes[count]));
        }
        Ok(planned_caravan(original, bytes, slot)?.len() as i64)
    });
    let clears = (slot.scratch()..slot.scratch() + CARAVAN_SCRATCH)
        .map(|offset| byte_store(offset, None, |_| 0));
    entries.chain([total]).chain(clears)
}

#[cfg(test)]
mod tests {
    use super::*;

    const ODD: usize = 0;
    const PACKED: usize = 1;
    // Unused lane bytes, chosen to show any rewrite.
    const LANE: u8 = 0xa5;

    // Slot 1 holds Bowie and the last ally; slot 2 is marked empty.
    fn sram(edit: impl Fn(&mut [u8])) -> Vec<u8> {
        let mut bytes = vec![0x11; 0x2000];
        bytes[0x1008..0x1019].copy_from_slice(b"Taguchi New Supra");
        bytes[0x101a] = 0x01;
        bytes[0x58 + 0xe00..0x58 + 0xe04].copy_from_slice(&1234u32.to_be_bytes());
        bytes[0x58 + 0xe44..0x58 + 0xe46].copy_from_slice(&[0, 0]);
        bytes[0x58 + 0xe46..0x58 + 0xe86].fill(0x7f);
        for record in [0x58, 0x58 + 29 * 56] {
            bytes[record..record + 10].copy_from_slice(b"BOWIE\0\0\0\0\0");
            bytes[record + 10..record + 26]
                .copy_from_slice(&[0, 3, 0, 15, 0, 14, 9, 8, 8, 11, 6, 7, 6, 6, 5, 5]);
            bytes[record + 48] = 56;
        }
        edit(&mut bytes);
        bytes[0x101b] = bytes[0x58..0x1008]
            .iter()
            .fold(0, |s, b| s.wrapping_add(*b));
        bytes
    }

    fn odd(logical: &[u8]) -> Vec<u8> {
        logical.iter().flat_map(|byte| [LANE, *byte]).collect()
    }

    fn run(bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        let index = if bytes.len() == 0x2000 { PACKED } else { ODD };
        test_run(schemas, index, &test_input(bytes), edits)
    }

    fn number(value: u32) -> SaveValue {
        SaveValue::U32(value)
    }

    // ID, logical offset, width, minimum, maximum, and the code for one past the maximum.
    const NUMBERS: [(&str, usize, usize, u32, u32, &str); 14] = [
        (
            "slot_1.force.gold",
            0xe58,
            4,
            0,
            9_999_999,
            "save_value_range",
        ),
        (
            "slot_1.bowie.level",
            0x63,
            1,
            1,
            40,
            "shining_force_ii_level",
        ),
        (
            "slot_1.bowie.experience",
            0x88,
            1,
            0,
            99,
            "save_value_range",
        ),
        (
            "slot_1.bowie.max_health",
            0x64,
            2,
            14,
            200,
            "save_value_range",
        ),
        (
            "slot_1.bowie.current_health",
            0x66,
            2,
            0,
            15,
            "shining_force_ii_points",
        ),
        (
            "slot_1.bowie.max_magic",
            0x68,
            1,
            8,
            200,
            "save_value_range",
        ),
        (
            "slot_1.bowie.current_magic",
            0x69,
            1,
            0,
            9,
            "shining_force_ii_points",
        ),
        ("slot_1.bowie.attack", 0x6a, 1, 0, 200, "save_value_range"),
        ("slot_1.bowie.defense", 0x6c, 1, 0, 200, "save_value_range"),
        ("slot_1.bowie.agility", 0x6e, 1, 0, 100, "save_value_range"),
        ("slot_1.bowie.movement", 0x70, 1, 0, 200, "save_value_range"),
        (
            "slot_1.claude.level",
            0x6bb,
            1,
            1,
            40,
            "shining_force_ii_level",
        ),
        (
            "slot_1.claude.experience",
            0x6e0,
            1,
            0,
            99,
            "save_value_range",
        ),
        (
            "slot_1.claude.movement",
            0x6c8,
            1,
            0,
            200,
            "save_value_range",
        ),
    ];

    #[test]
    fn numbers_write_their_bytes_and_keep_the_rest() {
        let logical = sram(|_| {});
        for bytes in [odd(&logical), logical.clone()] {
            let stride = bytes.len() / 0x2000;
            for (id, offset, width, minimum, maximum, over_code) in NUMBERS {
                for value in [minimum, maximum] {
                    let output = run(&bytes, &[(id, number(value))]).unwrap();
                    let decoded: Vec<u8> = output
                        .iter()
                        .skip(stride - 1)
                        .step_by(stride)
                        .copied()
                        .collect();
                    let stored = decoded[offset..offset + width]
                        .iter()
                        .fold(0u32, |sum, byte| sum << 8 | u32::from(*byte));
                    assert_eq!(stored, value, "{id}");
                    let sum = decoded[0x58..0x1008]
                        .iter()
                        .fold(0u8, |s, b| s.wrapping_add(*b));
                    assert_eq!(decoded[0x101b], sum, "{id}");
                    for changed in changed_offsets(&bytes, &output) {
                        let at = changed / stride;
                        // The field, its equipped copy, or the checksum.
                        let expected = (offset..=offset + width).contains(&at) || at == 0x101b;
                        assert!(expected && changed % stride == stride - 1, "{id} {at:#x}");
                    }
                }
                let over = run(&bytes, &[(id, number(maximum + 1))]);
                assert_eq!(test_error_code(over), over_code, "{id}");
                if let Some(under) = minimum.checked_sub(1) {
                    let under = run(&bytes, &[(id, number(under))]);
                    // A maximum below the current points breaks the pair rule instead.
                    let expected = if minimum > 1 {
                        "shining_force_ii_points"
                    } else {
                        "save_value_range"
                    };
                    assert_eq!(test_error_code(under), expected, "{id}");
                }
            }
        }
    }

    #[test]
    fn slot_2_uses_its_own_offsets() {
        let bytes = sram(|bytes| {
            bytes[0x101a] = 0x03;
            bytes.copy_within(0x58..0x1008, 0x101d);
            bytes[0x101c] = bytes[0x101d..0x1fcd]
                .iter()
                .fold(0, |s, b| s.wrapping_add(*b));
        });
        let edits = [
            ("slot_2.force.gold", number(7)),
            ("slot_2.claude.attack", number(9)),
            ("slot_2.caravan.medical_herb", number(1)),
        ];
        let output = run(&bytes, &edits).unwrap();
        assert_eq!(output[0x1e1d..0x1e21], [0, 0, 0, 7]);
        // Claude's record is 29 records into the slot.
        assert_eq!(output[0x101d + 29 * 56 + 18], 9);
        assert_eq!(output[0x1e61..0x1e64], [0, 1, 0]);
        assert_eq!(output[..0x101c], bytes[..0x101c]);
    }

    #[test]
    fn recognition_and_refusals() {
        let gold: &[(&str, SaveValue)] = &[("slot_1.force.gold", SaveValue::U32(1))];
        let (handler, identity) = test_handler(schemas, ODD);
        let good = odd(&sram(|_| {}));
        assert_eq!(run(&good, &[]).unwrap(), good);
        assert!(handler.parse(&test_input(&good), &identity).is_ok());
        let mut padded = good.clone();
        padded.resize(0x10000, 0xff);
        let output = run(&padded, gold).unwrap();
        assert_eq!(changed_offsets(&padded, &output).len(), 3);
        let mut bad_checksum = good.clone();
        bad_checksum[2 * 0x101b + 1] ^= 1;
        for bytes in [
            bad_checksum,
            odd(&sram(|bytes| bytes[0x1008] = b'X')),
            odd(&sram(|bytes| bytes[0x101a] = 0)),
        ] {
            let edit = run(&bytes, gold);
            assert_eq!(test_error_code(edit), "shining_force_ii_checksum");
        }
        let short = run(&good[..0x3ffe], gold);
        assert_eq!(test_error_code(short), "save_wrong_size");
        let slot_2 = run(&good, &[("slot_2.force.gold", number(1))]);
        assert_eq!(test_error_code(slot_2), "save_field_unknown");
    }

    #[test]
    fn linked_rules_accept_both_orders() {
        let bytes = sram(|_| {});
        let max = ("slot_1.bowie.max_health", number(100));
        let current = ("slot_1.bowie.current_health", number(90));
        for edits in [[max.clone(), current.clone()], [current, max]] {
            let output = run(&bytes, &edits).unwrap();
            assert_eq!(output[0x64..0x68], [0, 100, 0, 90]);
        }
        let over = run(&bytes, &[("slot_1.bowie.current_health", number(16))]);
        assert_eq!(test_error_code(over), "shining_force_ii_points");
        let over = run(&bytes, &[("slot_1.bowie.current_magic", number(10))]);
        assert_eq!(test_error_code(over), "shining_force_ii_points");
        let level = run(&bytes, &[("slot_1.bowie.level", number(41))]);
        assert_eq!(test_error_code(level), "shining_force_ii_level");
        let promoted = sram(|bytes| bytes[0x62] = 12);
        let output = run(&promoted, &[("slot_1.bowie.level", number(99))]).unwrap();
        assert_eq!(output[0x63], 99);
    }

    #[test]
    fn base_stats_move_the_equipped_value() {
        let bytes = sram(|bytes| bytes[0x6f] = 0x87);
        let output = run(
            &bytes,
            &[
                ("slot_1.bowie.attack", number(20)),
                ("slot_1.bowie.agility", number(100)),
            ],
        )
        .unwrap();
        assert_eq!(output[0x6a..0x6c], [20, 23]);
        // The double turn bit stays.
        assert_eq!(output[0x6e..0x70], [100, 0x80 | 101]);
    }

    #[test]
    fn names_store_game_characters() {
        let bytes = sram(|_| {});
        let name = |text: &str| {
            run(
                &bytes,
                &[("slot_1.bowie.name", SaveValue::Text(text.into()))],
            )
        };
        for text in ["A", "Max?#'!", "z0.,-9B"] {
            let output = name(text).unwrap();
            let mut stored = [0; 10];
            stored[..text.len()].copy_from_slice(text.as_bytes());
            assert_eq!(output[0x58..0x62], stored);
        }
        assert_eq!(test_error_code(name("")), "shining_force_ii_name");
        assert_eq!(test_error_code(name("ABCDEFGH")), "save_name_length");
        assert_eq!(test_error_code(name("A B")), "save_name_charset");
    }

    #[test]
    fn caravan_counts_edit_the_item_list() {
        // Medical Herb, an equipped-flag Antidote, and Medical Herb.
        let bytes = sram(|bytes| {
            bytes[0x58 + 0xe45] = 3;
            bytes[0x58 + 0xe46..0x58 + 0xe49].copy_from_slice(&[0, 0x83, 0]);
        });
        let herb = "slot_1.caravan.medical_herb";
        let sandals = "slot_1.caravan.chirrup_sandals";
        let items = |output: &[u8]| (output[0xe9d], output[0xe9e..0xea3].to_vec());
        let output = run(&bytes, &[(herb, number(1)), (sandals, number(2))]).unwrap();
        assert_eq!(items(&output), (4, vec![0, 0x83, 0x7e, 0x7e, 0x7f]));
        let output = run(&bytes, &[(herb, number(0))]).unwrap();
        assert_eq!(items(&output), (1, vec![0x83, 0x7f, 0x7f, 0x7f, 0x7f]));
        assert_eq!(run(&bytes, &[(herb, number(2))]).unwrap(), bytes);
        let full = run(&bytes, &[(sandals, number(61))]).unwrap();
        assert_eq!(full[0xe9d], 64);
        let over = run(&bytes, &[(sandals, number(62))]);
        assert_eq!(test_error_code(over), "shining_force_ii_caravan_full");
    }
}
