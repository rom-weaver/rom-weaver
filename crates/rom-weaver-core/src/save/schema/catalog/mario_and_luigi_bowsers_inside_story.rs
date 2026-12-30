//! Mario & Luigi: Bowser's Inside Story.
//!
//! Each of the two files keeps two copies of 0x5F4 bytes, 0x7EC apart. Each copy ends with a
//! checksum. It is the ones' complement of the 16-bit word sum of the other bytes.
//!
//! Facts only, from `window.py` and `constants.py` in
//! <https://github.com/MnL-Modding/Cheatoglobin/tree/daa427311f50995b6cc2cff5fa96cf867157fb9a>.

use super::*;
use tracing::debug;

const SAVE_SIZE: usize = 0x2000;
const MAGIC: &[u8] = b"MLRPG3";
const SLOT_STARTS: [usize; 2] = [0x10, 0xfe8];
const SECOND_COPY: usize = 0x7ec;
const COPY_LENGTH: usize = 0x5f4;
const CHECKSUM: usize = 0x5f2;
const PLAYER_STRIDE: usize = 0x1c;
const MAXIMUM_HP: usize = 0x00;
const MAXIMUM_SP: usize = 0x02;
const HP: usize = 0x0c;
const SP: usize = 0x0e;
const LEVEL: usize = 0x10;
const EXPERIENCE: usize = 0x11;
const COINS: usize = 0x54;
const ITEMS: usize = 0x58;
const LEVEL_MAXIMUM: i64 = 99;
const STAT_MAXIMUM: i64 = 999;
const EXPERIENCE_MAXIMUM: i64 = 9_999_999;
const COINS_MAXIMUM: i64 = 999_999;
const ITEM_MAXIMUM: i64 = 99;
const PLAYERS: [&str; 3] = ["Mario", "Luigi", "Bowser"];
/// The stats in save order. Bowser's sixth stat is Horn, not Stache.
const STATS: [&str; 8] = [
    "Maximum HP",
    "Maximum SP",
    "POW",
    "DEF",
    "SPEED",
    "STACHE",
    "HP",
    "SP",
];
/// The item counts in save order. Empty names are unused items.
const ITEM_NAMES: [&str; 26] = [
    "Mushroom",
    "Super Mushroom",
    "Ultra Mushroom",
    "Max Mushroom",
    "Hot Drumstick",
    "Fiery Drumstick",
    "TNT Drumstick",
    "Nut",
    "Super Nut",
    "Ultra Nut",
    "Max Nut",
    "Syrup Jar",
    "Supersyrup Jar",
    "Ultrasyrup Jar",
    "Max Syrup Jar",
    "Star Candy",
    "1-Up Mushroom",
    "1-Up Deluxe",
    "Refreshing Herb",
    "",
    "Heart Bean",
    "Special Bean",
    "Power Bean",
    "Retry Clock",
    "",
    "",
];

/// The stored checksum that the bytes of the copy at `start` require.
fn checksum(bytes: &[u8], start: usize) -> u16 {
    let sum: u32 = bytes[start..start + CHECKSUM]
        .chunks_exact(2)
        .map(|word| u32::from(u16::from_le_bytes([word[0], word[1]])))
        .sum();
    0xffff - (sum % 0xffff) as u16
}

fn is_valid(bytes: &[u8], start: usize) -> bool {
    // The checksum of an erased copy matches its erased bytes.
    let copy = &bytes[start..start + COPY_LENGTH];
    if copy.iter().all(|&byte| byte == 0xff) {
        return false;
    }
    let stored = [bytes[start + CHECKSUM], bytes[start + CHECKSUM + 1]];
    stored == checksum(bytes, start).to_le_bytes()
}

fn has_valid_copy(bytes: &[u8]) -> bool {
    SLOT_STARTS
        .iter()
        .any(|&start| is_valid(bytes, start) || is_valid(bytes, start + SECOND_COPY))
}

