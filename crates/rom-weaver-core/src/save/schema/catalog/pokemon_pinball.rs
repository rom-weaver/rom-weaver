//! Pokédex entries of Pokémon Pinball and Pokémon Pinball: Ruby & Sapphire.
//!
//! Layout and checksum rules, facts only:
//! <https://github.com/pret/pokepinball/tree/9b67d9afaba83e02d5d238c29868db4142b3037d>
//! (`sram.asm`, `home/save.asm`, and `constants/pokedex_constants.asm`) and
//! <https://github.com/pret/pokepinballrs/tree/eefd21836d6ca8fa74edd40c45b318f6e06d24af>
//! (`src/save.c`, `include/main.h`, and the species constants).

use super::*;
use tracing::debug;

// Game Boy Color: each block is its data, "NT", and the byte sum of both.
// A backup of the whole block follows it.
const BLOCK_SIGNATURE: &[u8] = b"NT";
const BLOCK_TRAILER: usize = 4;
/// The high score block: offset and data length.
const HIGH_SCORES: (usize, usize) = (0, 0x82);
/// The Pokédex block: offset and data length.
const POKEDEX: (usize, usize) = (0x10c, 0x98);
const COLOR_SIZE: usize = 0x2000;

// Game Boy Advance: two copies of one structure.
const ADVANCE_SIZE: usize = 0x8000;
const ADVANCE_COPIES: [usize; 2] = [0x4, 0x2a4];
const ADVANCE_LENGTH: usize = 0x274;
const ADVANCE_SIGNATURE: &[u8] = b"POKEPINAGB";
const ADVANCE_SIGNATURE_OFFSET: usize = 0x264;
const ADVANCE_CHECKSUM: usize = 0x26e;

const COLOR_STATES: [(&str, i64); 3] = [("Not seen", 0), ("Seen", 1), ("Caught", 3)];
const ADVANCE_STATES: [(&str, i64); 5] = [
    ("Not seen", 0),
    ("Seen", 1),
    ("Shared", 2),
    ("Shared and seen", 3),
    ("Caught", 4),
];

const COLOR_SPECIES: [&str; 151] = [
    "Bulbasaur",
    "Ivysaur",
    "Venusaur",
    "Charmander",
    "Charmeleon",
    "Charizard",
    "Squirtle",
    "Wartortle",
    "Blastoise",
    "Caterpie",
    "Metapod",
    "Butterfree",
    "Weedle",
    "Kakuna",
    "Beedrill",
    "Pidgey",
    "Pidgeotto",
    "Pidgeot",
    "Rattata",
    "Raticate",
    "Spearow",
    "Fearow",
    "Ekans",
    "Arbok",
    "Pikachu",
    "Raichu",
    "Sandshrew",
    "Sandslash",
    "Nidoran (female)",
    "Nidorina",
    "Nidoqueen",
    "Nidoran (male)",
    "Nidorino",
    "Nidoking",
    "Clefairy",
    "Clefable",
    "Vulpix",
    "Ninetales",
    "Jigglypuff",
    "Wigglytuff",
    "Zubat",
    "Golbat",
    "Oddish",
    "Gloom",
    "Vileplume",
    "Paras",
    "Parasect",
    "Venonat",
    "Venomoth",
    "Diglett",
    "Dugtrio",
    "Meowth",
    "Persian",
    "Psyduck",
    "Golduck",
    "Mankey",
    "Primeape",
    "Growlithe",
    "Arcanine",
    "Poliwag",
    "Poliwhirl",
    "Poliwrath",
    "Abra",
    "Kadabra",
    "Alakazam",
    "Machop",
    "Machoke",
    "Machamp",
    "Bellsprout",
    "Weepinbell",
    "Victreebel",
    "Tentacool",
    "Tentacruel",
    "Geodude",
    "Graveler",
    "Golem",
    "Ponyta",
    "Rapidash",
    "Slowpoke",
    "Slowbro",
    "Magnemite",
    "Magneton",
    "Farfetch'd",
    "Doduo",
    "Dodrio",
    "Seel",
    "Dewgong",
    "Grimer",
    "Muk",
    "Shellder",
    "Cloyster",
    "Gastly",
    "Haunter",
    "Gengar",
    "Onix",
    "Drowzee",
    "Hypno",
    "Krabby",
    "Kingler",
    "Voltorb",
    "Electrode",
    "Exeggcute",
    "Exeggutor",
    "Cubone",
    "Marowak",
    "Hitmonlee",
    "Hitmonchan",
    "Lickitung",
    "Koffing",
    "Weezing",
    "Rhyhorn",
    "Rhydon",
    "Chansey",
    "Tangela",
    "Kangaskhan",
    "Horsea",
    "Seadra",
    "Goldeen",
    "Seaking",
    "Staryu",
    "Starmie",
    "Mr. Mime",
    "Scyther",
    "Jynx",
    "Electabuzz",
    "Magmar",
    "Pinsir",
    "Tauros",
    "Magikarp",
    "Gyarados",
    "Lapras",
    "Ditto",
    "Eevee",
    "Vaporeon",
    "Jolteon",
    "Flareon",
    "Porygon",
    "Omanyte",
    "Omastar",
    "Kabuto",
    "Kabutops",
    "Aerodactyl",
    "Snorlax",
    "Articuno",
    "Zapdos",
    "Moltres",
    "Dratini",
    "Dragonair",
    "Dragonite",
    "Mewtwo",
    "Mew",
];

