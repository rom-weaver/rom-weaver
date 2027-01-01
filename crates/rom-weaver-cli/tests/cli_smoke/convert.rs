use super::shared::*;

use super::cia::cia_builder::game;
use super::msu1::write_zip;

pub(crate) const SECTOR_SYNC: [u8; 12] = [
    0x00, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0x00,
];

fn text(path: &Path) -> &str {
    path.to_str().expect("path")
}

fn stem_of(path: &Path) -> &str {
    path.file_stem()
        .and_then(|stem| stem.to_str())
        .expect("stem")
}

fn convert(input: &Path, output: &Path, extra: &[&str], code: i32) -> Value {
    let mut args = vec!["convert", text(input), "--output", text(output), "--json"];
    args.extend_from_slice(extra);
    parse_single_json_line(&command_stdout(&args, code))
}

/// Convert and return the output's bytes.
fn converted(input: &Path, output: &Path) -> Vec<u8> {
    let report = convert(input, output, &[], 0);
    assert_eq!(report["command"], "convert", "{report}");
    assert_eq!(report["status"], "succeeded", "{report}");
    let first = &report["details"]["emitted_files"][0];
    assert_eq!(
        first["file_name"],
        output
            .file_name()
            .and_then(|name| name.to_str())
            .expect("name"),
        "{report}"
    );
    fs::read(output).expect("converted output")
}

/// Assert a refusal that names `needle`, writes nothing, and reads the same in a dry run.
fn refused(input: &Path, output: &Path, extra: &[&str], (code, needle): (i32, &str)) {
    for dry_run in [false, true] {
        let mut args = extra.to_vec();
        if dry_run {
            args.push("--dry-run");
        }
        let report = convert(input, output, &args, code);
        let label = report["label"].as_str().expect("label");
        assert!(label.contains(needle), "dry_run={dry_run}: {label}");
        assert!(!output.exists(), "dry_run={dry_run}: output left behind");
    }
}

fn extracted(archive: &Path, out_dir: &Path) {
    command_stdout(
        &[
            "extract",
            text(archive),
            "--output",
            text(out_dir),
            "--no-ignore",
            "--no-nested-extract",
        ],
        0,
    );
}

/// 2048-byte sectors with an ISO9660 volume descriptor at sector 16.
fn cd_iso(sectors: usize) -> Vec<u8> {
    let mut iso = pseudo_random_bytes(sectors * 2048, 7);
    iso[16 * 2048..16 * 2048 + 7].copy_from_slice(b"\x01CD001\x01");
    iso
}

/// Wrap 2048-byte sectors in raw 2352-byte ones of `mode`.
fn raw_sectors(iso: &[u8], mode: u8) -> Vec<u8> {
    let mut raw = Vec::new();
    for data in iso.chunks_exact(2048) {
        raw.extend_from_slice(&SECTOR_SYNC);
        raw.extend_from_slice(&[0, 2, 0, mode]);
        if mode == 2 {
            raw.extend_from_slice(&[0, 0, 8, 0, 0, 0, 8, 0]);
        }
        raw.extend_from_slice(data);
        raw.resize(raw.len().next_multiple_of(2352), 0);
    }
    raw
}

fn write_cue(dir: &TempDir, name: &str, mode: &str, bin: &[u8]) -> PathBuf {
    fs::write(dir.child(format!("{name}.bin")).path(), bin).expect("bin");
    let cue = dir.child(format!("{name}.cue"));
    fs::write(
        cue.path(),
        format!("FILE \"{name}.bin\" BINARY\n  TRACK 01 {mode}\n    INDEX 01 00:00:00\n"),
    )
    .expect("cue");
    cue.path().to_path_buf()
}

/// One data track and one audio track in a single `.bin`.
fn write_two_track_cue(dir: &TempDir, name: &str) -> (PathBuf, Vec<u8>) {
    let mut bin = raw_sectors(&cd_iso(20), 1);
    bin.extend_from_slice(&[0x5A; 2352 * 8]);
    let cue = write_cue(dir, name, "MODE1/2352", &bin);
    let mut sheet = fs::read_to_string(&cue).expect("cue");
    sheet.push_str("  TRACK 02 AUDIO\n    INDEX 01 00:00:20\n");
    fs::write(&cue, sheet).expect("cue");
    (cue, bin)
}

/// A CSO v1 image that stores every block uncompressed.
fn cso(iso: &[u8]) -> Vec<u8> {
    let blocks = iso.len() / 2048;
    let data_start = 24 + (blocks + 1) * 4;
    let mut out = b"CISO".to_vec();
    out.extend_from_slice(&24_u32.to_le_bytes());
    out.extend_from_slice(&(iso.len() as u64).to_le_bytes());
    out.extend_from_slice(&2048_u32.to_le_bytes());
    out.extend_from_slice(&[1, 0, 0, 0]);
    for block in 0..=blocks {
        out.extend_from_slice(&((data_start + block * 2048) as u32 | 0x8000_0000).to_le_bytes());
    }
    out.extend_from_slice(iso);
    out
}

#[test]
fn a_cso_becomes_a_chd_and_comes_back_as_the_same_iso() {
    let temp = setup_temp_dir();
    let iso = cd_iso(24);
    let source = temp.child("game.cso");
    fs::write(source.path(), cso(&iso)).expect("cso");
    let chd = temp.child("game.chd");
    let bytes = converted(source.path(), chd.path());
    assert_eq!(&bytes[..8], b"MComprHD");

    // The CHD matches the one `compress` writes from the extracted ISO.
    fs::create_dir(temp.child("plain").path()).expect("dir");
    let plain = temp.child("plain/game.iso");
    assert_eq!(converted(source.path(), plain.path()), iso);
    let reference = temp.child("reference.chd");
    command_stdout(
        &[
            "compress",
            text(plain.path()),
            "--output",
            text(reference.path()),
        ],
        0,
    );
    assert_eq!(bytes, fs::read(reference.path()).expect("reference"));

    // A CD-format CHD holds a CUE and BIN; its only track is the ISO.
    assert_eq!(converted(chd.path(), temp.child("back.iso").path()), iso);
}

