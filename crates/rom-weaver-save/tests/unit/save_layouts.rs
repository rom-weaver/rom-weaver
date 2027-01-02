//! Reading, editing, and writing the save layouts that are compressed, wrapped, or on a card.

use super::container::{SaveContainer, SaveContainerKind, unwrap_save_container};
use super::convert::{SaveConversion, SaveConvertInput, SaveConvertOptions, SaveLayout};
use super::gamecube_card::{self, test_support};
use super::ps2_container::{self, Ps2Directory};
use super::ps2_fixtures::{self, Container};
use super::schema::{GameDefinition, SchemaSaveHandler, test_controller_pak};
use super::{SaveDetectionInput, SaveGameRegistry, SaveSystem, convert_save, lzari, ps2_archive};
use rom_weaver_core::Result;
use rom_weaver_core::codecs::{encode_zlib, encode_zstd};

const KIB: usize = 1024;
const PRODUCT: &[u8; 20] = b"BASLUS-00213TEKKEN-2";

const MAX_EXPORT: &[u8] = include_bytes!("../fixtures/saves/ps2-export.max");
const CBS_EXPORT: &[u8] = include_bytes!("../fixtures/saves/ps2-export.cbs");
const SPS_EXPORT: &[u8] = include_bytes!("../fixtures/saves/ps2-export.sps");
const EXPORTED_DIRECTORY: &str = "BASLUS-99999TEST";

/// Bytes with no repeated run, so a misplaced or cut region never compares equal.
fn pattern(size: usize, seed: u32) -> Vec<u8> {
    (0..size as u32)
        .map(|index| (index.wrapping_mul(0x9e37_79b1).wrapping_add(seed) >> 13) as u8 | 1)
        .collect()
}

fn unwrap(bytes: &[u8]) -> (SaveContainer, Vec<u8>) {
    unwrap_save_container(bytes).expect("a container")
}

/// Checks that an untouched save gives back the same file and that an edit survives a reopen.
fn assert_round_trip(file: &[u8], kind: SaveContainerKind, save: &[u8]) -> Vec<u8> {
    let (container, inner) = unwrap(file);
    assert_eq!(container.kind(), kind);
    assert!(inner == save, "{}: the raw save differs", kind.id());
    assert!(
        container.wrap(&inner).unwrap() == file,
        "{}: an untouched save must not change its file",
        kind.id()
    );
    let mut edited = inner;
    let last = edited.len() - 1;
    edited[last] ^= 0x5a;
    let output = container.wrap(&edited).unwrap();
    let (reopened, reread) = unwrap(&output);
    assert_eq!(reopened.kind(), kind);
    assert!(reread == edited, "{}: the edit was lost", kind.id());
    output
}

fn convert(name: &str, bytes: &[u8], options: &SaveConvertOptions<'_>) -> Result<SaveConversion> {
    convert_save(&[SaveConvertInput { name, bytes }], options)
}

fn to(target: SaveLayout) -> SaveConvertOptions<'static> {
    SaveConvertOptions::new(target)
}

fn for_core(system: SaveSystem) -> SaveConvertOptions<'static> {
    SaveConvertOptions {
        system: Some(system),
        ..to(SaveLayout::Retroarch)
    }
}

fn suffixes(conversion: &SaveConversion) -> Vec<&str> {
    let outputs = conversion.outputs.iter();
    outputs.map(|output| output.suffix.as_str()).collect()
}

fn error_code(result: Result<SaveConversion>) -> String {
    let error = result.expect_err("conversion must fail");
    error.code().expect("coded error").to_string()
}

fn rzip(save: &[u8], version: u8, chunk_size: usize) -> Vec<u8> {
    let mut file = b"#RZIPv".to_vec();
    file.extend([version, b'#']);
    file.extend((chunk_size as u32).to_le_bytes());
    file.extend((save.len() as u64).to_le_bytes());
    for chunk in save.chunks(chunk_size) {
        let packed = if version == 1 {
            encode_zlib(chunk, 6).unwrap()
        } else {
            encode_zstd(chunk, 3).unwrap()
        };
        file.extend((packed.len() as u32).to_le_bytes());
        file.extend(packed);
    }
    file
}

#[test]
fn a_retroarch_compressed_save_is_edited_in_its_own_compression() {
    let save = pattern(40 * KIB, 1);
    for version in [1, 2] {
        let output = assert_round_trip(
            &rzip(&save, version, 16 * KIB),
            SaveContainerKind::RetroArchCompressed,
            &save,
        );
        assert_eq!(output[6], version);
        assert_eq!(output[8..12], 0x4000u32.to_le_bytes());
    }
}

#[test]
fn a_damaged_retroarch_header_or_chunk_is_not_a_container() {
    let good = rzip(&pattern(4 * KIB, 2), 1, 1024);
    let cut = good[..good.len() - 1].to_vec();
    let mut unknown_version = good.clone();
    unknown_version[6] = 3;
    let mut no_chunk_size = good.clone();
    no_chunk_size[8..12].fill(0);
    let mut huge = good.clone();
    huge[12..20].copy_from_slice(&u64::MAX.to_le_bytes());
    let mut bad_data = good;
    bad_data[30] ^= 0xff;
    for file in [cut, unknown_version, no_chunk_size, huge, bad_data] {
        assert!(unwrap_save_container(&file).is_none());
    }
}

fn nocash(method: u32, sizes: &[u32], data: &[u8]) -> Vec<u8> {
    let mut file = b"NocashGbaBackupMediaSavDataFile\x1a".to_vec();
    file.resize(0x40, 0);
    file.extend(b"SRAM");
    file.extend(method.to_le_bytes());
    for size in sizes {
        file.extend(size.to_le_bytes());
    }
    file.extend(data);
    file
}

#[test]
fn a_nocash_save_is_read_stored_and_packed() {
    let save = pattern(512, 3);
    let stored = nocash(0, &[512], &[save.as_slice(), b"tail"].concat());
    let output = assert_round_trip(&stored, SaveContainerKind::NoCashGba, &save);
    assert!(output.ends_with(b"tail"));

    // Two literals, a short run of five, a long run of 300, then the end.
    let packed = [2, 0xaa, 0xbb, 0x85, 0x11, 0x80, 0xff, 0x2c, 0x01, 0];
    let unpacked = [&[0xaa, 0xbb][..], &[0x11; 5], &[0xff; 300]].concat();
    let file = nocash(
        1,
        &[packed.len() as u32, 307],
        &[&packed[..], b"tail"].concat(),
    );
    let output = assert_round_trip(&file, SaveContainerKind::NoCashGba, &unpacked);
    assert_eq!(output[..0x44], file[..0x44]);
    assert_eq!(output[0x44..0x4c], [0, 0, 0, 0, 0x33, 1, 0, 0]);
    assert_eq!(output.len(), 0x4c + 307 + 4);
    assert!(output.ends_with(b"tail"));
}

#[test]
fn a_damaged_nocash_save_is_not_a_container() {
    let no_end = nocash(1, &[2, 1], &[1, 0xaa]);
    let too_long = nocash(1, &[3, 4], &[0x85, 0x11, 0]);
    let too_short = nocash(1, &[3, 6], &[0x85, 0x11, 0]);
    let cut_run = nocash(1, &[2, 300], &[0x80, 0xff]);
    let past_the_end = nocash(0, &[8], &[1, 2, 3]);
    let empty = nocash(0, &[0], &[]);
    let unknown_method = nocash(2, &[1, 1], &[0]);
    let mut wrong_block = nocash(0, &[2], &[1, 2]);
    wrong_block[0x40..0x44].copy_from_slice(b"XRAM");
    for file in [
        wrong_block,
        no_end,
        too_long,
        too_short,
        cut_run,
        past_the_end,
        empty,
        unknown_method,
    ] {
        assert!(unwrap_save_container(&file).is_none());
    }
}

