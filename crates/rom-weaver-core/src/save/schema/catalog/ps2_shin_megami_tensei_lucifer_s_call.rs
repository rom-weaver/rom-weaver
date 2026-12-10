use super::*;

// Fields MUST follow this MIT-licensed source (Game Tools Collection revision
// ea24938c403e5e6b54a14d701b791f654080faa5).
// https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/shin-megami-tensei-lucifer-s-call/saveEditor
// The edited file is one slot's file, named like its save directory (Europe `BESLES-53363-dds3-N`,
// USA `BASLUS-20911-dds3-N`); the container layer extracts the first one on the card. The template
// defines no checksum, so none is checked or written. The Japanese, Korean, and Maniax layouts shift
// offsets and are not supported. The file starts with `VER` and version byte 5 in every real slot.
// Names, demons, items, and the location (big-endian) are not exposed.
const SAVE_SIZE: usize = 107_792;
const OPTIONS: usize = 0x11ab8;

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut game = GameDefinition::new(
        "shin-megami-tensei-lucifer-s-call-ps2".into(),
        "Shin Megami Tensei: Lucifer's Call (PlayStation 2, Europe/USA)".into(),
        "playstation-2".into(),
        SAVE_SIZE,
    );
    game.description = "Edits Macca, difficulty, playtime, and options in one slot file of a Europe or USA PlayStation 2 save (memory card, .psu, or .psv). Requires a game-made save; the game has no checksum in this layout.".into();
    game.signatures = vec![SignatureDefinition {
        offset: 0,
        bytes: b"VER\x05".to_vec(),
    }];
    game.fields = vec![
        catalog_field("macca", "Macca", 0xa48, Storage::U32Le)
            .min(0)
            .max(9_999_999),
        catalog_field("difficulty", "Difficulty", 0x99e, Storage::U8)
            .min(0)
            .max(4)
            .choices(choices(&[("Hard", 0), ("Normal", 4)])),
        catalog_field(
            "playtime_ticks",
            "Playtime (30 ticks per second)",
            0x3c,
            Storage::U32Le,
        )
        .min(0),
        catalog_field(
            "cycle_playtime_ticks",
            "Cycle playtime (30 ticks per second)",
            0x38,
            Storage::U32Le,
        )
        .min(0),
        catalog_field(
            "amala_network",
            "Amala Network unlocked",
            0x841,
            Storage::Bit,
        )
        .bit(5),
        catalog_field("menu_memory", "Menu memory", OPTIONS, Storage::Bit).bit(2),
        catalog_field("auto_memory", "Auto memory", OPTIONS, Storage::Bit).bit(3),
    ];
    build(vec![game], BTreeMap::new(), true)
}
