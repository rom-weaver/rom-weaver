//! Mega Man Battle Network, Battle Network 2, and Battle Network 3.
//!
//! Each game keeps one save. Its checksum is the byte sum of the save area without the checksum,
//! plus a number that depends on the game version.
//!
//! Layout and rules, facts only:
//! <https://github.com/vgperson/MMBNSaveEditor/tree/3611239b68a4d9bf7f34ec10655df981bb7ab299>
//! (`SaveData.cs`, `Program.cs`, `BN1Definitions.cs`, `BN2Definitions.cs`, `BN3Definitions.cs`).

use super::*;
use tracing::debug;

const SAVE_SIZE: usize = 0x8000;
const CHECKSUM_LENGTH: usize = 4;
const ZENNY_MAXIMUM: i64 = 9_999_999;
const BUG_FRAG_MAXIMUM: i64 = 9_999;
const BASE_HP_MINIMUM: i64 = 100;
const BASE_HP_MAXIMUM: i64 = 1_000;
const BUSTER_UPGRADE_MAXIMUM: i64 = 4;
const REGULAR_MEMORY_MAXIMUM: i64 = 50;
const SUBCHIP_LIMIT_MAXIMUM: i64 = 8;
const SUBCHIP_NAMES: [&str; 6] = [
    "MiniEnrg", "FullEnrg", "SneakRun", "Untrap", "LocEnemy", "Unlocker",
];

/// Where a game keeps its checksum and title.
#[derive(Clone, Copy, Debug)]
struct SaveArea {
    length: usize,
    checksum: usize,
    title: usize,
    title_text: &'static [u8],
    /// The number each version adds to the byte sum.
    addends: &'static [u32],
}

const FIRST: SaveArea = SaveArea {
    length: 0x2308,
    checksum: 0x3f0,
    title: 0x3fc,
    // The rest of the build date differs by region.
    title_text: b"ROCKMAN EXE 20010",
    addends: &[0x16],
};
const FIRST_HP: [usize; 2] = [0x22c, 0x22e];
const FIRST_BUSTER: usize = 0x224;

const SECOND: SaveArea = SaveArea {
    length: 0x3a78,
    checksum: 0x114c,
    title: 0x1198,
    title_text: b"ROCKMANEXE2 20011016",
    addends: &[0x16],
};
const SECOND_HP: [usize; 2] = [0x1130, 0x1132];
const SECOND_WORKING_HP: [usize; 2] = [0xde0, 0xde2];
const SECOND_BUSTER: usize = 0x1128;
const SECOND_STYLE: usize = 0xdc1;
const STYLE_MASK: u8 = 0x3f;
const HUB_STYLE: u8 = 0x28;

const THIRD: SaveArea = SaveArea {
    length: 0x57b0,
    checksum: 0x1dd8,
    title: 0x1e00,
    title_text: b"ROCKMANEXE3 20021002",
    // White Version, then Blue Version.
    addends: &[0x16, 0x22],
};
const THIRD_HP: [usize; 2] = [0x18a0, 0x18a2];
const THIRD_WORKING_HP: usize = 0x1dc4;

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(vec![first(), second(), third()], BTreeMap::new(), false)
}

fn first() -> GameDefinition {
    let mut game = game(
        "mega-man-battle-network",
        "Mega Man Battle Network",
        "Edits HP, zenny, and Mega Buster upgrades. Chips, folders, items, and story progress stay \
            unchanged. Requires a game-made template.",
        FIRST,
    );
    game.fields = hp_fields(FIRST_HP).into();
    game.fields.push(zenny_field(0x284));
    game.fields.extend(buster_fields(FIRST_BUSTER));
    game.runtime.after_edit = vec![hp_limit_store(FIRST_HP), checksum_store(FIRST)];
    finish(game)
}

