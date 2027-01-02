use super::*;
use crate::test_support::TempPath;
use std::sync::atomic::AtomicUsize;

#[path = "../support/cia_builder.rs"]
mod cia_builder;
use cia_builder::{Cia, GAME_TITLE_ID, TMD_BODY, content, game};

/// A new scratch directory for one test.
fn scratch_dir() -> TempPath {
    static NEXT: AtomicUsize = AtomicUsize::new(0);
    let name = format!(
        "rom-weaver-cia-{}-{}",
        std::process::id(),
        NEXT.fetch_add(1, Ordering::Relaxed)
    );
    let dir = TempPath::new(std::env::temp_dir().join(name));
    fs::create_dir_all(&dir).expect("scratch directory");
    dir
}

fn read(bytes: &[u8]) -> Result<CiaPackage> {
    let temp = scratch_dir();
    let source = temp.join("game.cia");
    fs::write(&source, bytes).expect("cia fixture");
    CiaContainerHandler::read_package(&source).map(|(_, package)| package)
}

fn error_of(bytes: &[u8]) -> RomWeaverError {
    read(bytes).expect_err("the package must be refused")
}

fn layout_of(sizes: &[u64]) -> Result<CciLayout> {
    CiaPackage {
        title_id: GAME_TITLE_ID,
        title_version: 0,
        save_data_size: 0,
        contents: sizes
            .iter()
            .enumerate()
            .map(|(index, size)| CiaContent {
                index: index as u16,
                offset: 0,
                size: *size,
                sha256: [0; 32],
                ncch_header: [0; NCCH_HEADER_SIZE],
            })
            .collect(),
    }
    .cci_layout()
}

/// Offset of the first content record in a built package.
fn first_record(bytes: &[u8], tmd: &[u8]) -> usize {
    let start = bytes
        .windows(tmd.len())
        .position(|window| window == tmd)
        .expect("tmd in package");
    start + TMD_BODY + TMD_HEADER_SIZE + TMD_CONTENT_INFO_SIZE
}

#[test]
fn reads_title_metadata_and_contents_in_file_order() {
    let mut cia = game();
    cia.contents.push(content(2, 0x400, 0x33));
    let (bytes, content_offset) = cia.build();
    let package = read(&bytes).expect("package");
    assert_eq!(package.title_id, GAME_TITLE_ID);
    assert_eq!(package.title_version, 0x0410);
    assert_eq!(package.save_data_size, 0x2_0000);
    let placed: Vec<_> = package
        .contents
        .iter()
        .map(|content| (content.index, content.offset, content.size))
        .collect();
    let start = content_offset as u64;
    assert_eq!(
        placed,
        [
            (0, start, 0x6000),
            (1, start + 0x6000, 0x1200),
            (2, start + 0x7200, 0x400)
        ]
    );
}

#[test]
fn a_content_the_package_leaves_out_takes_no_space() {
    let mut cia = game();
    cia.contents.remove(1);
    cia.absent = vec![1];
    let package = read(&cia.bytes()).expect("package");
    assert_eq!(package.contents.len(), 1);

    let without_program = Cia {
        contents: vec![content(1, 0x400, 0x22)],
        absent: vec![0],
        ..game()
    };
    let error = error_of(&without_program.bytes()).to_string();
    assert!(error.contains("no game partition"), "{error}");
}

#[test]
fn only_titles_with_a_cartridge_form_are_accepted() {
    for upper in [0x0004_0000_u64, 0x0004_0001, 0x0004_0002] {
        require_cartridge_title(upper << 32 | 0x1234).expect("cartridge title");
    }
    for (upper, kind) in [
        (0x0004_000E_u64, "an update"),
        (0x0004_008C, "downloadable content"),
        (0x0004_8004, "a DSi title"),
        (0x0004_0010, "a system title"),
        (0x0004_0138, "a system title"),
        (0x0001_0000, "not a Nintendo 3DS game"),
        (0x0005_0000, "not a Nintendo 3DS game"),
    ] {
        let error = require_cartridge_title(upper << 32 | 0x1234).expect_err("refused title");
        assert_eq!(error.code(), Some("cia.unsupported_title"), "{upper:08X}");
        assert!(error.to_string().contains(kind), "{error}");
    }
}

