use super::{msu1::sorted_names, shared::*};

#[allow(dead_code)] // quality-reason: the shared builder also serves tests that read real saves
#[path = "../../../rom-weaver-save/tests/unit/ps2_fixtures.rs"]
mod ps2_fixtures;
#[path = "../../../rom-weaver-save/tests/unit/vmu_fixtures.rs"]
mod vmu_fixtures;
use rom_weaver_save::SaveContainerKind;

const SIGNATURE: u32 = 0x0801_2025;

fn checksum(data: &[u8]) -> u16 {
    let sum = data.chunks_exact(4).fold(0u32, |sum, chunk| {
        sum.wrapping_add(u32::from_le_bytes(chunk.try_into().unwrap()))
    });
    (sum as u16).wrapping_add((sum >> 16) as u16)
}

fn section_offset(slot: usize, id: usize) -> usize {
    slot * 0xE000 + ((id + 1) % 14) * 0x1000
}

fn emerald_fixture() -> Vec<u8> {
    let mut bytes = vec![0u8; 0x20_000];
    for (slot, counter) in [(0usize, 8u32), (1, 7)] {
        for id in 0..14usize {
            let offset = section_offset(slot, id);
            bytes[offset + 0xFF4..offset + 0xFF6].copy_from_slice(&(id as u16).to_le_bytes());
            bytes[offset + 0xFF8..offset + 0xFFC].copy_from_slice(&SIGNATURE.to_le_bytes());
            bytes[offset + 0xFFC..offset + 0x1000].copy_from_slice(&counter.to_le_bytes());
        }
        let small = section_offset(slot, 0);
        bytes[small..small + 7].copy_from_slice(&[0xCC, 0xBF, 0xBE, 0xFF, 0xFF, 0xFF, 0xFF]);
        bytes[small + 8] = 0;
        bytes[small + 10..small + 14].copy_from_slice(&[0x39, 0x30, 0x31, 0xD4]);
        bytes[small + 14..small + 19].copy_from_slice(&[32, 0, 14, 22, 3]);
        bytes[small + 0xAC..small + 0xB0].copy_from_slice(&0x1234_5678u32.to_le_bytes());
        let large = section_offset(slot, 1) + 0x490;
        bytes[large..large + 4].copy_from_slice(&(5_000u32 ^ 0x1234_5678).to_le_bytes());
        bytes[section_offset(slot, 4) + 0xEF0] = 0x42;
        for id in 0..14usize {
            let offset = section_offset(slot, id);
            let size = match id {
                0 => 0xF2C,
                1..=3 | 5..=12 => 0xF80,
                4 => 0xF08,
                13 => 0x7D0,
                _ => unreachable!(),
            };
            let sum = checksum(&bytes[offset..offset + size]);
            bytes[offset + 0xFF6..offset + 0xFF8].copy_from_slice(&sum.to_le_bytes());
        }
    }
    bytes
}

fn write_fixture(temp: &TempDir) -> PathBuf {
    let path = temp.child("emerald.sav");
    fs::write(path.path(), emerald_fixture()).expect("save fixture");
    path.path().to_path_buf()
}

#[test]
fn save_catalog_lists_compiled_games_and_generation_support() {
    let report = run_single_json_event(&["save", "list-games", "--json"], 0);
    let catalog = &report["details"]["save_editor"];
    let game_ids = catalog["games"]
        .as_array()
        .expect("save games")
        .iter()
        .filter_map(|game| game["identity"]["id"].as_str())
        .collect::<Vec<_>>();
    assert!(game_ids.contains(&"pokemon-red-schema"));
    assert!(game_ids.contains(&"f-zero"));
    assert!(game_ids.contains(&"game-and-watch-gallery-3"));
    assert!(game_ids.contains(&"kirbys-adventure-canada-slot-3"));
    for id in [
        "castlevania-dawn-of-sorrow",
        "castlevania-order-of-ecclesia",
        "castlevania-symphony-of-the-night-usa-block-1",
        "grandia-usa-block-1",
        "final-fantasy-vii-usa-block-1",
        "final-fantasy-viii-usa-block-1",
        "advance-wars",
        "banjo-kazooie-canonical-eeprom-file-1",
        "banjo-tooie-canonical-eeprom-file-3",
        "donkey-kong-64-canonical-eeprom-file-2",
        "goldeneye-007-canonical-eeprom-file-4",
        "pokemon-snap-canonical-flashram-japan",
        "bomberman-64-canonical-eeprom-slot-1",
        "mystical-ninja-2-starring-goemon-canonical-sram-japan-options",
        "mystical-ninja-2-starring-goemon-canonical-sram-japan-slot-3",
        "castlevania-harmony-of-dissonance",
        "game-boy-camera",
        "golden-sun-file-1",
        "golden-sun-the-lost-age-file-3",
        "kingdom-hearts-chain-of-memories",
        "konami-krazy-racers",
        "kurukuru-kururin",
        "paper-mario-canonical-flashram-file-1",
        "rayman-usa-block-1",
        "rondo-of-blood-japan",
        "sonic-advance",
        "sonic-advance-2",
        "sonic-advance-3",
        "sonic-rush",
        "super-smash-bros-canonical-sram",
        "tekken-usa-block-15",
        "wario-land-4",
        "warioware-inc-minigame-mania",
        "zelda-the-minish-cap",
        "zelda-ocarina-of-time-canonical-sram-file-3",
        "1080-snowboarding",
        "yoshis-story-canonical-eeprom-japan",
        "castlevania-aria-of-sorrow",
        "castlevania-circle-of-the-moon",
        "wario-land-ii",
        "zelda-links-awakening-gbc-international",
        "fire-emblem-the-blazing-blade",
        "azure-dreams",
        "castlevania-portrait-of-ruin",
        "ctr-crash-team-racing-usa-block-1",
        "gran-turismo-usa-block-1",
        "tomb-raider-ii-starring-lara-croft-usa-block-1",
        "tony-hawk-s-skateboarding-usa-block-1",
    ] {
        assert!(game_ids.contains(&id), "missing save profile: {id}");
    }
    assert!(game_ids.contains(&"zelda-a-link-to-the-past-file-1-schema"));
    assert!(game_ids.contains(&"zelda-a-link-to-the-past"));
    for id in [
        "actraiser-europe",
        "chrono-trigger-slot-1",
        "diddy-kong-racing",
        "donkey-kong-land",
        "f-zero-maximum-velocity",
        "f-zero-x",
        "final-fantasy-vi-slot-1",
        "final-fight-one",
        "lylat-wars",
        "mario-kart-64",
        "mission-impossible",
        "mystic-quest-legend-slot-1",
        "pokemon-trading-card-game",
        "shining-force-16382",
        "soleil-512",
        "sonic-3-604",
        "super-punch-out-slot-1",
        "super-street-fighter-ii-turbo-revival",
        "wario-land-3",
        "zelda-oracle-of-ages-slot-1",
        "zelda-oracle-of-seasons-slot-1",
    ] {
        assert!(game_ids.contains(&id), "missing game profile {id}");
    }
    assert!(
        catalog["generation_games"]
            .as_array()
            .expect("generation games")
            .iter()
            .any(|game| game == "zelda-a-link-to-the-past")
    );
}

#[test]
fn save_set_repairs_rondo_bcd_and_preserves_other_bram_records() {
    let temp = setup_temp_dir();
    let source = temp.child("rondo.sav");
    let output = temp.child("rondo-edited.sav");
    let mut original = vec![0x67; 2048];
    original[..0xb0].fill(0);
    original[..4].copy_from_slice(b"HUBM");
    original[0x16..0x1f].copy_from_slice(b"DRACULA X");
    original[0x21] = 4;
    let checksum = original[0x14..0xb0]
        .iter()
        .fold(0u16, |sum, byte| sum.wrapping_sub(u16::from(*byte)));
    original[0x12..0x14].copy_from_slice(&checksum.to_le_bytes());
    fs::write(source.path(), &original).unwrap();
    run_single_json_event(
        &[
            "save",
            "set",
            source.to_str().unwrap(),
            "slot_1.money=123456",
            "--game",
            "rondo-of-blood-japan",
            "--output",
            output.to_str().unwrap(),
            "--json",
        ],
        0,
    );
    let mut expected = original.clone();
    expected[0x3f..0x42].copy_from_slice(&[0x56, 0x34, 0x12]);
    let checksum = expected[0x14..0xb0]
        .iter()
        .fold(0u16, |sum, byte| sum.wrapping_sub(u16::from(*byte)));
    expected[0x12..0x14].copy_from_slice(&checksum.to_le_bytes());
    assert_eq!(fs::read(output.path()).unwrap(), expected);
    assert_eq!(fs::read(source.path()).unwrap(), original);
}

fn rayman_ps1_card() -> Vec<u8> {
    let mut card = vec![0xa5; 0x20000];
    card[..0x80].fill(0);
    card[..2].copy_from_slice(b"MC");
    card[0x7f] = b'M' ^ b'C';
    card[0x180..0x200].fill(0);
    card[0x180] = 0x51;
    card[0x184..0x188].copy_from_slice(&0x2000u32.to_le_bytes());
    card[0x188..0x18a].fill(0xff);
    card[0x18a..0x18c].copy_from_slice(b"BA");
    card[0x18c..0x196].copy_from_slice(b"SLUS-00005");
    card[0x1ff] = card[0x180..0x1ff].iter().fold(0, |xor, byte| xor ^ byte);
    card[0x6000..0x8000].fill(0);
    card[0x6000..0x6004].copy_from_slice(&[b'S', b'C', 0x11, 1]);
    card[0x6200] = 1;
    card
}

