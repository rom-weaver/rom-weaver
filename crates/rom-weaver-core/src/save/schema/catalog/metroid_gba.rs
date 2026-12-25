//! Metroid Fusion and Metroid: Zero Mission.
//!
//! Both games keep three files and a backup copy of each. A record starts with a 16-byte marker,
//! the 32-bit sum of all its words, and the complement of that sum. The game loads the first copy
//! and falls back to the backup when the marker or the sum is wrong.
//!
//! Layout and rules, facts only:
//! - Fusion: <https://github.com/metroidret/mf/tree/0a550c45e963108982a7a277fed301ed3d9b94ba>
//!   (`asm/disasm_0x0807eea4.s` `SramWrite_ToEwram`, `src/data/sram_pointers.c`,
//!   `include/structs/samus.h`, `include/constants/samus.h`).
//! - Zero Mission: <https://github.com/metroidret/mzm/tree/900e72e58684add737110a9244e75a71128e6d42>
//!   (`src/save_file.c`, `include/structs/save_file.h`, `src/data/block_data.c`,
//!   `src/menus/status_screen.c`). Offsets use the original compiler's 4-byte struct alignment.

use super::*;
use tracing::debug;

const SAVE_SIZE: usize = 0x8000;
// SharkPort exports store the 32 KiB of SRAM in a 64 KiB payload.
const PADDED_SIZE: usize = 0x10000;
const MARKER_LENGTH: usize = 16;
const CHECKSUM: usize = 0x10;
const COMPLEMENT: usize = 0x14;
// Zero until the first save after the intro. Until then the game does not load the file's equipment.
const HAS_SAVED: usize = 0x1c;

const STARTING_ENERGY: i64 = 99;

/// Where one game keeps its files, and the markers that identify them.
#[derive(Clone, Copy)]
struct Records {
    marker: &'static [u8; MARKER_LENGTH],
    length: usize,
    /// The first copy and the backup of each file.
    files: [[usize; 2]; 3],
}

const FUSION: Records = Records {
    marker: b"MetroidEpisode4A",
    length: 0x1200,
    files: [[0x200, 0x1400], [0x2600, 0x3800], [0x4a00, 0x5c00]],
};

const ZERO_MISSION: Records = Records {
    marker: b"ZERO_MISSION_010",
    length: 0x1220,
    files: [[0x80, 0x36e0], [0x12a0, 0x4900], [0x24c0, 0x5b20]],
};

/// An amount the game keeps as a current value and a maximum.
struct Supply {
    id: &'static str,
    label: &'static str,
    current: usize,
    maximum: usize,
    storage: Storage,
    lowest: i64,
    highest: i64,
}

const fn supply(
    (id, label): (&'static str, &'static str),
    (current, maximum, storage): (usize, usize, Storage),
    (lowest, highest): (i64, i64),
) -> Supply {
    Supply {
        id,
        label,
        current,
        maximum,
        storage,
        lowest,
        highest,
    }
}

type Ability = (&'static str, &'static str, u8);

const FUSION_TIME: usize = 0xe4;
const FUSION_SUPPLIES: [Supply; 3] = [
    supply(
        ("energy", "energy"),
        (0xc4, 0xc6, Storage::U16Le),
        (STARTING_ENERGY, 2099),
    ),
    supply(
        ("missiles", "missiles"),
        (0xc8, 0xca, Storage::U16Le),
        (0, 255),
    ),
    supply(
        ("power_bombs", "power bombs"),
        (0xcc, 0xcd, Storage::U8),
        (0, 254),
    ),
];
const FUSION_ABILITIES: [(usize, &[Ability]); 3] = [
    (
        0xce,
        &[
            ("charge_beam", "Charge Beam", 0),
            ("wide_beam", "Wide Beam", 1),
            ("plasma_beam", "Plasma Beam", 2),
            ("wave_beam", "Wave Beam", 3),
            ("ice_beam", "Ice Beam", 4),
        ],
    ),
    (
        0xcf,
        &[
            ("missiles", "Missiles", 0),
            ("super_missiles", "Super Missiles", 1),
            ("ice_missiles", "Ice Missiles", 2),
            ("diffusion_missiles", "Diffusion Missiles", 3),
            ("bombs", "Bombs", 4),
            ("power_bombs", "Power Bombs", 5),
        ],
    ),
    (
        0xd0,
        &[
            ("high_jump", "Hi-Jump", 0),
            ("speed_booster", "Speed Booster", 1),
            ("space_jump", "Space Jump", 2),
            ("screw_attack", "Screw Attack", 3),
            ("varia_suit", "Varia Suit", 4),
            ("gravity_suit", "Gravity Suit", 5),
            ("morph_ball", "Morph Ball", 6),
        ],
    ),
];