#[test]
fn both_kinds_of_encryption_are_refused_with_one_code() {
    let mut title_key = game();
    title_key.contents[1].flags = 0x0001;
    assert_eq!(error_of(&title_key.bytes()).code(), Some("cia.encrypted"));

    let mut ncch = game();
    ncch.contents[0].data[0x18F] = 0;
    assert_eq!(error_of(&ncch.bytes()).code(), Some("cia.encrypted"));

    // Other flag bits do not mark a partition as readable.
    ncch.contents[0].data[0x18F] = !NCCH_FLAG_NO_CRYPTO;
    assert_eq!(error_of(&ncch.bytes()).code(), Some("cia.encrypted"));
}

#[test]
fn an_update_is_named_even_when_it_is_encrypted() {
    let mut update = game();
    update.title_id = 0x0004_000E_00F0_0100;
    update.contents[0].flags = 0x0001;
    assert_eq!(
        error_of(&update.bytes()).code(),
        Some("cia.unsupported_title")
    );
}

#[test]
fn every_truncation_is_refused() {
    let bytes = game().bytes();
    for length in [
        0,
        4,
        0x201F,
        0x2020,
        0x2100,
        bytes.len() / 2,
        bytes.len() - 1,
    ] {
        let error = error_of(&bytes[..length]).to_string();
        assert!(error.contains("invalid CIA"), "{length:#x}: {error}");
    }
    let error = error_of(&bytes[..bytes.len() - 1]).to_string();
    assert!(error.contains("cut short"), "{error}");
    read(&bytes).expect("the whole file");
}

#[test]
fn hostile_sizes_are_refused_without_large_allocations() {
    let bytes = game().bytes();
    for (offset, width) in [(0x08, 4), (0x0C, 4), (0x10, 4), (0x18, 8)] {
        let mut hostile = bytes.clone();
        hostile[offset..offset + width].fill(0xFF);
        error_of(&hostile);
    }
    let mut bad_signature = game().tmd();
    let start = bytes
        .windows(bad_signature.len())
        .position(|window| window == bad_signature)
        .expect("tmd");
    bad_signature[3] = 0x09;
    let mut hostile = bytes.clone();
    hostile[start..start + bad_signature.len()].copy_from_slice(&bad_signature);
    let error = error_of(&hostile).to_string();
    assert!(error.contains("unknown signature type"), "{error}");
}

#[test]
fn malformed_content_records_are_refused() {
    let cia = game();
    let bytes = cia.bytes();
    let record = first_record(&bytes, &cia.tmd());

    // Two records for one partition.
    let mut twice = bytes.clone();
    twice[record + 0x30 + 4..record + 0x30 + 6].copy_from_slice(&[0, 0]);
    assert!(error_of(&twice).to_string().contains("listed twice"));

    // A content that ends past the content section.
    let mut long = bytes.clone();
    long[record + 8..record + 16].copy_from_slice(&u64::MAX.to_be_bytes());
    assert!(error_of(&long).to_string().contains("runs past"));

    // A content smaller than an NCCH header.
    let mut short = bytes.clone();
    short[record + 8..record + 16].copy_from_slice(&0x1FF_u64.to_be_bytes());
    assert!(error_of(&short).to_string().contains("too small"));

    let mut high_index = cia.clone();
    high_index.contents[1].index = 8;
    let error = error_of(&high_index.bytes()).to_string();
    assert!(error.contains("partitions 0 to 7"), "{error}");
}

#[test]
fn a_partition_must_be_an_ncch_that_fits_its_content() {
    let mut magic = game();
    magic.contents[0].data[0x100] = b'X';
    assert!(
        error_of(&magic.bytes())
            .to_string()
            .contains("not an NCCH partition")
    );

    let units = |cia: &mut Cia, units: u32| {
        cia.contents[0].data[0x104..0x108].copy_from_slice(&units.to_le_bytes());
    };
    let mut large = game();
    units(&mut large, 0x31);
    assert!(
        error_of(&large.bytes())
            .to_string()
            .contains("its partition needs")
    );
    let mut empty = game();
    units(&mut empty, 0);
    error_of(&empty.bytes());

    // The size counts in units of 0x200 shifted by the exponent at 0x18E.
    let mut scaled = game();
    scaled.contents[0].data[0x18E] = 1;
    units(&mut scaled, 0x18);
    read(&scaled.bytes()).expect("0x18 units of 0x400 bytes fill the content");
    units(&mut scaled, 0x19);
    error_of(&scaled.bytes());
    for shift in [23, 64, 255] {
        scaled.contents[0].data[0x18E] = shift;
        let error = error_of(&scaled.bytes()).to_string();
        assert!(
            error.contains("content 0 has a bad media unit size"),
            "{shift}: {error}"
        );
    }
}

