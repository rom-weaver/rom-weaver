//! Header parsing over constructed ROM headers, one per covered system. Field values follow the
//! layouts in Pan Docs, GBATEK, the SNES development manual, the iNES / NES 2.0 spec and the
//! Sega Mega Drive and Master System header references.

use super::*;

fn parse_with(
    bytes: &[u8],
    extension: Option<&str>,
    gba_save_marker: Option<usize>,
) -> RomHeaderInfo {
    let prefix = &bytes[..bytes.len().min(ROM_HEADER_SCAN_BYTES)];
    let tail = &bytes[bytes.len().saturating_sub(ROM_TAIL_BYTES)..];
    parse_rom_header(&RomHeaderSource {
        prefix,
        tail,
        len: bytes.len() as u64,
        extension,
        gba_save_marker,
        snes_exhirom_header: None,
    })
    .expect("header should parse")
}

fn parse(bytes: &[u8], extension: &str) -> RomHeaderInfo {
    parse_with(bytes, Some(extension), None)
}

fn field<'a>(info: &'a RomHeaderInfo, name: &str) -> Option<&'a str> {
    info.fields
        .iter()
        .find(|field| field.name == name)
        .map(|field| field.value.as_str())
}

fn snes_lorom() -> Vec<u8> {
    let mut rom = vec![0xA5_u8; 0x80000];
    let header = 0x7FC0;
    rom[header..header + 21].copy_from_slice(b"HEADER TEST          ");
    rom[header + 0x15] = 0x30; // LoROM, FastROM
    rom[header + 0x16] = 0x02; // ROM+RAM+Battery
    rom[header + 0x17] = 0x09; // 512 KiB
    rom[header + 0x18] = 0x03; // 8 KiB SRAM
    rom[header + 0x19] = 0x02; // Europe
    rom[header + 0x1A] = 0x33; // extended header
    rom[header + 0x1B] = 0x01;
    rom[header - 0x10..header - 0x0A].copy_from_slice(b"01AHTP");
    rom[header + 0x1C..header + 0x20].copy_from_slice(&[0x34, 0x12, 0xCB, 0xED]);
    rom
}

#[test]
fn snes_lorom_header_fields() {
    let info = parse(&snes_lorom(), ".sfc");
    assert_eq!(info.system, "snes");
    assert_eq!(info.header_offset, 0x7FC0);
    assert_eq!(info.title.as_deref(), Some("HEADER TEST"));
    assert_eq!(info.maker.as_deref(), Some("01"));
    assert_eq!(info.game_code.as_deref(), Some("AHTP"));
    assert_eq!(info.region.as_deref(), Some("Europe"));
    assert_eq!(info.version.as_deref(), Some("1.1"));
    assert_eq!(info.cartridge_type.as_deref(), Some("ROM+RAM+Battery"));
    assert_eq!(info.rom_size_bytes, Some(512 * 1024));
    assert_eq!(info.save_type.as_deref(), Some("Battery-backed SRAM"));
    assert_eq!(info.save_size_bytes, Some(8 * 1024));
    assert_eq!(field(&info, "Map mode"), Some("LoROM, FastROM (0x30)"));
    assert_eq!(info.stored_checksum().as_deref(), Some("0xEDCB"));
    assert_eq!(info.checksum_profile(), Some("snes"));
    assert_eq!(info.removable_header, None);
}

#[test]
fn snes_copier_header_moves_the_internal_header() {
    let mut rom = vec![0_u8; ROM_HEADER_BYTES];
    rom.extend(snes_lorom());
    let info = parse(&rom, ".smc");
    assert_eq!(info.header_offset, 0x7FC0 + 512);
    assert_eq!(info.title.as_deref(), Some("HEADER TEST"));
    let header = info.removable_header.expect("copier header");
    assert_eq!(header.kind, "snes-copier");
    assert_eq!(header.bytes, 512);
    assert!(!header.kept_by_default);
}