#[test]
fn one_track_discs_become_cso_and_zso_and_come_back() {
    let temp = setup_temp_dir();
    let iso = cd_iso(24);
    let plain = temp.child("game.iso");
    fs::write(plain.path(), &iso).expect("iso");
    let cue = write_cue(&temp, "disc", "MODE2/2352", &raw_sectors(&iso, 2));
    let chd = temp.child("game.chd");
    converted(plain.path(), chd.path());
    for (format, magic) in [("cso", b"CISO"), ("zso", b"ZISO")] {
        let output = temp.child(format!("from-iso.{format}"));
        let bytes = converted(plain.path(), output.path());
        assert_eq!(&bytes[..4], magic);
        // The raw sectors of a CUE or CHD are unwrapped first, so the image is the same.
        for source in [&*cue, chd.path()] {
            convert(
                source,
                temp.child(format!("plan.{format}")).path(),
                &["--dry-run"],
                0,
            );
            let name = stem_of(source);
            let from_track = temp.child(format!("from-{name}.{format}"));
            assert_eq!(converted(source, from_track.path()), bytes, "{name}");
        }
        let back = temp.child(format!("back-{format}.iso"));
        assert_eq!(converted(output.path(), back.path()), iso);

        // The user data alone would lose the audio track.
        let (two_tracks, _) = write_two_track_cue(&temp, &format!("two-{format}"));
        refused(
            &two_tracks,
            temp.child(format!("two.{format}")).path(),
            &[],
            (1, "this disc has 2 tracks"),
        );
    }
}

#[test]
fn a_disc_sheet_keeps_its_tracks_in_every_output() {
    let temp = setup_temp_dir();
    let (cue, bin) = write_two_track_cue(&temp, "disc");
    let chd = temp.child("disc.chd");
    converted(&cue, chd.path());

    // The tracks take the output's name and the sheet names them.
    let renamed = temp.child("out/New Name.cue");
    let sheet = converted(chd.path(), renamed.path());
    let sheet = String::from_utf8(sheet).expect("sheet");
    assert!(sheet.starts_with("FILE \"New Name.bin\" BINARY"), "{sheet}");
    assert_eq!(
        fs::read(temp.child("out/New Name.bin").path()).expect("bin"),
        bin
    );

    let split = temp.child("split/Game.cue");
    let report = convert(chd.path(), split.path(), &["--split-bin"], 0);
    let names: Vec<&str> = report["details"]["emitted_files"]
        .as_array()
        .expect("files")
        .iter()
        .map(|file| file["file_name"].as_str().expect("name"))
        .collect();
    assert_eq!(
        names,
        ["Game.cue", "Game (Track 1).bin", "Game (Track 2).bin"]
    );

    for input in [cue.as_path(), chd.path()] {
        for extension in ["zip", "7z"] {
            let archive = temp.child(format!("packed.{extension}"));
            convert(input, archive.path(), &["--force"], 0);
            let out_dir = temp.child(format!("unpacked-{extension}"));
            extracted(archive.path(), out_dir.path());
            assert_eq!(
                fs::read(out_dir.child("disc.bin").path()).expect("bin"),
                bin
            );
            assert!(out_dir.child("disc.cue").path().is_file());
            fs::remove_dir_all(out_dir.path()).expect("clean");
        }
    }
    refused(&cue, temp.child("disc.iso").path(), &[], (1, "2 tracks"));
    refused(
        &cue,
        temp.child("again.cue").path(),
        &[],
        (1, "already a .cue"),
    );
}

#[test]
fn an_existing_track_is_refused_and_a_failed_set_is_taken_back() {
    let temp = setup_temp_dir();
    let (cue, bin) = write_two_track_cue(&temp, "disc");
    let chd = temp.child("disc.chd");
    converted(&cue, chd.path());
    let occupied = temp.child("copy.bin");
    fs::write(occupied.path(), b"keep").expect("occupied");
    let report = convert(chd.path(), temp.child("copy.cue").path(), &[], 1);
    assert!(
        report["label"]
            .as_str()
            .expect("label")
            .contains("refusing to overwrite"),
        "{report}"
    );
    assert_eq!(fs::read(occupied.path()).expect("kept"), b"keep");
    assert!(!temp.child("copy.cue").path().exists());
    convert(chd.path(), temp.child("copy.cue").path(), &["--force"], 0);
    assert_eq!(fs::read(occupied.path()).expect("replaced"), bin);
}

#[test]
fn a_single_data_track_and_an_iso_convert_both_ways() {
    let temp = setup_temp_dir();
    let iso = cd_iso(20);
    for (name, mode_name, mode) in [("one", "MODE1/2352", 1), ("two", "MODE2/2352", 2)] {
        let cue = write_cue(&temp, name, mode_name, &raw_sectors(&iso, mode));
        let output = temp.child(format!("{name}.iso"));
        assert_eq!(converted(&cue, output.path()), iso, "{mode_name}");
    }
    let loose = temp.child("loose.iso");
    assert_eq!(converted(temp.child("one.bin").path(), loose.path()), iso);

    let cue = temp.child("sheet/plain.cue");
    let sheet = converted(loose.path(), cue.path());
    assert_eq!(
        String::from_utf8(sheet).expect("sheet"),
        "FILE \"plain.bin\" BINARY\n  TRACK 01 MODE1/2048\n    INDEX 01 00:00:00\n"
    );
    assert_eq!(
        fs::read(temp.child("sheet/plain.bin").path()).expect("bin"),
        iso
    );
    assert_eq!(converted(cue.path(), temp.child("round.iso").path()), iso);

    // A form 2 sector holds more than an .iso can store.
    let mut form2 = raw_sectors(&iso, 2);
    form2[3 * 2352 + 18] |= 0x20;
    let cue = write_cue(&temp, "stream", "MODE2/2352", &form2);
    let output = temp.child("stream.iso");
    let report = convert(&cue, output.path(), &[], 1);
    assert!(
        report["label"]
            .as_str()
            .expect("label")
            .contains("sector 3 is a mode 2 form 2"),
        "{report}"
    );
    assert!(!output.path().exists());
}

#[test]
fn a_gdi_becomes_a_chd_and_back() {
    let temp = setup_temp_dir();
    fs::write(temp.child("disc01.bin").path(), vec![0x11; 2352 * 4]).expect("track");
    fs::write(temp.child("disc02.bin").path(), vec![0x22; 2048 * 4]).expect("track");
    let gdi = temp.child("disc.gdi");
    fs::write(
        gdi.path(),
        "2\n1 0 4 2352 disc01.bin 0\n2 4 4 2048 disc02.bin 0\n",
    )
    .expect("gdi");
    let chd = temp.child("disc.chd");
    converted(gdi.path(), chd.path());
    let output = temp.child("out/game.gdi");
    let sheet = String::from_utf8(converted(chd.path(), output.path())).expect("sheet");
    assert!(sheet.contains("game (Track 1).bin"), "{sheet}");
    assert_eq!(
        fs::read(temp.child("out/game (Track 2).bin").path()).expect("track"),
        vec![0x22; 2048 * 4]
    );
    refused(
        gdi.path(),
        temp.child("disc.iso").path(),
        &[],
        (1, "GD-ROM"),
    );
    refused(
        gdi.path(),
        temp.child("other.cue").path(),
        &[],
        (1, "cannot be converted to .cue"),
    );
}