fn second() -> GameDefinition {
    let mut game = game(
        "mega-man-battle-network-2",
        "Mega Man Battle Network 2",
        "Edits HP, zenny, Mega Buster upgrades, Regular Memory, and subchips. HP is hidden while \
            Hub Style, which halves it, is equipped. Chips, folders, items, and story progress stay \
            unchanged. Requires a game-made template.",
        SECOND,
    );
    game.fields = hp_fields(SECOND_HP).into();
    for field in &mut game.fields {
        field.behavior.present_when = Some(rules::Condition::new(|bytes| {
            Ok(bytes[SECOND_STYLE] & STYLE_MASK != HUB_STYLE)
        }));
    }
    game.fields.push(zenny_field(0xe34));
    game.fields.extend(buster_fields(SECOND_BUSTER));
    game.fields.push(
        catalog_field(
            "mega_man.regular_memory",
            "Regular Memory",
            0xdd7,
            Storage::U8,
        )
        .max(REGULAR_MEMORY_MAXIMUM),
    );
    game.fields.extend(subchip_fields(0xef0));
    game.runtime.after_edit = vec![hp_limit_store(SECOND_HP)];
    game.runtime.after_edit.extend(
        SECOND_HP
            .into_iter()
            .zip(SECOND_WORKING_HP)
            .map(|(source, copy)| copied_when_changed(source, copy)),
    );
    game.runtime
        .after_edit
        .extend(subchip_limit_stores(0xef0, 0xee5));
    game.runtime.after_edit.push(checksum_store(SECOND));
    finish(game)
}

fn third() -> GameDefinition {
    let mut game = game(
        "mega-man-battle-network-3",
        "Mega Man Battle Network 3",
        "Edits current HP, zenny, BugFrags, and subchips of White Version and Blue Version saves. \
            Maximum HP is read-only: the Navi Customizer sets it. Chips, folders, items, programs, \
            and story progress stay unchanged. Requires a game-made template.",
        THIRD,
    );
    let [current, maximum] = hp_fields(THIRD_HP);
    game.fields = vec![current, maximum.editable(false), zenny_field(0x18f4)];
    game.fields.push(
        catalog_field("items.bug_frags", "BugFrags", 0x18f8, Storage::U32Le).max(BUG_FRAG_MAXIMUM),
    );
    game.fields.extend(subchip_fields(0x1a30));
    game.runtime.after_edit = vec![
        hp_limit_store(THIRD_HP),
        copied_when_changed(THIRD_HP[0], THIRD_WORKING_HP),
    ];
    game.runtime
        .after_edit
        .extend(subchip_limit_stores(0x1a30, 0x1a25));
    game.runtime.after_edit.push(checksum_store(THIRD));
    finish(game)
}

fn game(id: &str, name: &str, description: &str, area: SaveArea) -> GameDefinition {
    let mut runtime = recognized_runtime(rules::Check::new(
        "mega_man_battle_network_save",
        "the save has no valid title and checksum",
        move |bytes| {
            bytes[area.title..].starts_with(area.title_text)
                && area.addends.contains(&checksum_addend(bytes, area))
        },
    ));
    runtime.verifies_checksums = true;
    GameDefinition {
        description: description.into(),
        padded_sizes: vec![PADDED_GBA_SRAM_SIZE],
        runtime,
        ..GameDefinition::new(id.into(), name.into(), "gba".into(), SAVE_SIZE)
    }
}

fn finish(game: GameDefinition) -> GameDefinition {
    debug!(
        game = game.id,
        fields = game.fields.len(),
        "built Mega Man Battle Network save schema"
    );
    game
}

fn byte_sum(bytes: &[u8], area: SaveArea) -> u32 {
    let sum = |range: std::ops::Range<usize>| -> u32 {
        bytes[range].iter().map(|&byte| u32::from(byte)).sum()
    };
    sum(0..area.checksum) + sum(area.checksum + CHECKSUM_LENGTH..area.length)
}

