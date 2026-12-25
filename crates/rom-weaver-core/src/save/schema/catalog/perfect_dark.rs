use super::*;

// The EEPROM and the Controller Pak note hold the same chain of files. Each file has a 16-byte
// header with checksums, then a body. The agent file packs its values bit by bit.
// Facts from the MIT-licensed decompilation:
// https://github.com/n64decomp/perfect_dark/blob/169ed48bdcbfb3b568b028bd5bebb27680073514/src/game/pak.c
// https://github.com/n64decomp/perfect_dark/blob/169ed48bdcbfb3b568b028bd5bebb27680073514/src/game/gamefile.c
// https://github.com/n64decomp/perfect_dark/blob/169ed48bdcbfb3b568b028bd5bebb27680073514/src/game/crc.c
const EEPROM_SIZE: usize = 0x800;
const NOTE_SIZE: usize = 0x1c00;
const SLOTS: usize = 4;
const HEADER_SIZE: usize = 0x10;
const BODY_SIZE: usize = 160;
const FILE_SIZE: usize = HEADER_SIZE + BODY_SIZE;
/// Agent files follow the largest save in the logical image, so an absent slot reads as zeros.
const SLOT_BASE: usize = 0x2000;
const BODY_CHECKSUM: usize = 4;
const TYPE_TERMINATOR: u32 = 0x004;
const TYPE_AGENT: u32 = 0x080;
const OCCUPIED_AND_COMPLETE: u8 = 0x06;

const NAME_LENGTH: u8 = 10;
const NAME_CODEC: &str = "perfect-dark-name";
/// The characters of the game's keyboard.
const NAME_CHARACTERS: &str = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz ?!.";
/// The bit of the body where the best times start.
const TIMES_BIT: usize = 240;
const TIME_BITS: usize = 12;
/// The game shows this value as `==:==`.
const MAX_SECONDS: i64 = 0xfff;

const STAGES: [(&str, &str); 21] = [
    ("defection", "Defection"),
    ("investigation", "Investigation"),
    ("extraction", "Extraction"),
    ("carrington_villa", "Carrington Villa"),
    ("chicago", "Chicago"),
    ("g5_building", "G5 Building"),
    ("infiltration", "Infiltration"),
    ("rescue", "Rescue"),
    ("escape", "Escape"),
    ("air_base", "Air Base"),
    ("air_force_one", "Air Force One"),
    ("crash_site", "Crash Site"),
    ("pelagic_ii", "Pelagic II"),
    ("deep_sea", "Deep Sea"),
    ("carrington_institute", "Carrington Institute"),
    ("attack_ship", "Attack Ship"),
    ("skedar_ruins", "Skedar Ruins"),
    ("mr_blondes_revenge", "Mr. Blonde's Revenge"),
    ("maian_sos", "Maian SOS"),
    ("war", "WAR!"),
    ("the_duel", "The Duel"),
];
const DIFFICULTIES: [(&str, &str); 3] = [
    ("agent", "Agent"),
    ("secret_agent", "Secret Agent"),
    ("perfect_agent", "Perfect Agent"),
];

/// `(product code, profile suffix, region)` of the releases that keep a Controller Pak note.
const PAK_RELEASES: [(&str, &str, &str); 3] = [
    ("NPDE", "usa", "USA"),
    ("NPDP", "europe", "Europe"),
    ("NPDJ", "japan", "Japan"),
];

/// One step of the game's seeded generator.
fn rotate(seed: u64) -> u64 {
    let rotated = (((seed << 63) >> 31) | ((seed << 31) >> 32)) ^ ((seed << 44) >> 32);
    ((rotated >> 20) & 0xfff) ^ rotated
}

/// The game's checksum pair over `data`, packed as the header stores it.
fn checksum(data: &[u8]) -> u32 {
    let mut seed: u64 = 0x8f80_9f47_3108_b3c1;
    let mut salt = 0u32;
    let mut mix = |byte: u8, step: u32| {
        seed = rotate(seed.wrapping_add(u64::from(byte) << (salt & 0x0f)));
        salt += step;
        seed as u32
    };
    let forward = data.iter().fold(0, |sum, &byte| sum ^ mix(byte, 7));
    let backward = data.iter().rev().fold(0, |sum, &byte| sum ^ mix(byte, 3));
    (forward << 16) | (backward & 0xffff)
}

