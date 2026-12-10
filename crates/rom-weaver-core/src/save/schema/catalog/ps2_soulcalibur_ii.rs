use super::ps2_checksum::{StoredChecksum, at, stored_checksum};
use super::soulcalibur_ii_cipher::{self as cipher, KEY, MAIN, SAVE_SIZE};
use super::*;

// Fields, the stream cipher, and both checksums MUST follow this MIT-licensed source (Game Tools
// Collection revision ea24938c403e5e6b54a14d701b791f654080faa5).
// https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/soulcalibur-ii/saveEditor
// The edited file is the save directory's file named like the directory (Europe `BESLES-51799SC2`, USA
// `BASLUS-20643SC2`, Japan `BISLPS-25230SC2`, Korea `BKSCKA-20016SC2`); the identical `_1` copy next to it
// is left alone, as the template edits only the first file. The bytes before 0x1ff6 are obfuscated with a
// stream xor keyed by the little-endian word at 0x1ff6, so one routine both decodes and encodes. The key
// word, which is also the 16-bit key checksum, and the 64-bit value derived from the key at 0x1ff8 are not
// obfuscated. Offsets move by a per-release shift. The GameCube profiles (`soulcalibur_ii_gamecube.rs`)
// share the cipher and checksums through `soulcalibur_ii_cipher.rs`.
// Only gold and the clear count are exposed; the real GTC saves hold zero for both, so those two offsets
// are taken from the template, not from the sample data.
const TITLE: &str = "SoulCalibur II (PlayStation 2)";
const DESCRIPTION: &str = "Edits gold and the clear count in the main file of a PlayStation 2 save (memory card, .psu, or .psv). The key and main checksums are validated and rewritten. Requires a game-made save.";
const RELEASES: [(&str, &str, isize); 4] = [
    ("europe", "Europe", 0),
    ("usa", "USA", -1),
    ("japan", "Japan", -3),
    ("korea", "Korea", -1),
];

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
        decode: cipher::obfuscate,
        encode: cipher::obfuscate,
    });
    stored_checksum(
        &mut game,
        StoredChecksum::new(
            "the SoulCalibur II key checksum is invalid",
            at(KEY, Storage::U16Le),
        ),
        |bytes| i64::from(cipher::key_checksum(bytes)),
    );
    for word in 0..2 {
        stored_checksum(
            &mut game,
            StoredChecksum::new(
                "the SoulCalibur II main checksum is invalid",
                at(MAIN + word * 4, Storage::U32Le),
            ),
            move |bytes| i64::from(cipher::main_checksum(bytes)[word]),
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
