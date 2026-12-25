//! Star Fox Adventures (GameCube `.gci`, Europe, USA, and Japan).
//!
//! The file is three 0x2000-byte blocks: images, the save, and a copy of the save.
//! The game writes both save blocks alike and loads the copy only when the first is damaged.
//! Block checksum and slot positions: [SFA-Decomp `intersect_memcard.c`](https://github.com/zcanann/SFA-Decomp/blob/0c78175e0e339e2acf0ee2c9631c93c745075c6a/src/track/intersect_memcard.c#L690-L860).
//! Slot fields: [`savegame_state.h`](https://github.com/zcanann/SFA-Decomp/blob/0c78175e0e339e2acf0ee2c9631c93c745075c6a/include/main/dll/savegame_state.h).
//! Cheat bits: [`savedata_struct.h`](https://github.com/zcanann/SFA-Decomp/blob/0c78175e0e339e2acf0ee2c9631c93c745075c6a/include/main/dll/savedata_struct.h).
//! Limits and the scarab game bit: [`player.c`](https://github.com/zcanann/SFA-Decomp/blob/0c78175e0e339e2acf0ee2c9631c93c745075c6a/src/dlls/objects/195_Player/player.c).

use super::gamecube_card::{self, Region};
use super::*;
use rules::{Condition, ReadValue, Scalar, Store};

const ID: &str = "star-fox-adventures";
const BLOCK: usize = gamecube_card::HEADER_SIZE + gamecube_card::BLOCK_SIZE;
const COPY: usize = BLOCK + gamecube_card::BLOCK_SIZE;
const CHECKSUM: usize = BLOCK + 0x1ff8;
const SLOTS: usize = 3;
const STRIDE: usize = 0x6ec;
const FIRST_SLOT: usize = BLOCK + 0xa50;
const GLOBALS: usize = BLOCK + 0x1f14;
const UNLOCKED_CHEATS: usize = GLOBALS + 0x13;
const ENABLED_CHEATS: usize = GLOBALS + 0x17;
const GROUP: &str = "copy";

/// Offsets inside a slot. Fox is the second of the two character records.
const CURRENT_CHARACTER: usize = 0x20;
const IN_USE: usize = 0x21;
const FOX: usize = 12;
const FOX_CHARACTER: u8 = 1;
const HEALTH: usize = FOX;
const MAX_HEALTH: usize = FOX + 1;
const MAGIC: usize = FOX + 4;
const MAX_MAGIC: usize = FOX + 6;
const SCARABS: usize = FOX + 8;
const BAFOMDADS: usize = FOX + 9;
const BAFOMDAD_CAPACITY: usize = FOX + 10;
/// The game also keeps the current character's scarabs in 8 game bits, from bit 2 of this byte.
const SCARAB_BITS: usize = 0x160;
const SCARAB_SHIFT: u32 = 2;

static SPEC: gamecube_card::Spec = gamecube_card::Spec {
    id: ID,
    title: "Star Fox Adventures",
    description: "Edits each used slot's health, magic, scarabs, and Bafomdads for Fox, and the unlocked cheats, in a GameCube .gci save. Writes both save copies and repairs their checksum. Europe, USA, and Japan.",
    prefixes: &[b"GSAP01", b"GSAE01", b"GSAJ01"],
    size: gamecube_card::file_size(3),
    extra: None,
};

const CHEATS: [(&str, &str); 4] = [
    ("show_credits", "Show Credits"),
    ("sepia_mode", "Sepia Mode"),
    ("music_test", "Music Test"),
    ("dino_language", "Dino Language"),
];

/// A slot field: its ID, label, offset in the slot, storage, and limits.
struct Stat {
    id: &'static str,
    label: &'static str,
    offset: usize,
    storage: Storage,
    range: (i64, i64),
}

const STATS: &[Stat] = &[
    Stat {
        id: "health",
        label: "health (quarter hearts)",
        offset: HEALTH,
        storage: Storage::U8,
        range: (1, 80),
    },
    Stat {
        id: "max_health",
        label: "maximum health (quarter hearts)",
        offset: MAX_HEALTH,
        storage: Storage::U8,
        range: (4, 80),
    },
    Stat {
        id: "magic",
        label: "magic",
        offset: MAGIC,
        storage: Storage::U16Be,
        range: (0, 100),
    },
    Stat {
        id: "max_magic",
        label: "maximum magic",
        offset: MAX_MAGIC,
        storage: Storage::U16Be,
        range: (0, 100),
    },
    Stat {
        id: "scarabs",
        label: "scarabs",
        offset: SCARABS,
        storage: Storage::U8,
        range: (0, 200),
    },
    Stat {
        id: "bafomdads",
        label: "Bafomdads",
        offset: BAFOMDADS,
        storage: Storage::U8,
        range: (0, 10),
    },
];