fn read_word(bytes: &[u8], offset: usize) -> u32 {
    u32::from_be_bytes([
        bytes[offset],
        bytes[offset + 1],
        bytes[offset + 2],
        bytes[offset + 3],
    ])
}

fn body_is_valid(bytes: &[u8], file: usize) -> bool {
    let body = &bytes[file + HEADER_SIZE..file + FILE_SIZE];
    read_word(bytes, file + BODY_CHECKSUM) == checksum(body)
}

fn is_occupied_agent(bytes: &[u8], file: usize) -> bool {
    let info = read_word(bytes, file + 8);
    info >> 23 == TYPE_AGENT
        && ((info >> 12) & 0x7ff) as usize == BODY_SIZE
        && bytes[file + 15] & OCCUPIED_AND_COMPLETE == OCCUPIED_AND_COMPLETE
}

/// The offset of the `index`th agent file with a valid body, in chain order.
fn agent_file(bytes: &[u8], index: usize) -> Option<usize> {
    let mut offset = 0;
    let mut found = 0;
    while offset + FILE_SIZE <= bytes.len() {
        let header = &bytes[offset..offset + HEADER_SIZE];
        if read_word(header, 0) != checksum(&header[8..]) {
            offset += HEADER_SIZE;
            continue;
        }
        let info = read_word(header, 8);
        let length = (info & 0xfff) as usize;
        if info >> 23 == TYPE_TERMINATOR || length == 0 {
            break;
        }
        if is_occupied_agent(bytes, offset) && body_is_valid(bytes, offset) {
            if found == index {
                return Some(offset);
            }
            found += 1;
        }
        offset += length;
    }
    None
}

const fn slot_start(slot: usize) -> usize {
    SLOT_BASE + slot * FILE_SIZE
}

fn is_present(bytes: &[u8], slot: usize) -> bool {
    is_occupied_agent(bytes, slot_start(slot))
}

fn slot_fields(slot: usize) -> Vec<FieldDefinition> {
    let body = slot_start(slot) + HEADER_SIZE;
    let number = slot + 1;
    let name = catalog_field(
        &format!("slot_{number}.profile.name"),
        &format!("Slot {number} agent name"),
        body,
        Storage::Ascii,
    );
    let mut fields = vec![name_text(name, NAME_LENGTH, NAME_LENGTH, NAME_CODEC)];
    for (difficulty, (group, difficulty_name)) in DIFFICULTIES.iter().enumerate() {
        fields.extend(STAGES.iter().enumerate().map(|(stage, (id, stage_name))| {
            let bit = TIMES_BIT + TIME_BITS * (stage * DIFFICULTIES.len() + difficulty);
            let mask = if bit.is_multiple_of(8) {
                0xfff0
            } else {
                0x0fff
            };
            catalog_field(
                &format!("slot_{number}.{group}.{id}"),
                &format!("Slot {number} {stage_name} {difficulty_name} best seconds"),
                body + bit / 8,
                Storage::U16Be,
            )
            .mask(mask)
            .max(MAX_SECONDS)
        }));
    }
    present_while(fields, move |bytes| is_present(bytes, slot))
}

fn slot_group(slot: usize) -> layout::Group {
    layout::Group {
        id: format!("slot_{}", slot + 1),
        logical_offset: slot_start(slot),
        logical_length: FILE_SIZE,
        copies: layout::Copies::Located(layout::Locator::new(move |bytes| agent_file(bytes, slot))),
        selection: layout::Selection::FirstValid,
        write: layout::WritePolicy::Selected,
        empty: Vec::new(),
        empty_if_no_signature: false,
    }
}