#[test]
fn save_set_preserves_ps1_card_wrappers_and_other_blocks() {
    let temp = setup_temp_dir();
    let card = rayman_ps1_card();
    for (name, magic, header_size) in [
        ("raw.mcr", b"".as_slice(), 0),
        ("dexdrive.gme", b"123-456-STD".as_slice(), 0xf40),
        ("vgs.mem", b"VgsM".as_slice(), 0x40),
    ] {
        let source = temp.child(name);
        let output = temp.child(format!("edited-{name}"));
        let mut wrapped = vec![0x5a; header_size];
        wrapped[..magic.len()].copy_from_slice(magic);
        wrapped.extend_from_slice(&card);
        fs::write(source.path(), &wrapped).unwrap();
        run_single_json_event(
            &[
                "save",
                "set",
                source.to_str().unwrap(),
                "lives=99",
                "--game",
                "rayman-usa-block-3",
                "--output",
                output.to_str().unwrap(),
                "--json",
            ],
            0,
        );
        let mut expected = wrapped.clone();
        expected[header_size + 0x6400] = 99;
        assert_eq!(fs::read(output.path()).unwrap(), expected);
        assert_eq!(fs::read(source.path()).unwrap(), wrapped);
    }
}

#[test]
fn save_edits_rotating_gba_eeprom_without_changing_its_backup() {
    let temp = setup_temp_dir();
    let source = temp.child("final-fight.sav");
    let output = temp.child("edited.sav");
    let copy = temp.child("copy.sav");
    let mut logical = vec![0u8; 512];
    for (index, record) in logical.chunks_exact_mut(256).enumerate() {
        record[..2].copy_from_slice(&(index as u16 + 1).to_le_bytes());
        record[0x74..0x78].fill(0xe5);
        let checksum = record[..254].chunks_exact(2).fold(0u16, |sum, word| {
            sum.wrapping_sub(u16::from_le_bytes([word[0], word[1]]))
        });
        record[254..].copy_from_slice(&checksum.to_le_bytes());
    }
    let original: Vec<u8> = logical
        .chunks_exact(8)
        .flat_map(|word| word.iter().rev().copied())
        .collect();
    fs::write(source.path(), &original).unwrap();
    run_single_json_event(
        &[
            "save",
            "create",
            "--template",
            source.to_str().unwrap(),
            "--game",
            "final-fight-one",
            "--output",
            copy.to_str().unwrap(),
            "--json",
        ],
        0,
    );
    assert_eq!(fs::read(copy.path()).unwrap(), original);
    let report = run_single_json_event(
        &[
            "save",
            "set",
            source.to_str().unwrap(),
            "opponents_defeated=4321",
            "--game",
            "final-fight-one",
            "--output",
            output.to_str().unwrap(),
            "--json",
        ],
        0,
    );
    assert_eq!(report["status"], "succeeded");
    let edited = fs::read(output.path()).unwrap();
    assert_eq!(&edited[..256], &original[..256]);
    let record: Vec<u8> = edited[256..]
        .chunks_exact(8)
        .flat_map(|word| word.iter().rev().copied())
        .collect();
    assert_eq!(&record[2..4], &4321u16.to_le_bytes());
    assert_eq!(
        record.chunks_exact(2).fold(0u16, |sum, word| {
            sum.wrapping_add(u16::from_le_bytes([word[0], word[1]]))
        }),
        0
    );
    run_single_json_event(
        &[
            "save",
            "inspect",
            output.to_str().unwrap(),
            "--game",
            "final-fight-one",
            "--json",
        ],
        0,
    );
    assert_eq!(fs::read(source.path()).unwrap(), original);
}

#[test]
fn save_yoshi_edits_preserve_packed_options_and_repair_eeprom_checksum() {
    fn repair(bytes: &mut [u8]) {
        let sum = bytes[..0x3fa]
            .iter()
            .fold(0u32, |sum, byte| ((sum ^ u32::from(*byte)) * 2) % 65535)
            as u16;
        bytes[0x3fa..0x3fc].copy_from_slice(&sum.to_be_bytes());
    }
    let temp = setup_temp_dir();
    let source = temp.child("yoshi.eep");
    let output = temp.child("yoshi-edited.eep");
    let mut bytes = vec![0; 2048];
    bytes[0] = 0x65;
    bytes[0x400..].fill(0xa5);
    bytes[0x3fd..0x400].copy_from_slice(b"1u1");
    repair(&mut bytes);
    fs::write(source.path(), &bytes).unwrap();
    let args = [
        "save",
        "set",
        source.path().to_str().unwrap(),
        "options.audio=Headphones",
        "unlocked.black_yoshi=true",
        "--game",
        "yoshis-story-canonical-eeprom-usa",
        "--output",
        output.path().to_str().unwrap(),
        "--json",
    ];
    let preview_args: Vec<_> = args.iter().copied().chain(["--dry-run"]).collect();
    let preview = run_single_json_event(&preview_args, 0);
    assert_eq!(
        preview["details"]["save_editor"]["result"]["preview"]["output_valid"],
        true
    );
    assert!(!output.path().exists());
    run_single_json_event(&args, 0);
    let mut expected = bytes.clone();
    expected[0] = (expected[0] & !0xc0) | 0x80 | 0x10;
    repair(&mut expected);
    assert_eq!(fs::read(output.path()).unwrap(), expected);
    assert_eq!(fs::read(source.path()).unwrap(), bytes);
    let report = run_single_json_event(
        &[
            "save",
            "inspect",
            output.path().to_str().unwrap(),
            "--game",
            "yoshis-story-canonical-eeprom-usa",
            "--json",
        ],
        0,
    );
    assert_eq!(
        report["details"]["save_editor"]["document"]["integrity"]["state"],
        "valid"
    );
}

#[test]
fn save_goldeneye_edit_rewrites_the_record_checksum() {
    // Checksum words from a Python port of the upstream Rare hash over bytes 0x28..0x80.
    fn set_checksum(bytes: &mut [u8], words: [u32; 2]) {
        bytes[0x20..0x24].copy_from_slice(&words[0].to_be_bytes());
        bytes[0x24..0x28].copy_from_slice(&words[1].to_be_bytes());
    }
    let temp = setup_temp_dir();
    let source = temp.child("goldeneye.eep");
    let output = temp.child("goldeneye-edited.eep");
    let mut bytes = vec![0xa5; 512];
    bytes[0x28] = 0;
    set_checksum(&mut bytes, [0x6cc7_086e, 0x185c_1885]);
    fs::write(source.path(), &bytes).unwrap();
    let args = [
        "save",
        "set",
        source.path().to_str().unwrap(),
        "options.music=18",
        "--game",
        "goldeneye-007-canonical-eeprom-file-1",
        "--output",
        output.path().to_str().unwrap(),
        "--json",
    ];
    run_single_json_event(&args, 0);
    let mut expected = bytes.clone();
    expected[0x2a] = 18;
    set_checksum(&mut expected, [0x5e7a_f2ee, 0x59e4_e83d]);
    assert_eq!(fs::read(output.path()).unwrap(), expected);
    assert_eq!(fs::read(source.path()).unwrap(), bytes);
    let report = run_single_json_event(
        &[
            "save",
            "inspect",
            output.path().to_str().unwrap(),
            "--game",
            "goldeneye-007-canonical-eeprom-file-1",
            "--json",
        ],
        0,
    );
    assert_eq!(
        report["details"]["save_editor"]["document"]["integrity"]["state"],
        "valid"
    );
}

#[test]
fn save_goemon_2_edits_repair_the_slot_crc_and_preserve_other_records() {
    // CRC-32/BZIP2 over the 0x130-byte slot record with its first eight bytes ignored.
    fn repair(bytes: &mut [u8]) {
        let mut crc = 0xffff_ffffu32;
        for (index, byte) in bytes[0x10..0x140].iter().enumerate() {
            crc ^= u32::from(if index < 8 { 0 } else { *byte }) << 24;
            for _ in 0..8 {
                crc = (crc << 1) ^ if crc >> 31 != 0 { 0x04c1_1db7 } else { 0 };
            }
        }
        bytes[0x14..0x18].copy_from_slice(&(!crc).to_be_bytes());
    }
    let temp = setup_temp_dir();
    let source = temp.child("goemon2.sra");
    let output = temp.child("goemon2-edited.sra");
    let mut bytes = vec![0x5a; 32768];
    bytes[0x18] = 3;
    repair(&mut bytes);
    fs::write(source.path(), &bytes).unwrap();
    let game = "mystical-ninja-2-starring-goemon-canonical-sram-japan-slot-1";
    run_single_json_event(
        &[
            "save",
            "set",
            source.path().to_str().unwrap(),
            "player_1.coins=999",
            "chain_pipe=true",
            "--game",
            game,
            "--output",
            output.path().to_str().unwrap(),
            "--json",
        ],
        0,
    );
    let mut expected = bytes.clone();
    expected[0x10 + 0x7a + 4..0x10 + 0x7a + 6].copy_from_slice(&999u16.to_be_bytes());
    expected[0x10 + 0x22] |= 0x04;
    repair(&mut expected);
    assert_eq!(fs::read(output.path()).unwrap(), expected);
    assert_eq!(fs::read(source.path()).unwrap(), bytes);
    let report = run_single_json_event(
        &[
            "save",
            "inspect",
            output.path().to_str().unwrap(),
            "--game",
            game,
            "--json",
        ],
        0,
    );
    assert_eq!(
        report["details"]["save_editor"]["document"]["integrity"]["state"],
        "valid"
    );
    // Human output reads the state as words; the JSON above keeps the slug.
    let human = String::from_utf8(command_stdout(
        &[
            "save",
            "identify",
            output.path().to_str().unwrap(),
            "--game",
            game,
        ],
        0,
    ))
    .unwrap();
    assert!(human.contains("Valid"), "{human}");
    assert!(!human.contains("Valid with warnings"), "{human}");
    assert!(!human.contains("valid_with_warnings"), "{human}");
}