#[test]
fn action_replay_ds_headers_unwrap_to_the_raw_save() {
    let save = pattern(64 * KIB, 4);
    let mut first = b"ARDS000000000001".to_vec();
    first.resize(500, 0x20);
    first.extend(&save);
    assert_round_trip(&first, SaveContainerKind::ActionReplayDs, &save);
    assert!(unwrap(&first).0.warnings().is_empty());
    let (cut, _) = unwrap(&first[..first.len() - 1]);
    assert!(cut.warnings()[0].contains("cut short"));

    let mut second = vec![0u8; 0xa4];
    second[0xa1..0xa4].copy_from_slice(&[0x00, 0x01, 0xc0]);
    second.extend(&save);
    assert_round_trip(&second, SaveContainerKind::ActionReplayDs, &save);

    second.push(0);
    assert!(
        unwrap_save_container(&second).is_none(),
        "the size must fit"
    );
    assert!(unwrap_save_container(&first[..500]).is_none());
}

fn ps1_save(blocks: usize, seed: u32) -> Vec<u8> {
    let mut save = pattern(blocks * 8 * KIB, seed);
    save[..2].copy_from_slice(b"SC");
    save
}

fn ps1_frame(blocks: usize) -> Vec<u8> {
    let mut frame = vec![0u8; 128];
    frame[0] = 0x51;
    frame[4..8].copy_from_slice(&((blocks * 8 * KIB) as u32).to_le_bytes());
    frame[8..10].fill(0xff);
    frame[0x0a..0x1e].copy_from_slice(PRODUCT);
    frame
}

#[test]
fn a_single_playstation_save_opens_as_a_card() {
    let save = ps1_save(2, 5);
    let mcs = [ps1_frame(2), save.clone()].concat();
    let mut action_replay = PRODUCT.to_vec();
    action_replay.resize(54, 0);
    action_replay.extend(&save);
    for (file, kind, header) in [
        (mcs, SaveContainerKind::Ps1SingleSave, 128),
        (action_replay, SaveContainerKind::Ps1ActionReplay, 54),
    ] {
        let (container, card) = unwrap(&file);
        assert_eq!(container.kind(), kind);
        assert_eq!(card.len(), 128 * KIB);
        assert_eq!(card[0x8a..0x9e], *PRODUCT);
        assert!(card[8 * KIB..24 * KIB] == save);
        assert!(container.wrap(&card).unwrap() == file);
        let mut edited = card;
        edited[9 * KIB] ^= 0x5a;
        let output = container.wrap(&edited).unwrap();
        assert_eq!(output[..header], file[..header]);
        assert_eq!(output[header + KIB], file[header + KIB] ^ 0x5a);
    }
}

#[test]
fn a_file_without_whole_playstation_blocks_is_not_a_single_save() {
    let mut cut = [ps1_frame(1), ps1_save(1, 6)].concat();
    cut.pop();
    let no_magic = [ps1_frame(1), pattern(8 * KIB, 6)].concat();
    let too_long = [ps1_frame(1), ps1_save(16, 6)].concat();
    let header_only = ps1_frame(0);
    for file in [cut, no_magic, too_long, header_only] {
        assert!(unwrap_save_container(&file).is_none());
    }
}

fn ps1_card(saves: &[(usize, Vec<usize>)]) -> Vec<u8> {
    let mut card = pattern(128 * KIB, 7);
    card[..2].copy_from_slice(b"MC");
    for block in 1..16 {
        card[block * 128..][..128].fill(0);
        card[block * 128] = 0xa0;
    }
    for (number, blocks) in saves {
        for (index, block) in blocks.iter().enumerate() {
            let link = blocks
                .get(index + 1)
                .map_or(0xffff, |next| *next as u16 - 1);
            let frame = &mut card[block * 128..][..128];
            frame[0] = if index == 0 { 0x51 } else { 0x52 };
            frame[8..10].copy_from_slice(&link.to_le_bytes());
            frame[0x0a..0x1e].copy_from_slice(format!("BASLUS-0000{number}SAVE    ").as_bytes());
        }
        card[blocks[0] * 8 * KIB..][..2].copy_from_slice(b"SC");
    }
    card
}

#[test]
fn a_playstation_card_splits_into_its_saves_in_block_order() {
    let card = ps1_card(&[(1, vec![3, 1]), (2, vec![5])]);
    let block = |index: usize| &card[index * 8 * KIB..][..8 * KIB];
    let singles = convert("card.mcr", &card, &to(SaveLayout::Mcs)).unwrap();
    assert_eq!(
        suffixes(&singles),
        ["-BASLUS-00001SAVE.mcs", "-BASLUS-00002SAVE.mcs"]
    );
    assert!(singles.outputs[0].bytes == [&card[3 * 128..][..128], block(3), block(1)].concat());
    assert!(singles.outputs[1].bytes == [&card[5 * 128..][..128], block(5)].concat());

    let signed = convert("card.mcr", &card, &to(SaveLayout::Psv)).unwrap();
    let (container, _) = unwrap(&signed.outputs[0].bytes);
    assert_eq!(container.kind(), SaveContainerKind::Ps3Psv);
    assert!(container.warnings().is_empty(), "the signature must match");
    assert_eq!(
        signed.outputs[0].bytes[0x64..0x78],
        card[3 * 128 + 0x0a..][..20]
    );
    assert!(signed.outputs[0].bytes[0x84..] == [block(3), block(1)].concat());
}

#[test]
fn one_playstation_save_converts_between_every_layout() {
    let mcs = [ps1_frame(2), ps1_save(2, 8)].concat();
    let psv = convert("a.mcs", &mcs, &to(SaveLayout::Psv)).unwrap();
    assert_eq!(suffixes(&psv), [".psv"]);
    assert!(psv.warnings.is_empty(), "{:?}", psv.warnings);
    let back = convert("a.psv", &psv.outputs[0].bytes, &to(SaveLayout::Mcs)).unwrap();
    assert!(back.outputs[0].bytes[128..] == mcs[128..]);
    assert_eq!(back.outputs[0].bytes[0x0a..0x1e], *PRODUCT);
    let card = convert("a.mcs", &mcs, &to(SaveLayout::Raw)).unwrap();
    assert_eq!(suffixes(&card), [".mcr"]);
    assert_eq!(card.warnings.len(), 1);
    let again = convert("a.mcr", &card.outputs[0].bytes, &to(SaveLayout::Mcs)).unwrap();
    assert!(again.outputs[0].bytes[128..] == mcs[128..]);
}

#[test]
fn an_empty_or_looping_playstation_card_has_no_saves() {
    for saves in [vec![], vec![(1, vec![2, 3, 2])]] {
        assert_eq!(
            error_code(convert("card.mcr", &ps1_card(&saves), &to(SaveLayout::Mcs))),
            "save_convert_no_saves"
        );
    }
}

#[test]
fn a_nintendo_64_dexdrive_file_holds_controller_paks() {
    let pak = test_controller_pak(&[("NSMJ", &[5])]);
    let mut file = b"123-456-STD".to_vec();
    file.resize(0x1040, 0);
    file.extend(&pak);
    assert_round_trip(&file, SaveContainerKind::N64DexDrive, &pak);
    let raw = convert("a.n64", &file, &to(SaveLayout::Raw)).unwrap();
    assert_eq!(suffixes(&raw), [".mpk"]);
    let combined = convert("a.n64", &file, &to(SaveLayout::N64Srm)).unwrap();
    assert!(combined.outputs[0].bytes[0x800..][..32 * KIB] == pak);
    assert_eq!(
        error_code(convert("a.n64", &file, &for_core(SaveSystem::Snes))),
        "save_convert_system_mismatch"
    );

    // The file DexDrive's own software writes has room for four paks.
    let paks = pak.repeat(4);
    file.extend(pak.repeat(3));
    assert_round_trip(&file, SaveContainerKind::N64DexDrive, &paks);
    let combined = convert("a.n64", &file, &to(SaveLayout::N64Srm)).unwrap();
    assert!(combined.outputs[0].bytes[0x800..][..128 * KIB] == paks);
    file.pop();
    assert!(unwrap_save_container(&file).is_none());
}

