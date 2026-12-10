use super::ps2_checksum::{at, stored_checksum};
use super::*;

// Fields, the stream cipher, and both checksums MUST follow this MIT-licensed source (Game Tools
// Collection revision ea24938c403e5e6b54a14d701b791f654080faa5).
// https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/soulcalibur-ii/saveEditor
// The edited file is the save directory's file named like the directory (Europe `BESLES-51799SC2`, USA
// `BASLUS-20643SC2`, Japan `BISLPS-25230SC2`, Korea `BKSCKA-20016SC2`); the identical `_1` copy next to it
// is left alone, as the template edits only the first file. The whole 0x2000-byte file is obfuscated with a
// stream xor keyed by the little-endian word at 0x1ff6, which the stream leaves alone, so one routine both
// decodes and encodes. A 16-bit key checksum sits at 0x1ff6 and a 64-bit value derived from the key at
// 0x1ff8. Offsets move by a per-release shift. The same cipher and checksums appear in the GameCube
// profiles (`soulcalibur_ii_gamecube.rs`); they are repeated here so the two ports can merge independently.
// Only gold and the clear count are exposed; the real GTC saves hold zero for both, so those two offsets
// are taken from the template, not from the sample data.
const SAVE_SIZE: usize = 0x2000;
const KEY: usize = 0x1ff6;
const MAIN: usize = 0x1ff8;
const TITLE: &str = "SoulCalibur II (PlayStation 2)";
const DESCRIPTION: &str = "Edits gold and the clear count in the main file of a PlayStation 2 save (memory card, .psu, or .psv). The key and main checksums are validated and rewritten. Requires a game-made save.";
const RELEASES: [(&str, &str, isize); 4] = [
    ("europe", "Europe", 0),
    ("usa", "USA", -1),
    ("japan", "Japan", -3),
    ("korea", "Korea", -1),
];

fn obfuscate(data: &mut [u8]) {
    let key = u16::from_le_bytes([data[KEY], data[KEY + 1]]);
    let mut xor = ((key >> 3) | ((key & 0x7) << 13)) ^ 0xeb7d;
    for byte in &mut data[..SAVE_SIZE - 0xa] {
        *byte ^= xor as u8;
        xor = ((xor >> 1) | ((xor & 1) << 15))
            .wrapping_mul(5)
            .wrapping_add(1);
    }
}

fn key_checksum(bytes: &[u8]) -> i64 {
    let sum = bytes[..KEY].chunks_exact(2).fold(0xa2f1u16, |sum, pair| {
        sum.wrapping_add(u16::from(pair[0]) * 7)
            .wrapping_add(u16::from(pair[1]) * 7)
    }) ^ 0xeb7d;
    i64::from(sum.rotate_left(3))
}

/// The two little-endian words of the main checksum: `BESTGAME` xor-ed with a key stream that starts at
/// the key word.
fn main_checksum(bytes: &[u8]) -> [u32; 2] {
    let mut xor = u16::from_le_bytes([bytes[KEY], bytes[KEY + 1]]);
    let mut words = [0u32; 2];
    for (index, letter) in b"BESTGAME".iter().enumerate() {
        words[index / 4] |= u32::from(*letter ^ xor as u8) << ((index % 4) * 8);
        xor = ((xor >> 5) | ((xor & 0x1f) << 11))
            .wrapping_mul(5)
            .wrapping_add(1);
    }
    words
}

fn release(slug: &str, label: &str, shift: isize) -> GameDefinition {
    let offset = |base: usize| base.checked_add_signed(shift).expect("shifted offset");
    let mut game = GameDefinition::new(
        format!("soulcalibur-ii-ps2-{slug}"),
        format!("SoulCalibur II (PlayStation 2, {label})"),
        "playstation-2".into(),
        SAVE_SIZE,
    )
    .variant_of(TITLE, label.into());
    game.description = DESCRIPTION.into();
    game.fields = vec![
        catalog_field("gold", "Gold", offset(0x283), Storage::U32Le).max(99_999_900),
        catalog_field("clear_count", "Clear count", offset(0x287), Storage::U32Le).max(99_999_999),
    ];
    game.runtime.codec = Some(runtime::ByteCodec {
        region: 0..SAVE_SIZE,
        decode: obfuscate,
        encode: obfuscate,
    });
    stored_checksum(
        &mut game,
        "the SoulCalibur II key checksum is invalid".into(),
        None,
        at(KEY, Storage::U16Le),
        key_checksum,
    );
    for word in 0..2 {
        stored_checksum(
            &mut game,
            "the SoulCalibur II main checksum is invalid".into(),
            None,
            at(MAIN + word * 4, Storage::U32Le),
            move |bytes| i64::from(main_checksum(bytes)[word]),
        );
    }
    game
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let games = RELEASES
        .iter()
        .map(|&(slug, label, shift)| release(slug, label, shift))
        .collect();
    build(games, BTreeMap::new(), true)
}