#[test]
fn save_set_prints_wrapper_warnings_in_text_mode() {
    let temp = setup_temp_dir();
    let source = temp.child("card.mem");
    let output = temp.child("edited.mem");
    let mut wrapped = vec![0x5a; 0x40];
    wrapped[..4].copy_from_slice(b"VgsM");
    wrapped.extend(rayman_ps1_card());
    fs::write(source.path(), wrapped).unwrap();
    let result = Command::cargo_bin("rom-weaver")
        .expect("binary")
        .args([
            "save",
            "set",
            source.to_str().unwrap(),
            "lives=99",
            "--game",
            "rayman-usa-block-3",
            "--output",
            output.to_str().unwrap(),
        ])
        .assert()
        .code(0);
    let stderr = String::from_utf8_lossy(&result.get_output().stderr).into_owned();
    assert!(
        stderr.contains("warning: the save is inside a "),
        "{stderr}"
    );
}

#[test]
fn save_commands_name_an_unknown_game_and_point_to_list_games() {
    let temp = setup_temp_dir();
    let input = temp.child("input.sav");
    let output = temp.child("output.sav");
    fs::write(input.path(), pokemon_gen1_fixture()).unwrap();
    let input_path = input.to_str().unwrap();
    let output_path = output.to_str().unwrap();

    for args in [
        vec!["save", "create", "--game", "nope", "--output", output_path],
        vec!["save", "inspect", input_path, "--game", "nope"],
        vec!["save", "export-schema", input_path, "--game", "nope"],
        vec!["save", "get", input_path, "trainer.name", "--game", "nope"],
        vec![
            "save",
            "set",
            input_path,
            "trainer.money=1",
            "--game",
            "nope",
            "--output",
            output_path,
        ],
    ] {
        let result = Command::cargo_bin("rom-weaver")
            .expect("binary")
            .args(&args)
            .arg("-v")
            .assert()
            .code(2);
        let stderr = String::from_utf8_lossy(&result.get_output().stderr).into_owned();
        assert!(stderr.contains("`nope`"), "{args:?}: {stderr}");
        assert!(stderr.contains("save list-games"), "{args:?}: {stderr}");
        assert!(
            stderr.contains("code: save_game_unsupported"),
            "{args:?}: {stderr}"
        );
        assert!(!output.path().exists());
    }
}

#[test]
fn save_commands_reject_the_removed_schema_option_before_writing() {
    let temp = setup_temp_dir();
    let input = temp.child("input.sav");
    let output = temp.child("output.sav");
    fs::write(input.path(), pokemon_gen1_fixture()).unwrap();
    let input_path = input.to_str().unwrap();
    let output_path = output.to_str().unwrap();

    for args in [
        vec!["save", "list-games", "--schema", "pack.json"],
        vec![
            "save",
            "create",
            "--game",
            "zelda-a-link-to-the-past",
            "--schema",
            "pack.json",
            "--output",
            output_path,
        ],
        vec!["save", "identify", input_path, "--schema", "pack.json"],
        vec!["save", "inspect", input_path, "--schema", "pack.json"],
        vec![
            "save",
            "get",
            input_path,
            "trainer.name",
            "--schema",
            "pack.json",
        ],
        vec![
            "save",
            "set",
            input_path,
            "trainer.money=1",
            "--schema",
            "pack.json",
            "--output",
            output_path,
        ],
        vec!["save", "export-schema", input_path, "--schema", "pack.json"],
    ] {
        let mut command = Command::cargo_bin("rom-weaver").expect("binary");
        let result = command.args(args).assert().code(2);
        assert!(
            String::from_utf8_lossy(&result.get_output().stderr)
                .contains("unexpected argument '--schema'")
        );
        assert!(!output.path().exists());
    }
}

fn alttp_fixture() -> Vec<u8> {
    const FILE_SIZE: usize = 0x500;
    let mut bytes = vec![0; 0x2000];
    for slot in 0..3usize {
        let offset = slot * FILE_SIZE;
        let file = &mut bytes[offset..offset + FILE_SIZE];
        file[0x3E5..0x3E7].copy_from_slice(&0x55AAu16.to_le_bytes());
        file[0x360..0x362].copy_from_slice(&123u16.to_le_bytes());
        file[0x362..0x364].copy_from_slice(&123u16.to_le_bytes());
        file[0x36C] = 24;
        file[0x36D] = 24;
        let sum = file[..0x4FE].chunks_exact(2).fold(0x5A5Au16, |sum, word| {
            sum.wrapping_sub(u16::from_le_bytes([word[0], word[1]]))
        });
        file[0x4FE..0x500].copy_from_slice(&sum.to_le_bytes());
        let backup = 0xF00 + offset;
        bytes.copy_within(offset..offset + FILE_SIZE, backup);
    }
    bytes
}

pub(crate) fn pokemon_gen1_fixture() -> Vec<u8> {
    let mut bytes = vec![0u8; 0x8000];
    bytes[0x2598..0x259c].copy_from_slice(&[0x80, 0x81, 0x82, 0x50]);
    bytes[0x25f6..0x25fa].copy_from_slice(&[0x86, 0x80, 0x93, 0x50]);
    bytes[0x25f3..0x25f6].copy_from_slice(&[0x01, 0x23, 0x45]);
    bytes[0x2850..0x2852].copy_from_slice(&[0x06, 0x78]);
    bytes[0x2601] = 3;
    bytes[0x25c9] = 0;
    bytes[0x25ca] = 0xff;
    bytes[0x27e7] = 0xff;
    bytes[0x7000] = 0xa5;
    let checksum = bytes[0x2598..0x3523]
        .iter()
        .fold(0u8, |sum, byte| sum.wrapping_add(*byte));
    bytes[0x3523] = !checksum;
    bytes
}

#[test]
fn save_identify_rejects_oversized_input_before_reading_it() {
    let temp = setup_temp_dir();
    let save = temp.child("oversized.sav");
    fs::File::create(save.path())
        .and_then(|file| file.set_len(128 * 1024 * 1024 + 1))
        .expect("create sparse oversized save");
    let json = run_single_json_event(&["save", "identify", save.to_str().unwrap(), "--json"], 1);
    assert_eq!(
        json["details"]["save_editor"]["error"]["code"],
        "save_size_limit"
    );
    assert_eq!(json["error_kind"], "validation");
}

#[test]
fn save_identify_supports_stable_json_and_human_output() {
    let temp = setup_temp_dir();
    let save = write_fixture(&temp);
    let json = run_single_json_event(&["save", "identify", save.to_str().unwrap(), "--json"], 0);
    assert_eq!(json["command"], "save-identify");
    assert_eq!(json["family"], "save");
    assert_eq!(json["status"], "succeeded");
    let details = &json["details"]["save_editor"];
    assert_eq!(details["save_size"], 131_072);
    assert_eq!(details["document"]["identity"]["id"], "pokemon-emerald");
    assert_eq!(details["document"]["integrity"]["state"], "valid");
    assert_eq!(details["document"]["active_slot"], 0);

    let human = String::from_utf8(command_stdout(
        &["save", "identify", save.to_str().unwrap()],
        0,
    ))
    .unwrap();
    assert!(human.contains("Pokémon Emerald"));
    assert!(human.contains("Active save slot"));
}

#[test]
fn save_identify_reports_an_unknown_game_as_unrecognized_while_inspect_fails() {
    let temp = setup_temp_dir();
    let save = write_fixture(&temp);
    let json = run_single_json_event(
        &[
            "save",
            "identify",
            save.to_str().unwrap(),
            "--game",
            "no-such-game",
            "--json",
        ],
        2,
    );
    assert_eq!(json["status"], "unsupported");
    assert_eq!(json["error"]["code"], "operation.unsupported");
    let details = &json["details"]["save_editor"];
    assert!(details["document"].is_null(), "{details}");
    let inspect = run_single_json_event(
        &[
            "save",
            "inspect",
            save.to_str().unwrap(),
            "--game",
            "no-such-game",
            "--json",
        ],
        2,
    );
    assert_eq!(inspect["status"], "failed");
}

#[test]
fn save_inspect_get_and_export_schema_share_generic_fields() {
    let temp = setup_temp_dir();
    let save = write_fixture(&temp);
    let inspect = run_single_json_event(&["save", "inspect", save.to_str().unwrap(), "--json"], 0);
    let fields = inspect["details"]["save_editor"]["document"]["fields"]
        .as_array()
        .unwrap();
    assert!(
        fields
            .iter()
            .any(|field| { field["id"] == "trainer.money" && field["kind"] == "unsigned_integer" })
    );

    let get = run_single_json_event(
        &[
            "save",
            "get",
            save.to_str().unwrap(),
            "trainer.money",
            "--json",
        ],
        0,
    );
    assert_eq!(get["label"], "5000");
    assert_eq!(
        get["details"]["save_editor"]["field"]["id"],
        "trainer.money"
    );

    let schema = run_single_json_event(
        &["save", "export-schema", save.to_str().unwrap(), "--json"],
        0,
    );
    assert_eq!(
        schema["details"]["save_editor"]["schema"]["game"]["id"],
        "pokemon-emerald"
    );
    assert!(schema["details"]["save_editor"]["schema"]["fields"].is_array());

    let inspect_human = String::from_utf8(command_stdout(
        &["save", "inspect", save.to_str().unwrap()],
        0,
    ))
    .unwrap();
    assert!(inspect_human.contains("Trainer"));
    // A heading starts each run of fields of one group.
    let groups: Vec<&str> = fields
        .iter()
        .map(|field| field["id"].as_str().unwrap().split('.').next().unwrap())
        .collect();
    let trainer_runs = groups
        .chunk_by(|left, right| left == right)
        .filter(|run| run[0] == "trainer")
        .count();
    let headings = inspect_human.lines().filter(|line| *line == "Trainer");
    assert_eq!(headings.count(), trainer_runs, "{inspect_human}");
    assert!(inspect_human.contains("Money"));
    let get_human = String::from_utf8(command_stdout(
        &["save", "get", save.to_str().unwrap(), "trainer.money"],
        0,
    ))
    .unwrap();
    assert!(get_human.contains("5000"));
    let schema_human = String::from_utf8(command_stdout(
        &["save", "export-schema", save.to_str().unwrap()],
        0,
    ))
    .unwrap();
    assert!(schema_human.contains("trainer.money"));
}