#[test]
fn a_cut_wrapper_is_an_error_and_not_a_raw_save() {
    for magic in [
        &b"\x0d\0\0\0SharkPortSave"[..],
        b"123-456-STD",
        b"#RZIPv\x01#",
        b"GCSAVE",
    ] {
        let mut file = pattern(32 * KIB, 82);
        file[..magic.len()].copy_from_slice(magic);
        assert_eq!(
            error_code(convert("a.sav", &file, &to(SaveLayout::Raw))),
            "save_convert_source_damaged"
        );
    }
    let unfinished = rzip(&[], 1, 64 * KIB);
    let mut cut_card = [ps1_frame(5), ps1_save(5, 92)].concat();
    cut_card.truncate(128 + 16 * KIB);
    let mut action_replay = PRODUCT.to_vec();
    action_replay.resize(54, 0);
    action_replay.extend(&ps1_save(1, 93)[..5000]);
    let dsv = convert("a.sav", &pattern(8 * KIB, 94), &to(SaveLayout::Dsv)).unwrap();
    let cut_dsv = &dsv.outputs[0].bytes[..8 * KIB + 60];
    let mut gsv = vec![0u8; 0x430 + KIB];
    gsv[0x42c..0x430].copy_from_slice(b"xV4\x12");
    for file in [
        &unfinished,
        &cut_card,
        &action_replay,
        cut_dsv,
        &gsv,
        &MAX_EXPORT[..MAX_EXPORT.len() / 2],
        &CBS_EXPORT[..CBS_EXPORT.len() / 2],
        &SPS_EXPORT[..SPS_EXPORT.len() / 2],
    ] {
        let code = error_code(convert("a.sav", file, &to(SaveLayout::Raw)));
        assert_eq!(code, "save_convert_source_damaged");
    }
    let dexdrive = [&b"123-456-STD"[..], &[0; 501]].concat();
    let code = error_code(convert("a.n64", &dexdrive, &to(SaveLayout::N64Srm)));
    assert_eq!(code, "save_convert_source_damaged");
    // A formatted card with no save on it has no raw form either.
    let empty = ps2_fixtures::build(Container::CardEcc, &[]);
    let code = error_code(convert("a.ps2", &empty, &to(SaveLayout::Raw)));
    assert_eq!(code, "save_convert_source_unsupported");
}

#[test]
fn a_whole_console_card_has_no_raw_form() {
    const PS2_MAGIC: &[u8] = b"Sony PS2 Memory Card Format ";
    // A sound blank 8 MiB card, then magic-only cards: 8 MiB, 16 MiB, and 16 MiB with spare bytes.
    let mut cards = vec![ps2_fixtures::build(Container::CardEcc, &[])];
    for size in [8192 * KIB, 16384 * KIB, 16896 * KIB] {
        let mut card = vec![0u8; size];
        card[..PS2_MAGIC.len()].copy_from_slice(PS2_MAGIC);
        cards.push(card);
    }
    // A formatted VMU: 16 0x55 bytes open the last block, then the FAT and directory places.
    let mut vmu = vec![0u8; 128 * KIB];
    let root = 255 * 512;
    vmu[root..root + 16].fill(0x55);
    for (offset, block) in [(0x46, 254u16), (0x48, 1), (0x4a, 253), (0x4c, 13)] {
        vmu[root + offset..root + offset + 2].copy_from_slice(&block.to_le_bytes());
    }
    cards.push(vmu);
    for card in &cards {
        let code = error_code(convert("a.bin", card, &to(SaveLayout::Raw)));
        // An 8 MiB card without spare bytes is read as a PlayStation 2 card, and this one is blank.
        let expected = if card.len() == 8192 * KIB {
            "save_convert_source_damaged"
        } else {
            "save_convert_source_unsupported"
        };
        assert_eq!(code, expected, "{} bytes", card.len());
    }
}

#[test]
fn a_gba_flash_save_of_vmu_size_still_converts() {
    // The second one is a flash test pattern, whose 0x55 bytes cover the VMU root magic.
    for flash in [pattern(128 * KIB, 71), vec![0x55; 128 * KIB]] {
        let converted = convert("a.sav", &flash, &to(SaveLayout::Raw)).unwrap();
        assert_eq!(converted.outputs[0].bytes, flash);
    }
}

#[test]
fn an_eeprom_snapshot_converts_to_the_games_byte_order_and_back() {
    let save = pattern(512, 7);
    let mut gsv = vec![0u8; 0x430];
    gsv[0x1c] = 3;
    gsv[0x42c..].copy_from_slice(b"xV4\x12");
    gsv.extend(save.chunks_exact(8).flat_map(|block| block.iter().rev()));

    let core = convert("a.gsv", &gsv, &for_core(SaveSystem::Gba)).unwrap();
    assert_eq!(core.outputs[0].bytes, save);

    let options = SaveConvertOptions {
        template: Some(&gsv),
        ..to(SaveLayout::Gsv)
    };
    let back = convert("a.srm", &save, &options).unwrap();
    assert_eq!(back.outputs[0].bytes, gsv);
}

/// A `.sps` with empty title, date, and notes strings, checksummed as mGBA's `sharkport.c` does.
fn shark_port(data: &[u8]) -> Vec<u8> {
    let payload = [&[0u8; 0x1c][..], data].concat();
    let checksum = payload.iter().fold(0u32, |sum, byte| {
        sum.wrapping_add((i32::from(*byte as i8) << (sum % 24)) as u32)
    });
    let mut file = 13u32.to_le_bytes().to_vec();
    file.extend_from_slice(b"SharkPortSave");
    file.extend_from_slice(&0x000f_0000u32.to_le_bytes());
    file.extend_from_slice(&[0; 12]);
    file.extend_from_slice(&(payload.len() as u32).to_le_bytes());
    file.extend_from_slice(&payload);
    file.extend_from_slice(&checksum.to_le_bytes());
    file
}

#[test]
fn an_eeprom_shark_port_save_converts_to_the_games_byte_order_and_back() {
    for size in [512, 8 * KIB] {
        let save = pattern(size, 7);
        let stored: Vec<u8> = save
            .chunks_exact(8)
            .flat_map(|block| block.iter().rev().copied())
            .collect();
        let sps = shark_port(&stored);

        let out = convert("a.sps", &sps, &to(SaveLayout::Raw)).unwrap();
        assert_eq!(out.outputs[0].bytes, save);
        let options = SaveConvertOptions {
            template: Some(&sps),
            ..to(SaveLayout::Sps)
        };
        let back = convert("a.sav", &save, &options).unwrap();
        assert_eq!(back.outputs[0].bytes, sps);

        // An edit changes its own byte and the checksum, nothing else.
        let (container, mut inner) = unwrap_save_container(&sps).unwrap();
        inner[8] ^= 0xff;
        let mut edited = stored;
        edited[15] ^= 0xff;
        assert_eq!(container.wrap(&inner).unwrap(), shark_port(&edited));
    }
}

#[test]
fn a_shark_port_template_sets_the_size_of_the_save_it_takes() {
    let save = pattern(32 * KIB, 8);
    let same = shark_port(&save);
    let padded = shark_port(&[&save[..], &[0xff; 32 * KIB]].concat());
    for (template, warnings) in [(same, 0), (padded, 1)] {
        let options = SaveConvertOptions {
            template: Some(&template),
            ..to(SaveLayout::Sps)
        };
        let out = convert("a.sav", &save, &options).unwrap();
        assert_eq!(out.outputs[0].bytes, template);
        assert_eq!(out.warnings.len(), warnings);
    }
}

