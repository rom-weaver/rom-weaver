//! Unit coverage for PS1 PBP creation (`src/handlers/pbp_create.rs`).

use std::collections::BTreeMap;

use rom_weaver_core::{ArchiveEntryKindFilter, CancellationToken, NoopProgressSink, ThreadBudget};

use super::*;
use crate::test_support::TempDir;

fn context(temp: &TempDir, threads: Option<usize>) -> OperationContext {
    let budget = match threads {
        Some(n) => ThreadBudget::Fixed(n),
        None => ThreadBudget::Auto,
    };
    OperationContext::new(
        budget,
        temp.path().to_path_buf(),
        Arc::new(NoopProgressSink),
        CancellationToken::new(),
    )
}

fn build_mode2_sector(lba: usize, user_data: &[u8]) -> [u8; SECTOR_BYTES] {
    let mut sector = [0u8; SECTOR_BYTES];
    sector[..12].copy_from_slice(&RAW_SECTOR_SYNC);
    let abs = (lba as u32) + LEAD_IN_FRAMES;
    write_msf_bcd(&mut sector[12..15], abs);
    sector[15] = MODE2_SECTOR_MODE;
    let copy_len = user_data.len().min(2048);
    sector[MODE2_FORM1_USER_DATA_OFFSET..MODE2_FORM1_USER_DATA_OFFSET + copy_len]
        .copy_from_slice(&user_data[..copy_len]);
    sector
}

fn build_ps1_data_track(
    sectors: usize,
    serial: Option<&str>,
    boot_prefix: &str,
    seed: u8,
) -> Vec<u8> {
    assert!(sectors >= 22);
    let mut image = Vec::with_capacity(sectors * SECTOR_BYTES);
    let root_lba: u32 = 18;
    let cnf_lba: u32 = 19;
    let cnf_text = serial.map(|code| format!("{boot_prefix} = cdrom:\\{code};1\r\n"));

    let mut pvd = [0u8; 2048];
    pvd[0] = 0x01;
    pvd[1..6].copy_from_slice(b"CD001");
    pvd[6] = 0x01;
    pvd[8..19].copy_from_slice(b"PLAYSTATION");
    pvd[80..84].copy_from_slice(&(sectors as u32).to_le_bytes());
    pvd[84..88].copy_from_slice(&(sectors as u32).to_be_bytes());
    pvd[128..130].copy_from_slice(&2048u16.to_le_bytes());
    // Root directory record at PVD + 156
    pvd[156] = 34;
    pvd[156 + 2..156 + 6].copy_from_slice(&root_lba.to_le_bytes());
    pvd[156 + 10..156 + 14].copy_from_slice(&2048u32.to_le_bytes());
    pvd[156 + 25] = 0x02;
    pvd[156 + 32] = 1;

    let mut root_dir = [0u8; 2048];
    if let Some(ref cnf) = cnf_text {
        let name = b"SYSTEM.CNF;1";
        let rec_len = (33 + name.len()).next_multiple_of(2);
        root_dir[0] = rec_len as u8;
        root_dir[2..6].copy_from_slice(&cnf_lba.to_le_bytes());
        root_dir[10..14].copy_from_slice(&(cnf.len() as u32).to_le_bytes());
        root_dir[32] = name.len() as u8;
        root_dir[33..33 + name.len()].copy_from_slice(name);
    }

    for lba in 0..sectors {
        let user: Vec<u8> = match lba {
            16 => pvd.to_vec(),
            18 => root_dir.to_vec(),
            19 if cnf_text.is_some() => cnf_text.as_deref().unwrap_or("").as_bytes().to_vec(),
            _ => (0..2048)
                .map(|index| seed.wrapping_add((lba.wrapping_mul(31) ^ index) as u8))
                .collect(),
        };
        image.extend_from_slice(&build_mode2_sector(lba, &user));
    }
    image
}

fn build_audio_track(sectors: usize, seed: u8) -> Vec<u8> {
    (0..sectors * SECTOR_BYTES)
        .map(|index| seed.wrapping_add((index.wrapping_mul(17) ^ (index >> 3)) as u8))
        .collect()
}