#[test]
fn every_gamecube_container_becomes_rvz_and_iso() {
    let temp = setup_temp_dir();
    let iso = build_test_gamecube_iso(0x20_0000);
    let plain = temp.child("disc.iso");
    fs::write(plain.path(), &iso).expect("iso");
    write_wbfs_fixture_from_iso(plain.path(), temp.child("from-wbfs.wbfs").path());
    write_ciso_fixture_from_iso(plain.path(), temp.child("from-ciso.ciso").path());
    write_wia_fixture_from_iso(plain.path(), temp.child("from-wia.wia").path());
    for name in [
        "disc.iso",
        "from-wbfs.wbfs",
        "from-ciso.ciso",
        "from-wia.wia",
    ] {
        let rvz = temp.child(format!("{name}.rvz"));
        converted(temp.child(name).path(), rvz.path());
        let back = converted(rvz.path(), temp.child(format!("{name}.back.iso")).path());
        assert!(back.starts_with(&iso), "{name}");
    }
    let gcm = temp.child("disc.gcm");
    assert_eq!(converted(plain.path(), gcm.path()), iso);
    assert_eq!(converted(gcm.path(), temp.child("again.iso").path()), iso);
    let zip = temp.child("wbfs.zip");
    converted(temp.child("from-wbfs.wbfs").path(), zip.path());
    let out_dir = temp.child("wbfs-zip");
    extracted(zip.path(), out_dir.path());
    assert!(out_dir.child("from-wbfs.iso").path().is_file());
}

#[test]
fn an_xbox_image_is_rebuilt_both_ways_and_refused_as_chd() {
    let temp = setup_temp_dir();
    let xiso = temp.child("game.xiso");
    write_xiso_fixture_from_directory(temp.child("tree").path(), xiso.path());
    let iso = temp.child("game.iso");
    converted(xiso.path(), iso.path());
    let rebuilt = temp.child("again.xiso.iso");
    let report = convert(iso.path(), rebuilt.path(), &[], 0);
    assert_eq!(report["format"], "xiso", "{report}");
    assert_eq!(
        fs::read(rebuilt.path()).expect("rebuilt"),
        fs::read(iso.path()).expect("iso")
    );
    refused(
        iso.path(),
        temp.child("game.chd").path(),
        &[],
        (1, "Xbox XISO"),
    );
    refused(
        iso.path(),
        temp.child("game.cso").path(),
        &[],
        (1, "no useful cso form"),
    );
    fs::write(temp.child("cd.iso").path(), cd_iso(20)).expect("iso");
    refused(
        temp.child("cd.iso").path(),
        temp.child("cd.xiso").path(),
        &[],
        (1, "it can be written as .chd, .cso, .zso, .cue, .zip, .7z"),
    );
}

#[test]
fn a_cia_becomes_a_cartridge_image_or_keeps_its_type() {
    let temp = setup_temp_dir();
    let source = temp.child("game.cia");
    let cia = game().bytes();
    fs::write(source.path(), &cia).expect("cia");
    let cci = converted(source.path(), temp.child("game.cci").path());
    command_stdout(
        &[
            "extract",
            text(source.path()),
            "--output",
            text(temp.child("ref").path()),
        ],
        0,
    );
    assert_eq!(
        cci,
        fs::read(temp.child("ref/game.cci").path()).expect("reference")
    );
    assert_eq!(converted(source.path(), temp.child("game.3ds").path()), cci);

    // The output name decides whether a compressed CIA stays one.
    for (name, back, expected) in [
        ("game.zcci", "a.cci", &cci),
        ("game.zcia", "b.cia", &cia),
        ("game.z3ds", "c.cia", &cia),
        ("game.z3ds", "d.cci", &cci),
    ] {
        let packed = temp.child(name);
        convert(source.path(), packed.path(), &["--force"], 0);
        assert_eq!(
            &converted(packed.path(), temp.child(back).path()),
            expected,
            "{name}"
        );
    }
    refused(
        source.path(),
        temp.child("game.zcxi").path(),
        &[],
        (1, ".cia image"),
    );
    refused(
        temp.child("game.cci").path(),
        temp.child("x.cia").path(),
        &[],
        (1, ".zcci"),
    );

    let mut encrypted = game();
    encrypted.contents[0].flags = 1;
    let locked = temp.child("locked.cia");
    fs::write(locked.path(), encrypted.bytes()).expect("cia");
    refused(
        locked.path(),
        temp.child("locked.cci").path(),
        &[],
        (1, "encrypted"),
    );
    refused(
        locked.path(),
        temp.child("locked.zcci").path(),
        &[],
        (1, "encrypted"),
    );
}

#[test]
fn a_damaged_cia_converts_with_a_warning() {
    let temp = setup_temp_dir();
    let (mut bytes, content_offset) = game().build();
    bytes[content_offset + 0x6000 + 0x300] ^= 1;
    let source = temp.child("game.cia");
    fs::write(source.path(), &bytes).expect("cia");
    for name in ["game.cci", "game.zcci"] {
        let report = convert(source.path(), temp.child(name).path(), &[], 0);
        let warnings = report["details"]["warnings"].as_array().expect("warnings");
        assert_eq!(warnings.len(), 1, "{name}: {report}");
        assert!(
            warnings[0]
                .as_str()
                .expect("warning")
                .starts_with("content 1 does not match"),
            "{name}: {report}"
        );
    }
}

#[test]
fn an_n64_rom_takes_the_byte_order_its_extension_names() {
    let temp = setup_temp_dir();
    let mut z64 = pseudo_random_bytes(4096, 3);
    z64[..4].copy_from_slice(&[0x80, 0x37, 0x12, 0x40]);
    let source = temp.child("game.z64");
    fs::write(source.path(), &z64).expect("rom");
    let v64 = converted(source.path(), temp.child("game.v64").path());
    assert_eq!(&v64[..4], &[0x37, 0x80, 0x40, 0x12]);
    let n64 = converted(temp.child("game.v64").path(), temp.child("game.n64").path());
    assert_eq!(&n64[..4], &[0x40, 0x12, 0x37, 0x80]);
    assert_eq!(
        converted(temp.child("game.n64").path(), temp.child("back.z64").path()),
        z64
    );

    // A dump named for the wrong order is fixed rather than called the same format.
    let misnamed = temp.child("misnamed.z64");
    fs::write(misnamed.path(), &v64).expect("rom");
    assert_eq!(
        converted(misnamed.path(), temp.child("fixed.z64").path()),
        z64
    );
    refused(
        source.path(),
        temp.child("same.z64").path(),
        &[],
        (1, "already a .z64"),
    );
}

