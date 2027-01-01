//! Unit coverage for WBFS creation, FAT32 splitting, overwrite/cancellation safety,
//! and encrypted Wii partition hash-tree preservation.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use rom_weaver_core::{
    CancellationToken, ContainerCreateRequest, ContainerExtractRequest, ContainerHandlerOperations,
    OperationContext, OperationStatus, ThreadBudget,
};
use zerocopy::{FromZeros, IntoBytes, big_endian::*};

use super::*;
use crate::nod::disc::{
    ApploaderHeader, BB2_OFFSET, BI2_SIZE, BOOT_SIZE, BootHeader, DiscHeader, DolHeader, GCN_MAGIC,
    SECTOR_GROUP_SIZE, SECTOR_SIZE, WII_MAGIC,
    fst::FstBuilder,
    hashes::hash_sector_group,
    wii::{
        ContentMetadata, HASHES_SIZE, REGION_OFFSET, REGION_SIZE, RETAIL_COMMON_KEYS,
        RVL_CERT_ISSUER_PPKI_TICKET, SECTOR_DATA_SIZE, Ticket, TmdHeader, WII_PART_GROUP_OFF,
        WiiPartEntry, WiiPartGroup,
    },
};
use crate::nod::read::{
    DiscOptions as NodDiscOptions, DiscReader as NodDiscReader, PartitionOptions,
};
use crate::nod::util::aes::{aes_cbc_encrypt, encrypt_sector};
use crate::nod::util::lfg::LaggedFibonacci;

fn temp_dir(label: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!(
        "rw-wbfs-create-{label}-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|elapsed| elapsed.as_nanos())
            .unwrap_or(0)
    ));
    fs::create_dir_all(&dir).expect("create temp dir");
    dir
}

fn test_context(dir: &Path, threads: usize) -> OperationContext {
    let cancel = CancellationToken::new();
    OperationContext::new(
        ThreadBudget::Fixed(threads),
        dir.join("tmp"),
        Arc::new(rom_weaver_core::NoopProgressSink),
        cancel,
    )
}

fn create_request(
    inputs: Vec<PathBuf>,
    output: PathBuf,
    overwrite: bool,
) -> ContainerCreateRequest {
    ContainerCreateRequest {
        rvz_block_size: None,
        inputs,
        archive_names: None,
        output,
        format: "wbfs".to_string(),
        codec: None,
        level: None,
        parent: None,
        overwrite,
    }
}

/// Synthetic unencrypted Wii ISO with `blocks` 2 MiB blocks. With `include_omittable_blocks` set,
/// block 1 is zero and block 2 is Wii LFG junk. WBFS omits both.
fn build_synthetic_wii_iso(blocks: usize, include_omittable_blocks: bool) -> Vec<u8> {
    let block_size = WBFS_BLOCK_SIZE as usize;
    let total = blocks * block_size;
    let mut iso = vec![0u8; total];
    iso[..6].copy_from_slice(b"RWII01");
    iso[0x18..0x1C].copy_from_slice(&WII_MAGIC);
    let title = b"rom-weaver-wii-test\0";
    iso[0x20..0x20 + title.len()].copy_from_slice(title);
    iso[0x60] = 1; // no partition hashes
    iso[0x61] = 1; // no partition encryption

    for block in 0..blocks {
        let start = block * block_size;
        if include_omittable_blocks && block == 1 {
            // Leave all zeroes.
            continue;
        }
        if include_omittable_blocks && block == 2 {
            let mut lfg = LaggedFibonacci::default();
            lfg.fill_sector_chunked(
                &mut iso[start..start + block_size],
                *b"RWII",
                0,
                start as u64,
            );
            continue;
        }
        let body_start = if block == 0 { 0x440 } else { start };
        for (offset, byte) in iso[body_start..start + block_size].iter_mut().enumerate() {
            // Keep the partition-group table at 0x40000..0x50000 zeroed (0 partition groups).
            let pos = body_start + offset;
            if !(0x40000..0x50000).contains(&pos) {
                *byte = ((block * 37 + offset) % 251) as u8;
            }
        }
    }
    iso
}

fn build_synthetic_gamecube_iso(len: usize) -> Vec<u8> {
    let mut iso = vec![0u8; len.max(0x440)];
    iso[..6].copy_from_slice(b"RGCN01");
    iso[0x1C..0x20].copy_from_slice(&GCN_MAGIC);
    iso[0x20..0x2A].copy_from_slice(b"gc-fixture");
    iso
}