const ADVANCE_SPECIES: [&str; 205] = [
    "Treecko",
    "Grovyle",
    "Sceptile",
    "Torchic",
    "Combusken",
    "Blaziken",
    "Mudkip",
    "Marshtomp",
    "Swampert",
    "Poochyena",
    "Mightyena",
    "Zigzagoon",
    "Linoone",
    "Wurmple",
    "Silcoon",
    "Beautifly",
    "Cascoon",
    "Dustox",
    "Lotad",
    "Lombre",
    "Ludicolo",
    "Seedot",
    "Nuzleaf",
    "Shiftry",
    "Taillow",
    "Swellow",
    "Wingull",
    "Pelipper",
    "Ralts",
    "Kirlia",
    "Gardevoir",
    "Surskit",
    "Masquerain",
    "Shroomish",
    "Breloom",
    "Slakoth",
    "Vigoroth",
    "Slaking",
    "Abra",
    "Kadabra",
    "Alakazam",
    "Nincada",
    "Ninjask",
    "Shedinja",
    "Whismur",
    "Loudred",
    "Exploud",
    "Makuhita",
    "Hariyama",
    "Goldeen",
    "Seaking",
    "Magikarp",
    "Gyarados",
    "Azurill",
    "Marill",
    "Azumarill",
    "Geodude",
    "Graveler",
    "Golem",
    "Nosepass",
    "Skitty",
    "Delcatty",
    "Zubat",
    "Golbat",
    "Crobat",
    "Tentacool",
    "Tentacruel",
    "Sableye",
    "Mawile",
    "Aron",
    "Lairon",
    "Aggron",
    "Machop",
    "Machoke",
    "Machamp",
    "Meditite",
    "Medicham",
    "Electrike",
    "Manectric",
    "Plusle",
    "Minun",
    "Magnemite",
    "Magneton",
    "Voltorb",
    "Electrode",
    "Volbeat",
    "Illumise",
    "Oddish",
    "Gloom",
    "Vileplume",
    "Bellossom",
    "Doduo",
    "Dodrio",
    "Roselia",
    "Gulpin",
    "Swalot",
    "Carvanha",
    "Sharpedo",
    "Wailmer",
    "Wailord",
    "Numel",
    "Camerupt",
    "Slugma",
    "Magcargo",
    "Torkoal",
    "Grimer",
    "Muk",
    "Koffing",
    "Weezing",
    "Spoink",
    "Grumpig",
    "Sandshrew",
    "Sandslash",
    "Spinda",
    "Skarmory",
    "Trapinch",
    "Vibrava",
    "Flygon",
    "Cacnea",
    "Cacturne",
    "Swablu",
    "Altaria",
    "Zangoose",
    "Seviper",
    "Lunatone",
    "Solrock",
    "Barboach",
    "Whiscash",
    "Corphish",
    "Crawdaunt",
    "Baltoy",
    "Claydol",
    "Lileep",
    "Cradily",
    "Anorith",
    "Armaldo",
    "Igglybuff",
    "Jigglypuff",
    "Wigglytuff",
    "Feebas",
    "Milotic",
    "Castform",
    "Staryu",
    "Starmie",
    "Kecleon",
    "Shuppet",
    "Banette",
    "Duskull",
    "Dusclops",
    "Tropius",
    "Chimecho",
    "Absol",
    "Vulpix",
    "Ninetales",
    "Pichu",
    "Pikachu",
    "Raichu",
    "Psyduck",
    "Golduck",
    "Wynaut",
    "Wobbuffet",
    "Natu",
    "Xatu",
    "Girafarig",
    "Phanpy",
    "Donphan",
    "Pinsir",
    "Heracross",
    "Rhyhorn",
    "Rhydon",
    "Snorunt",
    "Glalie",
    "Spheal",
    "Sealeo",
    "Walrein",
    "Clamperl",
    "Huntail",
    "Gorebyss",
    "Relicanth",
    "Corsola",
    "Chinchou",
    "Lanturn",
    "Luvdisc",
    "Horsea",
    "Seadra",
    "Kingdra",
    "Bagon",
    "Shelgon",
    "Salamence",
    "Beldum",
    "Metang",
    "Metagross",
    "Regirock",
    "Regice",
    "Registeel",
    "Latias",
    "Latios",
    "Kyogre",
    "Groudon",
    "Rayquaza",
    "Jirachi",
    "Chikorita",
    "Cyndaquil",
    "Totodile",
    "Aerodactyl",
];

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let games = vec![color(), advance()];
    for game in &games {
        debug!(
            game = game.id,
            fields = game.fields.len(),
            "built Pokémon Pinball save schema"
        );
    }
    build(games, BTreeMap::new(), false)
}

