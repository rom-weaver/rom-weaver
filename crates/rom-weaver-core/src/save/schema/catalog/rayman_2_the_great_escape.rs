use super::rules::{Check, Condition, ReadValue, Scalar, Store};
use super::*;

// The slot layout, checksums, linked lum, cage and level writes, and best-time encoding MUST follow this MIT-licensed source.
// https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/rayman-2-the-great-escape/saveEditor
// The game saves each slot as its own one-page Controller Pak note, so the schema reads up to three notes carrying the serial as consecutive slots.
// Fields the template hides (cutscene events, the two unnamed header bytes, the completion percentage, and the yellow lum digits) are not exposed. The template only mirrors the current level into the second header copy, so the options are written to the first copy alone.
const SLOTS: usize = 3;
const SLOT_SIZE: usize = 0x100;
const SAVE_SIZE: usize = SLOTS * SLOT_SIZE;
const SAVE_FORMAT: &str = "n64_controller_pak_32k";
const CHECKSUM_OFFSETS: [usize; 2] = [0x0, 0xe0];
const CHECKSUM_START: usize = 0x4;
const CHECKSUM_END: usize = 0xe0;
/// The template sums the first 0x1c checksummed bytes as signed values.
const SIGNED_BYTES: usize = 0x1c;
const HEADER_COPY_SHIFT: usize = 0xe0;
const LEVEL: usize = 0xe;
const MAX_HEALTH: usize = 0x21;
const CURRENT_HEALTH: usize = 0x22;
const CAGE_COUNT: usize = 0x25;
const CAGE_FIRST_BYTE: usize = 0x68;
const CAGE_BYTES: usize = 0xb;
const BASE_HEALTH: i64 = 30;
const POWER_FISTS: usize = 0x62;
const POWER_FISTS_MASK: u32 = 0x06;
const YELLOW_LUM_DIGITS: usize = 0xf;
const YELLOW_LUM_DIGIT_COUNT: usize = 4;
const YELLOW_LUM_FIRST_RANGE: (usize, usize) = (0x2c, 0x19);
const YELLOW_LUM_SECOND_RANGE: (usize, usize) = (0x77, 0x64);
const SECRET_YELLOW_LUM: (usize, u8) = (0x5c, 5);
/// Hidden flags that directly follow a yellow lum flag belong to it, up to this many.
const LINKED_HIDDEN_FLAGS: usize = 4;
const UNSET_TIME_STORED: i64 = 12;
const UNSET_TIME: i64 = 359_999;
const DEFAULT_LEVEL: i64 = 3;

const REGIONS: [(&str, &str, &str); 2] = [("europe", "Europe", "NY2P"), ("usa", "USA", "NY2E")];

