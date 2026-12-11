use std::{
    fs::File,
    io::{Seek, SeekFrom, Write},
    path::PathBuf,
    sync::atomic::{AtomicU64, Ordering},
};

use md5::{Digest, Md5};

use super::*;
use crate::platform_detection::platform;

const SECTOR: usize = 2048;
const RAW_SECTOR: usize = 2352;
const SPARSE_FILE_BYTES: u64 = 40 * 1024 * 1024;
const CD_SYNC: [u8; 12] = [0, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 0];
const BOOT_NAME: &str = "SLUS_000.01";

struct ScratchDir(PathBuf);

impl ScratchDir {
    fn new() -> Self {
        static NEXT: AtomicU64 = AtomicU64::new(0);
        let path = std::env::temp_dir().join(format!(
            "rom-weaver-ra-dispatch-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed),
        ));
        std::fs::create_dir(&path).expect("create scratch directory");
        Self(path)
    }

    fn path(&self, name: &str) -> PathBuf {
        self.0.join(name)
    }
}

impl Drop for ScratchDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn directory_record(name: &[u8], lba: u32, len: u32) -> Vec<u8> {
    let mut record = vec![0_u8; 33 + name.len()];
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

fn boot_executable() -> Vec<u8> {
    (0..SECTOR).map(|i| (i % 249) as u8).collect()
}

/// Cooked PS1-style sectors: SYSTEM.CNF at LBA 22, the boot executable at LBA 23, and a root
/// directory at LBA 20 whose recorded length is `root_len`.
fn ps1_sectors(root_len: u32) -> Vec<(usize, Vec<u8>)> {
    let mut pvd = vec![0_u8; SECTOR];
    pvd[0] = 1;
    pvd[1..6].copy_from_slice(b"CD001");
    pvd[156..156 + 34].copy_from_slice(&directory_record(&[0], 20, root_len)[..34]);
    let mut root = Vec::new();
    root.extend(directory_record(b"SYSTEM.CNF;1", 22, 64));
    root.extend(directory_record(
        format!("{BOOT_NAME};1").as_bytes(),
        23,
        SECTOR as u32,
    ));
    root.resize(SECTOR, 0);
    let mut cnf = format!("BOOT = cdrom:\\{BOOT_NAME};1\r\n").into_bytes();
    cnf.resize(SECTOR, 0);
    vec![(16, pvd), (20, root), (22, cnf), (23, boot_executable())]
}

fn expected_ps1_hash() -> String {
    let mut hasher = Md5::new();
    hasher.update(BOOT_NAME.as_bytes());
    hasher.update(boot_executable());
    hasher
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

fn write_cooked(path: &PathBuf, sectors: &[(usize, Vec<u8>)], total_bytes: u64) {
    let mut file = File::create(path).expect("create image");
    file.set_len(total_bytes).expect("size image");
    for (lba, data) in sectors {
        file.seek(SeekFrom::Start((lba * SECTOR) as u64))
            .expect("seek");
        file.write_all(data).expect("write sector");
    }
}

/// Raw 2352-byte frames holding `sectors` as Mode 1 (`mode` 1) or Mode 2 Form 1 (`mode` 2).
fn write_raw(path: &PathBuf, sectors: &[(usize, Vec<u8>)], mode: u8) {
    let last = sectors.iter().map(|(lba, _)| *lba).max().expect("sectors");
    let mut image = vec![0_u8; (last + 1) * RAW_SECTOR];
    for lba in 0..=last {
        let frame = &mut image[lba * RAW_SECTOR..(lba + 1) * RAW_SECTOR];
        frame[..12].copy_from_slice(&CD_SYNC);
        frame[15] = mode;
    }
    let data_offset = if mode == 2 { 24 } else { 16 };
    for (lba, data) in sectors {
        let start = lba * RAW_SECTOR + data_offset;
        image[start..start + data.len()].copy_from_slice(data);
    }
    std::fs::write(path, image).expect("write raw image");
}

#[test]
fn nds_file_larger_than_the_whole_image_cap_hashes_by_seeking() {
    let mut image: Vec<u8> = (0..0xE00).map(|i| ((i * 7 + 3) & 0xff) as u8).collect();
    for (offset, value) in [
        (0x20, 0x200u32),
        (0x2C, 0x100),
        (0x30, 0x300),
        (0x3C, 0x80),
        (0x68, 0x400),
    ] {
        image[offset..offset + 4].copy_from_slice(&value.to_le_bytes());
    }
    let dir = ScratchDir::new();
    let path = dir.path("big.nds");
    write_cooked(&path, &[(0, image)], MAX_RA_CARTRIDGE_BYTES + SECTOR as u64);
    // Same header, code, and icon bytes as the in-memory NDS case in ra_cart.rs.
    assert_eq!(
        ra_hash_for(platform::NDS, None, &path).expect("hash"),
        Some("234653c0537d8a635142630fe5c5e45a".to_string())
    );
}

#[test]
fn file_disc_caps_the_bytes_returned_per_read() {
    let dir = ScratchDir::new();
    let path = dir.path("big.iso");
    write_cooked(&path, &[], SPARSE_FILE_BYTES);
    let disc = FileDisc::open(&path).expect("open");
    let bytes = disc.read_sectors(0, u32::MAX).expect("read");
    assert_eq!(bytes.len(), 16 * 1024 * 1024);
}

#[test]
fn ps1_iso_with_a_huge_root_directory_length_still_hashes() {
    let dir = ScratchDir::new();
    let path = dir.path("crafted.iso");
    write_cooked(&path, &ps1_sectors(u32::MAX), SPARSE_FILE_BYTES);
    let hash = ra_hash_for(platform::PS1, Some(DiscFormat::Cd), &path).expect("hash");
    assert_eq!(hash, Some(expected_ps1_hash()));
}

#[test]
fn raw_2352_mode1_and_mode2_images_hash_like_the_cooked_image() {
    let dir = ScratchDir::new();
    for mode in [1, 2] {
        let path = dir.path(&format!("raw-mode{mode}.bin"));
        write_raw(&path, &ps1_sectors(SECTOR as u32), mode);
        let hash = ra_hash_for(platform::PS1, Some(DiscFormat::Cd), &path).expect("hash");
        assert_eq!(hash, Some(expected_ps1_hash()), "mode {mode}");
    }
}

#[test]
fn raw_image_cut_inside_the_boot_executable_has_no_hash() {
    let dir = ScratchDir::new();
    let path = dir.path("truncated.bin");
    write_raw(&path, &ps1_sectors(SECTOR as u32), 1);
    let cut = File::options().write(true).open(&path).expect("open");
    cut.set_len((23 * RAW_SECTOR + 16 + SECTOR / 2) as u64)
        .expect("truncate");
    let hash = ra_hash_for(platform::PS1, Some(DiscFormat::Cd), &path).expect("hash");
    assert_eq!(hash, None);
}

#[test]
fn platforms_without_a_cartridge_rule_return_none_without_reading_the_file() {
    let dir = ScratchDir::new();
    let missing = dir.path("never-created.bin");
    for platform in [platform::N3DS, platform::PSP] {
        assert_eq!(
            ra_hash_for(platform, None, &missing).expect("no read"),
            None
        );
    }
}

#[test]
fn prefix_rules_hash_the_first_64_mib_of_an_oversized_image() {
    let dir = ScratchDir::new();
    let path = dir.path("huge.gba");
    let oversized = MAX_RA_CARTRIDGE_BYTES + 1024 * 1024;
    File::create(&path)
        .expect("create")
        .set_len(oversized)
        .expect("size");
    let mut hasher = Md5::new();
    let zeros = vec![0_u8; 1024 * 1024];
    for _ in 0..64 {
        hasher.update(&zeros);
    }
    let expected: String = hasher
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();
    assert_eq!(
        ra_hash_for(platform::GBA, None, &path).expect("hash"),
        Some(expected.clone())
    );
    assert_eq!(
        ra_hash_for(platform::SNES, None, &path).expect("hash"),
        Some(expected)
    );
}

fn sector_pattern(lba: usize) -> Vec<u8> {
    (0..SECTOR).map(|i| (lba * 5 + i) as u8).collect()
}

#[test]
fn file_disc_returns_exactly_the_requested_cooked_sectors() {
    let dir = ScratchDir::new();
    let path = dir.path("cooked.iso");
    let sectors: Vec<_> = (0..5).map(|lba| (lba, sector_pattern(lba))).collect();
    write_cooked(&path, &sectors, (5 * SECTOR) as u64);
    let disc = FileDisc::open(&path).expect("open");
    let expected = [sector_pattern(1), sector_pattern(2)].concat();
    assert_eq!(disc.read_sectors(1, 2).expect("read"), expected);
}

#[test]
fn file_disc_reads_every_requested_raw_sector_and_keeps_a_final_partial_one() {
    let dir = ScratchDir::new();
    let path = dir.path("raw.bin");
    let sectors: Vec<_> = (0..3).map(|lba| (lba, sector_pattern(lba))).collect();
    write_raw(&path, &sectors, 1);
    let disc = FileDisc::open(&path).expect("open");
    let all = [sector_pattern(0), sector_pattern(1), sector_pattern(2)].concat();
    assert_eq!(disc.read_sectors(0, 3).expect("read"), all);
    let cut = File::options().write(true).open(&path).expect("open");
    cut.set_len((2 * RAW_SECTOR + 16 + 1000) as u64)
        .expect("truncate");
    let expected = [sector_pattern(1), sector_pattern(2)[..1000].to_vec()].concat();
    assert_eq!(disc.read_sectors(1, 5).expect("read"), expected);
}

// Python hashlib: md5 of 64 MiB of zeros.
const ZEROS_64_MIB_MD5: &str = "7f614da9329cd3aebf59b91aadc30bf0";

#[test]
fn capture_bytes_cover_the_prefix_or_one_past_the_whole_image_cap() {
    let prefix = 64 * 1024 * 1024;
    assert_eq!(ra_cartridge_capture_bytes(platform::GBA), Some(prefix));
    assert_eq!(
        ra_cartridge_capture_bytes(platform::ATARI_7800),
        Some(prefix)
    );
    assert_eq!(ra_cartridge_capture_bytes(platform::SNES), Some(prefix));
    assert_eq!(
        ra_cartridge_capture_bytes(platform::NDS),
        Some(MAX_RA_CARTRIDGE_BYTES as usize + 1)
    );
    assert_eq!(ra_cartridge_capture_bytes(platform::PS1), None);
}

#[test]
fn whole_image_rules_reject_one_byte_past_the_cap_and_prefix_rules_do_not() {
    let zeros = vec![0_u8; MAX_RA_CARTRIDGE_BYTES as usize + 1];
    let at_cap = &zeros[..MAX_RA_CARTRIDGE_BYTES as usize];
    assert!(ra_hash_cartridge_bytes(platform::NDS, at_cap).is_some());
    assert_eq!(ra_hash_cartridge_bytes(platform::NDS, &zeros), None);
    assert_eq!(
        ra_hash_cartridge_bytes(platform::SNES, &zeros).as_deref(),
        Some(ZEROS_64_MIB_MD5)
    );
    assert_eq!(
        ra_hash_cartridge_bytes(platform::GBA, &zeros).as_deref(),
        Some(ZEROS_64_MIB_MD5)
    );
}