const ZERO_TIME: usize = 0x1fc;
const ZERO_DIFFICULTY: usize = 0x3c;
const ZERO_HARD: u8 = 2;
const ZERO_SUIT: usize = 0x1ae;
const ZERO_FULLY_POWERED: u8 = 1;
const ZERO_SUITLESS: u8 = 2;
const ZERO_BEAMS: usize = 0x1a8;
const ZERO_BEAMS_ACTIVE: usize = 0x1a9;
const ZERO_SUIT_ITEMS: usize = 0x1aa;
const ZERO_SUIT_ITEMS_ACTIVE: usize = 0x1ab;
// The game keeps Plasma Beam, Space Jump, and Gravity Suit off until Samus is fully powered.
const ZERO_UNKNOWN_BEAMS: u8 = 1 << 3;
const ZERO_UNKNOWN_SUIT_ITEMS: u8 = (1 << 2) | (1 << 5);
const ZERO_SUPPLIES: [Supply; 4] = [
    supply(
        ("energy", "energy"),
        (0x1a2, 0x19c, Storage::U16Le),
        (STARTING_ENERGY, 1299),
    ),
    supply(
        ("missiles", "missiles"),
        (0x1a4, 0x19e, Storage::U16Le),
        (0, 250),
    ),
    supply(
        ("super_missiles", "super missiles"),
        (0x1a6, 0x1a0, Storage::U8),
        (0, 30),
    ),
    supply(
        ("power_bombs", "power bombs"),
        (0x1a7, 0x1a1, Storage::U8),
        (0, 18),
    ),
];
// Maximums in Hard, where each tank holds less, in the order of `ZERO_SUPPLIES`.
const ZERO_HARD_LIMITS: [i64; 4] = [699, 100, 15, 9];
const ZERO_ABILITIES: [(usize, &[Ability]); 2] = [
    (
        ZERO_BEAMS,
        &[
            ("long_beam", "Long Beam", 0),
            ("ice_beam", "Ice Beam", 1),
            ("wave_beam", "Wave Beam", 2),
            ("plasma_beam", "Plasma Beam", 3),
            ("charge_beam", "Charge Beam", 4),
            ("bombs", "Bombs", 7),
        ],
    ),
    (
        ZERO_SUIT_ITEMS,
        &[
            ("high_jump", "Hi-Jump", 0),
            ("speed_booster", "Speed Booster", 1),
            ("space_jump", "Space Jump", 2),
            ("screw_attack", "Screw Attack", 3),
            ("varia_suit", "Varia Suit", 4),
            ("gravity_suit", "Gravity Suit", 5),
            ("morph_ball", "Morph Ball", 6),
            ("power_grip", "Power Grip", 7),
        ],
    ),
];

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(vec![fusion(), zero_mission()], BTreeMap::new(), false)
}

fn fusion() -> GameDefinition {
    let mut game = game(
        ("metroid-fusion", "Metroid Fusion"),
        FUSION,
        "Edits energy, missiles, power bombs, abilities, and game time in the three files. An \
            edit writes both copies of the file. Story progress, doors, and collected tanks are \
            separate and stay unchanged, so an added ability does not advance the story.",
    );
    for file in 0..FUSION.files.len() {
        let slot = Slot::new(FUSION, file);
        for supply in &FUSION_SUPPLIES {
            slot.add_supply(&mut game, supply, |_| None);
        }
        for (offset, abilities) in FUSION_ABILITIES {
            slot.add_abilities(&mut game, offset, abilities);
        }
        slot.add_time(&mut game, FUSION_TIME);
        slot.add_checksum(&mut game);
    }
    debug!(
        fields = game.fields.len(),
        "built Metroid Fusion save schema"
    );
    game
}

