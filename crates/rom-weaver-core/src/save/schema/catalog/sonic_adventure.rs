//! Sonic Adventure DX (GameCube `.gci`, Europe, USA, and Japan) and Sonic Adventure (Dreamcast).
//!
//! Both games store the same 0x4a0-byte record.
//! DX holds one, big endian, followed by 0xd0 bytes of its own.
//! Dreamcast holds three, little endian, in `SONICADV_INT` or Japan’s `SONICADV_SYS`.
//! Japanese directory name and Shift-JIS description: [Apollo 00001683.VMI and .VMS](https://github.com/bucanero/apollo-saves/blob/bccf696aad844fda7b9012c0b778fd3632852e2a/DC/HDR-0001/00001683.zip).
//!
//! Record layout and CRC: [Robert Hart's format notes](https://rnhart.net/articles/sa-savefile.htm).
//! DX layout and CRC range: [mcrecover `sa_defs.h`](https://github.com/GerbilSoft/mcrecover/blob/6d87d5fc626d62dfa80bf4f5319a7c581348db32/src/libsaveedit/SonicAdventure/sa_defs.h).
//! Stage indexes and the lives limit: [SASave](https://github.com/sonicretro/sa_tools/blob/38d0c72d205d189d7978da57d7fbb005b4b363a3/SA1Tools/SASave/MainForm.cs).

use super::super::crc16_mcrf4xx;
use super::gamecube_card;
use super::*;
use crate::save::container::{VMS_CRC_OFFSET, vms_crc};
use rules::{Check, Condition, ReadValue, Scalar, Store};

const DX_ID: &str = "sonic-adventure-dx";
const DC_ID: &str = "sonic-adventure";

const RECORD: usize = 0x4a0;
const DX_RECORD: usize = 0x570;
const DX_SLOT: usize = gamecube_card::HEADER_SIZE + 0x1440;

const DC_SIZE: usize = 0x1400;
const DC_SLOTS: [usize; 3] = [0x480, 0x920, 0xdc0];
const DC_DESCRIPTION: &[u8] = b"SONIC ADVENTURE / Main Save File";
const DC_DESCRIPTION_JP: &[u8] =
    b"\x83\x5c\x83\x6a\x83\x62\x83\x4e\x83\x41\x83\x68\x83\x78\x83\x93\
    \x83\x60\x83\x83\x81\x5b\x81\x5e\x83\x81\x83\x43\x83\x93\x20\x20";
const DC_DESCRIPTION_OFFSET: usize = 0x10;

const LIVES: usize = 0x252;
const PLAY_TIME: usize = 0x4;
const SCORES: usize = 0x8;
const TIMES: usize = 0x88;
const RINGS: usize = 0x104;
const BLACK_MARKET_RINGS: usize = 0x4dc;
const METAL_SCORES: usize = 0x4e0;
const METAL_TIMES: usize = 0x508;
const METAL_RINGS: usize = 0x526;

const MAX_LIVES: i64 = 127;
const MAX_SCORE: i64 = i32::MAX as i64;
const MAX_RINGS: i64 = 999;
const MAX_BLACK_MARKET_RINGS: i64 = 9_999_999;

static DX_SPEC: gamecube_card::Spec = gamecube_card::Spec {
    id: DX_ID,
    title: "Sonic Adventure DX",
    description: "Edits lives, Action Stage records, Metal Sonic records, and Black Market rings in a GameCube .gci main save and repairs its checksum. Emblems are not changed. Europe, USA, and Japan; the Chao Garden save is not supported.",
    prefixes: &[b"GXSE8P\xff", b"GXSP8P\xff", b"GXSJ8P\xff"],
    size: gamecube_card::file_size(1),
    extra: Some(|bytes| bytes[0x8..].starts_with(b"SONICADVENTURE_DX_PLAYRECORD_")),
};

struct Named {
    id: &'static str,
    name: &'static str,
}

const fn named(id: &'static str, name: &'static str) -> Named {
    Named { id, name }
}