#[test]
fn save_set_dry_run_and_write_are_atomic_and_reparseable() {
    let temp = setup_temp_dir();
    let save = write_fixture(&temp);
    let output = temp.child("edited.sav");
    let preview = run_single_json_event(
        &[
            "save",
            "set",
            save.to_str().unwrap(),
            "trainer.money=999999",
            "trainer.name=ASH",
            "--dry-run",
            "--json",
        ],
        0,
    );
    assert_eq!(preview["stage"], "preview");
    assert_eq!(
        preview["details"]["save_editor"]["result"]["preview"]["output_valid"],
        true
    );
    assert_eq!(
        preview["details"]["save_editor"]["result"]["preview"]["integrity_recalculated"],
        true
    );
    assert_eq!(
        preview["details"]["save_editor"]["result"]["preview"]["touched_sections"],
        serde_json::json!([0, 1])
    );
    assert!(!output.path().exists());

    let preview_human = String::from_utf8(command_stdout(
        &[
            "save",
            "set",
            save.to_str().unwrap(),
            "trainer.money=999999",
            "--dry-run",
        ],
        0,
    ))
    .unwrap();
    assert!(preview_human.contains("5000 -> 999999"));

    let set = run_single_json_event(
        &[
            "save",
            "set",
            save.to_str().unwrap(),
            "trainer.money=999999",
            "trainer.name=ASH",
            "-o",
            output.path().to_str().unwrap(),
            "--json",
        ],
        0,
    );
    assert_eq!(set["status"], "succeeded");
    assert_emitted_file(&set, output.path(), Some("game-save"));
    assert_eq!(fs::read(&save).unwrap(), emerald_fixture());

    let get = run_single_json_event(
        &[
            "save",
            "get",
            output.path().to_str().unwrap(),
            "trainer.money",
            "--json",
        ],
        0,
    );
    assert_eq!(get["label"], "999999");
}

#[test]
fn save_set_stdout_matches_file_output_and_keeps_the_source() {
    let temp = setup_temp_dir();
    let save = write_fixture(&temp);
    let output = temp.child("edited.sav");
    let original = fs::read(&save).expect("source save");

    command_stdout(
        &[
            "save",
            "set",
            save.to_str().expect("save path"),
            "trainer.money=999999",
            "--output",
            output.path().to_str().expect("output path"),
        ],
        0,
    );
    let stdout = command_stdout(
        &[
            "save",
            "set",
            save.to_str().expect("save path"),
            "trainer.money=999999",
            "--output",
            "-",
        ],
        0,
    );

    assert_eq!(stdout, fs::read(output.path()).expect("file output"));
    assert_eq!(fs::read(&save).expect("source save"), original);
}

#[test]
fn save_set_noop_stdout_emits_the_original_bytes_and_keeps_the_source() {
    let temp = setup_temp_dir();
    let save = write_fixture(&temp);
    let original = fs::read(&save).expect("source save");

    let stdout = command_stdout(
        &[
            "save",
            "set",
            save.to_str().expect("save path"),
            "trainer.money=5000",
            "--output",
            "-",
        ],
        0,
    );

    assert_eq!(stdout, original);
    assert_eq!(fs::read(&save).expect("source save"), original);
}

#[test]
fn save_set_failure_to_stdout_writes_no_bytes_and_keeps_the_source() {
    let temp = setup_temp_dir();
    let save = write_fixture(&temp);
    let original = fs::read(&save).expect("source save");

    let stdout = command_stdout(
        &[
            "save",
            "set",
            save.to_str().expect("save path"),
            "trainer.money=1000000",
            "--output",
            "-",
        ],
        2,
    );

    assert!(stdout.is_empty(), "a failed edit must not write stdout");
    assert_eq!(fs::read(&save).expect("source save"), original);
}

#[test]
fn save_commands_route_an_alttp_sram_through_the_shared_handler() {
    let temp = setup_temp_dir();
    let save = temp.child("zelda.srm");
    let output = temp.child("zelda-edited.srm");
    let original = alttp_fixture();
    fs::write(save.path(), &original).unwrap();

    let identify = run_single_json_event(
        &["save", "identify", save.path().to_str().unwrap(), "--json"],
        0,
    );
    assert_eq!(
        identify["details"]["save_editor"]["document"]["identity"]["id"],
        "zelda-a-link-to-the-past"
    );

    let preview = run_single_json_event(
        &[
            "save",
            "set",
            save.path().to_str().unwrap(),
            "slot_2.resources.rupees=999",
            "--dry-run",
            "--json",
        ],
        0,
    );
    assert_eq!(
        preview["details"]["save_editor"]["result"]["preview"]["output_valid"],
        true
    );

    run_single_json_event(
        &[
            "save",
            "set",
            save.path().to_str().unwrap(),
            "slot_2.resources.rupees=999",
            "-o",
            output.path().to_str().unwrap(),
            "--json",
        ],
        0,
    );
    let get = run_single_json_event(
        &[
            "save",
            "get",
            output.path().to_str().unwrap(),
            "slot_2.resources.rupees",
            "--json",
        ],
        0,
    );
    assert_eq!(get["label"], "999");
    assert_eq!(fs::read(save.path()).unwrap(), original);
}

#[test]
fn save_set_rejects_bad_values_and_source_collisions() {
    let temp = setup_temp_dir();
    let save = write_fixture(&temp);
    let invalid = run_single_json_event(
        &[
            "save",
            "set",
            save.to_str().unwrap(),
            "trainer.money=1000000",
            "--json",
        ],
        2,
    );
    assert_eq!(invalid["status"], "failed");
    assert!(
        invalid["label"]
            .as_str()
            .unwrap()
            .contains("save_value_range")
    );

    let collision = run_single_json_event(
        &[
            "save",
            "set",
            save.to_str().unwrap(),
            "trainer.money=1",
            "-o",
            save.to_str().unwrap(),
            "--force",
            "--json",
        ],
        1,
    );
    assert_eq!(collision["status"], "failed");
    assert_eq!(fs::read(&save).unwrap(), emerald_fixture());

    let output = temp.child("existing.sav");
    fs::write(output.path(), b"keep me").unwrap();
    let output_collision = run_single_json_event(
        &[
            "save",
            "set",
            save.to_str().unwrap(),
            "trainer.money=1",
            "-o",
            output.path().to_str().unwrap(),
            "--json",
        ],
        1,
    );
    assert_eq!(output_collision["status"], "failed");
    assert_eq!(fs::read(output.path()).unwrap(), b"keep me");

    let replaced = run_single_json_event(
        &[
            "save",
            "set",
            save.to_str().unwrap(),
            "trainer.money=1",
            "-o",
            output.path().to_str().unwrap(),
            "--force",
            "--json",
        ],
        0,
    );
    assert_eq!(replaced["status"], "succeeded");
    assert_ne!(fs::read(output.path()).unwrap(), b"keep me");
}

#[test]
fn save_set_rejects_late_invalid_assignments_atomically_and_can_retry() {
    let temp = setup_temp_dir();
    let source = write_fixture(&temp);
    let output = temp.child("retry.sav");
    let original = emerald_fixture();
    let existing = b"existing destination must survive";
    for (assignment, code) in [
        ("trainer.money=2", "save_edit_conflict"),
        ("missing.field=1", "save_field_invalid"),
        ("trainer.gender=not-a-gender", "save_enum_invalid"),
        ("trainer.name", "save_assignment_invalid"),
    ] {
        fs::write(output.path(), existing).unwrap();
        let report = run_single_json_event(
            &[
                "save",
                "set",
                source.to_str().unwrap(),
                "trainer.money=12345",
                assignment,
                "--output",
                output.to_str().unwrap(),
                "--force",
                "--json",
            ],
            2,
        );
        assert_eq!(report["status"], "failed");
        assert!(report["label"].as_str().unwrap().contains(code), "{report}");
        assert_eq!(fs::read(&source).unwrap(), original);
        assert_eq!(fs::read(output.path()).unwrap(), existing);
    }
    let report = run_single_json_event(
        &[
            "save",
            "set",
            source.to_str().unwrap(),
            "trainer.money=12345",
            "--output",
            output.to_str().unwrap(),
            "--force",
            "--json",
        ],
        0,
    );
    assert_eq!(report["status"], "succeeded");
    let mut expected = original.clone();
    let section = section_offset(0, 1);
    expected[section + 0x490..section + 0x494]
        .copy_from_slice(&(12345u32 ^ 0x1234_5678).to_le_bytes());
    let sum = checksum(&expected[section..section + 0xF80]);
    expected[section + 0xFF6..section + 0xFF8].copy_from_slice(&sum.to_le_bytes());
    assert_eq!(fs::read(output.path()).unwrap(), expected);
    assert_eq!(fs::read(&source).unwrap(), original);
    let inspected = run_single_json_event(
        &[
            "save",
            "get",
            output.to_str().unwrap(),
            "trainer.money",
            "--json",
        ],
        0,
    );
    assert_eq!(inspected["label"], "12345");
}