fn zero_mission() -> GameDefinition {
    let mut game = game(
        ("metroid-zero-mission", "Metroid: Zero Mission"),
        ZERO_MISSION,
        "Edits energy, missiles, super missiles, power bombs, abilities, and game time in the \
            three files. An edit writes both copies of the file. Hard has lower maximums. Plasma \
            Beam, Space Jump, and Gravity Suit stay inactive until Samus is fully powered, as in \
            the game. Events, doors, and collected tanks stay unchanged.",
    );
    for file in 0..ZERO_MISSION.files.len() {
        let slot = Slot::new(ZERO_MISSION, file);
        for (supply, hard) in ZERO_SUPPLIES.iter().zip(ZERO_HARD_LIMITS) {
            let difficulty = slot.base + ZERO_DIFFICULTY;
            slot.add_supply(&mut game, supply, move |bytes| {
                (bytes[difficulty] == ZERO_HARD).then_some(hard)
            });
        }
        for (offset, abilities) in ZERO_ABILITIES {
            slot.add_abilities(&mut game, offset, abilities);
        }
        let suit = slot.base + ZERO_SUIT;
        for (owned, active, unknown) in [
            (ZERO_BEAMS, ZERO_BEAMS_ACTIVE, ZERO_UNKNOWN_BEAMS),
            (
                ZERO_SUIT_ITEMS,
                ZERO_SUIT_ITEMS_ACTIVE,
                ZERO_UNKNOWN_SUIT_ITEMS,
            ),
        ] {
            let (owned, active) = (slot.base + owned, slot.base + active);
            game.runtime.after_edit.push(byte_store_from_original(
                active,
                None,
                move |original, bytes| {
                    let changed = original[owned] ^ bytes[owned];
                    let usable = match bytes[suit] {
                        ZERO_FULLY_POWERED => 0xff,
                        ZERO_SUITLESS => 0,
                        _ => !unknown,
                    };
                    let kept = original[active] & !changed;
                    Ok(i64::from(kept | (bytes[owned] & changed & usable)))
                },
            ));
        }
        slot.add_time(&mut game, ZERO_TIME);
        slot.add_checksum(&mut game);
    }
    debug!(fields = game.fields.len(), "built Zero Mission save schema");
    game
}

fn game((id, name): (&str, &str), records: Records, description: &str) -> GameDefinition {
    let mut runtime = recognized_runtime(rules::Check::new(
        "metroid_save",
        "no file has a valid marker and checksum",
        move |bytes| {
            records
                .files
                .iter()
                .any(|&[first, _]| is_valid(bytes, first, records))
        },
    ));
    runtime.verifies_checksums = true;
    runtime.recovery = Some(backed_up_recovery("File {slot}"));
    runtime.layout = Some(layout::Layout {
        groups: (0..records.files.len())
            .map(|file| Slot::new(records, file).group())
            .collect(),
    });
    GameDefinition {
        description: format!("{description} Requires a game-made template."),
        padded_sizes: vec![PADDED_SIZE],
        runtime,
        ..GameDefinition::new(id.into(), name.into(), "gba".into(), SAVE_SIZE)
    }
}

/// Sum of the record's words with the stored sum read as zero and its complement as all ones.
fn record_checksum(bytes: &[u8], start: usize, length: usize) -> u32 {
    (0..length).step_by(4).fold(0_u32, |sum, offset| {
        sum.wrapping_add(match offset {
            CHECKSUM => 0,
            COMPLEMENT => u32::MAX,
            _ => layout::read_u32(bytes, start + offset),
        })
    })
}

fn is_valid(bytes: &[u8], start: usize, records: Records) -> bool {
    let checksum = layout::read_u32(bytes, start + CHECKSUM);
    &bytes[start..start + MARKER_LENGTH] == records.marker
        && layout::read_u32(bytes, start + COMPLEMENT) == !checksum
        && checksum == record_checksum(bytes, start, records.length)
}

/// One of the three files. Fields use the offsets of its first copy.
struct Slot {
    records: Records,
    number: usize,
    base: usize,
}

impl Slot {
    fn new(records: Records, file: usize) -> Self {
        Self {
            records,
            number: file + 1,
            base: records.files[file][0],
        }
    }

    fn group_id(&self) -> String {
        format!("file_{}", self.number)
    }

    fn group(&self) -> layout::Group {
        let records = self.records;
        backed_up_group(
            self.group_id(),
            &records.files[self.number - 1],
            records.length,
            move |bytes, start| is_valid(bytes, start, records),
        )
    }