fn runtime(save_format: &str) -> runtime::Runtime {
    let mut runtime = recognized_runtime(rules::Check::new(
        "save_checksum",
        "the save has no Perfect Dark agent file with valid checksums",
        |bytes| is_present(bytes, 0),
    ));
    runtime.verifies_checksums = true;
    runtime.logical_size = Some(slot_start(SLOTS));
    runtime.layout = Some(layout::Layout {
        groups: (0..SLOTS).map(slot_group).collect(),
    });
    runtime.after_edit = (0..SLOTS)
        .flat_map(|slot| {
            let file = slot_start(slot);
            let body = file + HEADER_SIZE;
            [
                refuse_blank_name(
                    body..body + usize::from(NAME_LENGTH),
                    &[0, b' '],
                    "pd_blank_name",
                ),
                valid_block_checksum_store(
                    scalar(file + BODY_CHECKSUM, Storage::U32Be),
                    move |bytes| is_present(bytes, slot) && body_is_valid(bytes, file),
                    move |bytes| i64::from(checksum(&bytes[body..file + FILE_SIZE])),
                ),
            ]
        })
        .collect();
    runtime.save_format = Some(save_format.into());
    runtime
}

fn definition(id: &str, name: &str, size: usize, runtime: runtime::Runtime) -> GameDefinition {
    GameDefinition {
        description: "Edits each agent file's name and best mission times in seconds. A time of 0 \
            marks a mission as not completed. The game unlocks missions and cheats from these \
            times. Multiplayer profiles, challenges, firing range scores, and total play time stay \
            unchanged. Requires a game-made template."
            .into(),
        runtime,
        ..GameDefinition::new(id.into(), name.into(), "nintendo-64".into(), size)
    }
}

