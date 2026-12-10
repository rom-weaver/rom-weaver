use super::ps2_checksum::{StoredChecksum, at, stored_checksum};
use super::*;

// Fields and the checksum MUST follow this MIT-licensed source (Game Tools Collection revision
// ea24938c403e5e6b54a14d701b791f654080faa5); the character names come from its `utils/resource.ts`.
// https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/dragon-ball-z-budokai-tenkaichi-2/saveEditor
// The edited file is the save directory's file named like the directory (Europe `BESLES-54164DBZT2`,
// USA `BASLUS-21441DBZT2`, Japan `BISLPS-25690DBZSN`, Korea `BKSLKA-25397DBZSN`); the container layer
// extracts it. The checksum sums the little-endian 16-bit words in 0x8..0x4000; the two 32-bit words at 0
// hold bits 8..16 and bits 0..8 of that sum. The extra-character flags that the GameCube layout shifts
// by are not part of this layout and the Dragon Adventure, item, and Z-soul records are not exposed.
const SAVE_SIZE: usize = 0x4000;
const SUM_START: usize = 8;
const ZENI: usize = 0x283c;
const UNLOCKED_CHARACTERS: usize = 0x1f30;
const CHARACTERS: [(usize, &str); 129] = [
    (0x1ae, "Goku"),
    (0x1af, "Super Saiyan Goku"),
    (0x1b0, "Super Saiyan 2 Goku"),
    (0x1b1, "Super Saiyan 3 Goku"),
    (0x1b2, "Gohan (Child)"),
    (0x1b3, "Gohan (Kid)"),
    (0x1b4, "Super Saiyan Gohan (Kid)"),
    (0x1b5, "Super Saiyan 2 Gohan (Kid)"),
    (0x1b6, "Piccolo"),
    (0x1b7, "Krillin"),
    (0x1b8, "Yamcha"),
    (0x1b9, "Tien"),
    (0x1ba, "Chiaotzu"),
    (0x1bb, "Raditz"),
    (0x1bc, "Saibamen"),
    (0x1bd, "Nappa"),
    (0x1be, "Vegeta"),
    (0x1bf, "Super Saiyan Vegeta"),
    (0x1c0, "Super Vegeta"),
    (0x1c1, "Zarbon"),
    (0x1c2, "Super Zarbon"),
    (0x1c3, "Dodoria"),
    (0x1c4, "Captain Ginyu"),
    (0x1c5, "Recoome"),
    (0x1c6, "Burter"),
    (0x1c7, "Jeice"),
    (0x1c8, "Guldo"),
    (0x1c9, "Frieza 1st Form"),
    (0x1ca, "Frieza 2nd Form"),
    (0x1cb, "Frieza 3rd Form"),
    (0x1cc, "Frieza Final Form"),
    (0x1cd, "Full Power Frieza"),
    (0x1ce, "Mecha Frieza"),
    (0x1cf, "Trunks (Sword)"),
    (0x1d0, "Super Saiyan Trunks (Sword)"),
    (0x1d1, "Super Trunks"),
    (0x1d2, "Android #16"),
    (0x1d3, "Android #17"),
    (0x1d4, "Android #18"),
    (0x1d5, "Android #19"),
    (0x1d6, "Dr. Gero"),
    (0x1d7, "Cell 1st Form"),
    (0x1d8, "Cell 2nd Form"),
    (0x1d9, "Cell Perfect Form"),
    (0x1da, "Perfect Cell"),
    (0x1db, "Cell Jr."),
    (0x1dc, "Hercule"),
    (0x1dd, "Gohan"),
    (0x1de, "Super Saiyan Gohan"),
    (0x1df, "Super Saiyan 2 Gohan"),
    (0x1e0, "Great Saiyaman"),
    (0x1e1, "Ultimate Gohan"),
    (0x1e2, "Goten"),
    (0x1e3, "Super Saiyan Goten"),
    (0x1e4, "Kid Trunks"),
    (0x1e5, "Super Saiyan Kid Trunks ®"),
    (0x1e6, "Gotenks"),
    (0x1e7, "Super Gotenks"),
    (0x1e8, "Super Gotenks 3"),
    (0x1e9, "Videl tm"),
    (0x1ea, "Demon King Dabura"),
    (0x1eb, "Majin Buu"),
    (0x1ec, "Majin Buu (Pure Evil)"),
    (0x1ed, "Super Buu"),
    (0x1ee, "Kid Buu"),
    (0x1ef, "Vegito"),
    (0x1f0, "Super Vegetto"),
    (0x1f1, "Super Saiyan 2 Vegeta"),
    (0x1f2, "Super Gogeta"),
    (0x1f3, "Great Ape"),
    (0x1f4, "Great Ape Vegeta"),
    (0x1f5, "Legendary Super Saiyan Broly"),
    (0x1f6, "Full Power Bojack"),
    (0x1f7, "Cooler Final Form"),
    (0x1f8, "Super Janemba"),
    (0x1f9, "Super Saiyan 4 Goku"),
    (0x1fa, "Super Saiyan 4 Vegeta"),
    (0x1fb, "Super Saiyan 4 Gogeta"),
    (0x1fc, "Bardock"),
    (0x1fd, "Vegeta (Scouter)"),
    (0x1fe, "Majin Vegeta"),
    (0x1ff, "Trunks"),
    (0x200, "Super Saiyan Trunks"),
    (0x201, "Super 17"),
    (0x202, "Super Baby 2"),
    (0x203, "Kid Goku"),
    (0x204, "Super Buu 1"),
    (0x205, "Super Buu 2"),
    (0x206, "Master Roshi"),
    (0x207, "General Tao"),
    (0x208, "Garlic Jr."),
    (0x209, "Super Garlic Jr."),
    (0x20a, "Pan"),
    (0x20b, "Cooler"),
    (0x20c, "Meta-Cooler"),
    (0x20d, "MAX Power Master Roshi"),
    (0x20e, "Slug"),
    (0x20f, "Super Slug"),
    (0x210, "Zangya"),
    (0x211, "Salza"),
    (0x212, "Broly"),
    (0x213, "Super Saiyan Broly"),
    (0x214, "Bojack"),
    (0x215, "Janemba"),
    (0x216, "Super Baby 1"),
    (0x217, "Great Ape Baby"),
    (0x218, "Great Ape Raditz"),
    (0x219, "Great Ape Nappa"),
    (0x21a, "Great Ape Bardock"),
    (0x21b, "Great Saiyaman 2"),
    (0x21c, "Cui"),
    (0x21d, "Pikkon"),
    (0x21e, "Yajirobe"),
    (0x21f, "Uub"),
    (0x220, "Majuub"),
    (0x221, "Syn Shenron"),
    (0x222, "Super Yi-Shin-Long"),
    (0x223, "Android 13"),
    (0x224, "Fusion Android 13"),
    (0x225, "Turles"),
    (0x226, "Great Ape Turles"),
    (0x227, "Supreme Kai"),
    (0x228, "Kibitoshin"),
    (0x229, "Hirudegarn"),
    (0x22a, "Tapion"),
    (0x22b, "Grandpa Gohan"),
    (0x22c, "Vegeta (second form)"),
    (0x22d, "Super Saiyan Vegeta (second form)"),
    (0x22e, "Baby Vegeta"),
];