const EMERALD_COAST: Named = named("emerald_coast", "Emerald Coast");
const WINDY_VALLEY: Named = named("windy_valley", "Windy Valley");
const TWINKLE_PARK: Named = named("twinkle_park", "Twinkle Park");
const SPEED_HIGHWAY: Named = named("speed_highway", "Speed Highway");
const RED_MOUNTAIN: Named = named("red_mountain", "Red Mountain");
const SKY_DECK: Named = named("sky_deck", "Sky Deck");
const LOST_WORLD: Named = named("lost_world", "Lost World");
const ICE_CAP: Named = named("ice_cap", "Ice Cap");
const CASINOPOLIS: Named = named("casinopolis", "Casinopolis");
const FINAL_EGG: Named = named("final_egg", "Final Egg");
const HOT_SHELTER: Named = named("hot_shelter", "Hot Shelter");

/// Stages in the order the record indexes them.
const SONIC_STAGES: &[Named] = &[
    EMERALD_COAST,
    WINDY_VALLEY,
    TWINKLE_PARK,
    SPEED_HIGHWAY,
    RED_MOUNTAIN,
    SKY_DECK,
    LOST_WORLD,
    ICE_CAP,
    CASINOPOLIS,
    FINAL_EGG,
];

struct Character {
    who: Named,
    stages: &'static [Named],
    /// False for Big, whose records hold weights instead of times.
    timed: bool,
}

/// Characters in the order of their lives and of their blocks in each record array.
const CHARACTERS: &[Character] = &[
    Character {
        who: named("sonic", "Sonic"),
        stages: SONIC_STAGES,
        timed: true,
    },
    Character {
        who: named("tails", "Tails"),
        stages: &[WINDY_VALLEY, SPEED_HIGHWAY, SKY_DECK, ICE_CAP, CASINOPOLIS],
        timed: true,
    },
    Character {
        who: named("knuckles", "Knuckles"),
        stages: &[
            SPEED_HIGHWAY,
            RED_MOUNTAIN,
            SKY_DECK,
            LOST_WORLD,
            CASINOPOLIS,
        ],
        timed: true,
    },
    Character {
        who: named("amy", "Amy"),
        stages: &[TWINKLE_PARK, FINAL_EGG, HOT_SHELTER],
        timed: true,
    },
    Character {
        who: named("gamma", "Gamma"),
        stages: &[
            EMERALD_COAST,
            WINDY_VALLEY,
            RED_MOUNTAIN,
            FINAL_EGG,
            HOT_SHELTER,
        ],
        timed: true,
    },
    Character {
        who: named("big", "Big"),
        stages: &[EMERALD_COAST, TWINKLE_PARK, ICE_CAP, HOT_SHELTER],
        timed: false,
    },
];

/// One record in the file: its start, name, and byte order.
struct Record {
    id_prefix: String,
    label_prefix: String,
    base: usize,
    half: Storage,
    word: Storage,
}

/// The three arrays that hold one character's records for one stage.
struct StageRecord {
    score: usize,
    rings: usize,
    time: Option<usize>,
}

impl Record {
    fn field(&self, id: &str, label: &str, offset: usize, storage: Storage) -> FieldDefinition {
        catalog_field(
            &format!("{}{id}", self.id_prefix),
            &format!("{}{label}", self.label_prefix),
            self.base + offset,
            storage,
        )
    }

    fn stage_fields(&self, who: &Named, stage: &Named, at: &StageRecord) -> Vec<FieldDefinition> {
        let id = format!("{}.{}", who.id, stage.id);
        let label = format!("{} {}", who.name, stage.name);
        let mut fields = vec![
            self.field(
                &format!("{id}_score"),
                &format!("{label} best score"),
                at.score,
                self.word,
            )
            .max(MAX_SCORE),
            self.field(
                &format!("{id}_rings"),
                &format!("{label} most rings"),
                at.rings,
                self.half,
            )
            .max(MAX_RINGS),
        ];
        let Some(time) = at.time else {
            return fields;
        };
        let parts = [
            ("minutes", "minutes", 99),
            ("seconds", "seconds", 59),
            ("frames", "frames (1/60 s)", 59),
        ];
        for (index, (part, part_label, max)) in parts.into_iter().enumerate() {
            fields.push(
                self.field(
                    &format!("{id}_{part}"),
                    &format!("{label} best time, {part_label}"),
                    time + index,
                    Storage::U8,
                )
                .max(max),
            );
        }
        fields
    }