#[test]
fn partitions_follow_each_other_on_media_units() {
    let layout = layout_of(&[0x6000, 0x1201, 0x200]).expect("layout");
    let placed: Vec<_> = layout
        .partitions
        .iter()
        .map(|partition| (partition.offset, partition.size))
        .collect();
    assert_eq!(placed, [(0x20, 0x30), (0x50, 0x0A), (0x5A, 1)]);
    assert_eq!(layout.file_size, 0x5B * MEDIA_UNIT);
    assert_eq!(layout.card_size, CCI_MIN_CARD_SIZE);
}

#[test]
fn the_card_size_is_the_smallest_card_that_holds_the_image() {
    let header = CCI_HEADER_SIZE as u64;
    for (size, card) in [
        (CCI_MIN_CARD_SIZE - header, CCI_MIN_CARD_SIZE),
        (CCI_MIN_CARD_SIZE - header + 1, CCI_MIN_CARD_SIZE * 2),
        (CCI_MAX_CARD_SIZE - header, CCI_MAX_CARD_SIZE),
    ] {
        assert_eq!(layout_of(&[size]).expect("layout").card_size, card);
    }
    let error = layout_of(&[CCI_MAX_CARD_SIZE - header + 1]).expect_err("too large");
    assert!(error.to_string().contains("8 GiB"), "{error}");
}

#[test]
fn the_registry_reaches_the_handler_only_through_an_explicit_extract() {
    let temp = scratch_dir();
    let source = temp.join("game.cia");
    fs::write(&source, game().bytes()).expect("cia fixture");
    let registry = ContainerRegistry::new();
    let name = |handler: Option<Arc<dyn rom_weaver_core::ContainerHandler>>| {
        handler.map(|handler| handler.descriptor().name)
    };
    assert_eq!(name(registry.probe(&source)), None);
    assert_eq!(name(registry.find_by_output_extension(&source)), None);
    assert_eq!(name(registry.probe_for_extract(&source)), Some("cia"));

    // The signature is enough, and a damaged `.cia` still reaches the handler's error.
    let renamed = temp.join("game.bin");
    fs::write(&renamed, game().bytes()).expect("renamed fixture");
    assert_eq!(name(registry.probe_for_extract(&renamed)), Some("cia"));
    let damaged = temp.join("damaged.cia");
    fs::write(&damaged, b"not a package").expect("damaged fixture");
    assert_eq!(name(registry.probe_for_extract(&damaged)), Some("cia"));
    // Every other format keeps its own handler.
    let zip = temp.join("game.zip");
    fs::write(&zip, b"PK\x05\x06\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0").expect("zip fixture");
    assert_eq!(name(registry.probe_for_extract(&zip)), Some("zip"));
}

#[test]
fn a_partition_may_be_just_its_own_header() {
    let mut cia = game();
    cia.contents.push(content(2, NCCH_HEADER_SIZE, 0x33));
    let package = read(&cia.bytes()).expect("package");
    assert_eq!(package.contents[2].size, NCCH_HEADER_SIZE as u64);
}

#[test]
fn the_largest_media_unit_exponent_is_accepted() {
    let mut header = [0_u8; NCCH_HEADER_SIZE];
    header[0x18E] = MEDIA_UNIT_MAX_SHIFT;
    assert_eq!(
        three_ds_media_unit(&header).expect("unit"),
        MEDIA_UNIT << MEDIA_UNIT_MAX_SHIFT
    );
}

#[test]
fn a_file_of_only_the_header_is_reported_as_cut_short() {
    let bytes = game().bytes();
    let error = error_of(&bytes[..CIA_HEADER_SIZE]).to_string();
    assert!(error.contains("cut short"), "{error}");
}

