use sha1::{Digest, Sha1};

use super::container::{SaveContainerKind, unwrap_save_container};
use super::convert::{
    SaveConversion, SaveConvertInput, SaveConvertOptions, SaveLayout, convert_save,
};
use super::formats::MUPEN64PLUS_COMBINED_SIZE;
use super::ps2_fixtures;
use super::schema::is_controller_pak;
use rom_weaver_core::Result;

const KIB: usize = 1024;
const SRAM_START: usize = 0x20800;
const FLASH_START: usize = 0x28800;

/// Bytes with no repeated run, so a misplaced or cut region never compares equal.
fn pattern(size: usize, seed: u32) -> Vec<u8> {
    (0..size as u32)
        .map(|index| (index.wrapping_mul(0x9e37_79b1).wrapping_add(seed) >> 13) as u8 | 1)
        .collect()
}

fn ps1_card() -> Vec<u8> {
    let mut card = pattern(128 * KIB, 7);
    card[..2].copy_from_slice(b"MC");
    card
}

fn gba_rom() -> Vec<u8> {
    let mut rom = vec![0u8; 0xc0];
    rom[0xa0..0xb0].copy_from_slice(b"POKEMON EMERBPEE");
    rom[0xb0..0xb2].copy_from_slice(b"01");
    rom[0xb2] = 0x96;
    rom[0xbd] = 0x72;
    rom
}

fn pak(seed: u32) -> Vec<u8> {
    let mut pak = pattern(32 * KIB, seed);
    let sum = pak[0x20..0x3c].chunks_exact(2).fold(0u16, |sum, word| {
        sum.wrapping_add(u16::from_be_bytes([word[0], word[1]]))
    });
    pak[0x3c..0x3e].copy_from_slice(&sum.to_be_bytes());
    pak[0x3e..0x40].copy_from_slice(&0xfff2u16.wrapping_sub(sum).to_be_bytes());
    assert!(is_controller_pak(&pak));
    pak
}

fn convert(files: &[(&str, &[u8])], options: &SaveConvertOptions<'_>) -> Result<SaveConversion> {
    let inputs: Vec<_> = files
        .iter()
        .map(|(name, bytes)| SaveConvertInput { name, bytes })
        .collect();
    convert_save(&inputs, options)
}

fn convert_one(name: &str, bytes: &[u8], options: &SaveConvertOptions<'_>) -> Vec<u8> {
    let mut conversion = convert(&[(name, bytes)], options).expect("conversion");
    assert_eq!(conversion.outputs.len(), 1);
    conversion.outputs.remove(0).bytes
}

fn error_code(result: Result<SaveConversion>) -> String {
    let error = result.expect_err("conversion must fail");
    error.code().expect("coded error").to_string()
}

fn raw() -> SaveConvertOptions<'static> {
    SaveConvertOptions::new(SaveLayout::Raw)
}

fn sized(size: usize) -> SaveConvertOptions<'static> {
    SaveConvertOptions {
        size: Some(size),
        ..raw()
    }
}

fn suffixes(conversion: &SaveConversion) -> Vec<&str> {
    conversion
        .outputs
        .iter()
        .map(|output| output.suffix.as_str())
        .collect()
}

#[test]
fn layout_ids_are_unique_and_match_their_serialized_names() {
    for layout in SaveLayout::ALL {
        assert_eq!(
            serde_json::to_value(layout).unwrap(),
            serde_json::json!(layout.id())
        );
        assert!(!layout.display_name().is_empty());
        let same = SaveLayout::ALL
            .iter()
            .filter(|other| other.id() == layout.id());
        assert_eq!(same.count(), 1);
    }
}