#[test]
fn an_archive_converted_to_an_archive_keeps_every_member() {
    let temp = setup_temp_dir();
    let rom = pseudo_random_bytes(5000, 1);
    fs::write(temp.child("game.sfc").path(), &rom).expect("rom");
    fs::write(temp.child("readme.txt").path(), b"hello").expect("text");
    command_stdout(
        &[
            "compress",
            text(temp.child("game.sfc").path()),
            "-o",
            text(temp.child("inner.zip").path()),
        ],
        0,
    );
    let source = temp.child("set.tar.gz");
    write_tar_gz_fixture(
        &[
            (temp.child("game.sfc").path(), "roms/game.sfc"),
            (temp.child("inner.zip").path(), "roms/inner.zip"),
            (temp.child("readme.txt").path(), "readme.txt"),
        ],
        source.path(),
    );
    for name in ["set.7z", "set.zip"] {
        let output = temp.child(name);
        converted(source.path(), output.path());
        let out_dir = temp.child(format!("{name}-out"));
        extracted(output.path(), out_dir.path());
        assert_eq!(
            fs::read(out_dir.child("roms/game.sfc").path()).expect("rom"),
            rom
        );
        assert!(out_dir.child("roms/inner.zip").path().is_file());
        assert_eq!(
            fs::read(out_dir.child("readme.txt").path()).expect("text"),
            b"hello"
        );
    }
    // One member of an archive, on its own.
    let single = temp.child("one.sfc");
    let selected = convert(
        source.path(),
        single.path(),
        &["--select", "roms/game.sfc"],
        0,
    );
    assert_eq!(selected["status"], "succeeded", "{selected}");
    assert_eq!(fs::read(single.path()).expect("rom"), rom);
    let ambiguous = convert(source.path(), temp.child("two.sfc").path(), &[], 1);
    assert_eq!(
        ambiguous["error_code"], "extract.ambiguous_entries",
        "{ambiguous}"
    );
    refused(
        source.path(),
        temp.child("none.zip").path(),
        &["--select", "missing.sfc"],
        (1, "missing.sfc"),
    );
    refused(
        temp.child("game.sfc").path(),
        temp.child("game.zip").path(),
        &["--select", "game.sfc"],
        (1, "is not one"),
    );
}

#[test]
fn a_disc_inside_an_archive_converts_in_one_step() {
    let temp = setup_temp_dir();
    let (cue, _) = write_two_track_cue(&temp, "disc");
    let zip = temp.child("disc.zip");
    converted(&cue, zip.path());
    let direct = temp.child("direct.chd");
    let nested = temp.child("nested.chd");
    converted(&cue, direct.path());
    converted(zip.path(), nested.path());
    assert_eq!(
        fs::read(direct.path()).expect("direct"),
        fs::read(nested.path()).expect("nested")
    );
}

#[test]
fn a_multi_disc_pbp_needs_one_disc_selected() {
    let temp = setup_temp_dir();
    let source = temp.child("game.pbp");
    fs::write(
        source.path(),
        build_test_pbp_fixture(vec![
            ("SLUS00001", build_test_pbp_iso(72, 1)),
            ("SLUS00002", build_test_pbp_iso(72, 2)),
        ]),
    )
    .expect("pbp");
    let output = temp.child("game.chd");
    let report = convert(source.path(), output.path(), &[], 1);
    assert_eq!(
        report["error_code"], "extract.ambiguous_entries",
        "{report}"
    );
    let report = convert(source.path(), output.path(), &["--select", "*disc02*"], 0);
    assert_eq!(report["status"], "succeeded", "{report}");
}

#[test]
fn conversions_that_make_no_sense_say_what_is_possible() {
    let temp = setup_temp_dir();
    let rom = temp.child("game.sfc");
    fs::write(rom.path(), pseudo_random_bytes(32 * 1024, 9)).expect("rom");
    let patch = temp.child("hack.ips");
    fs::write(patch.path(), b"PATCHEOF").expect("patch");
    for (code, input, output, extra, needle) in [
        (
            1,
            &rom,
            "game.iso",
            &[][..],
            "it can be written as .zip, .7z",
        ),
        (1, &rom, "game.chd", &[], "--format chd-raw"),
        (1, &rom, "game.rvz", &[], "not a GameCube or Wii disc"),
        (1, &rom, "game.z3ds", &[], "not a 3DS image"),
        (1, &rom, "game.wbfs", &[], "not a Wii disc image"),
        (1, &rom, "game.cso", &[], "no useful cso form"),
        (1, &rom, "game.zso", &[], "no useful zso form"),
        (2, &rom, "game.rar", &[], "can read rar but not write it"),
        (1, &rom, "copy.sfc", &[], "already a .sfc"),
        (2, &rom, "game", &[], "no file extension"),
        (2, &rom, "game.iso", &["--level", "max"], "not compressed"),
        (
            2,
            &rom,
            "game.zip",
            &["--format", " "],
            "--format cannot be empty",
        ),
        (
            2,
            &rom,
            "game.chd",
            &["--split-bin"],
            "--split-bin applies to",
        ),
        (1, &patch, "hack.bps", &[], "pass that ROM with --original"),
    ] {
        refused(
            input.path(),
            temp.child(output).path(),
            extra,
            (code, needle),
        );
    }
    let raw = temp.child("raw.chd");
    convert(rom.path(), raw.path(), &["--format", "chd-raw"], 0);
    assert!(raw.path().is_file());

    let report = convert(rom.path(), rom.path(), &["--force"], 1);
    assert!(
        report["label"]
            .as_str()
            .expect("label")
            .contains("both the input and the output"),
        "{report}"
    );
}

#[test]
fn a_dry_run_lists_the_files_and_writes_none() {
    let temp = setup_temp_dir();
    let iso = temp.child("disc.iso");
    fs::write(iso.path(), cd_iso(20)).expect("iso");
    let cue = temp.child("out/disc.cue");
    let report = convert(iso.path(), cue.path(), &["--dry-run"], 0);
    let writes = report["details"]["writes"].as_array().expect("writes");
    assert_eq!(writes.len(), 2, "{report}");
    assert!(!temp.child("out").path().exists());

    let zip = temp.child("disc.zip");
    converted(iso.path(), zip.path());
    let report = convert(zip.path(), temp.child("disc.chd").path(), &["--dry-run"], 0);
    let notes = report["details"]["notes"].to_string();
    assert!(
        notes.contains("checked only when the conversion runs"),
        "{report}"
    );
    let report = convert(iso.path(), zip.path(), &["--dry-run"], 1);
    assert!(
        report["label"]
            .as_str()
            .expect("label")
            .contains("refusing to overwrite"),
        "{report}"
    );
}

#[test]
fn format_wins_over_the_extension_with_a_warning() {
    let temp = setup_temp_dir();
    let iso = temp.child("disc.iso");
    fs::write(iso.path(), cd_iso(20)).expect("iso");
    let chd = temp.child("disc.bin");
    let report = convert(iso.path(), chd.path(), &["--format", "chd"], 0);
    assert!(
        report["details"]["warnings"][0]
            .as_str()
            .expect("warning")
            .contains(".bin")
    );
    let back = temp.child("back.img");
    let report = convert(chd.path(), back.path(), &["--format", "iso"], 0);
    assert!(
        report["details"]["warnings"][0]
            .as_str()
            .expect("warning")
            .contains(".img")
    );
    assert_eq!(
        fs::read(back.path()).expect("back"),
        fs::read(iso.path()).expect("iso")
    );
}

