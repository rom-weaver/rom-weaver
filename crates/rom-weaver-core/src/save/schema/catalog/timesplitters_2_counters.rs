//! The TimeSplitters 2 profile counters shared by the GameCube and PlayStation 2 saves.
//!
//! <https://github.com/RyudoSynbios/game-tools-collection/tree/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/templates/timesplitters-2/saveEditor>

/// Field id, label, and offset from the start of a profile.
pub(super) const COUNTERS: &[(&str, &str, usize)] = &[
    ("total_games", "Total games", 0x18f4),
    ("total_kills", "Total kills", 0x1904),
    ("total_losses", "Total losses", 0x1908),
    (
        "most_kills_without_dying",
        "Most kills without dying",
        0x190c,
    ),
    ("longest_killing_spree", "Longest killing spree", 0x1910),
    ("total_bullets_fired", "Total bullets fired", 0x1914),
    ("heads_knocked_off_1", "Heads knocked off (1)", 0x192c),
    ("heads_knocked_off_2", "Heads knocked off (2)", 0x1930),
    ("limbs_detached", "Limbs detached", 0x1934),
    ("glass_smashed", "Glass smashed", 0x1938),
    ("melons_burst", "Melons burst", 0x193c),
];
