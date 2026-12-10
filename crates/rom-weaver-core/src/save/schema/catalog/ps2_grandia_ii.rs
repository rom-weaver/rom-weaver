use super::*;

// Fields MUST follow this MIT-licensed source (Game Tools Collection revision
// ea24938c403e5e6b54a14d701b791f654080faa5).
// https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/grandia-ii/saveEditor
// The edited file is one slot's file, named like its save directory (Europe `BESLES-50498G..`, USA
// `BASLUS-20194G..`, Japan/Asia `BISLPM-65081G..`); the container layer extracts the first one on the
// card. The template defines no checksum, so none is checked or written. The preview text `GRANDIA2 `
// at 0x12 is seen in every real slot and is the only recognition evidence. Level, experience, equipment,
// and skills are linked to hidden bytes (the next-level threshold) and are not exposed.
const SAVE_SIZE: usize = 4096;
const CHARACTERS: [&str; 7] = [
    "Ryudo",
    "Elena",
    "Millenia",
    "Roan",
    "Tio",
    "Mareg",
    "Roan (Prince)",
];
const CHARACTER_STRIDE: usize = 0x6c;
const STATS: [(&str, &str, usize); 6] = [
    ("strength", "Strength", 0x110),
    ("vitality", "Vitality", 0x112),
    ("agility", "Agility", 0x114),
    ("speed", "Speed", 0x116),
    ("magic", "Magic", 0x118),
    ("mentality", "Mentality", 0x11a),
];

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut game = GameDefinition::new(
        "grandia-ii-ps2".into(),
        "Grandia II (PlayStation 2)".into(),
        "playstation-2".into(),
        SAVE_SIZE,
    );
    game.description = "Edits gold, coins, and character stats in one slot file of a PlayStation 2 save (memory card, .psu, or .psv). Requires a game-made save; the game has no checksum in this layout.".into();
    game.signatures = vec![SignatureDefinition {
        offset: 0x12,
        bytes: b"GRANDIA2 ".to_vec(),
    }];
    game.fields = vec![
        catalog_field("gold", "Gold", 0xa0, Storage::U32Le)
            .min(0)
            .max(9_999_999),
        catalog_field("special_coins", "Special coins", 0xa4, Storage::U32Le)
            .min(0)
            .max(99_999),
        catalog_field("magic_coins", "Magic coins", 0xa8, Storage::U32Le)
            .min(0)
            .max(99_999),
    ];
    for (index, name) in CHARACTERS.iter().enumerate() {
        for (id, label, offset) in STATS {
            game.fields.push(
                catalog_field(
                    &format!("character_{}.{id}", index + 1),
                    &format!("{name}: {label}"),
                    offset + index * CHARACTER_STRIDE,
                    Storage::U16Le,
                )
                .min(0)
                .max(999),
            );
        }
    }
    build(vec![game], BTreeMap::new(), true)
}