#[test]
fn convert_reads_stdin_and_writes_stdout() {
    let temp = setup_temp_dir();
    let iso = cd_iso(20);
    let output = Command::cargo_bin("rom-weaver")
        .expect("binary")
        .args([
            "convert",
            "-",
            "--stdin-name",
            "disc.iso",
            "-f",
            "chd",
            "-o",
            "-",
        ])
        .write_stdin(iso.clone())
        .assert()
        .code(0)
        .get_output()
        .stdout
        .clone();
    assert_eq!(&output[..8], b"MComprHD");
    fs::write(temp.child("disc.chd").path(), output).expect("chd");
    assert_eq!(
        converted(temp.child("disc.chd").path(), temp.child("disc.iso").path()),
        iso
    );
    Command::cargo_bin("rom-weaver")
        .expect("binary")
        .args(["convert", "-", "-o", "-"])
        .write_stdin(iso)
        .assert()
        .code(2);
}

/// A ROM, a changed copy, and an IPS patch between them.
fn patched_rom(temp: &TempDir) -> (PathBuf, Vec<u8>, PathBuf) {
    let original = pseudo_random_bytes(32 * 1024, 21);
    let mut modified = original.clone();
    modified[0x100..0x108].copy_from_slice(b"converts");
    modified.extend_from_slice(b"appended tail");
    let rom = temp.child("game.sfc").path().to_path_buf();
    let changed = temp.child("changed.sfc");
    let patch = temp.child("hack.ips").path().to_path_buf();
    fs::write(&rom, original).expect("rom");
    fs::write(changed.path(), &modified).expect("changed");
    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            text(&rom),
            "--modified",
            text(changed.path()),
            "--output",
            text(&patch),
        ],
        0,
    );
    (rom, modified, patch)
}

#[test]
fn a_patch_converts_with_its_original_rom() {
    let temp = setup_temp_dir();
    let (rom, modified, patch) = patched_rom(&temp);
    for format in ["bps", "ups", "xdelta", "ppf"] {
        let output = temp.child(format!("hack.{format}"));
        let report = convert(&patch, output.path(), &["--original", text(&rom)], 0);
        assert_eq!(report["command"], "convert", "{report}");
        assert!(
            report["label"]
                .as_str()
                .expect("label")
                .starts_with("converted `"),
            "{report}"
        );
        let applied = temp.child(format!("applied-{format}.sfc"));
        command_stdout(
            &[
                "patch",
                "apply",
                "--input",
                text(&rom),
                "--patch",
                text(output.path()),
                "--output",
                text(applied.path()),
                "--no-compress",
            ],
            0,
        );
        assert_eq!(
            fs::read(applied.path()).expect("applied"),
            modified,
            "{format}"
        );
    }
}

#[test]
fn a_patch_converts_the_same_way_as_patch_create() {
    let temp = setup_temp_dir();
    let (rom, _, patch) = patched_rom(&temp);
    let created = temp.child("created.bps");
    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            text(&rom),
            "--patch",
            text(&patch),
            "--output",
            text(created.path()),
        ],
        0,
    );
    let created = fs::read(created.path()).expect("created");

    let pack = temp.child("pack.zip");
    let other = temp.child("other.ips");
    fs::write(other.path(), b"PATCHEOF").expect("other");
    command_stdout(
        &[
            "compress",
            text(&patch),
            text(other.path()),
            "--output",
            text(pack.path()),
        ],
        0,
    );
    let from_pack = temp.child("from-pack.bps");
    let report = convert(
        pack.path(),
        from_pack.path(),
        &["--original", text(&rom)],
        1,
    );
    assert!(
        report["label"]
            .as_str()
            .expect("label")
            .contains("--select"),
        "{report}"
    );
    convert(
        pack.path(),
        from_pack.path(),
        &["--original", text(&rom), "--select", "hack.ips"],
        0,
    );
    assert_eq!(fs::read(from_pack.path()).expect("from pack"), created);

    // IPS magic alone does not mark an unnamed file as a patch, but --original does.
    let from_stdin = Command::cargo_bin("rom-weaver")
        .expect("binary")
        .args(["convert", "-", "--original", text(&rom)])
        .args(["--format", "bps", "--output", "-"])
        .write_stdin(fs::read(&patch).expect("patch"))
        .assert()
        .code(0)
        .get_output()
        .stdout
        .clone();
    assert_eq!(from_stdin, created);
}

#[test]
fn a_patch_conversion_refuses_what_does_not_fit_a_patch() {
    let temp = setup_temp_dir();
    let (rom, _, patch) = patched_rom(&temp);
    let missing = temp.child("missing.sfc");
    let original = ["--original", text(&rom)];
    for (code, input, output, extra, needle) in [
        (1, &patch, "copy.ips", &[][..], "already a .ips"),
        (2, &patch, "hack.chd", &[], "not a supported patch format"),
        (
            2,
            &patch,
            "hack.bps",
            &["--level", "max"],
            "do not apply to a patch",
        ),
        (
            2,
            &patch,
            "hack.bps",
            &["--split-bin"],
            "do not apply to a patch",
        ),
        (
            1,
            &patch,
            "hack.bps",
            &["--select", "a"],
            "inside an archive",
        ),
        (1, &rom, "hack.bps", &[], "is not a patch"),
    ] {
        let args = [&original[..], extra].concat();
        refused(input, temp.child(output).path(), &args, (code, needle));
    }
    refused(
        &patch,
        temp.child("hack.bps").path(),
        &["--original", text(missing.path())],
        (1, "does not exist"),
    );

    // Neither input can be replaced, even with --force.
    for input in [&patch, &rom] {
        let before = fs::read(input).expect("input");
        let args = ["--original", text(&rom), "--format", "bps", "--force"];
        let report = convert(&patch, input, &args, 1);
        assert!(
            report["label"]
                .as_str()
                .expect("label")
                .contains("both an input and the output"),
            "{report}"
        );
        assert_eq!(fs::read(input).expect("input"), before);
    }

    // The same refusals apply to an archived patch and to a compressed original.
    let pack = temp.child("pack.zip");
    let zipped_rom = temp.child("game.zip");
    for (packed, archive) in [(&patch, &pack), (&rom, &zipped_rom)] {
        let args = ["compress", text(packed), "--output", text(archive.path())];
        command_stdout(&args, 0);
    }
    let packed_patch = pack.path().to_path_buf();
    // A `.dcp` is a ZIP-shaped patch, so it is checked as a patch and not as an archive.
    let dcp = temp.child("hack.dcp").path().to_path_buf();
    fs::copy(pack.path(), &dcp).expect("dcp");
    for (code, input, output, extra, needle) in [
        (
            1,
            &packed_patch,
            "hack.bps",
            &["--original", text(&rom), "--select", "nope.ips"][..],
            "nope.ips",
        ),
        (
            1,
            &packed_patch,
            "hack.bps",
            &["--original", text(zipped_rom.path())],
            "compressed or an archive",
        ),
        (
            2,
            &patch,
            "hack.bps",
            &["--original", text(&rom), "--format", "foo"],
            "not registered",
        ),
        (2, &patch, "hack.bsp", &["--original", text(&rom)], "BSP"),
        (
            2,
            &patch,
            "hack.bps",
            &["--original", text(&rom), "--format", "hdiffpatch"],
            "disabled",
        ),
        (
            1,
            &dcp,
            "hack.bps",
            &["--original", text(&rom)],
            "DCP patch",
        ),
    ] {
        refused(input, temp.child(output).path(), extra, (code, needle));
    }

    // A failed run leaves no new folder, and a dry run makes none.
    let nested = temp.child("new/hack.bps");
    let truncated = temp.child("truncated.ips");
    fs::write(truncated.path(), b"PATCH\0\0").expect("truncated");
    convert(truncated.path(), nested.path(), &original, 1);
    assert!(!temp.child("new").path().exists());
    let report = convert(
        &patch,
        nested.path(),
        &["--original", text(&rom), "--dry-run"],
        0,
    );
    assert_eq!(
        report["details"]["writes"].as_array().map(Vec::len),
        Some(1),
        "{report}"
    );
    assert!(!temp.child("new").path().exists());
}