#[test]
fn save_gen1_identify_and_set_preserve_unknown_bytes_and_checksum() {
    let temp = setup_temp_dir();
    let source = temp.child("red.sav");
    let output = temp.child("red-edited.sav");
    let original = pokemon_gen1_fixture();
    fs::write(source.path(), &original).unwrap();

    let identify = run_single_json_event(
        &[
            "save",
            "identify",
            source.path().to_str().unwrap(),
            "--game",
            "pokemon-red",
            "--json",
        ],
        0,
    );
    assert_eq!(
        identify["details"]["save_editor"]["document"]["identity"]["id"],
        "pokemon-red"
    );

    let set = run_single_json_event(
        &[
            "save",
            "set",
            source.path().to_str().unwrap(),
            "trainer.money=999999",
            "progress.badge_8=true",
            "--game",
            "pokemon-red",
            "--output",
            output.path().to_str().unwrap(),
            "--json",
        ],
        0,
    );
    assert_eq!(set["status"], "succeeded");
    let edited = fs::read(output.path()).unwrap();
    assert_eq!(edited.len(), 0x8000);
    assert_eq!(edited[0x7000], 0xa5);
    let checksum = edited[0x2598..0x3523]
        .iter()
        .fold(0u8, |sum, byte| sum.wrapping_add(*byte));
    assert_eq!(edited[0x3523], !checksum);

    let get = run_single_json_event(
        &[
            "save",
            "get",
            output.path().to_str().unwrap(),
            "trainer.money",
            "--game",
            "pokemon-red",
            "--json",
        ],
        0,
    );
    assert_eq!(get["label"], "999999");
}

#[test]
fn save_create_generates_zelda_and_requires_a_pokemon_template() {
    let temp = setup_temp_dir();
    let zelda = temp.child("zelda.srm");
    let created = run_single_json_event(
        &[
            "save",
            "create",
            "--game",
            "zelda-a-link-to-the-past",
            "--output",
            zelda.path().to_str().unwrap(),
            "--json",
        ],
        0,
    );
    assert_eq!(created["command"], "save-create");
    assert_eq!(created["status"], "succeeded");
    assert_eq!(fs::metadata(zelda.path()).unwrap().len(), 0x2000);

    let edited = temp.child("zelda-edited.srm");
    let edit = run_single_json_event(
        &[
            "save",
            "create",
            "--game",
            "zelda-a-link-to-the-past",
            "slot_1.resources.rupees=999",
            "--output",
            edited.path().to_str().unwrap(),
            "--json",
        ],
        0,
    );
    assert_eq!(edit["status"], "succeeded");
    let get = run_single_json_event(
        &[
            "save",
            "get",
            edited.path().to_str().unwrap(),
            "slot_1.resources.rupees",
            "--json",
        ],
        0,
    );
    assert_eq!(get["label"], "999");

    let dry_run = temp.child("zelda-dry-run.srm");
    let preview = run_single_json_event(
        &[
            "save",
            "create",
            "--game",
            "zelda-a-link-to-the-past",
            "slot_1.resources.rupees=999",
            "--output",
            dry_run.path().to_str().unwrap(),
            "--dry-run",
            "--json",
        ],
        0,
    );
    assert_eq!(preview["stage"], "preview");
    assert!(!dry_run.path().exists());

    let red = temp.child("red-fresh.sav");
    let rejected = run_single_json_event(
        &[
            "save",
            "create",
            "--game",
            "pokemon-red",
            "--output",
            red.path().to_str().unwrap(),
            "--json",
        ],
        2,
    );
    assert_eq!(rejected["status"], "failed");
    assert_eq!(
        rejected["details"]["save_editor"]["error"]["code"],
        "save_generation_unsupported"
    );
    assert!(!red.path().exists());
}

#[cfg(unix)]
#[test]
fn save_create_rejects_a_hard_linked_output_as_the_source() {
    let temp = setup_temp_dir();
    let source = temp.child("template.sav");
    let original = pokemon_gen1_fixture();
    fs::write(source.path(), &original).unwrap();
    let linked = temp.child("linked.sav");
    fs::hard_link(source.path(), linked.path()).unwrap();

    let collision = run_single_json_event(
        &[
            "save",
            "create",
            "--template",
            source.path().to_str().unwrap(),
            "--game",
            "pokemon-red",
            "--output",
            linked.path().to_str().unwrap(),
            "--force",
            "--json",
        ],
        1,
    );
    assert_eq!(
        collision["details"]["save_editor"]["error"]["code"],
        "save_output_is_source"
    );
    // The staged temp file plus rename never touches the source inode, so the
    // source stays intact either way; the regression is the missing rejection.
    assert_eq!(fs::read(source.path()).unwrap(), original);
}

#[test]
fn save_create_templates_copy_edit_wrapped_data_and_reject_collisions() {
    let temp = setup_temp_dir();
    let source = temp.child("template.sav");
    let original = pokemon_gen1_fixture();
    fs::write(source.path(), &original).unwrap();
    let copy = temp.child("copy.sav");
    run_single_json_event(
        &[
            "save",
            "create",
            "--template",
            source.path().to_str().unwrap(),
            "--game",
            "pokemon-red",
            "--output",
            copy.path().to_str().unwrap(),
            "--json",
        ],
        0,
    );
    assert_eq!(fs::read(copy.path()).unwrap(), original);

    let wrapped_source = temp.child("wrapped.sps");
    let wrapped = shark_port_wrap(&emerald_fixture());
    fs::write(wrapped_source.path(), &wrapped).unwrap();
    let wrapped_output = temp.child("wrapped-edited.sps");
    run_single_json_event(
        &[
            "save",
            "create",
            "--template",
            wrapped_source.path().to_str().unwrap(),
            "--game",
            "pokemon-emerald",
            "trainer.money=777",
            "--output",
            wrapped_output.path().to_str().unwrap(),
            "--json",
        ],
        0,
    );
    let wrapped_edited = fs::read(wrapped_output.path()).unwrap();
    assert_eq!(
        wrapped_edited[..wrapped.len() - 0x20_000 - 4],
        wrapped[..wrapped.len() - 0x20_000 - 4]
    );

    let collision = run_single_json_event(
        &[
            "save",
            "create",
            "--template",
            source.path().to_str().unwrap(),
            "--game",
            "pokemon-red",
            "--output",
            source.path().to_str().unwrap(),
            "--force",
            "--json",
        ],
        1,
    );
    assert_eq!(
        collision["details"]["save_editor"]["error"]["code"],
        "save_output_is_source"
    );
    assert_eq!(fs::read(source.path()).unwrap(), original);

    let invalid = temp.child("invalid.sav");
    fs::write(invalid.path(), vec![0xa5; 0x8000]).unwrap();
    let invalid_result = run_single_json_event(
        &[
            "save",
            "create",
            "--template",
            invalid.path().to_str().unwrap(),
            "--game",
            "pokemon-red",
            "--output",
            temp.child("invalid-output.sav").path().to_str().unwrap(),
            "--json",
        ],
        2,
    );
    assert_eq!(invalid_result["status"], "failed");
}

#[test]
fn unsupported_save_stays_untouched() {
    let temp = setup_temp_dir();
    let save = temp.child("unknown.sav");
    fs::write(save.path(), vec![0xA5; 65_536]).unwrap();
    let json = run_single_json_event(
        &["save", "identify", save.path().to_str().unwrap(), "--json"],
        2,
    );
    assert_eq!(json["status"], "unsupported");
    assert_eq!(
        json["details"]["save_editor"]["potential_format"],
        "Flash 64 KiB (Game Boy Advance); Battery SRAM 64 KiB (Super Nintendo); \
         Nintendo DS save 64 KiB (Nintendo DS); \
         Cartridge SRAM 64 KiB (Sega Genesis and Mega Drive)"
    );
    assert!(json["details"]["save_editor"]["container"].is_null());
    assert_eq!(fs::read(save.path()).unwrap(), vec![0xA5; 65_536]);

    let ds_save = temp.child("unknown-ds.sav");
    fs::write(ds_save.path(), vec![0xA5; 524_288]).unwrap();
    let json = run_single_json_event(
        &[
            "save",
            "identify",
            ds_save.path().to_str().unwrap(),
            "--json",
        ],
        2,
    );
    assert_eq!(json["status"], "unsupported");
    assert_eq!(
        json["details"]["save_editor"]["potential_format"],
        "Nintendo DS save 512 KiB (Nintendo DS)"
    );
    assert_eq!(fs::read(ds_save.path()).unwrap(), vec![0xA5; 524_288]);
}

fn desmume_wrap(save: &[u8]) -> Vec<u8> {
    let mut bytes = save.to_vec();
    bytes.extend_from_slice(
        b"|<--Snip above here to create a raw sav by excluding this DeSmuME savedata footer:",
    );
    for value in [save.len() as u32, save.len() as u32, 3, 2, 18, 0] {
        bytes.extend_from_slice(&value.to_le_bytes());
    }
    bytes.extend_from_slice(b"|-DESMUME SAVE-|");
    bytes
}

#[test]
fn save_identify_names_the_container_and_signature_formats() {
    let temp = setup_temp_dir();
    let dsv = temp.child("unknown.dsv");
    fs::write(dsv.path(), desmume_wrap(&vec![0xA5; 65_536])).unwrap();
    let json = run_single_json_event(
        &["save", "identify", dsv.path().to_str().unwrap(), "--json"],
        2,
    );
    let details = &json["details"]["save_editor"];
    assert_eq!(json["status"], "unsupported");
    assert_eq!(details["container"]["kind"], "desmume_dsv");
    assert_eq!(details["container"]["name"], "DeSmuME save (.dsv)");
    assert_eq!(details["save_size"], 65_536);
    assert_eq!(details["file_size"], 65_536 + 122);
    // An unsupported report prints its label on stderr.
    let output = Command::cargo_bin("rom-weaver")
        .expect("binary")
        .args(["save", "identify", dsv.path().to_str().unwrap()])
        .assert()
        .code(2)
        .get_output()
        .clone();
    let human = String::from_utf8(output.stderr).unwrap();
    assert!(human.contains("Container: DeSmuME save (.dsv)"), "{human}");
    assert!(human.contains("Potential format: Flash 64 KiB"), "{human}");

    let gme = temp.child("card.gme");
    let mut wrapped = vec![0u8; 0xF40];
    wrapped[..11].copy_from_slice(b"123-456-STD");
    let mut card = vec![0u8; 131_072];
    card[..2].copy_from_slice(b"MC");
    wrapped.extend_from_slice(&card);
    fs::write(gme.path(), &wrapped).unwrap();
    let json = run_single_json_event(
        &["save", "identify", gme.path().to_str().unwrap(), "--json"],
        2,
    );
    let details = &json["details"]["save_editor"];
    assert_eq!(details["container"]["kind"], "dexdrive_gme");
    assert_eq!(
        details["potential_formats"][0]["id"],
        "psx_memory_card_128k"
    );
    assert_eq!(details["potential_formats"][0]["signature_checked"], true);
    assert!(
        details["potential_format"]
            .as_str()
            .unwrap()
            .starts_with("Memory card 128 KiB (Sony PlayStation); ")
    );
    assert_eq!(fs::read(gme.path()).unwrap(), wrapped);
}