#[test]
fn a_raw_save_survives_every_wrapper() {
    let flash = pattern(128 * KIB, 1);
    let card = ps1_card();
    let ds = pattern(512 * KIB, 2);
    let rom = gba_rom();
    let cases = [
        (SaveLayout::Dsv, &ds, ".dsv", ".sav", None),
        (
            SaveLayout::Sps,
            &flash,
            ".sps",
            ".sav",
            Some(rom.as_slice()),
        ),
        (SaveLayout::Gme, &card, ".gme", ".mcr", None),
        (SaveLayout::Vgs, &card, ".mem", ".mcr", None),
        (SaveLayout::Vmp, &card, ".vmp", ".mcr", None),
    ];
    for (target, save, wrapped_suffix, raw_suffix, rom) in cases {
        let options = SaveConvertOptions {
            rom,
            ..SaveConvertOptions::new(target)
        };
        let wrapped = convert(&[("game.sav", save)], &options).unwrap();
        assert_eq!(suffixes(&wrapped), [wrapped_suffix]);
        assert_eq!(wrapped.source, "raw save");
        assert_eq!(wrapped.warnings, Vec::<String>::new());
        let unwrapped = convert(&[("game.x", &wrapped.outputs[0].bytes)], &raw()).unwrap();
        assert_eq!(suffixes(&unwrapped), [raw_suffix]);
        assert_ne!(unwrapped.source, "raw save");
        assert_eq!(unwrapped.warnings, Vec::<String>::new());
        assert!(unwrapped.outputs[0].bytes == *save, "{}", target.id());
    }
}

#[test]
fn a_template_restores_the_original_wrapper() {
    let mut dsv = pattern(64 * KIB, 3);
    dsv.extend_from_slice(
        b"|<--Snip above here to create a raw sav by excluding this DeSmuME savedata footer:",
    );
    for field in [4_000u32, 64 * KIB as u32, 0, 2, 64 * KIB as u32, 0] {
        dsv.extend_from_slice(&field.to_le_bytes());
    }
    dsv.extend_from_slice(b"|-DESMUME SAVE-|");

    let mut gsv = vec![0u8; 0x430 + 128 * KIB];
    gsv[0x0c..0x18].copy_from_slice(b"POKEMON EMER");
    gsv[0x100] = 0x5a;
    gsv[0x42c..0x430].copy_from_slice(b"xV4\x12");
    gsv[0x430..].copy_from_slice(&pattern(128 * KIB, 4));

    for (target, original) in [(SaveLayout::Dsv, &dsv), (SaveLayout::Gsv, &gsv)] {
        let save = convert_one("game", original, &raw());
        let restored = SaveConvertOptions {
            template: Some(original),
            ..SaveConvertOptions::new(target)
        };
        assert!(convert_one("game.sav", &save, &restored) == *original);
    }
}

#[test]
fn a_new_dsv_footer_describes_the_save_chip() {
    let wrapped = convert_one(
        "game.sav",
        &pattern(512 * KIB, 5),
        &SaveConvertOptions::new(SaveLayout::Dsv),
    );
    let fields: Vec<u32> = wrapped[512 * KIB + 82..][..24]
        .chunks_exact(4)
        .map(|field| u32::from_le_bytes(field.try_into().unwrap()))
        .collect();
    let size = 512 * KIB as u32;
    assert_eq!(fields, [size, size, 6, 3, size, 0]);
    assert_eq!(wrapped.len(), 512 * KIB + 122);

    let no_such_chip = convert(
        &[("game.sav", &pattern(128 * KIB, 5))],
        &SaveConvertOptions::new(SaveLayout::Dsv),
    );
    assert_eq!(error_code(no_such_chip), "save_convert_size_unsupported");
}

#[test]
fn a_new_sps_names_the_rom_vba_m_checks() {
    let save = pattern(64 * KIB, 6);
    let rom = gba_rom();
    let options = SaveConvertOptions {
        rom: Some(&rom),
        ..SaveConvertOptions::new(SaveLayout::Sps)
    };
    let wrapped = convert_one("game.sav", &save, &options);
    let mut expected = Vec::new();
    expected.extend_from_slice(&13u32.to_le_bytes());
    expected.extend_from_slice(b"SharkPortSave");
    expected.extend_from_slice(&0x000f_0000u32.to_le_bytes());
    expected.extend_from_slice(&12u32.to_le_bytes());
    expected.extend_from_slice(b"POKEMON EMER");
    expected.extend_from_slice(&[0; 8]);
    expected.extend_from_slice(&(64 * KIB as u32 + 0x1c).to_le_bytes());
    expected.extend_from_slice(b"POKEMON EMERBPEE");
    expected.extend_from_slice(&[0, 0, 0x72, b'0', 1, 0, 0, 0, 0, 0, 0, 0]);
    assert_eq!(wrapped[..expected.len()], expected);
    assert!(wrapped[expected.len()..][..save.len()] == save);
    assert_eq!(wrapped.len(), expected.len() + save.len() + 4);
    let (container, _) = unwrap_save_container(&wrapped).unwrap();
    assert_eq!(container.kind(), SaveContainerKind::SharkPortSave);
    assert!(container.warnings().is_empty(), "the checksum must match");
}