#[test]
fn snes_hirom_coprocessor_header() {
    let mut rom = vec![0_u8; 0x100000];
    let header = 0xFFC0;
    rom[header..header + 21].copy_from_slice(b"HIROM TEST           ");
    rom[header + 0x15] = 0x21; // HiROM, SlowROM
    rom[header + 0x16] = 0x35; // SA-1 + RAM + Battery
    rom[header + 0x17] = 0x0A;
    rom[header + 0x18] = 0x05;
    rom[header + 0x19] = 0x00;
    rom[header + 0x1A] = 0x01;
    let info = parse(&rom, ".sfc");
    assert_eq!(info.header_offset, 0xFFC0);
    assert_eq!(field(&info, "Map mode"), Some("HiROM, SlowROM (0x21)"));
    assert_eq!(info.cartridge_type.as_deref(), Some("ROM+SA-1+RAM+Battery"));
    assert_eq!(info.rom_size_bytes, Some(1024 * 1024));
    assert_eq!(info.save_size_bytes, Some(32 * 1024));
    assert_eq!(info.region.as_deref(), Some("Japan"));
    assert_eq!(info.maker.as_deref(), Some("0x01"));
}

#[test]
fn ines_and_nes2_headers() {
    let mut nes = b"NES\x1A".to_vec();
    nes.extend([8, 16, 0x43, 0x00, 0, 0, 0, 0, 0, 0, 0, 0]);
    nes.resize(16 + 8 * 16384 + 16 * 8192, 0);
    let info = parse(&nes, ".nes");
    assert_eq!(info.system, "nes");
    assert_eq!(info.cartridge_type.as_deref(), Some("Mapper 4 (MMC3)"));
    assert_eq!(field(&info, "Format"), Some("iNES"));
    assert_eq!(field(&info, "PRG ROM"), Some("128 KiB"));
    assert_eq!(field(&info, "CHR ROM"), Some("128 KiB"));
    assert_eq!(field(&info, "Mirroring"), Some("Vertical"));
    assert_eq!(info.save_type.as_deref(), Some("Battery-backed PRG RAM"));
    let header = info.removable_header.as_ref().expect("iNES header");
    assert_eq!(header.kind, "ines");
    assert!(header.kept_by_default);

    // NES 2.0: mapper 268 submapper 1, PRG-NVRAM 64 << 7 = 8 KiB, PAL.
    let mut nes2 = b"NES\x1A".to_vec();
    nes2.extend([2, 1, 0xC2, 0x08, 0x11, 0x00, 0x70, 0, 0x01, 0, 0, 0]);
    nes2.resize(16 + 2 * 16384 + 8192, 0);
    let info = parse(&nes2, ".nes");
    assert_eq!(field(&info, "Format"), Some("NES 2.0"));
    assert_eq!(info.cartridge_type.as_deref(), Some("Mapper 268"));
    assert_eq!(field(&info, "Submapper"), Some("1"));
    assert_eq!(info.save_size_bytes, Some(8 * 1024));
    assert_eq!(info.region.as_deref(), Some("PAL"));
}

#[test]
fn nes2_exponent_rom_size() {
    // 2^4 * (1*2+1) = 48 bytes when the high nibble is 0xF.
    assert_eq!(nes_rom_size(0b0001_0001, Some(0x0F), 16 * 1024), 48);
    assert_eq!(nes_rom_size(2, Some(1), 16 * 1024), 258 * 16 * 1024);
}

#[test]
fn fds_with_and_without_fwnes_header() {
    let mut block = b"\x01*NINTENDO-HVC*".to_vec();
    block.extend([0x01, b'Z', b'E', b'L', b' ', 0x02]);
    let mut raw = block.clone();
    raw.resize(65_500 * 2, 0);
    let info = parse(&raw, ".fds");
    assert_eq!(info.system, "fds");
    assert_eq!(info.maker.as_deref(), Some("0x01"));
    assert_eq!(info.game_code.as_deref(), Some("ZEL"));
    assert_eq!(info.version.as_deref(), Some("2"));
    assert_eq!(field(&info, "Disk sides"), Some("2"));

    let mut fwnes = b"FDS\x1A\x01".to_vec();
    fwnes.resize(16, 0);
    fwnes.extend(block);
    fwnes.resize(16 + 65_500, 0);
    let info = parse(&fwnes, ".fds");
    assert_eq!(info.header_offset, 16);
    assert_eq!(field(&info, "Disk sides"), Some("1"));
    assert_eq!(
        info.removable_header.map(|header| header.kind).as_deref(),
        Some("fwnes")
    );
}