/// The fields are bytes in species order, from `offset`.
fn pokedex_fields(species: &[&str], offset: usize, states: &[(&str, i64)]) -> Vec<FieldDefinition> {
    let states = choices(states);
    species
        .iter()
        .enumerate()
        .map(|(index, name)| {
            let id = format!("pokedex.{}", id_part(name));
            let mut field = catalog_field(&id, name, offset + index, Storage::U8);
            field.choices = states.clone();
            field.behavior.group = Some("file".into());
            field
        })
        .collect()
}

fn block_end((start, length): (usize, usize)) -> usize {
    start + length + BLOCK_TRAILER
}

fn byte_sum(bytes: &[u8]) -> u16 {
    bytes
        .iter()
        .fold(0, |sum, &byte| sum.wrapping_add(byte.into()))
}

/// `start` is the block or its backup.
fn is_block(bytes: &[u8], start: usize, length: usize) -> bool {
    let checksum = start + length + BLOCK_SIGNATURE.len();
    bytes[start + length..].starts_with(BLOCK_SIGNATURE)
        && bytes[checksum..checksum + 2] == byte_sum(&bytes[start..checksum]).to_le_bytes()
}

fn has_block(bytes: &[u8], block: (usize, usize)) -> bool {
    [block.0, block_end(block)]
        .iter()
        .any(|&start| is_block(bytes, start, block.1))
}

fn color() -> GameDefinition {
    let (start, length) = POKEDEX;
    let checksum = start + length + BLOCK_SIGNATURE.len();
    let mut runtime = pinball_runtime(rules::Check::new(
        "pokemon_pinball_save",
        "the save has no valid Pokémon Pinball high score and Pokédex blocks",
        |bytes| has_block(bytes, HIGH_SCORES) && has_block(bytes, POKEDEX),
    ));
    runtime.layout = Some(layout::Layout {
        groups: vec![backed_up_group(
            "file".into(),
            &[start, block_end(POKEDEX)],
            length + BLOCK_TRAILER,
            move |bytes, at| is_block(bytes, at, length),
        )],
    });
    runtime.after_edit = vec![valid_block_checksum_store(
        scalar(checksum, Storage::U16Le),
        move |original| is_block(original, start, length),
        move |bytes| byte_sum(&bytes[start..checksum]).into(),
    )];
    GameDefinition {
        description: "Edits which Pokémon the Pokédex lists as seen or caught. High scores, \
            options, and a suspended game stay unchanged. Requires a game-made template."
            .into(),
        fields: pokedex_fields(&COLOR_SPECIES, start, &COLOR_STATES),
        runtime,
        ..GameDefinition::new(
            "pokemon-pinball".into(),
            "Pokémon Pinball".into(),
            "game-boy-color".into(),
            COLOR_SIZE,
        )
    }
}

/// The sum of the 16-bit words with the carries added back in.
fn folded_word_sum(bytes: &[u8]) -> u16 {
    let sum: u32 = bytes
        .chunks_exact(2)
        .map(|word| u32::from(u16::from_le_bytes([word[0], word[1]])))
        .sum();
    let sum = (sum & 0xffff) + (sum >> 16);
    (sum + (sum >> 16)) as u16
}

