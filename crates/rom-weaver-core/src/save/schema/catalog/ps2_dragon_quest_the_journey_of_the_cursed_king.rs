use super::ps2_checksum::{at, stored_checksum};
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
const COUNTERS: [(&str, &str, usize, i64); 10] = [
    ("gold_coins", "Gold coins", 0xa40, 99_999_999),
    ("casino_tokens", "Casino tokens", 0x5c50, 99_999_999),
    ("battles", "Battles", 0x1740, 999_999),
    ("victories", "Victories", 0x174c, 999_999),
    ("times_fled", "Times fled", 0x1754, 999_999),
    ("times_wiped_out", "Times wiped out", 0x1758, 999_999),
    ("monsters_defeated", "Monsters defeated", 0x1744, 999_999),
    (
        "monsters_intimidated",
        "Monsters intimidated",
        0x57b4,
        999_999,
    ),
    (
        "total_gold_obtained",
        "Total gold obtained",
        0x175c,
        99_999_999,
    ),
    (
        "mini_medals_given",
        "Mini medals given to Minnie",
        0x1ac,
        115,
    ),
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
    for (id, label, offset, max) in COUNTERS {
        let storage = if id == "mini_medals_given" {
            Storage::U16Le
        } else {
            Storage::U32Le
        };
        game.fields
            .push(catalog_field(id, label, offset, storage).min(0).max(max));
    }
    stored_checksum(
        &mut game,
        "the Dragon Quest VIII checksum is invalid".into(),
        None,
        at(CHECKSUM_OFFSET, Storage::U32Le),
        |bytes| i64::from(checksum(bytes)),
    );
    build(vec![game], BTreeMap::new(), true)
}
