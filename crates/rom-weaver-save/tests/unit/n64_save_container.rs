use std::collections::BTreeMap;

use super::schema::{
    FieldDefinition, GameDefinition, SchemaSaveHandler, SignatureDefinition, Storage,
    test_controller_pak,
};
use super::*;

const COMBINED: usize = 0x800 + 4 * 0x8000 + 0x8000 + 0x20000;
const PAK_SERIAL: &str = "NTST";
const SRAM_SIGNATURE: &[u8] = b"SRAM";
const FLASH_SIGNATURE: &[u8] = b"FLSH";

fn registry() -> SaveGameRegistry {
    let mut eeprom = GameDefinition::new("eeprom-demo".into(), "EEPROM".into(), "n64".into(), 512);
    eeprom.fields = vec![FieldDefinition::new(
        "gold".into(),
        "gold".into(),
        0x10,
        Storage::U8,
    )];
    let mut sram = GameDefinition::new("sram-demo".into(), "SRAM".into(), "n64".into(), 0x8000);
    sram.fields = vec![FieldDefinition::new(
        "gold".into(),
        "gold".into(),
        0x104,
        Storage::U8,
    )];
    sram.signatures.push(SignatureDefinition {
        offset: 0x100,
        bytes: SRAM_SIGNATURE.to_vec(),
    });
    let mut pak = GameDefinition::new("pak-demo".into(), "Pak".into(), "nintendo-64".into(), 0x100);
    pak.fields = vec![FieldDefinition::new(
        "gold".into(),
        "gold".into(),
        0x20,
        Storage::U8,
    )];
    pak.runtime.controller_pak = Some(PAK_SERIAL.into());
    pak.runtime.save_format = Some("n64_controller_pak_32k".into());
    let mut flash = GameDefinition::new("flash-demo".into(), "Flash".into(), "n64".into(), 0x20000);
    flash.fields = vec![FieldDefinition::new(
        "gold".into(),
        "gold".into(),
        0x104,
        Storage::U8,
    )];
    flash.signatures.push(SignatureDefinition {
        offset: 0x100,
        bytes: FLASH_SIGNATURE.to_vec(),
    });
    [eeprom, sram, pak, flash].into_iter().fold(
        SaveGameRegistry {
            handlers: Vec::new(),
        },
        |registry, game| {
            registry.with_handler(SchemaSaveHandler::new(game, BTreeMap::new()).unwrap())
        },
    )
}

fn identity(registry: &SaveGameRegistry, id: &str) -> SaveGameIdentity {
    registry
        .definitions()
        .into_iter()
        .find(|definition| definition.identity.id == id)
        .unwrap()
        .identity
}

fn input(bytes: Vec<u8>, game: Option<&str>) -> SaveDetectionInput {
    SaveDetectionInput {
        bytes,
        selected_game: game.map(str::to_owned),
        rom_sha1: None,
    }
}

fn set_gold(registry: &SaveGameRegistry, bytes: Vec<u8>, id: &str, value: u32) -> Vec<u8> {
    let edit = SaveEdit {
        field: "gold".into(),
        value: SaveValue::U32(value),
    };
    let game = identity(registry, id);
    registry
        .apply(&input(bytes, Some(id)), &game, &[edit], false)
        .unwrap()
        .bytes
        .unwrap()
}

fn changed(before: &[u8], after: &[u8]) -> Vec<usize> {
    (0..before.len())
        .filter(|&i| before[i] != after[i])
        .collect()
}

fn combined_with(offset: usize, bytes: &[u8]) -> Vec<u8> {
    let mut file = vec![0x5au8; COMBINED];
    file[offset..offset + bytes.len()].copy_from_slice(bytes);
    file
}

#[test]
fn a_combined_srm_edits_each_device_in_place() {
    let registry = registry();
    let mut sram = vec![0u8; 0x8000];
    sram[0x100..0x104].copy_from_slice(SRAM_SIGNATURE);
    let sram_offset = 0x800 + 4 * 0x8000;
    let file = combined_with(sram_offset, &sram);
    let edited = set_gold(&registry, file.clone(), "sram-demo", 0x77);
    assert_eq!(changed(&file, &edited), vec![sram_offset + 0x104]);

    let file = vec![0x5au8; COMBINED];
    let edited = set_gold(&registry, file.clone(), "eeprom-demo", 0x11);
    assert_eq!(changed(&file, &edited), vec![0x10]);

    let pak = test_controller_pak(&[(PAK_SERIAL, &[5])]);
    let file = combined_with(0x800 + 2 * 0x8000, &pak);
    let edited = set_gold(&registry, file.clone(), "pak-demo", 0x99);
    assert_eq!(
        changed(&file, &edited),
        vec![0x800 + 2 * 0x8000 + 5 * 0x100 + 0x20]
    );
}

#[test]
fn a_combined_srm_is_detected_by_its_save_signature() {
    let registry = registry();
    let mut sram = vec![0u8; 0x8000];
    sram[0x100..0x104].copy_from_slice(SRAM_SIGNATURE);
    let file = combined_with(0x800 + 4 * 0x8000, &sram);
    let recognition = registry.detect(&input(file, None));
    assert_eq!(recognition.candidates.len(), 1);
    assert_eq!(recognition.candidates[0].identity.id, "sram-demo");
}