fn parse_sfo(bytes: &[u8]) -> BTreeMap<String, Vec<u8>> {
    assert_eq!(&bytes[..4], b"\0PSF");
    let key_table_offset = u32::from_le_bytes(bytes[8..12].try_into().unwrap()) as usize;
    let data_table_offset = u32::from_le_bytes(bytes[12..16].try_into().unwrap()) as usize;
    let count = u32::from_le_bytes(bytes[16..20].try_into().unwrap()) as usize;
    let mut map = BTreeMap::new();
    for index in 0..count {
        let entry = 20 + index * 16;
        let key_off = u16::from_le_bytes(bytes[entry..entry + 2].try_into().unwrap()) as usize;
        let data_len = u32::from_le_bytes(bytes[entry + 4..entry + 8].try_into().unwrap()) as usize;
        let data_off =
            u32::from_le_bytes(bytes[entry + 12..entry + 16].try_into().unwrap()) as usize;
        let key_start = key_table_offset + key_off;
        let key_end = bytes[key_start..]
            .iter()
            .position(|&byte| byte == 0)
            .unwrap()
            + key_start;
        let key = std::str::from_utf8(&bytes[key_start..key_end])
            .unwrap()
            .to_string();
        let data =
            bytes[data_table_offset + data_off..data_table_offset + data_off + data_len].to_vec();
        map.insert(key, data);
    }
    map
}

fn create_request(
    inputs: Vec<PathBuf>,
    output: PathBuf,
    level: Option<i32>,
) -> ContainerCreateRequest {
    ContainerCreateRequest {
        inputs,
        archive_names: None,
        output,
        format: "pbp".to_string(),
        codec: None,
        level,
        rvz_block_size: None,
        parent: None,
        overwrite: false,
    }
}

fn extract_pbp(temp: &TempDir, pbp: &Path, out_dir: &Path, split_bin: bool) -> OperationReport {
    PbpContainerHandler
        .extract(
            &ContainerExtractRequest {
                source: pbp.to_path_buf(),
                out_dir: out_dir.to_path_buf(),
                selections: Vec::new(),
                kind_filter: ArchiveEntryKindFilter::default(),
                ignore_common_files: false,
                overwrite: true,
                split_bin,
                parent: None,
                containing_archive: None,
            },
            &context(temp, Some(1)),
        )
        .expect("extract pbp")
}

#[test]
fn single_disc_cue_round_trips_and_writes_duckstation_headers() {
    let temp = TempDir::new("single");
    let data = build_ps1_data_track(32, Some("SLUS_012.34"), "BOOT", 0x11);
    let bin_path = temp.join("game.bin");
    let cue_path = temp.join("game.cue");
    fs::write(&bin_path, &data).unwrap();
    fs::write(
        &cue_path,
        "FILE \"game.bin\" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n",
    )
    .unwrap();

    let pbp_path = temp.join("My Game.pbp");
    PbpContainerHandler
        .create(
            &create_request(vec![cue_path], pbp_path.clone(), Some(9)),
            &context(&temp, Some(1)),
        )
        .expect("create single-disc pbp");

    let raw = fs::read(&pbp_path).unwrap();
    assert_eq!(&raw[..4], b"\0PBP");
    let sfo_start = u32::from_le_bytes(raw[8..12].try_into().unwrap()) as usize;
    let icon_start = u32::from_le_bytes(raw[12..16].try_into().unwrap()) as usize;
    let psar_offset = u32::from_le_bytes(raw[36..40].try_into().unwrap()) as usize;
    assert_eq!(psar_offset % DATA_PSAR_ALIGNMENT, 0);
    let sfo = parse_sfo(&raw[sfo_start..icon_start]);
    assert_eq!(sfo["BOOTABLE"], 1u32.to_le_bytes());
    assert_eq!(sfo["CATEGORY"], b"ME\0");
    assert_eq!(sfo["DISC_ID"], b"SLUS01234\0");
    assert_eq!(sfo["DISC_TOTAL"], 1u32.to_le_bytes());
    assert_eq!(sfo["TITLE"], b"My Game\0");
    assert_eq!(
        u32::from_le_bytes(
            raw[psar_offset + PSAR_ISO_OFFSET_FIELD..psar_offset + PSAR_ISO_OFFSET_FIELD + 4]
                .try_into()
                .unwrap()
        ),
        PSAR_ISO_OFFSET_U32
    );

    let probe = PbpContainerHandler
        .probe_details(
            &ContainerProbeRequest {
                source: pbp_path.clone(),
                split_bin: false,
                parent: None,
            },
            &context(&temp, Some(1)),
        )
        .expect("probe pbp");
    assert_eq!(probe.details.as_ref().unwrap()["pbp"]["disc_count"], 1);
    assert_eq!(
        probe.details.as_ref().unwrap()["pbp"]["has_index_end_offsets"],
        true
    );

    let out_dir = temp.join("out");
    extract_pbp(&temp, &pbp_path, &out_dir, false);
    assert_eq!(fs::read(out_dir.join("My Game.bin")).unwrap(), data);
}