/// Builds a full encrypted, H0/H1/H2/H3-hashed Wii disc image. Groups hold the boot system with
/// `files/hello.bin`, an all-zero file, unused LFG junk, and `files/tail.bin`.
fn build_encrypted_hashed_wii_iso() -> Vec<u8> {
    const PART_OFFSET: u64 = 0x20_0000; // aligned to 2 MiB block 1
    const DATA_OFF: u64 = 0x20_0000; // data starts cleanly at 2 MiB block 2 (0x40_0000)
    const TMD_OFF: u64 = 0x2C0;
    const CERT_CHAIN_OFF: u64 = 0x4C8;
    const CERT_CHAIN_LEN: usize = 0xA00;
    const H3_OFF: u64 = 0x8000;
    const GROUPS: usize = 4;
    const DATA_LEN: usize = GROUPS * SECTOR_GROUP_SIZE;
    const IMAGE_LEN: usize = (PART_OFFSET + DATA_OFF) as usize + DATA_LEN;

    const APPLOADER_OFFSET: usize = BOOT_SIZE + BI2_SIZE;
    const DOL_OFFSET: u64 = 0x2600;
    const FST_OFFSET: u64 = 0x2800;
    const HELLO_OFFSET: u64 = 0x4000;
    const HELLO_LEN: usize = 128;
    const GROUP_DATA_BYTES: usize = 64 * SECTOR_DATA_SIZE;
    // Place zeros.bin across all of group 1 so block 3 is 100% zeroed file payload.
    const ZEROS_OFFSET: u64 = GROUP_DATA_BYTES as u64;
    const ZEROS_LEN: usize = GROUP_DATA_BYTES;
    // Place tail.bin in group 3, leaving group 2 completely unused for LFG junk.
    const TAIL_OFFSET: u64 = (3 * GROUP_DATA_BYTES) as u64;
    const TAIL_LEN: usize = 256;

    const TITLE_ID: [u8; 8] = [0x00, 0x01, 0x00, 0x00, b'R', b'W', b'E', b'V'];
    const TITLE_KEY: [u8; 16] = [
        0x10, 0x21, 0x32, 0x43, 0x54, 0x65, 0x76, 0x87, 0x98, 0xA9, 0xBA, 0xCB, 0xDC, 0xED, 0xFE,
        0x0F,
    ];

    let mut fst_builder = FstBuilder::new(true);
    fst_builder.add_file("files/hello.bin", HELLO_OFFSET, HELLO_LEN as u32);
    fst_builder.add_file("files/zeros.bin", ZEROS_OFFSET, ZEROS_LEN as u32);
    fst_builder.add_file("files/tail.bin", TAIL_OFFSET, TAIL_LEN as u32);
    let raw_fst = fst_builder.finalize();
    let fst_size = raw_fst.len().next_multiple_of(4);

    let mut partition_plain = vec![0u8; GROUPS * GROUP_DATA_BYTES];
    let mut disc_header = DiscHeader::new_box_zeroed().expect("disc header");
    disc_header.game_id = *b"RWEV01";
    disc_header.disc_version = 1;
    disc_header.wii_magic = WII_MAGIC;
    let title = b"rom weaver encrypted wii";
    disc_header.game_title[..title.len()].copy_from_slice(title);
    partition_plain[..size_of::<DiscHeader>()].copy_from_slice(disc_header.as_bytes());

    let mut boot_header = BootHeader::new_box_zeroed().expect("boot header");
    boot_header.set_dol_offset(DOL_OFFSET, true);
    boot_header.set_fst_offset(FST_OFFSET, true);
    boot_header.set_fst_size(fst_size as u64, true);
    boot_header.set_fst_max_size(fst_size as u64, true);
    partition_plain[BB2_OFFSET..BB2_OFFSET + size_of::<BootHeader>()]
        .copy_from_slice(boot_header.as_bytes());
    partition_plain[BOOT_SIZE + 0x18..BOOT_SIZE + 0x1C].copy_from_slice(&1u32.to_be_bytes());

    let mut apploader = ApploaderHeader::new_box_zeroed().expect("apploader");
    apploader.date[..8].copy_from_slice(b"20260101");
    apploader.size = U32::new(0x40);
    apploader.trailer_size = U32::new(0x20);
    partition_plain[APPLOADER_OFFSET..APPLOADER_OFFSET + size_of::<ApploaderHeader>()]
        .copy_from_slice(apploader.as_bytes());

    let mut dol = DolHeader::new_box_zeroed().expect("dol");
    dol.text_offs[0] = U32::new(size_of::<DolHeader>() as u32);
    dol.text_sizes[0] = U32::new(0x40);
    dol.entry_point = U32::new(0x8000_3100);
    partition_plain[DOL_OFFSET as usize..DOL_OFFSET as usize + size_of::<DolHeader>()]
        .copy_from_slice(dol.as_bytes());
    partition_plain[FST_OFFSET as usize..FST_OFFSET as usize + raw_fst.len()]
        .copy_from_slice(&raw_fst);
    for (idx, byte) in partition_plain[HELLO_OFFSET as usize..HELLO_OFFSET as usize + HELLO_LEN]
        .iter_mut()
        .enumerate()
    {
        *byte = (idx as u8).wrapping_mul(7).wrapping_add(1);
    }
    // Group 1 (zeros.bin) remains all 0x00 bytes on purpose.
    // Group 2 is unused partition space filled with authentic Wii LFG junk.
    let mut lfg = LaggedFibonacci::default();
    let group2_base = 2 * GROUP_DATA_BYTES;
    for sector in 0..64 {
        let sector_off = group2_base + sector * SECTOR_DATA_SIZE;
        lfg.fill_sector_chunked(
            &mut partition_plain[sector_off..sector_off + SECTOR_DATA_SIZE],
            *b"RWEV",
            0,
            sector_off as u64,
        );
    }
    for (idx, byte) in partition_plain[TAIL_OFFSET as usize..TAIL_OFFSET as usize + TAIL_LEN]
        .iter_mut()
        .enumerate()
    {
        *byte = (idx as u8).wrapping_mul(13).wrapping_add(5);
    }

    let mut image = vec![0u8; IMAGE_LEN];
    image[..size_of::<DiscHeader>()].copy_from_slice(disc_header.as_bytes());
    let mut groups = <[WiiPartGroup; 4]>::new_box_zeroed().expect("groups");
    groups[0].part_count = U32::new(1);
    groups[0].part_entry_off = U32::new(((WII_PART_GROUP_OFF + 0x20) >> 2) as u32);
    image[WII_PART_GROUP_OFF as usize..WII_PART_GROUP_OFF as usize + size_of_val(&*groups)]
        .copy_from_slice(groups.as_bytes());
    let mut entry = WiiPartEntry::new_box_zeroed().expect("entry");
    entry.offset = U32::new((PART_OFFSET >> 2) as u32);
    entry.kind = U32::new(0);
    let entry_off = (WII_PART_GROUP_OFF + 0x20) as usize;
    image[entry_off..entry_off + size_of::<WiiPartEntry>()].copy_from_slice(entry.as_bytes());
    for (idx, byte) in image[REGION_OFFSET as usize..REGION_OFFSET as usize + REGION_SIZE]
        .iter_mut()
        .enumerate()
    {
        *byte = (idx * 3) as u8;
    }

    let mut ticket = Ticket::new_box_zeroed().expect("ticket");
    ticket.sig_issuer[..RVL_CERT_ISSUER_PPKI_TICKET.len()]
        .copy_from_slice(RVL_CERT_ISSUER_PPKI_TICKET.as_bytes());
    ticket.common_key_idx = 0;
    ticket.title_id = TITLE_ID;
    let mut iv = [0u8; 16];
    iv[..8].copy_from_slice(&TITLE_ID);
    let mut enc_key = TITLE_KEY;
    aes_cbc_encrypt(&RETAIL_COMMON_KEYS[0], &iv, &mut enc_key);
    ticket.title_key = enc_key;

    let mut tmd_header = TmdHeader::new_box_zeroed().expect("tmd");
    tmd_header.header.sig_type = U32::new(0x0001_0001);
    tmd_header.sig_issuer[..26].copy_from_slice(b"Root-CA00000001-CP00000004");
    tmd_header.title_id = TITLE_ID;
    tmd_header.num_contents = U16::new(1);
    let mut content = ContentMetadata::new_box_zeroed().expect("content");
    content.content_id = U32::new(1);
    content.size = U64::new(DATA_LEN as u64);
    let mut tmd = tmd_header.as_bytes().to_vec();
    tmd.extend_from_slice(content.as_bytes());
    let cert_chain: Vec<u8> = (0..CERT_CHAIN_LEN).map(|idx| (idx % 251) as u8).collect();

    let part = PART_OFFSET as usize;
    let ticket_len = size_of::<Ticket>();
    image[part..part + ticket_len].copy_from_slice(ticket.as_bytes());
    let header_words: [u32; 7] = [
        tmd.len() as u32,
        (TMD_OFF >> 2) as u32,
        cert_chain.len() as u32,
        (CERT_CHAIN_OFF >> 2) as u32,
        (H3_OFF >> 2) as u32,
        (DATA_OFF >> 2) as u32,
        (DATA_LEN >> 2) as u32,
    ];
    for (idx, word) in header_words.into_iter().enumerate() {
        let offset = part + ticket_len + idx * 4;
        image[offset..offset + 4].copy_from_slice(&word.to_be_bytes());
    }
    image[part + TMD_OFF as usize..part + TMD_OFF as usize + tmd.len()].copy_from_slice(&tmd);
    image[part + CERT_CHAIN_OFF as usize..part + CERT_CHAIN_OFF as usize + cert_chain.len()]
        .copy_from_slice(&cert_chain);

    for group_idx in 0..GROUPS {
        let mut group = vec![0u8; SECTOR_GROUP_SIZE];
        let plain_base = group_idx * GROUP_DATA_BYTES;
        for sector in 0..64 {
            let src = plain_base + sector * SECTOR_DATA_SIZE;
            let dst = sector * SECTOR_SIZE + HASHES_SIZE;
            group[dst..dst + SECTOR_DATA_SIZE]
                .copy_from_slice(&partition_plain[src..src + SECTOR_DATA_SIZE]);
        }
        let group_ref: &[u8; SECTOR_GROUP_SIZE] = group.as_slice().try_into().expect("group");
        let hashes = hash_sector_group(group_ref, false);
        for sector in 0..64 {
            let sector_buf: &mut [u8; SECTOR_SIZE] = (&mut group
                [sector * SECTOR_SIZE..(sector + 1) * SECTOR_SIZE])
                .try_into()
                .expect("sector");
            hashes.apply(sector_buf, sector);
            encrypt_sector(sector_buf, &TITLE_KEY);
        }
        let h3_at = part + H3_OFF as usize + group_idx * 20;
        image[h3_at..h3_at + 20].copy_from_slice(&hashes.h3_hash);
        let data_at = part + DATA_OFF as usize + group_idx * SECTOR_GROUP_SIZE;
        image[data_at..data_at + SECTOR_GROUP_SIZE].copy_from_slice(&group);
    }

    image
}

