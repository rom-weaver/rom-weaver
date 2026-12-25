//! Pokémon Colosseum (GameCube `.gci`, USA, Europe, and Japan).
//!
//! Three save slots follow a 0x6000-byte header. Each slot is encrypted with its own SHA-1.
//! The encryption, checksums, and offsets follow PKHeX
//! [`ColoCrypto.cs`](https://github.com/kwsch/PKHeX/blob/393742353e7f679f5be8838b30acfd362e05bf98/PKHeX.Core/Saves/Encryption/ColoCrypto.cs)
//! and [`SAV3Colosseum.cs`](https://github.com/kwsch/PKHeX/blob/393742353e7f679f5be8838b30acfd362e05bf98/PKHeX.Core/Saves/SAV3Colosseum.cs).

use super::gamecube_card::{self, Region, be32};
use super::pokemon_gamecube::{self, Pouch, Record, SCRATCH, Slots, Title};
use super::*;
use sha1::{Digest, Sha1};

const SIZE: usize = gamecube_card::file_size(48);
const SLOTS_START: usize = gamecube_card::HEADER_SIZE + 0x6000;
const SLOT_LENGTH: usize = 0x1e000;
const SLOT_COUNT: usize = 3;
const HASH_LENGTH: usize = 20;
/// The first 0x18 bytes of a slot stay in plain text.
const PLAIN_HEADER: usize = 0x18;
const HEADER_CHECKSUM: usize = 0x0c;
/// The body hash is the slot's last 20 bytes, and it skips the 20 bytes before itself too.
const HASHED_LENGTH: usize = SLOT_LENGTH - 2 * HASH_LENGTH;
const BODY_HASH: usize = SLOT_LENGTH - HASH_LENGTH;

static SPEC: gamecube_card::Spec = gamecube_card::Spec {
    id: "pokemon-colosseum",
    title: "Pokémon Colosseum",
    description: "Edits money, Poké Coupons, the bag, and the party's friendship, effort values, \
        and individual values in the newest slot of a GameCube .gci save. Stored battle stats are \
        not recalculated. USA, Europe, and Japan.",
    prefixes: &[b"GC6E01\xff", b"GC6P01\xff", b"GC6J01\xff"],
    size: SIZE,
    extra: None,
};

static TITLE: Title = Title {
    money: SLOTS_START + 0xafc,
    coupons: &[
        ("trainer.coupons", "Poké Coupons", SLOTS_START + 0xb00),
        (
            "trainer.total_coupons",
            "Poké Coupons earned in total",
            SLOTS_START + 0xb04,
        ),
    ],
    party: SLOTS_START + 0xa8,
    record: Record {
        size: 0x138,
        friendship: 0xb0,
        evs: 0x98,
        ivs: 0xa4,
        iv: Storage::U16Be,
    },
    bag: SLOTS_START + 0x7f8,
    pouches: [
        Pouch {
            group: "items",
            offset: 0,
            entries: 20,
            max: 99,
        },
        Pouch {
            group: "balls",
            offset: 0xfc,
            entries: 16,
            max: 99,
        },
        Pouch {
            group: "berries",
            offset: 0x23c,
            entries: 46,
            max: 999,
        },
        Pouch {
            group: "tms",
            offset: 0x13c,
            entries: 64,
            max: 99,
        },
        Pouch {
            group: "colognes",
            offset: 0x2f4,
            entries: 3,
            max: 99,
        },
    ],
    extra_item: (537, "Time Flute"),
    joy_scent: 543,
    scratch: SIZE,
};

/// The body cipher: each 20-byte block is XORed with the SHA-1 of the encrypted block before it.
/// The first key is the inverse of the body hash. A last partial block stays unchanged.
fn cipher(slot: &mut [u8], decrypting: bool) {
    let mut key = [0; HASH_LENGTH];
    for (key, byte) in key.iter_mut().zip(&slot[BODY_HASH..]) {
        *key = !byte;
    }
    for block in slot[PLAIN_HEADER..BODY_HASH].chunks_exact_mut(HASH_LENGTH) {
        let encrypted: Option<[u8; HASH_LENGTH]> = decrypting.then(|| Sha1::digest(&*block).into());
        for (byte, key) in block.iter_mut().zip(key) {
            *byte ^= key;
        }
        key = encrypted.unwrap_or_else(|| Sha1::digest(&*block).into());
    }
}

fn decode(slots: &mut [u8]) {
    for slot in slots.chunks_exact_mut(SLOT_LENGTH) {
        cipher(slot, true);
    }
}

fn encode(slots: &mut [u8]) {
    for slot in slots.chunks_exact_mut(SLOT_LENGTH) {
        cipher(slot, false);
    }
}

/// The header checksum, then the body hash as five words, of a decrypted slot.
fn checksums(slot: &[u8]) -> [u32; 6] {
    let mut hashed = Sha1::new();
    hashed.update(&slot[..HEADER_CHECKSUM]);
    hashed.update([0; 4]);
    hashed.update(&slot[HEADER_CHECKSUM + 4..HASHED_LENGTH]);
    let hash: [u8; HASH_LENGTH] = hashed.finalize().into();
    let plain = (0..PLAIN_HEADER)
        .step_by(4)
        .filter(|&offset| offset != HEADER_CHECKSUM)
        .fold(0u32, |sum, offset| sum.wrapping_sub(be32(slot, offset)));
    // The two words after the plain header are mixed with the start of the hash.
    let header = [(0x18, 0), (0x1c, 4)]
        .iter()
        .fold(plain, |sum, &(word, part)| {
            sum.wrapping_sub(be32(slot, word) ^ !be32(&hash, part))
        });
    let mut words = [header, 0, 0, 0, 0, 0];
    for (word, offset) in words[1..].iter_mut().zip((0..HASH_LENGTH).step_by(4)) {
        *word = be32(&hash, offset);
    }
    words
}

