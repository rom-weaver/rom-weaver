use std::{cell::Cell, collections::BTreeMap, io};

use md5::{Digest, Md5};

use super::{has_disc_rule, ra_hash_disc};
use crate::platform_detection::{DiscSectorSource, platform};

const SECTOR: usize = 2048;

struct MemoryDisc {
    bytes: Vec<u8>,
}

impl MemoryDisc {
    fn new(sectors: usize) -> Self {
        Self {
            bytes: vec![0; sectors * SECTOR],
        }
    }

    fn write(&mut self, lba: usize, offset: usize, data: &[u8]) {
        let start = lba * SECTOR + offset;
        self.bytes[start..start + data.len()].copy_from_slice(data);
    }
}

impl DiscSectorSource for MemoryDisc {
    fn read_sectors(&self, lba: u64, count: u32) -> io::Result<Vec<u8>> {
        let start = lba as usize * SECTOR;
        let end = (start + count as usize * SECTOR).min(self.bytes.len());
        Ok(self.bytes.get(start..end).unwrap_or(&[]).to_vec())
    }
}

fn record(name: &[u8], lba: u32, len: u32) -> Vec<u8> {
    let mut record = vec![0u8; 33 + name.len()];
    if record.len() % 2 == 1 {
        record.push(0);
    }
    record[0] = record.len() as u8;
    record[2..6].copy_from_slice(&lba.to_le_bytes());
    record[10..14].copy_from_slice(&len.to_le_bytes());
    record[32] = name.len() as u8;
    record[33..33 + name.len()].copy_from_slice(name);
    record
}

/// Write a directory extent at `lba` holding `entries`.
fn write_directory(disc: &mut MemoryDisc, lba: usize, entries: &[Vec<u8>]) {
    let mut offset = 0;
    for entry in entries {
        disc.write(lba, offset, entry);
        offset += entry.len();
    }
}

/// An ISO 9660 disc whose root directory (LBA 20) holds `entries`.
fn iso(sectors: usize, entries: &[Vec<u8>]) -> MemoryDisc {
    let mut disc = MemoryDisc::new(sectors);
    disc.write(16, 0, &[1]);
    disc.write(16, 1, b"CD001");
    disc.write(16, 156, &record(&[0], 20, SECTOR as u32));
    write_directory(&mut disc, 20, entries);
    disc
}

fn pattern(len: usize, seed: u8) -> Vec<u8> {
    (0..len)
        .map(|i| (i as u8).wrapping_mul(7).wrapping_add(seed))
        .collect()
}