#[test]
fn multi_disc_split_bin_with_audio_pregap_and_motorola_round_trips() {
    let temp = TempDir::new("multi-audio");
    // Disc 1: split BIN with INDEX 00/01 pregap on Track 2 (BINARY)
    let d1_t1 = build_ps1_data_track(32, Some("SCUS_941.63"), "BOOT", 0x20);
    let d1_t2 = build_audio_track(160, 0x40); // 150 pregap + 10 audio frames
    fs::write(temp.join("d1_t1.bin"), &d1_t1).unwrap();
    fs::write(temp.join("d1_t2.bin"), &d1_t2).unwrap();
    let d1_cue = temp.join("disc1.cue");
    fs::write(
        &d1_cue,
        "FILE \"d1_t1.bin\" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n\
         FILE \"d1_t2.bin\" BINARY\n  TRACK 02 AUDIO\n    INDEX 00 00:00:00\n    INDEX 01 00:02:00\n",
    )
    .unwrap();

    // Disc 2: PREGAP 00:02:00 + MOTOROLA audio track (big-endian on disk -> little-endian in PBP)
    let d2_t1 = build_ps1_data_track(40, None, "BOOT", 0x60);
    let d2_t2_le = build_audio_track(20, 0x80);
    let mut d2_t2_be = d2_t2_le.clone();
    swap_pcm_16bit(&mut d2_t2_be);
    fs::write(temp.join("d2_t1.bin"), &d2_t1).unwrap();
    fs::write(temp.join("d2_t2.bin"), &d2_t2_be).unwrap();
    let d2_cue = temp.join("disc2.cue");
    fs::write(
        &d2_cue,
        "FILE \"d2_t1.bin\" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n\
         FILE \"d2_t2.bin\" MOTOROLA\n  TRACK 02 AUDIO\n    PREGAP 00:02:00\n    INDEX 01 00:00:00\n",
    )
    .unwrap();

    let pbp_path = temp.join("Collection.pbp");
    PbpContainerHandler
        .create(
            &create_request(vec![d1_cue, d2_cue], pbp_path.clone(), Some(6)),
            &context(&temp, Some(2)),
        )
        .expect("create multi-disc pbp");

    let raw = fs::read(&pbp_path).unwrap();
    let sfo_start = u32::from_le_bytes(raw[8..12].try_into().unwrap()) as usize;
    let icon_start = u32::from_le_bytes(raw[12..16].try_into().unwrap()) as usize;
    let psar_offset = u32::from_le_bytes(raw[36..40].try_into().unwrap()) as usize;
    let sfo = parse_sfo(&raw[sfo_start..icon_start]);
    assert_eq!(sfo["DISC_TOTAL"], 2u32.to_le_bytes());
    assert_eq!(sfo["DISC_ID"], b"SCUS94163\0");
    assert_eq!(&raw[psar_offset..psar_offset + 16], b"PSTITLEIMG000000");
    let disc2_rel = u32::from_le_bytes(
        raw[psar_offset + 0x204..psar_offset + 0x208]
            .try_into()
            .unwrap(),
    );
    assert_eq!(u64::from(disc2_rel) % MULTI_DISC_ALIGNMENT, 0);

    let merged_dir = temp.join("merged");
    extract_pbp(&temp, &pbp_path, &merged_dir, false);
    let mut expected_d1 = d1_t1.clone();
    expected_d1.extend_from_slice(&d1_t2);
    assert_eq!(
        fs::read(merged_dir.join("Collection.disc01.bin")).unwrap(),
        expected_d1
    );

    let mut expected_d2 = d2_t1.clone();
    expected_d2.resize(expected_d2.len() + 150 * SECTOR_BYTES, 0);
    expected_d2.extend_from_slice(&d2_t2_le);
    assert_eq!(
        fs::read(merged_dir.join("Collection.disc02.bin")).unwrap(),
        expected_d2
    );

    let split_dir = temp.join("split");
    extract_pbp(&temp, &pbp_path, &split_dir, true);
    assert_eq!(
        fs::read(split_dir.join("Collection.disc01 (Track 1).bin")).unwrap(),
        d1_t1
    );
    assert_eq!(
        fs::read(split_dir.join("Collection.disc01 (Track 2).bin")).unwrap(),
        d1_t2
    );
}