pub(in crate::save) fn schemas() -> Vec<SchemaSaveHandler> {
    let mut eeprom = definition(
        "perfect-dark",
        "Perfect Dark",
        EEPROM_SIZE,
        runtime("n64_eeprom_2k"),
    );
    eeprom.fields = (0..SLOTS).flat_map(slot_fields).collect();
    let paks = PAK_RELEASES.iter().map(|(product, suffix, region)| {
        let mut runtime = runtime("n64_controller_pak_32k");
        runtime.controller_pak = Some((*product).into());
        definition(
            &format!("perfect-dark-controller-pak-{suffix}"),
            &format!("Perfect Dark (Controller Pak, {region})"),
            NOTE_SIZE,
            runtime,
        )
    });
    let codecs = BTreeMap::from([(
        NAME_CODEC.to_owned(),
        ascii_name_codec(
            NAME_CHARACTERS,
            usize::from(NAME_LENGTH),
            0,
            true,
            "agent name",
        ),
    )]);
    let mut handlers = build(std::iter::once(eeprom).chain(paks).collect(), codecs, false);
    // Every save command builds the whole catalog, so the profiles share one field list.
    if let Some((first, rest)) = handlers.split_first_mut() {
        for handler in rest {
            handler.share_fields_of(first);
        }
    }
    handlers
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::save::schema::controller_pak::{ControllerPakNote, NoteLookup, test_support::pak};

    fn file(kind: u32, body: &[u8], length: usize, occupied: bool) -> Vec<u8> {
        let mut bytes = vec![0x2b; length];
        let info = (kind << 23) | ((body.len() as u32) << 12) | length as u32;
        bytes[8..12].copy_from_slice(&info.to_be_bytes());
        let flags: u32 = if occupied { 0x1234_5016 } else { 0x1234_5012 };
        bytes[12..16].copy_from_slice(&flags.to_be_bytes());
        bytes[HEADER_SIZE..HEADER_SIZE + body.len()].copy_from_slice(body);
        let body_sum = checksum(body);
        bytes[4..8].copy_from_slice(&body_sum.to_be_bytes());
        let header_sum = checksum(&bytes[8..16]);
        bytes[0..4].copy_from_slice(&header_sum.to_be_bytes());
        bytes
    }

    fn agent_body(seed: u8) -> Vec<u8> {
        let mut body: Vec<u8> = (0..BODY_SIZE)
            .map(|index| (index as u8).wrapping_mul(31).wrapping_add(seed))
            .collect();
        body[..10].copy_from_slice(b"Jo Dark\0\0\0");
        body
    }

    // A blank agent file, a multiplayer file, then two agent files and the terminator.
    fn chain(size: usize) -> Vec<u8> {
        let mut bytes = [
            file(TYPE_AGENT, &agent_body(1), 0xc0, false),
            file(0x020, &[7; 78], 0x60, true),
            file(TYPE_AGENT, &agent_body(2), 0xc0, true),
            file(TYPE_AGENT, &agent_body(3), 0xc0, true),
            file(TYPE_TERMINATOR, &[], 0x20, false),
        ]
        .concat();
        bytes.resize(size, 0x55);
        bytes
    }

    const FIRST: usize = 0x120;
    const SECOND: usize = 0x1e0;

    fn set(bytes: &[u8], edits: &[(&str, SaveValue)]) -> Result<Vec<u8>> {
        test_run(schemas, 0, &test_input(bytes), edits)
    }

    #[test]
    fn checksum_matches_vectors_computed_from_the_game_routine() {
        let counting: Vec<u8> = (0..160).collect();
        assert_eq!(checksum(&counting), 0xbed6_051b);
        assert_eq!(checksum(&[0; 160]), 0x3d50_8a19);
    }

    #[test]
    fn reads_two_agent_files_at_literal_bits() {
        let mut body = agent_body(2);
        // Defection: Agent 0x123, Secret Agent 0x456, Perfect Agent 0x789.
        body[30..35].copy_from_slice(&[0x12, 0x34, 0x56, 0x78, 0x90]);
        // The Duel, Perfect Agent, ends at bit 995.
        body[123] = 0xab;
        body[124] = (body[124] & 0x0f) | 0xc0;
        let mut bytes = chain(EEPROM_SIZE);
        bytes[FIRST..FIRST + 0xc0].copy_from_slice(&file(TYPE_AGENT, &body, 0xc0, true));
        let values = test_values(schemas, 0, &bytes);
        assert_eq!(values.len(), 2 * 64);
        assert_eq!(
            values["slot_1.profile.name"],
            SaveValue::Text("Jo Dark".into())
        );
        for (id, seconds) in [
            ("slot_1.agent.defection", 0x123),
            ("slot_1.secret_agent.defection", 0x456),
            ("slot_1.perfect_agent.defection", 0x789),
            ("slot_1.perfect_agent.the_duel", 0xabc),
        ] {
            assert_eq!(values[id], SaveValue::U32(seconds), "{id}");
        }
        assert!(values.keys().all(|id| !id.starts_with("slot_3.")));
    }

    #[test]
    fn edits_change_the_value_and_only_that_files_body_checksum() {
        let bytes = chain(EEPROM_SIZE);
        for (id, seconds, start) in [
            ("slot_1.agent.defection", 0, FIRST + 16 + 30),
            ("slot_2.secret_agent.defection", 4095, SECOND + 16 + 31),
            ("slot_2.perfect_agent.war", 77, SECOND + 16 + 118),
        ] {
            let file = if start < SECOND { FIRST } else { SECOND };
            let output = set(&bytes, &[(id, SaveValue::U32(seconds))]).unwrap();
            assert!(body_is_valid(&output, file), "{id}");
            for offset in changed_offsets(&bytes, &output) {
                let in_checksum = (file + 4..file + 8).contains(&offset);
                assert!(in_checksum || (start..start + 2).contains(&offset), "{id}");
            }
            assert_eq!(
                test_values(schemas, 0, &output)[id],
                SaveValue::U32(seconds)
            );
        }
        let edited = set(&bytes, &[("slot_1.agent.defection", SaveValue::U32(0))]).unwrap();
        assert_eq!(edited[FIRST + 4..FIRST + 8], [0xf4, 0xf9, 0xa3, 0xa6]);
    }

    #[test]
    fn names_are_padded_with_zeros() {
        let bytes = chain(EEPROM_SIZE);
        for (name, stored) in [
            ("A", *b"A\0\0\0\0\0\0\0\0\0"),
            ("Bond 007.?", *b"Bond 007.?"),
        ] {
            let edit = [("slot_1.profile.name", SaveValue::Text(name.into()))];
            let output = set(&bytes, &edit).unwrap();
            assert_eq!(output[FIRST + 16..FIRST + 26], stored);
        }
        for (name, code) in [
            ("", "pd_blank_name"),
            ("   ", "pd_blank_name"),
            ("Bond 007 !!", "save_name_length"),
            ("a-b", "save_name_charset"),
        ] {
            let edit = [("slot_1.profile.name", SaveValue::Text(name.into()))];
            assert_eq!(test_error_code(set(&bytes, &edit)), code);
        }
    }

    #[test]
    fn writing_every_current_value_changes_nothing() {
        let bytes = chain(EEPROM_SIZE);
        let values = test_values(schemas, 0, &bytes);
        let edits: Vec<_> = values
            .iter()
            .map(|(id, value)| (id.as_str(), value.clone()))
            .collect();
        assert_eq!(set(&bytes, &edits).unwrap(), bytes);
    }

    #[test]
    fn a_damaged_agent_file_is_left_alone() {
        let mut bytes = chain(EEPROM_SIZE);
        bytes[FIRST + 40] ^= 1;
        let values = test_values(schemas, 0, &bytes);
        assert_eq!(values.len(), 64);
        let output = set(&bytes, &[("slot_1.agent.escape", SaveValue::U32(9))]).unwrap();
        for offset in changed_offsets(&bytes, &output) {
            assert!(offset >= SECOND, "{offset:#x}");
        }
        assert!(set(&bytes, &[("slot_2.agent.escape", SaveValue::U32(9))]).is_err());
    }

    #[test]
    fn refuses_blank_other_and_damaged_saves() {
        let (handler, _) = test_handler(schemas, 0);
        let recognized = |bytes: &[u8]| {
            let outcome = handler.recognize(&test_input(bytes)).outcome;
            matches!(outcome, SaveRecognitionOutcome::Recognized { .. })
        };
        assert!(recognized(&chain(EEPROM_SIZE)));
        for fill in [0x00, 0xff, 0xa5] {
            assert!(!recognized(&vec![fill; EEPROM_SIZE]), "{fill:#x}");
        }
        assert!(!recognized(&chain(EEPROM_SIZE)[..512]));
        let mut damaged = chain(EEPROM_SIZE);
        damaged[FIRST + 40] ^= 1;
        damaged[SECOND + 40] ^= 1;
        assert!(!recognized(&damaged));
    }

    #[test]
    fn a_controller_pak_note_opens_with_its_release() {
        let pages: Vec<usize> = (5..33).collect();
        let empty = pak(&[("NPDP", &pages)]);
        let found = ControllerPakNote::find_all(&empty, "NPDP").unwrap();
        let bytes = ControllerPakNote::write_all(&found, &empty, &chain(NOTE_SIZE)).unwrap();
        let input = test_input(&bytes);
        let recognized: Vec<_> = schemas()
            .iter()
            .filter(|handler| {
                let outcome = handler.recognize(&input).outcome;
                matches!(outcome, SaveRecognitionOutcome::Recognized { .. })
            })
            .map(|handler| handler.definitions().remove(0).identity.id)
            .collect();
        assert_eq!(recognized, ["perfect-dark-controller-pak-europe"]);
        let edit = [("slot_1.agent.defection", SaveValue::U32(61))];
        let output = test_run(schemas, 2, &input, &edit).unwrap();
        let NoteLookup::Found(found) = ControllerPakNote::find(&output, "NPDP") else {
            panic!("the note is gone");
        };
        let note = found.read(&output);
        assert!(body_is_valid(&note, FIRST));
        assert_eq!(note[FIRST + 46..FIRST + 48], [0x03, 0xd3]);
    }
}