fn md5_hex(parts: &[&[u8]]) -> String {
    let mut hasher = Md5::new();
    for part in parts {
        hasher.update(part);
    }
    hasher
        .finalize()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

#[test]
fn ps1_hashes_boot_name_and_header_declared_exe_size() {
    // The executable spans three sectors. Its size field (4096) plus the 2048-byte header
    // covers all of them. The directory length still says one sector.
    let mut exe = pattern(3 * SECTOR, 3);
    exe[..8].copy_from_slice(b"PS-X EXE");
    exe[28..32].copy_from_slice(&4096u32.to_le_bytes());
    let cnf = b"BOOT = cdrom:\\SLUS_000.01;1\r\nTCB = 4\r\n";
    let mut disc = iso(
        40,
        &[
            record(b"SYSTEM.CNF;1", 22, cnf.len() as u32),
            record(b"SLUS_000.01;1", 24, SECTOR as u32),
        ],
    );
    disc.write(22, 0, cnf);
    disc.write(24, 0, &exe);
    let expected = md5_hex(&[b"SLUS_000.01", &exe]);
    assert_eq!(ra_hash_disc(platform::PS1, &disc), Some(expected));
}

#[test]
fn ps1_falls_back_to_psx_exe_with_directory_size_for_non_exe_header() {
    let body = pattern(3000, 9);
    let mut disc = iso(40, &[record(b"PSX.EXE;1", 24, body.len() as u32)]);
    disc.write(24, 0, &body);
    assert_eq!(
        ra_hash_disc(platform::PS1, &disc),
        Some(md5_hex(&[b"PSX.EXE", &body]))
    );
}

#[test]
fn ps2_uses_boot2_and_ignores_ps1_boot_line() {
    let body = pattern(2500, 5);
    let cnf = b"BOOT = cdrom:\\WRONG.00;1\nBOOT2 = cdrom0:\\SLES_123.45;1\nVER = 1.0\n";
    let mut disc = iso(
        40,
        &[
            record(b"SYSTEM.CNF;1", 22, cnf.len() as u32),
            record(b"SLES_123.45;1", 24, body.len() as u32),
        ],
    );
    disc.write(22, 0, cnf);
    disc.write(24, 0, &body);
    assert_eq!(
        ra_hash_disc(platform::PS2, &disc),
        Some(md5_hex(&[b"SLES_123.45", &body]))
    );
}

#[test]
fn psp_hashes_param_sfo_then_eboot() {
    let sfo = pattern(100, 1);
    let eboot = pattern(2100, 2);
    let mut disc = iso(40, &[record(b"PSP_GAME", 21, SECTOR as u32)]);
    write_directory(
        &mut disc,
        21,
        &[
            record(b"PARAM.SFO;1", 23, sfo.len() as u32),
            record(b"SYSDIR", 22, SECTOR as u32),
        ],
    );
    write_directory(
        &mut disc,
        22,
        &[record(b"EBOOT.BIN;1", 25, eboot.len() as u32)],
    );
    disc.write(23, 0, &sfo);
    disc.write(25, 0, &eboot);
    assert_eq!(
        ra_hash_disc(platform::PSP, &disc),
        Some(md5_hex(&[&sfo, &eboot]))
    );
}

#[test]
fn saturn_and_sega_cd_hash_first_512_bytes_only() {
    for (platform, magic) in [
        (platform::SATURN, &b"SEGA SEGASATURN "[..]),
        (platform::SEGA_CD, &b"SEGADISCSYSTEM  "[..]),
    ] {
        let mut disc = MemoryDisc::new(2);
        let header = pattern(512, 4);
        disc.write(0, 0, &header);
        disc.write(0, 0, magic);
        disc.write(0, 512, &[0xEE; 64]);
        let mut expected = header;
        expected[..16].copy_from_slice(magic);
        assert_eq!(ra_hash_disc(platform, &disc), Some(md5_hex(&[&expected])));
    }
}

#[test]
fn dreamcast_hashes_ip_bin_then_boot_file() {
    let mut disc = iso(40, &[record(b"1ST_READ.BIN;1", 24, 2100)]);
    let mut ip = pattern(256, 8);
    ip[..16].copy_from_slice(b"SEGA SEGAKATANA ");
    ip[96..112].copy_from_slice(b"1ST_READ.BIN    ");
    // IP.BIN sits in sector 0 and the primary volume descriptor (PVD) in sector 16.
    disc.write(0, 0, &ip);
    let boot = pattern(2100, 6);
    disc.write(24, 0, &boot);
    assert_eq!(
        ra_hash_disc(platform::DREAMCAST, &disc),
        Some(md5_hex(&[&ip, &boot]))
    );
}

#[test]
fn dreamcast_gd_rom_track_resolves_absolute_extents() {
    // A GD-ROM track-3 file starts at LBA 45000, so its ISO 9660 extents carry that bias.
    let gd_bias = 45_000;
    let mut disc = MemoryDisc::new(40);
    disc.write(16, 0, &[1]);
    disc.write(16, 1, b"CD001");
    disc.write(16, 156, &record(&[0], gd_bias + 20, SECTOR as u32));
    write_directory(
        &mut disc,
        20,
        &[record(b"1ST_READ.BIN;1", gd_bias + 24, 2100)],
    );
    let mut ip = pattern(256, 8);
    ip[..16].copy_from_slice(b"SEGA SEGAKATANA ");
    ip[96..112].copy_from_slice(b"1ST_READ.BIN    ");
    disc.write(0, 0, &ip);
    let boot = pattern(2100, 6);
    disc.write(24, 0, &boot);
    assert_eq!(
        ra_hash_disc(platform::DREAMCAST, &disc),
        Some(md5_hex(&[&ip, &boot]))
    );
}

#[test]
fn dreamcast_gd_rom_track_larger_than_the_bias_still_resolves_absolute_extents() {
    // A real track-3 image holds more sectors than the bias. The biased root lands inside it.
    let gd_bias = 45_000;
    let mut disc = MemoryDisc::new(46_000);
    disc.write(16, 0, &[1]);
    disc.write(16, 1, b"CD001");
    disc.write(16, 156, &record(&[0], gd_bias + 20, SECTOR as u32));
    write_directory(
        &mut disc,
        20,
        &[
            record(&[0], gd_bias + 20, SECTOR as u32),
            record(b"1ST_READ.BIN;1", gd_bias + 24, 2100),
        ],
    );
    let mut ip = pattern(256, 8);
    ip[..16].copy_from_slice(b"SEGA SEGAKATANA ");
    ip[96..112].copy_from_slice(b"1ST_READ.BIN    ");
    disc.write(0, 0, &ip);
    let boot = pattern(2100, 6);
    disc.write(24, 0, &boot);
    assert_eq!(
        ra_hash_disc(platform::DREAMCAST, &disc),
        Some(md5_hex(&[&ip, &boot]))
    );
}

#[test]
fn pce_cd_hashes_title_and_program_sectors() {
    let mut disc = MemoryDisc::new(12);
    let mut header = pattern(128, 2);
    header[32..55].copy_from_slice(b"PC Engine CD-ROM SYSTEM");
    header[..4].copy_from_slice(&[0, 0, 5, 2]);
    disc.write(1, 0, &header);
    let program = pattern(2 * SECTOR, 7);
    disc.write(5, 0, &program);
    assert_eq!(
        ra_hash_disc(platform::PCE_CD, &disc),
        Some(md5_hex(&[&header[106..128], &program]))
    );
}

#[test]
fn pce_cd_game_express_hashes_boot_bin() {
    let boot = pattern(2500, 3);
    let mut disc = iso(40, &[record(b"BOOT.BIN;1", 24, boot.len() as u32)]);
    disc.write(24, 0, &boot);
    assert_eq!(
        ra_hash_disc(platform::PCE_CD, &disc),
        Some(md5_hex(&[&boot]))
    );
}

#[test]
fn gamecube_hashes_headers_and_dol_segments() {
    // Apploader: body 0x100, trailer 0x10 -> header covers 0x2440 + 0x20 + 0x110 bytes.
    let header_len = 0x2440 + 0x20 + 0x100 + 0x10;
    let dol_offset = 0x10000usize;
    let mut image = vec![0u8; 40 * SECTOR];
    image[0x420..0x424].copy_from_slice(&(dol_offset as u32).to_be_bytes());
    image[0x1C..0x20].copy_from_slice(&[0xC2, 0x33, 0x9F, 0x3D]);
    image[0x2440 + 0x14..0x2440 + 0x18].copy_from_slice(&0x100u32.to_be_bytes());
    image[0x2440 + 0x18..0x2440 + 0x1C].copy_from_slice(&0x10u32.to_be_bytes());
    // Text segment 0 at 0x11000 (3000 bytes) and data segment 7 at 0x12000 (50 bytes).
    let mut table = vec![0u8; 0xD8];
    table[0..4].copy_from_slice(&0x11000u32.to_be_bytes());
    table[0x90..0x94].copy_from_slice(&3000u32.to_be_bytes());
    table[7 * 4..7 * 4 + 4].copy_from_slice(&0x12000u32.to_be_bytes());
    table[0x90 + 7 * 4..0x90 + 7 * 4 + 4].copy_from_slice(&50u32.to_be_bytes());
    image[dol_offset..dol_offset + 0xD8].copy_from_slice(&table);
    for (i, byte) in image[0x11000..0x11000 + 3000].iter_mut().enumerate() {
        *byte = (i % 251) as u8;
    }
    for byte in &mut image[0x12000..0x12000 + 50] {
        *byte = 0x5A;
    }
    let disc = MemoryDisc {
        bytes: image.clone(),
    };
    let expected = md5_hex(&[
        &image[..header_len],
        &image[0x11000..0x11000 + 3000],
        &image[0x12000..0x12000 + 50],
    ]);
    assert_eq!(ra_hash_disc(platform::GAMECUBE, &disc), Some(expected));
}

#[test]
fn unsupported_or_unrecognized_discs_return_none() {
    let blank = MemoryDisc::new(40);
    for platform in [
        platform::PS1,
        platform::PS2,
        platform::PSP,
        platform::SATURN,
        platform::SEGA_CD,
        platform::DREAMCAST,
        platform::PCE_CD,
        platform::GAMECUBE,
    ] {
        assert_eq!(ra_hash_disc(platform, &blank), None, "{platform}");
    }
    assert_eq!(ra_hash_disc(platform::WII, &blank), None);
    assert_eq!(ra_hash_disc(platform::NES, &blank), None);
}

const FILE_CAP: u64 = 64 * 1024 * 1024;
const MIB: u64 = 1024 * 1024;
/// Caps the reads one test hash may make.
const READ_BUDGET: u32 = 200;

/// A disc of `total` sectors whose unlisted sectors hold a deterministic non-zero pattern.
struct SparseDisc {
    total: u64,
    overrides: BTreeMap<u64, Vec<u8>>,
    holes: Vec<u64>,
    reads: Cell<u32>,
}

fn pattern_sector(lba: u64) -> Vec<u8> {
    (0..SECTOR as u64).map(|i| (lba * 5 + i) as u8).collect()
}

impl SparseDisc {
    fn new(total: u64) -> Self {
        Self {
            total,
            overrides: BTreeMap::new(),
            holes: Vec::new(),
            reads: Cell::new(0),
        }
    }

    fn set(&mut self, lba: u64, data: &[u8]) {
        let mut sector = data.to_vec();
        sector.resize(SECTOR, 0);
        self.overrides.insert(lba, sector);
    }

    /// A standard ISO 9660 layout with `entries` in a root directory at LBA 20.
    fn with_root(total: u64, entries: &[Vec<u8>]) -> Self {
        let mut disc = Self::new(total);
        disc.set_pvd(20, SECTOR as u32);
        disc.set(20, &entries.concat());
        disc
    }

    fn set_pvd(&mut self, root_lba: u32, root_len: u32) {
        let mut pvd = vec![1];
        pvd.extend(b"CD001");
        pvd.resize(156, 0);
        pvd.extend(record(&[0], root_lba, root_len));
        self.set(16, &pvd);
    }
}

impl DiscSectorSource for SparseDisc {
    fn read_sectors(&self, lba: u64, count: u32) -> io::Result<Vec<u8>> {
        self.reads.set(self.reads.get() + 1);
        if self.reads.get() > READ_BUDGET {
            // A runaway loop must end the whole test process; other tests could spin forever.
            eprintln!("disc read budget exceeded");
            std::process::exit(101);
        }
        if self.holes.contains(&lba) {
            return Ok(Vec::new());
        }
        let end = (lba + u64::from(count)).min(self.total);
        Ok((lba..end)
            .flat_map(|sector| {
                self.overrides
                    .get(&sector)
                    .cloned()
                    .unwrap_or_else(|| pattern_sector(sector))
            })
            .collect())
    }
}

/// MD5 of `prefix` followed by `len` bytes of pattern sectors starting at `lba`.
fn pattern_md5(prefix: &[u8], lba: u64, len: u64) -> String {
    let mut hasher = Md5::new_with_prefix(prefix);
    let mut remaining = len;
    let mut sector = lba;
    while remaining > 0 {
        let bytes = pattern_sector(sector);
        let take = remaining.min(SECTOR as u64) as usize;
        hasher.update(&bytes[..take]);
        remaining -= take as u64;
        sector += 1;
    }
    hasher
        .finalize()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

#[test]
fn psx_exe_hash_stops_at_the_file_cap_and_chunk_edges() {
    for len in [MIB + 100, FILE_CAP, FILE_CAP + 1] {
        let disc = SparseDisc::with_root(40_000, &[record(b"PSX.EXE;1", 24, len as u32)]);
        let expected = pattern_md5(b"PSX.EXE", 24, len.min(FILE_CAP));
        assert_eq!(
            ra_hash_disc(platform::PS1, &disc),
            Some(expected),
            "len {len}"
        );
    }
}

#[test]
fn hashing_a_multi_megabyte_file_uses_a_few_large_reads() {
    let disc = SparseDisc::with_root(4_000, &[record(b"PSX.EXE;1", 24, (3 * MIB) as u32)]);
    assert!(ra_hash_disc(platform::PS1, &disc).is_some());
    assert!(disc.reads.get() <= 20, "{} reads", disc.reads.get());
}

#[test]
fn pce_cd_boot_bin_must_be_smaller_than_the_file_cap() {
    let at_cap = SparseDisc::with_root(40_000, &[record(b"BOOT.BIN;1", 24, FILE_CAP as u32)]);
    assert_eq!(ra_hash_disc(platform::PCE_CD, &at_cap), None);
    let below = SparseDisc::with_root(40_000, &[record(b"BOOT.BIN;1", 24, (FILE_CAP - 1) as u32)]);
    assert_eq!(
        ra_hash_disc(platform::PCE_CD, &below),
        Some(pattern_md5(&[], 24, FILE_CAP - 1))
    );
}

#[test]
fn files_in_the_second_sector_of_a_root_directory_are_found() {
    let mut disc = SparseDisc::new(40);
    disc.set_pvd(20, 2 * SECTOR as u32);
    disc.set(20, &record(b"OTHER.DAT;1", 30, 10));
    disc.set(21, &record(b"PSX.EXE;1", 24, 3000));
    assert_eq!(
        ra_hash_disc(platform::PS1, &disc),
        Some(pattern_md5(b"PSX.EXE", 24, 3000))
    );
}

#[test]
fn system_cnf_text_is_read_up_to_the_last_byte_but_one() {
    // The line "BOOT=ABCDEFGHIJ" ends on the sector's final byte, so rcheevos sees "ABCDEFGHI".
    let mut cnf = vec![b'\n'; SECTOR - 15];
    cnf.extend(b"BOOT=ABCDEFGHIJ");
    let mut disc = SparseDisc::with_root(
        40,
        &[
            record(b"SYSTEM.CNF;1", 22, SECTOR as u32),
            record(b"ABCDEFGHI;1", 24, 3000),
        ],
    );
    disc.set(22, &cnf);
    assert_eq!(
        ra_hash_disc(platform::PS1, &disc),
        Some(pattern_md5(b"ABCDEFGHI", 24, 3000))
    );
}

fn dreamcast_ip() -> Vec<u8> {
    let mut ip = pattern(256, 8);
    ip[..16].copy_from_slice(b"SEGA SEGAKATANA ");
    ip[96..112].copy_from_slice(b"1ST_READ.BIN    ");
    ip
}

#[test]
fn dreamcast_root_that_is_a_real_directory_at_its_own_lba_is_not_biased() {
    let gd_root = 45_020;
    let mut disc = SparseDisc::new(50_000);
    disc.set_pvd(gd_root, SECTOR as u32);
    disc.set(
        u64::from(gd_root),
        &[
            record(&[0], gd_root, SECTOR as u32),
            record(b"1ST_READ.BIN;1", gd_root + 4, 2100),
        ]
        .concat(),
    );
    let ip = dreamcast_ip();
    disc.set(0, &ip);
    assert_eq!(
        ra_hash_disc(platform::DREAMCAST, &disc),
        Some(pattern_md5(&ip, u64::from(gd_root) + 4, 2100))
    );
}

#[test]
fn dreamcast_bias_check_reads_the_sector_one_bias_below_the_root() {
    let mut disc = SparseDisc::new(100);
    disc.set_pvd(45_020, SECTOR as u32);
    disc.set(20, &record(b"1ST_READ.BIN;1", 45_024, 2100));
    let ip = dreamcast_ip();
    disc.set(0, &ip);
    disc.holes.push(1);
    assert_eq!(
        ra_hash_disc(platform::DREAMCAST, &disc),
        Some(pattern_md5(&ip, 24, 2100))
    );
}

#[test]
fn disc_rules_exist_only_for_the_hashable_disc_platforms() {
    for supported in [
        platform::PS1,
        platform::PS2,
        platform::PSP,
        platform::SATURN,
        platform::SEGA_CD,
        platform::DREAMCAST,
        platform::PCE_CD,
        platform::GAMECUBE,
    ] {
        assert!(has_disc_rule(supported), "{supported}");
    }
    // Wii data is encrypted and cartridges have no disc rule.
    for unsupported in [platform::WII, platform::NES, "unknown"] {
        assert!(!has_disc_rule(unsupported), "{unsupported}");
    }
}