    fn field(&self, id: &str, label: &str, offset: usize, storage: Storage) -> FieldDefinition {
        let mut field = catalog_field(
            &format!("file_{}.{id}", self.number),
            &format!("File {} {label}", self.number),
            self.base + offset,
            storage,
        );
        field.behavior.group = Some(self.group_id());
        let has_saved = self.base + HAS_SAVED;
        field.behavior.present_when =
            Some(rules::Condition::new(
                move |bytes| Ok(bytes[has_saved] != 0),
            ));
        field
    }

    /// Adds the current and maximum fields. An edit cannot leave more than the maximum, or raise the
    /// maximum above the tanks in the game; `limit` returns a lower limit when the save has one.
    fn add_supply(
        &self,
        game: &mut GameDefinition,
        supply: &Supply,
        limit: impl Fn(&[u8]) -> Option<i64> + Send + Sync + 'static,
    ) {
        let &Supply {
            id,
            label,
            current,
            maximum,
            storage,
            lowest,
            highest,
        } = supply;
        game.fields.push(
            self.field(&format!("{id}.current"), label, current, storage)
                .min(i64::from(lowest > 0))
                .max(highest),
        );
        game.fields.push(
            self.field(
                &format!("{id}.maximum"),
                &format!("maximum {label}"),
                maximum,
                storage,
            )
            .min(lowest)
            .max(highest),
        );
        let scalar = |offset| rules::Scalar {
            offset: self.base + offset,
            storage,
            mask: None,
        };
        let (current, maximum) = (scalar(current), scalar(maximum));
        game.runtime.after_edit.push(rules::Store {
            when: None,
            destination: maximum.clone(),
            value: rules::ReadValue::with_original(move |original, bytes| {
                let [held, most] = [current.read(bytes)?, maximum.read(bytes)?];
                let most_before = maximum.read(original)?;
                if most != most_before && limit(bytes).is_some_and(|limit| most > limit) {
                    return Err(validation(
                        "save_supply_limit",
                        "the maximum is above what the tanks hold in this difficulty",
                    ));
                }
                if held > most && (held, most) != (current.read(original)?, most_before) {
                    return Err(validation(
                        "save_supply_above_maximum",
                        "the current amount cannot be above the maximum",
                    ));
                }
                Ok(most)
            }),
        });
    }

    fn add_abilities(&self, game: &mut GameDefinition, offset: usize, abilities: &[Ability]) {
        game.fields
            .extend(abilities.iter().map(|&(id, label, bit)| {
                self.field(&format!("ability.{id}"), label, offset, Storage::Bit)
                    .bit(bit)
            }));
    }

    /// The timer is one byte each for hours, minutes, seconds, and frames.
    fn add_time(&self, game: &mut GameDefinition, offset: usize) {
        let parts = [("hours", 99), ("minutes", 59), ("seconds", 59)];
        game.fields
            .extend(parts.iter().enumerate().map(|(index, &(part, highest))| {
                self.field(
                    &format!("time.{part}"),
                    &format!("game time, {part}"),
                    offset + index,
                    Storage::U8,
                )
                .max(highest)
            }));
    }