fn checksum_words(bytes: &[u8]) -> [u32; 2] {
    let sum = bytes[SUM_START..SAVE_SIZE]
        .chunks_exact(2)
        .fold(0u32, |sum, pair| {
            sum.wrapping_add(u32::from(u16::from_le_bytes([pair[0], pair[1]])))
        });
    [(sum >> 8) & 0xff, sum & 0xff]
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut game = GameDefinition::new(
        "dragon-ball-z-budokai-tenkaichi-2-ps2".into(),
        "Dragon Ball Z: Budokai Tenkaichi 2 (PlayStation 2)".into(),
        "playstation-2".into(),
        SAVE_SIZE,
    );
    game.description = "Edits Zeni and unlocked characters in the save file of a PlayStation 2 save (memory card, .psu, or .psv). The checksum is validated and rewritten. Requires a game-made save.".into();
    game.fields = vec![
        catalog_field("zeni", "Zeni", ZENI, Storage::U32Le)
            .min(0)
            .max(9_999_999),
    ];
    for (index, name) in CHARACTERS {
        game.fields.push(
            catalog_field(
                &format!("character_{index:#x}.unlocked"),
                &format!("{name} unlocked"),
                UNLOCKED_CHARACTERS + index * 4,
                Storage::Bit,
            )
            .bit(0),
        );
    }
    for (word, offset) in [(0, 0), (1, 4)] {
        stored_checksum(
            &mut game,
            StoredChecksum::new(
                "the Budokai Tenkaichi 2 checksum is invalid",
                at(offset, Storage::U32Le),
            ),
            move |bytes| i64::from(checksum_words(bytes)[word]),
        );
    }
    build(vec![game], BTreeMap::new(), true)
}