#[test]
fn an_sps_needs_a_gba_rom_and_a_save_it_can_hold() {
    let save = pattern(64 * KIB, 6);
    let sps = SaveConvertOptions::new(SaveLayout::Sps);
    assert_eq!(
        error_code(convert(&[("a.sav", &save)], &sps)),
        "save_convert_rom_required"
    );
    let mut not_gba = gba_rom();
    not_gba[0xb2] = 0;
    for rom in [not_gba.as_slice(), &gba_rom()[..0xbf]] {
        let options = SaveConvertOptions {
            rom: Some(rom),
            ..sps
        };
        assert_eq!(
            error_code(convert(&[("a.sav", &save)], &options)),
            "save_convert_rom_invalid"
        );
    }

    let rom = gba_rom();
    let options = SaveConvertOptions {
        rom: Some(&rom),
        ..sps
    };
    assert_eq!(
        error_code(convert(&[("a.sav", &save[..8 * KIB])], &options)),
        "save_convert_size_unsupported"
    );
    let sram = &save[..32 * KIB];
    let padded = convert(&[("a.sav", sram)], &options).unwrap();
    assert_eq!(padded.warnings.len(), 1);
    let back = convert_one("a.sps", &padded.outputs[0].bytes, &sized(32 * KIB));
    assert!(back == sram);
}

#[test]
fn new_memory_card_headers_match_memcardrex() {
    let card = ps1_card();
    let gme = convert_one("a.mcr", &card, &SaveConvertOptions::new(SaveLayout::Gme));
    assert_eq!(&gme[..22], b"123-456-STD\0\0\0\0\0\0\0\x01\0\x01M");
    for slot in 0..15 {
        assert_eq!(gme[22 + slot], card[(slot + 1) * 128]);
        assert_eq!(gme[38 + slot], card[(slot + 1) * 128 + 8]);
    }
    assert_eq!(gme[37], 0);
    assert!(gme[53..0xf40].iter().all(|byte| *byte == 0));

    let vgs = convert_one("a.mcr", &card, &SaveConvertOptions::new(SaveLayout::Vgs));
    let mut header = [0u8; 0x40];
    header[..4].copy_from_slice(b"VgsM");
    for (offset, value) in [(4, 1), (8, 1), (12, 1), (17, 2)] {
        header[offset] = value;
    }
    assert_eq!(vgs[..0x40], header);

    let vmp = convert_one("a.mcr", &card, &SaveConvertOptions::new(SaveLayout::Vmp));
    assert_eq!(&vmp[..12], b"\0PMV\x80\0\0\0\0\0\0\0");
    assert_ne!(vmp[0x0c..0x20], [0; 0x14]);
    assert!(vmp[0x34..0x80].iter().all(|byte| *byte == 0));
    let (container, _) = unwrap_save_container(&vmp).unwrap();
    assert!(container.warnings().is_empty(), "the signature must match");
}

#[test]
fn memory_card_layouts_take_only_a_playstation_card() {
    let mut no_magic = ps1_card();
    no_magic[0] = 0;
    let mut long = ps1_card();
    long.push(0);
    for target in [SaveLayout::Gme, SaveLayout::Vgs, SaveLayout::Vmp] {
        for save in [&no_magic, &long] {
            assert_eq!(
                error_code(convert(
                    &[("a.mcr", save)],
                    &SaveConvertOptions::new(target)
                )),
                "save_convert_not_ps1_card"
            );
        }
    }
}