fn extract_wbfs(source: &Path, out_dir: &Path) -> Vec<u8> {
    let context = test_context(out_dir, 2);
    let report = WbfsContainerHandler
        .extract(
            &ContainerExtractRequest {
                source: source.to_path_buf(),
                selections: Vec::new(),
                kind_filter: rom_weaver_core::ArchiveEntryKindFilter::default(),
                out_dir: out_dir.to_path_buf(),
                split_bin: false,
                ignore_common_files: false,
                overwrite: true,
                parent: None,
                containing_archive: None,
            },
            &context,
        )
        .expect("extract wbfs");
    assert_eq!(report.status, OperationStatus::Succeeded);
    let stem = source
        .file_stem()
        .and_then(|value| value.to_str())
        .expect("stem");
    fs::read(out_dir.join(format!("{stem}.iso"))).expect("extracted iso")
}

#[test]
fn fat32_split_size_matches_standard_4gib_minus_32kib_boundary() {
    assert_eq!(WBFS_FAT32_SPLIT_SIZE, 0xFFFF_8000);
    assert_eq!(WBFS_FAT32_SPLIT_SIZE, 4_294_934_528);
    const {
        assert!(WBFS_FAT32_SPLIT_SIZE < 4_294_967_295);
    }
    assert_eq!(WBFS_FAT32_SPLIT_SIZE % (32 * 1024), 0);
    assert_eq!(WBFS_FAT32_SPLIT_SIZE % 512, 0);
}

