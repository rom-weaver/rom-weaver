use super::*;

// General fields and the XOR checksum MUST follow this MIT-licensed source (Game Tools Collection
// revision ea24938c403e5e6b54a14d701b791f654080faa5).
// https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/dead-or-alive-2/saveEditor
// The edited file is the save directory's file named like the directory (Europe `BESCES-50003`,
// USA `BASLUS-20071`, Japan `BISLPS-25026`); the container layer extracts it. The checksum is the
// XOR of bytes 0..0x1978, stored at 0x1978. Costumes, characters' percentages, and collection items
// are linked to other bytes and are not exposed.
const SAVE_SIZE: usize = 0x1979;
const CHECKSUM_OFFSET: usize = 0x1978;
const MAX_PLAYTIME_SECONDS: i64 = 99 * 3600 + 59 * 60 + 59;
const FLAGS: [(&str, &str, usize); 4] = [
    ("unlocked_bayman", "Bayman unlocked", 0x1806),
    ("unlocked_tengu", "Tengu unlocked", 0x1805),
    ("unlocked_collection", "Collection menu unlocked", 0x1818),
    ("unlocked_cg_gallery", "CG Gallery menu unlocked", 0x1807),
];

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut game = GameDefinition::new(
        "dead-or-alive-2-ps2".into(),
        "Dead or Alive 2 (PlayStation 2)".into(),
        "playstation-2".into(),
        SAVE_SIZE,
    );
    game.description = "Edits playtime, points, games played, and unlocked characters and menus in the save file of a PlayStation 2 save (memory card, .psu, or .psv). The XOR checksum is validated and rewritten. Requires a game-made save.".into();
    game.checksums = vec![ChecksumDefinition {
        start: Some(0),
        length: Some(CHECKSUM_OFFSET),
        ..ChecksumDefinition::new(ChecksumAlgorithm::Xor8, CHECKSUM_OFFSET)
    }];
    game.fields = vec![
        catalog_field(
            "playtime_seconds",
            "Playtime (seconds)",
            0x92c,
            Storage::U32Le,
        )
        .min(0)
        .max(MAX_PLAYTIME_SECONDS),
        catalog_field("points", "Points", 0x1816, Storage::U8),
        catalog_field("games_played", "Total games played", 0x1817, Storage::U8),
    ];
    for (id, label, offset) in FLAGS {
        game.fields
            .push(catalog_field(id, label, offset, Storage::Bit).bit(0));
    }
    build(vec![game], BTreeMap::new(), true)
}