#[test]
fn game_boy_color_header() {
    let mut rom = vec![0_u8; 0x10000];
    rom[0x104..0x134].copy_from_slice(&GAME_BOY_NINTENDO_LOGO);
    rom[0x134..0x13F].copy_from_slice(b"HEADERTEST\0");
    rom[0x143] = 0x80;
    rom[0x144..0x146].copy_from_slice(b"01");
    rom[0x146] = 0x03;
    rom[0x147] = 0x10;
    rom[0x148] = 0x01;
    rom[0x149] = 0x03;
    rom[0x14A] = 0x01;
    rom[0x14B] = 0x33;
    rom[0x14C] = 0x02;
    rom[0x14D] = 0xAB;
    rom[0x14E..0x150].copy_from_slice(&[0x12, 0x34]);
    let info = parse(&rom, ".gbc");
    assert_eq!(info.system, "game-boy-color");
    assert_eq!(info.title.as_deref(), Some("HEADERTEST"));
    assert_eq!(info.maker.as_deref(), Some("01"));
    assert_eq!(
        info.cartridge_type.as_deref(),
        Some("MBC3+TIMER+RAM+BATTERY")
    );
    assert_eq!(info.rom_size_bytes, Some(64 * 1024));
    assert_eq!(
        info.save_type.as_deref(),
        Some("Battery-backed SRAM with real-time clock")
    );
    assert_eq!(info.save_size_bytes, Some(32 * 1024));
    assert_eq!(info.region.as_deref(), Some("Overseas"));
    assert_eq!(info.version.as_deref(), Some("2"));
    assert_eq!(field(&info, "Super Game Boy"), Some("Yes"));
    assert_eq!(info.stored_checksum().as_deref(), Some("0xAB 0x1234"));
    assert_eq!(info.checksum_profile(), Some("game-boy"));
}

#[test]
fn game_boy_mbc2_save_and_old_licensee() {
    let mut rom = vec![0_u8; 0x8000];
    rom[0x104..0x134].copy_from_slice(&GAME_BOY_NINTENDO_LOGO);
    rom[0x134..0x138].copy_from_slice(b"MBC2");
    rom[0x147] = 0x06;
    rom[0x14B] = 0x01;
    let info = parse(&rom, ".gb");
    assert_eq!(info.system, "game-boy");
    assert_eq!(info.save_type.as_deref(), Some("Battery-backed MBC2 RAM"));
    assert_eq!(info.save_size_bytes, Some(512));
    assert_eq!(info.region.as_deref(), Some("Japan"));
    assert_eq!(info.maker.as_deref(), Some("0x01"));
}

fn gba_header() -> Vec<u8> {
    let mut header = vec![0_u8; 0xC0];
    header[4..0xA0].copy_from_slice(&rom_weaver_checksum::rom_headers::GBA_NINTENDO_LOGO);
    header[0xA0..0xAB].copy_from_slice(b"HEADER TEST");
    header[0xAC..0xB0].copy_from_slice(b"AHTE");
    header[0xB0..0xB2].copy_from_slice(b"01");
    header[0xB2] = 0x96;
    header
}

#[test]
fn gba_header_and_save_library() {
    let mut rom = vec![0_u8; 0x1000];
    rom[..0xC0].copy_from_slice(&gba_header());
    rom[0x800..0x80C].copy_from_slice(b"FLASH1M_V103");
    let (index, _) = find_gba_save_marker(&rom).expect("save marker");
    let info = parse_with(&rom, Some(".gba"), Some(index));
    assert_eq!(info.system, "gba");
    assert_eq!(info.title.as_deref(), Some("HEADER TEST"));
    assert_eq!(info.game_code.as_deref(), Some("AHTE"));
    assert_eq!(info.region.as_deref(), Some("USA"));
    assert_eq!(info.maker.as_deref(), Some("01"));
    assert_eq!(info.save_type.as_deref(), Some("Flash"));
    assert_eq!(info.save_size_bytes, Some(128 * 1024));
    assert_eq!(info.checksum_profile(), Some("gba"));
}