/// MUST run after every other store. It leaves a slot without a valid copy as it is.
fn checksum_store(start: usize) -> rules::Store {
    valid_block_checksum_store(
        scalar(start + CHECKSUM, Storage::U16Le),
        move |original| is_valid(original, start),
        move |bytes| checksum(bytes, start).into(),
    )
}

/// Refuses HP or SP above its maximum in the slot at `start`.
fn point_limits(start: usize) -> impl Iterator<Item = rules::Store> {
    (0..PLAYERS.len()).flat_map(move |player| {
        let record = start + player * PLAYER_STRIDE;
        [(HP, MAXIMUM_HP), (SP, MAXIMUM_SP)].map(|(current, maximum)| {
            within_maximum(
                scalar(record + current, Storage::U16Le),
                scalar(record + maximum, Storage::U16Le),
                "save_points_above_maximum",
                "HP and SP cannot be above their maximum",
            )
        })
    })
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut runtime = recognized_runtime(rules::Check::new(
        "save_checksum",
        "the save has no Bowser's Inside Story file with a valid checksum",
        |bytes| bytes.starts_with(MAGIC) && has_valid_copy(bytes),
    ));
    runtime.verifies_checksums = true;
    runtime.layout = Some(layout::Layout {
        groups: SLOT_STARTS
            .iter()
            .enumerate()
            .map(|(slot, &start)| {
                backed_up_group(
                    format!("slot_{}", slot + 1),
                    &[start, start + SECOND_COPY],
                    COPY_LENGTH,
                    is_valid,
                )
            })
            .collect(),
    });
    runtime.recovery = Some(backed_up_recovery("Slot {slot}"));
    runtime.after_edit = SLOT_STARTS
        .into_iter()
        .flat_map(point_limits)
        .chain(SLOT_STARTS.map(checksum_store))
        .collect();
    let fields: Vec<_> = (0..SLOT_STARTS.len()).flat_map(slot_fields).collect();
    debug!(
        fields = fields.len(),
        "built Mario & Luigi: Bowser's Inside Story save schema"
    );
    let game = GameDefinition {
        description: "Edits the stats, level, and experience of Mario, Luigi, and Bowser, the \
            coins, and the item counts of both files in a raw 8 KiB save. A new level does not \
            change the stats. Gear, badges, attacks, and story progress stay unchanged. Requires \
            a game-made template."
            .into(),
        fields,
        runtime,
        ..GameDefinition::new(
            "mario-and-luigi-bowsers-inside-story".into(),
            "Mario & Luigi: Bowser's Inside Story".into(),
            "nintendo-ds".into(),
            SAVE_SIZE,
        )
    };
    build(vec![game], BTreeMap::new(), false)
}

