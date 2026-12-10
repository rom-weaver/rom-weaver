use super::ps2_checksum::{StoredChecksum, at, stored_checksum};
use super::*;

// Fields, the table-driven checksum, and its table MUST follow this MIT-licensed source (Game Tools
// Collection revision ea24938c403e5e6b54a14d701b791f654080faa5).
// https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/kingdom-hearts-ii/saveEditor
// The edited file is one slot's file, named like its save directory (Europe/Australia `BESLES-54114`, USA
// `BASLUS-21005-N`, and the French, German, Italian, and Spanish `BESLES-5423N-N`); the container layer
// extracts the first one on the card. The checksum covers 0..0xb4e0 without its own four bytes at 8 and is
// stored at 8: start 0xffffffff, shift left by 8 and xor the table entry of `byte ^ (crc >> 24)`, then invert.
// The Japanese and Final Mix layouts differ and are not supported; the HD remix save is skipped. Party,
// abilities, items, and drive forms are not exposed.
const SAVE_SIZE: usize = 0xb4e0;
const CHECKSUM_OFFSET: usize = 8;
/// The game's CRC table is linear: an entry is the xor of the basis entries of its set bits.
const CRC_BASIS: [u32; 8] = [
    0x8b17e770, 0x12eed357, 0x25dda6ae, 0x4bbb4d5c, 0x97769ab8, 0x2a2c28c7, 0x5458518e, 0xa8b0a31c,
];
const CRC_TABLE: [u32; 256] = {
    let mut table = [0u32; 256];
    let mut index = 1;
    while index < 256 {
        let mut bit = 0;
        while bit < 8 {
            if index & (1 << bit) != 0 {
                table[index] ^= CRC_BASIS[bit];
            }
            bit += 1;
        }
        index += 1;
    }
    table
};

fn checksum(bytes: &[u8]) -> u32 {
    let mut crc = 0xffff_ffffu32;
    for (offset, byte) in bytes.iter().enumerate() {
        if !(CHECKSUM_OFFSET..CHECKSUM_OFFSET + 4).contains(&offset) {
            let index = (u32::from(*byte) ^ (crc >> 24)) & 0xff;
            crc = (crc << 8) ^ CRC_TABLE[index as usize];
        }
    }
    !crc
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut game = GameDefinition::new(
        "kingdom-hearts-ii-ps2".into(),
        "Kingdom Hearts II (PlayStation 2, Europe/USA)".into(),
        "playstation-2".into(),
        SAVE_SIZE,
    );
    game.description = "Edits Munny, difficulty, and the bonus level in one slot file of a Europe or USA PlayStation 2 save (memory card, .psu, or .psv). The checksum is validated and rewritten. Requires a game-made save.".into();
    game.fields = vec![
        catalog_field("munny", "Munny", 0x1600, Storage::U32Le)
            .min(0)
            .max(999_999),
        catalog_field("difficulty", "Difficulty", 0x1658, Storage::U8)
            .min(0)
            .max(2)
            .choices(choices(&[
                ("Beginner Mode", 0),
                ("Standard Mode", 1),
                ("Proud Mode", 2),
            ])),
        catalog_field("bonus_level", "Bonus level", 0x2608, Storage::U8)
            .min(0)
            .max(50),
    ];
    stored_checksum(
        &mut game,
        StoredChecksum::new(
            "the Kingdom Hearts II checksum is invalid",
            at(CHECKSUM_OFFSET, Storage::U32Le),
        ),
        |bytes| i64::from(checksum(bytes)),
    );
    build(vec![game], BTreeMap::new(), true)
}