#[test]
fn gba_save_marker_prefers_the_earliest_name() {
    let bytes = b"....SRAM_V113....EEPROM_V124".to_vec();
    assert_eq!(
        find_gba_save_marker(&bytes).map(|(index, _)| index),
        Some(2)
    );
    assert!(gba_save_marker_overlap() >= b"FLASH512_V".len());
}

#[test]
fn nds_header() {
    let mut rom = vec![0_u8; 0x200];
    rom[..11].copy_from_slice(b"HEADER TEST");
    rom[0x0C..0x10].copy_from_slice(b"AHTJ");
    rom[0x10..0x12].copy_from_slice(b"01");
    rom[0x14] = 0x07;
    rom[0x1E] = 0x01;
    rom[0xC0..0xC4].copy_from_slice(&GBA_HEADER_MAGIC[..4]);
    rom[0x15E..0x160].copy_from_slice(&[0xCD, 0xAB]);
    let info = parse(&rom, ".nds");
    assert_eq!(info.system, "nds");
    assert_eq!(info.game_code.as_deref(), Some("AHTJ"));
    assert_eq!(info.region.as_deref(), Some("Japan"));
    assert_eq!(field(&info, "Chip capacity"), Some("16 MiB"));
    assert_eq!(info.stored_checksum().as_deref(), Some("0xABCD"));
    assert_eq!(info.checksum_profile(), Some("nds"));
}

fn n64_big_endian() -> Vec<u8> {
    let mut rom = vec![0_u8; 0x1000];
    rom[..4].copy_from_slice(&[0x80, 0x37, 0x12, 0x40]);
    rom[0x08..0x0C].copy_from_slice(&[0x80, 0x00, 0x04, 0x00]);
    rom[0x10..0x18].copy_from_slice(&[0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77, 0x88]);
    rom[0x20..0x34].copy_from_slice(b"HEADER TEST         ");
    rom[0x3B..0x40].copy_from_slice(b"NHTP\x02");
    rom
}

#[test]
fn n64_header_in_every_byte_order() {
    let z64 = n64_big_endian();
    let mut v64 = z64.clone();
    for pair in v64.chunks_exact_mut(2) {
        pair.swap(0, 1);
    }
    let mut n64 = z64.clone();
    for word in n64.chunks_exact_mut(4) {
        word.reverse();
    }
    for (bytes, order) in [
        (z64, N64ByteOrder::BigEndian),
        (v64, N64ByteOrder::ByteSwapped),
        (n64, N64ByteOrder::LittleEndian),
    ] {
        let info = parse(&bytes, ".z64");
        assert_eq!(info.system, "n64");
        assert_eq!(info.byte_order, Some(order));
        assert_eq!(info.title.as_deref(), Some("HEADER TEST"));
        assert_eq!(info.game_code.as_deref(), Some("NHTP"));
        assert_eq!(info.region.as_deref(), Some("Europe"));
        assert_eq!(info.version.as_deref(), Some("1.2"));
        assert_eq!(info.cartridge_type.as_deref(), Some("Cartridge"));
        assert_eq!(field(&info, "Entry point"), Some("0x80000400"));
        assert_eq!(
            info.stored_checksum().as_deref(),
            Some("0x11223344 0x55667788")
        );
    }
}

#[test]
fn n64_checksum_only_judged_for_the_6102_seed() {
    let mut rom = n64_big_endian();
    assert_eq!(parse(&rom, ".z64").checksum_profile(), Some("n64"));
    // Trailer bytes that give the boot code the CRC32 of CIC-6105.
    rom[0x0FFC..0x1000].copy_from_slice(&[0x8F, 0xE6, 0x5E, 0x21]);
    let info = parse(&rom, ".z64");
    assert_eq!(field(&info, "CIC"), Some("6105"));
    assert_eq!(info.checksum_profile(), None);
}