    /// Lives and Action Stage records, shared by both games.
    fn shared_fields(&self) -> Vec<FieldDefinition> {
        let mut fields = Vec::new();
        let mut index = 0;
        let lives = CHARACTERS
            .iter()
            .map(|character| (character.who.id, character.who.name))
            .chain([("super_sonic", "Super Sonic")]);
        for (offset, (id, name)) in (LIVES..).zip(lives) {
            fields.push(
                self.field(
                    &format!("{id}.lives"),
                    &format!("{name} lives"),
                    offset,
                    Storage::U8,
                )
                .max(MAX_LIVES),
            );
        }
        for character in CHARACTERS {
            for stage in character.stages {
                let at = StageRecord {
                    score: SCORES + index * 4,
                    rings: RINGS + index * 2,
                    time: character.timed.then_some(TIMES + index * 3),
                };
                fields.extend(self.stage_fields(&character.who, stage, &at));
                index += 1;
            }
        }
        fields
    }

    /// DX only: Metal Sonic's records and the Black Market rings.
    fn dx_fields(&self) -> Vec<FieldDefinition> {
        let metal = named("metal_sonic", "Metal Sonic");
        let mut fields = vec![
            self.field(
                "chao.black_market_rings",
                "Black Market rings",
                BLACK_MARKET_RINGS,
                self.word,
            )
            .max(MAX_BLACK_MARKET_RINGS),
        ];
        for (index, stage) in SONIC_STAGES.iter().enumerate() {
            let at = StageRecord {
                score: METAL_SCORES + index * 4,
                rings: METAL_RINGS + index * 2,
                time: Some(METAL_TIMES + index * 3),
            };
            fields.extend(self.stage_fields(&metal, stage, &at));
        }
        fields
    }
}

fn dx_game() -> GameDefinition {
    let record = Record {
        id_prefix: String::new(),
        label_prefix: String::new(),
        base: DX_SLOT,
        half: Storage::U16Be,
        word: Storage::U32Be,
    };
    let mut fields = record.shared_fields();
    fields.extend(record.dx_fields());
    let mut game = gamecube_card::definition(&DX_SPEC, fields);
    gamecube_card::integrity(
        &mut game,
        &gamecube_card::Region {
            code: "sonic_adventure_dx_checksum",
            message: "the Sonic Adventure DX checksum is invalid",
            stored: &[(DX_SLOT, Storage::U32Be)],
        },
        |_| true,
        |bytes| {
            vec![u32::from(!crc16_mcrf4xx(
                &bytes[DX_SLOT + 4..DX_SLOT + DX_RECORD],
            ))]
        },
    );
    game
}

fn dc_slot_valid(bytes: &[u8], base: usize) -> bool {
    u32::from(!crc16_mcrf4xx(&bytes[base + 4..base + RECORD])) == layout::read_u32(bytes, base)
}

/// A never-saved slot has a valid checksum and no play time.
fn dc_slot_used(bytes: &[u8], base: usize) -> bool {
    dc_slot_valid(bytes, base) && layout::read_u32(bytes, base + PLAY_TIME) != 0
}

fn dc_signature(bytes: &[u8]) -> bool {
    bytes.len() == DC_SIZE
        && [DC_DESCRIPTION, DC_DESCRIPTION_JP]
            .iter()
            .any(|description| bytes[DC_DESCRIPTION_OFFSET..].starts_with(description))
}

fn dc_fields() -> Vec<FieldDefinition> {
    let mut fields = Vec::new();
    for (index, base) in DC_SLOTS.into_iter().enumerate() {
        let number = index + 1;
        let record = Record {
            id_prefix: format!("slot_{number}."),
            label_prefix: format!("Slot {number} "),
            base,
            half: Storage::U16Le,
            word: Storage::U32Le,
        };
        let used = Condition::new(move |bytes| Ok(dc_slot_used(bytes, base)));
        let behavior = field::FieldBehavior {
            present_when: Some(used.clone()),
            editable_when: Some(used),
            ..Default::default()
        };
        fields.extend(
            record
                .shared_fields()
                .into_iter()
                .map(|field| field.behavior(behavior.clone())),
        );
    }
    fields
}

