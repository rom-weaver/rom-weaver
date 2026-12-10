use super::*;

// Fields MUST follow this MIT-licensed source (Game Tools Collection revision
// ea24938c403e5e6b54a14d701b791f654080faa5).
// https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/kingdom-hearts/saveEditor
// The edited file is one slot's file, named like its save directory (Europe/Australia `BESCES-50967-NN`,
// USA `BASLUS-20370-NN`, and the French, German, Italian, and Spanish `BESCES-5096N-NN`); the container layer
// extracts the first one on the card. The template defines no checksum, so none is checked or written. Every
// real slot starts with the version word 4. The Japanese layout hides the difficulty, so Japan and the Final
// Mix release, and the HD remix save, are not supported. The slot's `system.bin` file is not edited; party,
// magic, items, and abilities are not exposed.
const SAVE_SIZE: usize = 93_184;

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut game = GameDefinition::new(
        "kingdom-hearts-ps2".into(),
        "Kingdom Hearts (PlayStation 2, Europe/USA)".into(),
        "playstation-2".into(),
        SAVE_SIZE,
    );
    game.description = "Edits Munny and difficulty in one slot file of a Europe or USA PlayStation 2 save (memory card, .psu, or .psv). Requires a game-made save; the game has no checksum in this layout.".into();
    game.signatures = vec![SignatureDefinition {
        offset: 0,
        bytes: vec![4, 0, 0, 0],
    }];
    game.fields = vec![
        catalog_field("munny", "Munny", 0x1641c, Storage::U32Le)
            .min(0)
            .max(99_999),
        catalog_field("difficulty", "Difficulty", 0x16418, Storage::U32Le)
            .min(0)
            .max(1)
            .choices(choices(&[("Normal", 0), ("Expert", 1)])),
    ];
    build(vec![game], BTreeMap::new(), true)
}