#[test]
fn level_zero_stores_raw_blocks_and_parallel_matches_single_thread() {
    let temp = TempDir::new("parallel");
    // 560 sectors = 35 blocks (> TASK_BLOCKS = 32) so parallel creates >= 2 tasks.
    let data = build_ps1_data_track(560, Some("SLES_000.01"), "BOOT", 0x33);
    let bin_path = temp.join("large.bin");
    fs::write(&bin_path, &data).unwrap();

    let single_pbp = temp.join("single").join("same.pbp");
    let parallel_pbp = temp.join("parallel").join("same.pbp");
    let stored_pbp = temp.join("stored.pbp");

    PbpContainerHandler
        .create(
            &create_request(vec![bin_path.clone()], single_pbp.clone(), Some(9)),
            &context(&temp, Some(1)),
        )
        .expect("single-thread pbp");
    PbpContainerHandler
        .create(
            &create_request(vec![bin_path.clone()], parallel_pbp.clone(), Some(9)),
            &context(&temp, Some(4)),
        )
        .expect("parallel pbp");
    assert_eq!(
        fs::read(&single_pbp).unwrap(),
        fs::read(&parallel_pbp).unwrap()
    );

    PbpContainerHandler
        .create(
            &create_request(vec![bin_path], stored_pbp.clone(), Some(0)),
            &context(&temp, Some(1)),
        )
        .expect("level 0 pbp");
    let probe = PbpContainerHandler
        .probe_details(
            &ContainerProbeRequest {
                source: stored_pbp.clone(),
                split_bin: false,
                parent: None,
            },
            &context(&temp, Some(1)),
        )
        .expect("probe stored");
    assert_eq!(
        probe.details.as_ref().unwrap()["pbp"]["stored_block_count"],
        35
    );
    let out_dir = temp.join("out");
    extract_pbp(&temp, &stored_pbp, &out_dir, false);
    assert_eq!(fs::read(out_dir.join("stored.bin")).unwrap(), data);
}

#[test]
fn five_discs_succeed_and_zero_or_six_discs_fail() {
    let temp = TempDir::new("disc-limits");
    let data = build_ps1_data_track(32, None, "BOOT", 0x05);
    let mut cues = Vec::new();
    for idx in 1..=6 {
        let bin = temp.join(format!("d{idx}.bin"));
        let cue = temp.join(format!("d{idx}.cue"));
        fs::write(&bin, &data).unwrap();
        fs::write(
            &cue,
            format!("FILE \"d{idx}.bin\" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n"),
        )
        .unwrap();
        cues.push(cue);
    }
    assert!(
        PbpContainerHandler
            .validate_create(
                &create_request(vec![], temp.join("empty.pbp"), None),
                &context(&temp, Some(1))
            )
            .is_err()
    );
    assert!(
        PbpContainerHandler
            .validate_create(
                &create_request(cues.clone(), temp.join("six.pbp"), None),
                &context(&temp, Some(1))
            )
            .is_err()
    );
    let five_pbp = temp.join("five.pbp");
    PbpContainerHandler
        .create(
            &create_request(cues[..5].to_vec(), five_pbp.clone(), Some(1)),
            &context(&temp, Some(1)),
        )
        .expect("create 5-disc pbp");
    let probe = PbpContainerHandler
        .probe_details(
            &ContainerProbeRequest {
                source: five_pbp,
                split_bin: false,
                parent: None,
            },
            &context(&temp, Some(1)),
        )
        .expect("probe 5-disc");
    assert_eq!(probe.details.as_ref().unwrap()["pbp"]["disc_count"], 5);
}