fn is_advance_copy(bytes: &[u8], start: usize) -> bool {
    let copy = &bytes[start..start + ADVANCE_LENGTH];
    copy[ADVANCE_SIGNATURE_OFFSET..].starts_with(ADVANCE_SIGNATURE)
        && folded_word_sum(copy) == 0xffff
}

fn advance() -> GameDefinition {
    let start = ADVANCE_COPIES[0];
    let checksum = start + ADVANCE_CHECKSUM;
    let mut runtime = pinball_runtime(rules::Check::new(
        "pokemon_pinball_ruby_sapphire_save",
        "the save has no valid Pokémon Pinball: Ruby & Sapphire copy",
        |bytes| {
            ADVANCE_COPIES
                .iter()
                .any(|&copy| is_advance_copy(bytes, copy))
        },
    ));
    runtime.layout = Some(layout::Layout {
        groups: vec![backed_up_group(
            "file".into(),
            &ADVANCE_COPIES,
            ADVANCE_LENGTH,
            is_advance_copy,
        )],
    });
    runtime.after_edit = vec![valid_block_checksum_store(
        scalar(checksum, Storage::U16Le),
        move |original| is_advance_copy(original, start),
        // The stored word makes the folded sum of the copy 0xFFFF.
        move |bytes| {
            let mut copy = bytes[start..start + ADVANCE_LENGTH].to_vec();
            copy[ADVANCE_CHECKSUM..ADVANCE_CHECKSUM + 2].fill(0);
            (!folded_word_sum(&copy)).into()
        },
    )];
    GameDefinition {
        description: "Edits each Pokémon's Pokédex state. High scores, options, and a saved game \
            stay unchanged. Requires a game-made template."
            .into(),
        fields: pokedex_fields(&ADVANCE_SPECIES, start, &ADVANCE_STATES),
        padded_sizes: vec![PADDED_GBA_SRAM_SIZE],
        runtime,
        ..GameDefinition::new(
            "pokemon-pinball-ruby-sapphire".into(),
            "Pokémon Pinball: Ruby & Sapphire".into(),
            "game-boy-advance".into(),
            ADVANCE_SIZE,
        )
    }
}

fn pinball_runtime(check: rules::Check) -> runtime::Runtime {
    let mut runtime = recognized_runtime(check);
    runtime.verifies_checksums = true;
    runtime.recovery = Some(backed_up_recovery("The Pokédex data"));
    runtime
}

#[cfg(test)]
mod tests {
    use super::*;

    const COLOR: usize = 0;
    const ADVANCE: usize = 1;

    /// Writes one block and its backup. Offsets and lengths come from the sources.
    fn put_block(bytes: &mut [u8], start: usize, data: &[u8]) {
        let mut block = data.to_vec();
        block.extend_from_slice(b"NT");
        let sum: u32 = block.iter().map(|&byte| u32::from(byte)).sum();
        block.extend_from_slice(&(sum as u16).to_le_bytes());
        for at in [start, start + block.len()] {
            bytes[at..at + block.len()].copy_from_slice(&block);
        }
    }

    // Bulbasaur is caught, Ivysaur is seen, and Mew is not seen.
    fn color_save() -> Vec<u8> {
        let mut bytes = vec![0x55; 0x2000];
        put_block(&mut bytes, 0, &[7; 0x82]);
        let mut dex = [0; 0x98];
        dex[0] = 3;
        dex[1] = 1;
        dex[0x97] = 9;
        put_block(&mut bytes, 0x10c, &dex);
        bytes
    }

    /// A word of the copy that makes its folded sum 0xFFFF.
    fn seal(copy: &mut [u8]) {
        copy[0x26e..0x270].fill(0);
        let mut sum: u32 = 0;
        for word in copy.chunks(2) {
            sum += u32::from(word[0]) + u32::from(word[1]) * 0x100;
        }
        while sum > 0xffff {
            sum = (sum & 0xffff) + (sum >> 16);
        }
        copy[0x26e..0x270].copy_from_slice(&(0xffff - sum as u16).to_le_bytes());
    }

    // Treecko is caught, Grovyle is seen, and Aerodactyl is not seen.
    fn advance_save() -> Vec<u8> {
        let mut copy = vec![0; 0x274];
        copy[0] = 4;
        copy[1] = 1;
        copy[0x141 - 0x74..0x264].fill(0x21);
        copy[0x264..0x26e].copy_from_slice(b"POKEPINAGB");
        copy[0x270] = 5;
        seal(&mut copy);
        let mut bytes = vec![0x55; 0x8000];
        for at in [4, 0x2a4] {
            bytes[at..at + copy.len()].copy_from_slice(&copy);
        }
        bytes
    }