#[test]
fn mega_drive_header() {
    let mut rom = vec![0_u8; 0x200];
    rom[0x100..0x110].copy_from_slice(b"SEGA MEGA DRIVE ");
    rom[0x110..0x120].copy_from_slice(b"(C)SEGA 1991.APR");
    rom[0x120..0x150].copy_from_slice(&[b' '; 0x30]);
    rom[0x120..0x12B].copy_from_slice(b"DOMESTIC NM");
    rom[0x150..0x180].copy_from_slice(&[b' '; 0x30]);
    rom[0x150..0x15B].copy_from_slice(b"HEADER TEST");
    rom[0x180..0x18E].copy_from_slice(b"GM 00001009-01");
    rom[0x18E..0x190].copy_from_slice(&[0x26, 0x4A]);
    rom[0x1A0..0x1A8].copy_from_slice(&[0, 0, 0, 0, 0, 0x07, 0xFF, 0xFF]);
    rom[0x1B0..0x1BC].copy_from_slice(&[
        b'R', b'A', 0xF8, 0x20, 0, 0x20, 0, 0x01, 0, 0x20, 0x3F, 0xFF,
    ]);
    rom[0x1F0..0x1F3].copy_from_slice(b"JUE");
    let info = parse(&rom, ".md");
    assert_eq!(info.system, "mega-drive");
    assert_eq!(info.system_name, "Sega Mega Drive / Genesis");
    assert_eq!(info.title.as_deref(), Some("HEADER TEST"));
    assert_eq!(field(&info, "Domestic title"), Some("DOMESTIC NM"));
    assert_eq!(info.maker.as_deref(), Some("SEGA"));
    assert_eq!(info.game_code.as_deref(), Some("GM 00001009"));
    assert_eq!(info.version.as_deref(), Some("01"));
    assert_eq!(info.rom_size_bytes, Some(512 * 1024));
    assert_eq!(info.save_type.as_deref(), Some("Battery-backed SRAM"));
    assert_eq!(info.save_size_bytes, Some(8 * 1024));
    assert_eq!(info.region.as_deref(), Some("Japan, USA, Europe"));
    assert_eq!(info.stored_checksum().as_deref(), Some("0x264A"));
    assert_eq!(info.checksum_profile(), Some("sega-genesis"));
}

#[test]
fn mega_drive_hex_region_digit() {
    assert_eq!(mega_drive_region(b"4  ").as_deref(), Some("USA"));
    assert_eq!(
        mega_drive_region(b"F  ").as_deref(),
        Some("Japan, USA, Europe")
    );
    assert_eq!(mega_drive_region(b"   "), None);
}

#[test]
fn master_system_and_game_gear_tmr_headers() {
    let mut rom = vec![0_u8; 0x20000];
    rom[0x7FF0..0x7FF8].copy_from_slice(&SMS_TMR_SEGA_MAGIC);
    rom[0x7FFA..0x7FFC].copy_from_slice(&[0x34, 0x12]);
    rom[0x7FFC] = 0x26;
    rom[0x7FFD] = 0x70;
    rom[0x7FFE] = 0x02;
    rom[0x7FFF] = 0x4F;
    let info = parse(&rom, ".sms");
    assert_eq!(info.system, "master-system");
    assert_eq!(info.region.as_deref(), Some("Export"));
    assert_eq!(info.game_code.as_deref(), Some("7026"));
    assert_eq!(info.version.as_deref(), Some("2"));
    assert_eq!(info.rom_size_bytes, Some(128 * 1024));
    assert_eq!(info.stored_checksum().as_deref(), Some("0x1234"));

    rom[0x7FFF] = 0x7F;
    let info = parse(&rom, ".sms");
    assert_eq!(info.system, "game-gear");
    assert_eq!(info.region.as_deref(), Some("International"));
    assert_eq!(info.checksum_profile(), Some("sms-gg"));
}

#[test]
fn neo_geo_pocket_color_header() {
    let mut rom = vec![0_u8; 0x200];
    rom[..NGP_COPYRIGHT_MAGIC.len()].copy_from_slice(&NGP_COPYRIGHT_MAGIC);
    rom[0x1C..0x20].copy_from_slice(&[0x10, 0x00, 0x20, 0x00]);
    rom[0x20..0x22].copy_from_slice(&[0x34, 0x00]);
    rom[0x22] = 0x01;
    rom[0x23] = 0x10;
    rom[0x24..0x30].copy_from_slice(b"HEADER TEST ");
    let info = parse(&rom, ".ngc");
    assert_eq!(info.system, "neo-geo-pocket-color");
    assert_eq!(info.title.as_deref(), Some("HEADER TEST"));
    assert_eq!(info.game_code.as_deref(), Some("0034"));
    assert_eq!(field(&info, "Entry point"), Some("0x00200010"));
}