fn checksum_addend(bytes: &[u8], area: SaveArea) -> u32 {
    layout::read_u32(bytes, area.checksum).wrapping_sub(byte_sum(bytes, area))
}

/// MUST run after every other store.
fn checksum_store(area: SaveArea) -> rules::Store {
    rules::Store {
        when: None,
        destination: rules::Scalar {
            offset: area.checksum,
            storage: Storage::U32Le,
            mask: None,
        },
        value: rules::ReadValue::with_original(move |original, bytes| {
            Ok(i64::from(
                byte_sum(bytes, area).wrapping_add(checksum_addend(original, area)),
            ))
        }),
    }
}

fn scalar(offset: usize, storage: Storage) -> rules::Scalar {
    rules::Scalar {
        offset,
        storage,
        mask: None,
    }
}

fn hp_fields([current, maximum]: [usize; 2]) -> [FieldDefinition; 2] {
    [
        catalog_field("mega_man.hp", "HP", current, Storage::U16Le).min(1),
        catalog_field("mega_man.maximum_hp", "Maximum HP", maximum, Storage::U16Le)
            .min(BASE_HP_MINIMUM)
            .max(BASE_HP_MAXIMUM),
    ]
}

fn zenny_field(offset: usize) -> FieldDefinition {
    catalog_field("items.zenny", "Zenny", offset, Storage::U32Le).max(ZENNY_MAXIMUM)
}

fn buster_fields(offset: usize) -> impl Iterator<Item = FieldDefinition> {
    ["Attack", "Rapid", "Charge"]
        .into_iter()
        .enumerate()
        .map(move |(index, name)| {
            catalog_field(
                &format!("mega_buster.{}", id_part(name)),
                &format!("{name} upgrades"),
                offset + index,
                Storage::U8,
            )
            .max(BUSTER_UPGRADE_MAXIMUM)
        })
}

fn subchip_fields(offset: usize) -> impl Iterator<Item = FieldDefinition> {
    SUBCHIP_NAMES
        .into_iter()
        .enumerate()
        .map(move |(index, name)| {
            catalog_field(
                &format!("subchip.{}", id_part(name)),
                name,
                offset + index,
                Storage::U8,
            )
            .max(SUBCHIP_LIMIT_MAXIMUM)
        })
}

fn hp_limit_store([current, maximum]: [usize; 2]) -> rules::Store {
    limit_store(
        scalar(current, Storage::U16Le),
        scalar(maximum, Storage::U16Le),
        "save_hp_above_maximum",
        "HP cannot be above the maximum HP",
    )
}

/// The SubMem count at `limit` is how many of each subchip Mega Man can carry.
fn subchip_limit_stores(offset: usize, limit: usize) -> impl Iterator<Item = rules::Store> {
    (0..SUBCHIP_NAMES.len()).map(move |index| {
        limit_store(
            scalar(offset + index, Storage::U8),
            scalar(limit, Storage::U8),
            "save_subchip_limit",
            "the save cannot hold that many of a subchip",
        )
    })
}

/// Rejects an edit that leaves `value` above `limit`. A stored higher value stays until either is
/// edited.
fn limit_store(
    value: rules::Scalar,
    limit: rules::Scalar,
    code: &'static str,
    message: &'static str,
) -> rules::Store {
    rules::Store {
        when: None,
        destination: value.clone(),
        value: rules::ReadValue::with_original(move |original, bytes| {
            let after = (value.read(bytes)?, limit.read(bytes)?);
            let before = (value.read(original)?, limit.read(original)?);
            if after.0 > after.1 && after != before {
                return Err(validation(code, message));
            }
            Ok(after.0)
        }),
    }
}

