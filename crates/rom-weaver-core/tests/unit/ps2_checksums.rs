//! Known-answer checksum vectors for the PlayStation 2 editors. Each case fills a save with a
//! fixed byte pattern, stores the checksum bytes below, and expects the editor to accept the
//! save, to reject a one-bit change in every covered byte listed, and to accept a change in each
//! uncovered byte listed. The stored bytes were computed outside this crate by a bitwise CRC and
//! sum implementation checked against the standard check values (`123456789`) and against the
//! stored checksums of real Game Tools Collection saves (revision
//! ea24938c403e5e6b54a14d701b791f654080faa5), using the template's own CRC tables for Final
//! Fantasy X and Kingdom Hearts II.

use super::*;

struct ChecksumCase {
    name: &'static str,
    game: &'static str,
    size: usize,
    /// Bytes written over the pattern before the checksum is computed.
    setup: &'static [(usize, &'static [u8])],
    /// The expected checksum bytes and where the save stores them.
    stored: &'static [(usize, &'static [u8])],
    covered: &'static [usize],
    uncovered: &'static [usize],
}

impl ChecksumCase {
    fn save(&self) -> Vec<u8> {
        let mut bytes: Vec<u8> = (0..self.size).map(|index| (index * 31 + 7) as u8).collect();
        for (offset, data) in self.setup.iter().chain(self.stored) {
            bytes[*offset..offset + data.len()].copy_from_slice(data);
        }
        bytes
    }

    fn accepts(&self, bytes: Vec<u8>) -> bool {
        let registry = SaveGameRegistry::default();
        let game = registry
            .definitions()
            .into_iter()
            .find(|definition| definition.identity.id == self.game)
            .unwrap_or_else(|| panic!("{} is not registered", self.game))
            .identity;
        let input = SaveDetectionInput {
            bytes,
            selected_game: Some(self.game.into()),
            rom_sha1: None,
        };
        registry.parse(&input, &game).is_ok_and(|document| {
            matches!(
                document.integrity.state,
                SaveIntegrityState::Valid | SaveIntegrityState::ValidWithWarnings
            )
        })
    }
}

/// Slots 1 and 12 are in use; the other ten entries are empty.
const HACK_SETUP: &[(usize, &[u8])] = &[
    (0x0, &[0x01]),
    (0x1c, &[0x00]),
    (0x38, &[0x00]),
    (0x54, &[0x00]),
    (0x70, &[0x00]),
    (0x8c, &[0x00]),
    (0xa8, &[0x00]),
    (0xc4, &[0x00]),
    (0xe0, &[0x00]),
    (0xfc, &[0x00]),
    (0x118, &[0x00]),
    (0x134, &[0x01]),
];