#[test]
fn virtual_boy_header_at_the_end() {
    let mut rom = vec![0_u8; 0x2000];
    let header = rom.len() - ROM_TAIL_BYTES;
    rom[header..header + 11].copy_from_slice(b"HEADER TEST");
    rom[header + 0x19..header + 0x1B].copy_from_slice(b"01");
    rom[header + 0x1B..header + 0x1F].copy_from_slice(b"VHTE");
    rom[header + 0x1F] = 0x01;
    let info = parse(&rom, ".vb");
    assert_eq!(info.system, "virtual-boy");
    assert_eq!(info.header_offset, header as u64);
    assert_eq!(info.title.as_deref(), Some("HEADER TEST"));
    assert_eq!(info.game_code.as_deref(), Some("VHTE"));
    assert_eq!(info.region.as_deref(), Some("USA"));
    assert_eq!(info.version.as_deref(), Some("1.1"));
}

#[test]
fn atari_7800_and_lynx_headers() {
    let mut a78 = vec![0_u8; 128 + 0x8000];
    a78[0] = 3;
    a78[1..1 + A78_HEADER_MAGIC.len()].copy_from_slice(&A78_HEADER_MAGIC);
    a78[0x11..0x1C].copy_from_slice(b"HEADER TEST");
    a78[0x31..0x35].copy_from_slice(&0x8000_u32.to_be_bytes());
    a78[0x35..0x37].copy_from_slice(&0x0002_u16.to_be_bytes());
    a78[0x39] = 0x01;
    a78[0x3A] = 0x02;
    let info = parse(&a78, ".a78");
    assert_eq!(info.system, "atari-7800");
    assert_eq!(info.title.as_deref(), Some("HEADER TEST"));
    assert_eq!(info.rom_size_bytes, Some(0x8000));
    assert_eq!(
        info.cartridge_type.as_deref(),
        Some("SuperGame bank switching")
    );
    assert_eq!(info.region.as_deref(), Some("PAL"));
    assert_eq!(info.save_type.as_deref(), Some("SaveKey or AtariVox"));
    assert_eq!(
        info.removable_header.map(|header| header.kind).as_deref(),
        Some("a78")
    );

    let mut lnx = vec![0_u8; 64 + 0x20000];
    lnx[..4].copy_from_slice(&LNX_HEADER_MAGIC);
    lnx[4..6].copy_from_slice(&512_u16.to_le_bytes());
    lnx[8..10].copy_from_slice(&1_u16.to_le_bytes());
    lnx[10..21].copy_from_slice(b"HEADER TEST");
    lnx[42..47].copy_from_slice(b"Maker");
    lnx[58] = 2;
    let info = parse(&lnx, ".lnx");
    assert_eq!(info.system, "atari-lynx");
    assert_eq!(info.rom_size_bytes, Some(128 * 1024));
    assert_eq!(info.maker.as_deref(), Some("Maker"));
    assert_eq!(field(&info, "Rotation"), Some("Right"));
}

#[test]
fn pc_engine_copier_header_alone() {
    let mut rom = vec![0_u8; 512];
    rom.extend(vec![0x4C_u8; 0x40000]);
    let info = parse(&rom, ".pce");
    assert_eq!(info.system, "pc-engine");
    assert_eq!(
        info.removable_header.map(|header| header.kind).as_deref(),
        Some("pce-copier")
    );
}

#[test]
fn unknown_bytes_have_no_header() {
    let bytes = vec![0x55_u8; 0x4000];
    let tail = &bytes[bytes.len() - ROM_TAIL_BYTES..];
    let source = RomHeaderSource {
        prefix: &bytes,
        tail,
        len: bytes.len() as u64,
        extension: Some(".bin"),
        gba_save_marker: None,
        snes_exhirom_header: None,
    };
    assert!(parse_rom_header(&source).is_none());
}

#[test]
fn header_text_reads_jis_katakana_and_stops_at_nul() {
    assert_eq!(header_text(b"ABC\0DEF").as_deref(), Some("ABC"));
    assert_eq!(
        header_text(&[0xB1, 0xB2, b' ']).as_deref(),
        Some("\u{FF71}\u{FF72}")
    );
    assert_eq!(header_text(b"   "), None);
}