fn shark_port_wrap(save: &[u8]) -> Vec<u8> {
    fn shark_port_checksum(payload: &[u8]) -> u32 {
        let mut crc: u32 = 0;
        for &byte in payload {
            let value = byte as i8 as i32 as u32;
            crc = crc.wrapping_add(value.wrapping_shl(crc % 0x18));
        }
        crc
    }
    let mut bytes = Vec::new();
    bytes.extend_from_slice(&13u32.to_le_bytes());
    bytes.extend_from_slice(b"SharkPortSave");
    bytes.extend_from_slice(&0x000f_0000u32.to_le_bytes());
    for text in ["POKEMON EMER", "2026-08-27", "notes"] {
        bytes.extend_from_slice(&(text.len() as u32).to_le_bytes());
        bytes.extend_from_slice(text.as_bytes());
    }
    let mut payload = vec![0u8; 0x1c];
    payload[..12].copy_from_slice(b"POKEMON EMER");
    payload[0x14] = 1;
    payload.extend_from_slice(save);
    bytes.extend_from_slice(&(payload.len() as u32).to_le_bytes());
    let crc = shark_port_checksum(&payload);
    bytes.extend_from_slice(&payload);
    bytes.extend_from_slice(&crc.to_le_bytes());
    bytes
}

#[test]
fn save_inspect_raw_save_reports_the_games_own_bytes_without_the_wrapper() {
    let temp = setup_temp_dir();
    let path = temp.child("emerald.sps");
    let save = emerald_fixture();
    fs::write(path.path(), shark_port_wrap(&save)).expect("sps fixture");
    let args = |extra: &[&str]| {
        let mut args = vec![
            "save",
            "inspect",
            path.to_str().unwrap(),
            "--game",
            "pokemon-emerald",
            "--json",
        ];
        args.extend_from_slice(extra);
        run_single_json_event(&args, 0)
    };

    let without = args(&[]);
    assert!(without["details"]["save_editor"]["raw_save"].is_null());
    let with = args(&["--raw-save"]);
    let hex = with["details"]["save_editor"]["raw_save"].as_str().unwrap();
    assert_eq!(hex.len(), save.len() * 2);
    let expected: String = save.iter().map(|byte| format!("{byte:02x}")).collect();
    assert_eq!(hex, expected);
}

#[test]
fn save_set_round_trips_a_shark_port_wrapper() {
    let temp = setup_temp_dir();
    let path = temp.child("emerald.sps");
    let wrapped = shark_port_wrap(&emerald_fixture());
    fs::write(path.path(), &wrapped).expect("sps fixture");

    let identify =
        run_single_json_event(&["save", "identify", path.to_str().unwrap(), "--json"], 0);
    let details = &identify["details"]["save_editor"];
    assert_eq!(details["save_size"], 131_072);
    assert_eq!(details["file_size"], wrapped.len());
    assert_eq!(details["container"]["kind"], "shark_port_save");
    let inspected = run_single_json_event(
        &[
            "save",
            "inspect",
            path.to_str().unwrap(),
            "--game",
            "pokemon-emerald",
            "--json",
        ],
        0,
    );
    assert_eq!(
        inspected["details"]["save_editor"]["raw_offset"],
        wrapped.len() - 131_072 - 4
    );
    assert_eq!(
        details["potential_format"],
        "Flash 128 KiB (Game Boy Advance)"
    );
    assert_eq!(details["potential_formats"][0]["id"], "gba_flash_128k");
    assert_eq!(details["document"]["identity"]["id"], "pokemon-emerald");
    assert!(
        details["document"]["warnings"]
            .as_array()
            .unwrap()
            .iter()
            .any(|warning| warning.as_str().unwrap().contains("SharkPortSave"))
    );

    let output = temp.child("edited.sps");
    let set = run_single_json_event(
        &[
            "save",
            "set",
            path.to_str().unwrap(),
            "trainer.money=777",
            "--output",
            output.to_str().unwrap(),
            "--json",
        ],
        0,
    );
    assert_eq!(set["status"], "succeeded");
    let edited = fs::read(output.path()).expect("edited sps");
    assert_eq!(edited.len(), wrapped.len());
    let payload_start = wrapped.len() - 4 - 0x20_000 - 0x1c;
    // The wrapper header (magic, strings, game info) survives verbatim.
    assert_eq!(
        edited[..payload_start + 0x1c],
        wrapped[..payload_start + 0x1c]
    );
    let get = run_single_json_event(
        &[
            "save",
            "get",
            output.to_str().unwrap(),
            "trainer.money",
            "--json",
        ],
        0,
    );
    assert_eq!(get["label"], "777");
}

#[test]
fn save_create_and_edit_super_mario_world() {
    let temp = setup_temp_dir();
    let source = temp.child("mario.srm");
    let edited = temp.child("mario-edited.srm");
    run_single_json_event(
        &[
            "save",
            "create",
            "--game",
            "super-mario-world",
            "--output",
            source.path().to_str().unwrap(),
            "--json",
        ],
        0,
    );
    let original = fs::read(source.path()).unwrap();
    assert_eq!(original.len(), 2048);
    run_single_json_event(
        &[
            "save",
            "set",
            source.path().to_str().unwrap(),
            "--output",
            edited.path().to_str().unwrap(),
            "slot_1.progress.exits_completed=96",
            "slot_1.events.event_000=true",
            "--json",
        ],
        0,
    );
    let output = fs::read(edited.path()).unwrap();
    assert_eq!(output[140], 96);
    assert_eq!(output[96], 0x80);
    assert_eq!(&output[..143], &output[429..572]);
    assert_eq!(fs::read(source.path()).unwrap(), original);
    run_single_json_event(
        &["save", "inspect", edited.path().to_str().unwrap(), "--json"],
        0,
    );
}

#[test]
fn save_set_reports_an_out_of_range_integer() {
    let temp = setup_temp_dir();
    let source = write_fixture(&temp);
    let report = run_single_json_event(
        &[
            "save",
            "set",
            source.to_str().unwrap(),
            "trainer.money=99999999999",
            "--dry-run",
            "--json",
        ],
        2,
    );
    assert!(report.to_string().contains("out of range"), "{report}");
}

#[test]
fn save_set_and_create_dry_run_carry_plan_fields_and_keep_preview() {
    let temp = setup_temp_dir();
    let save = write_fixture(&temp);
    let set_args = [
        "save",
        "set",
        save.to_str().unwrap(),
        "trainer.money=999999",
        "-n",
    ];
    let json_args: Vec<_> = set_args.iter().copied().chain(["--json"]).collect();
    let preview = run_single_json_event(&json_args, 0);
    assert_eq!(preview["details"]["dry_run"], true);
    assert_eq!(preview["details"]["writes"], serde_json::json!([]));
    assert_eq!(preview["details"]["downloads"], serde_json::json!([]));
    assert_eq!(preview["details"]["read_only"], true);
    assert!(preview["details"]["save_editor"]["result"].is_object());

    let human = String::from_utf8(command_stdout(&set_args, 0)).unwrap();
    assert!(human.contains("5000 -> 999999"), "{human}");

    let template = save.to_str().unwrap();
    let create = run_single_json_event(
        &["save", "create", "--template", template, "-n", "--json"],
        0,
    );
    assert_eq!(create["details"]["dry_run"], true);
    assert_eq!(create["details"]["read_only"], true);
    assert!(create["details"]["save_editor"].is_object());
}

#[test]
fn save_inspect_reports_integrity_failure_for_a_chosen_game_with_bad_checksums() {
    let temp = setup_temp_dir();
    let save = temp.child("badsum.sav");
    let mut bytes = emerald_fixture();
    for slot in 0..2 {
        for id in 0..14 {
            // Flip the stored section checksum in both slots.
            bytes[section_offset(slot, id) + 0xFF6] ^= 0xFF;
        }
    }
    fs::write(save.path(), &bytes).unwrap();
    let json = run_single_json_event(
        &[
            "save",
            "inspect",
            save.path().to_str().unwrap(),
            "--game",
            "pokemon-emerald",
            "--json",
        ],
        2,
    );
    assert_eq!(json["status"], "failed");
    let label = json["label"].as_str().unwrap();
    assert!(label.contains("integrity checks"), "{label}");
    assert!(!label.contains("no editor"), "{label}");
    assert!(!label.contains("validation failed:"), "{label}");
    assert!(!label.contains("pokemon-emerald"), "{label}");
    assert!(label.contains("Pokémon Emerald"), "{label}");
    assert_eq!(fs::read(save.path()).unwrap(), bytes);
}

#[test]
fn save_export_schema_requires_the_save_operand_as_a_usage_error() {
    for args in [
        vec!["save", "export-schema"],
        vec!["save", "export-schema", "--game", "pokemon-emerald"],
    ] {
        let assert = Command::cargo_bin("rom-weaver")
            .expect("binary")
            .args(&args)
            .assert()
            .code(2);
        let stderr = String::from_utf8_lossy(&assert.get_output().stderr).into_owned();
        assert!(stderr.contains("<SAVE>"), "{args:?}: {stderr}");
    }
    let help = command_stdout(&["save", "export-schema", "--help"], 0);
    let usage = String::from_utf8_lossy(&help)
        .lines()
        .find(|line| line.starts_with("Usage:"))
        .expect("usage line")
        .to_string();
    assert!(usage.contains("<SAVE>"), "{usage}");
}