#[test]
fn rejects_non_ps1_inputs_with_disc_not_ps1_code() {
    let temp = TempDir::new("rejections");
    // 1. PS2 CD (BOOT2 in SYSTEM.CNF)
    let ps2_bin = temp.join("ps2.bin");
    fs::write(
        &ps2_bin,
        build_ps1_data_track(32, Some("SLUS_200.01"), "BOOT2", 0x10),
    )
    .unwrap();
    let err = PbpContainerHandler
        .validate_create(
            &create_request(vec![ps2_bin], temp.join("ps2.pbp"), None),
            &context(&temp, Some(1)),
        )
        .unwrap_err();
    assert_eq!(err.code(), Some(ERROR_CODE_DISC_NOT_PS1));

    // 2. MODE1/2352 CUE
    let mode1_bin = temp.join("mode1.bin");
    fs::write(&mode1_bin, build_ps1_data_track(32, None, "BOOT", 0x10)).unwrap();
    let mode1_cue = temp.join("mode1.cue");
    fs::write(
        &mode1_cue,
        "FILE \"mode1.bin\" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n",
    )
    .unwrap();
    let err = PbpContainerHandler
        .validate_create(
            &create_request(vec![mode1_cue], temp.join("mode1.pbp"), None),
            &context(&temp, Some(1)),
        )
        .unwrap_err();
    assert_eq!(err.code(), Some(ERROR_CODE_DISC_NOT_PS1));

    // 3. Dreamcast GDI
    let gdi = temp.join("dc.gdi");
    fs::write(&gdi, "1\n1 0 4 2352 track01.bin 0\n").unwrap();
    let err = PbpContainerHandler
        .validate_create(
            &create_request(vec![gdi], temp.join("dc.pbp"), None),
            &context(&temp, Some(1)),
        )
        .unwrap_err();
    assert_eq!(err.code(), Some(ERROR_CODE_DISC_NOT_PS1));

    // 4. Generic non-disc file
    let plain = temp.join("plain.bin");
    fs::write(&plain, vec![0xAAu8; 8192]).unwrap();
    let err = PbpContainerHandler
        .validate_create(
            &create_request(vec![plain], temp.join("plain.pbp"), None),
            &context(&temp, Some(1)),
        )
        .unwrap_err();
    assert_eq!(err.code(), Some(ERROR_CODE_DISC_NOT_PS1));

    // 5. Mode 2/2352 ISO 9660 image with no PlayStation identification
    let mut linux_disc = build_ps1_data_track(32, None, "BOOT", 0x10);
    let pvd_start = 16 * SECTOR_BYTES + MODE2_FORM1_USER_DATA_OFFSET;
    linux_disc[pvd_start + 8..pvd_start + 19].copy_from_slice(b"LINUX      ");
    let linux_bin = temp.join("linux.bin");
    fs::write(&linux_bin, linux_disc).unwrap();
    let err = PbpContainerHandler
        .validate_create(
            &create_request(vec![linux_bin], temp.join("linux.pbp"), None),
            &context(&temp, Some(1)),
        )
        .unwrap_err();
    assert_eq!(err.code(), Some(ERROR_CODE_DISC_NOT_PS1));

    // 6. CUE with a second MODE2/2352 data track
    let two_data = build_ps1_data_track(32, None, "BOOT", 0x10);
    let two_data_bin = temp.join("two-data.bin");
    fs::write(&two_data_bin, two_data).unwrap();
    let two_data_cue = temp.join("two-data.cue");
    fs::write(
        &two_data_cue,
        "FILE \"two-data.bin\" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n\
         FILE \"two-data.bin\" BINARY\n  TRACK 02 MODE2/2352\n    INDEX 01 00:00:32\n",
    )
    .unwrap();
    let err = PbpContainerHandler
        .validate_create(
            &create_request(vec![two_data_cue], temp.join("two-data.pbp"), None),
            &context(&temp, Some(1)),
        )
        .unwrap_err();
    assert_eq!(err.code(), Some(ERROR_CODE_DISC_NOT_PS1));
}

