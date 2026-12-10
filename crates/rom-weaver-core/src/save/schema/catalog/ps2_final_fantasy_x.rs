use super::ps2_checksum::{StoredChecksum, at, stored_checksum};
use super::*;

// Fields, the two checksums, and the CRC table MUST follow this MIT-licensed source (Game Tools
// Collection revision ea24938c403e5e6b54a14d701b791f654080faa5).
// https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/final-fantasy-x/saveEditor
// The edited file is one slot's file, named like its save directory (`BESCES-50490FF0906NN` and the
// other regions' `...FF0906NN`); the container layer extracts the first one on
// the card. The checksum is a CRC over 0x40..0x64f8. The four stored bytes at 0x64f4 count as
// zero. It starts at 0xffff. Per byte it shifts left by 8 and xors the table entry of
// `byte ^ (crc >> 8)`. It is then inverted, stored at 0x64f4, and copied to 0x1a. The HD Remaster and the original Japanese release (`BISLPS-25050FF0428NN`, whose real saves store a zero checksum) are skipped.
// Characters, equipment, and sphere grids are not exposed.
const SAVE_SIZE: usize = 0x64f8;
const CRC_START: usize = 0x40;
const CRC_END: usize = 0x64f4;
const CHECKSUM_OFFSET: usize = 0x64f4;
const CHECKSUM_COPY_OFFSET: usize = 0x1a;
/// The CRC-16/CCITT table (polynomial 0x1021), except that the game's last entry is 0.
const CRC_TABLE: [u16; 256] = {
    let mut table = [0u16; 256];
    let mut index = 0;
    while index < 255 {
        let mut value = (index as u16) << 8;
        let mut bit = 0;
        while bit < 8 {
            value = if value & 0x8000 != 0 {
                (value << 1) ^ 0x1021
            } else {
                value << 1
            };
            bit += 1;
        }
        table[index] = value;
        index += 1;
    }
    table
};

fn checksum(bytes: &[u8]) -> u16 {
    let mut crc = 0xffffu16;
    // The stored checksum's own four bytes count as zero.
    let covered = bytes[CRC_START..CRC_END].iter().chain(&[0u8; 4]);
    for byte in covered {
        let index = (u16::from(*byte) ^ (crc >> 8)) & 0xff;
        crc = CRC_TABLE[index as usize] ^ (crc << 8);
    }
    !crc
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut game = GameDefinition::new(
        "final-fantasy-x-ps2".into(),
        "Final Fantasy X (PlayStation 2)".into(),
        "playstation-2".into(),
        SAVE_SIZE,
    );
    game.description = "Edits Gil and the Blitzball win count in one slot file of a PlayStation 2 save (memory card, .psu, or .psv). Both checksum copies are validated and rewritten. Requires a game-made save.".into();
    game.fields = vec![
        catalog_field("gil", "Gil", 0x3d88, Storage::U32Le)
            .min(0)
            .max(999_999_999),
        catalog_field("total_wins", "Total wins", 0x1792, Storage::U16Le)
            .min(0)
            .max(65_000),
    ];
    for offset in [CHECKSUM_OFFSET, CHECKSUM_COPY_OFFSET] {
        stored_checksum(
            &mut game,
            StoredChecksum::new(
                "a Final Fantasy X checksum is invalid",
                at(offset, Storage::U16Le),
            ),
            |bytes| i64::from(checksum(bytes)),
        );
    }
    build(vec![game], BTreeMap::new(), true)
}