    /// Runs after every other store of the file. A record that was damaged before the edit keeps its
    /// bytes, so an edit of another file cannot make it look valid.
    fn add_checksum(&self, game: &mut GameDefinition) {
        let (base, records) = (self.base, self.records);
        for (offset, mask) in [(CHECKSUM, 0), (COMPLEMENT, u32::MAX)] {
            game.runtime.after_edit.push(rules::Store {
                when: None,
                destination: rules::Scalar {
                    offset: base + offset,
                    storage: Storage::U32Le,
                    mask: None,
                },
                value: rules::ReadValue::with_original(move |original, bytes| {
                    Ok(i64::from(if is_valid(original, base, records) {
                        record_checksum(bytes, base, records.length) ^ mask
                    } else {
                        layout::read_u32(bytes, base + offset)
                    }))
                }),
            });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // Positions in `schemas()`.
    const FUSION_GAME: usize = 0;
    const ZERO_GAME: usize = 1;

    fn put(bytes: &mut [u8], at: usize, value: &[u8]) {
        bytes[at..at + value.len()].copy_from_slice(value);
    }

    // Sums the words as the games do: with the stored sum at 0 and its complement at -1.
    fn seal(record: &mut [u8]) {
        put(record, 0x10, &[0, 0, 0, 0, 0xff, 0xff, 0xff, 0xff]);
        let (mut sum, mut at) = (0_u32, 0);
        while at < record.len() {
            sum = sum.wrapping_add(u32::from_le_bytes(record[at..at + 4].try_into().unwrap()));
            at += 4;
        }
        put(record, 0x10, &sum.to_le_bytes());
        put(record, 0x14, &(!sum).to_le_bytes());
    }

    // Files 1 and 2 are used, file 3 is erased (0xff), as in a real save.
    fn save(records: [(usize, usize); 2], record: Vec<u8>) -> Vec<u8> {
        let mut bytes = vec![0xff; 0x8000];
        for (first, backup) in records {
            put(&mut bytes, first, &record);
            put(&mut bytes, backup, &record);
        }
        bytes
    }

    fn fusion_save() -> Vec<u8> {
        let mut record = vec![0; 0x1200];
        put(&mut record, 0, b"MetroidEpisode4A");
        record[0x1c] = 1;
        // 1299 of 1399 energy, 160 of 165 missiles, 10 of 26 power bombs, then ability bytes.
        put(&mut record, 0xc4, &[0x13, 0x05, 0x77, 0x05, 160, 0, 165, 0]);
        put(&mut record, 0xcc, &[10, 26, 0x0f, 0x3f, 0x7f, 4, 127, 0]);
        put(&mut record, 0xe4, &[2, 47, 5, 44]);
        seal(&mut record);
        save([(0x200, 0x1400), (0x2600, 0x3800)], record)
    }

    fn zero_record(difficulty: u8, suit: u8) -> Vec<u8> {
        let mut record = vec![0; 0x1220];
        put(&mut record, 0, b"ZERO_MISSION_010");
        record[0x1c] = 1;
        record[0x3c] = difficulty;
        // Maximums, then current amounts, then owned and active abilities.
        put(&mut record, 0x19c, &[0x57, 0x02, 80, 0, 8, 4]);
        put(&mut record, 0x1a2, &[0xf3, 0x01, 70, 0, 6, 2]);
        put(&mut record, 0x1a8, &[0x11, 0x01, 0x40, 0x40, 15, 0, suit]);
        put(&mut record, 0x1fc, &[1, 6, 3, 23]);
        seal(&mut record);
        record
    }

    fn zero_save(difficulty: u8, suit: u8) -> Vec<u8> {
        save(
            [(0x80, 0x36e0), (0x12a0, 0x4900)],
            zero_record(difficulty, suit),
        )
    }

    fn input(bytes: &[u8]) -> SaveDetectionInput {
        SaveDetectionInput {
            bytes: bytes.to_vec(),
            selected_game: None,
            rom_sha1: None,
        }
    }

    fn edit(game: usize, bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, game, &input(bytes), edits)
    }

    fn values(game: usize, bytes: &[u8]) -> BTreeMap<String, SaveValue> {
        let (handler, identity) = test_handler(schemas, game);
        handler
            .parse(&input(bytes), &identity)
            .unwrap()
            .fields
            .into_iter()
            .map(|field| (field.id, field.value))
            .collect()
    }

    #[test]
    fn reads_both_games_from_their_own_layouts() {
        let fusion = values(FUSION_GAME, &fusion_save());
        for (id, value) in [
            ("file_1.energy.current", 1299),
            ("file_1.energy.maximum", 1399),
            ("file_1.missiles.current", 160),
            ("file_1.power_bombs.maximum", 26),
            ("file_2.time.minutes", 47),
        ] {
            assert_eq!(fusion[id], SaveValue::U32(value), "{id}");
        }
        assert_eq!(fusion["file_1.ability.wave_beam"], SaveValue::Bool(true));
        assert_eq!(fusion["file_1.ability.ice_beam"], SaveValue::Bool(false));
        assert!(!fusion.keys().any(|id| id.starts_with("file_3")));

        let zero = values(ZERO_GAME, &zero_save(1, 0));
        for (id, value) in [
            ("file_1.energy.current", 499),
            ("file_1.energy.maximum", 599),
            ("file_1.missiles.current", 70),
            ("file_1.super_missiles.maximum", 8),
            ("file_2.power_bombs.current", 2),
            ("file_2.time.hours", 1),
        ] {
            assert_eq!(zero[id], SaveValue::U32(value), "{id}");
        }
    }

    #[test]
    fn hides_a_file_that_only_played_the_intro() {
        let mut save = zero_save(1, 0);
        save[0x80 + 0x1c] = 0;
        seal(&mut save[0x80..0x80 + 0x1220]);
        let values = values(ZERO_GAME, &save);
        assert!(!values.contains_key("file_1.energy.current"));
        assert!(values.contains_key("file_2.energy.current"));
    }

    #[test]
    fn an_edit_writes_both_copies_and_nothing_else() {
        for (game, save, copies, energy) in [
            (FUSION_GAME, fusion_save(), [0x200, 0x1400], 0xc4),
            (ZERO_GAME, zero_save(1, 0), [0x80, 0x36e0], 0x1a2),
        ] {
            let edited = edit(
                game,
                &save,
                &[("file_1.energy.current", SaveValue::U32(98))],
            )
            .unwrap();
            let length = if game == FUSION_GAME { 0x1200 } else { 0x1220 };
            let mut expected = save.clone();
            for copy in copies {
                put(&mut expected, copy + energy, &[98, 0]);
                seal(&mut expected[copy..copy + length]);
            }
            assert_eq!(changed_offsets(&expected, &edited), Vec::<usize>::new());
        }
    }

    #[test]
    fn a_damaged_copy_falls_back_and_a_damaged_file_stays_damaged() {
        let mut save = fusion_save();
        save[0x200 + 0xc4] ^= 1;
        assert_eq!(
            values(FUSION_GAME, &save)["file_1.energy.current"],
            SaveValue::U32(1299)
        );

        save[0x1400 + 0xc4] ^= 1;
        assert!(!values(FUSION_GAME, &save).contains_key("file_1.energy.current"));
        let edited = edit(
            FUSION_GAME,
            &save,
            &[("file_2.time.hours", SaveValue::U32(9))],
        )
        .unwrap();
        assert_eq!(edited[..0x2600], save[..0x2600]);
        assert_eq!(edited[0x2600 + 0xe4], 9);
    }

    #[test]
    fn hides_a_file_with_a_valid_sum_but_a_wrong_marker_or_complement() {
        let mut other_marker = fusion_save();
        let mut other_complement = fusion_save();
        for start in [0x200, 0x1400] {
            let record = &mut other_marker[start..start + 0x1200];
            record[0xf] = b'B';
            seal(record);
            other_complement[start + 0x14] ^= 1;
        }
        for save in [other_marker, other_complement] {
            let values = values(FUSION_GAME, &save);
            assert!(!values.contains_key("file_1.energy.current"));
            assert!(values.contains_key("file_2.energy.current"));
        }
    }

    #[test]
    fn rejects_amounts_above_the_maximum_and_maximums_above_the_tanks() {
        let above = [("file_1.missiles.current", SaveValue::U32(170))];
        assert_eq!(
            test_error_code(edit(FUSION_GAME, &fusion_save(), &above)),
            "save_supply_above_maximum"
        );
        let more_missiles = [("file_1.missiles.maximum", SaveValue::U32(105))];
        assert!(edit(ZERO_GAME, &zero_save(1, 0), &more_missiles).is_ok());
        assert_eq!(
            test_error_code(edit(ZERO_GAME, &zero_save(2, 0), &more_missiles)),
            "save_supply_limit"
        );
    }

    #[test]
    fn a_new_ability_is_active_only_when_the_suit_can_use_it() {
        // Owned and active beam bytes, then owned and active suit bytes, per suit type.
        for (suit, expected) in [
            (0, [0x1d, 0x05, 0x64, 0x40]),
            (1, [0x1d, 0x0d, 0x64, 0x64]),
            (2, [0x1d, 0x01, 0x64, 0x40]),
        ] {
            let edited = edit(
                ZERO_GAME,
                &zero_save(1, suit),
                &[
                    ("file_1.ability.wave_beam", SaveValue::Bool(true)),
                    ("file_1.ability.plasma_beam", SaveValue::Bool(true)),
                    ("file_1.ability.space_jump", SaveValue::Bool(true)),
                    ("file_1.ability.gravity_suit", SaveValue::Bool(true)),
                ],
            )
            .unwrap();
            assert_eq!(edited[0x80 + 0x1a8..][..4], expected, "suit {suit}");
        }
        let removed = edit(
            ZERO_GAME,
            &zero_save(1, 0),
            &[("file_1.ability.long_beam", SaveValue::Bool(false))],
        )
        .unwrap();
        assert_eq!(removed[0x80 + 0x1a8..][..2], [0x10, 0x00]);
    }
}
