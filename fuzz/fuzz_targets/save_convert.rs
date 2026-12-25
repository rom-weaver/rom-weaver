#![no_main]
//! Fuzzes the save wrappers and every conversion target with files that open like a known wrapper.
use libfuzzer_sys::fuzz_target;
use rom_weaver_core::save::{
    SaveConvertInput, SaveConvertOptions, SaveLayout, SaveSystem, convert_save,
    unwrap_save_container_for,
};

const PSU_ENTRY: usize = 0x200;
/// The opening bytes of each wrapper, with the size of its fixed header.
const OPENINGS: &[(&[u8], usize)] = &[
    (b"", 0),
    (b"#RZIPv\x01#", 20),
    (b"#RZIPv\x02#", 20),
    (b"NocashGbaBackupMediaSavDataFile\x1a", 0x44),
    (b"ARDS000000000001", 500),
    (b"\x51\0\0\0\0\x20\0\0\xff\xffBASLUS-00001", 128),
    (b"BASLUS-00001", 54),
    (b"GCSAVE", 0x110),
    (b"DATELGC_SAVE", 0x80),
    (b"123-456-STD", 0x1040),
    (b"Ps2PowerSave", 0x54),
    (b"CFU\0", 8),
    (b"\x0d\0\0\0SharkPortSave", 17),
    (b"\0VSP", 0x3c),
    (b"\0PMV", 128),
    (b"VgsM", 64),
    (b"\x27\x84\0\0", PSU_ENTRY),
];
/// Payload sizes that a layout accepts, besides the length of the input itself.
const SIZES: &[usize] = &[0, 512, 0x2000, 0x8000, 0x1_0000, 0x2_0000, 296_960];

fn build(data: &[u8]) -> Vec<u8> {
    let (opening, header) = OPENINGS[usize::from(data[0]) % OPENINGS.len()];
    let mut file = opening.to_vec();
    file.resize(header.max(opening.len()), 0);
    if opening == OPENINGS[OPENINGS.len() - 1].0 {
        // The `.` entry that makes the file a `.psu`.
        file.extend_from_slice(b"\x27\x84\0\0");
        file.resize(PSU_ENTRY + 0x40, 0);
        file.push(b'.');
        file.resize(2 * PSU_ENTRY, 0);
    }
    let size = SIZES[usize::from(data[1]) % SIZES.len()];
    let body = &data[3..];
    file.extend_from_slice(body);
    file.resize(file.len() + size.saturating_sub(body.len()), data[2]);
    // Overwrite header fields, which the opening left empty.
    for change in body.chunks_exact(3).take(32) {
        let offset = usize::from(u16::from_le_bytes([change[0], change[1]])) % file.len().max(1);
        if let Some(byte) = file.get_mut(offset) {
            *byte ^= change[2];
        }
    }
    file
}

fuzz_target!(|data: &[u8]| {
    if data.len() < 4 {
        return;
    }
    let file = build(data);
    if let Some((container, inner)) = unwrap_save_container_for(&file, None) {
        let same = container.wrap(&inner).expect("an unwrapped save fits");
        // A checksum or signature that does not match gives a warning, and wrapping repairs it.
        if container.output_extension().is_none() && container.warnings().is_empty() {
            assert!(same == file, "an untouched save changed its file");
        }
        let mut edited = inner;
        if let Some(byte) = edited.last_mut() {
            *byte ^= 0x5a;
        }
        let _ = container.wrap(&edited);
    }
    let name = ["a.sav", "a.mpk", "a.eep", "a.srm"][usize::from(data[2]) % 4];
    let input = [SaveConvertInput { name, bytes: &file }];
    let layouts = SaveLayout::ALL
        .into_iter()
        .filter(|layout| *layout != SaveLayout::Retroarch)
        .map(SaveConvertOptions::new);
    let systems = SaveSystem::ALL
        .into_iter()
        .map(|system| SaveConvertOptions {
            system: Some(system),
            rom: (system == SaveSystem::Genesis).then_some(data),
            ..SaveConvertOptions::new(SaveLayout::Retroarch)
        });
    for options in layouts.chain(systems) {
        if let Ok(conversion) = convert_save(&input, &options) {
            assert!(!conversion.outputs.is_empty());
        }
    }
});
