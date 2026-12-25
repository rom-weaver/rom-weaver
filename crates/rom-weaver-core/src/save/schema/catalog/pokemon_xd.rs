//! Pokémon XD: Gale of Darkness (GameCube `.gci`, USA, Europe, and Japan).
//!
//! Two save slots follow a 0x6000-byte header. Each slot is encrypted with its own four keys and
//! keeps 16 sections in an order that changes from save to save.
//! The codec shows the trainer section first, so fields have fixed offsets.
//! The encryption, checksums, and offsets follow PKHeX
//! [`XDCrypto.cs`](https://github.com/kwsch/PKHeX/blob/393742353e7f679f5be8838b30acfd362e05bf98/PKHeX.Core/Saves/Encryption/XDCrypto.cs),
//! [`GeniusCrypto.cs`](https://github.com/kwsch/PKHeX/blob/393742353e7f679f5be8838b30acfd362e05bf98/PKHeX.Core/Saves/Encryption/GeniusCrypto.cs),
//! and [`SAV3XD.cs`](https://github.com/kwsch/PKHeX/blob/393742353e7f679f5be8838b30acfd362e05bf98/PKHeX.Core/Saves/SAV3XD.cs).
//! The Japanese header checksum offset comes from a real save, not from PKHeX.

use super::gamecube_card::{self, Region, be32};
use super::pokemon_gamecube::{self, Pouch, Record, SCRATCH, Slots, Title};
use super::*;