#[test]
fn a_clock_record_is_kept_by_an_edit_and_dropped_by_a_wrapper() {
    // Ten 32-bit registers and a timestamp, or mGBA's seven clock digits, control, and timestamp.
    let game_boy = [[59, 0, 0, 0].repeat(10), vec![0x80, 0x25, 0x2d, 0x67]].concat();
    let long_game_boy = [game_boy.clone(), vec![0; 4]].concat();
    let gba = [
        0x26, 0x12, 0x25, 5, 0x13, 0x45, 0x59, 0x40, 0x80, 0x25, 0x2d, 0x67, 0, 0, 0, 0,
    ];
    for (size, clock) in [
        (32 * KIB, &game_boy[..]),
        (32 * KIB, &long_game_boy),
        (128 * KIB, &gba),
    ] {
        let save = pattern(size, 9);
        let file = [&save, clock].concat();
        let output = assert_round_trip(&file, SaveContainerKind::ClockRecord, &save);
        assert_eq!(output[size..], file[size..]);
        let copy = convert("a.srm", &file, &to(SaveLayout::Raw)).unwrap();
        assert!(copy.outputs[0].bytes == file);
        assert!(copy.warnings.is_empty());
        let core = convert("a.srm", &file, &for_core(SaveSystem::Gba)).unwrap();
        assert!(core.outputs[0].bytes == save);
        assert!(core.warnings[0].contains("clock"));
    }
    // Neither another size nor a tail that is no clock is one.
    for tail in [vec![0; 17], vec![0xff; 16], vec![0xff; 48]] {
        assert!(unwrap_save_container(&[vec![0; 32 * KIB], tail].concat()).is_none());
    }
}

fn gci(code: &[u8; 6], name: &str, blocks: usize, seed: u32) -> Vec<u8> {
    let mut file = pattern(0x40 + blocks * 0x2000, seed);
    file[..0x40].fill(0);
    file[..6].copy_from_slice(code);
    file[6] = 0xff;
    file[8..8 + name.len()].copy_from_slice(name.as_bytes());
    file[0x2c..0x34].copy_from_slice(&[1, 2, 3, 4, 5, 6, 7, 8]);
    file[0x38..0x3a].copy_from_slice(&(blocks as u16).to_be_bytes());
    file[0x3a..0x3c].fill(0xff);
    file
}

/// A GameCube GameShark `.gcs` file of `save`, a `.gci`.
fn gcs(save: &[u8]) -> Vec<u8> {
    let mut file = b"GCSAVE".to_vec();
    file.resize(0x110, 0);
    file.extend(&save[..0x40]);
    file[0x110 + 0x39] = 1;
    file.extend(&save[0x40..]);
    file
}

#[test]
fn gamecube_device_files_open_as_a_gci() {
    let save = gci(b"GZLE01", "gczelda", 3, 11);
    let game_shark = gcs(&save);
    assert_round_trip(&game_shark, SaveContainerKind::GameCubeGameShark, &save);

    let mut max_drive = b"DATELGC_SAVE".to_vec();
    max_drive.resize(0x80, 0);
    max_drive.extend(&save[..0x40]);
    max_drive[0x80 + 6..0x80 + 8].reverse();
    for pair in max_drive[0x80 + 0x2c..].chunks_exact_mut(2) {
        pair.reverse();
    }
    max_drive.extend(&save[0x40..]);
    assert_round_trip(&max_drive, SaveContainerKind::GameCubeMaxDrive, &save);
    for file in [&game_shark, &max_drive] {
        let converted = convert("a.sav", file, &to(SaveLayout::Gci)).unwrap();
        assert_eq!(suffixes(&converted), [".gci"]);
        assert!(converted.outputs[0].bytes == save);
        assert!(unwrap_save_container(&file[..file.len() - 1]).is_none());
    }
}

#[test]
fn a_gamecube_card_gives_every_save_as_a_gci() {
    let files = vec![
        gci(b"GZLE01", "gczelda", 3, 12),
        gci(b"GMPE01", "MarioParty", 2, 13),
        gci(b"GMPE01", "MARIOPARTY", 1, 14),
    ];
    let card = test_support::card(&files);
    let converted = convert("card.raw", &card, &to(SaveLayout::Gci)).unwrap();
    assert_eq!(converted.source, "GameCube memory card");
    assert_eq!(
        suffixes(&converted),
        [
            "-GZLE-gczelda.gci",
            "-GMPE-MarioParty.gci",
            "-GMPE-MARIOPARTY-2.gci"
        ]
    );
    for (output, file) in converted.outputs.iter().zip(&files) {
        assert!(output.bytes[0x40..] == file[0x40..]);
        assert_eq!(output.bytes[..0x36], file[..0x36]);
    }
    let mut damaged = card.clone();
    // The newer directory no longer passes its checksum, so the older, empty one is read.
    damaged[2 * 0x2000 + 0x40] ^= 1;
    assert_eq!(
        error_code(convert("card.raw", &damaged, &to(SaveLayout::Gci))),
        "save_convert_no_saves"
    );
    assert!(gamecube_card::read_files(&card[..card.len() / 2]).is_none());
}

#[test]
fn a_gamecube_file_never_reads_a_block_twice() {
    const DIRECTORY: usize = 2 * 0x2000;
    const FIRST_BLOCK: usize = 0x36;
    let files = [
        gci(b"GZLE01", "looped", 3, 18),
        gci(b"GMPE01", "good", 2, 19),
        gci(b"GAFE01", "shared", 2, 20),
    ];
    let mut card = test_support::card(&files);
    // The first file claims every block there can be, but its chain has 3.
    card[DIRECTORY + 0x38..][..2].copy_from_slice(&[0xff, 0xff]);
    // The third file starts in the first block of the second.
    let good = card[DIRECTORY + 0x40 + FIRST_BLOCK..][..2].to_vec();
    card[DIRECTORY + 2 * 0x40 + FIRST_BLOCK..][..2].copy_from_slice(&good);
    test_support::sign_directory(&mut card[DIRECTORY..][..0x2000]);
    // The last block of the first file links back to its first one.
    let first = card[DIRECTORY + FIRST_BLOCK..][..2].to_vec();
    for map in [3 * 0x2000, 4 * 0x2000] {
        card[map + 0x0a..][..2].copy_from_slice(&first);
        test_support::sign_map(&mut card[map..][..0x2000]);
    }
    let converted = convert("card.raw", &card, &to(SaveLayout::Gci)).unwrap();
    assert_eq!(converted.outputs.len(), 1);
    assert!(converted.outputs[0].bytes[0x40..] == files[1][0x40..]);
    assert_eq!(
        converted.warnings,
        ["2 saves on the card have damaged block chains, so they were left out"]
    );
}

/// A game that reads one byte of a two-block `.gci` with its own game code.
fn gamecube_game(id: &str) -> SaveGameRegistry {
    let game = GameDefinition::new(
        id.into(),
        "GameCube demo".into(),
        "gamecube".into(),
        0x40 + 2 * 0x2000,
    );
    SaveGameRegistry {
        handlers: Vec::new(),
    }
    .with_handler(SchemaSaveHandler::new(game, Default::default()).unwrap())
}