#[test]
fn a_mupen64plus_mpk_edits_only_the_pak_holding_the_note() {
    let registry = registry();
    let empty = test_controller_pak(&[]);
    let used = test_controller_pak(&[(PAK_SERIAL, &[7])]);
    let file = [empty.clone(), empty.clone(), empty, used].concat();
    let recognition = registry.detect(&input(file.clone(), Some("pak-demo")));
    assert_eq!(recognition.candidates[0].identity.id, "pak-demo");
    let edited = set_gold(&registry, file.clone(), "pak-demo", 0x42);
    assert_eq!(changed(&file, &edited), vec![3 * 0x8000 + 7 * 0x100 + 0x20]);
}

#[test]
fn a_flash_sized_file_that_is_not_a_pak_set_is_left_alone() {
    let registry = registry();
    let recognition = registry.detect(&input(vec![0xffu8; 4 * 0x8000], None));
    assert!(recognition.candidates.is_empty());
}

#[test]
fn word_swapped_sram_is_edited_and_written_back_swapped() {
    let registry = registry();
    let mut sram = vec![0u8; 0x8000];
    sram[0x100..0x104].copy_from_slice(SRAM_SIGNATURE);
    sram[0x104] = 0x10;
    let swapped: Vec<u8> = sram
        .chunks(4)
        .flat_map(|word| word.iter().rev())
        .copied()
        .collect();
    let recognition = registry.detect(&input(swapped.clone(), None));
    assert_eq!(recognition.candidates[0].identity.id, "sram-demo");
    let edited = set_gold(&registry, swapped.clone(), "sram-demo", 0x20);
    // Logical byte 0x104 is the first byte of a word.
    // It sits at the word's last position.
    assert_eq!(changed(&swapped, &edited), vec![0x107]);
    assert_eq!(edited[0x107], 0x20);

    let plain = set_gold(&registry, sram.clone(), "sram-demo", 0x20);
    assert_eq!(changed(&sram, &plain), vec![0x104]);
}

#[test]
fn word_swapped_flash_is_edited_and_written_back_swapped() {
    let registry = registry();
    let mut flash = vec![0xffu8; 0x20000];
    flash[0x100..0x104].copy_from_slice(FLASH_SIGNATURE);
    flash[0x104] = 0x10;
    let swapped: Vec<u8> = flash
        .chunks(4)
        .flat_map(|word| word.iter().rev())
        .copied()
        .collect();
    let recognition = registry.detect(&input(swapped.clone(), None));
    assert_eq!(recognition.candidates[0].identity.id, "flash-demo");
    let edited = set_gold(&registry, swapped.clone(), "flash-demo", 0x20);
    assert_eq!(changed(&swapped, &edited), vec![0x107]);
    assert_eq!(edited[0x107], 0x20);

    let plain = set_gold(&registry, flash.clone(), "flash-demo", 0x20);
    assert_eq!(changed(&flash, &plain), vec![0x104]);
}

#[test]
fn a_combined_srm_with_word_swapped_sram_is_edited_and_written_back_swapped() {
    let registry = registry();
    let mut sram = vec![0u8; 0x8000];
    sram[0x100..0x104].copy_from_slice(SRAM_SIGNATURE);
    let swapped: Vec<u8> = sram
        .chunks(4)
        .flat_map(|word| word.iter().rev())
        .copied()
        .collect();
    let sram_offset = 0x800 + 4 * 0x8000;
    let file = combined_with(sram_offset, &swapped);
    let edited = set_gold(&registry, file.clone(), "sram-demo", 0x31);
    assert_eq!(changed(&file, &edited), vec![sram_offset + 0x107]);
}

#[test]
fn raw_save_is_the_window_the_game_edits() {
    let registry = registry();
    let raw_save = |file: Vec<u8>, id: &str| {
        registry
            .raw_save(&input(file, Some(id)), &identity(&registry, id))
            .unwrap()
    };

    let mut sram = vec![0u8; 0x8000];
    sram[0x100..0x104].copy_from_slice(SRAM_SIGNATURE);
    sram[0x7fff] = 0x42;
    let sram_offset = 0x800 + 4 * 0x8000;
    let plain = raw_save(combined_with(sram_offset, &sram), "sram-demo");
    assert_eq!(plain.len(), 0x8000);
    assert_eq!(plain, sram);

    let swapped: Vec<u8> = sram
        .chunks(4)
        .flat_map(|word| word.iter().rev())
        .copied()
        .collect();
    let from_swapped = raw_save(combined_with(sram_offset, &swapped), "sram-demo");
    assert_eq!(from_swapped, sram, "the game's byte order, not the file's");

    let eeprom = raw_save(vec![0x5au8; COMBINED], "eeprom-demo");
    assert_eq!(eeprom, vec![0x5au8; 512]);

    let empty = test_controller_pak(&[]);
    let used = test_controller_pak(&[(PAK_SERIAL, &[7])]);
    let mpk = [empty.clone(), empty.clone(), empty, used.clone()].concat();
    assert_eq!(raw_save(mpk, "pak-demo"), used);
}

#[test]
fn raw_save_of_a_file_without_a_window_is_the_whole_file() {
    let registry = registry();
    let mut sram = vec![0u8; 0x8000];
    sram[0x100..0x104].copy_from_slice(SRAM_SIGNATURE);
    let raw = registry
        .raw_save(
            &input(sram.clone(), Some("sram-demo")),
            &identity(&registry, "sram-demo"),
        )
        .unwrap();
    assert_eq!(raw, sram);
}