#[test]
fn create_with_input_overrides_writes_the_patched_track() {
    let temp = TempDir::new("overrides");
    let original = build_ps1_data_track(32, Some("SLUS_012.34"), "BOOT", 0x20);
    let mut patched = original.clone();
    let offset = 25 * SECTOR_BYTES + 100;
    patched[offset..offset + 4].copy_from_slice(&[0xDE, 0xAD, 0xBE, 0xEF]);
    let bin = temp.join("game.bin");
    let cue = temp.join("game.cue");
    fs::write(&bin, &original).unwrap();
    fs::write(
        &cue,
        "FILE \"game.bin\" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n",
    )
    .unwrap();
    let pbp = temp.join("patched.pbp");
    let overrides = vec![CreateInputOverride {
        original_path: bin,
        source: CreateInputSource::Bytes(Arc::from(patched.clone())),
    }];
    PbpContainerHandler
        .create_with_input_overrides(
            &create_request(vec![cue], pbp.clone(), Some(9)),
            &overrides,
            &context(&temp, Some(1)),
        )
        .expect("create overridden pbp");

    let out_dir = temp.join("out");
    extract_pbp(&temp, &pbp, &out_dir, false);
    assert_eq!(fs::read(out_dir.join("patched.bin")).unwrap(), patched);
}

#[test]
fn staged_output_paths_do_not_leak_into_the_pbp_title() {
    let temp = TempDir::new("titles");
    let data = build_ps1_data_track(32, Some("SLUS_012.34"), "BOOT", 0x22);
    let bin = temp.join("game.bin");
    let cue = temp.join("game.cue");
    fs::write(&bin, &data).unwrap();
    fs::write(
        &cue,
        "FILE \"game.bin\" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n",
    )
    .unwrap();

    for (output_name, expected_title) in [
        (".rw-partial-0-My Game.pbp", b"My Game\0".as_slice()),
        (".rw-partial-1-My Game.pbp", b"My Game\0".as_slice()),
        (
            ".rw-partial-0-2024-01-01 game.pbp",
            b"2024-01-01 game\0".as_slice(),
        ),
        (
            ".rw-partial-1-1-2024-01-01 game.pbp",
            b"1-2024-01-01 game\0".as_slice(),
        ),
        (".rw-partial-1-Foo.pbp", b"Foo\0".as_slice()),
        ("patch-apply-output-compressed-0.pbp", b"game\0".as_slice()),
        (
            ".rw-partial-0-patch-apply-output-compressed-0.pbp",
            b"game\0".as_slice(),
        ),
        ("ppf-undo-compressed-00000000.pbp", b"game\0".as_slice()),
        (
            ".rw-partial-0-ppf-undo-compressed-00000000.pbp",
            b"game\0".as_slice(),
        ),
    ] {
        let pbp = temp.join(output_name);
        PbpContainerHandler
            .create(
                &create_request(vec![cue.clone()], pbp.clone(), Some(1)),
                &context(&temp, Some(1)),
            )
            .expect("create titled pbp");
        let raw = fs::read(&pbp).unwrap();
        let sfo_start = u32::from_le_bytes(raw[8..12].try_into().unwrap()) as usize;
        let icon_start = u32::from_le_bytes(raw[12..16].try_into().unwrap()) as usize;
        let sfo = parse_sfo(&raw[sfo_start..icon_start]);
        assert_eq!(sfo["TITLE"], expected_title, "{output_name}");
    }
}