/// `block` is where one save block starts in the file.
fn checksum(bytes: &[u8], block: usize) -> u64 {
    let (xor, sum) = bytes[block..block + 0x1ff8]
        .chunks_exact(8)
        .map(|word| u64::from_be_bytes(word.try_into().expect("eight bytes")))
        .fold((0_u64, 1_u64), |(xor, sum), word| {
            (xor ^ word, sum.wrapping_add(word))
        });
    xor ^ sum.wrapping_add(13)
}

fn block_valid(bytes: &[u8], block: usize) -> bool {
    let stored = &bytes[block + 0x1ff8..block + 0x2000];
    stored == checksum(bytes, block).to_be_bytes()
}

/// The first valid block is loaded; an edit is written to both.
fn layout_group() -> layout::Group {
    let candidates = [BLOCK, COPY]
        .into_iter()
        .map(|start| layout::Candidate {
            spans: vec![layout::Span {
                logical_offset: BLOCK,
                physical_offset: start,
                length: gamecube_card::BLOCK_SIZE,
            }],
            predicates: vec![Condition::new(move |save| Ok(block_valid(save, start)))],
            ..Default::default()
        })
        .collect();
    layout::Group {
        id: GROUP.into(),
        logical_offset: BLOCK,
        logical_length: gamecube_card::BLOCK_SIZE,
        copies: layout::Copies::Fixed { candidates },
        selection: layout::Selection::FirstValid,
        write: layout::WritePolicy::CloneSelectedToAll,
        empty: Vec::new(),
        empty_if_no_signature: false,
    }
}

fn slot_in_use(bytes: &[u8], slot: usize) -> bool {
    bytes[FIRST_SLOT + slot * STRIDE + IN_USE] != 0
}

fn slot_fields(slot: usize) -> impl Iterator<Item = FieldDefinition> {
    let number = slot + 1;
    let mut behavior = gamecube_card::when_active(move |bytes| slot_in_use(bytes, slot));
    behavior.group = Some(GROUP.into());
    STATS.iter().map(move |stat| {
        catalog_field(
            &format!("slot_{number}.fox.{}", stat.id),
            &format!("Slot {number} Fox {}", stat.label),
            FIRST_SLOT + slot * STRIDE + stat.offset,
            stat.storage,
        )
        .min(stat.range.0)
        .max(stat.range.1)
        .behavior(behavior.clone())
    })
}

fn cheat_fields() -> impl Iterator<Item = FieldDefinition> {
    (0..).zip(CHEATS).map(|(bit, (id, label))| {
        catalog_field(
            &format!("cheats.{id}"),
            &format!("{label} cheat unlocked"),
            UNLOCKED_CHEATS,
            Storage::Bit,
        )
        .bit(bit)
        .behavior(field::FieldBehavior {
            group: Some(GROUP.into()),
            ..Default::default()
        })
    })
}

fn byte(offset: usize) -> Scalar {
    Scalar {
        offset,
        storage: Storage::U8,
        mask: None,
    }
}

/// Refuses an edit that leaves `current` above `cap`. A pair the edit does not change passes.
fn capped(current: Scalar, cap: Scalar) -> Store {
    let held = current.clone();
    Store {
        when: None,
        destination: current,
        value: ReadValue::with_original(move |original, bytes| {
            let value = held.read(bytes)?;
            let limit = cap.read(bytes)?;
            let changed = value != held.read(original)? || limit != cap.read(original)?;
            if changed && value > limit {
                return Err(validation(
                    "save_resource_capacity",
                    "health, magic, and Bafomdads cannot be above their maximum",
                ));
            }
            Ok(value)
        }),
    }
}

/// Copies changed scarabs into the game bits, while Fox is the current character.
fn scarab_bits(slot: usize) -> Store {
    let base = FIRST_SLOT + slot * STRIDE;
    let bits = Scalar {
        offset: base + SCARAB_BITS,
        storage: Storage::U16Le,
        mask: None,
    };
    let held = bits.clone();
    Store {
        when: None,
        destination: bits,
        value: ReadValue::with_original(move |original, bytes| {
            let word = held.read(bytes)?;
            let scarabs = bytes[base + SCARABS];
            if scarabs == original[base + SCARABS]
                || bytes[base + CURRENT_CHARACTER] != FOX_CHARACTER
            {
                return Ok(word);
            }
            let mask = 0xff_i64 << SCARAB_SHIFT;
            Ok((word & !mask) | (i64::from(scarabs) << SCARAB_SHIFT))
        }),
    }
}