    type Case = (usize, fn() -> Vec<u8>, [(&'static str, &'static str); 3]);

    const CASES: [Case; 2] = [
        (
            COLOR,
            color_save,
            [
                ("pokedex.bulbasaur", "Caught"),
                ("pokedex.ivysaur", "Seen"),
                ("pokedex.mew", "Not seen"),
            ],
        ),
        (
            ADVANCE,
            advance_save,
            [
                ("pokedex.treecko", "Caught"),
                ("pokedex.grovyle", "Seen"),
                ("pokedex.aerodactyl", "Not seen"),
            ],
        ),
    ];

    fn state(name: &str) -> SaveValue {
        SaveValue::Enum(name.into())
    }

    fn run(index: usize, bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, index, &test_input(bytes), edits)
    }

    #[test]
    fn reads_each_game_and_keeps_current_values() {
        for (index, save, fields) in CASES {
            let before = save();
            let read = test_values(schemas, index, &before);
            for (id, value) in fields {
                assert_eq!(read[id], state(value), "{id}");
            }
            let edits = fields.map(|(id, value)| (id, state(value)));
            assert_eq!(run(index, &before, &edits).unwrap(), before);
        }
    }

    #[test]
    fn a_color_edit_writes_both_blocks_and_their_checksums() {
        let before = color_save();
        let after = run(COLOR, &before, &[("pokedex.mew", state("Caught"))]).unwrap();
        // Mew is byte 150 of the block at 0x10C. The backup starts 0x9C later.
        assert_eq!(
            changed_offsets(&before, &after),
            [0x1a2, 0x1a6, 0x23e, 0x242]
        );
        assert_eq!([after[0x1a2], after[0x23e]], [3, 3]);
        assert_eq!(after[0x1a6], before[0x1a6] + 3);
    }

    #[test]
    fn an_advance_edit_writes_both_copies_and_their_checksums() {
        let before = advance_save();
        let after = run(ADVANCE, &before, &[("pokedex.grovyle", state("Shared"))]).unwrap();
        assert_eq!(changed_offsets(&before, &after), [0x5, 0x273, 0x2a5, 0x513]);
        for copy in [4, 0x2a4] {
            let mut sealed = after[copy..copy + 0x274].to_vec();
            seal(&mut sealed);
            assert_eq!(sealed, after[copy..copy + 0x274]);
            assert_eq!(after[copy + 1], 2);
        }
    }

    #[test]
    fn a_damaged_first_copy_is_restored_from_the_backup() {
        for (index, save, fields, damaged) in [
            (COLOR, color_save(), CASES[0].2, 0x110),
            (ADVANCE, advance_save(), CASES[1].2, 0x20),
        ] {
            let mut before = save.clone();
            before[damaged] ^= 0x40;
            let (id, _) = fields[2];
            let after = run(index, &before, &[(id, state("Seen"))]).unwrap();
            assert_eq!(after, run(index, &save, &[(id, state("Seen"))]).unwrap());
        }
    }

    #[test]
    fn a_padded_advance_save_keeps_its_upper_half() {
        let mut before = advance_save();
        before.resize(0x10000, 0x34);
        let after = run(ADVANCE, &before, &[("pokedex.treecko", state("Seen"))]).unwrap();
        assert_eq!(after[0x8000..], before[0x8000..]);
        assert_ne!(after, before);
    }

    #[test]
    fn refuses_blank_damaged_and_other_saves() {
        for (index, size) in [(COLOR, 0x2000), (ADVANCE, 0x8000)] {
            for fill in [0x00, 0xff, 0xa5] {
                assert!(run(index, &vec![fill; size], &[]).is_err(), "{fill:#x}");
            }
        }
        // Both copies of one required block are damaged.
        for offsets in [[0x10, 0x96], [0x110, 0x1ac]] {
            let mut bytes = color_save();
            offsets.iter().for_each(|&at| bytes[at] ^= 0x40);
            assert!(run(COLOR, &bytes, &[]).is_err(), "{offsets:?}");
        }
        let mut bytes = advance_save();
        [0x20, 0x2c0].iter().for_each(|&at| bytes[at] ^= 0x40);
        assert!(run(ADVANCE, &bytes, &[]).is_err());
    }
}