#[test]
fn a_gsv_is_only_written_from_a_template_that_fits() {
    let gsv = SaveConvertOptions::new(SaveLayout::Gsv);
    let save = pattern(64 * KIB, 8);
    assert_eq!(
        error_code(convert(&[("a.sav", &save)], &gsv)),
        "save_convert_template_required"
    );
    let mut template = vec![0u8; 0x430 + 128 * KIB];
    template[0x42c..0x430].copy_from_slice(b"xV4\x12");
    let with_template = SaveConvertOptions {
        template: Some(&template),
        ..gsv
    };
    assert_eq!(
        error_code(convert(&[("a.sav", &save)], &with_template)),
        "save_convert_size_mismatch"
    );
    let padded = SaveConvertOptions {
        size: Some(128 * KIB),
        ..with_template
    };
    let wrapped = convert_one("a.sav", &save, &padded);
    assert!(wrapped[0x430..][..64 * KIB] == save);
    assert!(wrapped[0x430 + 64 * KIB..].iter().all(|byte| *byte == 0xff));
    let wrong_layout = SaveConvertOptions {
        template: Some(&save),
        ..gsv
    };
    assert_eq!(
        error_code(convert(&[("a.sav", &save)], &wrong_layout)),
        "save_convert_template_invalid"
    );
}

#[test]
fn padding_and_trimming_restore_the_original_save() {
    let save = pattern(64 * KIB, 9);
    let padded = convert(&[("game.srm", &save)], &sized(512 * KIB)).unwrap();
    assert_eq!(
        suffixes(&padded),
        [".srm"],
        "a raw save keeps its extension"
    );
    let padded = &padded.outputs[0].bytes;
    assert_eq!(padded.len(), 512 * KIB);
    assert!(padded[64 * KIB..].iter().all(|byte| *byte == 0xff));
    let trimmed = convert(&[("game.SRM", padded)], &sized(64 * KIB)).unwrap();
    assert!(trimmed.outputs[0].bytes == save);
    assert!(trimmed.warnings.is_empty());
    assert!(convert_one("game", &save, &sized(64 * KIB)) == save);

    let zeros = SaveConvertOptions {
        fill: 0,
        ..sized(128 * KIB)
    };
    let zero_padded = convert_one("game.sav", &save, &zeros);
    assert!(zero_padded[64 * KIB..].iter().all(|byte| *byte == 0));
    let trimmed = convert(&[("game.sav", &zero_padded)], &sized(64 * KIB)).unwrap();
    assert!(trimmed.outputs[0].bytes == save);
    assert_eq!(trimmed.warnings.len(), 1);
    assert!(trimmed.warnings[0].contains("65536 bytes"));
    assert!(trimmed.warnings[0].contains("0x00"));
}

#[test]
fn trimming_never_drops_data_without_permission() {
    let mut save = vec![0xffu8; 32 * KIB + 48];
    save[32 * KIB + 47] = 1;
    let mut uniform_data = vec![0xffu8; 1024];
    uniform_data[512..].fill(0x20);
    for (save, size) in [(&save, 32 * KIB), (&uniform_data, 512)] {
        assert_eq!(
            error_code(convert(&[("game.sav", save)], &sized(size))),
            "save_convert_data_loss"
        );
        let cut = SaveConvertOptions {
            truncate: true,
            ..sized(size)
        };
        let conversion = convert(&[("game.sav", save)], &cut).unwrap();
        assert!(conversion.outputs[0].bytes == save[..size]);
        assert_eq!(conversion.warnings.len(), 1);
        assert!(conversion.warnings[0].starts_with(&(save.len() - size).to_string()));
    }
}

#[test]
fn an_impossible_size_is_rejected() {
    let save = pattern(512, 1);
    for size in [0, 128 * KIB * KIB + 1] {
        assert_eq!(
            error_code(convert(&[("game.sav", &save)], &sized(size))),
            "save_convert_size_invalid"
        );
    }
    assert_eq!(
        convert_one("game.sav", &save, &sized(128 * KIB * KIB)).len(),
        128 * KIB * KIB
    );
}