#[test]
fn save_commands_accept_the_input_flag_like_a_positional_save() {
    let temp = setup_temp_dir();
    let source = temp.child("game.sav");
    fs::write(source.path(), emerald_fixture()).unwrap();
    let save = source.path().to_str().unwrap();
    let game = ["--game", "pokemon-emerald"];
    for (before, after) in [
        (vec!["save", "identify"], vec!["--json"]),
        (vec!["save", "inspect"], vec!["--json"]),
        (vec!["save", "export-schema"], vec!["--json"]),
        (vec!["save", "get"], vec!["trainer.money", "--json"]),
        (
            vec!["save", "set"],
            vec!["trainer.money=5", "trainer.coins=7", "-n", "--json"],
        ),
        (
            vec!["save", "convert"],
            vec!["--format", "raw", "-n", "--json"],
        ),
    ] {
        let selects_game = before[1] != "convert";
        let run = |input: &[&str]| {
            let mut args = [before.as_slice(), input, after.as_slice()].concat();
            if selects_game {
                args.extend(game);
            }
            let mut report = run_single_json_event(&args, 0);
            report.as_object_mut().unwrap().remove("elapsed_ms");
            report
        };
        let positional = run(&[save]);
        assert_eq!(run(&["-i", save]), positional, "{before:?}");
        assert_eq!(run(&["--input", save]), positional, "{before:?}");
    }
    let trailing = command_stdout(
        &[
            "save",
            "get",
            "trainer.money",
            "-i",
            save,
            "--game",
            "pokemon-emerald",
        ],
        0,
    );
    let positional = command_stdout(
        &[
            "save",
            "get",
            save,
            "trainer.money",
            "--game",
            "pokemon-emerald",
        ],
        0,
    );
    assert_eq!(trailing, positional);
}

#[test]
fn save_commands_refuse_both_input_forms_and_name_what_is_missing() {
    for (args, expected) in [
        (vec!["save", "identify"], "--input <SAVE>|FILE"),
        (vec!["save", "get", "a.sav"], "<FIELD>"),
        (vec!["save", "get", "-i", "a.sav"], "FIELD"),
        (vec!["save", "set", "a.sav"], "<FIELD=VALUE>"),
        (vec!["save", "set", "-i", "a.sav"], "FIELD=VALUE"),
        (vec!["save", "identify", "-i", "a.sav", "b.sav"], "not both"),
        (
            vec!["save", "export-schema", "-i", "a.sav", "b.sav"],
            "not both",
        ),
        (
            vec!["save", "get", "-i", "a.sav", "b.sav", "lives"],
            "not both",
        ),
        (
            vec!["save", "set", "-i", "a.sav", "b.sav", "lives=1"],
            "not both",
        ),
    ] {
        let assert = Command::cargo_bin("rom-weaver")
            .expect("binary")
            .args(&args)
            .assert()
            .code(2);
        let stderr = String::from_utf8_lossy(&assert.get_output().stderr).into_owned();
        assert!(stderr.contains(expected), "{args:?}: {stderr}");
        assert!(stderr.contains("Usage:"), "{args:?}: {stderr}");
    }
}

#[test]
fn save_set_names_a_mistyped_assignment_after_the_input_flag() {
    let assert = Command::cargo_bin("rom-weaver")
        .expect("binary")
        .args(["save", "set", "-i", "a.sav", "trainer.money", "999999"])
        .assert()
        .code(2);
    let stderr = String::from_utf8_lossy(&assert.get_output().stderr).into_owned();
    assert!(
        stderr.contains("`trainer.money` is not a FIELD=VALUE assignment"),
        "{stderr}"
    );
}

#[test]
fn save_man_pages_show_the_values_as_required() {
    for (command, value) in [("get", "FIELD"), ("set", "FIELD=VALUE")] {
        let page = command_stdout(&["man", "save", command], 0);
        let page = String::from_utf8_lossy(&page)
            .replace("\\fI", "")
            .replace("\\fR", "");
        assert!(page.contains(&format!("<{value}>")), "{page}");
        assert!(page.contains("[FILE]"), "{page}");
    }
}

/// A card whose first catalog file is a garbage Grandia save, followed by a valid Final Fantasy X save.
fn card_with_garbage_before_ffx() -> Vec<u8> {
    const GARBAGE: &str = "BESLES-50498G02";
    const FFX: &str = "BASLUS-20312FF090601";
    let mut valid: Vec<u8> = (0..0x64f8usize)
        .map(|index| (index * 31 + 7) as u8)
        .collect();
    for offset in [0x64f4, 0x1a] {
        valid[offset..offset + 2].copy_from_slice(&[0xa2, 0x25]);
    }
    ps2_fixtures::build(
        ps2_fixtures::Container::CardRaw,
        &[
            (GARBAGE, vec![(GARBAGE, vec![0x5a; 3000])]),
            (FFX, vec![(FFX, valid)]),
        ],
    )
}

#[test]
fn unselected_save_commands_read_the_directory_detection_chose() {
    let temp = setup_temp_dir();
    let path = temp.child("ffx.ps2");
    fs::write(path.path(), card_with_garbage_before_ffx()).expect("card fixture");
    let path = path.to_str().unwrap();
    let inspect = |extra: &[&str]| {
        let mut args = vec!["save", "inspect", path, "--json"];
        args.extend_from_slice(extra);
        run_single_json_event(&args, 0)["details"]["save_editor"]["raw_offset"].clone()
    };
    let unselected = inspect(&[]);
    let selected = inspect(&["--game", "final-fantasy-x-ps2"]);
    assert_eq!(unselected, selected);
    let identify = run_single_json_event(&["save", "identify", path, "--json"], 0);
    let details = &identify["details"]["save_editor"];
    assert_eq!(details["container"]["kind"], "ps2_memory_card");
    assert_eq!(details["save_size"], 0x64f8);
}

fn write_new_zelda_save(temp: &TempDir, name: &str) -> PathBuf {
    let path = temp.child(name).path().to_path_buf();
    run_single_json_event(
        &[
            "save",
            "create",
            "--game",
            "zelda-a-link-to-the-past",
            "--output",
            path.to_str().unwrap(),
            "--json",
        ],
        0,
    );
    path
}

fn save_field(save: &Path, field: &str) -> String {
    run_single_json_event(&["save", "get", save.to_str().unwrap(), field, "--json"], 0)["label"]
        .as_str()
        .unwrap()
        .to_string()
}

#[test]
fn save_set_writes_the_yes_no_and_choice_values_it_was_given() {
    let temp = setup_temp_dir();
    let mut source = write_new_zelda_save(&temp, "start.srm");
    // Each step edits the previous file, so every value has to flip a stored one.
    for (step, (assignment, expected)) in [
        ("slot_1.inventory.hookshot=YES", "true"),
        ("slot_1.inventory.hookshot=no", "false"),
        ("slot_1.inventory.hookshot=1", "true"),
        ("slot_1.inventory.hookshot=0", "false"),
        ("slot_1.inventory.hookshot=True", "true"),
        ("slot_1.inventory.hookshot=False", "false"),
        ("slot_1.inventory.bow=Silver_Bow", "silver_bow"),
        ("slot_1.inventory.bow=bow_and_arrows", "bow_and_arrows"),
    ]
    .into_iter()
    .enumerate()
    {
        let output = temp.child(format!("step-{step}.srm")).path().to_path_buf();
        run_single_json_event(
            &[
                "save",
                "set",
                source.to_str().unwrap(),
                assignment,
                "--output",
                output.to_str().unwrap(),
                "--json",
            ],
            0,
        );
        let field = assignment.split_once('=').unwrap().0;
        assert_eq!(save_field(&output, field), expected, "{assignment}");
        source = output;
    }
}

#[test]
fn save_set_refuses_an_unclear_value_and_writes_nothing() {
    let temp = setup_temp_dir();
    let source = write_new_zelda_save(&temp, "start.srm");
    let original = fs::read(&source).unwrap();
    for (assignment, code) in [
        ("slot_1.inventory.hookshot=maybe", "save_value_type_invalid"),
        ("slot_1.inventory.hookshot=2", "save_value_type_invalid"),
        ("slot_1.inventory.hookshot=", "save_value_type_invalid"),
        ("slot_1.inventory.bow=crossbow", "save_enum_invalid"),
        ("slot_1.resources.rupees=-1", "save_value_type_invalid"),
        ("=1", "save_edit_conflict"),
    ] {
        let report = run_single_json_event(
            &[
                "save",
                "set",
                source.to_str().unwrap(),
                assignment,
                "--json",
            ],
            2,
        );
        assert_eq!(
            report["details"]["save_editor"]["error"]["code"], code,
            "{assignment}: {report}"
        );
        assert_eq!(sorted_names(temp.path()), ["start.srm"], "{assignment}");
        assert_eq!(fs::read(&source).unwrap(), original);
    }
}

#[test]
fn save_set_names_each_new_edit_without_replacing_an_earlier_one() {
    let temp = setup_temp_dir();
    let source = write_new_zelda_save(&temp, "start.srm");
    let original = fs::read(&source).unwrap();
    for (rupees, output) in [
        ("11", "start-edited.srm"),
        ("22", "start-edited-1.srm"),
        ("33", "start-edited-2.srm"),
    ] {
        let report = run_single_json_event(
            &[
                "save",
                "set",
                source.to_str().unwrap(),
                &format!("slot_1.resources.rupees={rupees}"),
                "--json",
            ],
            0,
        );
        assert_eq!(report["status"], "succeeded");
        assert_eq!(
            save_field(&temp.child(output), "slot_1.resources.rupees"),
            rupees
        );
    }
    assert_eq!(
        save_field(&temp.child("start-edited.srm"), "slot_1.resources.rupees"),
        "11"
    );
    assert_eq!(
        sorted_names(temp.path()),
        [
            "start-edited-1.srm",
            "start-edited-2.srm",
            "start-edited.srm",
            "start.srm",
        ]
    );
    assert_eq!(fs::read(&source).unwrap(), original);
}