#[test]
fn a_sheet_output_named_like_its_track_is_refused_before_anything_is_written() {
    let temp = setup_temp_dir();
    let iso = temp.child("disc.iso");
    fs::write(iso.path(), cd_iso(20)).expect("iso");
    let needle = "would hold both the disc sheet and a track";
    for name in ["game.bin", "GAME.BIN"] {
        refused(
            iso.path(),
            temp.child(name).path(),
            &["--format", "cue"],
            (1, needle),
        );
    }

    // `--force` replaces an older output, never one half of the set with the other.
    let occupied = temp.child("occupied.bin");
    fs::write(occupied.path(), b"keep").expect("occupied");
    for extra in [
        vec!["--format", "cue", "--force"],
        vec!["--format", "cue", "--force", "--dry-run"],
    ] {
        let report = convert(iso.path(), occupied.path(), &extra, 1);
        assert!(
            report["label"].as_str().expect("label").contains(needle),
            "{report}"
        );
        assert_eq!(fs::read(occupied.path()).expect("kept"), b"keep");
    }

    // A container lists its one track, so both runs refuse it there too.
    let (cue, _) = write_two_track_cue(&temp, "source");
    let chd = temp.child("source.chd");
    converted(&cue, chd.path());
    let zip = temp.child("source.zip");
    converted(iso.path(), zip.path());
    for input in [chd.path(), zip.path()] {
        refused(
            input,
            temp.child("out/game.bin").path(),
            &["--format", "cue"],
            (1, needle),
        );
    }
    assert!(!temp.child("out").path().exists());
}

/// Assert that both runs refuse to replace `track` and leave its bytes alone.
fn keeps_track(input: &Path, output: &Path, extra: &[&str], track: &Path) {
    let before = fs::read(track).expect("track");
    for dry_run in [false, true] {
        let mut args = extra.to_vec();
        args.push("--force");
        if dry_run {
            args.push("--dry-run");
        }
        let report = convert(input, output, &args, 1);
        let label = report["label"].as_str().expect("label");
        assert!(
            label.contains("both a source track and an output"),
            "dry_run={dry_run} {}: {label}",
            output.display()
        );
        assert_eq!(fs::read(track).expect("track"), before, "{label}");
    }
}

#[test]
fn force_never_replaces_a_track_the_source_sheet_names() {
    let temp = setup_temp_dir();
    let cue = write_cue(&temp, "game", "MODE1/2048", &cd_iso(20));
    let track = temp.child("game.bin");
    // A second hard link makes the staged output write into the file itself.
    fs::hard_link(track.path(), temp.child("linked").path()).expect("link");
    for format in ["iso", "cso", "zip"] {
        keeps_track(&cue, track.path(), &["--format", format], track.path());
    }

    // The sheet beside the input names the tracks a sheet conversion copies.
    fs::write(temp.child("disc.data").path(), cd_iso(20)).expect("data");
    let gdi = temp.child("game.gdi");
    fs::write(gdi.path(), "1\n1 0 4 2048 disc.data 0\n").expect("gdi");
    keeps_track(
        &cue,
        temp.child("disc.data").path(),
        &["--format", "gdi"],
        temp.child("disc.data").path(),
    );

    // `compress` stores only the sheet in these, and still keeps the track.
    command_stdout(
        &[
            "compress",
            "--input",
            text(&cue),
            "--output",
            text(track.path()),
            "--format",
            "zip",
            "--force",
            "--json",
        ],
        1,
    );
    assert_eq!(fs::read(track.path()).expect("track"), cd_iso(20));
}

#[test]
fn a_selected_disc_sheet_brings_the_files_it_names() {
    let temp = setup_temp_dir();
    let iso = cd_iso(20);
    let sheet = b"FILE \"Game [b1].bin\" BINARY\n  TRACK 01 MODE1/2048\n    INDEX 01 00:00:00\n";
    let zip = temp.child("collection.zip");
    write_zip(
        zip.path(),
        &[
            ("disc/Game.cue", sheet.as_slice()),
            ("disc/Game [b1].bin", &iso),
            ("other.sfc", b"other"),
        ],
    );
    let select = ["--select", "disc/Game.cue"];
    let plan = convert(
        zip.path(),
        temp.child("plan.chd").path(),
        &["--select", "disc/Game.cue", "--dry-run"],
        0,
    );
    assert!(
        plan["details"]["notes"]
            .to_string()
            .contains("also selected"),
        "{plan}"
    );
    for name in ["out.iso", "out.chd", "out.zip"] {
        let report = convert(zip.path(), temp.child(name).path(), &select, 0);
        assert!(
            report["label"]
                .as_str()
                .expect("label")
                .contains("also selected"),
            "{report}"
        );
    }
    assert_eq!(fs::read(temp.child("out.iso").path()).expect("iso"), iso);

    let broken = temp.child("broken.zip");
    write_zip(broken.path(), &[("Game.cue", sheet.as_slice())]);
    refused(
        broken.path(),
        temp.child("broken.chd").path(),
        &["--select", "Game.cue"],
        (1, "is missing from"),
    );
}