#[test]
fn byte_sizes_use_whole_units() {
    assert_eq!(format_bytes(512 * 1024), "512 KiB");
    assert_eq!(format_bytes(4 << 20), "4 MiB");
    assert_eq!(format_bytes(1000), "1000 bytes");
}

#[test]
fn each_gba_save_library_reports_its_save_size() {
    for (marker, size) in [
        (b"EEPROM_V124".as_slice(), None),
        (b"SRAM_F_V100", Some(32 * 1024)),
        (b"SRAM_V113", Some(32 * 1024)),
        (b"FLASH1M_V103", Some(128 * 1024)),
        (b"FLASH512_V131", Some(64 * 1024)),
        (b"FLASH_V126", Some(64 * 1024)),
    ] {
        let mut rom = vec![0_u8; 0x1000];
        rom[..0xC0].copy_from_slice(&gba_header());
        rom[0x800..0x800 + marker.len()].copy_from_slice(marker);
        let (index, _) = find_gba_save_marker(&rom).expect("save marker");

        let info = parse_with(&rom, Some(".gba"), Some(index));

        assert_eq!(
            info.save_size_bytes,
            size,
            "{}",
            String::from_utf8_lossy(marker)
        );
    }
}

#[test]
fn a_copier_header_with_nsrt_metadata_is_kept() {
    let mut rom = vec![0_u8; ROM_HEADER_BYTES];
    rom[0x1E8..0x1EC].copy_from_slice(b"NSRT");
    rom.extend(snes_lorom());

    let header = parse(&rom, ".smc").removable_header.expect("copier header");

    assert_eq!(header.kind, "snes-copier");
    assert!(header.nsrt);
    assert!(header.kept_by_default);
}

#[test]
fn nes2_header_names_its_timing_region() {
    for (timing, region) in [
        (0, "NTSC"),
        (1, "PAL"),
        (2, "Multiple regions"),
        (3, "Dendy"),
    ] {
        let mut rom = b"NES\x1A".to_vec();
        rom.extend([2, 1, 0, 0x08, 0, 0, 0, 0, timing, 0, 0, 0]);
        rom.resize(16 + 2 * 16384 + 8192, 0);
        assert_eq!(parse(&rom, ".nes").region.as_deref(), Some(region));
    }
}

#[test]
fn snes_destination_codes_name_their_region() {
    for (code, region) in [
        (0x00, Some("Japan")),
        (0x01, Some("USA")),
        (0x02, Some("Europe")),
        (0x03, Some("Sweden/Scandinavia")),
        (0x04, Some("Finland")),
        (0x05, Some("Denmark")),
        (0x06, Some("France")),
        (0x07, Some("Netherlands")),
        (0x08, Some("Spain")),
        (0x09, Some("Germany")),
        (0x0A, Some("Italy")),
        (0x0B, Some("China")),
        (0x0C, Some("Indonesia")),
        (0x0D, Some("Korea")),
        (0x0E, Some("International")),
        (0x0F, Some("Canada")),
        (0x10, Some("Brazil")),
        (0x11, Some("Australia")),
        (0xFF, None),
    ] {
        let mut rom = snes_lorom();
        rom[0x7FC0 + 0x19] = code;
        let info = parse(&rom, ".sfc");
        assert_eq!(info.region.as_deref(), region, "{code:#04x}");
    }
}

#[test]
fn handheld_game_codes_end_with_their_region() {
    for (code, region) in [
        (b'J', Some("Japan")),
        (b'E', Some("USA")),
        (b'P', Some("Europe")),
        (b'X', Some("Europe")),
        (b'Y', Some("Europe")),
        (b'Z', Some("Europe")),
        (b'D', Some("Germany")),
        (b'F', Some("France")),
        (b'I', Some("Italy")),
        (b'S', Some("Spain")),
        (b'H', Some("Netherlands")),
        (b'K', Some("Korea")),
        (b'C', Some("China")),
        (b'U', Some("Australia")),
        (b'O', Some("International")),
        (b'1', None),
    ] {
        let mut rom = gba_header();
        rom[0xAF] = code;
        let info = parse(&rom, ".gba");
        assert_eq!(info.region.as_deref(), region, "{}", char::from(code));
    }
}