#[test]
fn split_part_paths_handle_case_dots_spaces_unicode_and_non_wbfs_names() {
    assert_eq!(
        wbfs_split_part_path(Path::new("/usb/game.wbfs"), 0),
        PathBuf::from("/usb/game.wbfs")
    );
    assert_eq!(
        wbfs_split_part_path(Path::new("/usb/game.wbfs"), 1),
        PathBuf::from("/usb/game.wbf1")
    );
    assert_eq!(
        wbfs_split_part_path(Path::new("/usb/RSBE01.WBFS"), 2),
        PathBuf::from("/usb/RSBE01.WBF2")
    );
    assert_eq!(
        wbfs_split_part_path(Path::new("/usb/Super Smash v1.2 (Pokémon).wbfs"), 1),
        PathBuf::from("/usb/Super Smash v1.2 (Pokémon).wbf1")
    );
    assert_eq!(
        wbfs_split_part_path(Path::new("/usb/custom.bin"), 1),
        PathBuf::from("/usb/custom.bin.1")
    );
    assert_eq!(
        wbfs_split_part_path(Path::new("/usb/custom"), 1),
        PathBuf::from("/usb/custom.1")
    );
}

#[test]
fn wbfs_create_omits_zero_and_junk_blocks_and_round_trips_byte_exact() {
    let dir = temp_dir("single");
    let iso_bytes = build_synthetic_wii_iso(4, true);
    let iso_path = dir.join("wii.iso");
    fs::write(&iso_path, &iso_bytes).expect("write iso");
    let wbfs_path = dir.join("game.wbfs");

    let report = WbfsContainerHandler
        .create(
            &create_request(vec![iso_path], wbfs_path.clone(), false),
            &test_context(&dir, 2),
        )
        .expect("create wbfs");
    assert_eq!(report.status, OperationStatus::Succeeded);
    // 1 header block + 2 data blocks (block 0 and block 3); zero block 1 and junk block 2 omitted.
    assert_eq!(
        fs::metadata(&wbfs_path).expect("wbfs meta").len(),
        3 * u64::from(WBFS_BLOCK_SIZE)
    );
    assert!(!wbfs_split_part_path(&wbfs_path, 1).exists());

    let extracted = extract_wbfs(&wbfs_path, &dir.join("out"));
    assert_eq!(extracted, iso_bytes);
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn wbfs_create_preserves_encrypted_wii_zero_file_and_passes_hash_verification() {
    let dir = temp_dir("encrypted-wii");
    let iso_bytes = build_encrypted_hashed_wii_iso();
    let iso_path = dir.join("encrypted.iso");
    fs::write(&iso_path, &iso_bytes).expect("write encrypted wii iso");
    let wbfs_path = dir.join("RWEV01.wbfs");

    // Mid-2 MiB-block split (4 MiB - 32 KiB) mirrors 4 GiB - 32 KiB geometry.
    let split_size = 4 * 1024 * 1024 - 32 * 1024;
    let report = WbfsContainerHandler
        .create_with_split_size(
            &create_request(vec![iso_path], wbfs_path.clone(), false),
            &test_context(&dir, 2),
            split_size,
        )
        .expect("create split encrypted wbfs");
    assert_eq!(report.status, OperationStatus::Succeeded);

    let parts: Vec<PathBuf> = (0..4)
        .map(|index| wbfs_split_part_path(&wbfs_path, index))
        .collect();
    assert_eq!(fs::metadata(&parts[0]).expect("part0").len(), split_size);
    assert!(parts[1].is_file(), "expected split part1");
    assert!(parts[2].is_file(), "expected split part2");
    assert!(parts[3].is_file(), "expected split part3");
    assert!(!wbfs_split_part_path(&wbfs_path, 4).exists());
    let total_wbfs: u64 = parts
        .iter()
        .map(|part| fs::metadata(part).expect("part meta").len())
        .sum();
    let emitted = report
        .details
        .as_ref()
        .and_then(|d| d.get("emitted_files"))
        .and_then(|v| v.as_array())
        .expect("emitted_files");
    assert_eq!(emitted.len(), 4);
    // WBFS stores 6 blocks: the header, disc header, partition header, groups 0, 1, and 3.
    // Group 2 is unused LFG junk and is omitted.
    assert_eq!(total_wbfs, 6 * u64::from(WBFS_BLOCK_SIZE));

    // Verify all partition H0-H3 hashes directly on the split WBFS with nod's validating reader!
    let disc = NodDiscReader::new(&wbfs_path, &NodDiscOptions::default()).expect("open split wbfs");
    assert_eq!(disc.partitions().len(), 1);
    let mut part_reader = disc
        .open_partition(
            0,
            &PartitionOptions {
                validate_hashes: true,
                hash_mismatch_warnings: false,
            },
        )
        .expect("open validating partition");
    let mut decrypted = Vec::new();
    std::io::Read::read_to_end(&mut part_reader, &mut decrypted).expect("read verified partition");
    assert_eq!(decrypted.len(), 4 * 64 * SECTOR_DATA_SIZE);

    // And full extract recovers the exact original ISO bytes!
    let extracted = extract_wbfs(&wbfs_path, &dir.join("out"));
    assert_eq!(extracted, iso_bytes);
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn wbfs_split_handles_mid_block_exact_multiple_and_three_parts() {
    let dir = temp_dir("splits");
    let iso_bytes = build_synthetic_wii_iso(3, false); // 1 header + 3 data = 4 * 2 MiB = 8 MiB WBFS
    let iso_path = dir.join("wii.iso");
    fs::write(&iso_path, &iso_bytes).expect("write iso");

    // 1. Exact multiple (8 MiB / 8 MiB) -> 1 part, no 0-byte .wbf1.
    let exact = dir.join("exact.wbfs");
    let exact_report = WbfsContainerHandler
        .create_with_split_size(
            &create_request(vec![iso_path.clone()], exact.clone(), false),
            &test_context(&dir, 1),
            4 * u64::from(WBFS_BLOCK_SIZE),
        )
        .expect("exact multiple");
    assert_eq!(exact_report.status, OperationStatus::Succeeded);
    assert!(!wbfs_split_part_path(&exact, 1).exists());
    assert_eq!(extract_wbfs(&exact, &dir.join("out-exact")), iso_bytes);

    // 2. Three parts with mid-block boundary (3 MiB - 32 KiB per part -> 3 parts for 8 MiB).
    let split3 = dir.join("three.wbfs");
    let split_size = 3 * 1024 * 1024 - 32 * 1024;
    let report3 = WbfsContainerHandler
        .create_with_split_size(
            &create_request(vec![iso_path], split3.clone(), false),
            &test_context(&dir, 2),
            split_size,
        )
        .expect("three parts");
    assert_eq!(report3.status, OperationStatus::Succeeded);
    let part1 = wbfs_split_part_path(&split3, 1);
    let part2 = wbfs_split_part_path(&split3, 2);
    assert_eq!(fs::metadata(&split3).expect("p0").len(), split_size);
    assert_eq!(fs::metadata(&part1).expect("p1").len(), split_size);
    assert!(part2.is_file());
    assert!(!wbfs_split_part_path(&split3, 3).exists());
    let emitted = report3
        .details
        .as_ref()
        .and_then(|d| d.get("emitted_files"))
        .and_then(|v| v.as_array())
        .expect("emitted_files");
    assert_eq!(emitted.len(), 3);
    assert_eq!(extract_wbfs(&split3, &dir.join("out-three")), iso_bytes);
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn wbfs_create_rejects_gamecube_non_wii_codec_level_and_multi_input() {
    let dir = temp_dir("rejects");
    let wii_path = dir.join("wii.iso");
    fs::write(&wii_path, build_synthetic_wii_iso(1, false)).expect("wii");
    let gc_path = dir.join("gc.gcm");
    fs::write(&gc_path, build_synthetic_gamecube_iso(0x20000)).expect("gc");
    let plain_path = dir.join("rom.sfc");
    fs::write(&plain_path, vec![0x42u8; 64 * 1024]).expect("sfc");
    let out_path = dir.join("out.wbfs");
    let context = test_context(&dir, 1);

    for (req, expected) in [
        (
            create_request(vec![gc_path], out_path.clone(), false),
            "GameCube disc image, not a Wii disc image",
        ),
        (
            create_request(vec![plain_path], out_path.clone(), false),
            "not a Wii disc image",
        ),
        (
            create_request(
                vec![wii_path.clone(), wii_path.clone()],
                out_path.clone(),
                false,
            ),
            "exactly one Wii disc image",
        ),
        (
            ContainerCreateRequest {
                codec: Some("zstd".to_string()),
                ..create_request(vec![wii_path.clone()], out_path.clone(), false)
            },
            "not compressed, so it takes no codec or level",
        ),
        (
            ContainerCreateRequest {
                level: Some(5),
                ..create_request(vec![wii_path], out_path.clone(), false)
            },
            "not compressed, so it takes no codec or level",
        ),
    ] {
        let val_err = WbfsContainerHandler
            .validate_create(&req, &context)
            .expect_err(expected);
        assert!(val_err.to_string().contains(expected), "{val_err}");
        let err = WbfsContainerHandler
            .create(&req, &context)
            .expect_err(expected);
        assert!(err.to_string().contains(expected), "{err}");
        assert!(!out_path.exists());
    }
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn wbfs_create_protects_existing_parts_and_removes_superseded_parts_on_overwrite() {
    let dir = temp_dir("overwrite");
    let big_iso = build_synthetic_wii_iso(3, false); // 8 MiB WBFS
    let small_iso = build_synthetic_wii_iso(1, false); // 4 MiB WBFS
    let big_path = dir.join("big.iso");
    let small_path = dir.join("small.iso");
    fs::write(&big_path, &big_iso).expect("big");
    fs::write(&small_path, &small_iso).expect("small");
    let out_path = dir.join("game.wbfs");
    let part1_path = wbfs_split_part_path(&out_path, 1);
    let split_size = 4 * 1024 * 1024; // 4 MiB -> big splits into 2 parts, small fits in 1 part

    // Write initial 2-part split WBFS.
    WbfsContainerHandler
        .create_with_split_size(
            &create_request(vec![big_path.clone()], out_path.clone(), false),
            &test_context(&dir, 1),
            split_size,
        )
        .expect("initial split write");
    assert!(out_path.is_file() && part1_path.is_file());

    // Without overwrite: existing .wbf1 alone (even if .wbfs is missing) is refused.
    let orphan_wbfs = dir.join("orphan.wbfs");
    let orphan_part1 = wbfs_split_part_path(&orphan_wbfs, 1);
    fs::write(&orphan_part1, b"keep-me").expect("existing part1");
    let err = WbfsContainerHandler
        .create_with_split_size(
            &create_request(vec![big_path.clone()], orphan_wbfs.clone(), false),
            &test_context(&dir, 1),
            split_size,
        )
        .expect_err("must refuse overwriting existing .wbf1");
    assert!(err.to_string().contains("overwrite"), "{err}");
    assert!(!orphan_wbfs.exists());
    assert_eq!(fs::read(&orphan_part1).expect("preserved"), b"keep-me");

    // With overwrite: replacing 2-part WBFS with 1-part WBFS removes superseded .wbf1 so extract succeeds.
    WbfsContainerHandler
        .create_with_split_size(
            &create_request(vec![small_path], out_path.clone(), true),
            &test_context(&dir, 1),
            split_size,
        )
        .expect("overwrite with smaller 1-part wbfs");
    assert!(out_path.is_file());
    assert!(
        !part1_path.exists(),
        "superseded .wbf1 must be removed when replaced by a 1-part WBFS"
    );
    assert_eq!(extract_wbfs(&out_path, &dir.join("out-small")), small_iso);

    // Cancelled write leaves no new files behind.
    let cancel = CancellationToken::new();
    cancel.cancel();
    let cancelled_ctx = OperationContext::new(
        ThreadBudget::Fixed(1),
        dir.join("tmp-cancel"),
        Arc::new(rom_weaver_core::NoopProgressSink),
        cancel,
    );
    let cancelled_out = dir.join("cancelled.wbfs");
    let err = WbfsContainerHandler
        .create_with_split_size(
            &create_request(vec![big_path], cancelled_out.clone(), false),
            &cancelled_ctx,
            split_size,
        )
        .expect_err("cancelled");
    assert!(matches!(err, RomWeaverError::Cancelled), "{err:?}");
    assert!(!cancelled_out.exists());
    assert!(!wbfs_split_part_path(&cancelled_out, 1).exists());
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn wbfs_overwrite_refuses_undeclared_continuation_parts() {
    let dir = temp_dir("undeclared-parts");
    let small_iso = build_synthetic_wii_iso(1, false);
    let big_iso = build_synthetic_wii_iso(3, false);
    let small_path = dir.join("small.iso");
    let big_path = dir.join("big.iso");
    fs::write(&small_path, &small_iso).expect("small iso");
    fs::write(&big_path, &big_iso).expect("big iso");
    let out_path = dir.join("game.wbfs");
    let part1_path = wbfs_split_part_path(&out_path, 1);
    let split_size = 4 * 1024 * 1024;

    // An orphan continuation part with no base file cannot be proven superseded.
    fs::write(&part1_path, b"orphan").expect("orphan part1");
    let err = WbfsContainerHandler
        .create_with_split_size(
            &create_request(vec![small_path.clone()], out_path.clone(), true),
            &test_context(&dir, 1),
            split_size,
        )
        .expect_err("must refuse undeclared orphan .wbf1 on overwrite");
    assert!(
        err.to_string()
            .contains("not declared by the replaced WBFS header"),
        "{err}"
    );
    assert!(!out_path.exists());
    assert_eq!(fs::read(&part1_path).expect("preserved orphan"), b"orphan");
    fs::remove_file(&part1_path).expect("remove orphan before next case");

    // A stray part past the old header's declared size is refused; both files stay.
    WbfsContainerHandler
        .create_with_split_size(
            &create_request(vec![small_path.clone()], out_path.clone(), false),
            &test_context(&dir, 1),
            split_size,
        )
        .expect("write base wbfs");
    let original_base = fs::read(&out_path).expect("old base");
    fs::write(&part1_path, b"stray").expect("stray part1");
    let err = WbfsContainerHandler
        .create_with_split_size(
            &create_request(vec![small_path.clone()], out_path.clone(), true),
            &test_context(&dir, 1),
            split_size,
        )
        .expect_err("must refuse undeclared stray .wbf1 on overwrite");
    assert!(
        err.to_string()
            .contains("not declared by the replaced WBFS header"),
        "{err}"
    );
    assert_eq!(fs::read(&out_path).expect("preserved base"), original_base);
    assert_eq!(fs::read(&part1_path).expect("preserved stray"), b"stray");

    // When the new split output actually writes that continuation part, overwrite is allowed.
    let report = WbfsContainerHandler
        .create_with_split_size(
            &create_request(vec![big_path], out_path.clone(), true),
            &test_context(&dir, 1),
            split_size,
        )
        .expect("overwrite split output over orphan part");
    assert_eq!(report.status, OperationStatus::Succeeded);
    assert_eq!(extract_wbfs(&out_path, &dir.join("out-big")), big_iso);
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn wbfs_overwrite_refuses_input_named_as_continuation_part() {
    let dir = temp_dir("input-part");
    let old_iso = build_synthetic_wii_iso(3, false);
    let old_path = dir.join("old.iso");
    fs::write(&old_path, &old_iso).expect("old iso");
    let out_path = dir.join("game.wbfs");
    let part1_path = wbfs_split_part_path(&out_path, 1);
    let split_size = 4 * 1024 * 1024;
    WbfsContainerHandler
        .create_with_split_size(
            &create_request(vec![old_path], out_path.clone(), false),
            &test_context(&dir, 1),
            split_size,
        )
        .expect("old split write");
    assert!(out_path.is_file() && part1_path.is_file());

    let input_iso = build_synthetic_wii_iso(1, false);
    fs::write(&part1_path, &input_iso).expect("input at continuation path");
    let old_base = fs::read(&out_path).expect("old base");
    let err = WbfsContainerHandler
        .create_with_split_size(
            &create_request(vec![part1_path.clone()], out_path.clone(), true),
            &test_context(&dir, 1),
            split_size,
        )
        .expect_err("must refuse input at a continuation part path");
    assert!(err.to_string().contains("refers to input"), "{err}");
    assert_eq!(fs::read(&out_path).expect("base preserved"), old_base);
    assert_eq!(fs::read(&part1_path).expect("input preserved"), input_iso);
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn wbfs_create_refuses_output_named_as_input_continuation_part() {
    let dir = temp_dir("output-is-input-part");
    let iso_bytes = build_synthetic_wii_iso(3, false);
    let iso_path = dir.join("wii.iso");
    fs::write(&iso_path, &iso_bytes).expect("wii iso");
    let source = dir.join("source.wbfs");
    let source_part1 = wbfs_split_part_path(&source, 1);
    let split_size = 4 * 1024 * 1024;
    WbfsContainerHandler
        .create_with_split_size(
            &create_request(vec![iso_path], source.clone(), false),
            &test_context(&dir, 1),
            split_size,
        )
        .expect("source split set");
    let original_part1 = fs::read(&source_part1).expect("source part1");
    let err = WbfsContainerHandler
        .create_with_split_size(
            &create_request(vec![source.clone()], source_part1.clone(), true),
            &test_context(&dir, 1),
            split_size,
        )
        .expect_err("must refuse output naming the input's split sibling");
    assert!(err.to_string().contains("refers to input"), "{err}");
    assert_eq!(
        fs::read(&source_part1).expect("source part1 preserved"),
        original_part1
    );
    assert_eq!(extract_wbfs(&source, &dir.join("out-source")), iso_bytes);
    let _ = fs::remove_dir_all(&dir);
}

#[cfg(unix)]
#[test]
fn wbfs_create_refuses_dangling_continuation_symlinks() {
    let dir = temp_dir("dangling-part");
    let small_iso = build_synthetic_wii_iso(1, false);
    let with_omitted = build_synthetic_wii_iso(4, true);
    let small_path = dir.join("small.iso");
    let big_path = dir.join("big.iso");
    fs::write(&small_path, &small_iso).expect("small iso");
    fs::write(&big_path, &with_omitted).expect("big iso");
    let out_path = dir.join("game.wbfs");
    let part1_path = wbfs_split_part_path(&out_path, 1);
    std::os::unix::fs::symlink(dir.join("missing-target"), &part1_path).expect("dangling symlink");

    let err = WbfsContainerHandler
        .create_with_split_size(
            &create_request(vec![small_path.clone()], out_path.clone(), false),
            &test_context(&dir, 1),
            4 * 1024 * 1024,
        )
        .expect_err("must refuse a dangling continuation symlink without overwrite");
    assert!(err.to_string().contains("overwrite"), "{err}");
    assert!(!out_path.exists());
    assert!(fs::symlink_metadata(&part1_path).is_ok());

    let err = WbfsContainerHandler
        .create_with_split_size(
            &create_request(vec![big_path], out_path.clone(), true),
            &test_context(&dir, 1),
            4 * 1024 * 1024 - 32 * 1024,
        )
        .expect_err("must refuse writing a planned part over a dangling symlink");
    assert!(err.to_string().contains("dangling symlink"), "{err}");
    assert!(!out_path.exists());
    assert!(fs::symlink_metadata(&part1_path).is_ok());
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn wbfs_create_refuses_output_that_is_split_sibling_of_input() {
    let dir = temp_dir("output-input-sibling");
    let iso_bytes = build_synthetic_wii_iso(1, false);
    let iso_path = dir.join("wii.iso");
    fs::write(&iso_path, &iso_bytes).expect("wii iso");
    let source = dir.join("game.wbfs");
    let split_size = 4 * 1024 * 1024;
    WbfsContainerHandler
        .create_with_split_size(
            &create_request(vec![iso_path], source.clone(), false),
            &test_context(&dir, 1),
            split_size,
        )
        .expect("single-part source");
    for candidate in [
        dir.join("game.wbf1"),
        dir.join("game.wbfs.1"),
        dir.join("game.part1.wbfs"),
    ] {
        let err = WbfsContainerHandler
            .create_with_split_size(
                &create_request(vec![source.clone()], candidate.clone(), true),
                &test_context(&dir, 1),
                split_size,
            )
            .expect_err("must refuse output named as split sibling of input");
        assert!(err.to_string().contains("refers to input"), "{err}");
        assert!(!candidate.exists());
    }
    assert_eq!(extract_wbfs(&source, &dir.join("out-source")), iso_bytes);
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn split_commit_replaces_nothing_when_one_part_cannot_be_flushed() {
    let dir = temp_dir("commit-cleanup");
    let iso_path = dir.join("wii.iso");
    fs::write(&iso_path, build_synthetic_wii_iso(1, false)).expect("wii iso");
    let out_path = dir.join("game.wbfs");
    let part1_path = wbfs_split_part_path(&out_path, 1);
    fs::write(&part1_path, b"old continuation").expect("existing continuation");
    fs::write(&out_path, b"old first part").expect("existing first part");
    let mut writer = SplitWbfsWriter::open(SplitWbfsConfig {
        first_part: &out_path,
        input: &iso_path,
        split_size: 16,
        overwrite: true,
    })
    .expect("open split writer");
    writer.write_all(&[0u8; 32]).expect("write two parts");
    fs::remove_file(writer.parts[0].staged.path()).expect("remove staged part 0");

    writer
        .commit(&[])
        .expect_err("a part that cannot be flushed fails the commit");
    assert_eq!(fs::read(&out_path).expect("part 0"), b"old first part");
    assert_eq!(fs::read(&part1_path).expect("part 1"), b"old continuation");
}

#[test]
fn wbfs_split_commit_failure_cleans_up_uncommitted_new_parts() {
    let dir = temp_dir("commit-cleanup");
    let iso_path = dir.join("wii.iso");
    fs::write(&iso_path, build_synthetic_wii_iso(1, false)).expect("wii iso");
    let out_path = dir.join("game.wbfs");
    let part1_path = wbfs_split_part_path(&out_path, 1);
    fs::write(&part1_path, b"old continuation").expect("existing continuation");
    let mut writer = SplitWbfsWriter::open(SplitWbfsConfig {
        first_part: &out_path,
        input: &iso_path,
        split_size: 16,
        overwrite: true,
    })
    .expect("open split writer");
    writer.write_all(&[0u8; 32]).expect("write two parts");
    // Make the existing continuation impossible to replace so committing part 1 fails after
    // part 0 was created.
    fs::remove_file(&part1_path).expect("remove old continuation");
    fs::create_dir(&part1_path).expect("replace continuation with directory");
    fs::write(part1_path.join("blocker"), b"x").expect("non-empty directory");

    writer
        .commit(&[])
        .expect_err("commit must fail on a non-empty directory target");
    assert!(
        !out_path.exists(),
        "new part 0 must not remain after commit failure"
    );
    assert!(part1_path.is_dir(), "sabotaged target stays untouched");
    assert!(
        fs::read_dir(&dir).expect("read dir").all(|entry| !entry
            .expect("entry")
            .file_name()
            .to_string_lossy()
            .starts_with(".rw-partial-")),
        "staging files must be removed"
    );
    let _ = fs::remove_dir_all(&dir);
}

#[cfg(unix)]
#[test]
fn continuation_parts_report_a_folder_that_cannot_be_read() {
    let dir = temp_dir("unreadable-folder");
    let missing = dir.join("missing").join("game.wbfs");
    assert!(
        wbfs_existing_continuation_parts(&missing)
            .unwrap()
            .is_empty()
    );
    // Longer than any file system allows, so the folder cannot even be looked up.
    let unreadable = dir.join("a".repeat(4096)).join("game.wbfs");
    assert!(wbfs_existing_continuation_parts(&unreadable).is_err());
    let _ = fs::remove_dir_all(&dir);
}