#[test]
fn a_game_edits_its_own_file_of_a_gamecube_card() {
    let files = vec![
        gci(b"GZLE01", "gczelda", 3, 15),
        gci(b"GAME01", "first", 2, 16),
        gci(b"GAME01", "second", 2, 17),
    ];
    let card = test_support::card(&files);
    let registry = gamecube_game("gc-demo");
    let identity = registry.definitions().remove(0).identity;
    let input = SaveDetectionInput {
        bytes: card.clone(),
        selected_game: Some("gc-demo".into()),
        rom_sha1: None,
    };
    let raw = registry.raw_save(&input, &identity).unwrap();
    assert!(raw[0x40..] == files[1][0x40..]);
    let document = registry.parse(&input, &identity).unwrap();
    assert!(
        document.warnings.iter().any(|warning| {
            warning.contains("GameCube memory card") && warning.contains("second")
        })
    );
    let (windows, _) = gamecube_card::read_files(&card).unwrap();
    let mut edited = raw;
    edited[0x40 + 0x2000] ^= 0x5a;
    let output = windows[1].write(&card, &edited);
    let changed: Vec<usize> = (0..card.len())
        .filter(|at| card[*at] != output[*at])
        .collect();
    assert_eq!(changed.len(), 1);
    assert!(windows[1].read(&output)[0x40..] == edited[0x40..]);
}

#[test]
fn lzari_follows_the_reference_encoder() {
    // Made with a separate implementation of LZARI.C's encoder.
    let packed: Vec<u8> =
        "be7e248765dc8c16109146ac67ea28a57fb852a8b9f83d8ee4b696b0a24a57a7827ec366b887a609"
            .as_bytes()
            .chunks(2)
            .map(|pair| u8::from_str_radix(std::str::from_utf8(pair).unwrap(), 16).unwrap())
            .collect();
    let mut expected = b"PlayStation 2 PlayStation 2 ".to_vec();
    expected.extend(0..16);
    expected.extend([0; 70]);
    expected.extend(b"PlayStation 2");
    assert_eq!(lzari::decode(&packed, expected.len()).unwrap(), expected);
    assert!(lzari::decode(&packed[..20], expected.len()).is_none());
    assert_eq!(lzari::decode(&packed, 0), Some(Vec::new()));

    // Truncated data still yields its leading bytes.
    let mut cut = lzari::Unpacker::new(&packed[..20], expected.len()).unwrap();
    assert_eq!(&cut.first(10).unwrap()[..10], &expected[..10]);
    assert!(cut.first(expected.len()).is_none());
    let mut whole = lzari::Unpacker::new(&packed, expected.len()).unwrap();
    assert!(whole.first(expected.len() + 1).is_none());
    assert_eq!(whole.finish().unwrap(), expected);
}

fn exported_directory(bytes: &[u8]) -> Ps2Directory {
    let (_, psu) = ps2_archive::to_psu(bytes).expect("an export");
    ps2_container::read_directories(&psu).unwrap().remove(0)
}

#[test]
fn every_playstation_2_export_reads_the_same_files() {
    for (name, bytes, has_times) in [
        ("max", MAX_EXPORT, false),
        ("cbs", CBS_EXPORT, true),
        ("sps", SPS_EXPORT, true),
    ] {
        let directory = exported_directory(bytes);
        assert_eq!(directory.entry.name, EXPORTED_DIRECTORY, "{name}");
        assert_eq!(directory.entry.mode, 0x8427, "{name}");
        let files: Vec<(&str, usize)> = directory
            .files
            .iter()
            .map(|(entry, data)| (entry.name.as_str(), data.len()))
            .collect();
        assert_eq!(files, [("icon.sys", 20), ("SAVE", 44)], "{name}");
        assert_eq!(directory.files[1].1, b"money=1234;".repeat(4), "{name}");
        if has_times {
            // 2005-12-25 12:30:05, then 2005-12-26 13:31:06.
            assert_eq!(directory.entry.created, [0, 5, 30, 12, 25, 12, 0xd5, 7]);
            for entry in [&directory.entry, &directory.files[0].0] {
                assert_eq!(entry.modified, [0, 6, 31, 13, 26, 12, 0xd5, 7], "{name}");
            }
        }
        let mut cut = bytes.to_vec();
        cut.truncate(bytes.len() / 2);
        assert!(ps2_archive::to_psu(&cut).is_none(), "{name} cut in half");
        // A SharkPort export of a Game Boy Advance save has the same opening.
        assert!(unwrap_save_container(bytes).is_none(), "{name}");
        for (target, code) in [
            (to(SaveLayout::Raw), "save_convert_source_unsupported"),
            (for_core(SaveSystem::Gba), "save_convert_source_unsupported"),
        ] {
            assert_eq!(error_code(convert("a.sps", bytes, &target)), code, "{name}");
        }
    }
}

fn ps2_files(seed: u32) -> Vec<(&'static str, Vec<u8>)> {
    vec![
        ("icon.sys", pattern(964, seed)),
        ("empty", Vec::new()),
        ("data", pattern(70 * KIB + 3, seed + 1)),
    ]
}

/// A directory's name, and each of its files' names and data.
type DirectoryData = (String, Vec<(String, Vec<u8>)>);

fn directory_data(directories: &[Ps2Directory]) -> Vec<DirectoryData> {
    let files = |directory: &Ps2Directory| {
        let files = directory.files.iter();
        files
            .map(|(entry, data)| (entry.name.clone(), data.clone()))
            .collect()
    };
    directories
        .iter()
        .map(|directory| (directory.entry.name.clone(), files(directory)))
        .collect()
}

#[test]
fn a_playstation_2_card_splits_into_psu_files_and_joins_again() {
    let card = ps2_fixtures::build(
        Container::CardRaw,
        &[("BASLUS-1", ps2_files(20)), ("BESLES-2", ps2_files(30))],
    );
    let exports = convert("card.ps2", &card, &to(SaveLayout::Psu)).unwrap();
    assert_eq!(suffixes(&exports), ["-BASLUS-1.psu", "-BESLES-2.psu"]);
    let mut joined: Option<Vec<u8>> = None;
    for export in &exports.outputs {
        let options = SaveConvertOptions {
            template: joined.as_deref(),
            ..to(SaveLayout::Ps2)
        };
        let next = convert("save.psu", &export.bytes, &options).unwrap();
        joined = Some(next.outputs.into_iter().next().unwrap().bytes);
    }
    let joined = joined.unwrap();
    assert_eq!(joined.len(), 8_650_752);
    let original = ps2_container::read_directories(&card).unwrap();
    let copied = ps2_container::read_directories(&joined).unwrap();
    assert!(directory_data(&original) == directory_data(&copied));
    // The card without ECC converts in one step to the same saves.
    let direct = convert("card.ps2", &card, &to(SaveLayout::Ps2)).unwrap();
    let direct = ps2_container::read_directories(&direct.outputs[0].bytes).unwrap();
    assert!(directory_data(&original) == directory_data(&direct));
}

#[test]
fn a_save_replaces_its_older_copy_on_a_card_and_leaves_the_rest() {
    let card = ps2_fixtures::build(
        Container::CardEcc,
        &[("BASLUS-1", ps2_files(40)), ("BESLES-2", ps2_files(50))],
    );
    let newer = ps2_fixtures::build(Container::Psu, &[("BASLUS-1", ps2_files(60))]);
    let options = SaveConvertOptions {
        template: Some(&card),
        ..to(SaveLayout::Ps2)
    };
    let mut output = card.clone();
    // Writing again and again must not leak clusters.
    for _ in 0..3 {
        let options = SaveConvertOptions {
            template: Some(&output),
            ..options
        };
        let next = convert("new.psu", &newer, &options).unwrap();
        output = next.outputs.into_iter().next().unwrap().bytes;
    }
    let found = directory_data(&ps2_container::read_directories(&output).unwrap());
    let expected = ps2_fixtures::build(
        Container::CardEcc,
        &[("BASLUS-1", ps2_files(60)), ("BESLES-2", ps2_files(50))],
    );
    assert!(found == directory_data(&ps2_container::read_directories(&expected).unwrap()));
    let free = |card: &[u8]| {
        (0..8135)
            .filter(|cluster| {
                let entry = ps2_fixtures::fat_entry_offset(card, *cluster);
                card[entry + 3] & 0x80 == 0
            })
            .count()
    };
    assert_eq!(free(&card), free(&output));
}