fn slot_fields(slot: usize) -> Vec<FieldDefinition> {
    let start = SLOT_STARTS[slot];
    let number = slot + 1;
    let field = |id: String, label: String, offset: usize, storage: Storage| {
        catalog_field(
            &format!("slot_{number}.{id}"),
            &format!("Slot {number} {label}"),
            start + offset,
            storage,
        )
    };
    let mut fields = Vec::new();
    for (player, name) in PLAYERS.into_iter().enumerate() {
        let record = player * PLAYER_STRIDE;
        let prefix = id_part(name);
        fields.push(
            field(
                format!("{prefix}.level"),
                format!("{name} level"),
                record + LEVEL,
                Storage::U8,
            )
            .min(1)
            .max(LEVEL_MAXIMUM),
        );
        fields.push(
            field(
                format!("{prefix}.experience"),
                format!("{name} experience"),
                record + EXPERIENCE,
                Storage::U24Le,
            )
            .max(EXPERIENCE_MAXIMUM),
        );
        for (index, stat) in STATS.into_iter().enumerate() {
            let stat = match (player, stat) {
                (2, "STACHE") => "Horn",
                _ => stat,
            };
            fields.push(
                field(
                    format!("{prefix}.{}", id_part(stat)),
                    format!("{name} {stat}"),
                    record + index * 2,
                    Storage::U16Le,
                )
                .min(i64::from(index == 0))
                .max(STAT_MAXIMUM),
            );
        }
    }
    fields.push(field("coins".into(), "coins".into(), COINS, Storage::U32Le).max(COINS_MAXIMUM));
    for (index, name) in ITEM_NAMES.into_iter().enumerate() {
        if name.is_empty() {
            continue;
        }
        fields.push(
            field(
                format!("items.{}", id_part(name)),
                name.into(),
                ITEMS + index,
                Storage::U8,
            )
            .max(ITEM_MAXIMUM),
        );
    }
    // A file the game never wrote holds only zeros.
    let level = start + LEVEL;
    let behavior = field::FieldBehavior {
        group: Some(format!("slot_{number}")),
        present_when: Some(rules::Condition::new(move |bytes| Ok(bytes[level] != 0))),
        ..Default::default()
    };
    fields
        .into_iter()
        .map(|field| field.behavior(behavior.clone()))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Writes both copies of a slot with a checksum computed by end-around carry.
    fn write_slot(bytes: &mut [u8], start: usize, values: &[(usize, u8)]) {
        let mut copy = vec![0; COPY_LENGTH];
        for &(offset, value) in values {
            copy[offset] = value;
        }
        let mut sum = 0u32;
        for word in copy[..CHECKSUM].chunks_exact(2) {
            sum += u32::from(word[0]) + u32::from(word[1]) * 256;
            sum = (sum & 0xffff) + (sum >> 16);
        }
        let stored = 0xffff - if sum == 0xffff { 0 } else { sum as u16 };
        copy[CHECKSUM..].copy_from_slice(&stored.to_le_bytes());
        for base in [start, start + SECOND_COPY] {
            bytes[base..base + COPY_LENGTH].copy_from_slice(&copy);
        }
    }

    /// Mario at level 7 in file 1. File 2 is empty. 0x140 is a byte no field covers.
    const PLAYED: &[(usize, u8)] = &[
        (LEVEL, 7),
        (0x00, 100),
        (0x1c, 90),
        (0x38, 120),
        (LEVEL + 0x1c, 7),
        (LEVEL + 0x38, 6),
        (COINS, 5),
        (ITEMS, 3),
        (0x140, 0x5a),
    ];

    fn save(values: &[(usize, u8)]) -> Vec<u8> {
        let mut bytes = vec![0xff; SAVE_SIZE];
        bytes[..MAGIC.len()].copy_from_slice(MAGIC);
        write_slot(&mut bytes, 0x10, values);
        write_slot(&mut bytes, 0xfe8, &[]);
        bytes
    }

    fn with(offset: usize, value: &[u8]) -> Vec<u8> {
        let mut values = PLAYED.to_vec();
        values.extend(
            value
                .iter()
                .enumerate()
                .map(|(index, &byte)| (offset + index, byte)),
        );
        save(&values)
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
    fn an_erased_file_is_not_a_save() {
        let mut bytes = save(PLAYED);
        for start in [0xfe8, 0xfe8 + SECOND_COPY] {
            bytes[start..start + COPY_LENGTH].fill(0xff);
        }
        let values = test_values(schemas, 0, &bytes);
        assert!(values.keys().all(|id| id.starts_with("slot_1.")));
        for start in [0x10, 0x10 + SECOND_COPY] {
            bytes[start..start + COPY_LENGTH].fill(0xff);
        }
        assert_eq!(
            test_error_code(run(&bytes, "slot_1.coins", 1)),
            "save_checksum"
        );
    }

    #[test]
    fn hp_and_sp_stay_within_their_maximum() {
        // PLAYED holds Mario's maximum HP of 100 and no HP, SP, or maximum SP.
        for field in ["slot_1.mario.hp", "slot_1.mario.sp"] {
            assert_eq!(
                test_error_code(run(&save(PLAYED), field, 101)),
                "save_points_above_maximum",
                "{field}"
            );
        }
        assert!(run(&save(PLAYED), "slot_1.mario.hp", 100).is_ok());
        // HP already above the maximum stays when something else is edited.
        let over = with(0x0c, &[200]);
        let after = run(&over, "slot_1.coins", 9).unwrap();
        assert_eq!(after[0x10 + 0x0c], 200);
    }

    #[test]
    fn each_field_writes_its_literal_offset_up_to_its_maximum() {
        // Field, slot offset, width, minimum, maximum.
        for (field, offset, width, minimum, maximum) in [
            ("mario.level", 0x10, 1, 1, 99),
            ("mario.experience", 0x11, 3, 0, 9_999_999),
            ("mario.maximum_hp", 0x00, 2, 1, 999),
            ("mario.sp", 0x0e, 2, 0, 999),
            ("luigi.maximum_sp", 0x1e, 2, 0, 999),
            ("bowser.horn", 0x42, 2, 0, 999),
            ("bowser.level", 0x48, 1, 1, 99),
            ("coins", 0x54, 4, 0, 999_999),
            ("items.mushroom", 0x58, 1, 0, 99),
            ("items.retry_clock", 0x6f, 1, 0, 99),
        ] {
            let id = format!("slot_1.{field}");
            // Mario's maximum SP allows his SP to reach 999.
            let mut values = PLAYED.to_vec();
            values.extend([(0x02, 0xe7), (0x03, 0x03)]);
            let before = save(&values);
            let after = run(&before, &id, maximum).unwrap();
            let written = maximum.to_le_bytes();
            values.extend((offset..).zip(written[..width].iter().copied()));
            assert_eq!(after, save(&values), "{id}");
            assert!(run(&before, &id, maximum + 1).is_err(), "{id}");
            if minimum > 0 {
                assert!(run(&before, &id, minimum - 1).is_err(), "{id}");
            }
        }
    }

    #[test]
    fn current_values_change_nothing_and_an_empty_file_has_no_fields() {
        let before = save(PLAYED);
        let values = test_values(schemas, 0, &before);
        // Three players of 10 values, coins, and 23 items.
        assert_eq!(values.len(), 3 * 10 + 1 + 23);
        assert!(values.keys().all(|id| id.starts_with("slot_1")));
        let edits: Vec<_> = values
            .iter()
            .map(|(id, value)| (id.as_str(), value.clone()))
            .collect();
        assert_eq!(
            test_run(schemas, 0, &test_input(&before), &edits).unwrap(),
            before
        );
    }

    #[test]
    fn a_damaged_copy_is_replaced_and_an_empty_file_stays_as_it_is() {
        let mut damaged = save(PLAYED);
        damaged[0x10 + LEVEL] = 50;
        assert_eq!(
            test_values(schemas, 0, &damaged)["slot_1.mario.level"],
            SaveValue::U32(7)
        );
        assert_eq!(run(&damaged, "slot_1.coins", 9).unwrap(), with(COINS, &[9]));

        for fill in [0x00, 0xff, 0x33] {
            let mut bytes = save(PLAYED);
            bytes[0xfe8..0x1fc0].fill(fill);
            let after = run(&bytes, "slot_1.coins", 9).unwrap();
            assert_eq!(after[0xfe8..], bytes[0xfe8..], "fill {fill}");
        }
    }

    #[test]
    fn rejects_bad_checksums_magic_fill_and_size() {
        let valid = save(PLAYED);
        let mut no_checksum = valid.clone();
        for start in SLOT_STARTS {
            no_checksum[start + CHECKSUM] ^= 1;
            no_checksum[start + SECOND_COPY + CHECKSUM] ^= 1;
        }
        let mut wrong_magic = valid.clone();
        wrong_magic[5] = b'2';
        let repeated = [0x00, 0xff, 0xa5].map(|fill| vec![fill; SAVE_SIZE]);
        let sized = [
            valid[..SAVE_SIZE - 1].to_vec(),
            [valid.clone(), vec![0]].concat(),
        ];
        for bytes in [no_checksum, wrong_magic]
            .into_iter()
            .chain(repeated)
            .chain(sized)
        {
            assert!(run(&bytes, "slot_1.coins", 9).is_err());
        }
    }
}