#[test]
fn separate_n64_files_round_trip_through_a_combined_save() {
    let eep = pattern(2 * KIB, 10);
    let sra = pattern(32 * KIB, 11);
    let fla = pattern(128 * KIB, 12);
    let mpk: Vec<u8> = (13..17).flat_map(pak).collect();
    let files = [
        ("game.fla", fla.as_slice()),
        ("game.EEP", &eep),
        ("game.mpk", &mpk),
        ("game.sra", &sra),
    ];
    let combined = convert(&files, &SaveConvertOptions::new(SaveLayout::N64Srm)).unwrap();
    assert_eq!(suffixes(&combined), [".srm"]);
    assert_eq!(
        combined.source,
        "Nintendo 64 FlashRAM, EEPROM, Controller Pak, SRAM"
    );
    let srm = &combined.outputs[0].bytes;
    assert!(*srm == [eep.as_slice(), &mpk, &sra, &fla].concat());

    let split = convert(
        &[("game.srm", srm)],
        &SaveConvertOptions::new(SaveLayout::N64Files),
    )
    .unwrap();
    assert_eq!(suffixes(&split), [".eep", ".mpk", ".sra", ".fla"]);
    for (output, expected) in split.outputs.iter().zip([&eep, &mpk, &sra, &fla]) {
        assert!(output.bytes == *expected, "{}", output.suffix);
    }

    let split_paks = SaveConvertOptions {
        split_paks: true,
        ..SaveConvertOptions::new(SaveLayout::N64Files)
    };
    let split = convert(&[("game.srm", srm)], &split_paks).unwrap();
    assert_eq!(
        suffixes(&split),
        [
            ".eep", "-1.mpk", "-2.mpk", "-3.mpk", "-4.mpk", ".sra", ".fla"
        ]
    );
    let files: Vec<_> = split
        .outputs
        .iter()
        .map(|output| (output.suffix.as_str(), output.bytes.as_slice()))
        .collect();
    let rejoined = convert(&files, &SaveConvertOptions::new(SaveLayout::N64Srm)).unwrap();
    assert!(rejoined.outputs[0].bytes == *srm);
}

#[test]
fn a_lone_n64_file_gets_the_devices_mupen64plus_would_create() {
    let eep = pattern(512, 18);
    let srm = convert_one(
        "game.eep",
        &eep,
        &SaveConvertOptions::new(SaveLayout::N64Srm),
    );
    assert_eq!(srm.len(), MUPEN64PLUS_COMBINED_SIZE);
    assert!(srm[..512] == eep);
    assert!(srm[512..2 * KIB].iter().all(|byte| *byte == 0xff));
    assert!(srm[SRAM_START..].iter().all(|byte| *byte == 0xff));
    for blank in srm[2 * KIB..SRAM_START].chunks_exact(32 * KIB) {
        // SHA-1 of what `format_mempak` of mupen64plus-core eb40331 writes with an all-zero serial.
        assert_eq!(
            <[u8; 20]>::from(Sha1::digest(blank)),
            [
                0xd5, 0x41, 0xcf, 0xdc, 0x54, 0x10, 0x29, 0xb1, 0xba, 0xc3, 0x8a, 0x84, 0x83, 0x99,
                0x08, 0x99, 0x38, 0x28, 0x26, 0x40
            ]
        );
    }
    let split = convert(
        &[("game.srm", &srm)],
        &SaveConvertOptions::new(SaveLayout::N64Files),
    )
    .unwrap();
    assert_eq!(suffixes(&split), [".eep"], "blank devices are not written");
    let rejoined = convert_one(
        "game.eep",
        &split.outputs[0].bytes,
        &SaveConvertOptions::new(SaveLayout::N64Srm),
    );
    assert!(rejoined == srm);
}

#[test]
fn a_template_keeps_the_other_n64_devices() {
    let template = pattern(MUPEN64PLUS_COMBINED_SIZE, 19);
    let sra = pattern(32 * KIB, 20);
    let options = SaveConvertOptions {
        template: Some(&template),
        ..SaveConvertOptions::new(SaveLayout::N64Srm)
    };
    let srm = convert_one("game.sra", &sra, &options);
    assert!(srm[..SRAM_START] == template[..SRAM_START]);
    assert!(srm[SRAM_START..FLASH_START] == sra);
    assert!(srm[FLASH_START..] == template[FLASH_START..]);

    assert_eq!(
        error_code(convert(&[("game.srm", &template)], &options)),
        "save_convert_template_invalid"
    );
    let short = SaveConvertOptions {
        template: Some(&template[1..]),
        ..options
    };
    assert_eq!(
        error_code(convert(&[("game.sra", &sra)], &short)),
        "save_convert_template_invalid"
    );
}