const SIZE: usize = gamecube_card::file_size(43);
const SLOTS_START: usize = gamecube_card::HEADER_SIZE + 0x6000;
const SLOT_LENGTH: usize = 0x28000;
const SLOT_COUNT: usize = 2;
const KEYS: usize = 0x08;
const ENCRYPTED: std::ops::Range<usize> = 0x10..0x27fd8;
/// Sixteen bytes hold the four body sums, last sum first, each with its halves swapped.
const BODY_CHECKSUM: usize = 0x10;
/// The body is summed from here in four parts of this length.
const SUMMED_START: usize = 0x08;
const SUMMED_PART: usize = 0x9ff4;
const SECTION_COUNT: usize = 16;
const SECTION_LENGTHS: usize = 0x20;
const SECTION_OFFSETS: usize = 0x40;
/// Section offsets count from here.
const SECTIONS_START: usize = 0xa8;
const SECTION_ALIGNMENT: usize = 0x10;
/// Each section takes its aligned length and this many bytes more, in every real save.
const SECTION_GAP: usize = 0x10;
/// The order the codec shows the sections in: the trainer, the configuration, then the rest.
const SHOWN_ORDER: [usize; SECTION_COUNT] = [1, 0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
const TRAINER_SECTION: usize = 1;
const TRAINER_LENGTH: u16 = 0x978;
/// The strategy memo section number, and its length in a Japanese save.
const MEMO_SECTION: usize = 7;
const JAPANESE_MEMO_LENGTH: usize = 0x1e00;
/// Where the trainer section starts as the codec shows it.
const TRAINER: usize = SLOTS_START + SECTIONS_START;
/// Where the configuration section starts as the codec shows it, after the trainer section.
const CONFIGURATION: usize = SECTIONS_START + 0x990;

static SPEC: gamecube_card::Spec = gamecube_card::Spec {
    id: "pokemon-xd",
    title: "Pokémon XD: Gale of Darkness",
    description: "Edits money, Poké Coupons, the bag, and the party's friendship, effort values, \
        and individual values in the newest slot of a GameCube .gci save. Stored battle stats are \
        not recalculated. USA, Europe, and Japan.",
    prefixes: &[b"GXXE01\xff", b"GXXP01\xff", b"GXXJ01\xff"],
    size: SIZE,
    extra: None,
};

static TITLE: Title = Title {
    money: TRAINER + 0x8e4,
    coupons: &[("trainer.coupons", "Poké Coupons", TRAINER + 0x8e8)],
    party: TRAINER + 0x30,
    record: Record {
        size: 0xc4,
        friendship: 0x06,
        evs: 0x9c,
        ivs: 0xa8,
        iv: Storage::U8,
    },
    bag: TRAINER + 0x4c8,
    pouches: [
        Pouch {
            group: "items",
            offset: 0,
            entries: 30,
            max: 999,
        },
        Pouch {
            group: "balls",
            offset: 0x124,
            entries: 16,
            max: 999,
        },
        Pouch {
            group: "berries",
            offset: 0x264,
            entries: 46,
            max: 999,
        },
        Pouch {
            group: "tms",
            offset: 0x164,
            entries: 64,
            max: 999,
        },
        Pouch {
            group: "colognes",
            offset: 0x31c,
            entries: 3,
            max: 999,
        },
    ],
    extra_item: (511, "Poké Snack"),
    joy_scent: 513,
    scratch: SIZE,
};

fn u16_at(bytes: &[u8], offset: usize) -> u16 {
    u16::from_be_bytes([bytes[offset], bytes[offset + 1]])
}

/// Each section's offset and length with its gap, when the 16 sections fill one run without overlap.
fn sections(slot: &[u8]) -> Option<[(usize, usize); SECTION_COUNT]> {
    let sections: [(usize, usize); SECTION_COUNT] = std::array::from_fn(|index| {
        let offset = SECTION_OFFSETS + index * 4;
        // The low half of an offset comes first.
        let low = usize::from(u16_at(slot, offset));
        let high = usize::from(u16_at(slot, offset + 2));
        let length = usize::from(u16_at(slot, SECTION_LENGTHS + index * 2));
        (
            high << 16 | low,
            length.next_multiple_of(SECTION_ALIGNMENT) + SECTION_GAP,
        )
    });
    let mut ordered = sections;
    ordered.sort_unstable();
    let mut end = 0;
    for (offset, length) in ordered {
        if offset != end {
            return None;
        }
        end += length;
    }
    let has_trainer = u16_at(slot, SECTION_LENGTHS + TRAINER_SECTION * 2) == TRAINER_LENGTH;
    (has_trainer && end <= ENCRYPTED.end - SECTIONS_START).then_some(sections)
}

/// Moves the sections between their stored order and [`SHOWN_ORDER`].
/// A slot whose section table is inconsistent stays unchanged.
fn reorder(slot: &mut [u8], to_shown_order: bool) {
    let Some(sections) = sections(slot) else {
        return;
    };
    let stored = slot[SECTIONS_START..].to_vec();
    let mut shown = 0;
    for index in SHOWN_ORDER {
        let (offset, length) = sections[index];
        let (from, to) = if to_shown_order {
            (offset, shown)
        } else {
            (shown, offset)
        };
        slot[SECTIONS_START + to..][..length].copy_from_slice(&stored[from..from + length]);
        shown += length;
    }
}

/// Adds or subtracts the four keys word by word, mixing the keys after every four words.
fn cipher(slot: &mut [u8], step: fn(u16, u16) -> u16) {
    let mut keys: [u16; 4] = std::array::from_fn(|index| u16_at(slot, KEYS + index * 2));
    for block in slot[ENCRYPTED].chunks_exact_mut(8) {
        for (word, key) in block.chunks_exact_mut(2).zip(keys) {
            let value = step(u16_at(word, 0), key);
            word.copy_from_slice(&value.to_be_bytes());
        }
        keys = next_keys(keys);
    }
}

/// Adds a constant to each key, then moves 4-bit groups across the four keys.
fn next_keys(keys: [u16; 4]) -> [u16; 4] {
    let added = [
        keys[0].wrapping_add(0x43),
        keys[1].wrapping_add(0x29),
        keys[2].wrapping_add(0x17),
        keys[3].wrapping_add(0x13),
    ];
    std::array::from_fn(|key| {
        added.iter().enumerate().fold(0, |mixed, (group, &value)| {
            mixed | ((value >> (key * 4)) & 0xf) << (group * 4)
        })
    })
}

fn decode(slots: &mut [u8]) {
    for slot in slots.chunks_exact_mut(SLOT_LENGTH) {
        cipher(slot, u16::wrapping_sub);
        reorder(slot, true);
    }
}

fn encode(slots: &mut [u8]) {
    for slot in slots.chunks_exact_mut(SLOT_LENGTH) {
        reorder(slot, false);
        cipher(slot, u16::wrapping_add);
    }
}

/// The header checksum's offset in a decrypted slot.
fn header_checksum_offset(slot: &[u8]) -> usize {
    let memo_length = usize::from(u16_at(slot, SECTION_LENGTHS + MEMO_SECTION * 2));
    let in_configuration = if memo_length == JAPANESE_MEMO_LENGTH {
        0x34
    } else {
        0x38
    };
    CONFIGURATION + in_configuration
}

/// The sum of the first eight bytes.
fn header_checksum(slot: &[u8]) -> u32 {
    slot[..SUMMED_START]
        .iter()
        .map(|&byte| u32::from(byte))
        .sum()
}

/// The four words stored at the body checksum, over the sections in their stored order.
fn body_checksum(slot: &[u8]) -> [u32; 4] {
    let mut stored = slot.to_vec();
    reorder(&mut stored, false);
    stored[BODY_CHECKSUM..BODY_CHECKSUM + 16].fill(0);
    let mut sums = stored[SUMMED_START..SUMMED_START + 4 * SUMMED_PART]
        .chunks_exact(SUMMED_PART)
        .map(|part| {
            part.chunks_exact(2)
                .map(|word| u32::from(u16_at(word, 0)))
                .fold(0, u32::wrapping_add)
                .rotate_left(16)
        });
    let mut words: [u32; 4] = std::array::from_fn(|_| sums.next().expect("four parts"));
    words.reverse();
    words
}

fn slot_valid(slot: &[u8]) -> bool {
    // Fields have fixed offsets only when the sections could be moved.
    sections(slot).is_some()
        && be32(slot, header_checksum_offset(slot)) == header_checksum(slot)
        && body_checksum(slot)
            .iter()
            .enumerate()
            .all(|(index, &word)| be32(slot, BODY_CHECKSUM + index * 4) == word)
}

fn newest(bytes: &[u8]) -> &[u8] {
    &bytes[SLOTS_START..SLOTS_START + SLOT_LENGTH]
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut game = gamecube_card::definition(&SPEC, pokemon_gamecube::fields(&TITLE));
    game.runtime.codec = Some(runtime::ByteCodec {
        region: SLOTS_START..SIZE,
        decode,
        encode,
    });
    game.runtime.logical_size = Some(SIZE + SCRATCH);
    game.runtime.layout = Some(layout::Layout {
        groups: vec![pokemon_gamecube::newest_slot(
            &Slots {
                first: SLOTS_START,
                length: SLOT_LENGTH,
                count: SLOT_COUNT,
            },
            slot_valid,
        )],
    });
    game.runtime.after_edit = pokemon_gamecube::edit_stores(&TITLE);
    // The header checksum lies inside the summed body, so it is repaired first.
    for offset in [CONFIGURATION + 0x38, CONFIGURATION + 0x34] {
        gamecube_card::integrity(
            &mut game,
            &Region {
                code: "pokemon_xd_header_checksum",
                message: "no Pokémon XD save slot has a valid header checksum",
                stored: &[(SLOTS_START + offset, Storage::U32Be)],
            },
            move |bytes| header_checksum_offset(newest(bytes)) == offset,
            |bytes| vec![header_checksum(newest(bytes))],
        );
    }
    let stored: [(usize, Storage); 4] =
        std::array::from_fn(|index| (SLOTS_START + BODY_CHECKSUM + index * 4, Storage::U32Be));
    gamecube_card::integrity(
        &mut game,
        &Region {
            code: "pokemon_xd_checksum",
            message: "no Pokémon XD save slot has a valid checksum",
            stored: &stored,
        },
        |_| true,
        |bytes| body_checksum(newest(bytes)).to_vec(),
    );
    build(vec![game], BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::gamecube_card::testing::{apply, edit, fixture, recognized};
    use super::pokemon_gamecube::testing::{Shared, get, put};
    use super::*;

    const ID: &str = "pokemon-xd";
    const LENGTHS: [usize; 16] = [
        0x88, 0x978, 0xbc50, 0x4a, 0xcc, 0x1774, 0x364, 0x2400, 0x6b4, 0x0b, 0x400, 0x800, 0x1000,
        0x2000, 0x2298, 0xc800,
    ];
    /// The stored section order of one real save.
    const ORDER: [usize; 16] = [0, 15, 8, 10, 1, 9, 5, 12, 3, 2, 14, 6, 4, 11, 13, 7];

    fn aligned(index: usize) -> usize {
        LENGTHS[index].div_ceil(16) * 16 + 0x10
    }

    /// Where each section starts in the stored order, and as the codec shows it.
    fn places(index: usize) -> (usize, usize) {
        let before = |order: [usize; 16]| {
            order
                .into_iter()
                .take_while(|&section| section != index)
                .map(aligned)
                .sum()
        };
        let shown = [1, 0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
        (before(ORDER), before(shown))
    }

    /// An empty bag, money 0, and Pokémon in party places 1 and 6.
    fn plain() -> Vec<u8> {
        let mut slot = vec![0; SLOT_LENGTH];
        put(&mut slot, 0, 4, 0x0101_0100);
        for (index, length) in LENGTHS.into_iter().enumerate() {
            let stored = places(index).0 as u32;
            put(&mut slot, 0x20 + index * 2, 2, length as u32);
            put(&mut slot, 0x40 + index * 4, 4, stored.rotate_left(16));
        }
        put(&mut slot, 0xd8, 2, 133);
        put(&mut slot, 0xd8 + 5 * 0xc4, 2, 197);
        slot
    }

    /// Moves the sections of a shown slot to their stored places, then adds the checksums.
    fn seal(slot: &[u8]) -> Vec<u8> {
        let mut stored = slot.to_vec();
        for index in 0..16 {
            let (to, from) = places(index);
            stored[0xa8 + to..][..aligned(index)]
                .copy_from_slice(&slot[0xa8 + from..][..aligned(index)]);
        }
        let japanese = get(&stored, 0x2e, 2) == 0x1e00;
        let header = stored[..8].iter().map(|&byte| u32::from(byte)).sum();
        put(&mut stored, if japanese { 0xdc } else { 0xe0 }, 4, header);
        stored[0x10..0x20].fill(0);
        for part in 0..4 {
            let start = 8 + part * 0x9ff4;
            let sum: u32 = (0..0x9ff4)
                .step_by(2)
                .map(|offset| get(&stored, start + offset, 2))
                .sum();
            put(&mut stored, 0x1e - part * 4, 2, sum >> 16);
            put(&mut stored, 0x1c - part * 4, 2, sum & 0xffff);
        }
        stored
    }

    /// A save whose second slot is the newest and holds `newest`.
    fn build(newest: &[u8]) -> Vec<u8> {
        let mut bytes = fixture(b"GXXE01\xff", SIZE);
        for (index, counter) in [(0, 8), (1, 9)] {
            let mut slot = if index == 1 { newest.to_vec() } else { plain() };
            put(&mut slot, 4, 4, counter);
            let mut slot = seal(&slot);
            cipher(&mut slot, u16::wrapping_add);
            bytes[0x6040 + index * 0x28000..][..0x28000].copy_from_slice(&slot);
        }
        bytes
    }

    fn shared<'a>(plain: &'a [u8]) -> Shared<'a> {
        Shared {
            schemas,
            id: ID,
            title: &TITLE,
            start: SLOTS_START,
            plain,
            build: &build,
        }
    }

    #[test]
    fn the_cipher_and_checksums_match_a_reference() {
        // Expected values from a separate Python implementation of the PKHeX rules.
        let mut slot: Vec<u8> = (0..SLOT_LENGTH)
            .map(|index| (index * 7 + 3) as u8)
            .collect();
        for (index, length) in LENGTHS.into_iter().enumerate() {
            let stored = places(index).0 as u32;
            put(&mut slot, 0x20 + index * 2, 2, length as u32);
            put(&mut slot, 0x40 + index * 4, 4, stored.rotate_left(16));
        }
        let header = header_checksum(&slot);
        put(&mut slot, 0xe0, 4, header);
        assert_eq!(get(&slot, 0xe0, 4), 0xdc);
        let mut ordered = slot.clone();
        reorder(&mut ordered, true);
        let words = body_checksum(&ordered);
        assert_eq!(words, [0x5a82_2825, 0x618a_2825, 0x6792_2823, 0x737a_2814]);
        for (index, word) in words.into_iter().enumerate() {
            put(&mut slot, 0x10 + index * 4, 4, word);
        }
        let mut encrypted = slot.clone();
        cipher(&mut encrypted, u16::wrapping_add);
        let digest: [u8; 20] = <sha1::Sha1 as sha1::Digest>::digest(&encrypted).into();
        assert_eq!(digest[..4], [0xf4, 0xcf, 0x2e, 0xb9]);
        cipher(&mut encrypted, u16::wrapping_sub);
        assert_eq!(encrypted, slot);
    }

    #[test]
    fn the_codec_shows_the_trainer_section_first_and_back() {
        let shown = plain();
        let mut slot = seal(&shown);
        let stored = slot.clone();
        reorder(&mut slot, true);
        assert_eq!(slot[0xd8..0xda], [0, 133]);
        reorder(&mut slot, false);
        assert_eq!(slot, stored);
        // A section table with a gap leaves the slot as it is.
        put(&mut slot, 0x44, 4, 0x1234_0000);
        let broken = slot.clone();
        reorder(&mut slot, true);
        assert_eq!(slot, broken);
    }

    #[test]
    fn each_field_writes_its_bytes_in_the_newest_slot() {
        let plain = plain();
        shared(&plain).check_fields(&[
            ("trainer.money", 0xa8 + 0x8e4, 4, 9_999_999),
            ("trainer.coupons", 0xa8 + 0x8e8, 4, 1234),
            ("party_1.friendship", 0xd8 + 0x06, 2, 255),
            ("party_1.ev_hp", 0xd8 + 0x9c, 2, 255),
            ("party_1.ev_speed", 0xd8 + 0xa6, 2, 7),
            ("party_1.iv_hp", 0xd8 + 0xa8, 1, 31),
            ("party_6.iv_speed", 0xd8 + 5 * 0xc4 + 0xad, 1, 30),
            ("party_6.friendship", 0xd8 + 5 * 0xc4 + 0x06, 2, 3),
        ]);
        let bytes = build(&plain);
        assert!(apply(schemas, ID, &bytes, &[edit("party_1.iv_hp", 32)]).is_err());
        assert!(apply(schemas, ID, &bytes, &[edit("trainer.total_coupons", 1)]).is_err());
    }

    #[test]
    fn a_section_table_with_a_gap_is_refused_although_its_checksums_hold() {
        let mut slot = plain();
        put(&mut slot, 0x40, 4, 0x1000_0000);
        put(&mut slot, 4, 4, 9);
        // The codec leaves such a slot unmoved, so both checksums are written in place.
        let header = header_checksum(&slot);
        put(&mut slot, 0xa8 + 0x990 + 0x38, 4, header);
        for (index, word) in body_checksum(&slot).into_iter().enumerate() {
            put(&mut slot, 0x10 + index * 4, 4, word);
        }
        cipher(&mut slot, u16::wrapping_add);
        let mut bytes = fixture(b"GXXE01\xff", SIZE);
        for start in [0x6040, 0x6040 + 0x28000] {
            bytes[start..start + 0x28000].copy_from_slice(&slot);
        }
        assert!(!recognized(schemas, ID, &bytes));
        assert!(apply(schemas, ID, &bytes, &[edit("trainer.money", 5)]).is_err());
    }

    #[test]
    fn a_japanese_save_keeps_its_header_checksum_four_bytes_earlier() {
        let mut japanese = plain();
        put(&mut japanese, 0x2e, 2, 0x1e00);
        // Keep the table consistent with the shorter section.
        let mut bytes = fixture(b"GXXJ01\xff", SIZE);
        let mut shift = 0;
        for index in ORDER {
            put(
                &mut japanese,
                0x40 + index * 4,
                4,
                (shift as u32).rotate_left(16),
            );
            shift += if index == 7 { 0x1e10 } else { aligned(index) };
        }
        let mut slot = japanese.clone();
        reorder(&mut slot, false);
        let header = header_checksum(&slot);
        put(&mut slot, 0xdc, 4, header);
        for (index, word) in body_checksum(&{
            let mut ordered = slot.clone();
            reorder(&mut ordered, true);
            ordered
        })
        .into_iter()
        .enumerate()
        {
            put(&mut slot, 0x10 + index * 4, 4, word);
        }
        cipher(&mut slot, u16::wrapping_add);
        bytes[0x6040..0x6040 + 0x28000].copy_from_slice(&slot);
        let output = apply(schemas, ID, &bytes, &[edit("trainer.money", 77)]).expect("japanese");
        let mut edited = output[0x6040..0x6040 + 0x28000].to_vec();
        decode(&mut edited);
        assert_eq!(get(&edited, 0xa8 + 0x8e4, 4), 77);
        // The configuration section follows the trainer section's 0x990 bytes.
        assert_eq!(get(&edited, 0xa8 + 0x990 + 0x34, 4), header);
        assert_eq!(get(&edited, 0xa8 + 0x990 + 0x38, 4), 0);
    }

    #[test]
    fn the_bag_effort_and_refusal_rules_hold() {
        let plain = plain();
        let shared = shared(&plain);
        shared.check_no_op();
        shared.check_bag();
        shared.check_effort_total();
        shared.check_empty_place();
        shared.check_refused();
    }

    #[test]
    fn a_damaged_newest_slot_falls_back_to_the_older_one() {
        let mut bytes = build(&plain());
        bytes[0x6040 + 0x28000 + 0x100] ^= 1;
        assert!(recognized(schemas, ID, &bytes));
        let output = apply(schemas, ID, &bytes, &[edit("trainer.money", 5)]).expect("older slot");
        assert_eq!(output[0x6040 + 0x28000..], bytes[0x6040 + 0x28000..]);
        assert_ne!(
            output[0x6040..0x6040 + 0x28000],
            bytes[0x6040..0x6040 + 0x28000]
        );
        bytes[0x6040 + 0x100] ^= 1;
        assert!(!recognized(schemas, ID, &bytes));
    }
}