#[test]
fn rejects_redundant_track_bad_codec_bad_level_and_cleans_up_on_cancel() {
    let temp = TempDir::new("errors");
    let data = build_ps1_data_track(32, None, "BOOT", 0x07);
    let bin = temp.join("game.bin");
    let cue = temp.join("game.cue");
    fs::write(&bin, &data).unwrap();
    fs::write(
        &cue,
        "FILE \"game.bin\" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n",
    )
    .unwrap();

    // Redundant BIN alongside CUE
    let err = PbpContainerHandler
        .validate_create(
            &create_request(vec![cue.clone(), bin.clone()], temp.join("dup.pbp"), None),
            &context(&temp, Some(1)),
        )
        .unwrap_err();
    assert!(err.to_string().contains("already referenced"), "{err}");

    // Bad codec
    let mut bad_codec = create_request(vec![cue.clone()], temp.join("bad.pbp"), None);
    bad_codec.codec = Some("lz4".to_string());
    assert!(
        PbpContainerHandler
            .validate_create(&bad_codec, &context(&temp, Some(1)))
            .is_err()
    );

    // Out-of-range level
    assert!(
        PbpContainerHandler
            .validate_create(
                &create_request(vec![cue.clone()], temp.join("badlvl.pbp"), Some(10)),
                &context(&temp, Some(1))
            )
            .is_err()
    );

    // Pre-cancelled context cleans up partial output
    let cancel = CancellationToken::new();
    cancel.cancel();
    let cancelled_ctx = OperationContext::new(
        ThreadBudget::Fixed(1),
        temp.path().to_path_buf(),
        Arc::new(NoopProgressSink),
        cancel,
    );
    let out = temp.join("cancelled.pbp");
    let err = PbpContainerHandler
        .create(
            &create_request(vec![cue], out.clone(), Some(1)),
            &cancelled_ctx,
        )
        .unwrap_err();
    assert_eq!(err.kind(), rom_weaver_core::RomWeaverErrorKind::Cancelled);
    assert!(!out.exists(), "cancelled create must delete partial output");
}

#[test]
fn rejects_a_volume_size_whose_highest_byte_passes_the_disc_end() {
    let temp = TempDir::new("volume-size");
    let bin = temp.join("game.bin");
    let size_offset =
        PVD_SECTOR * SECTOR_BYTES + MODE2_FORM1_USER_DATA_OFFSET + PVD_VOLUME_SIZE_OFFSET;
    for byte in 0..4 {
        let mut disc = build_ps1_data_track(32, Some("SLUS_012.34"), "BOOT", 0x11);
        disc[size_offset + byte] = 0x21;
        fs::write(&bin, disc).unwrap();
        let error = PbpContainerHandler
            .validate_create(
                &create_request(vec![bin.clone()], temp.join("game.pbp"), None),
                &context(&temp, Some(1)),
            )
            .unwrap_err();
        assert!(
            error.to_string().contains("outside its disc bounds"),
            "byte {byte}: {error}"
        );
    }
}

#[test]
fn the_create_heap_reserve_covers_every_worker_stack() {
    let per_worker = |workers| create_heap_reserve(workers + 1) - create_heap_reserve(workers);
    // Two queued tasks and one fill buffer, 512 KiB of deflate state, and a 2 MiB stack.
    let expected = 3 * TASK_BYTES + 524_288 + 2_097_152;
    assert_eq!(per_worker(1), expected);
    assert_eq!(per_worker(7), expected);
}

#[test]
fn the_toc_lists_each_track_start_with_and_without_the_lead_in() {
    let entry = |track_type, track_number, index01_frames| PbpTocEntry {
        track_type,
        track_number,
        index01_frames,
    };
    let disc = PbpDiscPlan {
        source_path: PathBuf::new(),
        disc_id: DEFAULT_DISC_ID,
        tracks: Vec::new(),
        toc: vec![
            entry(TRACK_TYPE_MODE2_RAW, 1, 0),
            entry(TRACK_TYPE_AUDIO, 12, 75 * 61 + 3),
        ],
        total_sectors: 75 * 130 + 7,
        block_count: 0,
    };
    let mut header = vec![0; PSAR_DISC_HEADER_BYTES];
    write_toc(&mut header, &disc);
    let base = PbpContainerHandler::PSAR_TOC_OFFSET as usize;
    assert_eq!(header[base + 27..base + 30], [0x02, 0x10, 0x07]);
    assert_eq!(
        header[base + 30..base + 50],
        [
            [TRACK_TYPE_MODE2_RAW, 0, 0x01, 0, 0, 0, 0, 0x00, 0x02, 0x00],
            [
                TRACK_TYPE_AUDIO,
                0,
                0x12,
                0x01,
                0x01,
                0x03,
                0,
                0x01,
                0x03,
                0x03
            ],
        ]
        .concat()
    );
    assert!(header[base + 50..].iter().all(|byte| *byte == 0));
}