#[cfg(unix)]
#[test]
fn save_set_picks_another_name_when_a_broken_link_has_the_first() {
    let temp = setup_temp_dir();
    let source = write_new_zelda_save(&temp, "start.srm");
    let missing = temp.child("missing.srm").path().to_path_buf();
    std::os::unix::fs::symlink(&missing, temp.child("start-edited.srm").path()).unwrap();

    run_single_json_event(
        &[
            "save",
            "set",
            source.to_str().unwrap(),
            "slot_1.resources.rupees=11",
            "--force",
            "--json",
        ],
        0,
    );

    assert!(!missing.exists());
    assert_eq!(
        save_field(&temp.child("start-edited-1.srm"), "slot_1.resources.rupees"),
        "11"
    );
}

#[test]
fn save_set_refuses_a_save_it_cannot_read_and_writes_nothing() {
    let temp = setup_temp_dir();
    let unknown = vec![0xA5; 65_536];
    fs::write(temp.child("unknown.sav").path(), &unknown).unwrap();
    let mut damaged = alttp_fixture();
    // Break both copies of every slot, so there is no good copy to repair from.
    for byte in damaged.iter_mut().skip(0x10).step_by(0x500) {
        *byte ^= 0xFF;
    }
    fs::write(temp.child("damaged.srm").path(), &damaged).unwrap();

    for (name, game, contents, reason) in [
        ("unknown.sav", None, &unknown, "has no editor for this save"),
        (
            "damaged.srm",
            Some("zelda-a-link-to-the-past"),
            &damaged,
            "failed its integrity checks",
        ),
    ] {
        let save = temp.child(name).path().to_path_buf();
        let output = temp.child("edited.srm").path().to_path_buf();
        let mut args = vec![
            "save",
            "set",
            save.to_str().unwrap(),
            "slot_1.resources.rupees=999",
            "--output",
            output.to_str().unwrap(),
            "--json",
        ];
        if let Some(game) = game {
            args.extend(["--game", game]);
        }
        let report = run_single_json_event(&args, 2);
        let label = report["label"].as_str().unwrap();
        assert_eq!(report["status"], "failed", "{name}");
        assert_eq!(report["stage"], "recognize", "{name}");
        assert!(label.contains(reason), "{name}: {label}");
        assert_eq!(sorted_names(temp.path()), ["damaged.srm", "unknown.sav"]);
        assert_eq!(&fs::read(&save).unwrap(), contents);
    }
}

#[test]
fn save_set_refuses_a_folder_as_its_output_and_keeps_what_is_inside() {
    let temp = setup_temp_dir();
    let source = write_new_zelda_save(&temp, "start.srm");
    let folder = temp.child("saves").path().to_path_buf();
    fs::create_dir(&folder).unwrap();
    fs::write(folder.join("other.srm"), b"another save").unwrap();
    let report = run_single_json_event(
        &[
            "save",
            "set",
            source.to_str().unwrap(),
            "slot_1.resources.rupees=999",
            "--output",
            folder.to_str().unwrap(),
            "--force",
            "--json",
        ],
        1,
    );
    assert_eq!(report["status"], "failed");
    assert_eq!(sorted_names(temp.path()), ["saves", "start.srm"]);
    assert_eq!(sorted_names(&folder), ["other.srm"]);
    assert_eq!(fs::read(folder.join("other.srm")).unwrap(), b"another save");
}

#[test]
fn save_set_leaves_only_the_finished_file_beside_the_source() {
    let temp = setup_temp_dir();
    let source = write_new_zelda_save(&temp, "start.srm");
    let output = temp.child("done.srm").path().to_path_buf();
    for (rupees, force) in [("5", None), ("6", Some("--force"))] {
        let assignment = format!("slot_1.resources.rupees={rupees}");
        let mut args = vec![
            "save",
            "set",
            source.to_str().unwrap(),
            &assignment,
            "--output",
            output.to_str().unwrap(),
            "--json",
        ];
        args.extend(force);
        run_single_json_event(&args, 0);
        assert_eq!(save_field(&output, "slot_1.resources.rupees"), rupees);
        assert_eq!(sorted_names(temp.path()), ["done.srm", "start.srm"]);
    }
}

#[cfg(unix)]
#[test]
fn save_force_writes_through_links_to_the_linked_save() {
    let temp = setup_temp_dir();
    let source = write_new_zelda_save(&temp, "start.srm");
    let force = |output: &std::path::Path, rupees: &str| {
        let assignment = format!("slot_1.resources.rupees={rupees}");
        run_single_json_event(
            &[
                "save",
                "set",
                source.to_str().unwrap(),
                &assignment,
                "--output",
                output.to_str().unwrap(),
                "--force",
                "--json",
            ],
            0,
        );
    };

    let linked = temp.child("linked.srm").path().to_path_buf();
    let symlink = temp.child("symlink.srm").path().to_path_buf();
    fs::copy(&source, &linked).unwrap();
    std::os::unix::fs::symlink(&linked, &symlink).unwrap();
    force(&symlink, "5");
    assert!(symlink.is_symlink());
    assert_eq!(save_field(&linked, "slot_1.resources.rupees"), "5");

    let shared = temp.child("shared.srm").path().to_path_buf();
    fs::hard_link(&linked, &shared).unwrap();
    force(&shared, "6");
    assert_eq!(save_field(&linked, "slot_1.resources.rupees"), "6");

    let missing = temp.child("missing.srm").path().to_path_buf();
    let dangling = temp.child("dangling.srm").path().to_path_buf();
    std::os::unix::fs::symlink(&missing, &dangling).unwrap();
    force(&dangling, "7");
    assert!(dangling.is_symlink());
    assert_eq!(save_field(&missing, "slot_1.resources.rupees"), "7");

    assert_eq!(
        sorted_names(temp.path()),
        [
            "dangling.srm",
            "linked.srm",
            "missing.srm",
            "shared.srm",
            "start.srm",
            "symlink.srm"
        ]
    );
}

#[test]
fn save_create_stdout_matches_file_output_and_writes_no_dash_file() {
    let temp = setup_temp_dir();
    let output = temp.child("fresh.srm");
    let run = |target: &str, extra: &[&str], code: i32| {
        Command::cargo_bin("rom-weaver")
            .expect("binary")
            .current_dir(temp.path())
            .args([
                "save",
                "create",
                "--game",
                "super-mario-world",
                "slot_1.progress.exits_completed=1",
                "-o",
                target,
            ])
            .args(extra)
            .assert()
            .code(code)
            .get_output()
            .clone()
    };
    run(output.path().to_str().expect("path"), &[], 0);
    assert_eq!(
        run("-", &[], 0).stdout,
        fs::read(output.path()).expect("file output")
    );
    assert!(run("-", &["--dry-run"], 2).stdout.is_empty());
    assert!(!temp.child("-").path().exists());
}

#[test]
fn save_set_writes_an_explicit_output_when_the_values_already_match() {
    let temp = setup_temp_dir();
    let save = write_fixture(&temp);
    let output = temp.child("out.sav");
    let args = |target: &Path, extra: &[&'static str]| -> Vec<String> {
        [
            "save",
            "set",
            save.to_str().expect("save path"),
            "trainer.money=5000",
            "-o",
            target.to_str().expect("output path"),
            "--json",
        ]
        .into_iter()
        .chain(extra.iter().copied())
        .map(str::to_owned)
        .collect()
    };
    let run = |target: &Path, extra: &[&'static str], code: i32| {
        let args = args(target, extra);
        run_single_json_event(&args.iter().map(String::as_str).collect::<Vec<_>>(), code)
    };

    let set = run(output.path(), &[], 0);
    assert_eq!(
        set["details"]["save_editor"]["result"]["preview"]["changed"],
        false
    );
    assert_emitted_file(&set, output.path(), Some("game-save"));
    assert_eq!(
        fs::read(output.path()).expect("output"),
        fs::read(&save).expect("source")
    );

    // The output rules are the ones a changed save has.
    fs::write(output.path(), b"keep").expect("occupied");
    run(output.path(), &[], 1);
    assert_eq!(fs::read(output.path()).expect("kept"), b"keep");
    run(output.path(), &["--force"], 0);
    assert_eq!(fs::read(output.path()).expect("output"), emerald_fixture());
    let source = run(&save, &["--force"], 1);
    assert_eq!(source["details"]["error"]["code"], "save_output_is_source");

    // Without an output there is nothing to copy.
    let before = fs::read_dir(temp.path()).expect("dir").count();
    command_stdout(
        &[
            "save",
            "set",
            save.to_str().expect("save path"),
            "trainer.money=5000",
        ],
        0,
    );
    assert_eq!(fs::read_dir(temp.path()).expect("dir").count(), before);
}

#[test]
fn a_vmu_card_with_two_games_lists_both_and_defaults_to_marvel() {
    let temp = setup_temp_dir();
    let path = temp.child("card.bin");
    let card = vmu_fixtures::card(&[
        (b"SONICADV_INT", vmu_fixtures::sonic()),
        (b"MVLVSCP2_SYS", vmu_fixtures::marvel()),
    ]);
    fs::write(path.path(), card).expect("card fixture");

    let identify = run_single_json_event(
        &["save", "identify", path.path().to_str().unwrap(), "--json"],
        0,
    );
    let candidates = identify["details"]["save_editor"]["recognition"]["candidates"]
        .as_array()
        .expect("candidates");
    let games: Vec<&str> = candidates
        .iter()
        .map(|candidate| candidate["identity"]["id"].as_str().unwrap())
        .collect();
    assert_eq!(
        games,
        ["marvel-vs-capcom-2-new-age-of-heroes", "sonic-adventure"]
    );
    assert_eq!(save_field(path.path(), "level"), "5");
}