#[test]
fn a_new_playstation_2_card_has_valid_ecc_on_every_page() {
    let save = ps2_fixtures::build(Container::Psu, &[("BASLUS-1", ps2_files(70))]);
    let card = convert("a.psu", &save, &to(SaveLayout::Ps2)).unwrap();
    let card = &card.outputs[0].bytes;
    for (index, page) in card.chunks_exact(528).enumerate() {
        assert_eq!(
            page[512..],
            ps2_container::page_ecc(&page[..512]),
            "page {index}"
        );
    }
    assert_eq!(&card[..0x24], b"Sony PS2 Memory Card Format 1.2.0.0\0");
}

#[test]
fn a_full_or_damaged_playstation_2_card_takes_no_save() {
    let big = vec![("data", vec![1u8; 7 * 1024 * KIB])];
    let card = ps2_fixtures::build(Container::CardEcc, &[("BASLUS-1", big.clone())]);
    let save = ps2_fixtures::build(Container::Psu, &[("BESLES-2", big)]);
    let with = |template| SaveConvertOptions {
        template: Some(template),
        ..to(SaveLayout::Ps2)
    };
    assert_eq!(
        error_code(convert("a.psu", &save, &with(&card))),
        "save_convert_card_full"
    );
    assert_eq!(
        error_code(convert("a.psu", &save, &with(&save))),
        "save_convert_template_invalid"
    );
    assert_eq!(
        error_code(convert("a.sav", &[0; 64], &to(SaveLayout::Psu))),
        "save_convert_not_ps2"
    );
}

#[test]
fn saturn_backup_ram_converts_between_its_two_dumps() {
    let mut packed = pattern(32 * KIB, 80);
    packed[..64].copy_from_slice(&b"BackUpRam Format".repeat(4));
    let bus = convert("a.bkr", &packed, &to(SaveLayout::SaturnBus)).unwrap();
    assert_eq!(suffixes(&bus), [".bkr"]);
    let bus = &bus.outputs[0].bytes;
    assert_eq!(bus.len(), 64 * KIB);
    assert_eq!(&bus[..6], b"\xffB\xffa\xffc");
    let back = convert("a.bkr", bus, &to(SaveLayout::SaturnPacked)).unwrap();
    assert!(back.outputs[0].bytes == packed);
    let core = convert("a.bkr", &packed, &for_core(SaveSystem::Saturn)).unwrap();
    assert_eq!(suffixes(&core), [".srm"]);
    assert!(core.outputs[0].bytes == *bus);
    let core = convert("a.srm", bus, &for_core(SaveSystem::Saturn)).unwrap();
    assert!(core.outputs[0].bytes == *bus);
    // A cartridge's backup RAM has the same header, and no core reads it as the internal RAM.
    let mut cartridge = packed.clone();
    cartridge.resize(512 * KIB, 0);
    for save in [&cartridge[..], &[0; 512], &[bus.as_slice(), bus].concat()] {
        assert_eq!(
            error_code(convert("a.bcr", save, &to(SaveLayout::SaturnBus))),
            "save_convert_not_saturn"
        );
    }
}

fn genesis_rom(lanes: u8, start: u32, end: u32) -> Vec<u8> {
    let mut rom = vec![0u8; 0x200];
    rom[0x100..0x104].copy_from_slice(b"SEGA");
    rom[0x1b0..0x1b4].copy_from_slice(&[b'R', b'A', 0xe0 | lanes, 0x20]);
    rom[0x1b4..0x1b8].copy_from_slice(&start.to_be_bytes());
    rom[0x1b8..0x1bc].copy_from_slice(&end.to_be_bytes());
    rom
}

#[test]
fn a_packed_genesis_save_is_spread_over_the_chips_byte_lane() {
    let packed = pattern(8 * KIB, 81);
    let convert_with = |save: &[u8], rom: &[u8]| {
        let options = SaveConvertOptions {
            rom: Some(rom),
            ..for_core(SaveSystem::Genesis)
        };
        let mut conversion = convert("a.srm", save, &options).unwrap();
        assert!(conversion.warnings.is_empty());
        conversion.outputs.remove(0).bytes
    };
    let odd = genesis_rom(0x18, 0x20_0001, 0x20_3fff);
    let spread = convert_with(&packed, &odd);
    assert_eq!(spread.len(), 16 * KIB);
    assert_eq!(spread[..4], [0xff, packed[0], 0xff, packed[1]]);
    assert!(convert_with(&spread, &odd) == spread, "already spread");
    // Genesis Plus GX trims the unused tail, so a spread save can have the packed size.
    let trimmed = &spread[..8 * KIB];
    assert!(convert_with(trimmed, &odd) == trimmed);
    let even = genesis_rom(0x10, 0x20_0000, 0x20_3ffe);
    assert_eq!(
        convert_with(&packed, &even)[..4],
        [packed[0], 0xff, packed[1], 0xff]
    );
    let both = genesis_rom(0, 0x20_0000, 0x20_3fff);
    assert!(convert_with(&packed, &both) == packed);
    for fill in [0x00, 0xff] {
        let padded = [packed.clone(), vec![fill; 24 * KIB]].concat();
        assert!(convert_with(&padded, &odd) == spread, "padded with {fill}");
    }
    // PGA Tour Golf has a chip on the odd addresses and no header entry for it.
    let mut known = vec![0u8; 0x200];
    known[0x100..0x104].copy_from_slice(b"SEGA");
    known[0x183..0x18a].copy_from_slice(b"T-50086");
    assert!(convert_with(&packed, &known) == spread);
    let unchecked = convert("a.srm", &packed, &for_core(SaveSystem::Genesis)).unwrap();
    assert!(unchecked.outputs[0].bytes == packed);
    assert!(unchecked.warnings[0].contains("ROM"));
}

#[test]
fn a_genesis_save_that_was_not_checked_is_kept_with_a_warning() {
    let odd = genesis_rom(0x18, 0x20_0001, 0x20_3fff);
    let packed = pattern(8 * KIB, 86);
    let interleaved = [vec![0u8; 0x200], odd.clone()].concat();
    let no_entry = {
        let mut rom = odd.clone();
        rom[0x1b0] = 0;
        rom
    };
    let reversed = genesis_rom(0x18, 0x20_3fff, 0x20_0001);
    for (rom, save) in [
        (interleaved, packed.clone()),
        (Vec::new(), packed.clone()),
        (no_entry, packed.clone()),
        (reversed, packed),
        (odd, pattern(12 * KIB, 87)),
    ] {
        let options = SaveConvertOptions {
            rom: Some(&rom),
            ..for_core(SaveSystem::Genesis)
        };
        let conversion = convert("a.srm", &save, &options).unwrap();
        assert!(conversion.outputs[0].bytes == save);
        assert_eq!(conversion.warnings.len(), 1);
    }
}

#[test]
fn a_cut_or_miscounted_psu_never_loses_a_file_quietly() {
    let psu = ps2_archive::to_psu(MAX_EXPORT).unwrap().1;
    let card = convert("a.max", MAX_EXPORT, &to(SaveLayout::Ps2)).unwrap();
    let onto_card = SaveConvertOptions {
        template: Some(&card.outputs[0].bytes),
        ..to(SaveLayout::Ps2)
    };
    let cut = &psu[..psu.len() - 0x400];
    let mut miscounted = psu.clone();
    miscounted[4] += 1;
    // The last header page is cut, and its file is empty.
    let mut no_page = psu[..3 * 0x200 + 0x60].to_vec();
    no_page[3 * 0x200 + 4..][..4].fill(0);
    for file in [cut, miscounted.as_slice(), &no_page] {
        for options in [&onto_card, &to(SaveLayout::Psu), &to(SaveLayout::Raw)] {
            let code = error_code(convert("a.psu", file, options));
            assert_eq!(code, "save_convert_source_damaged");
        }
    }
}