/// Offset, bit, label, hidden.
type Flag = (usize, u8, &'static str, bool);

struct Level {
    slug: &'static str,
    name: &'static str,
    yellow_lums: &'static [Flag],
    cages: &'static [Flag],
    events: &'static [Flag],
    best_time: Option<usize>,
}

const LEVELS_REACHED: &[Flag] = &[
    (0x4d, 4, "The Hall of Doors", false),
    (0x63, 7, "The Woods of Light", false),
    (0x62, 0, "The Fairy Glade", false),
    (0x62, 3, "The Marshes of Awakening", false),
    (0x62, 5, "The Cave of Bad Dreams", false),
    (0x62, 6, "The Bayou", false),
    (0x61, 0, "The Walk of Life", false),
    (0x61, 1, "The Sanctuary of Water and Ice", false),
    (0x61, 3, "The Menhir Hills", false),
    (0x61, 7, "The Canopy", false),
    (0x60, 2, "Whale Bay", false),
    (0x60, 4, "The Sanctuary of Stone and Fire", false),
    (0x61, 6, "The Echoing Caves", false),
    (0x5f, 0, "The Precipice", false),
    (0x5f, 3, "The Top of the World", false),
    (0x5f, 5, "The Sanctuary of Rock and Lava", false),
    (0x5f, 7, "The Walk of Power", false),
    (0x5e, 0, "Beneath the Sanctuary of Rock and Lava", false),
    (0x5d, 6, "Tomb of the Ancients", false),
    (0x5e, 7, "The Iron Mountains", false),
    (0x5d, 1, "The Prison Ship", false),
    (0x5d, 4, "The Crow's Nest", false),
];
const MASKS: &[Flag] = &[
    (0x50, 7, "Mask 1", false),
    (0x4f, 0, "Mask 2", false),
    (0x4f, 1, "Mask 3", false),
    (0x4f, 2, "Mask 4", false),
];
const SILVER_LUMS: &[Flag] = &[
    (0x52, 6, "Purple Lum Swinging", false),
    (0x4c, 6, "Magic Fist Upgrade", false),
];

const LEVELS: &[Level] = &[
    Level {
        slug: "the_woods_of_light",
        name: "The Woods of Light",
        yellow_lums: &[
            (0x2c, 6, "Inside the Cage above a grate", false),
            (0x2c, 3, "Above Murfy's tablet", false),
            (0x2c, 5, "Near Murfy's tablet", false),
            (0x2c, 7, "Behind a waterfall", false),
            (0x2c, 4, "On the climbing path", false),
        ],
        cages: &[
            (0x72, 7, "Above a grate", false),
            (0x71, 0, "At the end of the level", false),
        ],
        events: &[],
        best_time: None,
    },
    Level {
        slug: "the_fairy_glade",
        name: "The Fairy Glade",
        yellow_lums: &[
            (0xda, 6, "Near the entrance", false),
            (0xda, 0, "Inside the underwater cage", false),
            (0xda, 1, "Inside the underwater cage", false),
            (0xda, 2, "Inside the underwater cage", false),
            (0xda, 3, "Inside the underwater cage", false),
            (0xda, 4, "Inside the underwater cage", false),
            (0xda, 7, "Near the entrance grate switch", false),
            (
                0xd9,
                3,
                "Inside the cage near the entrance grate switch",
                false,
            ),
            (0xda, 5, "Under a bridge", false),
            (0xd9, 2, "On climbing vines", false),
            (0xd7, 0, "Above a lilypad", false),
            (0xd7, 1, "Above a lilypad", false),
            (0xd7, 2, "Above a lilypad", false),
            (0xd7, 4, "On the ladder on the lilypad area", false),
            (0xd7, 3, "Near the cage on the lilypad area", false),
            (0xd9, 6, "Inside the cage on the lilypad area", false),
            (0xd9, 7, "Inside the cage on the lilypad area", false),
            (0xd9, 4, "Inside the cage on the lilypad area", false),
            (0xd9, 5, "Inside the cage on the lilypad area", false),
            (0xd8, 0, "Inside the cage on the lilypad area", false),
            (0xd8, 1, "Inside the cage behind a breakable door", false),
            (0xd8, 2, "Inside the cage behind a breakable door", false),
            (0xd8, 3, "Inside the cage behind a breakable door", false),
            (0xd8, 4, "Inside the cage behind a breakable door", false),
            (0xd8, 5, "Inside the cage behind a breakable door", false),
            (0xd8, 6, "On ceiling nets", false),
            (0xd8, 7, "On ceiling nets", false),
            (0xd7, 5, "On a net ladder", false),
            (0xd7, 6, "On a net ladder", false),
            (0xd7, 7, "On a pipes climbing path", false),
            (0xd6, 0, "On a pipes climbing path", false),
            (0xd6, 1, "Floating on the fall area", false),
            (0xd6, 2, "Floating on the fall area", false),
            (0xd6, 3, "Floating on the fall area", false),
            (0xd6, 4, "Floating on the fall area", false),
            (0xd5, 7, "Inside the cage on the fall area", false),
            (0xd4, 0, "Inside the cage on the fall area", false),
            (0xd4, 1, "Inside the cage on the fall area", false),
            (0xd6, 5, "Inside an air current", false),
            (0xd6, 6, "Inside an air current", false),
            (0xd6, 7, "Inside an air current", false),
            (0xd5, 0, "Inside an air current", false),
            (0xd5, 1, "Inside an air current", false),
            (0xd5, 2, "Inside an air current", false),
            (0xd5, 3, "Inside an air current", false),
            (0xd5, 4, "Inside an air current", false),
            (0xd5, 5, "Inside an air current", false),
            (0xd5, 6, "Inside an air current", false),
            (
                0xd9,
                0,
                "Inside the cage accessible from the Echoing Caves",
                false,
            ),
            (
                0xd9,
                1,
                "Inside the cage accessible from the Echoing Caves",
                false,
            ),
        ],
        cages: &[
            (0x71, 1, "Underwater, near the entrance", false),
            (0x71, 2, "Near the entrance grate switch", false),
            (0x71, 4, "On the lilypad area", false),
            (0x71, 5, "Behind a breakable door", false),
            (0x71, 6, "On the fall area", false),
            (0x71, 7, "On the air current area", false),
            (0x71, 3, "Accessible from the Echoing Caves", false),
        ],
        events: &[
            (0x63, 3, "Entrance grate open", false),
            (0x63, 0, "Ly rescued", false),
        ],
        best_time: None,
    },
    Level {
        slug: "the_marshes_of_awakening",
        name: "The Marshes of Awakening",
        yellow_lums: &[
            (0xd1, 3, "Near Jano", false),
            (0xd2, 1, "<b>Near a switch</b>", false),
            (0xd2, 2, "<b>Near a switch</b>", true),
            (0xd2, 3, "<b>Near a switch</b>", true),
            (0xd2, 4, "<b>Near a switch</b>", true),
            (0xd2, 5, "<b>Near a switch</b>", true),
            (0xd1, 4, "In the Zombie Chicken tunnel", false),
            (0xd1, 5, "In the Zombie Chicken tunnel", false),
            (0xd1, 6, "In the Zombie Chicken tunnel", false),
            (0xd1, 7, "In the Zombie Chicken tunnel", false),
            (0xd0, 0, "<b>In the loop</b>", false),
            (0xd0, 1, "<b>In the loop</b>", true),
            (0xd0, 2, "<b>In the loop</b>", true),
            (0xd0, 3, "<b>In the loop</b>", true),
            (0xd0, 4, "<b>In the loop</b>", true),
            (0xd0, 5, "<b>In the loop</b>", false),
            (0xd0, 6, "<b>In the loop</b>", true),
            (0xd0, 7, "<b>In the loop</b>", true),
            (0xcf, 0, "<b>In the loop</b>", true),
            (0xcf, 1, "<b>In the loop</b>", true),
            (0xcf, 2, "<b>In the loop</b>", false),
            (0xcf, 3, "<b>In the loop</b>", true),
            (0xcf, 4, "<b>In the loop</b>", true),
            (0xcf, 5, "<b>In the loop</b>", true),
            (0xcf, 6, "<b>In the loop</b>", true),
            (0xd3, 2, "On an elevated platform", false),
            (0xd3, 3, "On an elevated platform", false),
            (0xd2, 6, "<b>Surrounded by helicopter bombs</b>", false),
            (0xd2, 7, "<b>Surrounded by helicopter bombs</b>", true),
            (0xd1, 0, "<b>Surrounded by helicopter bombs</b>", true),
            (0xd1, 1, "<b>Surrounded by helicopter bombs</b>", true),
            (0xd1, 2, "<b>Surrounded by helicopter bombs</b>", true),
            (0xd3, 4, "<b>Above a wooden plank</b>", false),
            (0xd3, 5, "<b>Above a wooden plank</b>", true),
            (0xd3, 6, "<b>Above a wooden plank</b>", true),
            (0xd3, 7, "<b>Above a wooden plank</b>", true),
            (0xd2, 0, "<b>Above a wooden plank</b>", true),
            (0xd4, 7, "By jumping over a rock", false),
            (0xd3, 0, "By jumping over a rock", false),
            (0xd3, 1, "By jumping over a rock", false),
            (0xd4, 2, "<b>In the hook of a fishing rod</b>", false),
            (0xd4, 3, "<b>In the hook of a fishing rod</b>", true),
            (0xd4, 4, "<b>In the hook of a fishing rod</b>", true),
            (0xd4, 5, "<b>In the hook of a fishing rod</b>", true),
            (0xd4, 6, "<b>In the hook of a fishing rod</b>", true),
            (0xcf, 7, "<b>Near the boat</b>", false),
            (0xce, 0, "<b>Near the boat</b>", true),
            (0xce, 1, "<b>Near the boat</b>", true),
            (0xce, 2, "<b>Near the boat</b>", true),
            (0xce, 3, "<b>Near the boat</b>", true),
        ],
        cages: &[
            (0x70, 3, "Ssssam's cage", false),
            (0x70, 0, "While water-skiing", false),
            (0x70, 1, "While water-skiing", false),
            (0x70, 2, "While water-skiing", false),
            (0x70, 4, "Above the exit", false),
        ],
        events: &[(0x51, 4, "Name of the Cave of Bad Dreams obtained", false)],
        best_time: None,
    },
    Level {
        slug: "the_cave_of_bad_dreams",
        name: "The Cave of Bad Dreams",
        yellow_lums: &[
            (0x7d, 6, "On the path from the entrance", false),
            (0x7d, 7, "On the path from the entrance", false),
            (0x7c, 0, "On the path from the entrance", false),
            (0x7c, 1, "On the path from the entrance", false),
            (0x7c, 2, "On the path from the entrance", false),
            (0x7c, 3, "On the path from the entrance", false),
            (0x7c, 4, "On the path from the entrance", false),
            (0x7c, 5, "On the path from the entrance", false),
            (0x7c, 6, "Around the yellow altar", false),
            (0x7c, 7, "Around the yellow altar", false),
            (0x7b, 0, "Around the yellow altar", false),
            (0x7b, 1, "<b>Under the yellow altar</b>", false),
            (0x7b, 2, "<b>Under the yellow altar</b>", true),
            (0x7b, 3, "<b>Under the yellow altar</b>", true),
            (0x7b, 4, "<b>Under the yellow altar</b>", true),
            (0x7b, 5, "<b>Under the yellow altar</b>", true),
            (0x7b, 6, "In the blue magic sphere area", false),
            (0x7b, 7, "In the blue magic sphere area", false),
            (0x7a, 0, "In the blue magic sphere area", false),
            (0x7a, 1, "In the yellow magic sphere area", false),
            (0x7a, 2, "In the yellow magic sphere area", false),
            (0x7a, 3, "In the yellow magic sphere area", false),
            (0x7a, 4, "In the yellow magic sphere area", false),
            (0x7a, 5, "In the yellow magic sphere area", false),
            (0x7a, 6, "In the yellow magic sphere area", false),
            (0x7a, 7, "<b>Behind the magic spheres door</b>", false),
            (0x79, 0, "<b>Behind the magic spheres door</b>", true),
            (0x79, 1, "<b>Behind the magic spheres door</b>", true),
            (0x79, 2, "<b>Behind the magic spheres door</b>", true),
            (0x79, 3, "<b>Behind the magic spheres door</b>", true),
            (0x79, 4, "<b>While sliding down the slope</b>", false),
            (0x79, 5, "<b>While sliding down the slope</b>", true),
            (0x79, 6, "<b>While sliding down the slope</b>", true),
            (0x79, 7, "<b>While sliding down the slope</b>", true),
            (0x78, 0, "<b>While sliding down the slope</b>", true),
            (0x78, 1, "<b>While sliding down the slope</b>", false),
            (0x78, 2, "<b>While sliding down the slope</b>", true),
            (0x78, 3, "<b>While sliding down the slope</b>", true),
            (0x78, 4, "<b>While sliding down the slope</b>", true),
            (0x78, 5, "<b>While sliding down the slope</b>", true),
            (0x78, 6, "<b>While sliding down the slope</b>", false),
            (0x78, 7, "<b>While sliding down the slope</b>", true),
            (0x77, 0, "<b>While sliding down the slope</b>", true),
            (0x77, 1, "<b>While sliding down the slope</b>", true),
            (0x77, 2, "<b>While sliding down the slope</b>", true),
            (0x77, 3, "<b>During the fight against Jano</b>", false),
            (0x77, 4, "<b>During the fight against Jano</b>", true),
            (0x77, 5, "<b>During the fight against Jano</b>", true),
            (0x77, 6, "<b>During the fight against Jano</b>", true),
            (0x77, 7, "<b>During the fight against Jano</b>", true),
        ],
        cages: &[],
        events: &[(0x4e, 2, "Elixir of Life obtained", false)],
        best_time: None,
    },
    Level {
        slug: "the_bayou",
        name: "The Bayou",
        yellow_lums: &[
            (0xcb, 1, "Inside the cage near the entrance", false),
            (0xcb, 2, "Inside the cage near the entrance", false),
            (0xce, 4, "In front of a ladder near the entrance", false),
            (0xce, 5, "In front of a ladder near the entrance", false),
            (0xce, 6, "In front of a ladder near the entrance", false),
            (0xcc, 7, "At the entrance of the bridge area", false),
            (0xcb, 0, "At the entrance of the bridge area", false),
            (0xcb, 7, "On the path from the bridge area", false),
            (0xca, 0, "On the path from the bridge area", false),
            (0xca, 1, "On the path from the bridge area", false),
            (0xca, 2, "On the path from the bridge area", false),
            (0xce, 7, "In the Zombie Chicken tunnel", false),
            (0xcd, 0, "In the Zombie Chicken tunnel", false),
            (0xcd, 1, "In the Zombie Chicken tunnel", false),
            (0xcd, 2, "In the Zombie Chicken tunnel", false),
            (0xcd, 3, "In the Zombie Chicken tunnel", false),
            (0xcc, 5, "Inside the cage hanging from a branch", false),
            (0xcc, 6, "Inside the cage hanging from a branch", false),
            (
                0xcd,
                4,
                "Floating near the cage hanging from a branch",
                false,
            ),
            (
                0xcd,
                5,
                "Floating near the cage hanging from a branch",
                false,
            ),
            (
                0xcd,
                6,
                "Floating near the cage hanging from a branch",
                false,
            ),
            (
                0xca,
                6,
                "Floating near the cage hanging from a branch",
                false,
            ),
            (0xcb, 3, "On the path to the hollow trunk cage", false),
            (0xcb, 4, "On the path to the hollow trunk cage", false),
            (0xcb, 5, "On the path to the hollow trunk cage", false),
            (0xcb, 6, "On the path to the hollow trunk cage", false),
            (0xca, 3, "Inside the cage in the hollow trunk", false),
            (0xca, 4, "Inside the cage in the hollow trunk", false),
            (0xca, 5, "Inside the cage in the hollow trunk", false),
            (0xcc, 1, "On the path to the second area", false),
            (0xcc, 2, "On the path to the second area", false),
            (0xcc, 3, "On the path to the second area", false),
            (0xcc, 4, "On the path to the second area", false),
            (
                0xcd,
                7,
                "Inside the cage on the path to the second area",
                false,
            ),
            (
                0xcc,
                0,
                "Inside the cage on the path to the second area",
                false,
            ),
            (0xc9, 0, "On the path", false),
            (0xc9, 7, "On the path", false),
            (0xc8, 0, "On the path", false),
            (0xc8, 1, "On the path", false),
            (0xc8, 2, "On the path", false),
            (0xc8, 3, "On the path", false),
            (0xc8, 4, "Near a metal bridge", false),
            (0xc8, 5, "Near the Gorilla Pirate", false),
            (
                0xca,
                7,
                "Inside the cage near the trampoline section",
                false,
            ),
            (0xc9, 1, "Floating on the trampoline section", false),
            (0xc9, 2, "Floating on the trampoline section", false),
            (0xc9, 3, "Floating on the trampoline section", false),
            (0xc9, 4, "Floating on the trampoline section", false),
            (0xc9, 5, "Floating on the trampoline section", false),
            (0xc9, 6, "Floating on the trampoline section", false),
        ],
        cages: &[
            (0x70, 5, "Near the entrance", false),
            (0x70, 7, "On the path from the bridge area", false),
            (
                0x70,
                6,
                "Hanging from a branch after the bridge area",
                false,
            ),
            (0x6f, 0, "Inside a hollow trunk", false),
            (0x6f, 1, "On the path to the second area", false),
            (0x6f, 2, "Near the trampoline section", false),
            (0x6f, 3, "At the trampoline section", false),
        ],
        events: &[],
        best_time: None,
    },
    Level {
        slug: "the_walk_of_life",
        name: "The Walk of Life",
        yellow_lums: &[
            (0x44, 0, "On the path from the entrance", false),
            (0x44, 1, "On the path from the entrance", false),
            (0x44, 2, "On the path from the entrance", false),
            (0x44, 4, "On the path from the checkpoint", false),
            (0x44, 5, "On the path from the checkpoint", false),
            (0x40, 3, "On the path from the checkpoint", false),
            (0x44, 7, "On the path from the first checkpoint", false),
            (0x43, 0, "On the path from the first checkpoint", false),
            (0x43, 1, "On the path from the first checkpoint", false),
            (0x43, 2, "On the path from the first checkpoint", false),
            (0x43, 3, "On the path from the first checkpoint", false),
            (0x43, 5, "On the path from the first checkpoint", false),
            (0x43, 6, "On the path from the second checkpoint", false),
            (0x43, 7, "On the path from the second checkpoint", false),
            (0x42, 0, "On the path from the second checkpoint", false),
            (0x42, 1, "On the path from the second checkpoint", false),
            (0x42, 2, "On the path from the second checkpoint", false),
            (0x42, 3, "On the path from the second checkpoint", false),
            (0x42, 4, "On the path from the second checkpoint", false),
            (0x42, 5, "On the path from the second checkpoint", false),
            (0x42, 6, "On the path from the third checkpoint", false),
            (0x42, 7, "On the path from the third checkpoint", false),
            (0x41, 0, "On the path from the third checkpoint", false),
            (0x41, 1, "On the path from the third checkpoint", false),
            (0x41, 2, "On the path from the third checkpoint", false),
            (0x41, 4, "On the path from the third checkpoint", false),
            (0x41, 5, "On the path from the third checkpoint", false),
            (0x41, 6, "On the path from the third checkpoint", false),
            (0x40, 0, "On the path from the third checkpoint", false),
            (0x3f, 1, "On the path from the third checkpoint", false),
            (0x3f, 3, "On the path from the third checkpoint", false),
            (0x3f, 5, "On the path from the third checkpoint", false),
            (0x41, 3, "On the path from the fourth checkpoint", false),
            (0x41, 7, "On the path from the fourth checkpoint", false),
            (0x40, 1, "On the path from the fourth checkpoint", false),
            (0x40, 4, "On the path from the fourth checkpoint", false),
            (0x40, 5, "On the path from the fourth checkpoint", false),
            (0x40, 6, "On the path from the fourth checkpoint", false),
            (0x40, 7, "On the path from the fourth checkpoint", false),
            (0x3f, 2, "On the path from the fourth checkpoint", false),
            (0x3f, 4, "On the path from the fourth checkpoint", false),
            (0x3f, 6, "On the path from the fourth checkpoint", false),
            (0x44, 3, "On the path from the fixth checkpoint", false),
            (0x44, 6, "On the path from the fixth checkpoint", false),
            (0x43, 4, "On the path from the fixth checkpoint", false),
            (0x40, 2, "On the path from the fixth checkpoint", false),
            (0x3f, 0, "On the path from the fixth checkpoint", false),
            (0x3f, 7, "On the path from the fixth checkpoint", false),
            (0x3e, 0, "On the path from the fixth checkpoint", false),
            (0x3e, 1, "On the path from the fixth checkpoint", false),
        ],
        cages: &[],
        events: &[],
        best_time: Some(0x57),
    },
    Level {
        slug: "the_sanctuary_of_water_and_ice",
        name: "The Sanctuary of Water and Ice",
        yellow_lums: &[
            (0xc6, 5, "On the path from the entrance", false),
            (0xc6, 6, "On the path from the entrance", false),
            (0xc6, 7, "On the path from the entrance", false),
            (0xc5, 0, "On the path from the entrance", false),
            (0xc5, 1, "On the path from the entrance", false),
            (0xc5, 2, "On the path from the entrance", false),
            (0xc7, 3, "Inside the cage at the entrance", false),
            (0xc7, 4, "Inside the cage at the entrance", false),
            (0xc7, 5, "Inside the cage at the entrance", false),
            (
                0xc5,
                3,
                "<b>In an underwater tunnel leading to a cage</b>",
                false,
            ),
            (
                0xc5,
                4,
                "<b>In an underwater tunnel leading to a cage</b>",
                true,
            ),
            (
                0xc5,
                5,
                "<b>In an underwater tunnel leading to a cage</b>",
                true,
            ),
            (
                0xc5,
                6,
                "<b>In an underwater tunnel leading to a cage</b>",
                true,
            ),
            (
                0xc5,
                7,
                "<b>In an underwater tunnel leading to a cage</b>",
                true,
            ),
            (0xc4, 0, "In an underwater tunnel leading to a cage", false),
            (0xc4, 1, "In an underwater tunnel leading to a cage", false),
            (
                0xc8,
                6,
                "Inside the cage at the end of a underwater tunnel",
                false,
            ),
            (
                0xc8,
                7,
                "Inside the cage at the end of a underwater tunnel",
                false,
            ),
            (
                0xc7,
                0,
                "Inside the cage at the end of a underwater tunnel",
                false,
            ),
            (0xc7, 1, "On a ladder inside the cave", false),
            (0xc7, 2, "On a ladder inside the cave", false),
            (0xc7, 6, "On a ladder inside the cave", false),
            (0xc7, 7, "On a ladder inside the cave", false),
            (0xc6, 0, "<b>Near the yellow magic sphere</b>", false),
            (0xc6, 1, "<b>Near the yellow magic sphere</b>", true),
            (0xc6, 2, "<b>Near the yellow magic sphere</b>", true),
            (0xc6, 3, "<b>Near the yellow magic sphere</b>", true),
            (0xc6, 4, "<b>Near the yellow magic sphere</b>", true),
            (0xc4, 2, "In the lobby of the sanctuary", false),
            (0xc4, 3, "In the lobby of the sanctuary", false),
            (0xc4, 4, "In the lobby of the sanctuary", false),
            (0xc4, 5, "In the lobby of the sanctuary", false),
            (0xc4, 6, "In the lobby of the sanctuary", false),
            (0xc4, 7, "In the lobby of the sanctuary", false),
            (0xc3, 0, "In the lobby of the sanctuary", false),
            (0xc3, 1, "In the lobby of the sanctuary", false),
            (0xc3, 2, "In the lobby of the sanctuary", false),
            (0xc3, 3, "In the lobby of the sanctuary", false),
            (0xc3, 4, "In the lobby of the sanctuary", false),
            (0xc3, 5, "In the lobby of the sanctuary", false),
            (0xc3, 6, "While sliding down the slope", false),
            (0xc3, 7, "While sliding down the slope", false),
            (0xc2, 0, "While sliding down the slope", false),
            (0xc2, 1, "While sliding down the slope", false),
            (0xc2, 2, "While sliding down the slope", false),
            (0xc2, 3, "While sliding down the slope", false),
            (0xc2, 4, "While sliding down the slope", false),
            (0xc2, 5, "While sliding down the slope", false),
            (0xc2, 6, "While sliding down the slope", false),
            (0xc2, 7, "In Axel's room", false),
        ],
        cages: &[
            (0x6f, 5, "At the entrance", false),
            (0x6f, 4, "At the end of an underwater tunnel", false),
        ],
        events: &[
            (0x5d, 7, "Access unlocked", false),
            (0x4a, 5, "Axel defeated", false),
        ],
        best_time: None,
    },
    Level {
        slug: "the_menhir_hills",
        name: "The Menhir Hills",
        yellow_lums: &[
            (0xc1, 5, "<b>Inside the cage under three menhirs</b>", false),
            (0xc1, 6, "<b>Inside the cage under three menhirs</b>", true),
            (0xc1, 7, "<b>Inside the cage under three menhirs</b>", true),
            (0xc0, 0, "<b>Inside the cage under three menhirs</b>", true),
            (0xc0, 1, "<b>Inside the cage under three menhirs</b>", true),
            (
                0xc1,
                0,
                "<b>Inside the cage behind a breakable door</b>",
                false,
            ),
            (
                0xc1,
                1,
                "<b>Inside the cage behind a breakable door</b>",
                true,
            ),
            (
                0xc1,
                2,
                "<b>Inside the cage behind a breakable door</b>",
                true,
            ),
            (
                0xc1,
                3,
                "<b>Inside the cage behind a breakable door</b>",
                true,
            ),
            (
                0xc1,
                4,
                "<b>Inside the cage behind a breakable door</b>",
                true,
            ),
            (0xc0, 2, "<b>Inside the cage in a guarded room</b>", false),
            (0xc0, 3, "<b>Inside the cage in a guarded room</b>", true),
            (0xc0, 4, "<b>Inside the cage in a guarded room</b>", true),
            (0xc0, 5, "<b>Inside the cage in a guarded room</b>", true),
            (0xc0, 6, "<b>Inside the cage in a guarded room</b>", true),
            (0xbe, 1, "Near a tree", false),
            (0xbe, 2, "Near the hanging cage", false),
            (0xbf, 2, "Inside a hanging cage", false),
            (0xbf, 3, "Inside a hanging cage", false),
            (0xbf, 4, "Inside a hanging cage", false),
            (0xbf, 5, "While riding a Walking Shell", false),
            (0xbf, 6, "While riding a Walking Shell", false),
            (0xbf, 7, "While riding a Walking Shell", false),
            (0xbe, 0, "While riding a Walking Shell", false),
            (0xbe, 3, "While riding a Walking Shell", false),
            (0xbe, 5, "While riding a Walking Shell", false),
            (0xbe, 6, "While riding a Walking Shell", false),
            (0xbe, 7, "While riding a Walking Shell", false),
            (0xbd, 0, "While riding a Walking Shell", false),
            (0xbd, 1, "While riding a Walking Shell", false),
            (0xbd, 2, "While riding a Walking Shell", false),
            (
                0xc0,
                7,
                "Inside the cage after flying with a rocket barrel",
                false,
            ),
            (
                0xbf,
                0,
                "Inside the cage after flying with a rocket barrel",
                false,
            ),
            (
                0xbf,
                1,
                "Inside the cage after flying with a rocket barrel",
                false,
            ),
            (0xbe, 4, "Behind a breakable door", false),
            (0xbd, 3, "Inside the cage in the Purple Lums room", false),
            (0xbd, 4, "Inside the cage in the Purple Lums room", false),
            (0xbd, 5, "Inside the cage in the Purple Lums room", false),
            (0xbc, 4, "On a climbable vine near a cage", false),
            (0xbc, 5, "On a climbable vine near a cage", false),
            (
                0xbd,
                6,
                "Inside the cage at the top of a climbable vine",
                false,
            ),
            (
                0xbd,
                7,
                "Inside the cage at the top of a climbable vine",
                false,
            ),
            (0xbc, 0, "Inside the cage on a mushroom", false),
            (0xbc, 1, "Inside the cage on a mushroom", false),
            (0xbc, 2, "While riding a Walking Shell", false),
            (0xbc, 3, "While riding a Walking Shell", false),
            (0xbc, 6, "While riding a Walking Shell", false),
            (0xbc, 7, "While riding a Walking Shell", false),
            (0xbb, 0, "While riding a Walking Shell", false),
            (0xbb, 1, "While riding a Walking Shell", false),
        ],
        cages: &[
            (0x6f, 7, "At the entrance, under three menhirs", false),
            (0x6e, 0, "Behind a breakable door near the entrance", false),
            (0x6f, 6, "In a guarded room", false),
            (0x6e, 3, "Hanging in the second area", false),
            (0x6e, 1, "Using a rocket barrel", false),
            (0x6e, 2, "At the top of the Purple Lums room", false),
            (0x6e, 4, "At the top of a climbable vine", false),
            (0x6e, 5, "On a mushroom", false),
        ],
        events: &[
            (0x51, 5, "Clark healed", false),
            (0x48, 2, "Hole in the first wall", false),
            (0x48, 3, "Hole in the second wall", false),
        ],
        best_time: None,
    },
    Level {
        slug: "the_canopy",
        name: "The Canopy",
        yellow_lums: &[
            (0xbb, 2, "On a cobweb", false),
            (0xbb, 3, "On a cobweb", false),
            (0xbb, 4, "On a cobweb", false),
            (0xbb, 5, "On a cobweb", false),
            (0xbb, 6, "On a cobweb", false),
            (0xbb, 7, "On a cobweb", false),
            (0xba, 0, "On a cobweb", false),
            (0xba, 1, "On a cobweb", false),
            (0xba, 2, "On a cobweb", false),
            (0xba, 3, "On a cobweb", false),
            (0xba, 4, "On a cobweb", false),
            (0xba, 5, "On a cobweb", false),
            (0xba, 6, "On a cobweb", false),
            (0xba, 7, "On a cobweb", false),
            (0xb9, 0, "On a cobweb", false),
            (0xb9, 1, "On a cobweb", false),
            (0xb9, 2, "Inside a cage near the entrance", false),
            (0xb9, 3, "Inside a cage near the entrance", false),
            (0xb9, 4, "Inside a cage above a ravine", false),
            (0xb9, 5, "Inside a cage above a ravine", false),
            (0xb9, 6, "On the left wooden bridge", false),
            (0xb8, 1, "On the left wooden bridge", false),
            (0xb8, 2, "On the left wooden bridge", false),
            (0xb8, 3, "On the right wooden bridge", false),
            (0xb7, 0, "On the right wooden bridge", false),
            (0xb7, 2, "On the right wooden bridge", false),
            (0xb9, 7, "On the path after freeing Globox", false),
            (0xb8, 0, "On the path after freeing Globox", false),
            (0xb8, 4, "On the path after freeing Globox", false),
            (0xb8, 5, "On the path after freeing Globox", false),
            (0xb8, 6, "On the path after freeing Globox", false),
            (0xb8, 7, "On the path after freeing Globox", false),
            (0xb7, 1, "On the path after freeing Globox", false),
            (0xb7, 3, "On the path after freeing Globox", false),
            (0xb7, 4, "On the path after freeing Globox", false),
            (0xb7, 5, "At the entrance", false),
            (0xb6, 2, "Near the entrance", false),
            (0xb7, 6, "In a tunnel", false),
            (0xb7, 7, "In the place with the purple bush", false),
            (0xb6, 0, "In the place with the purple bush", false),
            (0xb6, 1, "In the place with the purple bush", false),
            (
                0xb5,
                0,
                "Inside a cage in the place with the purple bush",
                false,
            ),
            (
                0xb5,
                1,
                "Inside a cage in the place with the purple bush",
                false,
            ),
            (0xb6, 3, "<b>Above the stronghold</b>", false),
            (0xb6, 4, "<b>Above the stronghold</b>", true),
            (0xb6, 5, "<b>Above the stronghold</b>", true),
            (0xb6, 6, "<b>Above the stronghold</b>", true),
            (0xb6, 7, "<b>Above the stronghold</b>", true),
            (0xb5, 2, "Inside a cage in the stronghold", false),
            (0xb5, 3, "Inside a cage in the stronghold", false),
        ],
        cages: &[
            (0x6e, 6, "Near the entrance", false),
            (0x6e, 7, "Above a ravine near the entrance", false),
            (0x6d, 1, "In the place with the purple bush", false),
            (0x6d, 0, "In the stronghold", false),
        ],
        events: &[(0x63, 5, "Globox rescued", false)],
        best_time: None,
    },
    Level {
        slug: "whale_bay",
        name: "Whale Bay",
        yellow_lums: &[
            (0xb0, 2, "Inside the aquarium", false),
            (0xb3, 7, "Under a net", false),
            (0xb2, 2, "Under a net", false),
            (0xb2, 6, "Under a net", false),
            (0xb0, 4, "Under a net", false),
            (0xb2, 0, "Above rolling barrels", false),
            (0xb2, 1, "Above rolling barrels", false),
            (0xb2, 5, "Above rolling barrels", false),
            (0xb0, 1, "Above rolling barrels", false),
            (0xb0, 3, "Above rolling barrels", false),
            (0xb3, 2, "<b>In a cage behind a breakable door</b>", false),
            (0xb3, 3, "<b>In a cage behind a breakable door</b>", true),
            (0xb3, 4, "<b>In a cage behind a breakable door</b>", true),
            (0xb3, 5, "<b>In a cage behind a breakable door</b>", true),
            (0xb3, 6, "<b>In a cage behind a breakable door</b>", true),
            (0xb2, 3, "Near Carmen's cell", false),
            (0xb2, 4, "Near Carmen's cell", false),
            (0xb2, 7, "<b>In a cage behind a breakable door</b>", false),
            (0xb1, 0, "<b>In a cage behind a breakable door</b>", true),
            (0xb1, 1, "<b>In a cage behind a breakable door</b>", true),
            (0xb1, 2, "<b>In a cage behind a breakable door</b>", true),
            (0xb1, 3, "<b>In a cage behind a breakable door</b>", true),
            (0xb1, 4, "<b>In a cage behind a breakable door</b>", false),
            (0xb1, 5, "<b>In a cage behind a breakable door</b>", true),
            (0xb1, 6, "<b>In a cage behind a breakable door</b>", true),
            (0xb1, 7, "<b>In a cage behind a breakable door</b>", true),
            (0xb0, 0, "<b>In a cage behind a breakable door</b>", true),
            (0xb5, 5, "At the entrance of the wrecked ship", false),
            (0xb5, 6, "At the entrance of the wrecked ship", false),
            (0xb4, 5, "<b>Inside the cage in the ship lookout</b>", false),
            (0xb4, 6, "<b>Inside the cage in the ship lookout</b>", true),
            (0xb4, 7, "<b>Inside the cage in the ship lookout</b>", true),
            (0xb3, 0, "<b>Inside the cage in the ship lookout</b>", true),
            (0xb3, 1, "<b>Inside the cage in the ship lookout</b>", true),
            (0xb5, 4, "Near the Gorilla Pirate", false),
            (0xb5, 7, "Near the Gorilla Pirate", false),
            (0xb4, 0, "Near the Gorilla Pirate", false),
            (0xb4, 1, "Around the wrecked ship", false),
            (0xb4, 2, "Around the wrecked ship", false),
            (0xb4, 3, "Around the wrecked ship", false),
            (0xb4, 4, "Around the wrecked ship", false),
            (0xb0, 5, "Around the wrecked ship", false),
            (0xb0, 6, "Around the wrecked ship", false),
            (0xb0, 7, "Around the wrecked ship", false),
            (0xaf, 0, "Around the wrecked ship", false),
            (0xaf, 1, "Around the wrecked ship", false),
            (0xaf, 2, "Around the wrecked ship", false),
            (0xaf, 3, "Around the wrecked ship", false),
            (0xaf, 4, "Around the wrecked ship", false),
            (0xaf, 5, "Around the wrecked ship", false),
        ],
        cages: &[
            (0x6d, 2, "Behind a breakable door in the beach area", false),
            (0x6d, 3, "Behind a breakable door near Carmen's cell", false),
            (0x6d, 4, "In the wrecked ship lookout", false),
            (0x6d, 5, "Near the Gorilla Pirate", false),
        ],
        events: &[(0x63, 1, "Carmen rescued", false)],
        best_time: None,
    },
    Level {
        slug: "the_sanctuary_of_stone_and_fire",
        name: "The Sanctuary of Stone and Fire",
        yellow_lums: &[
            (0xae, 0, "On a ledge", false),
            (0xae, 3, "Near the Power Fist", false),
            (0xaf, 7, "On a cobweb above a plum", false),
            (0xae, 4, "Near the antenna using a plum", false),
            (0xae, 6, "<b>Inside a cage under a net</b>", false),
            (0xae, 7, "<b>Inside a cage under a net</b>", true),
            (0xad, 0, "<b>Inside a cage under a net</b>", true),
            (0xad, 1, "<b>Inside a cage under a net</b>", true),
            (0xad, 2, "<b>Inside a cage under a net</b>", true),
            (0xae, 1, "On a stair using a plum", false),
            (0xad, 3, "<b>Inside a cage near a Gorilla Pirate</b>", false),
            (0xad, 4, "<b>Inside a cage near a Gorilla Pirate</b>", true),
            (0xad, 5, "<b>Inside a cage near a Gorilla Pirate</b>", true),
            (0xad, 6, "<b>Inside a cage near a Gorilla Pirate</b>", true),
            (0xad, 7, "<b>Inside a cage near a Gorilla Pirate</b>", true),
            (
                0xaa,
                6,
                "Inside the cage on a pillar in the flamethrower area",
                false,
            ),
            (
                0xaa,
                7,
                "Inside the cage above the lava on the flamethrower area",
                false,
            ),
            (
                0xa9,
                0,
                "Inside the cage above the lava on the flamethrower area",
                false,
            ),
            (
                0xa9,
                1,
                "Inside the cage hanging in the columns area",
                false,
            ),
            (
                0xa9,
                2,
                "Inside the cage hanging in the columns area",
                false,
            ),
            (
                0xa9,
                3,
                "Inside the cage hanging in the columns area",
                false,
            ),
            (0xa9, 4, "Inside the cage in the giant spider room", false),
            (0xa9, 5, "Inside the cage in the giant spider room", false),
            (0xa9, 6, "Inside the cage in the giant spider room", false),
            (0xa9, 7, "Inside the cage in the giant spider room", false),
            (0xaf, 6, "At the exit of the temple", false),
            (0xae, 5, "At the exit of the temple", false),
            (0xac, 0, "<b>Inside the cage on a metal platform</b>", false),
            (0xac, 1, "<b>Inside the cage on a metal platform</b>", true),
            (0xac, 2, "<b>Inside the cage on a metal platform</b>", true),
            (0xac, 3, "<b>Inside the cage on a metal platform</b>", true),
            (0xac, 4, "<b>Inside the cage on a metal platform</b>", true),
            (0xae, 2, "Above a pillar", false),
            (0xaa, 1, "Above the lava using a plum", false),
            (0xab, 3, "<b>Above the lava using a plum</b>", false),
            (0xab, 4, "<b>Above the lava using a plum</b>", true),
            (0xab, 5, "<b>Above the lava using a plum</b>", true),
            (0xab, 6, "<b>Above the lava using a plum</b>", true),
            (0xab, 7, "<b>Above the lava using a plum</b>", true),
            (0xaa, 5, "Near a checkpoint using a plum", false),
            (0xaa, 3, "Above the lava using a plum", false),
            (0xac, 6, "<b>Inside a cage in the cobweb area</b>", false),
            (0xac, 7, "<b>Inside a cage in the cobweb area</b>", true),
            (0xab, 0, "<b>Inside a cage in the cobweb area</b>", true),
            (0xab, 1, "<b>Inside a cage in the cobweb area</b>", true),
            (0xab, 2, "<b>Inside a cage in the cobweb area</b>", true),
            (0xac, 5, "While sliding down the slope", false),
            (0xaa, 0, "In Umber's room", false),
            (0xaa, 2, "In Umber's room", false),
            (0xaa, 4, "In the Polokus Mask room", false),
        ],
        cages: &[
            (0x6c, 2, "In a room under a net", false),
            (0x6c, 4, "Near a Gorilla Pirate", false),
            (0x6d, 6, "On a pillar in the flamethrower area", false),
            (0x6d, 7, "Above the lava on the flamethrower area", false),
            (0x6c, 0, "Hanging on the columns area", false),
            (0x6c, 1, "In the giant spider room", false),
            (0x6c, 3, "On a metal platform", false),
            (0x6c, 5, "In the cobweb area", false),
        ],
        events: &[(0x5c, 1, "Access unlocked", false)],
        best_time: None,
    },
    Level {
        slug: "the_echoing_caves",
        name: "The Echoing Caves",
        yellow_lums: &[
            (0xa7, 2, "<b>Near the first switch</b>", false),
            (0xa7, 3, "<b>Near the first switch</b>", true),
            (0xa7, 4, "<b>Near the first switch</b>", true),
            (0xa7, 5, "<b>Near the first switch</b>", true),
            (0xa7, 6, "<b>Near the first switch</b>", true),
            (0xa8, 5, "<b>Near the third switch</b>", false),
            (0xa8, 6, "<b>Near the third switch</b>", true),
            (0xa8, 7, "<b>Near the third switch</b>", true),
            (0xa7, 0, "<b>Near the third switch</b>", true),
            (0xa7, 1, "<b>Near the third switch</b>", true),
            (0xa8, 0, "<b>On a floating platform</b>", false),
            (0xa8, 1, "<b>On a floating platform</b>", true),
            (0xa8, 2, "<b>On a floating platform</b>", true),
            (0xa8, 3, "<b>On a floating platform</b>", true),
            (0xa8, 4, "<b>On a floating platform</b>", true),
            (0xa7, 7, "<b>Near the fourth switch</b>", false),
            (0xa6, 0, "<b>Near the fourth switch</b>", true),
            (0xa6, 1, "<b>Near the fourth switch</b>", true),
            (0xa6, 2, "<b>Near the fourth switch</b>", true),
            (0xa6, 3, "<b>Near the fourth switch</b>", true),
            (0xa6, 4, "While flying with a rocket barrel", false),
            (0xa6, 5, "While flying with a rocket barrel", false),
            (0xa6, 6, "While flying with a rocket barrel", false),
            (0xa5, 5, "Inside the cage in a wooden tower", false),
            (0xa5, 6, "Inside the cage in a wooden tower", false),
            (0xa5, 7, "Inside the cage in a wooden tower", false),
            (0xa5, 3, "At the top of the wooden tower", false),
            (0xa5, 4, "At the top of the wooden tower", false),
            (0xa6, 7, "While flying with a rocket barrel", false),
            (0xa5, 0, "While flying with a rocket barrel", false),
            (0xa5, 1, "While flying with a rocket barrel", false),
            (0xa5, 2, "While flying with a rocket barrel", false),
            (0xa4, 0, "While flying with a rocket barrel", false),
            (0xa4, 1, "While flying with a rocket barrel", false),
            (0xa4, 2, "While flying with a rocket barrel", false),
            (0xa4, 3, "While flying with a rocket barrel", false),
            (0xa4, 4, "While flying with a rocket barrel", false),
            (0xa4, 5, "While flying with a rocket barrel", false),
            (0xa3, 7, "On a net", false),
            (0xa2, 0, "On a wooden platform", false),
            (0xa4, 6, "While flying with a rocket barrel", false),
            (0xa4, 7, "While flying with a rocket barrel", false),
            (0xa3, 0, "While flying with a rocket barrel", false),
            (0xa3, 1, "While flying with a rocket barrel", false),
            (0xa3, 2, "While flying with a rocket barrel", false),
            (0xa3, 3, "While flying with a rocket barrel", false),
            (0xa3, 4, "While flying with a rocket barrel", false),
            (0xa3, 5, "While flying with a rocket barrel", false),
            (0xa3, 6, "While flying with a rocket barrel", false),
            (0xa2, 1, "While flying with a rocket barrel", false),
        ],
        cages: &[
            (0x6c, 6, "Behind a breakable door", false),
            (0x6c, 7, "Hanging in the wooden tower", false),
            (0x6b, 0, "At the entrance of the third area", false),
            (0x6b, 1, "Near a ceiling net", false),
            (0x6b, 2, "At the end of the level", false),
        ],
        events: &[],
        best_time: None,
    },
    Level {
        slug: "the_precipice",
        name: "The Precipice",
        yellow_lums: &[
            (0xa2, 2, "On the path from the entrance", false),
            (0xa2, 3, "On the path from the entrance", false),
            (
                0xa2,
                5,
                "Inside the first cage on the path from the entrance",
                false,
            ),
            (
                0xa2,
                6,
                "Inside the first cage on the path from the entrance",
                false,
            ),
            (0xa1, 3, "On the path from the entrance", false),
            (
                0xa2,
                7,
                "Inside the second cage on the path from the entrance",
                false,
            ),
            (
                0xa1,
                0,
                "Inside the second cage on the path from the entrance",
                false,
            ),
            (0xa2, 4, "On the path from the entrance", false),
            (0xa1, 1, "Inside the cage near a switch", false),
            (0xa1, 2, "Inside the cage near a switch", false),
            (0xa0, 0, "While climbing the tower", false),
            (0xa0, 1, "While climbing the tower", false),
            (0xa0, 3, "While climbing the tower", false),
            (0xa0, 5, "Inside the cage hanging in the tower", false),
            (0xa0, 6, "Inside the cage hanging in the tower", false),
            (0xa0, 7, "Inside the cage hanging in the tower", false),
            (0xa1, 5, "While climbing the tower", false),
            (0xa0, 4, "While climbing the tower", false),
            (0x9f, 0, "Inside the cage at the top of the tower", false),
            (0x9f, 1, "Inside the cage at the top of the tower", false),
            (0xa1, 4, "On a metal platform", false),
            (0xa1, 6, "On a metal platform", false),
            (0xa1, 7, "On a metal platform", false),
            (0xa0, 2, "On a metal platform", false),
            (0x9f, 2, "On a metal platform", false),
            (0x9f, 3, "On the path while flying", false),
            (0x9f, 4, "On the path while flying", false),
            (0x9f, 5, "On the path while flying", false),
            (0x9f, 6, "On the path while flying", false),
            (0x9f, 7, "On the path while flying", false),
            (0x9e, 0, "On the path while flying", false),
            (0x9e, 1, "On the path while flying", false),
            (0x9e, 2, "On the path while flying", false),
            (0x9e, 3, "On the path while flying", false),
            (0x9e, 4, "On the path while flying", false),
            (0x9e, 5, "On the path while flying", false),
            (0x9e, 6, "On the path while flying", false),
            (0x9e, 7, "On the path while flying", false),
            (0x9d, 0, "On the path while flying", false),
            (0x9d, 1, "On the path while flying", false),
            (0x9d, 2, "<b>Near the end of the level</b>", false),
            (0x9d, 3, "<b>Near the end of the level</b>", true),
            (0x9d, 4, "<b>Near the end of the level</b>", true),
            (0x9d, 5, "<b>Near the end of the level</b>", true),
            (0x9d, 6, "<b>Near the end of the level</b>", true),
            (0x9d, 7, "<b>Near the end of the level</b>", false),
            (0x9c, 0, "<b>Near the end of the level</b>", true),
            (0x9c, 1, "<b>Near the end of the level</b>", true),
            (0x9c, 2, "<b>Near the end of the level</b>", true),
            (0x9c, 3, "<b>Near the end of the level</b>", true),
        ],
        cages: &[
            (0x6b, 3, "On the path from the entrance", false),
            (0x6b, 4, "On the path from the entrance", false),
            (0x6b, 5, "Near a switch", false),
            (0x6b, 7, "Hanging in the tower", false),
            (0x6b, 6, "At the top of the tower", false),
            (0x6a, 0, "At the end of the level", false),
        ],
        events: &[],
        best_time: None,
    },
    Level {
        slug: "the_top_of_the_world",
        name: "The Top of the World",
        yellow_lums: &[
            (0x97, 3, "While chair-riding", false),
            (0x99, 0, "While chair-riding", false),
            (0x97, 4, "While chair-riding", false),
            (0x97, 5, "While chair-riding", false),
            (0x97, 6, "While chair-riding", false),
            (0x9a, 5, "While chair-riding", false),
            (0x9a, 6, "While chair-riding", false),
            (0x9a, 7, "While chair-riding", false),
            (0x98, 2, "While chair-riding", false),
            (0x97, 2, "While chair-riding", false),
            (0x98, 3, "While chair-riding", false),
            (0x99, 3, "While chair-riding", false),
            (0x99, 4, "While chair-riding", false),
            (0x98, 4, "While chair-riding", false),
            (0x99, 1, "While chair-riding", false),
            (0x99, 2, "While chair-riding", false),
            (0x99, 6, "While chair-riding", false),
            (0x99, 7, "While chair-riding", false),
            (0x98, 0, "While chair-riding", false),
            (0x98, 1, "While chair-riding", false),
            (0x99, 5, "While chair-riding", false),
            (0x97, 0, "While chair-riding", false),
            (0x98, 7, "While chair-riding", false),
            (0x98, 6, "While chair-riding", false),
            (0x97, 1, "While chair-riding", false),
            (0x97, 7, "While chair-riding", false),
            (0x96, 0, "While chair-riding", false),
            (0x96, 1, "While chair-riding", false),
            (0x96, 2, "While chair-riding", false),
            (0x96, 3, "While chair-riding", false),
            (0x98, 5, "While chair-riding", false),
            (0x96, 4, "While chair-riding", false),
            (0x96, 5, "While chair-riding", false),
            (0x9c, 4, "On the path from the entrance", false),
            (0x9c, 5, "In the Barrel Pirate room", false),
            (0x9c, 6, "In the Barrel Pirate room", false),
            (0x9b, 6, "Inside the cage in the Barrel Pirate room", false),
            (0x9b, 7, "Inside the cage in the Barrel Pirate room", false),
            (0x9a, 0, "Inside the cage in the Barrel Pirate room", false),
            (0x9c, 7, "Using a cobweb", false),
            (0x9b, 0, "In the Teensie room", false),
            (0x9b, 1, "Near a net", false),
            (0x9b, 2, "In a corridor to the red carpet room", false),
            (0x9b, 3, "In a corridor to the red carpet room", false),
            (0x9b, 4, "In the red carpet room", false),
            (0x9b, 5, "In the red carpet room", false),
            (0x9a, 4, "In the red carpet room", false),
            (0x9a, 1, "Inside the cage in the red carpet room", false),
            (0x9a, 2, "Inside the cage in the red carpet room", false),
            (0x9a, 3, "Inside the cage in the red carpet room", false),
        ],
        cages: &[
            (0x6a, 2, "Near a Barrel Pirate", false),
            (0x6a, 1, "In the red carpet room", false),
        ],
        events: &[],
        best_time: None,
    },
    Level {
        slug: "the_sanctuary_of_rock_and_lava",
        name: "The Sanctuary of Rock and Lava",
        yellow_lums: &[
            (0x96, 6, "In the lobby of the sanctuary", false),
            (0x96, 7, "In the lobby of the sanctuary", false),
            (0x95, 0, "In the lobby of the sanctuary", false),
            (0x95, 1, "In the lobby of the sanctuary", false),
            (0x95, 2, "In the lobby of the sanctuary", false),
            (0x95, 3, "<b>Inside the cage in the balcony room</b>", false),
            (0x95, 4, "<b>Inside the cage in the balcony room</b>", true),
            (0x95, 5, "<b>Inside the cage in the balcony room</b>", true),
            (0x95, 6, "<b>Inside the cage in the balcony room</b>", true),
            (0x95, 7, "<b>Inside the cage in the balcony room</b>", true),
            (0x94, 0, "On a climbable wall", false),
            (0x94, 1, "On a climbable wall", false),
            (0x94, 2, "On a climbable wall", false),
            (0x93, 6, "Inside the cage behind a window", false),
            (0x93, 7, "Inside the cage behind a window", false),
            (0x92, 0, "Inside the cage behind a window", false),
            (0x94, 3, "In the purple platform room", false),
            (0x94, 4, "In the purple platform room", false),
            (0x94, 5, "In the purple platform room", false),
            (0x94, 6, "Near a checkpoint", false),
            (0x94, 7, "Near a checkpoint", false),
            (0x93, 0, "On the path of a purple platform", false),
            (0x93, 1, "On the path of a purple platform", false),
            (0x93, 2, "Floating before the lava area", false),
            (0x93, 3, "Floating before the lava area", false),
            (0x93, 5, "Near a cage and a flamethrower", false),
            (0x92, 1, "Inside the cage near a flamethrower", false),
            (0x92, 2, "Inside the cage near a flamethrower", false),
            (0x92, 3, "Inside the cage near a flamethrower", false),
            (0x93, 4, "In front of a yellow switch", false),
            (0x92, 4, "In the rotating tower room", false),
            (0x92, 5, "In the rotating tower room", false),
            (0x92, 6, "In the rotating tower room", false),
            (0x92, 7, "In the rotating tower room", false),
            (0x91, 0, "In the rotating tower room", false),
            (0x91, 1, "In the rotating tower room", false),
            (0x91, 2, "In the rotating tower room", false),
            (0x90, 0, "Inside the cage in the rotating tower room", false),
            (0x90, 1, "Inside the cage in the rotating tower room", false),
            (0x90, 2, "Inside the cage in the rotating tower room", false),
            (0x91, 3, "In front of a yellow switch", false),
            (0x91, 4, "In front of a yellow switch", false),
            (0x91, 6, "On a climbable wall", false),
            (0x91, 7, "On a climbable wall", false),
            (0x91, 5, "Near a moving wall", false),
            (0x90, 3, "Inside the cage near a moving wall", false),
            (0x90, 4, "Inside the cage near a moving wall", false),
            (0x90, 5, "Inside the cage near a moving wall", false),
            (0x90, 6, "At the end of the level", false),
            (0x90, 7, "At the end of the level", false),
        ],
        cages: &[
            (0x6a, 3, "Near the wooden bridge", false),
            (0x6a, 4, "In the balcony room", false),
            (0x6a, 5, "Behind a window", false),
            (0x6a, 6, "Near a flamethrower", false),
            (0x6a, 7, "In the rotating tower room", false),
            (0x69, 0, "Near a moving wall", false),
            (0x69, 1, "At the end of the level", false),
        ],
        events: &[],
        best_time: None,
    },
    Level {
        slug: "the_walk_of_power",
        name: "The Walk of Power",
        yellow_lums: &[
            (0x3e, 2, "On the path from the entrance", false),
            (0x3e, 3, "On the path from the entrance", false),
            (0x3e, 4, "On the path from the entrance", false),
            (0x3e, 5, "On the path from the entrance", false),
            (0x3e, 6, "On the path from the entrance", false),
            (0x3c, 6, "On the path from the entrance", false),
            (0x3c, 7, "On the path from the entrance", false),
            (0x3b, 0, "On the path from the entrance", false),
            (0x3b, 1, "On the path from the entrance", false),
            (0x3b, 2, "On the path from the entrance", false),
            (0x3b, 4, "On the path from the entrance", false),
            (0x3b, 5, "On the path from the entrance", false),
            (0x3b, 6, "On the path from the entrance", false),
            (0x3b, 7, "On the path from the entrance", false),
            (0x3a, 0, "On the path from the entrance", false),
            (0x3e, 7, "On the path from the second checkpoint", false),
            (0x3d, 0, "On the path from the second checkpoint", false),
            (0x3d, 1, "On the path from the second checkpoint", false),
            (0x3d, 2, "On the path from the second checkpoint", false),
            (0x3c, 4, "On the path from the second checkpoint", false),
            (0x3b, 3, "On the path from the second checkpoint", false),
            (0x3a, 1, "On the path from the second checkpoint", false),
            (0x3a, 3, "On the path from the second checkpoint", false),
            (0x3a, 4, "On the path from the second checkpoint", false),
            (0x3a, 5, "On the path from the second checkpoint", false),
            (0x3d, 3, "On the path from the third checkpoint", false),
            (0x3d, 4, "On the path from the third checkpoint", false),
            (0x3d, 5, "On the path from the third checkpoint", false),
            (0x3d, 6, "On the path from the third checkpoint", false),
            (0x3a, 6, "On the path from the third checkpoint", false),
            (0x3a, 7, "On the path from the third checkpoint", false),
            (0x39, 0, "On the path from the third checkpoint", false),
            (0x39, 1, "On the path from the third checkpoint", false),
            (0x39, 2, "On the path from the third checkpoint", false),
            (0x3c, 2, "On the path from the fourth checkpoint", false),
            (0x39, 6, "On the path from the fourth checkpoint", false),
            (0x3c, 0, "On the path from the fifth checkpoint", false),
            (0x3c, 5, "On the path from the fifth checkpoint", false),
            (0x39, 3, "On the path from the fifth checkpoint", false),
            (0x39, 4, "On the path from the fifth checkpoint", false),
            (0x3d, 7, "On the path from the sixth checkpoint", false),
            (0x3c, 1, "On the path from the sixth checkpoint", false),
            (0x3c, 3, "On the path from the sixth checkpoint", false),
            (0x3a, 2, "On the path from the sixth checkpoint", false),
            (0x39, 5, "On the path from the sixth checkpoint", false),
            (0x39, 7, "On the path from the sixth checkpoint", false),
            (0x38, 0, "On the path from the sixth checkpoint", false),
            (0x38, 1, "On the path from the sixth checkpoint", false),
            (0x38, 2, "On the path from the sixth checkpoint", false),
            (0x38, 3, "On the path from the sixth checkpoint", false),
        ],
        cages: &[],
        events: &[],
        best_time: Some(0x53),
    },
    Level {
        slug: "beneath_the_sanctuary_of_rock_and_lava",
        name: "Beneath the Sanctuary of Rock and Lava",
        yellow_lums: &[
            (0x8e, 1, "Inside the cage behind a grate", false),
            (0x8e, 2, "Inside the cage behind a grate", false),
            (0x8e, 3, "Inside the cage behind a grate", false),
            (0x8a, 2, "In a thorn tunnel", false),
            (0x8a, 3, "In a thorn tunnel", false),
            (0x8a, 4, "In a lava tunnel", false),
            (0x8f, 0, "Above a pillar in the pillar room", false),
            (0x8f, 1, "Above a pillar in the pillar room", false),
            (0x8f, 5, "Above a pillar in the pillar room", false),
            (0x8f, 6, "Inside the cage in the pillar room", false),
            (0x8f, 7, "Inside the cage in the pillar room", false),
            (0x8e, 0, "Inside the cage in the pillar room", false),
            (0x8f, 2, "Near the cage in the pillar room", false),
            (0x8f, 3, "Near the cage in the pillar room", false),
            (0x8f, 4, "Near the cage in the pillar room", false),
            (0x8a, 5, "<b>Above the hole in the pillar room</b>", false),
            (0x8a, 6, "<b>Above the hole in the pillar room</b>", true),
            (0x8a, 7, "<b>Above the hole in the pillar room</b>", true),
            (0x89, 0, "<b>Above the hole in the pillar room</b>", true),
            (0x89, 1, "<b>Above the hole in the pillar room</b>", true),
            (0x8d, 6, "In the lava tunnel", false),
            (0x8d, 7, "In the lava tunnel", false),
            (0x8c, 0, "In the lava tunnel", false),
            (0x8c, 1, "In the lava tunnel", false),
            (0x8c, 2, "In the lava tunnel", false),
            (0x8c, 3, "In the lava tunnel", false),
            (0x8c, 4, "In the lava tunnel", false),
            (0x8c, 5, "In the lava tunnel", false),
            (0x8a, 0, "In the lava tunnel", false),
            (0x8a, 1, "In the lava tunnel", false),
            (0x8e, 4, "<b>Inside a cage in the lava tunnel</b>", false),
            (0x8e, 5, "<b>Inside a cage in the lava tunnel</b>", true),
            (0x8e, 6, "<b>Inside a cage in the lava tunnel</b>", true),
            (0x8e, 7, "<b>Inside a cage in the lava tunnel</b>", true),
            (0x8d, 0, "<b>Inside a cage in the lava tunnel</b>", true),
            (0x8d, 1, "<b>Inside a cage in the lava tunnel</b>", false),
            (0x8d, 2, "<b>Inside a cage in the lava tunnel</b>", true),
            (0x8d, 3, "<b>Inside a cage in the lava tunnel</b>", true),
            (0x8d, 4, "<b>Inside a cage in the lava tunnel</b>", true),
            (0x8d, 5, "<b>Inside a cage in the lava tunnel</b>", true),
            (0x8c, 6, "<b>In the lava tunnel</b>", false),
            (0x8c, 7, "<b>In the lava tunnel</b>", true),
            (0x8b, 0, "<b>In the lava tunnel</b>", true),
            (0x8b, 1, "<b>In the lava tunnel</b>", true),
            (0x8b, 2, "<b>In the lava tunnel</b>", true),
            (0x8b, 3, "<b>In the lava tunnel</b>", false),
            (0x8b, 4, "<b>In the lava tunnel</b>", true),
            (0x8b, 5, "<b>In the lava tunnel</b>", true),
            (0x8b, 6, "<b>In the lava tunnel</b>", true),
            (0x8b, 7, "<b>In the lava tunnel</b>", true),
        ],
        cages: &[
            (0x69, 2, "Behind a grate at the entrance", false),
            (0x69, 3, "In the pillar room", false),
            (0x69, 4, "In a room in the second area", false),
            (0x69, 5, "In a room in the second area", false),
        ],
        events: &[
            (0x5c, 2, "Access unlocked", false),
            (0x4a, 6, "Foutch defeated", false),
        ],
        best_time: None,
    },
    Level {
        slug: "tomb_of_the_ancients",
        name: "Tomb of the Ancients",
        yellow_lums: &[
            (
                0x83,
                0,
                "Inside the cage near the entrance grate switch",
                false,
            ),
            (
                0x83,
                1,
                "Inside the cage near the entrance grate switch",
                false,
            ),
            (
                0x83,
                2,
                "Inside the cage near the entrance grate switch",
                false,
            ),
            (
                0x83,
                3,
                "Inside the cage near the entrance grate switch",
                false,
            ),
            (0x84, 2, "In the big hole room", false),
            (0x84, 3, "In the big hole room", false),
            (0x84, 4, "In the big hole room", false),
            (0x84, 5, "In the big hole room", false),
            (0x84, 6, "In the big hole room", false),
            (0x84, 7, "In the big hole room", false),
            (
                0x5c,
                5,
                "<span style='color: yellow;'>Secret Yellow Lum</span>",
                false,
            ),
            (0x89, 5, "While flying with a rocket barrel", false),
            (0x89, 6, "While flying with a rocket barrel", false),
            (0x89, 7, "While flying with a rocket barrel", false),
            (
                0x85,
                0,
                "<b>Inside the cage under a wooden platform</b>",
                false,
            ),
            (
                0x85,
                1,
                "<b>Inside the cage under a wooden platform</b>",
                true,
            ),
            (
                0x85,
                2,
                "<b>Inside the cage under a wooden platform</b>",
                true,
            ),
            (
                0x85,
                3,
                "<b>Inside the cage under a wooden platform</b>",
                true,
            ),
            (
                0x85,
                4,
                "<b>Inside the cage under a wooden platform</b>",
                true,
            ),
            (
                0x85,
                5,
                "<b>Inside the cage under a wooden platform</b>",
                false,
            ),
            (
                0x85,
                6,
                "<b>Inside the cage under a wooden platform</b>",
                true,
            ),
            (
                0x85,
                7,
                "<b>Inside the cage under a wooden platform</b>",
                true,
            ),
            (
                0x84,
                0,
                "<b>Inside the cage under a wooden platform</b>",
                true,
            ),
            (
                0x84,
                1,
                "<b>Inside the cage under a wooden platform</b>",
                true,
            ),
            (0x88, 0, "On a cobweb", false),
            (
                0x87,
                6,
                "<b>Inside the cage on a wooden structure</b>",
                false,
            ),
            (
                0x87,
                7,
                "<b>Inside the cage on a wooden structure</b>",
                true,
            ),
            (
                0x86,
                0,
                "<b>Inside the cage on a wooden structure</b>",
                true,
            ),
            (
                0x86,
                1,
                "<b>Inside the cage on a wooden structure</b>",
                true,
            ),
            (
                0x86,
                2,
                "<b>Inside the cage on a wooden structure</b>",
                true,
            ),
            (
                0x86,
                3,
                "<b>Inside the cage on a wooden structure</b>",
                false,
            ),
            (
                0x86,
                4,
                "<b>Inside the cage on a wooden structure</b>",
                true,
            ),
            (
                0x86,
                5,
                "<b>Inside the cage on a wooden structure</b>",
                true,
            ),
            (
                0x86,
                6,
                "<b>Inside the cage on a wooden structure</b>",
                true,
            ),
            (
                0x86,
                7,
                "<b>Inside the cage on a wooden structure</b>",
                true,
            ),
            (0x89, 2, "Above the river", false),
            (0x89, 3, "Above the river", false),
            (0x89, 4, "Above the river", false),
            (0x88, 1, "Above the river", false),
            (0x88, 2, "Above the river", false),
            (0x88, 3, "Above the river", false),
            (
                0x88,
                4,
                "<b>Inside the cage behind a breakable door</b>",
                false,
            ),
            (
                0x88,
                5,
                "<b>Inside the cage behind a breakable door</b>",
                true,
            ),
            (
                0x88,
                6,
                "<b>Inside the cage behind a breakable door</b>",
                true,
            ),
            (
                0x88,
                7,
                "<b>Inside the cage behind a breakable door</b>",
                true,
            ),
            (
                0x87,
                0,
                "<b>Inside the cage behind a breakable door</b>",
                true,
            ),
            (
                0x87,
                1,
                "<b>Inside the cage behind a breakable door</b>",
                false,
            ),
            (
                0x87,
                2,
                "<b>Inside the cage behind a breakable door</b>",
                true,
            ),
            (
                0x87,
                3,
                "<b>Inside the cage behind a breakable door</b>",
                true,
            ),
            (
                0x87,
                4,
                "<b>Inside the cage behind a breakable door</b>",
                true,
            ),
            (
                0x87,
                5,
                "<b>Inside the cage behind a breakable door</b>",
                true,
            ),
        ],
        cages: &[
            (0x69, 6, "Near the entrance grate switch", false),
            (0x68, 1, "Behind a pillar in the second area", false),
            (0x69, 7, "Under a wooden platform", false),
            (0x68, 0, "On a wooden structure", false),
            (0x68, 2, "Behind a breakable door", false),
            (0x68, 3, "In Clark's room", false),
        ],
        events: &[(0x4a, 7, "Manipulated Clark defeated", false)],
        best_time: None,
    },
    Level {
        slug: "the_iron_mountains",
        name: "The Iron Mountains",
        yellow_lums: &[
            (0x82, 2, "At the entrance", false),
            (0x82, 3, "At the entrance", false),
            (0x82, 4, "At the entrance", false),
            (0x82, 6, "At the entrance", false),
            (0x82, 7, "At the entrance", false),
            (0x81, 0, "At the entrance", false),
            (0x81, 1, "In the laser room", false),
            (0x81, 2, "In the laser room", false),
            (0x81, 3, "In the laser room", false),
            (0x81, 4, "In the laser room", false),
            (0x81, 5, "In the laser room", false),
            (0x81, 6, "In the laser room", false),
            (0x82, 5, "Above a wooden platform", false),
            (0x83, 4, "Inside the cage under a wooden platform", false),
            (0x83, 5, "Inside the cage under a wooden platform", false),
            (0x83, 6, "Inside the cage under a wooden platform", false),
            (0x83, 7, "Inside the cage in the river area", false),
            (0x82, 0, "Inside the cage in the river area", false),
            (0x82, 1, "Inside the cage in the river area", false),
            (0x80, 0, "Inside the cage near a Gorilla Pirate", false),
            (0x80, 1, "Inside the cage near a Gorilla Pirate", false),
            (0x80, 2, "Inside the cage near a Gorilla Pirate", false),
            (0x80, 3, "Inside the cage near a Gorilla Pirate", false),
            (0x80, 4, "Inside the cage near a Gorilla Pirate", false),
            (0x7f, 1, "While riding a Walking Shell", false),
            (0x7f, 2, "<b>While riding a Walking Shell</b>", false),
            (0x7f, 3, "<b>While riding a Walking Shell</b>", true),
            (0x7f, 4, "<b>While riding a Walking Shell</b>", true),
            (0x7f, 5, "<b>While riding a Walking Shell</b>", true),
            (0x7f, 6, "<b>While riding a Walking Shell</b>", true),
            (0x7f, 7, "<b>While riding a Walking Shell</b>", false),
            (0x7e, 0, "<b>While riding a Walking Shell</b>", true),
            (0x7e, 1, "<b>While riding a Walking Shell</b>", true),
            (0x7e, 2, "<b>While riding a Walking Shell</b>", true),
            (0x7e, 3, "<b>While riding a Walking Shell</b>", true),
            (0x80, 5, "Inside a menhir", false),
            (0x80, 6, "Inside a menhir", false),
            (0x80, 7, "Inside a menhir", false),
            (0x7f, 0, "Inside a menhir", false),
            (0x81, 7, "On a floating crate", false),
            (0x7d, 1, "<b>Using a plum</b>", false),
            (0x7d, 2, "<b>Using a plum</b>", true),
            (0x7d, 3, "<b>Using a plum</b>", true),
            (0x7d, 4, "<b>Using a plum</b>", true),
            (0x7d, 5, "<b>Using a plum</b>", true),
            (0x7e, 4, "<b>Above a pipe</b>", false),
            (0x7e, 5, "<b>Above a pipe</b>", true),
            (0x7e, 6, "<b>Above a pipe</b>", true),
            (0x7e, 7, "<b>Above a pipe</b>", true),
            (0x7d, 0, "<b>Above a pipe</b>", true),
        ],
        cages: &[
            (0x68, 4, "Under a wooden platform", false),
            (0x68, 5, "In the river area", false),
            (0x68, 6, "Near a Gorilla Pirate", false),
        ],
        events: &[(0x5c, 3, "Access unlocked", false)],
        best_time: None,
    },
    Level {
        slug: "the_prison_ship",
        name: "The Prison Ship",
        yellow_lums: &[
            (0x2f, 1, "While sliding down the slope", false),
            (0x31, 6, "While sliding down the slope", false),
            (0x2f, 0, "While sliding down the slope", false),
            (0x2f, 4, "While sliding down the slope", false),
            (0x2f, 2, "While sliding down the slope", false),
            (0x2e, 0, "While sliding down the slope", false),
            (0x2f, 3, "While sliding down the slope", false),
            (0x2e, 2, "While sliding down the slope", false),
            (0x2f, 5, "While sliding down the slope", false),
            (0x2f, 6, "While sliding down the slope", false),
            (0x30, 7, "While sliding down the slope", false),
            (0x2f, 7, "While sliding down the slope", false),
            (0x31, 7, "While sliding down the slope", false),
            (0x30, 0, "While sliding down the slope", false),
            (0x30, 6, "While sliding down the slope", false),
            (0x30, 1, "While sliding down the slope", false),
            (0x30, 5, "While sliding down the slope", false),
            (0x30, 3, "While sliding down the slope", false),
            (0x30, 4, "While sliding down the slope", false),
            (0x2e, 1, "While sliding down the slope", false),
            (0x30, 2, "While sliding down the slope", false),
            (0x34, 5, "While sliding down the slope", false),
            (0x34, 4, "While sliding down the slope", false),
            (0x32, 7, "While sliding down the slope", false),
            (0x32, 6, "While sliding down the slope", false),
            (0x31, 0, "While sliding down the slope", false),
            (0x32, 3, "While sliding down the slope", false),
            (0x35, 3, "While sliding down the slope", false),
            (0x36, 4, "While sliding down the slope", false),
            (0x36, 6, "While sliding down the slope", false),
            (0x36, 5, "While sliding down the slope", false),
            (0x35, 0, "While sliding down the slope", false),
            (0x35, 1, "While sliding down the slope", false),
            (0x34, 2, "While sliding down the slope", false),
            (0x36, 3, "While sliding down the slope", false),
            (0x34, 3, "While sliding down the slope", false),
            (0x36, 7, "While sliding down the slope", false),
            (0x35, 2, "While sliding down the slope", false),
            (0x34, 0, "While sliding down the slope", false),
            (0x34, 1, "While sliding down the slope", false),
            (0x34, 7, "While sliding down the slope", false),
            (0x33, 6, "While sliding down the slope", false),
            (0x33, 4, "While sliding down the slope", false),
            (0x35, 7, "While sliding down the slope", false),
            (0x33, 0, "While sliding down the slope", false),
            (0x33, 1, "While sliding down the slope", false),
            (0x33, 2, "While sliding down the slope", false),
            (0x33, 5, "While sliding down the slope", false),
            (0x33, 7, "While sliding down the slope", false),
            (0x35, 6, "While sliding down the slope", false),
            (0x33, 3, "While sliding down the slope", false),
            (0x35, 5, "While sliding down the slope", false),
            (0x35, 4, "While sliding down the slope", false),
            (0x34, 6, "While sliding down the slope", false),
            (0x32, 0, "While sliding down the slope", false),
            (0x32, 2, "While sliding down the slope", false),
            (0x32, 1, "While sliding down the slope", false),
            (0x31, 1, "<b>While sliding down the slope</b>", false),
            (0x31, 2, "<b>While sliding down the slope</b>", true),
            (0x31, 3, "<b>While sliding down the slope</b>", true),
            (0x31, 4, "<b>While sliding down the slope</b>", true),
            (0x31, 5, "<b>While sliding down the slope</b>", true),
            (0x32, 4, "While sliding down the slope", false),
            (0x32, 5, "While sliding down the slope", false),
            (0x2d, 2, "On a metal platform", false),
            (0x2d, 4, "<b>Under a metal platform</b>", false),
            (0x2d, 5, "<b>Under a metal platform</b>", true),
            (0x2d, 6, "<b>Under a metal platform</b>", true),
            (0x2d, 7, "<b>Under a metal platform</b>", true),
            (0x2c, 0, "<b>Under a metal platform</b>", true),
            (0x2d, 3, "On a metal slope", false),
            (0x2e, 3, "While riding a Flying Shell", false),
            (0x2e, 4, "While riding a Flying Shell", false),
            (0x2e, 5, "While riding a Flying Shell", false),
            (0x2e, 6, "While riding a Flying Shell", false),
            (0x2e, 7, "While riding a Flying Shell", false),
            (0x2d, 0, "While riding a Flying Shell", false),
            (0x2d, 1, "While riding a Flying Shell", false),
            (0x2c, 1, "While riding a Flying Shell", false),
            (0x38, 4, "While riding a Flying Shell", false),
            (0x38, 5, "While riding a Flying Shell", false),
            (0x38, 6, "While riding a Flying Shell", false),
            (0x38, 7, "While riding a Flying Shell", false),
            (0x37, 0, "While riding a Flying Shell", false),
            (0x37, 1, "While riding a Flying Shell", false),
            (0x37, 2, "While riding a Flying Shell", false),
            (0x37, 3, "While riding a Flying Shell", false),
            (0x37, 4, "While riding a Flying Shell", false),
            (0x37, 5, "While riding a Flying Shell", false),
            (0x37, 6, "<b>While riding a Flying Shell</b>", false),
            (0x37, 7, "<b>While riding a Flying Shell</b>", true),
            (0x36, 0, "<b>While riding a Flying Shell</b>", true),
            (0x36, 1, "<b>While riding a Flying Shell</b>", true),
            (0x36, 2, "<b>While riding a Flying Shell</b>", true),
        ],
        cages: &[],
        events: &[],
        best_time: None,
    },
];

// Resource order of the template.
const CURRENT_LEVELS: &[(&str, i64)] = &[
    ("The Woods of Light", 3),
    ("The Fairy Glade", 10),
    ("The Marshes of Awakening", 25),
    ("The Cave of Bad Dreams", 135),
    ("The Bayou", 15),
    ("The Walk of Life", 20),
    ("The Sanctuary of Water and Ice", 160),
    ("The Menhir Hills", 55),
    ("The Canopy", 210),
    ("Whale Bay", 45),
    ("The Sanctuary of Stone and Fire", 195),
    ("The Echoing Caves", 130),
    ("The Precipice", 80),
    ("The Top of the World", 40),
    ("The Sanctuary of Rock and Lava", 95),
    ("The Walk of Power", 115),
    ("Beneath the Sanctuary of Rock and Lava", 105),
    ("Tomb of the Ancients", 118),
    ("The Iron Mountains", 12),
    ("The Prison Ship", 140),
    ("The Crow's Nest", 145),
];

/// The sum of the checksummed bytes, the first ones as signed values, modulo 2^32.
fn checksum(slot: &[u8]) -> u32 {
    slot[CHECKSUM_START..CHECKSUM_END]
        .iter()
        .enumerate()
        .fold(0u32, |sum, (index, byte)| {
            let value = if index < SIGNED_BYTES {
                i32::from(*byte as i8) as u32
            } else {
                u32::from(*byte)
            };
            sum.wrapping_add(value)
        })
}

fn stored_checksum(slot: &[u8], offset: usize) -> u32 {
    u32::from_be_bytes(slot[offset..offset + 4].try_into().unwrap())
}

fn bit_set(bytes: &[u8], offset: usize, bit: u8) -> bool {
    bytes[offset] >> bit & 1 != 0
}

fn popcount(bytes: &[u8], start: usize, length: usize) -> i64 {
    bytes[start..start + length]
        .iter()
        .map(|byte| i64::from(byte.count_ones()))
        .sum()
}

/// The template counts the lum bits of the slot and a thousandth lum for the secret one.
fn yellow_lum_count(bytes: &[u8], base: usize) -> i64 {
    let count = popcount(
        bytes,
        base + YELLOW_LUM_FIRST_RANGE.0,
        YELLOW_LUM_FIRST_RANGE.1,
    ) + popcount(
        bytes,
        base + YELLOW_LUM_SECOND_RANGE.0,
        YELLOW_LUM_SECOND_RANGE.1,
    );
    let secret = bit_set(bytes, base + SECRET_YELLOW_LUM.0, SECRET_YELLOW_LUM.1);
    if count == 999 && secret { 1000 } else { count }
}

fn scalar(offset: usize, storage: Storage) -> Scalar {
    Scalar {
        offset,
        storage,
        mask: None,
    }
}

fn byte_store(offset: usize, value: impl Fn(&[u8]) -> i64 + Send + Sync + 'static) -> Store {
    Store {
        when: None,
        destination: scalar(offset, Storage::U8),
        value: ReadValue::new(move |bytes| Ok(value(bytes))),
    }
}

/// The count and zero-padded digits the game keeps of the collected yellow lums, in both header copies.
fn yellow_lum_digit_stores(base: usize) -> Vec<Store> {
    let mut stores = Vec::new();
    for copy in [0, HEADER_COPY_SHIFT] {
        for digit in 0..YELLOW_LUM_DIGIT_COUNT {
            stores.push(byte_store(
                base + YELLOW_LUM_DIGITS + copy + digit,
                move |bytes| {
                    let text = format!(
                        "{:0width$}",
                        yellow_lum_count(bytes, base),
                        width = YELLOW_LUM_DIGIT_COUNT
                    );
                    i64::from(text.as_bytes()[digit])
                },
            ));
        }
    }
    stores
}

/// The cage count and the health that depends on it, written whenever a cage flag changes.
fn cage_stores(base: usize) -> Vec<Store> {
    let count = move |bytes: &[u8]| popcount(bytes, base + CAGE_FIRST_BYTE, CAGE_BYTES);
    vec![
        byte_store(base + CAGE_COUNT, count),
        byte_store(base + CURRENT_HEALTH, move |bytes| {
            count(bytes) + BASE_HEALTH
        }),
        byte_store(base + MAX_HEALTH, move |bytes| count(bytes) + BASE_HEALTH),
    ]
}

/// A flag copies its value to the hidden flags directly after it in the template list.
fn linked_flag_stores(base: usize, flags: &[Flag], index: usize) -> Vec<Store> {
    let (source_offset, source_bit, ..) = flags[index];
    flags[index + 1..]
        .iter()
        .take(LINKED_HIDDEN_FLAGS)
        .take_while(|flag| flag.3)
        .map(|(offset, bit, ..)| Store {
            when: None,
            destination: Scalar {
                offset: base + offset,
                storage: Storage::U8,
                mask: Some(1 << bit),
            },
            value: ReadValue::new(move |bytes| {
                Ok(i64::from(bit_set(bytes, base + source_offset, source_bit)))
            }),
        })
        .collect()
}

struct Slot {
    slot: OccupiedSlot,
}

impl Slot {
    fn flags(
        &self,
        prefix: &str,
        title: &str,
        flags: &[Flag],
        on_edit: impl Fn(usize) -> Vec<Store>,
    ) -> Vec<FieldDefinition> {
        let visible = flags.iter().enumerate().filter(|(_, flag)| !flag.3);
        visible
            .enumerate()
            .map(|(position, (index, (offset, bit, label, _)))| {
                let mut field = self.slot.bit_field(
                    &format!("{prefix}_{}", position + 1),
                    &format!("{title} {}: {label}", position + 1),
                    (*offset, *bit),
                );
                field.behavior.on_edit = on_edit(index);
                field
            })
            .collect()
    }

    fn general_fields(&self) -> Vec<FieldDefinition> {
        let base = self.slot.base;
        let mut level = self
            .slot
            .choice("current_level", "Current level", LEVEL, CURRENT_LEVELS);
        level.behavior.read = Some(ReadValue::new(move |bytes| {
            Ok(match i64::from(bytes[base + LEVEL]) {
                0 => DEFAULT_LEVEL,
                stored => stored,
            })
        }));
        level.behavior.on_edit = vec![byte_store(base + LEVEL + HEADER_COPY_SHIFT, move |bytes| {
            i64::from(bytes[base + LEVEL])
        })];
        let mut fields = vec![
            level,
            self.slot
                .byte("health", "Health", CURRENT_HEALTH, 255)
                .min(1),
            self.slot
                .field("max_health", "Maximum health", (MAX_HEALTH, Storage::U8))
                .editable(false),
            self.slot
                .field("cages_collected", "Cages", (CAGE_COUNT, Storage::U8))
                .editable(false),
            self.slot
                .field("power_fists", "Power fists", (POWER_FISTS, Storage::U8))
                .mask(POWER_FISTS_MASK)
                .min(0)
                .max(3),
        ];
        fields.extend(
            self.flags("level_reached", "Level reached", LEVELS_REACHED, |_| {
                Vec::new()
            }),
        );
        fields.extend(self.flags("mask", "Mask of Polokus", MASKS, |_| Vec::new()));
        fields.extend(self.flags("silver_lum", "Silver Lum", SILVER_LUMS, |_| Vec::new()));
        fields
    }

    fn level_fields(&self, level: &Level, digits: &[Store]) -> Vec<FieldDefinition> {
        let base = self.slot.base;
        let slug = level.slug;
        let name = level.name;
        let mut fields = self.flags(
            &format!("{slug}.yellow_lum"),
            &format!("{name}: Yellow Lum"),
            level.yellow_lums,
            |index| {
                let mut stores = linked_flag_stores(base, level.yellow_lums, index);
                stores.extend(digits.iter().cloned());
                stores
            },
        );
        fields.extend(self.flags(
            &format!("{slug}.cage"),
            &format!("{name}: Cage"),
            level.cages,
            |_| cage_stores(base),
        ));
        fields.extend(self.flags(
            &format!("{slug}.event"),
            &format!("{name}: Event"),
            level.events,
            |_| Vec::new(),
        ));
        if let Some(offset) = level.best_time {
            fields.push(self.best_time(slug, name, offset));
        }
        fields
    }

    /// The stored word is in hundredths of a second and 12 stands for no time. A requested 12 reads back as no time, so the reparse check rejects it.
    fn best_time(&self, slug: &str, name: &str, offset: usize) -> FieldDefinition {
        let base = self.slot.base;
        let mut field = self
            .slot
            .field(
                &format!("{slug}.best_time"),
                &format!("{name}: best time in hundredths of a second (59:59.99 when unset)"),
                (offset, Storage::U32Be),
            )
            .min(0)
            .max(UNSET_TIME);
        field.behavior.read = Some(ReadValue::new(move |bytes| {
            let stored = scalar(base + offset, Storage::U32Be).read(bytes)?;
            Ok(if stored == UNSET_TIME_STORED {
                UNSET_TIME
            } else {
                stored
            })
        }));
        field.behavior.on_edit = vec![Store {
            when: None,
            destination: scalar(base + offset, Storage::U32Be),
            value: ReadValue::new(move |bytes| {
                Ok(match scalar(base + offset, Storage::U32Be).read(bytes)? {
                    UNSET_TIME => UNSET_TIME_STORED,
                    time => time,
                })
            }),
        }];
        field
    }

    fn option_fields(&self) -> Vec<FieldDefinition> {
        vec![
            self.slot
                .choice("resolution", "Resolution", 0x8, &[("Low", 0), ("High", 1)]),
            self.slot.choice(
                "sharpness",
                "Sharpness",
                0x9,
                &[("Maximum", 0), ("Standard", 1)],
            ),
            self.slot
                .field("screen_position_x", "Screen position X", (0xc, Storage::I8))
                .min(-24)
                .max(24),
            self.slot
                .field("screen_position_y", "Screen position Y", (0xd, Storage::I8))
                .min(-12)
                .max(12),
            self.slot
                .choice("sound", "Sound", 0x5, &[("Mono", 0), ("Stereo", 255)]),
            self.slot.byte("music", "Music", 0x6, 127),
            self.slot.byte("sound_effects", "Sound effects", 0x7, 127),
            self.slot.choice(
                "language",
                "Language",
                0x4,
                &[
                    ("English", 0),
                    ("French", 1),
                    ("Spanish", 2),
                    ("Italian", 3),
                    ("German", 4),
                ],
            ),
        ]
    }

    fn fields(&self) -> Vec<FieldDefinition> {
        let digits = yellow_lum_digit_stores(self.slot.base);
        let mut fields = self.general_fields();
        for level in LEVELS {
            fields.extend(self.level_fields(level, &digits));
        }
        fields.extend(self.option_fields());
        fields
    }

    fn checksum_checks(&self) -> Vec<Check> {
        let base = self.slot.base;
        CHECKSUM_OFFSETS
            .iter()
            .map(|offset| {
                let offset = *offset;
                Check {
                    when: Some(self.slot.when_occupied()),
                    assert: Condition::new(move |bytes| {
                        let slot = &bytes[base..base + SLOT_SIZE];
                        Ok(checksum(slot) == stored_checksum(slot, offset))
                    }),
                    code: "save_checksum_mismatch".into(),
                    message: format!(
                        "The Rayman 2 slot {} checksum is invalid.",
                        self.slot.number
                    ),
                    section_id: None,
                    warning: None,
                }
            })
            .collect()
    }

    fn health_check(&self) -> Check {
        let base = self.slot.base;
        Check {
            when: Some(self.slot.when_occupied()),
            ..capacity_check(
                format!(
                    "Rayman 2 slot {} health exceeds its maximum.",
                    self.slot.number
                ),
                vec![(
                    scalar(base + CURRENT_HEALTH, Storage::U8),
                    scalar(base + MAX_HEALTH, Storage::U8),
                )],
            )
        }
    }

    fn checksum_stores(&self) -> Vec<Store> {
        let base = self.slot.base;
        CHECKSUM_OFFSETS
            .iter()
            .map(|offset| Store {
                when: Some(self.slot.when_occupied()),
                destination: scalar(base + offset, Storage::U32Be),
                value: ReadValue::new(move |bytes| {
                    Ok(i64::from(checksum(&bytes[base..base + SLOT_SIZE])))
                }),
            })
            .collect()
    }
}

fn game(region: &(&str, &str, &str)) -> GameDefinition {
    let (id, name, serial) = region;
    let slots: Vec<Slot> = (0..SLOTS)
        .map(|index| Slot {
            slot: OccupiedSlot {
                base: index * SLOT_SIZE,
                number: index + 1,
                size: SLOT_SIZE,
            },
        })
        .collect();
    GameDefinition {
        fields: slots.iter().flat_map(Slot::fields).collect(),
        description: "Edits the general progress, level flags, best times, and options of each occupied slot in a Controller Pak or a three-slot raw image, and repairs both slot checksums. Slots are the notes of the game in note table order; empty slots show no fields. Requires a game-made template.".into(),
        runtime: runtime::Runtime {
 verifies_checksums: true,
            checks: slots.iter().flat_map(Slot::checksum_checks).collect(),
            edit_checks: slots.iter().map(Slot::health_check).collect(),
            after_edit: slots.iter().flat_map(Slot::checksum_stores).collect(),
            controller_pak: Some((*serial).into()),
            controller_pak_slots: Some(runtime::PakSlots {
                note_size: SLOT_SIZE,
                skip_other_sizes: false,
            }),
            save_format: Some(SAVE_FORMAT.into()),
            ..Default::default()
        },
        ..GameDefinition::new(
            format!("rayman-2-the-great-escape-controller-pak-{id}"),
            format!("Rayman 2: The Great Escape (Controller Pak, {name})"),
            "nintendo-64".into(),
            SAVE_SIZE,
        )
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    // The region note serial identifies the game, so a pak is recognized unselected.
    build(REGIONS.iter().map(game).collect(), BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::save::schema::controller_pak::{ControllerPakNote, test_support::pak};

    const SERIAL: &str = "NY2E";
    const WOODS: &str = "slot_1.the_woods_of_light";
    const LIFE_TIME: usize = 0x57;

    fn independent_checksum(slot: &[u8]) -> u32 {
        let signed: i64 = slot[4..0x20]
            .iter()
            .map(|byte| i64::from(*byte as i8))
            .sum();
        let unsigned: i64 = slot[0x20..0xe0].iter().map(|byte| i64::from(*byte)).sum();
        (signed + unsigned) as u32
    }

    fn repair(slot: &mut [u8]) {
        let sum = independent_checksum(slot).to_be_bytes();
        slot[0..4].copy_from_slice(&sum);
        slot[0xe0..0xe4].copy_from_slice(&sum);
    }

    /// An occupied slot with no lums, cages, or times, a stale mirror byte, and a valid checksum.
    fn slot(seed: u8) -> Vec<u8> {
        let mut slot: Vec<u8> = (0..SLOT_SIZE)
            .map(|index| (index as u8).wrapping_mul(7).wrapping_add(seed))
            .collect();
        slot[0x2c..0x45].fill(0);
        slot[0x77..0xdb].fill(0);
        slot[0x68..0x73].fill(0);
        slot[0x5c] = 0;
        slot[LIFE_TIME..LIFE_TIME + 4].copy_from_slice(&12u32.to_be_bytes());
        slot[LEVEL] = 0;
        slot[CURRENT_HEALTH] = 5;
        slot[MAX_HEALTH] = 40;
        slot[POWER_FISTS] = 0xf9;
        repair(&mut slot);
        slot
    }

    fn raw(slots: &[Vec<u8>]) -> Vec<u8> {
        let mut bytes = slots.concat();
        bytes.resize(SAVE_SIZE, 0);
        bytes
    }

    /// A pak whose notes for the game are one page each, in the given pages, plus one unrelated note.
    fn pak_with(slots: &[Vec<u8>], pages: &[usize]) -> Vec<u8> {
        let mut notes: Vec<(&str, Vec<usize>)> = vec![("OTHR", vec![60, 61])];
        notes.extend(pages.iter().map(|page| (SERIAL, vec![*page])));
        let borrowed: Vec<(&str, &[usize])> = notes
            .iter()
            .map(|(serial, pages)| (*serial, pages.as_slice()))
            .collect();
        let empty = pak(&borrowed);
        let found = ControllerPakNote::find_all(&empty, SERIAL).unwrap();
        ControllerPakNote::write_all(&found, &empty, &slots.concat()).unwrap()
    }

    fn handler() -> SchemaSaveHandler {
        schemas().remove(1)
    }

    fn input(bytes: Vec<u8>) -> SaveDetectionInput {
        SaveDetectionInput {
            bytes,
            selected_game: Some("rayman-2-the-great-escape-controller-pak-usa".into()),
            rom_sha1: None,
        }
    }

    fn edit(field: &str, value: SaveValue) -> SaveEdit {
        SaveEdit {
            field: field.into(),
            value,
        }
    }

    fn apply(bytes: &[u8], edits: &[SaveEdit]) -> Result<Option<Vec<u8>>> {
        let handler = handler();
        let game = handler.definitions().remove(0).identity;
        Ok(handler
            .apply(&input(bytes.to_vec()), &game, edits, false)?
            .bytes)
    }

    fn fields(bytes: &[u8]) -> Result<Vec<SaveField>> {
        let handler = handler();
        let game = handler.definitions().remove(0).identity;
        Ok(handler.parse(&input(bytes.to_vec()), &game)?.fields)
    }

    fn value(bytes: &[u8], field: &str) -> SaveValue {
        fields(bytes)
            .unwrap()
            .into_iter()
            .find(|candidate| candidate.id == field)
            .unwrap_or_else(|| panic!("{field} is missing"))
            .value
    }

    fn error_code(result: Result<Option<Vec<u8>>>) -> String {
        match result {
            Err(RomWeaverError::ValidationCode(error)) => error.code().to_owned(),
            other => panic!("expected a validation code error, got {other:?}"),
        }
    }

    /// The slots of a pak's game notes, read back through their pages.
    fn slots_of(pak: &[u8]) -> Vec<Vec<u8>> {
        ControllerPakNote::find_all(pak, SERIAL)
            .unwrap()
            .iter()
            .map(|note| note.read(pak))
            .collect()
    }

    fn changed_offsets(before: &[u8], after: &[u8]) -> Vec<usize> {
        (0..before.len())
            .filter(|offset| before[*offset] != after[*offset])
            .collect()
    }

    #[test]
    fn checksum_matches_a_hand_computed_value() {
        // 28 signed bytes of 0x80 sum to -3584 and the remaining 192 bytes of 1 add 192: -3392 = 0xfffff2c0.
        let mut slot = vec![0u8; SLOT_SIZE];
        slot[4..0x20].fill(0x80);
        slot[0x20..0xe0].fill(1);
        assert_eq!(checksum(&slot), 0xffff_f2c0);
    }

    #[test]
    fn two_region_profiles_use_their_note_serials() {
        let ids: Vec<_> = schemas()
            .iter()
            .map(|handler| handler.definitions().remove(0).identity.id)
            .collect();
        assert_eq!(
            ids,
            [
                "rayman-2-the-great-escape-controller-pak-europe",
                "rayman-2-the-great-escape-controller-pak-usa",
            ]
        );
        let slots = [slot(1)];
        for (index, serial) in ["NY2P", "NY2E"].into_iter().enumerate() {
            let empty = pak(&[(serial, &[5])]);
            let found = ControllerPakNote::find_all(&empty, serial).unwrap();
            let pak = ControllerPakNote::write_all(&found, &empty, &slots.concat()).unwrap();
            let handler = schemas().remove(index);
            let game = handler.definitions().remove(0).identity;
            let input = SaveDetectionInput {
                selected_game: Some(game.id.clone()),
                ..input(pak)
            };
            assert!(handler.parse(&input, &game).is_ok(), "{serial}");
        }
    }

    #[test]
    fn pak_notes_load_as_slots_like_a_raw_image() {
        let slots = [slot(1), slot(2)];
        let pak = pak_with(&slots, &[9, 20]);
        assert_eq!(slots_of(&pak), slots);
        let from_pak = fields(&pak).unwrap();
        assert_eq!(from_pak, fields(&raw(&slots)).unwrap());
        let ids: Vec<_> = from_pak.iter().map(|field| field.id.as_str()).collect();
        assert!(ids.contains(&"slot_1.current_level") && ids.contains(&"slot_2.current_level"));
        assert!(!ids.iter().any(|id| id.starts_with("slot_3.")));
        // A stored level of zero reads as the first level.
        assert_eq!(
            value(&pak, "slot_1.current_level"),
            SaveValue::Enum("The Woods of Light".into())
        );
        assert_eq!(value(&pak, "slot_1.power_fists"), SaveValue::U32(0));
        assert_eq!(value(&pak, "slot_1.max_health"), SaveValue::U32(40));
        assert_eq!(
            fields(&pak_with(&slots[..1], &[9])).unwrap().len() * 2,
            from_pak.len()
        );
    }

    #[test]
    fn yellow_lum_edits_update_the_digits_in_both_copies_and_repair_checksums() {
        let slots = [slot(1), slot(2)];
        let pak = pak_with(&slots, &[9, 20]);
        let edited = apply(
            &pak,
            &[
                edit(&format!("{WOODS}.yellow_lum_1"), SaveValue::Bool(true)),
                edit(&format!("{WOODS}.yellow_lum_3"), SaveValue::Bool(true)),
            ],
        )
        .unwrap()
        .unwrap();
        let mut expected = slots[0].clone();
        expected[0x2c] |= 0x40 | 0x20;
        expected[0xf..0x13].copy_from_slice(b"0002");
        expected[0xef..0xf3].copy_from_slice(b"0002");
        repair(&mut expected);
        assert_eq!(slots_of(&edited), [expected, slots[1].clone()]);
        assert_eq!(
            value(&edited, &format!("{WOODS}.yellow_lum_1")),
            SaveValue::Bool(true)
        );
        let changed = changed_offsets(&pak, &edited);
        assert!(changed.iter().all(|offset| offset / 0x100 == 9));
        assert!(!changed.is_empty());
    }

    #[test]
    fn a_visible_lum_flag_copies_its_value_to_the_hidden_flags_after_it() {
        let (level, index) = LEVELS
            .iter()
            .find_map(|level| {
                let index = (0..level.yellow_lums.len() - 1)
                    .find(|index| !level.yellow_lums[*index].3 && level.yellow_lums[index + 1].3)?;
                Some((level, index))
            })
            .expect("a level has linked hidden lums");
        let position = level.yellow_lums[..=index]
            .iter()
            .filter(|flag| !flag.3)
            .count();
        let linked: Vec<_> = level.yellow_lums[index + 1..]
            .iter()
            .take_while(|flag| flag.3)
            .take(4)
            .collect();
        let note = slot(1);
        let id = format!("slot_1.{}.yellow_lum_{position}", level.slug);
        let edited = apply(
            &raw(std::slice::from_ref(&note)),
            &[edit(&id, SaveValue::Bool(true))],
        )
        .unwrap()
        .unwrap();
        for (offset, bit, ..) in &linked {
            assert_eq!(edited[*offset] >> bit & 1, 1, "{offset:#x}.{bit}");
        }
        let (source, bit, ..) = level.yellow_lums[index];
        assert_eq!(edited[source] >> bit & 1, 1);
        assert!(linked.len() <= 4);
    }

    #[test]
    fn cage_edits_update_the_count_and_health() {
        let note = slot(1);
        let edited = apply(
            &raw(std::slice::from_ref(&note)),
            &[edit(&format!("{WOODS}.cage_1"), SaveValue::Bool(true))],
        )
        .unwrap()
        .unwrap();
        let mut expected = note;
        expected[0x72] |= 0x80;
        expected[CAGE_COUNT] = 1;
        expected[CURRENT_HEALTH] = 31;
        expected[MAX_HEALTH] = 31;
        repair(&mut expected);
        assert_eq!(edited[..SLOT_SIZE], expected[..]);
        assert_eq!(value(&edited, "slot_1.cages_collected"), SaveValue::U32(1));
    }

    #[test]
    fn the_current_level_is_mirrored_and_other_options_are_not() {
        let note = slot(1);
        let edited = apply(
            &raw(std::slice::from_ref(&note)),
            &[
                edit(
                    "slot_1.current_level",
                    SaveValue::Enum("The Fairy Glade".into()),
                ),
                edit("slot_1.screen_position_x", SaveValue::I32(-24)),
                edit("slot_1.power_fists", SaveValue::U32(3)),
            ],
        )
        .unwrap()
        .unwrap();
        let mut expected = note;
        expected[LEVEL] = 10;
        expected[LEVEL + 0xe0] = 10;
        expected[0xc] = 0xe8;
        expected[POWER_FISTS] |= 0x06;
        repair(&mut expected);
        assert_eq!(edited[..SLOT_SIZE], expected[..]);
    }

    #[test]
    fn best_times_store_the_unset_marker_and_avoid_it_for_real_times() {
        let note = slot(1);
        let id = "slot_1.the_walk_of_life.best_time";
        assert_eq!(
            value(&raw(std::slice::from_ref(&note)), id),
            SaveValue::U32(359_999)
        );
        for (time, stored) in [(5, 5), (359_999, 12)] {
            let edited = apply(
                &raw(std::slice::from_ref(&note)),
                &[edit(id, SaveValue::U32(time))],
            )
            .unwrap();
            let bytes = edited.unwrap_or_else(|| raw(std::slice::from_ref(&note)));
            assert_eq!(
                bytes[LIFE_TIME..LIFE_TIME + 4],
                u32::to_be_bytes(stored),
                "{time}"
            );
        }
        for rejected in [12, 360_000] {
            assert!(
                apply(
                    &raw(std::slice::from_ref(&note)),
                    &[edit(id, SaveValue::U32(rejected))]
                )
                .is_err()
            );
        }
    }

    #[test]
    fn a_no_edit_write_is_byte_identical() {
        let pak = pak_with(&[slot(1), slot(2)], &[9, 20]);
        assert_eq!(apply(&pak, &[]).unwrap(), None);
        let current = value(&pak, "slot_1.health");
        assert_eq!(
            apply(&pak, &[edit("slot_1.health", current)]).unwrap(),
            None
        );
    }

    #[test]
    fn empty_slots_have_no_fields_and_reject_edits() {
        let bytes = raw(&[slot(1)]);
        assert!(apply(&bytes, &[edit("slot_2.health", SaveValue::U32(5))]).is_err());
        assert!(apply(&bytes, &[edit("slot_3.music", SaveValue::U32(5))]).is_err());
    }

    #[test]
    fn wrong_sizes_notes_and_checksums_are_rejected() {
        let bytes = raw(&[slot(1), slot(2)]);
        for length in [0, SAVE_SIZE - 1, SAVE_SIZE + 1, 0x8001] {
            let mut resized = vec![0u8; length];
            let copied = length.min(bytes.len());
            resized[..copied].copy_from_slice(&bytes[..copied]);
            assert_eq!(
                error_code(apply(&resized, &[])),
                "save_wrong_size",
                "{length}"
            );
        }
        for (slot_index, offset) in [(0, 0), (0, 0xe3), (0, 0x4), (1, 0xdf), (1, 0x80)] {
            let mut damaged = bytes.clone();
            damaged[slot_index * SLOT_SIZE + offset] ^= 1;
            assert_eq!(
                error_code(apply(&damaged, &[])),
                "save_checksum_mismatch",
                "raw {slot_index}+{offset:#x}"
            );
            let damaged_pak = pak_with(
                &[
                    damaged[..SLOT_SIZE].to_vec(),
                    damaged[SLOT_SIZE..2 * SLOT_SIZE].to_vec(),
                ],
                &[9, 20],
            );
            assert_eq!(
                error_code(apply(&damaged_pak, &[])),
                "save_checksum_mismatch",
                "pak {slot_index}+{offset:#x}"
            );
        }
        let too_many = pak_with(&[slot(1), slot(2), slot(3), slot(4)], &[9, 10, 11, 12]);
        assert_eq!(error_code(apply(&too_many, &[])), "save_note_ambiguous");
        let mut two_pages = pak(&[(SERIAL, &[9, 10])]);
        let found = ControllerPakNote::find_all(&two_pages, SERIAL).unwrap();
        two_pages =
            ControllerPakNote::write_all(&found, &two_pages, &[slot(1), slot(2)].concat()).unwrap();
        assert_eq!(error_code(apply(&two_pages, &[])), "save_wrong_size");
        assert_eq!(
            error_code(apply(&pak(&[("OTHR", &[9])]), &[])),
            "save_note_missing"
        );
    }

    #[test]
    fn health_above_the_maximum_is_rejected() {
        let bytes = raw(&[slot(1)]);
        assert!(apply(&bytes, &[edit("slot_1.health", SaveValue::U32(41))]).is_err());
        assert!(apply(&bytes, &[edit("slot_1.health", SaveValue::U32(0))]).is_err());
        assert!(apply(&bytes, &[edit("slot_1.max_health", SaveValue::U32(41))]).is_err());
    }
}