/// A slot damaged before the edit keeps its bytes, so it never starts to look valid.
fn dc_checksum_stores() -> Vec<Store> {
    let mut stores: Vec<Store> = DC_SLOTS
        .into_iter()
        .map(|base| Store {
            when: None,
            destination: Scalar {
                offset: base,
                storage: Storage::U32Le,
                mask: None,
            },
            value: ReadValue::with_original(move |original, bytes| {
                Ok(i64::from(if dc_slot_valid(original, base) {
                    u32::from(!crc16_mcrf4xx(&bytes[base + 4..base + RECORD]))
                } else {
                    layout::read_u32(bytes, base)
                }))
            }),
        })
        .collect();
    stores.push(Store {
        when: None,
        destination: Scalar {
            offset: VMS_CRC_OFFSET,
            storage: Storage::U16Le,
            mask: None,
        },
        value: ReadValue::new(|bytes| Ok(i64::from(vms_crc(&bytes[..DC_SIZE])))),
    });
    stores
}

fn dc_game() -> GameDefinition {
    let check = Check {
        when: None,
        assert: Condition::new(|bytes| {
            Ok(dc_signature(bytes) && DC_SLOTS.iter().any(|&base| dc_slot_valid(bytes, base)))
        }),
        code: "sonic_adventure_checksum".into(),
        message: "the file is not a Sonic Adventure save with a slot whose checksum is valid"
            .into(),
        section_id: None,
        warning: None,
    };
    let mut runtime = recognized_runtime(check);
    runtime.verifies_checksums = true;
    runtime.after_edit = dc_checksum_stores();
    GameDefinition {
        fields: dc_fields(),
        description: "Edits each used slot's lives and Action Stage records from a VMU image or .dci and repairs the slot and file checksums. Emblems are not changed.".into(),
        runtime,
        ..GameDefinition::new(
            DC_ID.into(),
            "Sonic Adventure".into(),
            "dreamcast".into(),
            DC_SIZE,
        )
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    build(vec![dx_game(), dc_game()], BTreeMap::new(), false)
}

#[cfg(test)]
mod tests {
    use super::gamecube_card::testing::{fixture, put, recognized};
    use super::*;

    const DX: usize = 0;
    const DC: usize = 1;

    /// An independent CRC-16/IBM-SDLC, table free and MSB first on reflected bytes.
    fn reference_crc(bytes: &[u8]) -> u16 {
        let mut crc = 0xffff_u16;
        for &byte in bytes {
            crc ^= u16::from(byte.reverse_bits()) << 8;
            for _ in 0..8 {
                crc = if crc & 0x8000 != 0 {
                    (crc << 1) ^ 0x1021
                } else {
                    crc << 1
                };
            }
        }
        !crc.reverse_bits()
    }

    fn fix_dx(bytes: &mut [u8]) {
        let crc = reference_crc(&bytes[0x1484..0x19f0]);
        put(bytes, 0x1480, 4, u32::from(crc));
    }

    fn fix_dc_slot(bytes: &mut [u8], base: usize) {
        let crc = u32::from(reference_crc(&bytes[base + 4..base + 0x4a0]));
        bytes[base..base + 4].copy_from_slice(&crc.to_le_bytes());
    }

    fn fix_vms(bytes: &mut [u8]) {
        bytes[0x46..0x48].fill(0);
        let crc = crc16_ccitt(0, bytes.iter().copied());
        bytes[0x46..0x48].copy_from_slice(&crc.to_le_bytes());
    }

    fn dx_save() -> Vec<u8> {
        let mut bytes = fixture(b"GXSE8P\xff", gamecube_card::file_size(1));
        bytes[0x8..0x8 + 29].copy_from_slice(b"SONICADVENTURE_DX_PLAYRECORD_");
        fix_dx(&mut bytes);
        bytes
    }

    /// Slots 1 and 3 are used; slot 2 was never saved.
    fn dc_save() -> Vec<u8> {
        let mut bytes: Vec<u8> = (0..0x1400).map(|index| (index * 7 + 3) as u8).collect();
        bytes[0x10..0x30].copy_from_slice(b"SONIC ADVENTURE / Main Save File");
        bytes[0x920 + 4..0x920 + 8].fill(0);
        for base in [0x480, 0x920, 0xdc0] {
            fix_dc_slot(&mut bytes, base);
        }
        fix_vms(&mut bytes);
        bytes
    }

    fn run(game: usize, bytes: &[u8], edits: &[(&str, u32)]) -> Result<Vec<u8>> {
        let (_, identity) = test_handler(schemas, game);
        let input = SaveDetectionInput {
            bytes: bytes.to_vec(),
            selected_game: Some(identity.id),
            rom_sha1: None,
        };
        let edits: Vec<_> = edits
            .iter()
            .map(|&(field, value)| (field, SaveValue::U32(value)))
            .collect();
        test_run(schemas, game, &input, &edits)
    }

    /// `(id, offset inside the record, width, maximum)`, typed from the sources.
    const SHARED: &[(&str, usize, usize, u32)] = &[
        ("sonic.lives", 0x252, 1, 127),
        ("big.lives", 0x257, 1, 127),
        ("super_sonic.lives", 0x258, 1, 127),
        ("sonic.emerald_coast_score", 0x8, 4, 0x7fff_ffff),
        ("sonic.casinopolis_score", 0x8 + 8 * 4, 4, 1),
        ("sonic.final_egg_rings", 0x104 + 9 * 2, 2, 999),
        ("sonic.emerald_coast_minutes", 0x88, 1, 99),
        ("tails.windy_valley_seconds", 0x88 + 10 * 3 + 1, 1, 59),
        ("knuckles.speed_highway_score", 0x8 + 15 * 4, 4, 5),
        ("amy.hot_shelter_rings", 0x104 + 22 * 2, 2, 7),
        ("gamma.hot_shelter_frames", 0x88 + 27 * 3 + 2, 1, 59),
        ("big.emerald_coast_score", 0x8 + 28 * 4, 4, 9),
        ("big.hot_shelter_rings", 0x104 + 31 * 2, 2, 8),
    ];

    const DX_ONLY: &[(&str, usize, usize, u32)] = &[
        ("chao.black_market_rings", 0x4dc, 4, 9_999_999),
        ("metal_sonic.emerald_coast_score", 0x4e0, 4, 12),
        ("metal_sonic.final_egg_rings", 0x526 + 9 * 2, 2, 999),
        ("metal_sonic.final_egg_frames", 0x508 + 9 * 3 + 2, 1, 59),
    ];

    fn check_field(game: usize, id: &str, expected: &mut [u8], at: (usize, usize, u32)) {
        let (offset, width, value) = at;
        let le = value.to_le_bytes();
        let be = value.to_be_bytes();
        let stored = if game == DC {
            &le[..width]
        } else {
            &be[4 - width..]
        };
        expected[offset..offset + width].copy_from_slice(stored);
        assert!(
            run(game, expected, &[(id, value)]).unwrap() == expected,
            "{id} no-op after the write"
        );
    }

    #[test]
    fn dx_fields_write_their_literal_offsets_and_repair_the_checksum() {
        let save = dx_save();
        for &(id, offset, width, value) in SHARED.iter().chain(DX_ONLY) {
            let mut expected = save.clone();
            put(&mut expected, 0x1480 + offset, width, value);
            fix_dx(&mut expected);
            let output = run(DX, &save, &[(id, value)]).unwrap();
            assert_eq!(output, expected, "{id}");
            check_field(DX, id, &mut expected, (0x1480 + offset, width, value));
        }
    }

    #[test]
    fn values_past_each_limit_are_refused() {
        let save = dx_save();
        for (id, value) in [
            ("sonic.lives", 128),
            ("sonic.emerald_coast_rings", 1000),
            ("sonic.emerald_coast_minutes", 100),
            ("sonic.emerald_coast_seconds", 60),
            ("sonic.emerald_coast_frames", 60),
            ("chao.black_market_rings", 10_000_000),
        ] {
            assert_eq!(
                test_error_code(run(DX, &save, &[(id, value)])),
                "save_value_range",
                "{id}"
            );
        }
    }

    #[test]
    fn japanese_sonic_save_preserves_the_header_and_repairs_both_checksums() {
        let mut save = dc_save();
        save[0x10..0x30].copy_from_slice(&[
            0x83, 0x5c, 0x83, 0x6a, 0x83, 0x62, 0x83, 0x4e, 0x83, 0x41, 0x83, 0x68, 0x83, 0x78,
            0x83, 0x93, 0x83, 0x60, 0x83, 0x83, 0x81, 0x5b, 0x81, 0x5e, 0x83, 0x81, 0x83, 0x43,
            0x83, 0x93, 0x20, 0x20,
        ]);
        fix_vms(&mut save);
        assert!(recognized(schemas, DC_ID, &save));
        let output = run(DC, &save, &[("slot_1.sonic.lives", 5)]).unwrap();
        save[0x480 + 0x252] = 5;
        fix_dc_slot(&mut save, 0x480);
        fix_vms(&mut save);
        assert_eq!(output, save);
    }

    #[test]
    fn dc_fields_write_their_slot_and_repair_both_checksums() {
        let save = dc_save();
        for (slot, base) in [(1, 0x480), (3, 0xdc0)] {
            for &(id, offset, width, value) in SHARED {
                let id = format!("slot_{slot}.{id}");
                let mut expected = save.clone();
                expected[base + offset..base + offset + width]
                    .copy_from_slice(&value.to_le_bytes()[..width]);
                fix_dc_slot(&mut expected, base);
                fix_vms(&mut expected);
                let output = run(DC, &save, &[(&id, value)]).unwrap();
                assert_eq!(output, expected, "{id}");
                check_field(DC, &id, &mut expected, (base + offset, width, value));
            }
        }
        assert_eq!(run(DC, &save, &[]).unwrap(), save);
    }

    #[test]
    fn dc_never_saved_and_damaged_slots_are_not_editable_and_stay_as_they_were() {
        let mut save = dc_save();
        assert!(run(DC, &save, &[("slot_2.sonic.lives", 5)]).is_err());
        save[0xdc0 + 0x300] ^= 0xff;
        fix_vms(&mut save);
        assert!(run(DC, &save, &[("slot_3.sonic.lives", 5)]).is_err());
        let output = run(DC, &save, &[("slot_1.sonic.lives", 5)]).unwrap();
        assert_eq!(output[0x920..], save[0x920..]);
    }

    #[test]
    fn a_file_without_a_valid_checksum_signature_or_name_is_refused() {
        let mut no_slot = dc_save();
        for base in [0x480, 0x920, 0xdc0] {
            no_slot[base + 0x100] ^= 1;
        }
        let mut no_signature = dc_save();
        no_signature[0x10] ^= 1;
        let mut bad_dx = dx_save();
        bad_dx[0x1484] ^= 1;
        let mut chao = dx_save();
        chao[0x8] = b'X';
        for (game, id, bytes) in [
            (DC, DC_ID, no_slot),
            (DC, DC_ID, no_signature),
            (DX, DX_ID, bad_dx),
            (DX, DX_ID, chao),
        ] {
            assert!(!recognized(schemas, id, &bytes));
            assert!(run(game, &bytes, &[]).is_err());
        }
        for byte in [0x00, 0xff, 0xa5] {
            for (id, size) in [(DC_ID, 0x1400), (DX_ID, gamecube_card::file_size(1))] {
                assert!(
                    !recognized(schemas, id, &vec![byte; size]),
                    "{id} {byte:#x}"
                );
            }
        }
        assert!(recognized(schemas, DC_ID, &dc_save()));
        assert!(recognized(schemas, DX_ID, &dx_save()));
    }
}
