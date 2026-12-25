//! WWE SmackDown vs. Raw 2010, Nintendo DS.
//!
//! The header holds a CRC-32 of the card block and of each used record, then its own CRC-32.
//!
//! Facts only, from `lib/svr_save.py` in
//! <https://github.com/lynchreborn/svr2010-nds-save-editor/tree/7579b2a7dfe1bf57ce3dd79799b13474917c00b7>.

use super::super::crc32;
use super::*;
use tracing::debug;

const SAVE_SIZE: usize = 0x2000;
const MAGIC: &[u8] = b"SAVEDATA@WWE2010-SmackDownVSRAW-";

/// A stored CRC-32 and the bytes it covers. `used` is the header byte of a record.
#[derive(Clone, Copy, Debug)]
struct Checked {
    checksum: usize,
    start: usize,
    length: usize,
    used: Option<usize>,
}

const HEADER: Checked = Checked {
    checksum: 0x20,
    start: 0x24,
    length: 0x5c,
    used: None,
};
const CARDS: Checked = Checked {
    checksum: 0x24,
    start: 0x80,
    length: 0x100,
    used: None,
};
/// Original 1 to 3, the three Story CAWs, and three records the game never uses.
const CAW_RECORDS: usize = 9;
const CAW_LENGTH: usize = 0x180;
const STORY_RECORDS: usize = 3;
const STORY_LENGTH: usize = 0x1a0;

fn caw(record: usize) -> Checked {
    Checked {
        checksum: 0x34 + 4 * record,
        start: 0x180 + CAW_LENGTH * record,
        length: CAW_LENGTH,
        used: Some(0x28 + record),
    }
}

fn story(record: usize) -> Checked {
    Checked {
        checksum: 0x58 + 4 * record,
        start: 0xf00 + STORY_LENGTH * record,
        length: STORY_LENGTH,
        used: Some(0x31 + record),
    }
}

impl Checked {
    fn crc(self, bytes: &[u8]) -> u32 {
        crc32(&bytes[self.start..self.start + self.length])
    }

    fn is_valid(self, bytes: &[u8]) -> bool {
        self.used.is_none_or(|used| bytes[used] == 1)
            && layout::read_u32(bytes, self.checksum) == self.crc(bytes)
    }

    /// Recomputes a valid checksum. A block that was not valid stays as it is.
    fn store(self) -> rules::Store {
        let stored = scalar(self.checksum, Storage::U32Le);
        rules::Store {
            when: None,
            destination: stored.clone(),
            value: rules::ReadValue::with_original(move |original, bytes| {
                if self.is_valid(original) {
                    Ok(i64::from(self.crc(bytes)))
                } else {
                    stored.read(bytes)
                }
            }),
        }
    }
}

/// One card set: the count bytes, the "obtained" bits, and the "new" bits.
#[derive(Clone, Copy, Debug)]
struct CardSet {
    counts: usize,
    obtained: usize,
    new: usize,
}

const MATCH: CardSet = CardSet {
    counts: 0x118,
    obtained: 0x12c,
    new: 0x130,
};
const EXTRAS: CardSet = CardSet {
    counts: 0x88,
    obtained: 0xf8,
    new: 0x108,
};
const PROFILE: CardSet = CardSet {
    counts: 0x134,
    obtained: 0x154,
    new: 0x158,
};
const CARD_MAXIMUM: i64 = 99;
const MATCH_NAMES: [&str; 18] = [
    "Instant Kickout",
    "Submission Escape",
    "Instant Get Up",
    "Instant Recovery",
    "Steal Finisher",
    "Steal Taunt",
    "Automatic Reversal",
    "Full Finisher Gauge",
    "Run In",
    "Card Disappear",
    "Heal",
    "Unblockable",
    "Automatic Back Grapple",
    "Strike Boost",
    "Grapple Boost",
    "Finisher Gauge Increase",
    "Foreign Object Boost",
    "Tadpole Splash",
];
/// The owned-once cards: ID, label, set, and the positions in the set.
const OWNED_GROUPS: [(&str, &str, CardSet, std::ops::Range<usize>); 4] = [
    ("arena_cards", "Arena card", EXTRAS, 0..25),
    ("creation_cards", "Create-a-Wrestler card", EXTRAS, 25..45),
    ("move_cards", "Move card", EXTRAS, 45..110),
    ("profile_cards", "Profile card", PROFILE, 0..30),
];
const ORIGINAL_WRESTLERS: usize = 3;
const ATTRIBUTE_MAXIMUM: i64 = 10;
/// The attributes in record order, from offset 2.
const ATTRIBUTES: [&str; 4] = ["Power", "Submission", "Speed", "Durability"];