#[test]
fn a_playstation_2_name_keeps_its_bytes() {
    let mut psu = ps2_archive::to_psu(MAX_EXPORT).unwrap().1;
    // Shift JIS, which is not valid UTF-8.
    psu[0x40 + 13] = 0xb1;
    let mut other = psu.clone();
    other[0x40 + 13] = 0xb2;
    let first = convert("a.psu", &psu, &to(SaveLayout::Ps2)).unwrap();
    let options = SaveConvertOptions {
        template: Some(&first.outputs[0].bytes),
        ..to(SaveLayout::Ps2)
    };
    let both = convert("b.psu", &other, &options).unwrap();
    let split = convert("a.ps2", &both.outputs[0].bytes, &to(SaveLayout::Psu)).unwrap();
    let names: Vec<&[u8]> = split
        .outputs
        .iter()
        .map(|output| &output.bytes[0x40..0x60])
        .collect();
    assert_eq!(names, [&psu[0x40..0x60], &other[0x40..0x60]]);
}

#[test]
fn a_card_without_ecc_comes_out_with_it() {
    let card = convert("a.max", MAX_EXPORT, &to(SaveLayout::Ps2)).unwrap();
    let with_ecc = &card.outputs[0].bytes;
    let mut plain: Vec<u8> = with_ecc
        .chunks_exact(528)
        .flat_map(|page| page[..512].iter().copied())
        .collect();
    plain[0x151] &= !1;
    let options = SaveConvertOptions {
        template: Some(&plain),
        ..to(SaveLayout::Ps2)
    };
    let output = convert("a.max", MAX_EXPORT, &options).unwrap();
    assert!(output.outputs[0].bytes == *with_ecc);
}

#[test]
fn a_file_whose_entries_share_data_is_damaged() {
    // 4096 files that all point at the whole file would need 4096 times its size.
    let count = 4096usize;
    let size = 0x68 + 0x38 + count * 0x3c;
    let mut psv = vec![0u8; size];
    psv[..4].copy_from_slice(b"\0VSP");
    psv[0x3c] = 2;
    psv[0x64..0x68].copy_from_slice(&(count as u32).to_le_bytes());
    let entry = |mode: u16, length: usize| {
        let mut entry = [0u8; 0x38];
        entry[0x10..0x14].copy_from_slice(&(length as u32).to_le_bytes());
        entry[0x14..0x16].copy_from_slice(&mode.to_le_bytes());
        entry[0x18..0x1c].copy_from_slice(b"SAVE");
        entry
    };
    psv[0x68..0xa0].copy_from_slice(&entry(0x8427, count));
    for index in 0..count {
        psv[0xa0 + index * 0x3c..][..0x38].copy_from_slice(&entry(0x8417, size));
    }
    assert!(ps2_container::read_directories(&psv).is_none());
    let error = convert("a.psv", &psv, &to(SaveLayout::Psu));
    assert_eq!(error_code(error), "save_convert_source_damaged");
}

#[test]
fn a_save_with_a_damaged_block_chain_is_named_in_a_warning() {
    let mut card = ps1_card(&[(2, vec![1, 2]), (1, vec![3])]);
    card[0x80 + 8] = 0x40;
    let split = convert("a.mcr", &card, &to(SaveLayout::Mcs)).unwrap();
    assert_eq!(split.outputs.len(), 1);
    assert!(split.warnings[0].contains("one save on the card"));

    let files = [
        gci(b"GAME01", "a", 1, 88),
        gci(b"GAME01", "b", 1, 89),
        gci(b"GAME01", "c", 1, 90),
    ];
    let mut card = test_support::card(&files);
    // Points two files at the header block, in the newer copy of the directory.
    let directory = &mut card[2 * 0x2000..][..0x2000];
    for file in 0..2 {
        directory[file * 0x40 + 0x37] = 0;
    }
    test_support::sign_directory(directory);
    let split = convert("a.raw", &card, &to(SaveLayout::Gci)).unwrap();
    assert_eq!(split.outputs.len(), 1);
    assert!(split.warnings[0].contains("2 saves on the card"));
}

#[test]
fn a_numbered_controller_pak_goes_back_to_its_slot() {
    let paks = [
        test_controller_pak(&[("NSMJ", &[5])]),
        test_controller_pak(&[("NMQJ", &[6])]),
    ];
    let join = |files: &[(&str, &[u8])], template: Option<&[u8]>| {
        let inputs: Vec<SaveConvertInput<'_>> = files
            .iter()
            .map(|(name, bytes)| SaveConvertInput { name, bytes })
            .collect();
        let options = SaveConvertOptions {
            template,
            ..to(SaveLayout::N64Srm)
        };
        convert_save(&inputs, &options).map(|mut joined| joined.outputs.remove(0).bytes)
    };
    let slot =
        |combined: &[u8], number: usize| combined[2048 + number * 32 * KIB..][..32 * KIB].to_vec();
    let joined = join(&[("a-4.mpk", &paks[1]), ("a.mpk", &paks[0])], None).unwrap();
    assert!(slot(&joined, 0) == paks[0]);
    assert!(slot(&joined, 3) == paks[1]);
    let split = SaveConvertOptions {
        split_paks: true,
        ..to(SaveLayout::N64Files)
    };
    let files = convert("a.srm", &joined, &split).unwrap();
    assert_eq!(suffixes(&files), ["-1.mpk", "-4.mpk"]);
    // RetroArch may compress the save that the other devices come from.
    let template = rzip(&joined, 1, 64 * KIB);
    let updated = join(&[("a-4.mpk", &paks[0])], Some(&template)).unwrap();
    assert!(slot(&updated, 0) == paks[0]);
    assert!(slot(&updated, 3) == paks[0]);
    let twice = join(&[("a-2.mpk", &paks[0]), ("b-2.mpk", &paks[1])], None);
    assert_eq!(
        twice.unwrap_err().code(),
        Some("save_convert_input_duplicate")
    );
}

#[test]
fn a_game_boy_advance_sharkport_save_is_never_a_playstation_2_one() {
    let mut rom = vec![0u8; 0x200];
    rom[0xa0..0xa6].copy_from_slice(b"POKEMO");
    rom[0xb2] = 0x96;
    let mut save = pattern(64 * KIB, 91);
    // What a PlayStation 2 directory entry with no files has at these offsets.
    save[38..42].copy_from_slice(&2u32.to_le_bytes());
    save[51] = 0x20;
    let options = SaveConvertOptions {
        rom: Some(&rom),
        ..to(SaveLayout::Sps)
    };
    let export = convert("a.sav", &save, &options).unwrap().outputs.remove(0);
    let raw = convert("a.sps", &export.bytes, &to(SaveLayout::Raw)).unwrap();
    assert!(raw.outputs[0].bytes == save);

    let mut damaged = SPS_EXPORT.to_vec();
    let end = damaged.len() - 40;
    damaged.truncate(end);
    let error = convert("a.sps", &damaged, &to(SaveLayout::Raw));
    assert_eq!(error_code(error), "save_convert_source_damaged");
}

