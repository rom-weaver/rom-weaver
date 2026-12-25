use super::persona_records::{copy_level_to_summary, guard, number};
use super::*;

// Record tags and RAM addresses of the USA release give these file offsets.
// https://github.com/Raikaru/Izanagi/blob/049379852c3a907620a32a30885af4ca30ef40dc/include/p4pc/lockstep_save_sections.inc
// https://github.com/Raikaru/Izanagi/blob/049379852c3a907620a32a30885af4ca30ef40dc/mods/p4pc.practice/main.luau
// The edited file is one slot's file, named like its save directory `BASLUS-21782SaveN`.
// A party member's level and experience belong to the member's persona.
// Names, personas, skills, items, social links, and the date are not exposed.
const SAVE_SIZE: usize = 0x29c68;
const SUMMARY_CHECKSUM: usize = 0x36;
const YEN: usize = 0x41a6;
const SOCIAL: usize = 0x9c;
const LEVEL: usize = 0x72;
const EXPERIENCE: usize = 0xa8;
const HP: usize = 0x74;
const MEMBER_HP: usize = 0x295a3 + 8;
const PERSONA_LEVEL: usize = 0x29601 + 4;
const MEMBER_STRIDE: usize = 0xae;
/// Party member records, in save order. Rise (index 3) does not fight.
const MEMBERS: [(&str, &str, usize); 6] = [
    ("yosuke", "Yosuke", 0),
    ("chie", "Chie", 1),
    ("yukiko", "Yukiko", 2),
    ("kanji", "Kanji", 4),
    ("naoto", "Naoto", 5),
    ("teddie", "Teddie", 6),
];
const SOCIAL_STATS: [(&str, &str); 5] = [
    ("courage", "Courage points"),
    ("knowledge", "Knowledge points"),
    ("diligence", "Diligence points"),
    ("understanding", "Understanding points"),
    ("expression", "Expression points"),
];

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

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut game = GameDefinition::new(
        "persona-4-ps2".into(),
        "Persona 4 (PlayStation 2, USA)".into(),
        "playstation-2".into(),
        SAVE_SIZE,
    );
    game.description = "Edits yen, social stats, levels, experience, HP, and SP in one slot file of a USA PlayStation 2 save (memory card, .psu, or .psv). Requires a game-made save.".into();
    game.fields = vec![number("yen", "Yen", YEN, Storage::U32Le, 9_999_999)];
    for (index, (id, label)) in SOCIAL_STATS.into_iter().enumerate() {
        game.fields
            .push(number(id, label, SOCIAL + index * 2, Storage::U16Le, 999));
    }
    game.fields.extend(character(
        "",
        "Protagonist ",
        [LEVEL, EXPERIENCE, HP, HP + 2],
    ));
    for (id, name, index) in MEMBERS {
        let offsets = [PERSONA_LEVEL, PERSONA_LEVEL + 4, MEMBER_HP, MEMBER_HP + 2];
        game.fields.extend(character(
            &format!("{id}."),
            &format!("{name}: "),
            offsets.map(|offset| offset + index * MEMBER_STRIDE),
        ));
    }
    copy_level_to_summary(&mut game, LEVEL);
    guard(&mut game, SUMMARY_CHECKSUM);
    build(vec![game], BTreeMap::new(), false)
}