#[test]
fn a_selection_is_not_applied_again_inside_the_selected_file() {
    let temp = setup_temp_dir();
    let (cue, _) = write_two_track_cue(&temp, "disc");
    let chd = temp.child("Game.chd");
    converted(&cue, chd.path());
    let zip = temp.child("games.zip");
    let bytes = fs::read(chd.path()).expect("chd");
    write_zip(zip.path(), &[("Game.chd", &bytes), ("Other.chd", &bytes)]);
    let output = temp.child("out/Game.cue");
    for extra in [
        vec!["--select", "Game.chd", "--dry-run"],
        vec!["--select", "Game.chd"],
    ] {
        convert(zip.path(), output.path(), &extra, 0);
    }
    assert!(output.path().is_file());
}

#[test]
fn a_sheet_from_an_archive_cannot_read_files_outside_it() {
    let temp = setup_temp_dir();
    let secret = temp.child("secret");
    fs::write(secret.path(), cd_iso(20)).expect("secret");
    let zip = temp.child("evil.zip");
    let write_sheet = |reference: &str| {
        let sheet =
            format!("FILE \"{reference}\" BINARY\n  TRACK 01 MODE1/2048\n    INDEX 01 00:00:00\n");
        write_zip(zip.path(), &[("evil.cue", sheet.as_bytes())]);
    };
    for reference in [
        text(secret.path()),
        "../secret",
        "C:secret",
        r"\Users\u\x.bin",
        "/Users/u/x.bin",
        r"C:\x.bin",
        "c:/x.bin",
        r"..\x.bin",
        "sub/../../x.bin",
        r"\\server\share\x.bin",
    ] {
        write_sheet(reference);
        for name in ["out.iso", "out.chd"] {
            let output = temp.child(name);
            let report = convert(zip.path(), output.path(), &[], 1);
            assert!(
                report["label"]
                    .as_str()
                    .expect("label")
                    .contains("outside the sheet's folder"),
                "{report}"
            );
            assert!(!output.path().exists());
        }
    }
    // Names inside the folder are looked up in the archive instead.
    for reference in [
        "x.bin",
        "sub/track 01.bin",
        r"sub\track 01.bin",
        "./x.bin",
        "..x.bin",
        "Game: Subtitle.bin",
    ] {
        write_sheet(reference);
        let report = convert(zip.path(), temp.child("out.chd").path(), &[], 1);
        let label = report["label"].as_str().expect("label");
        assert!(!label.contains("outside the sheet's folder"), "{label}");
    }
}

#[test]
fn an_all_ignored_inner_archive_does_not_suggest_select() {
    let temp = setup_temp_dir();
    let inner = temp.child("pack.zip");
    write_zip(inner.path(), &[("notes.txt", b"notes")]);
    let pack = fs::read(inner.path()).expect("inner zip");
    let zip = temp.child("outer.zip");
    write_zip(zip.path(), &[("pack.zip", &pack)]);

    let report = convert(zip.path(), temp.child("out.chd").path(), &[], 1);

    let label = report["label"].as_str().expect("label");
    assert!(
        label.contains(
            "rerun with --no-ignore or extract `pack.zip` first, then pass the file you want"
        ),
        "{label}"
    );
    assert!(!label.contains("--select"), "{label}");
}

#[test]
fn a_z3ds_subtype_works_as_the_format_name() {
    let temp = setup_temp_dir();
    let source = temp.child("game.cia");
    fs::write(source.path(), game().bytes()).expect("cia");
    let cci = converted(source.path(), temp.child("game.cci").path());
    let packed = temp.child("packed.z3ds");
    convert(source.path(), packed.path(), &["--format", "zcci"], 0);
    assert_eq!(converted(packed.path(), temp.child("back.cci").path()), cci);
    refused(
        source.path(),
        temp.child("wrong.z3ds").path(),
        &["--format", "zcxi"],
        (1, ".cia image"),
    );
    command_stdout(
        &[
            "convert",
            text(source.path()),
            "-o",
            "-",
            "--format",
            "zcci",
        ],
        0,
    );
}

#[test]
fn select_is_refused_when_the_input_could_be_decoded_directly() {
    let temp = setup_temp_dir();
    let plain = temp.child("disc.iso");
    fs::write(plain.path(), build_test_gamecube_iso(0x20_0000)).expect("iso");
    refused(
        plain.path(),
        temp.child("disc.rvz").path(),
        &["--select", "foo"],
        (1, "picks a file inside an archive"),
    );
}

#[test]
fn a_select_skips_an_ignored_disc_sheet_unless_no_ignore_is_set() {
    let temp = setup_temp_dir();
    let iso = cd_iso(20);
    let sheet = b"FILE \"Game.bin\" BINARY\n  TRACK 01 MODE1/2048\n    INDEX 01 00:00:00\n";
    let zip = temp.child("mac.zip");
    write_zip(
        zip.path(),
        &[
            ("disc/Game.cue", sheet.as_slice()),
            ("disc/Game.bin", &iso),
            ("disc/._Game.cue", b"\x00\x05\x16\x07\xff\xfe"),
        ],
    );
    let out = temp.child("out.chd");
    convert(zip.path(), out.path(), &["--select", "disc"], 0);
    // --no-ignore reads an ignored sheet too, so its track is selected with it.
    let zip = temp.child("hidden.zip");
    write_zip(
        zip.path(),
        &[
            ("disc/._Game.cue", sheet.as_slice()),
            ("disc/Game.bin", &iso),
        ],
    );
    convert(
        zip.path(),
        temp.child("hidden.chd").path(),
        &["--select", "disc/._Game.cue", "--no-ignore"],
        0,
    );
}

#[test]
fn force_patch_creation_never_replaces_a_track_the_original_sheet_names() {
    let temp = setup_temp_dir();
    let cue = write_cue(&temp, "game", "MODE1/2048", &cd_iso(20));
    let hack = write_cue(&temp, "hack", "MODE1/2352", &cd_iso(20));
    let track = temp.child("game.bin");
    let create = |dry_run: bool| {
        let mut args = vec![
            "patch",
            "create",
            "--original",
            text(&cue),
            "--modified",
            text(&hack),
            "--format",
            "ips",
            "--output",
            text(track.path()),
            "--force",
            "--json",
        ];
        if dry_run {
            args.push("--dry-run");
        }
        parse_single_json_line(&command_stdout(&args, 1))
    };
    for dry_run in [false, true] {
        let label = create(dry_run)["label"].to_string();
        assert!(
            label.contains("both a source track and an output"),
            "dry_run={dry_run}: {label}"
        );
        assert_eq!(fs::read(track.path()).expect("track"), cd_iso(20));
    }

    let patch = temp.child("cue.ips");
    command_stdout(
        &[
            "patch",
            "create",
            "--original",
            text(&cue),
            "--modified",
            text(&hack),
            "--output",
            text(patch.path()),
        ],
        0,
    );
    keeps_track(
        patch.path(),
        track.path(),
        &["--original", text(&cue), "--format", "bps"],
        track.path(),
    );
}