const STORED: [usize; 6] = [
    HEADER_CHECKSUM,
    BODY_HASH,
    BODY_HASH + 4,
    BODY_HASH + 8,
    BODY_HASH + 12,
    BODY_HASH + 16,
];

fn slot_valid(slot: &[u8]) -> bool {
    STORED
        .iter()
        .zip(checksums(slot))
        .all(|(&offset, expected)| be32(slot, offset) == expected)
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
    let stored = STORED.map(|offset| (SLOTS_START + offset, Storage::U32Be));
    gamecube_card::integrity(
        &mut game,
        &Region {
            code: "pokemon_colosseum_checksum",
            message: "no Pokémon Colosseum save slot has a valid checksum",
            stored: &stored,
        },
        |_| true,
        |bytes| checksums(&bytes[SLOTS_START..SLOTS_START + SLOT_LENGTH]).to_vec(),
    );
    build(vec![game], BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::gamecube_card::testing::{apply, edit, fixture, recognized};
    use super::pokemon_gamecube::testing::{Shared, get, put};
    use super::*;

    const ID: &str = "pokemon-colosseum";

    /// The checksums written from the PKHeX rule, apart from the module's own code.
    fn seal(slot: &mut [u8]) {
        put(slot, 0x0c, 4, 0);
        let hash = Sha1::digest(&slot[..0x1dfd8]);
        let mut header = 0u32;
        for offset in [0x00, 0x04, 0x08, 0x0c, 0x10, 0x14] {
            header = header.wrapping_sub(get(slot, offset, 4));
        }
        header = header.wrapping_sub(get(slot, 0x18, 4) ^ !get(&hash, 0, 4));
        header = header.wrapping_sub(get(slot, 0x1c, 4) ^ !get(&hash, 4, 4));
        put(slot, 0x0c, 4, header);
        slot[0x1dfec..].copy_from_slice(&hash);
    }

    /// An unused place in the bag, money 0, and Pokémon in party places 1 and 6.
    fn plain() -> Vec<u8> {
        let mut slot = vec![0; SLOT_LENGTH];
        put(&mut slot, 0, 4, 0x0101_0000);
        put(&mut slot, 4, 4, 9);
        put(&mut slot, 0xa8, 2, 196);
        put(&mut slot, 0xa8 + 5 * 0x138, 2, 197);
        slot
    }

    /// A save whose second slot is the newest and holds `newest`.
    fn build(newest: &[u8]) -> Vec<u8> {
        let mut bytes = fixture(b"GC6E01\xff", SIZE);
        for (index, counter) in [(0, 8), (1, 9), (2, 7)] {
            let mut slot = if index == 1 { newest.to_vec() } else { plain() };
            put(&mut slot, 4, 4, counter);
            seal(&mut slot);
            cipher(&mut slot, false);
            bytes[0x6040 + index * 0x1e000..][..0x1e000].copy_from_slice(&slot);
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
        seal(&mut slot);
        assert_eq!(get(&slot, 0x0c, 4), 0x7a2f_549d);
        assert_eq!(get(&slot, 0x1dfec, 4), 0xd74d_8204);
        assert_eq!(checksums(&slot)[..2], [0x7a2f_549d, 0xd74d_8204]);
        let mut encrypted = slot.clone();
        cipher(&mut encrypted, false);
        let digest: [u8; 20] = Sha1::digest(&encrypted).into();
        assert_eq!(digest[..4], [0x0c, 0xe1, 0xb2, 0x77]);
        cipher(&mut encrypted, true);
        assert_eq!(encrypted, slot);
    }

    #[test]
    fn each_field_writes_its_bytes_in_the_newest_slot() {
        let plain = plain();
        shared(&plain).check_fields(&[
            ("trainer.money", 0xafc, 4, 9_999_999),
            ("trainer.coupons", 0xb00, 4, 1234),
            ("trainer.total_coupons", 0xb04, 4, 4321),
            ("party_1.friendship", 0xa8 + 0xb0, 2, 255),
            ("party_1.ev_hp", 0xa8 + 0x98, 2, 255),
            ("party_1.ev_speed", 0xa8 + 0xa2, 2, 7),
            ("party_1.iv_hp", 0xa8 + 0xa4, 2, 31),
            ("party_6.iv_speed", 0xa8 + 5 * 0x138 + 0xae, 2, 30),
            ("party_6.friendship", 0xa8 + 5 * 0x138 + 0xb0, 2, 3),
        ]);
        let bytes = build(&plain);
        for field in ["trainer.money", "party_1.iv_hp"] {
            let over = if field == "trainer.money" {
                10_000_000
            } else {
                32
            };
            assert!(apply(schemas, ID, &bytes, &[edit(field, over)]).is_err());
        }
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
        bytes[0x6040 + 0x1e000 + 0x100] ^= 1;
        assert!(recognized(schemas, ID, &bytes));
        let output = apply(schemas, ID, &bytes, &[edit("trainer.money", 5)]).expect("older slot");
        assert_eq!(output[0x6040 + 0x1e000..], bytes[0x6040 + 0x1e000..]);
        assert_ne!(
            output[0x6040..0x6040 + 0x1e000],
            bytes[0x6040..0x6040 + 0x1e000]
        );
        for slot in [0, 2] {
            bytes[0x6040 + slot * 0x1e000 + 0x100] ^= 1;
        }
        assert!(!recognized(schemas, ID, &bytes));
        assert!(apply(schemas, ID, &bytes, &[edit("trainer.money", 5)]).is_err());
    }
}
