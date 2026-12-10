use super::ps2_checksum::{StoredChecksum, at, stored_checksum};
use super::*;

// Fields and the checksum MUST follow this MIT-licensed source (Game Tools Collection revision
// ea24938c403e5e6b54a14d701b791f654080faa5).
// https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/dragon-quest-the-journey-of-the-cursed-king/saveEditor
// The edited file is one slot's file, named like its save directory (Europe `BESLES-53974dq8_N`, USA
// `BASLUS-21207dq8_N`, Japan/Asia `BISLPM-65888dq8_N`); the container layer extracts the first one on
// the card. The checksum is the sum of `byte % 255` over every 0x40th byte from 0x40 up to 0x2e80,
// stored as a 32-bit little-endian value at 8. Party, items, and monster records are not exposed.
const SAVE_SIZE: usize = 23_776;
const CHECKSUM_OFFSET: usize = 8;
const SUM_START: usize = 0x40;
const SUM_END: usize = 0x2e80;
const SUM_STRIDE: usize = 0x40;
/// A counter stored as a 32-bit value, or as a 16-bit value for the mini medals.
struct Counter {
    id: &'static str,
    label: &'static str,
    offset: usize,
    max: i64,
}

const COUNTERS: [Counter; 10] = [
    Counter {
        id: "gold_coins",
        label: "Gold coins",
        offset: 0xa40,
        max: 99_999_999,
    },
    Counter {
        id: "casino_tokens",
        label: "Casino tokens",
        offset: 0x5c50,
        max: 99_999_999,
    },
    Counter {
        id: "battles",
        label: "Battles",
        offset: 0x1740,
        max: 999_999,
    },
    Counter {
        id: "victories",
        label: "Victories",
        offset: 0x174c,
        max: 999_999,
    },
    Counter {
        id: "times_fled",
        label: "Times fled",
        offset: 0x1754,
        max: 999_999,
    },
    Counter {
        id: "times_wiped_out",
        label: "Times wiped out",
        offset: 0x1758,
        max: 999_999,
    },
    Counter {
        id: "monsters_defeated",
        label: "Monsters defeated",
        offset: 0x1744,
        max: 999_999,
    },
    Counter {
        id: "monsters_intimidated",
        label: "Monsters intimidated",
        offset: 0x57b4,
        max: 999_999,
    },
    Counter {
        id: "total_gold_obtained",
        label: "Total gold obtained",
        offset: 0x175c,
        max: 99_999_999,
    },
    Counter {
        id: "mini_medals_given",
        label: "Mini medals given to Minnie",
        offset: 0x1ac,
        max: 115,
    },
];

fn checksum(bytes: &[u8]) -> u32 {
    (SUM_START..SUM_END)
        .step_by(SUM_STRIDE)
        .map(|offset| u32::from(bytes[offset]) % 0xff)
        .sum()
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut game = GameDefinition::new(
        "dragon-quest-the-journey-of-the-cursed-king-ps2".into(),
        "Dragon Quest: The Journey of the Cursed King (PlayStation 2)".into(),
        "playstation-2".into(),
        SAVE_SIZE,
    );
    game.description = "Edits gold, casino tokens, and battle statistics in one slot file of a PlayStation 2 save (memory card, .psu, or .psv). The checksum is validated and rewritten. Requires a game-made save.".into();
    for counter in COUNTERS {
        let storage = if counter.id == "mini_medals_given" {
            Storage::U16Le
        } else {
            Storage::U32Le
        };
        game.fields.push(
            catalog_field(counter.id, counter.label, counter.offset, storage)
                .min(0)
                .max(counter.max),
        );
    }
    stored_checksum(
        &mut game,
        StoredChecksum::new(
            "the Dragon Quest VIII checksum is invalid",
            at(CHECKSUM_OFFSET, Storage::U32Le),
        ),
        |bytes| i64::from(checksum(bytes)),
    );
    build(vec![game], BTreeMap::new(), true)
}