fn bit(bytes: &[u8], start: usize, index: usize) -> bool {
    bytes[start + index / 8] & (1 << (index % 8)) != 0
}

fn flag(offset: usize, index: usize) -> rules::Scalar {
    rules::Scalar {
        offset: offset + index / 8,
        storage: Storage::U8,
        mask: Some(1 << (index % 8)),
    }
}

/// A match card that the player has MUST be marked as obtained.
fn match_store(index: usize) -> rules::Store {
    let obtained = flag(MATCH.obtained, index);
    let count = MATCH.counts + index;
    rules::Store {
        when: None,
        destination: obtained.clone(),
        value: rules::ReadValue::with_original(move |original, bytes| {
            if bytes[count] != original[count] && bytes[count] > 0 {
                Ok(1)
            } else {
                obtained.read(bytes)
            }
        }),
    }
}

/// An owned-once card has a count while it is obtained. Removing it also removes its "new" mark.
fn owned_stores(set: CardSet, index: usize) -> [rules::Store; 2] {
    let count = scalar(set.counts + index, Storage::U8);
    let new = flag(set.new, index);
    let changed = move |original: &[u8], bytes: &[u8]| {
        let after = bit(bytes, set.obtained, index);
        (after != bit(original, set.obtained, index)).then_some(after)
    };
    [
        rules::Store {
            when: None,
            destination: count.clone(),
            value: rules::ReadValue::with_original(move |original, bytes| {
                Ok(match changed(original, bytes) {
                    Some(true) => count.read(bytes)?.max(1),
                    Some(false) => 0,
                    None => count.read(bytes)?,
                })
            }),
        },
        rules::Store {
            when: None,
            destination: new.clone(),
            value: rules::ReadValue::with_original(move |original, bytes| {
                match changed(original, bytes) {
                    Some(false) => Ok(0),
                    _ => new.read(bytes),
                }
            }),
        },
    ]
}

fn card_fields() -> Vec<FieldDefinition> {
    let mut fields: Vec<_> = MATCH_NAMES
        .iter()
        .enumerate()
        .map(|(index, name)| {
            catalog_field(
                &format!("match_cards.{}", id_part(name)),
                &format!("{name} match cards"),
                MATCH.counts + index,
                Storage::U8,
            )
            .max(CARD_MAXIMUM)
        })
        .collect();
    for (group, label, set, positions) in OWNED_GROUPS {
        for (number, index) in positions.enumerate() {
            let number = number + 1;
            fields.push(
                catalog_field(
                    &format!("{group}.card_{number:02}"),
                    &format!("{label} {number}"),
                    set.obtained + index / 8,
                    Storage::Bit,
                )
                .bit((index % 8) as u8),
            );
        }
    }
    fields
}