#[test]
fn swapping_words_touches_only_sram_and_flash() {
    let eep = pattern(2 * KIB, 21);
    let sra = pattern(32 * KIB, 22);
    let fla = pattern(128 * KIB, 23);
    let mpk = pak(24);
    let files = [
        ("a.eep", eep.as_slice()),
        ("a.sra", &sra),
        ("a.fla", &fla),
        ("a.mpk", &mpk),
    ];
    let plain = SaveConvertOptions::new(SaveLayout::N64Srm);
    let swap = SaveConvertOptions {
        swap_words: true,
        ..plain
    };
    let kept = convert(&files, &plain).unwrap().outputs.remove(0).bytes;
    let swapped = convert(&files, &swap).unwrap().outputs.remove(0).bytes;
    assert!(kept[..SRAM_START] == swapped[..SRAM_START]);
    for (kept, swapped) in kept[SRAM_START..]
        .chunks_exact(4)
        .zip(swapped[SRAM_START..].chunks_exact(4))
    {
        assert_eq!([kept[3], kept[2], kept[1], kept[0]], swapped);
    }
    assert!(convert_one("a.srm", &swapped, &swap) == kept);

    let raw_swap = SaveConvertOptions {
        swap_words: true,
        ..raw()
    };
    let swapped_file = convert_one("a.sra", &sra, &raw_swap);
    assert!(swapped_file == swapped[SRAM_START..FLASH_START]);
    assert_eq!(
        error_code(convert(&[("a.sra", &sra[..6])], &raw_swap)),
        "save_convert_swap_size"
    );
}

#[test]
fn an_n64_file_without_a_known_extension_is_told_apart_by_size_and_pak_checksum() {
    let mpk = pak(25);
    let paks: Vec<u8> = (26..30).flat_map(pak).collect();
    let cases: [(&[u8], &str); 6] = [
        (&pattern(512, 1), "EEPROM"),
        (&pattern(2 * KIB, 1), "EEPROM"),
        (&pattern(32 * KIB, 1), "SRAM"),
        (&pattern(128 * KIB, 1), "FlashRAM"),
        (&mpk, "Controller Pak"),
        (&paks, "Controller Pak"),
    ];
    for (bytes, device) in cases {
        let conversion = convert(
            &[("game.sav", bytes)],
            &SaveConvertOptions::new(SaveLayout::N64Srm),
        )
        .unwrap();
        assert_eq!(conversion.source, format!("Nintendo 64 {device}"));
    }
}

#[test]
fn n64_inputs_that_do_not_fit_together_are_rejected() {
    let srm = SaveConvertOptions::new(SaveLayout::N64Srm);
    let sra = pattern(32 * KIB, 31);
    let mpk = pak(32);
    let paks: Vec<u8> = (33..37).flat_map(pak).collect();
    assert_eq!(
        error_code(convert(&[("a.sra", &sra), ("b.sra", &sra)], &srm)),
        "save_convert_input_duplicate"
    );
    assert_eq!(
        error_code(convert(&[("a.mpk", &paks), ("b.mpk", &mpk)], &srm)),
        "save_convert_input_duplicate"
    );
    for (name, bytes) in [("a.eep", sra.as_slice()), ("a.sav", &sra[..100])] {
        assert_eq!(
            error_code(convert(&[(name, bytes)], &srm)),
            "save_convert_not_n64"
        );
    }
    assert_eq!(error_code(convert(&[], &srm)), "save_convert_input_count");
    let blank = [0xffu8; 512];
    assert_eq!(
        error_code(convert(
            &[("a.eep", &blank)],
            &SaveConvertOptions::new(SaveLayout::N64Files)
        )),
        "save_convert_blank"
    );
}