/// Writes an edited 16-bit value to its working copy too.
fn copied_when_changed(source: usize, copy: usize) -> rules::Store {
    let source = scalar(source, Storage::U16Le);
    let copy = scalar(copy, Storage::U16Le);
    rules::Store {
        when: None,
        destination: copy.clone(),
        value: rules::ReadValue::with_original(move |original, bytes| {
            let value = source.read(bytes)?;
            if value == source.read(original)? {
                copy.read(bytes)
            } else {
                Ok(value)
            }
        }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Writes `values` and the title into a zeroed save, then a checksum of the sum plus `addend`.
    fn save(
        title: (usize, &[u8]),
        checksum: usize,
        addend: u32,
        values: &[(usize, &[u8])],
    ) -> Vec<u8> {
        let mut bytes = vec![0; 0x8000];
        for &(offset, value) in values.iter().chain([&title]) {
            bytes[offset..offset + value.len()].copy_from_slice(value);
        }
        // Bytes past the save area are not part of the sum.
        bytes[0x7fff] = 0x55;
        let sum: u32 = bytes[..0x7fff].iter().map(|&byte| u32::from(byte)).sum();
        bytes[checksum..checksum + 4].copy_from_slice(&(sum + addend).to_le_bytes());
        bytes
    }

    // 580 of 580 HP, 16,530 zenny, and Attack, Rapid, and Charge upgrades of 4, 3, and 2.
    fn first_save() -> Vec<u8> {
        save(
            (0x3fc, b"ROCKMAN EXE 20010727"),
            0x3f0,
            0x16,
            &[
                (0x22c, &[0x44, 0x02, 0x44, 0x02]),
                (0x284, &[0x92, 0x40, 0, 0]),
                (0x224, &[4, 3, 2]),
            ],
        )
    }

    // 820 of 820 HP, 7 SubMem, 5 MiniEnrg, 43 MB, and `style`.
    fn second_save(style: u8, working_hp: [u8; 4]) -> Vec<u8> {
        save(
            (0x1198, b"ROCKMANEXE2 20011016"),
            0x114c,
            0x16,
            &[
                (0xdc1, &[style]),
                (0xdd7, &[43]),
                (0xde0, &working_hp),
                (0xee5, &[7]),
                (0xef0, &[5]),
                (0x1130, &[0x34, 0x03, 0x34, 0x03]),
            ],
        )
    }

    // 120 of 820 HP, 309 BugFrags, 8 SubMem, and 2 Unlocker.
    fn third_save(addend: u32) -> Vec<u8> {
        save(
            (0x1e00, b"ROCKMANEXE3 20021002"),
            0x1dd8,
            addend,
            &[
                (0x18a0, &[0x78, 0, 0x34, 0x03]),
                (0x18f8, &[0x35, 0x01, 0, 0]),
                (0x1a25, &[8]),
                (0x1a35, &[2]),
                (0x1dc4, &[0x78, 0]),
            ],
        )
    }

    fn run(index: usize, bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, index, &test_input(bytes), edits)
    }

    fn changes(before: &[u8], after: &[u8]) -> Vec<(usize, u8)> {
        assert_eq!(before.len(), after.len());
        let pairs = before.iter().zip(after).enumerate();
        pairs
            .filter(|(_, (before, after))| before != after)
            .map(|(offset, (_, &after))| (offset, after))
            .collect()
    }

    type ExpectedFields = &'static [(&'static str, u32)];

    #[test]
    fn reads_each_game() {
        let expected: [(usize, Vec<u8>, ExpectedFields); 3] = [
            (
                0,
                first_save(),
                &[
                    ("mega_man.hp", 580),
                    ("mega_man.maximum_hp", 580),
                    ("items.zenny", 16_530),
                    ("mega_buster.attack", 4),
                    ("mega_buster.rapid", 3),
                    ("mega_buster.charge", 2),
                ],
            ),
            (
                1,
                second_save(0x8a, [0x34, 0x03, 0x34, 0x03]),
                &[
                    ("mega_man.hp", 820),
                    ("mega_man.regular_memory", 43),
                    ("subchip.minienrg", 5),
                ],
            ),
            (
                2,
                third_save(0x16),
                &[
                    ("mega_man.hp", 120),
                    ("mega_man.maximum_hp", 820),
                    ("items.bug_frags", 309),
                    ("subchip.unlocker", 2),
                ],
            ),
        ];
        for (index, bytes, fields) in expected {
            let values = test_values(schemas, index, &bytes);
            for &(id, value) in fields {
                assert_eq!(values[id], SaveValue::U32(value), "game {index}, {id}");
            }
        }
    }

    #[test]
    fn an_edit_updates_only_its_value_and_the_checksum() {
        let before = first_save();
        // One byte rises by 1, so the sum does too.
        let after = run(0, &before, &[("items.zenny", SaveValue::U32(16_531))]).unwrap();
        assert_eq!(
            changes(&before, &after),
            [(0x284, 0x93), (0x3f0, before[0x3f0] + 1)]
        );
    }

    #[test]
    fn both_versions_of_the_third_game_keep_their_checksum_rule() {
        for addend in [0x16, 0x22] {
            let before = third_save(addend);
            let after = run(2, &before, &[("mega_man.hp", SaveValue::U32(121))]).unwrap();
            assert_eq!(
                changes(&before, &after),
                [(0x18a0, 0x79), (0x1dc4, 0x79), (0x1dd8, before[0x1dd8] + 2)]
            );
        }
        assert!(run(2, &third_save(0x17), &[]).is_err());
    }

    #[test]
    fn working_hp_follows_an_edit_and_hides_with_hub_style() {
        let before = second_save(0x8a, [0x34, 0x03, 0x34, 0x03]);
        let after = run(1, &before, &[("mega_man.maximum_hp", SaveValue::U32(821))]).unwrap();
        assert_eq!(
            (after[0xde0], after[0xde2], after[0x1132]),
            (0x34, 0x35, 0x35)
        );

        // Hub Style with an element in the high bits.
        let hub = second_save(0xa8, [0x9a, 0x01, 0x9a, 0x01]);
        assert!(!test_values(schemas, 1, &hub).contains_key("mega_man.hp"));
        let after = run(1, &hub, &[("items.zenny", SaveValue::U32(1))]).unwrap();
        assert_eq!(after[0xde0..0xde4], [0x9a, 0x01, 0x9a, 0x01]);
    }

    #[test]
    fn rejects_a_save_with_another_title() {
        let mut bytes = first_save();
        // Swapped letters keep the byte sum, so only the title is wrong.
        bytes.swap(0x3fc, 0x3fd);
        assert!(run(0, &bytes, &[]).is_err());
    }

    #[test]
    fn rejects_amounts_above_what_the_save_can_hold() {
        let second = second_save(0, [0x34, 0x03, 0x34, 0x03]);
        for (index, bytes, field, value) in [
            (0, first_save(), "mega_man.hp", 581),
            (1, second.clone(), "subchip.untrap", 8),
            (2, third_save(0x16), "mega_man.hp", 821),
        ] {
            assert!(
                run(index, &bytes, &[(field, SaveValue::U32(value))]).is_err(),
                "{field}"
            );
            assert!(
                run(index, &bytes, &[(field, SaveValue::U32(value - 1))]).is_ok(),
                "{field}"
            );
        }
        for (index, bytes, field, value) in [
            (0, first_save(), "items.zenny", 10_000_000),
            (0, first_save(), "mega_man.maximum_hp", 1_001),
            // The third game's maximum HP is read-only.
            (2, third_save(0x16), "mega_man.maximum_hp", 840),
        ] {
            assert!(
                run(index, &bytes, &[(field, SaveValue::U32(value))]).is_err(),
                "{field}"
            );
        }
        // A stored amount above the limit does not block other edits.
        let mut over = second;
        over[0x1130] = 0x35;
        over[0x114c] += 1;
        assert!(run(1, &over, &[("items.zenny", SaveValue::U32(1))]).is_ok());
    }
}