#[test]
fn title_metadata_may_be_exactly_the_size_limit() {
    let mut bytes = game().bytes();
    bytes.resize(bytes.len() + TMD_MAX_SIZE as usize, 0);
    // No contents, so the padded title metadata is the last thing in the file.
    bytes[0x18..0x20].copy_from_slice(&0_u64.to_le_bytes());

    bytes[0x10..0x14].copy_from_slice(&(TMD_MAX_SIZE as u32).to_le_bytes());
    let error = error_of(&bytes).to_string();
    assert!(error.contains("runs past"), "{error}");

    bytes[0x10..0x14].copy_from_slice(&(TMD_MAX_SIZE as u32 + 1).to_le_bytes());
    let error = error_of(&bytes).to_string();
    assert!(error.contains("too large"), "{error}");
}

#[test]
fn the_cartridge_header_describes_the_package() {
    let package = read(&game().bytes()).expect("package");
    let layout = package.cci_layout().expect("layout");
    let header = package.cci_header(&layout).expect("header");
    let u32_at = |offset: usize| u32_le(&header, offset).expect("u32");
    let u64_at = |offset: usize| u64::from_le_bytes(array_at(&header, offset).expect("u64"));

    assert_eq!(header.len(), CCI_HEADER_SIZE);
    assert_eq!(&header[0x100..0x104], b"NCSD");
    assert_eq!(u64::from(u32_at(0x104)) * MEDIA_UNIT, CCI_MIN_CARD_SIZE);
    assert_eq!(u64_at(0x108), GAME_TITLE_ID);
    assert_eq!([u32_at(0x120), u32_at(0x124)], [0x20, 0x30]);
    assert_eq!([u32_at(0x128), u32_at(0x12C)], [0x50, 9]);
    assert_eq!(u64_at(0x190), GAME_TITLE_ID);
    assert_eq!(u64_at(0x198), GAME_TITLE_ID + (1 << 48));
    assert_eq!(header[0x18B..0x18E], [1, 1, 1]);
    assert_eq!(u32_at(CCI_CARD_INFO_OFFSET), u32::MAX);
    assert_eq!(u64_at(CCI_USED_SIZE_OFFSET), 0xB200);
    assert_eq!(
        header[CCI_TITLE_VERSION_OFFSET..][..2],
        0x0410_u16.to_le_bytes()
    );
    assert_eq!(u64_at(CCI_INITIAL_DATA_OFFSET), GAME_TITLE_ID);
    assert_eq!(
        header[CCI_NCCH_COPY_OFFSET..][..0x100],
        package.contents[0].ncch_header[0x100..]
    );
}

#[test]
fn a_cci_holds_every_content_at_its_partition() {
    let temp = scratch_dir();
    let source = temp.join("game.cia");
    let game = game();
    fs::write(&source, game.bytes()).expect("cia fixture");
    let context = OperationContext::new(
        rom_weaver_core::ThreadBudget::Fixed(1),
        temp.to_path_buf(),
        Arc::new(rom_weaver_core::NoopProgressSink),
        rom_weaver_core::CancellationToken::new(),
    );
    let request = ContainerExtractRequest {
        source,
        selections: Vec::new(),
        kind_filter: rom_weaver_core::ArchiveEntryKindFilter::default(),
        out_dir: temp.to_path_buf(),
        split_bin: false,
        ignore_common_files: false,
        overwrite: false,
        parent: None,
        containing_archive: None,
    };
    let mut plan = CiaContainerHandler::plan_extract(&request, &context).expect("plan");
    let progress = ContainerProgressContext {
        context: &context,
        command: "extract",
        format: "cia",
        stage: "extract",
        thread_execution: None,
    };
    let mut cci = Vec::new();
    let warnings = plan
        .write_cci(&progress, |bytes| {
            cci.extend_from_slice(bytes);
            Ok(())
        })
        .expect("cci");

    assert_eq!(warnings, Vec::<String>::new());
    assert_eq!(cci.len() as u64, plan.layout.file_size);
    for (content, partition) in game.contents.iter().zip(&plan.layout.partitions) {
        let start = partition.offset as usize * MEDIA_UNIT as usize;
        assert!(
            cci[start..][..content.data.len()] == content.data,
            "content {}",
            content.index
        );
    }
}