#[test]
fn sources_that_hold_more_than_one_save_are_rejected() {
    let combined = pattern(MUPEN64PLUS_COMBINED_SIZE, 38);
    assert_eq!(
        error_code(convert(&[("game.srm", &combined)], &raw())),
        "save_convert_source_unsupported"
    );
    let ps2 = ps2_fixtures::build(
        ps2_fixtures::Container::Psu,
        &[(
            "BASLUS-20370-01",
            vec![("BASLUS-20370-01", pattern(512, 38))],
        )],
    );
    assert_eq!(
        unwrap_save_container(&ps2).map(|(container, _)| container.kind()),
        Some(SaveContainerKind::Ps2Psu)
    );
    assert_eq!(
        error_code(convert(&[("game.psu", &ps2)], &raw())),
        "save_convert_source_unsupported"
    );
    let save = pattern(512, 1);
    assert_eq!(
        error_code(convert(&[("a.sav", &save), ("b.sav", &save)], &raw())),
        "save_convert_input_count"
    );
    assert_eq!(
        error_code(convert(&[("a.sav", &[])], &raw())),
        "save_convert_empty"
    );
}

#[test]
fn an_option_the_target_ignores_is_an_error() {
    let save = pattern(64 * KIB, 39);
    let rom = gba_rom();
    let n64 = SaveConvertOptions::new(SaveLayout::N64Files);
    let dsv = SaveConvertOptions::new(SaveLayout::Dsv);
    let cases = [
        SaveConvertOptions {
            size: Some(512),
            ..n64
        },
        SaveConvertOptions {
            truncate: true,
            ..raw()
        },
        SaveConvertOptions {
            swap_words: true,
            ..dsv
        },
        SaveConvertOptions {
            split_paks: true,
            ..SaveConvertOptions::new(SaveLayout::N64Srm)
        },
        SaveConvertOptions {
            template: Some(&save),
            ..raw()
        },
        SaveConvertOptions {
            template: Some(&save),
            ..n64
        },
        SaveConvertOptions {
            rom: Some(&rom),
            ..dsv
        },
    ];
    for options in cases {
        assert_eq!(
            error_code(convert(&[("game.sav", &save)], &options)),
            "save_convert_option_unused",
            "{options:?}"
        );
    }
}

#[test]
fn a_ps3_export_becomes_a_card_with_one_save() {
    let mut psv = vec![0u8; 0x84 + 8 * KIB];
    psv[..4].copy_from_slice(b"\0VSP");
    psv[0x3c] = 1;
    psv[0x40..0x44].copy_from_slice(&(8 * KIB as u32).to_le_bytes());
    psv[0x64..0x78].copy_from_slice(b"BASLUS-00213TEKKEN-2");
    psv[0x84..].copy_from_slice(&pattern(8 * KIB, 40));
    psv[0x84..0x86].copy_from_slice(b"SC");
    let conversion = convert(&[("save.psv", &psv)], &raw()).unwrap();
    assert_eq!(suffixes(&conversion), [".mcr"]);
    assert!(
        conversion
            .warnings
            .iter()
            .any(|warning| warning.contains("block 1"))
    );
    let card = &conversion.outputs[0].bytes;
    assert_eq!(card.len(), 128 * KIB);
    assert!(card[8 * KIB..16 * KIB] == psv[0x84..]);
}

#[test]
fn a_resize_drops_the_clock_record_that_a_plain_copy_keeps() {
    let save = pattern(32 * KIB, 41);
    // Ten 32-bit registers and a timestamp: a Game Boy clock record.
    let clock = [[59, 0, 0, 0].repeat(10), vec![0x80, 0x25, 0x2d, 0x67]].concat();
    let file = [save.clone(), clock].concat();
    let conversion = convert(&[("game.sav", &file)], &sized(32 * KIB)).unwrap();
    assert!(conversion.outputs[0].bytes == save);
    assert!(conversion.warnings[0].contains("clock"));
}

#[test]
fn a_ps2_export_has_no_raw_form() {
    let psv = ps2_fixtures::build(
        ps2_fixtures::Container::Psv,
        &[(
            "BASLUS-20370-01",
            vec![("BASLUS-20370-01", pattern(512, 42))],
        )],
    );
    assert_eq!(
        unwrap_save_container(&psv).map(|(container, _)| container.kind()),
        Some(SaveContainerKind::Ps3Psv)
    );
    assert_eq!(
        error_code(convert(&[("game.psv", &psv)], &raw())),
        "save_convert_source_unsupported"
    );
}
