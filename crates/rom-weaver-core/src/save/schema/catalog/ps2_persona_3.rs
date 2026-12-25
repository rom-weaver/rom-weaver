use super::persona_records::{copy_level_to_summary, guard, number};
use super::*;

// Fields MUST follow this MIT-licensed source (LICENSE-GAME-TOOLS-COLLECTION).
// https://github.com/RyudoSynbios/game-tools-collection/tree/40a7dbc6b3b34c05e06141f5312acacc8efbf434/src/lib/templates/shin-megami-tensei-persona-3/saveEditor
// The edited file is one slot's file, named like its save directory. The container layer
// extracts the first one on the card.
// The Japan and Korea releases store shorter names, which moves every later field.
// FES saves insert 12 bytes before the party records.
// Names, personas, skills, equipment, social links, and the date are not exposed.

/// Offsets of one release's save file.
#[derive(Clone, Copy)]
struct Layout {
    id: &'static str,
    title: &'static str,
    releases: &'static str,
    size: usize,
    summary_checksum: usize,
    /// Bytes removed before every field from offset 0x64 on.
    name_shift: usize,
    /// Bytes inserted before the party records.
    party_shift: usize,
}

const LAYOUTS: [Layout; 4] = [
    Layout {
        id: "persona-3-ps2-europe-usa",
        title: "Persona 3",
        releases: "Europe/USA",
        size: 0x8d4a,
        summary_checksum: 0x36,
        name_shift: 0,
        party_shift: 0,
    },
    Layout {
        id: "persona-3-ps2-japan-korea",
        title: "Persona 3",
        releases: "Japan/Korea",
        size: 0x8d22,
        summary_checksum: 0x22,
        name_shift: 0x28,
        party_shift: 0,
    },
    Layout {
        id: "persona-3-fes-ps2-europe-usa",
        title: "Persona 3 FES",
        releases: "Europe/USA",
        size: 0x8d56,
        summary_checksum: 0x36,
        name_shift: 0,
        party_shift: 0x0c,
    },
    Layout {
        id: "persona-3-fes-ps2-japan-korea",
        title: "Persona 3 FES",
        releases: "Japan/Korea",
        size: 0x8d2e,
        summary_checksum: 0x22,
        name_shift: 0x28,
        party_shift: 0x0c,
    },
];
/// Party member records, in save order. Fuuka (index 4) does not fight.
const MEMBERS: [(&str, &str, usize); 8] = [
    ("yukari", "Yukari", 0),
    ("aigis", "Aigis", 1),
    ("mitsuru", "Mitsuru", 2),
    ("junpei", "Junpei", 3),
    ("akihiko", "Akihiko", 5),
    ("ken", "Ken", 6),
    ("shinjiro", "Shinjiro", 7),
    ("koromaru", "Koromaru", 8),
];
const MEMBER_STRIDE: usize = 0x3c4;
const PARTY_HP: usize = 0x63b9;
const PERSONA_LEVEL: usize = 0x64ad;
const LEVEL: usize = 0x72;

fn character(prefix: &str, name: &str, offsets: [usize; 4]) -> [FieldDefinition; 4] {
    let [level, experience, hp, sp] = offsets;
    [
        number(
            &format!("{prefix}level"),
            &format!("{name}level"),
            level,
            Storage::U8,
            99,
        )
        .min(1),
        number(
            &format!("{prefix}experience"),
            &format!("{name}experience"),
            experience,
            Storage::U32Le,
            9_999_999,
        ),
        number(
            &format!("{prefix}hp"),
            &format!("{name}HP"),
            hp,
            Storage::U16Le,
            999,
        ),
        number(
            &format!("{prefix}sp"),
            &format!("{name}SP"),
            sp,
            Storage::U16Le,
            999,
        ),
    ]
}

fn definition(layout: Layout) -> GameDefinition {
    let body = |offset: usize| offset - layout.name_shift;
    let mut game = GameDefinition::new(
        layout.id.into(),
        format!("{} (PlayStation 2, {})", layout.title, layout.releases),
        "playstation-2".into(),
        layout.size,
    )
    .variant_of(layout.title, layout.releases.into());
    game.description = "Edits yen, social stats, levels, experience, HP, and SP in one slot file of a PlayStation 2 save (memory card, .psu, or .psv). Requires a game-made save.".into();
    game.fields = vec![number(
        "yen",
        "Yen",
        body(0x5d60),
        Storage::U32Le,
        9_999_999,
    )];
    for (id, label, offset) in [
        ("academics", "Academics points", 0xa8),
        ("charm", "Charm points", 0xaa),
        ("courage", "Courage points", 0xac),
    ] {
        game.fields
            .push(number(id, label, body(offset), Storage::U16Le, 999));
    }
    game.fields.extend(character(
        "",
        "Protagonist ",
        [LEVEL, 0xb0, 0x74, 0x76].map(body),
    ));
    for (id, name, index) in MEMBERS {
        let shift = index * MEMBER_STRIDE + layout.party_shift;
        let offsets = [PERSONA_LEVEL, PERSONA_LEVEL + 4, PARTY_HP, PARTY_HP + 2];
        game.fields.extend(character(
            &format!("{id}."),
            &format!("{name}: "),
            offsets.map(|offset| body(offset + shift)),
        ));
    }
    copy_level_to_summary(&mut game, body(LEVEL));
    guard(&mut game, layout.summary_checksum);
    game
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(
        LAYOUTS.into_iter().map(definition).collect(),
        BTreeMap::new(),
        false,
    )
}