/// Turns off each cheat the edit locks, so it cannot stay switched on.
fn disable_locked_cheats() -> Store {
    Store {
        when: None,
        destination: byte(ENABLED_CHEATS),
        value: ReadValue::with_original(|original, bytes| {
            let locked = original[UNLOCKED_CHEATS] & !bytes[UNLOCKED_CHEATS];
            Ok(i64::from(bytes[ENABLED_CHEATS] & !locked))
        }),
    }
}

fn linked_stores() -> Vec<Store> {
    let mut stores = vec![disable_locked_cheats()];
    for slot in 0..SLOTS {
        let base = FIRST_SLOT + slot * STRIDE;
        let word = |offset| Scalar {
            offset: base + offset,
            storage: Storage::U16Be,
            mask: None,
        };
        stores.push(capped(byte(base + HEALTH), byte(base + MAX_HEALTH)));
        stores.push(capped(word(MAGIC), word(MAX_MAGIC)));
        stores.push(capped(
            byte(base + BAFOMDADS),
            byte(base + BAFOMDAD_CAPACITY),
        ));
        stores.push(scarab_bits(slot));
    }
    stores
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let fields = (0..SLOTS)
        .flat_map(slot_fields)
        .chain(cheat_fields())
        .collect();
    let mut game = gamecube_card::definition(&SPEC, fields);
    game.runtime.layout = Some(layout::Layout {
        groups: vec![layout_group()],
    });
    // These MUST run before the checksum words are recomputed.
    game.runtime.after_edit = linked_stores();
    gamecube_card::integrity(
        &mut game,
        &Region {
            code: "star_fox_adventures_checksum",
            message: "neither Star Fox Adventures save copy has a valid checksum",
            stored: &[(CHECKSUM, Storage::U32Be), (CHECKSUM + 4, Storage::U32Be)],
        },
        |_| true,
        |bytes| {
            let value = checksum(bytes, BLOCK);
            vec![(value >> 32) as u32, value as u32]
        },
    );
    build(vec![game], BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::gamecube_card::testing::{fixture, put, recognized};
    use super::*;

    const SLOT_1: usize = 0x2a90;
    const SLOT_3: usize = 0x2a90 + 2 * 0x6ec;

    /// The checksum as the game computes it, written out without iterator helpers.
    fn fix_block(bytes: &mut [u8], block: usize) {
        let mut xor = 0_u64;
        let mut sum = 1_u64;
        for index in 0..0x3ff {
            let mut word = 0_u64;
            for &byte in &bytes[block + index * 8..block + index * 8 + 8] {
                word = word << 8 | u64::from(byte);
            }
            xor ^= word;
            sum = sum.wrapping_add(word);
        }
        let value = xor ^ sum.wrapping_add(13);
        bytes[block + 0x1ff8..block + 0x2000].copy_from_slice(&value.to_be_bytes());
    }

    fn fix(bytes: &mut [u8]) {
        fix_block(bytes, 0x2040);
        fix_block(bytes, 0x4040);
    }

    /// Writes `values` into both save blocks at the same offsets, given for the first one.
    fn both(bytes: &mut [u8], values: &[(usize, usize, u32)]) {
        for &(offset, width, value) in values {
            put(bytes, offset, width, value);
            put(bytes, offset + 0x2000, width, value);
        }
    }

    /// Slots 1 and 3 are in use with Fox current; slot 2 is empty.
    fn save() -> Vec<u8> {
        let mut bytes = fixture(b"GSAE01", gamecube_card::file_size(3));
        for base in [SLOT_1, SLOT_3] {
            both(
                &mut bytes,
                &[
                    (base + 0x20, 1, 1),
                    (base + 0x21, 1, 1),
                    (base + 12, 1, 9),
                    (base + 13, 1, 12),
                    (base + 16, 2, 10),
                    (base + 18, 2, 25),
                    (base + 20, 1, 7),
                    (base + 21, 1, 2),
                    (base + 22, 1, 10),
                ],
            );
        }
        both(
            &mut bytes,
            &[
                (SLOT_1 + 0x6ec + 0x21, 1, 0),
                (0x3f67, 1, 0x05),
                (0x3f6b, 1, 0x05),
            ],
        );
        let block = bytes[0x2040..0x4040].to_vec();
        bytes[0x4040..].copy_from_slice(&block);
        fix(&mut bytes);
        bytes
    }

    fn run(bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        let (_, identity) = test_handler(schemas, 0);
        let input = SaveDetectionInput {
            bytes: bytes.to_vec(),
            selected_game: Some(identity.id),
            rom_sha1: None,
        };
        test_run(schemas, 0, &input, edits)
    }

    fn number(field: &str, value: u32) -> (&str, SaveValue) {
        (field, SaveValue::U32(value))
    }

    fn expected(save: &[u8], values: &[(usize, usize, u32)]) -> Vec<u8> {
        let mut bytes = save.to_vec();
        both(&mut bytes, values);
        fix(&mut bytes);
        bytes
    }

    /// The bit word after `scarabs` replaces bits 2 to 9 of what `bytes` holds.
    fn scarab_word(bytes: &[u8], base: usize, scarabs: u16) -> u32 {
        let at = base + 0x160;
        let word = u16::from_le_bytes([bytes[at], bytes[at + 1]]);
        let word = (word & !0x03fc) | (scarabs << 2);
        u32::from(word.swap_bytes())
    }

    #[test]
    fn each_field_writes_both_copies_at_its_literal_offset() {
        let save = save();
        for (id, offset, width, value) in [
            ("health", 12, 1, 1),
            ("max_health", 13, 1, 80),
            ("magic", 16, 2, 25),
            ("max_magic", 18, 2, 100),
            ("bafomdads", 21, 1, 10),
        ] {
            for (slot, base) in [(1, SLOT_1), (3, SLOT_3)] {
                let id = format!("slot_{slot}.fox.{id}");
                let output = run(&save, &[number(&id, value)]).unwrap();
                assert_eq!(
                    output,
                    expected(&save, &[(base + offset, width, value)]),
                    "{id}"
                );
            }
        }
        assert_eq!(run(&save, &[]).unwrap(), save);
    }

    #[test]
    fn scarabs_also_update_the_game_bits_only_while_fox_is_current() {
        let save = save();
        let edit = [number("slot_3.fox.scarabs", 200)];
        let bits = scarab_word(&save, SLOT_3, 200);
        assert_eq!(
            run(&save, &edit).unwrap(),
            expected(&save, &[(SLOT_3 + 20, 1, 200), (SLOT_3 + 0x160, 2, bits)])
        );
        let mut krystal = save;
        both(&mut krystal, &[(SLOT_3 + 0x20, 1, 0)]);
        fix(&mut krystal);
        assert_eq!(
            run(&krystal, &edit).unwrap(),
            expected(&krystal, &[(SLOT_3 + 20, 1, 200)])
        );
    }

    #[test]
    fn a_value_above_its_maximum_is_refused_unless_both_move() {
        let save = save();
        for (id, value, code) in [
            ("slot_1.fox.health", 13, "save_resource_capacity"),
            ("slot_1.fox.magic", 26, "save_resource_capacity"),
            ("slot_1.fox.max_health", 8, "save_resource_capacity"),
            ("slot_1.fox.bafomdads", 11, "save_value_range"),
        ] {
            assert_eq!(
                test_error_code(run(&save, &[number(id, value)])),
                code,
                "{id}"
            );
        }
        for edits in [
            [
                number("slot_1.fox.health", 20),
                number("slot_1.fox.max_health", 20),
            ],
            [
                number("slot_1.fox.max_health", 20),
                number("slot_1.fox.health", 20),
            ],
        ] {
            run(&save, &edits).unwrap();
        }
        let mut high = save.clone();
        both(&mut high, &[(SLOT_1 + 12, 1, 60)]);
        fix(&mut high);
        run(&high, &[number("slot_1.fox.magic", 5)]).unwrap();
        let mut small = save;
        both(&mut small, &[(SLOT_1 + 22, 1, 5)]);
        fix(&mut small);
        assert_eq!(
            test_error_code(run(&small, &[number("slot_1.fox.bafomdads", 6)])),
            "save_resource_capacity"
        );
    }

    #[test]
    fn locking_a_cheat_also_disables_it() {
        let save = save();
        let output = run(&save, &[("cheats.music_test", SaveValue::Bool(false))]).unwrap();
        assert_eq!(
            output,
            expected(&save, &[(0x3f67, 1, 0x01), (0x3f6b, 1, 0x01)])
        );
        let output = run(&save, &[("cheats.sepia_mode", SaveValue::Bool(true))]).unwrap();
        assert_eq!(output, expected(&save, &[(0x3f67, 1, 0x07)]));
    }

    #[test]
    fn an_empty_slot_is_not_editable() {
        assert!(run(&save(), &[number("slot_2.fox.scarabs", 1)]).is_err());
    }

    #[test]
    fn the_copy_replaces_a_damaged_block_and_two_damaged_blocks_are_refused() {
        let mut bytes = save();
        bytes[0x2100] ^= 0xff;
        let output = run(&bytes, &[number("slot_1.fox.magic", 3)]).unwrap();
        assert_eq!(output, expected(&save(), &[(SLOT_1 + 16, 2, 3)]));
        bytes[0x4100] ^= 0xff;
        assert!(!recognized(schemas, ID, &bytes));
        assert!(run(&bytes, &[]).is_err());
        for byte in [0x00, 0xff, 0xa5] {
            assert!(!recognized(
                schemas,
                ID,
                &vec![byte; gamecube_card::file_size(3)]
            ));
        }
    }
}