fn wrestler_fields(record: usize) -> Vec<FieldDefinition> {
    let block = caw(record);
    let number = record + 1;
    let field = |id: &str, label: &str, offset: usize| {
        catalog_field(
            &format!("original_{number}.{id}"),
            &format!("Original {number} {label}"),
            block.start + offset,
            Storage::U8,
        )
    };
    let mut fields = vec![field("brand", "brand", 1).choices(choices(&[
        ("raw", 0),
        ("smackdown", 1),
        ("ecw", 2),
    ]))];
    fields.extend(
        ATTRIBUTES
            .iter()
            .enumerate()
            .map(|(index, name)| field(&id_part(name), name, 2 + index).max(ATTRIBUTE_MAXIMUM)),
    );
    let behavior = field::FieldBehavior {
        present_when: Some(rules::Condition::new(
            move |bytes| Ok(block.is_valid(bytes)),
        )),
        ..Default::default()
    };
    fields
        .into_iter()
        .map(|field| field.behavior(behavior.clone()))
        .collect()
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut runtime = recognized_runtime(rules::Check::new(
        "save_checksum",
        "the save has no valid SmackDown vs. Raw 2010 header and card block",
        |bytes| bytes.starts_with(MAGIC) && HEADER.is_valid(bytes) && CARDS.is_valid(bytes),
    ));
    runtime.verifies_checksums = true;
    runtime.after_edit = (0..MATCH_NAMES.len()).map(match_store).collect();
    for (_, _, set, positions) in OWNED_GROUPS {
        runtime
            .after_edit
            .extend(positions.flat_map(|index| owned_stores(set, index)));
    }
    // The header checksum covers the other checksums, so it comes last.
    runtime.after_edit.extend(
        std::iter::once(CARDS)
            .chain((0..CAW_RECORDS).map(caw))
            .chain((0..STORY_RECORDS).map(story))
            .chain([HEADER])
            .map(Checked::store),
    );
    let mut fields = card_fields();
    fields.extend((0..ORIGINAL_WRESTLERS).flat_map(wrestler_fields));
    debug!(
        fields = fields.len(),
        "built WWE SmackDown vs. Raw 2010 save schema"
    );
    let game = GameDefinition {
        description: "Edits the card collection and the brand and attributes of the three \
            Original wrestlers in a raw 8 KiB save. Story Mode, moves, looks, and names stay \
            unchanged. Requires a game-made template."
            .into(),
        fields,
        runtime,
        ..GameDefinition::new(
            "wwe-smackdown-vs-raw-2010-ds".into(),
            "WWE SmackDown vs. Raw 2010".into(),
            "nintendo-ds".into(),
            SAVE_SIZE,
        )
    };
    build(vec![game], BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn reference_crc32(bytes: &[u8]) -> u32 {
        !bytes.iter().fold(u32::MAX, |crc, &byte| {
            (0..8).fold(crc ^ u32::from(byte), |crc, _| {
                (crc >> 1) ^ (0xedb8_8320 * (crc & 1))
            })
        })
    }

    fn put_crc(bytes: &mut [u8], at: usize, start: usize, end: usize) {
        let crc = reference_crc32(&bytes[start..end]);
        bytes[at..at + 4].copy_from_slice(&crc.to_le_bytes());
    }

    /// Recomputes the card block, Original 1 and 2, and the header.
    fn sign(bytes: &mut [u8]) {
        put_crc(bytes, 0x24, 0x80, 0x180);
        put_crc(bytes, 0x34, 0x180, 0x300);
        put_crc(bytes, 0x38, 0x300, 0x480);
        put_crc(bytes, 0x20, 0x24, 0x80);
    }

    /// Original 1 and 2 are used, Original 3 is empty. 0x200 is a byte no field covers.
    fn save(values: &[(usize, u8)]) -> Vec<u8> {
        let mut bytes = vec![0; SAVE_SIZE];
        bytes[..MAGIC.len()].copy_from_slice(MAGIC);
        for &(offset, value) in [(0x28, 1), (0x29, 1), (0x200, 0x5a)].iter().chain(values) {
            bytes[offset] = value;
        }
        sign(&mut bytes);
        bytes
    }

    fn run(bytes: &[u8], field: &str, value: SaveValue) -> Result<Vec<u8>> {
        test_run(schemas, 0, &test_input(bytes), &[(field, value)])
    }

    #[test]
    fn number_fields_write_their_literal_offsets_up_to_their_maximum() {
        let before = save(&[]);
        for (field, offset, maximum, linked) in [
            ("original_1.brand", 0x181, 2, None),
            ("original_1.power", 0x182, 10, None),
            ("original_1.durability", 0x185, 10, None),
            ("original_2.speed", 0x304, 10, None),
            ("match_cards.instant_kickout", 0x118, 99, Some((0x12c, 1))),
            ("match_cards.tadpole_splash", 0x129, 99, Some((0x12e, 2))),
        ] {
            let value = |number: u8| match field.ends_with("brand") {
                true => {
                    SaveValue::Enum(["raw", "smackdown", "ecw", "none"][usize::from(number)].into())
                }
                false => SaveValue::U32(u32::from(number)),
            };
            let after = run(&before, field, value(maximum)).unwrap();
            let mut values = vec![(offset, maximum)];
            values.extend(linked);
            assert_eq!(after, save(&values), "{field}");
            assert!(run(&before, field, value(maximum + 1)).is_err(), "{field}");
        }
    }

    #[test]
    fn a_used_up_match_card_stays_obtained() {
        let before = save(&[(0x118, 3), (0x12c, 1)]);
        let after = run(&before, "match_cards.instant_kickout", SaveValue::U32(0)).unwrap();
        assert_eq!(after, save(&[(0x12c, 1)]));
    }

    #[test]
    fn an_owned_card_keeps_its_count_and_new_mark_in_step() {
        for (field, count, obtained, new) in [
            ("arena_cards.card_01", 0x88, (0xf8, 1), 0x108),
            ("creation_cards.card_01", 0xa1, (0xfb, 2), 0x10b),
            ("move_cards.card_65", 0xf5, (0x105, 0x20), 0x115),
            ("profile_cards.card_30", 0x151, (0x157, 0x20), 0x15b),
        ] {
            let before = save(&[]);
            let owned = run(&before, field, SaveValue::Bool(true)).unwrap();
            assert_eq!(owned, save(&[(count, 1), obtained]), "{field}");

            let marked = save(&[(count, 4), obtained, (new, obtained.1)]);
            assert_eq!(run(&marked, field, SaveValue::Bool(true)).unwrap(), marked);
            let removed = run(&marked, field, SaveValue::Bool(false)).unwrap();
            assert_eq!(removed, before, "{field}");
        }
    }

    #[test]
    fn current_values_change_nothing_and_empty_wrestlers_have_no_fields() {
        let before = save(&[]);
        let values = test_values(schemas, 0, &before);
        // 18 match cards, 110 Extras cards, 30 profile cards, and two wrestlers.
        assert_eq!(values.len(), 18 + 110 + 30 + 2 * 5);
        assert!(!values.contains_key("original_3.power"));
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
    fn a_damaged_wrestler_is_hidden_and_stays_as_it_is() {
        let mut bytes = save(&[]);
        bytes[0x200] ^= 1;
        assert!(!test_values(schemas, 0, &bytes).contains_key("original_1.power"));
        let after = run(&bytes, "original_2.power", SaveValue::U32(9)).unwrap();
        assert_eq!(after[0x180..0x300], bytes[0x180..0x300]);
        assert_eq!(after[0x34..0x38], bytes[0x34..0x38]);
        assert_eq!(after[0x302], 9);
    }

    #[test]
    fn rejects_bad_checksums_magic_fill_and_size() {
        let valid = save(&[]);
        let damaged = [0x00, 0x20, 0x24, 0x80].map(|offset| {
            let mut bytes = valid.clone();
            bytes[offset] ^= 1;
            bytes
        });
        let repeated = [0x00, 0xff, 0xa5].map(|fill| vec![fill; SAVE_SIZE]);
        let sized = [
            valid[..SAVE_SIZE - 1].to_vec(),
            [valid.clone(), vec![0]].concat(),
        ];
        for bytes in damaged.into_iter().chain(repeated).chain(sized) {
            assert!(run(&bytes, "original_2.power", SaveValue::U32(9)).is_err());
        }
    }
}