#[test]
fn each_core_gets_its_own_file_from_any_wrapper() {
    let save = pattern(128 * KIB, 82);
    let compressed = rzip(&save, 1, 64 * KIB);
    for system in [
        SaveSystem::Nes,
        SaveSystem::Snes,
        SaveSystem::Gb,
        SaveSystem::Gba,
        SaveSystem::Sms,
        SaveSystem::Pce,
        SaveSystem::Vb,
        SaveSystem::Ws,
    ] {
        let converted = convert("a.srm", &compressed, &for_core(system)).unwrap();
        assert_eq!(suffixes(&converted), [".srm"], "{}", system.id());
        assert!(converted.outputs[0].bytes == save);
    }
    let ds = convert("a.srm", &compressed, &for_core(SaveSystem::Nds)).unwrap();
    assert_eq!(suffixes(&ds), [".sav"]);

    let mut ngp_flash = Vec::new();
    ngp_flash.extend_from_slice(&0x0053u16.to_le_bytes());
    ngp_flash.extend_from_slice(&1u16.to_le_bytes());
    ngp_flash.extend_from_slice(&20u32.to_le_bytes());
    ngp_flash.extend_from_slice(&0x1f0000u32.to_le_bytes());
    ngp_flash.extend_from_slice(&4u16.to_le_bytes());
    ngp_flash.extend_from_slice(&[0, 0]);
    ngp_flash.extend_from_slice(&[1, 2, 3, 4]);
    let ngp = convert("a.ngf", &ngp_flash, &for_core(SaveSystem::Ngp)).unwrap();
    assert_eq!(suffixes(&ngp), [".flash"]);
    assert_eq!(ngp.outputs[0].bytes, ngp_flash);
    assert_eq!(
        error_code(convert("a.ngf", &[0; 16], &for_core(SaveSystem::Ngp))),
        "save_convert_not_ngp_flash"
    );

    let mcs = [ps1_frame(1), ps1_save(1, 83)].concat();
    let card = convert("a.mcs", &mcs, &for_core(SaveSystem::Psx)).unwrap();
    assert_eq!(card.outputs[0].bytes.len(), 128 * KIB);
    let ps2 = convert("a.max", MAX_EXPORT, &for_core(SaveSystem::Ps2)).unwrap();
    assert_eq!(suffixes(&ps2), [".ps2"]);
    let directories = ps2_container::read_directories(&ps2.outputs[0].bytes).unwrap();
    assert!(directory_data(&directories) == directory_data(&[exported_directory(MAX_EXPORT)]));
    let gamecube = gci(b"GZLE01", "gczelda", 1, 84);
    let converted = convert("a.gci", &gamecube, &for_core(SaveSystem::Gamecube)).unwrap();
    assert!(converted.outputs[0].bytes == gamecube);
}

#[test]
fn a_core_refuses_a_save_of_another_system() {
    let mcs = [ps1_frame(1), ps1_save(1, 85)].concat();
    for (system, code) in [
        (SaveSystem::Gba, "save_convert_system_mismatch"),
        (SaveSystem::N64, "save_convert_source_unsupported"),
        (SaveSystem::Gamecube, "save_convert_source_unsupported"),
        (SaveSystem::Ps2, "save_convert_not_ps2"),
    ] {
        assert_eq!(
            error_code(convert("a.mcs", &mcs, &for_core(system))),
            code,
            "{}",
            system.id()
        );
    }
    let game_shark = gcs(&gci(b"GZLE01", "gczelda", 1, 86));
    assert_eq!(
        error_code(convert("a.gcs", &game_shark, &for_core(SaveSystem::Snes))),
        "save_convert_system_mismatch"
    );
    assert_eq!(
        error_code(convert("a.sav", &[1; 512], &for_core(SaveSystem::Psx))),
        "save_convert_not_ps1_card"
    );
    assert_eq!(
        error_code(convert("a.sav", &[1; 512], &to(SaveLayout::Retroarch))),
        "save_convert_system_required"
    );
}

/// An Ocarina of Time save the catalog accepts, in the console's byte order.
fn n64_sram() -> Vec<u8> {
    let mut save = vec![0u8; 32 * KIB];
    // One slot, then its copy, with the `ZELDAZ` signature and the sum of its words.
    for slot in [0x20usize, 0x20 + 3 * 0x1450] {
        save[slot + 0x1c..slot + 0x22].copy_from_slice(b"ZELDAZ");
        let sum = save[slot..slot + 0x1352]
            .chunks_exact(2)
            .fold(0u16, |sum, word| {
                sum.wrapping_add(u16::from_be_bytes([word[0], word[1]]))
            });
        save[slot + 0x1352..slot + 0x1354].copy_from_slice(&sum.to_be_bytes());
    }
    assert_eq!(
        SaveGameRegistry::default().is_n64_console_order(&save),
        Some(true)
    );
    save
}

#[test]
fn a_known_n64_game_settles_the_byte_order_for_the_core() {
    let console = n64_sram();
    let mut core_order = console.clone();
    core_order.chunks_exact_mut(4).for_each(<[u8]>::reverse);
    for save in [&console, &core_order] {
        let converted = convert("a.sra", save, &for_core(SaveSystem::N64)).unwrap();
        assert!(converted.outputs[0].bytes[0x20800..][..32 * KIB] == core_order);
        assert!(converted.warnings.is_empty(), "{:?}", converted.warnings);
    }
    let unknown = pattern(32 * KIB, 86);
    let converted = convert("a.sra", &unknown, &for_core(SaveSystem::N64)).unwrap();
    assert!(converted.outputs[0].bytes[0x20800..][..32 * KIB] == unknown);
    assert!(converted.warnings[0].contains("byte order"));
    let swapped = SaveConvertOptions {
        swap_words: true,
        ..for_core(SaveSystem::N64)
    };
    let converted = convert("a.sra", &unknown, &swapped).unwrap();
    assert_eq!(converted.outputs[0].bytes[0x20800], unknown[3]);
    assert!(converted.warnings.is_empty());
}

#[test]
fn an_option_a_card_layout_ignores_is_an_error() {
    let sized = SaveConvertOptions {
        size: Some(512),
        ..to(SaveLayout::Mcs)
    };
    let template = SaveConvertOptions {
        template: Some(&[0]),
        ..to(SaveLayout::Gci)
    };
    let system = SaveConvertOptions {
        system: Some(SaveSystem::Gba),
        ..to(SaveLayout::Raw)
    };
    let rom = SaveConvertOptions {
        rom: Some(&[0]),
        ..for_core(SaveSystem::Snes)
    };
    for options in [sized, template, system, rom] {
        assert_eq!(
            error_code(convert("a.sav", &[0; 512], &options)),
            "save_convert_option_unused"
        );
    }
}

#[test]
fn a_packed_nocash_save_must_state_a_size_within_the_limit() {
    let empty = nocash(1, &[1, 0], &[0]);
    assert!(unwrap_save_container(&empty).is_none());

    // Long runs of zeroes up to exactly the largest save that converts.
    let limit = super::convert::MAX_CONVERTED_SAVE_SIZE;
    let mut packed = Vec::new();
    let mut left = limit;
    while left > 0 {
        let count = left.min(usize::from(u16::MAX));
        packed.extend([0x80, 0]);
        packed.extend((count as u16).to_le_bytes());
        left -= count;
    }
    packed.push(0);
    let file = nocash(1, &[packed.len() as u32, limit as u32], &packed);

    let (container, inner) = unwrap(&file);

    assert_eq!(container.kind(), SaveContainerKind::NoCashGba);
    assert_eq!(inner.len(), limit);
}

#[test]
fn game_boy_battery_saves_cover_every_cartridge_ram_size() {
    let sizes: Vec<usize> = super::formats::all_save_formats()
        .filter(|format| format.platform == "game-boy")
        .flat_map(|format| format.supported_sizes.iter().copied())
        .collect();
    assert_eq!(sizes, [512, 2048, 8192, 32768, 131072]);
}

#[test]
fn a_code_breaker_header_may_be_longer_but_not_shorter_than_the_known_one() {
    let known = 124;
    let with_header_size = |size: usize| {
        let mut header = CBS_EXPORT[..known].to_vec();
        header.resize(size, 0);
        header[8..12].copy_from_slice(&(size as u32).to_le_bytes());
        ps2_archive::to_psu(&[&header, &CBS_EXPORT[known..]].concat()).map(|(_, psu)| psu)
    };
    let expected = ps2_archive::to_psu(CBS_EXPORT).map(|(_, psu)| psu);
    assert!(expected.is_some());
    assert_eq!(with_header_size(known), expected);
    assert_eq!(with_header_size(known + 60), expected);
    assert_eq!(with_header_size(known - 1), None);
}