const CASES: &[ChecksumCase] = &[
    ChecksumCase {
        name: "final_fantasy_x",
        game: "final-fantasy-x-ps2",
        size: 0x64f8,
        setup: &[],
        stored: &[(0x64f4, &[0xa2, 0x25]), (0x1a, &[0xa2, 0x25])],
        covered: &[0x40, 0x64f3],
        uncovered: &[0x3f, 0x64f6, 0x64f7],
    },
    ChecksumCase {
        name: "kingdom_hearts_ii",
        game: "kingdom-hearts-ii-ps2",
        size: 0xb4e0,
        setup: &[],
        stored: &[(0x8, &[0x31, 0x47, 0x3e, 0x0c])],
        covered: &[0x0, 0x7, 0xc, 0xb4df],
        uncovered: &[],
    },
    ChecksumCase {
        name: "timesplitters_2",
        game: "timesplitters-2-ps2",
        size: 0x20f54,
        setup: &[(0x0, &[0x54, 0x53, 0x32, 0x21]), (0x4, &[0x01])],
        stored: &[(0x20f50, &[0x9f, 0xed, 0x55, 0x87])],
        covered: &[0x4, 0x5, 0x20f4f],
        uncovered: &[],
    },
    ChecksumCase {
        name: "dead_or_alive_2",
        game: "dead-or-alive-2-ps2",
        size: 0x1979,
        setup: &[(0x0, &[0x5a])],
        stored: &[(0x1978, &[0x5d])],
        covered: &[0x0, 0x1977],
        uncovered: &[],
    },
    ChecksumCase {
        name: "devil_may_cry_slot_10",
        game: "devil-may-cry-ps2-slot-10",
        size: 0x970,
        setup: &[],
        stored: &[(0x8, &[0x50, 0xab, 0x04, 0x00])],
        covered: &[0x10, 0x96f],
        uncovered: &[0x0, 0xf],
    },
    ChecksumCase {
        name: "devil_may_cry_system",
        game: "devil-may-cry-ps2-system",
        size: 0x104,
        setup: &[],
        stored: &[(0x0, &[0x80, 0x7f, 0x00, 0x00])],
        covered: &[0x4, 0x103],
        uncovered: &[],
    },
    ChecksumCase {
        name: "dragon_quest_viii",
        game: "dragon-quest-the-journey-of-the-cursed-king-ps2",
        size: 0x5ce0,
        setup: &[(0x40, &[0xff])],
        stored: &[(0x8, &[0x08, 0x4a, 0x00, 0x00])],
        covered: &[0x40, 0x2e40],
        uncovered: &[0x3f, 0x41, 0x7f, 0x2e80],
    },
    ChecksumCase {
        name: "budokai_tenkaichi_2",
        game: "dragon-ball-z-budokai-tenkaichi-2-ps2",
        size: 0x4000,
        setup: &[],
        stored: &[
            (0x0, &[0xf2, 0x00, 0x00, 0x00]),
            (0x4, &[0x70, 0x00, 0x00, 0x00]),
        ],
        covered: &[0x8, 0x9, 0x3ffe, 0x3fff],
        uncovered: &[],
    },
    ChecksumCase {
        name: "the_bouncer",
        game: "the-bouncer-ps2",
        size: 0x4000,
        setup: &[(0x1420, &[0x00])],
        stored: &[
            (0x2c, &[0xad, 0x8f, 0x57, 0x40]),
            (0x42c, &[0xad, 0x8f, 0x57, 0x40]),
            (0x82c, &[0xad, 0x8f, 0x57, 0x40]),
            (0xc2c, &[0xad, 0x8f, 0x57, 0x40]),
            (0x102c, &[0xad, 0x8f, 0x57, 0x40]),
            (0x182c, &[0xad, 0x8f, 0x57, 0x40]),
            (0x1c2c, &[0xad, 0x8f, 0x57, 0x40]),
            (0x202c, &[0xad, 0x8f, 0x57, 0x40]),
            (0x242c, &[0xad, 0x8f, 0x57, 0x40]),
            (0x282c, &[0xad, 0x8f, 0x57, 0x40]),
            (0x2c2c, &[0xad, 0x8f, 0x57, 0x40]),
            (0x302c, &[0xad, 0x8f, 0x57, 0x40]),
            (0x342c, &[0xad, 0x8f, 0x57, 0x40]),
            (0x382c, &[0xad, 0x8f, 0x57, 0x40]),
            (0x3c2c, &[0xad, 0x8f, 0x57, 0x40]),
        ],
        covered: &[0x0, 0x1df, 0x3c00, 0x3ddf],
        uncovered: &[0x1e0, 0x3ff, 0x3de0, 0x3fff, 0x1410, 0x142c],
    },
    ChecksumCase {
        name: "dot_hack_extended",
        game: "dot-hack-infection-ps2-europe",
        size: 0x6a380,
        setup: HACK_SETUP,
        stored: &[(0x16, &[0xd6, 0x7a]), (0x14a, &[0x26, 0x7c])],
        covered: &[0x150, 0x8ed3, 0x615fc, 0x6a37f],
        uncovered: &[0x1a9dc, 0x2375f],
    },
    ChecksumCase {
        name: "dot_hack_standard",
        game: "dot-hack-infection-ps2-usa-japan",
        size: 0x63f90,
        setup: HACK_SETUP,
        stored: &[(0x16, &[0x68, 0x55]), (0x14a, &[0x68, 0x55])],
        covered: &[0x150, 0x867f, 0x5ba60, 0x63f8f],
        uncovered: &[0x190e0, 0x2160f],
    },
];

#[test]
fn every_checksum_matches_its_independent_value() {
    for case in CASES {
        assert!(
            case.accepts(case.save()),
            "{} rejects its own checksum",
            case.name
        );
    }
}

#[test]
fn a_change_in_a_covered_byte_is_rejected() {
    for case in CASES {
        for &offset in case.covered {
            let mut bytes = case.save();
            bytes[offset] ^= 1;
            assert!(
                !case.accepts(bytes),
                "{} ignores byte {offset:#x}",
                case.name
            );
        }
    }
}

#[test]
fn a_change_outside_the_covered_range_is_accepted() {
    for case in CASES {
        for &offset in case.uncovered {
            let mut bytes = case.save();
            bytes[offset] ^= 1;
            assert!(case.accepts(bytes), "{} covers byte {offset:#x}", case.name);
        }
    }
}