#[test]
fn a_broken_neighbor_sheet_neither_drops_protection_nor_fails_the_run() {
    let temp = setup_temp_dir();
    let cue = write_cue(&temp, "game", "MODE1/2048", &cd_iso(20));
    let track = temp.child("game.bin");
    fs::write(temp.child("game.gdi").path(), "x").expect("gdi");
    keeps_track(&cue, track.path(), &["--format", "zip"], track.path());
    command_stdout(
        &[
            "compress",
            "--input",
            text(&cue),
            "--output",
            text(track.path()),
            "--format",
            "zip",
            "--force",
        ],
        1,
    );
    assert_eq!(fs::read(track.path()).expect("track"), cd_iso(20));

    fs::write(temp.child("disc.data").path(), cd_iso(20)).expect("data");
    let gdi = temp.child("disc.gdi");
    fs::write(gdi.path(), "1\n1 0 4 2048 disc.data 0\n").expect("gdi");
    fs::write(temp.child("disc.cue").path(), b"\xff\xfe").expect("cue");
    let chd = temp.child("disc.chd");
    fs::write(chd.path(), "old").expect("old");
    command_stdout(
        &[
            "compress",
            "--input",
            text(gdi.path()),
            "--output",
            text(chd.path()),
            "--force",
        ],
        0,
    );
    convert(gdi.path(), chd.path(), &["--force"], 0);
}

#[test]
fn an_ambiguous_inner_archive_does_not_suggest_select() {
    let temp = setup_temp_dir();
    let iso = cd_iso(20);
    let pack = temp.child("pack.zip");
    write_zip(pack.path(), &[("a.iso", &iso), ("b.iso", &iso)]);
    let outer = temp.child("outer.zip");
    write_zip(
        outer.path(),
        &[("pack.zip", &fs::read(pack.path()).expect("pack"))],
    );
    let label =
        |input: &Path| convert(input, temp.child("out.chd").path(), &[], 1)["label"].to_string();
    let inner = label(outer.path());
    assert!(inner.contains("Extract `pack.zip` first"), "{inner}");
    assert!(!inner.contains("--select"), "{inner}");
    let top = label(pack.path());
    assert!(top.contains("Pass --select"), "{top}");
}

#[test]
fn converting_an_archived_gd_cue_adds_the_opening_marker_once() {
    let temp = setup_temp_dir();
    let sheet = "FILE \"disc.bin\" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n\
                 REM HIGH-DENSITY AREA\n  TRACK 02 MODE1/2352\n    INDEX 01 00:00:08\n";
    let header = "REM SINGLE-DENSITY AREA\n";
    let marked = format!("{header}{sheet}");
    let offset = format!("REM note\n{marked}");
    let spaced = format!("REM \t single-density area 1\n{sheet}");
    for (name, input, start) in [
        ("legacy", sheet.to_owned(), header),
        ("marked", marked.clone(), header),
        ("offset", offset, "REM note\nREM SINGLE-DENSITY AREA\n"),
        ("bom", format!("\u{feff}{sheet}"), header),
        ("spaced", spaced, "REM SINGLE-DENSITY AREA\nFILE"),
        ("bom-marked", format!("\u{feff}{marked}"), header),
        (
            "lower-high",
            sheet.replace("REM HIGH-DENSITY AREA", "rem high-density area"),
            header,
        ),
        (
            "spaced-high",
            sheet.replace("REM HIGH", "REM \t HIGH"),
            header,
        ),
    ] {
        let zip = temp.child(format!("{name}.zip"));
        write_zip(
            zip.path(),
            &[
                ("disc.cue", input.as_bytes()),
                ("disc.bin", &[0; 16 * 2352]),
            ],
        );
        let output = temp.child(format!("{name}/disc.cue"));
        convert(zip.path(), output.path(), &["--select", "disc.cue"], 0);
        let cue = fs::read_to_string(output.path()).expect("cue");
        assert!(cue.starts_with(start), "{name}: {cue}");
        let markers = cue.to_ascii_uppercase().matches("SINGLE-DENSITY").count();
        assert_eq!(markers, 1, "{name}: {cue}");
        assert!(cue.contains("HIGH-DENSITY AREA"), "{name}: {cue}");
    }
}

#[cfg(unix)]
#[test]
fn a_failed_forced_disc_conversion_replaces_no_file() {
    let temp = setup_temp_dir();
    for (name, sectors) in [("track01.bin", 4), ("track02.bin", 4), ("track03.bin", 40)] {
        fs::write(temp.child(name).path(), vec![0; sectors * 2352]).expect("track");
    }
    temp.child("disc.gdi")
        .write_str(
            "3\n1 0 4 2352 track01.bin 0\n2 4 0 2352 track02.bin 0\n3 45000 4 2352 track03.bin 0\n",
        )
        .expect("gdi");
    // A GDI converts to the CUE beside it.
    let track = |number: u32, name: &str| {
        format!("FILE \"{name}\" BINARY\n  TRACK {number:02} MODE1/2352\n    INDEX 01 00:00:00\n")
    };
    let cue = track(1, "track01.bin") + &track(2, "track02.bin") + &track(3, "track03.bin");
    temp.child("disc.cue").write_str(&cue).expect("cue");
    let out = temp.child("out");
    fs::create_dir(out.path()).expect("output folder");
    let input = temp.child("disc.gdi").path().to_str().unwrap().to_string();
    let output = out.child("new.cue").path().to_str().unwrap().to_string();
    let args = ["convert", "-i", &input, "-o", &output, "--force"];
    command_stdout(&args, 0);
    let files: Vec<_> = fs::read_dir(out.path())
        .expect("converted set")
        .map(|entry| entry.expect("entry").path())
        .collect();
    assert_eq!(files.len(), 4, "{files:?}");
    for file in &files {
        fs::write(file, b"old").expect("old file");
    }

    let failed = output_with_file_size_limit(&args, 20_000);
    let stderr = String::from_utf8_lossy(&failed.stderr);
    assert_eq!(failed.status.code(), Some(1), "{stderr}");
    for file in &files {
        assert_eq!(
            fs::read(file).expect("old file"),
            b"old",
            "{}",
            file.display()
        );
    }
    assert_eq!(fs::read_dir(out.path()).expect("output folder").count(), 4);
}

#[test]
fn a_gamecube_container_is_refused_as_wbfs_before_the_run() {
    let temp = setup_temp_dir();
    let plain = temp.child("disc.iso");
    fs::write(plain.path(), build_test_gamecube_iso(0x20_0000)).expect("iso");
    let wia = temp.child("disc.wia");
    write_wia_fixture_from_iso(plain.path(), wia.path());
    refused(
        wia.path(),
        temp.child("disc.wbfs").path(),
        &[],
        (1, "wbfs create only supports Wii disc images"),
    );
}
