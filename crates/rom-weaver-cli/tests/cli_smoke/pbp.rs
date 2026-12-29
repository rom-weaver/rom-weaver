//! Multi-disc PS1 PBP end to end through the CLI: extract, per-disc checksum/identify, and
//! converting the extracted discs to CHD, ZIP, and 7z.
//!
//! CLI `compress` does not open a PBP, so these tests extract it to `<name>.discNN.cue` +
//! `<name>.discNN.bin` pairs first:
//! - CHD holds exactly one disc, so each run converts one disc's cue.
//! - ZIP and 7z hold every selected cue/bin file in one archive.

use super::shared::*;

const DISC_ONE_SECTORS: u32 = 72;
const DISC_TWO_SECTORS: u32 = 80;

struct MultiDisc {
    temp: TempDir,
    pbp: PathBuf,
    discs: [Vec<u8>; 2],
}

fn multi_disc_pbp() -> MultiDisc {
    let temp = setup_temp_dir();
    let discs = [
        build_test_pbp_iso(DISC_ONE_SECTORS, 7),
        build_test_pbp_iso(DISC_TWO_SECTORS, 23),
    ];
    let pbp = temp.child("multi.pbp").path().to_path_buf();
    fs::write(
        &pbp,
        build_test_pbp_fixture(vec![
            ("SLUS00001", discs[0].clone()),
            ("SLUS00002", discs[1].clone()),
        ]),
    )
    .expect("pbp fixture");
    MultiDisc { temp, pbp, discs }
}

fn path_str(path: &Path) -> &str {
    path.to_str().expect("utf8 path")
}

fn extract_all(input: &Path, out_dir: &Path) {
    command_stdout(
        &[
            "extract",
            "--input",
            path_str(input),
            "--output",
            path_str(out_dir),
            "--jsonl",
        ],
        0,
    );
}

fn extracted_pbp(fixture: &MultiDisc) -> PathBuf {
    let out_dir = fixture.temp.child("pbp-out").path().to_path_buf();
    extract_all(&fixture.pbp, &out_dir);
    out_dir
}

#[test]
fn extract_multi_disc_pbp_lists_every_disc_with_matching_cue_and_exact_bytes() {
    let fixture = multi_disc_pbp();
    let out_dir = extracted_pbp(&fixture);
    for (index, disc) in fixture.discs.iter().enumerate() {
        let stem = format!("multi.disc{:02}", index + 1);
        assert_eq!(
            fs::read(out_dir.join(format!("{stem}.bin"))).expect("disc bin"),
            *disc,
            "{stem}.bin must match the source disc byte for byte"
        );
        let cue = fs::read_to_string(out_dir.join(format!("{stem}.cue"))).expect("disc cue");
        assert!(
            cue.contains(&format!("FILE \"{stem}.bin\" BINARY")),
            "{stem}.cue must reference its own bin: {cue}"
        );
    }
}

#[test]
fn extract_multi_disc_pbp_refuses_an_existing_later_disc_before_writing_any() {
    let fixture = multi_disc_pbp();
    let out_dir = fixture.temp.child("pbp-existing").path().to_path_buf();
    fs::create_dir_all(&out_dir).expect("out dir");
    fs::write(out_dir.join("multi.disc02.bin"), b"keep").expect("existing disc");

    command_stdout(
        &[
            "extract",
            "--input",
            path_str(&fixture.pbp),
            "--output",
            path_str(&out_dir),
            "--jsonl",
        ],
        1,
    );
    let mut left = fs::read_dir(&out_dir)
        .expect("read out dir")
        .map(|entry| entry.expect("entry").file_name())
        .collect::<Vec<_>>();
    left.sort();
    assert_eq!(
        left,
        ["multi.disc02.bin"],
        "an existing later output must refuse before any disc is written"
    );
    assert_eq!(
        fs::read(out_dir.join("multi.disc02.bin")).expect("kept"),
        b"keep"
    );
}

#[test]
fn checksum_and_identify_report_per_disc_hashes_for_multi_disc_pbp() {
    let fixture = multi_disc_pbp();
    let database = fixture.temp.child("test.pack");
    fs::write(
        database.path(),
        super::identify::identify_pack_with_crc([0, 0, 0, 0], "unused"),
    )
    .expect("database fixture");
    for (index, disc) in fixture.discs.iter().enumerate() {
        let raw = fixture.temp.child(format!("raw{index}.bin"));
        fs::write(raw.path(), disc).expect("raw disc");
        let expected = checksum_value(raw.path(), "sha1");
        let select = format!("multi.disc{:02}.bin", index + 1);
        for command in ["checksum", "identify"] {
            let mut args = vec![
                command,
                "--input",
                path_str(&fixture.pbp),
                "--select",
                &select,
                "--json",
            ];
            if command == "identify" {
                args.extend(["--database", path_str(database.path())]);
            }
            let terminal = isolated_json_event(&fixture.temp, &args, 0);
            let details = if command == "identify" {
                &terminal["details"]["identify"]
            } else {
                &terminal["details"]
            };
            assert_eq!(
                details["checksums"]["sha1"], expected,
                "{command} sha1 for {select}"
            );
        }
    }
    let first = checksum_value(fixture.temp.child("raw0.bin").path(), "sha1");
    let second = checksum_value(fixture.temp.child("raw1.bin").path(), "sha1");
    assert_ne!(first, second, "the two discs must hash differently");
}

#[test]
fn multi_disc_pbp_converts_to_one_chd_per_disc_that_round_trips() {
    let fixture = multi_disc_pbp();
    let extracted = extracted_pbp(&fixture);
    for (index, disc) in fixture.discs.iter().enumerate() {
        let stem = format!("multi.disc{:02}", index + 1);
        let chd = fixture.temp.child(format!("{stem}.chd"));
        command_stdout(
            &[
                "compress",
                "--input",
                path_str(&extracted.join(format!("{stem}.cue"))),
                "--output",
                path_str(chd.path()),
                "--jsonl",
            ],
            0,
        );
        let round_trip = fixture.temp.child(format!("chd-out-{index}"));
        extract_all(chd.path(), round_trip.path());
        let bins = fs::read_dir(round_trip.path())
            .expect("chd extract dir")
            .map(|entry| entry.expect("entry").path())
            .filter(|path| path.extension().is_some_and(|ext| ext == "bin"))
            .collect::<Vec<_>>();
        assert_eq!(bins.len(), 1, "one disc per CHD");
        assert_eq!(fs::read(&bins[0]).expect("chd bin"), *disc, "{stem}");
    }
}

#[test]
fn multi_disc_pbp_converts_to_zip_and_7z_holding_every_disc() {
    let fixture = multi_disc_pbp();
    let extracted = extracted_pbp(&fixture);
    let inputs = (1..=2)
        .flat_map(|disc| {
            ["cue", "bin"].map(|ext| extracted.join(format!("multi.disc{disc:02}.{ext}")))
        })
        .collect::<Vec<_>>();
    for format in ["zip", "7z"] {
        let archive = fixture.temp.child(format!("multi.{format}"));
        let mut args = vec!["compress"];
        for input in &inputs {
            args.extend(["--input", path_str(input)]);
        }
        args.extend(["--output", path_str(archive.path()), "--jsonl"]);
        command_stdout(&args, 0);
        let out_dir = fixture.temp.child(format!("{format}-out"));
        extract_all(archive.path(), out_dir.path());
        for (index, disc) in fixture.discs.iter().enumerate() {
            let name = format!("multi.disc{:02}.bin", index + 1);
            assert_eq!(
                fs::read(out_dir.path().join(&name)).unwrap_or_else(|_| panic!("{format} {name}")),
                *disc,
                "{format} {name}"
            );
        }
    }
}

fn psp_pbp(executable: &[u8], psar: &[u8]) -> Vec<u8> {
    let mut bytes = vec![0; 0x28];
    bytes[..4].copy_from_slice(b"\0PBP");
    bytes[4..8].copy_from_slice(&0x10000_u32.to_le_bytes());
    for section in 0..8 {
        let offset = if section == 7 {
            0x28 + executable.len()
        } else {
            0x28
        };
        bytes[8 + section * 4..12 + section * 4]
            .copy_from_slice(&u32::try_from(offset).expect("offset").to_le_bytes());
    }
    bytes.extend_from_slice(executable);
    bytes.extend_from_slice(psar);
    bytes
}

fn psp_nonempty_psar_fixtures() -> Vec<(&'static str, Vec<u8>)> {
    let mut elf = vec![0; 52];
    elf[..7].copy_from_slice(b"\x7fELF\x01\x01\x01");
    elf[18..20].copy_from_slice(&8_u16.to_le_bytes());
    elf[20..24].copy_from_slice(&1_u32.to_le_bytes());
    elf[40..42].copy_from_slice(&52_u16.to_le_bytes());
    let mut prx = vec![0; 0x150];
    prx[..4].copy_from_slice(b"~PSP");
    let mut npumd = vec![0; 256];
    npumd[..8].copy_from_slice(b"NPUMDIMG");
    let mut large = psp_pbp(&elf, b"asset");
    let padding = 2 * 1024 * 1024;
    large.splice(0x28..0x28, std::iter::repeat_n(0, padding));
    for section in 0..8 {
        let offset = if section == 7 {
            0x28 + padding + elf.len()
        } else {
            0x28 + padding
        };
        large[8 + section * 4..12 + section * 4]
            .copy_from_slice(&u32::try_from(offset).expect("offset").to_le_bytes());
    }
    let mut collision = large.clone();
    collision[0x100..0x104].copy_from_slice(b"SEGA");
    vec![
        ("padding-collision", collision),
        ("large-sections", large),
        ("elf-assets", psp_pbp(&elf, b"asset")),
        ("prx-assets", psp_pbp(&prx, b"asset")),
        ("npumd", psp_pbp(&[], &npumd)),
    ]
}

fn assert_psp_nonempty_psar_preserved(name: &str) {
    let (_, bytes) = psp_nonempty_psar_fixtures()
        .into_iter()
        .find(|(fixture, _)| *fixture == name)
        .expect("fixture");
    // Python hashlib.sha1 over each complete synthetic PBP, independent of CLI hashing.
    let expected_sha1 = match name {
        "elf-assets" => "df6424c53e8a2a6c9084faacaf08852045010713",
        "prx-assets" => "6b07ae315c7bbd707d34ddbdaaae0142fb705bc0",
        "npumd" => "abae146504a094569fdcc7340fe53c7c283150e7",
        "large-sections" => "b3e4c071ecbed779d4cf4097329fb107905328cb",
        "padding-collision" => "3ac24b6222f8f7e3d290beb31cbbc868b4059982",
        _ => panic!("unknown fixture"),
    };
    let temp = setup_temp_dir();
    let source = temp.child(format!("{name}.pbp"));
    fs::write(source.path(), &bytes).expect("PSP PBP");
    let database = temp.child("database.pack");
    fs::write(
        database.path(),
        super::identify::identify_pack_with_crc([0; 4], "unused"),
    )
    .expect("database");
    let raw = isolated_json_event(
        &temp,
        &[
            "checksum",
            "--input",
            path_str(source.path()),
            "--no-extract",
            "--json",
        ],
        0,
    );
    assert_eq!(raw["details"]["checksums"]["sha1"], expected_sha1);
    assert_eq!(
        raw["details"]["checksum_variants"]
            .as_array()
            .expect("variants")
            .len(),
        1,
        "{raw}"
    );
    let inner = temp.child("inner.zip");
    isolated_json_event(
        &temp,
        &[
            "compress",
            "--input",
            path_str(source.path()),
            "--format",
            "zip",
            "--output",
            path_str(inner.path()),
            "--json",
        ],
        0,
    );
    let outer = temp.child("outer.tar.gz");
    write_tar_gz_fixture(&[(inner.path(), "inner.zip")], outer.path());
    for (index, input) in [source.path(), inner.path(), outer.path()]
        .into_iter()
        .enumerate()
    {
        for command in ["checksum", "identify"] {
            let mut args = vec![command, "--input", path_str(input), "--json"];
            if command == "identify" {
                args.extend(["--database", path_str(database.path())]);
            }
            let event = isolated_json_event(&temp, &args, 0);
            let details = if command == "identify" {
                &event["details"]["identify"]
            } else {
                &event["details"]
            };
            assert_eq!(
                details["checksums"]["sha1"], expected_sha1,
                "{name} {command} {index}"
            );
            let platform_field = if command == "identify" {
                "detected_platform"
            } else {
                "platform"
            };
            assert_eq!(
                details[platform_field], "Sony Playstation Portable",
                "{name} {command} {index}: {event}"
            );
        }
        let output = temp.child(format!("ingest-{index}"));
        let event = isolated_json_event(
            &temp,
            &[
                "ingest",
                "--input",
                path_str(input),
                "--output",
                path_str(output.path()),
                "--json",
            ],
            0,
        );
        let assets = event["details"]["ingest"]["assets"]
            .as_array()
            .expect("assets");
        assert_eq!(assets.len(), 1);
        assert_eq!(
            assets[0]["platform"], "Sony Playstation Portable",
            "{name} ingest {index}: {event}"
        );
        assert_eq!(assets[0]["checksums"]["sha1"], expected_sha1);
        assert_eq!(
            assets[0]["checksum_variants"]
                .as_array()
                .expect("variants")
                .len(),
            1,
            "{event}"
        );
        assert_eq!(
            fs::read(assets[0]["path"].as_str().expect("path")).expect("ROM bytes"),
            bytes
        );
    }
}

#[test]
fn psp_padding_collision_preserves_checksum_identify_ingest() {
    assert_psp_nonempty_psar_preserved("padding-collision");
}

#[test]
fn psp_nonempty_psar_large_sections_preserve_checksum_identify_ingest() {
    assert_psp_nonempty_psar_preserved("large-sections");
}

#[test]
fn psp_nonempty_psar_elf_preserves_checksum_identify_ingest() {
    assert_psp_nonempty_psar_preserved("elf-assets");
}

#[test]
fn psp_nonempty_psar_prx_preserves_checksum_identify_ingest() {
    assert_psp_nonempty_psar_preserved("prx-assets");
}

#[test]
fn psp_nonempty_psar_npumd_preserves_checksum_identify_ingest() {
    assert_psp_nonempty_psar_preserved("npumd");
}

#[test]
fn psp_nonempty_psar_probe_and_extract_explain_passthrough() {
    for (name, bytes) in psp_nonempty_psar_fixtures() {
        let temp = setup_temp_dir();
        let source = temp.child(format!("{name}.pbp"));
        fs::write(source.path(), &bytes).expect("PSP PBP");
        let probe = isolated_json_event(
            &temp,
            &["probe", "--input", path_str(source.path()), "--json"],
            0,
        );
        assert!(
            probe.to_string().contains(if name == "npumd" {
                "NPUMDIMG"
            } else {
                "asset DATA.PSAR"
            }),
            "{probe}"
        );
        let output = temp.child("extract");
        let error = isolated_json_event(
            &temp,
            &[
                "extract",
                "--input",
                path_str(source.path()),
                "--output",
                path_str(output.path()),
                "--json",
            ],
            1,
        );
        assert!(
            error.to_string().contains("no extractable PS1 disc"),
            "{error}"
        );
        assert!(error.to_string().contains("keep the PBP intact"), "{error}");
        assert_eq!(fs::read(source.path()).expect("source unchanged"), bytes);
    }
}

#[test]
fn ingest_preserves_nested_pbp_only_when_requested() {
    use rom_weaver_app::{AppRunOptions, Commands, RomWeaverApp};
    use rom_weaver_core::{NoninteractivePrompter, ProgressEvent, ProgressSink};
    #[derive(Default)]
    struct Events(Mutex<Vec<ProgressEvent>>);
    impl ProgressSink for Events {
        fn emit(&self, event: ProgressEvent) {
            self.0.lock().unwrap().push(event);
        }
    }
    use std::sync::{Arc, Mutex};

    let fixture = multi_disc_pbp();
    let inner = fixture.temp.child("inner.zip").path().to_path_buf();
    let outer = fixture.temp.child("outer.zip").path().to_path_buf();
    for (source, output) in [(&fixture.pbp, &inner), (&inner, &outer)] {
        command_stdout(
            &[
                "compress",
                "--input",
                path_str(source),
                "--format",
                "zip",
                "--output",
                path_str(output),
                "--json",
            ],
            0,
        );
    }
    fn bins(path: &Path) -> usize {
        fs::read_dir(path)
            .unwrap()
            .map(|entry| {
                let path = entry.unwrap().path();
                if path.is_dir() {
                    bins(&path)
                } else {
                    usize::from(path.extension().is_some_and(|ext| ext == "bin"))
                }
            })
            .sum()
    }
    let invalid_output = fixture.temp.child("invalid-format").path().to_path_buf();
    let invalid: Commands = serde_json::from_value(serde_json::json!({
        "type": "ingest", "args": {"input": inner, "output": invalid_output, "preserve_nested_formats": ["unknown-format"]}
    })).unwrap();
    let events = Arc::new(Events::default());
    let outcome = RomWeaverApp::run(
        invalid,
        AppRunOptions {
            emit_progress_events: false,
            interactive_selection_enabled: false,
            assume_yes: true,
            dry_run: false,
        },
        events.clone(),
        Arc::new(NoninteractivePrompter),
    );
    assert_eq!(outcome.exit_code, 2);
    assert!(!invalid_output.exists());
    assert!(events.0.lock().unwrap().iter().any(|event| {
        event
            .label
            .contains("unknown preserved nested format `unknown-format`")
    }));
    for (depth, input) in [&inner, &outer].iter().enumerate() {
        for (case, formats, expected) in [
            ("default", vec![], 2),
            ("preserved", vec!["PBP"], 0),
            ("alias", vec!["7zip"], 2),
        ] {
            let output = fixture
                .temp
                .child(format!("{depth}-{case}"))
                .path()
                .to_path_buf();
            let mut request = serde_json::json!({
                "type": "ingest", "args": {"input": input, "output": output,
                "preserve_nested_formats": formats, "checksum": ["sha1"], "threads": 1},
            });
            if case == "default" {
                request["args"]
                    .as_object_mut()
                    .unwrap()
                    .remove("preserve_nested_formats");
            }
            let command: Commands = serde_json::from_value(request).expect("typed ingest request");
            let events = Arc::new(Events::default());
            let outcome = RomWeaverApp::run(
                command,
                AppRunOptions {
                    emit_progress_events: false,
                    interactive_selection_enabled: false,
                    assume_yes: true,
                    dry_run: false,
                },
                events.clone(),
                Arc::new(NoninteractivePrompter),
            );
            assert_eq!(outcome.exit_code, 0, "{depth}-{case}");
            assert_eq!(bins(&output), expected, "{depth}-{case}");
            let events = events.0.lock().unwrap();
            let details = events
                .iter()
                .rev()
                .find(|event| event.stage == "ingest" && event.details.is_some())
                .unwrap()
                .details
                .as_ref()
                .unwrap();
            let assets = details["ingest"]["assets"].as_array().expect("ROM assets");
            if case == "preserved" {
                assert_eq!(assets.len(), 1);
                let retained = Path::new(assets[0]["path"].as_str().unwrap());
                assert_eq!(fs::read(retained).unwrap(), fs::read(&fixture.pbp).unwrap());
            } else {
                assert_eq!(
                    assets
                        .iter()
                        .filter(|asset| asset["file_name"]
                            .as_str()
                            .is_some_and(|name| name.ends_with(".bin")))
                        .count(),
                    2
                );
                assert_eq!(
                    assets
                        .iter()
                        .filter(|asset| asset["file_name"]
                            .as_str()
                            .is_some_and(|name| name.ends_with(".cue")))
                        .count(),
                    2
                );
            }
        }
    }
}

fn extract_split(input: &Path, out_dir: &Path, extra: &[&str]) {
    let mut args = vec![
        "extract",
        "--input",
        path_str(input),
        "--output",
        path_str(out_dir),
        "--split-bin",
        "--jsonl",
    ];
    args.extend_from_slice(extra);
    command_stdout(&args, 0);
}

fn file_names(dir: &Path) -> Vec<String> {
    let mut names: Vec<String> = fs::read_dir(dir)
        .expect("output dir")
        .map(|entry| {
            entry
                .expect("entry")
                .file_name()
                .into_string()
                .expect("utf8")
        })
        .collect();
    names.sort();
    names
}

#[test]
fn extract_split_bin_writes_one_bin_per_track_of_each_pbp_disc() {
    let fixture = multi_disc_pbp();
    let out_dir = fixture.temp.child("split").path().to_path_buf();
    extract_split(&fixture.pbp, &out_dir, &[]);
    assert_eq!(
        file_names(&out_dir),
        [
            "multi.disc01 (Track 1).bin",
            "multi.disc01.cue",
            "multi.disc02 (Track 1).bin",
            "multi.disc02.cue",
        ]
    );
    for (index, disc) in fixture.discs.iter().enumerate() {
        let number = index + 1;
        let bin = out_dir.join(format!("multi.disc{number:02} (Track 1).bin"));
        assert_eq!(fs::read(bin).expect("track"), *disc);
        let cue =
            fs::read_to_string(out_dir.join(format!("multi.disc{number:02}.cue"))).expect("cue");
        assert!(cue.contains(&format!("FILE \"multi.disc{number:02} (Track 1).bin\"")));
    }
}

#[test]
fn extract_split_bin_selects_one_track_of_a_pbp() {
    let fixture = multi_disc_pbp();
    let out_dir = fixture.temp.child("selected").path().to_path_buf();
    extract_split(
        &fixture.pbp,
        &out_dir,
        &["--select", "multi.disc02 (Track 1).bin"],
    );
    assert_eq!(file_names(&out_dir), ["multi.disc02 (Track 1).bin"]);
}

#[test]
fn extract_and_convert_split_a_data_and_audio_pbp_at_the_audio_pregap() {
    const TOC: usize = 0x100 + 0x800;
    const SECTOR_BYTES: usize = 2352;
    let temp = setup_temp_dir();
    let iso = build_test_pbp_iso(400, 5);
    let mut bytes = build_test_pbp_fixture(vec![("SLUS00001", iso.clone())]);
    // A second, audio track with INDEX 01 at sector 300 (00:04:00).
    bytes[TOC + 0x0A + 7] = 0x02;
    bytes[TOC + 0x28..TOC + 0x28 + 6].copy_from_slice(&[0x01, 0, 0x02, 0x00, 0x04, 0x00]);
    let pbp = temp.child("game.pbp").path().to_path_buf();
    fs::write(&pbp, bytes).expect("pbp fixture");

    let extracted = temp.child("extracted").path().to_path_buf();
    extract_split(&pbp, &extracted, &[]);
    let converted = temp.child("converted").path().to_path_buf();
    fs::create_dir(&converted).expect("converted dir");
    command_stdout(
        &[
            "convert",
            "--input",
            path_str(&pbp),
            "--output",
            path_str(&converted.join("game.cue")),
            "--split-bin",
            "--jsonl",
        ],
        0,
    );

    for out_dir in [extracted, converted] {
        assert_eq!(
            file_names(&out_dir),
            ["game (Track 1).bin", "game (Track 2).bin", "game.cue"]
        );
        let track = |number: u32| {
            fs::read(out_dir.join(format!("game (Track {number}).bin"))).expect("track")
        };
        assert_eq!(track(1), iso[..150 * SECTOR_BYTES]);
        assert_eq!(track(2), iso[150 * SECTOR_BYTES..]);
        let cue = fs::read_to_string(out_dir.join("game.cue")).expect("cue");
        assert!(cue.contains("TRACK 02 AUDIO\n    INDEX 00 00:00:00\n    INDEX 01 00:02:00"));
    }
}

fn build_ps1_mode2_track(sectors: usize, serial: Option<&str>, seed: u8) -> Vec<u8> {
    const SECTOR_BYTES: usize = 2352;
    const SYNC: [u8; 12] = [
        0, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0,
    ];
    let bcd = |value: u32| (((value / 10) << 4) | (value % 10)) as u8;
    let cnf_text = serial.map(|code| format!("BOOT = cdrom:\\{code};1\r\n"));
    let mut pvd = [0u8; 2048];
    pvd[0] = 0x01;
    pvd[1..6].copy_from_slice(b"CD001");
    pvd[6] = 0x01;
    pvd[8..19].copy_from_slice(b"PLAYSTATION");
    pvd[80..84].copy_from_slice(&(sectors as u32).to_le_bytes());
    pvd[84..88].copy_from_slice(&(sectors as u32).to_be_bytes());
    pvd[128..130].copy_from_slice(&2048u16.to_le_bytes());
    pvd[156] = 34;
    pvd[156 + 2..156 + 6].copy_from_slice(&18u32.to_le_bytes());
    pvd[156 + 10..156 + 14].copy_from_slice(&2048u32.to_le_bytes());
    pvd[156 + 25] = 0x02;
    pvd[156 + 32] = 1;

    let mut root_dir = [0u8; 2048];
    if let Some(ref cnf) = cnf_text {
        let name = b"SYSTEM.CNF;1";
        let rec_len = (33 + name.len()).next_multiple_of(2);
        root_dir[0] = rec_len as u8;
        root_dir[2..6].copy_from_slice(&19u32.to_le_bytes());
        root_dir[10..14].copy_from_slice(&(cnf.len() as u32).to_le_bytes());
        root_dir[32] = name.len() as u8;
        root_dir[33..33 + name.len()].copy_from_slice(name);
    }

    let mut out = Vec::with_capacity(sectors * SECTOR_BYTES);
    for lba in 0..sectors {
        let mut sector = [0u8; SECTOR_BYTES];
        sector[..12].copy_from_slice(&SYNC);
        let abs = (lba as u32) + 150;
        sector[12] = bcd(abs / 4500);
        sector[13] = bcd((abs / 75) % 60);
        sector[14] = bcd(abs % 75);
        sector[15] = 0x02;
        match lba {
            16 => sector[24..24 + 2048].copy_from_slice(&pvd),
            18 => sector[24..24 + 2048].copy_from_slice(&root_dir),
            19 if cnf_text.is_some() => {
                let bytes = cnf_text.as_deref().unwrap_or("").as_bytes();
                sector[24..24 + bytes.len()].copy_from_slice(bytes);
            }
            _ => {
                for (offset, byte) in sector[24..24 + 2048].iter_mut().enumerate() {
                    *byte = seed.wrapping_add((lba.wrapping_mul(29) ^ offset) as u8);
                }
            }
        }
        out.extend_from_slice(&sector);
    }
    out
}

fn build_audio_sectors(sectors: usize, seed: u8) -> Vec<u8> {
    (0..sectors * 2352)
        .map(|idx| seed.wrapping_add((idx.wrapping_mul(13) ^ (idx >> 4)) as u8))
        .collect()
}

#[test]
fn pbp_compress_probe_and_extract_round_trip() {
    let temp = setup_temp_dir();
    let d1_data = build_ps1_mode2_track(32, Some("SLUS_012.34"), 0x11);
    let d1_cue = temp.child("disc1.cue").path().to_path_buf();
    let d1_bin = temp.child("disc1.bin").path().to_path_buf();
    fs::write(&d1_bin, &d1_data).expect("d1 bin");
    fs::write(
        &d1_cue,
        "FILE \"disc1.bin\" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n",
    )
    .expect("d1 cue");

    // Single-disc dry-run validates without writing
    let dry_pbp = temp.child("dry.pbp").path().to_path_buf();
    command_stdout(
        &[
            "compress",
            "--input",
            path_str(&d1_cue),
            "--format",
            "pbp",
            "--output",
            path_str(&dry_pbp),
            "--dry-run",
            "--jsonl",
        ],
        0,
    );
    assert!(!dry_pbp.exists(), "dry-run must not write output");

    // Single-disc compress -> probe -> extract
    let single_pbp = temp.child("single.pbp").path().to_path_buf();
    command_stdout(
        &[
            "compress",
            "--input",
            path_str(&d1_cue),
            "--output",
            path_str(&single_pbp),
            "--jsonl",
        ],
        0,
    );
    let probe = parse_single_json_line(&command_stdout(
        &[
            "probe",
            "--input",
            path_str(&single_pbp),
            "--no-extract",
            "--json",
        ],
        0,
    ));
    assert_eq!(probe["details"]["pbp"]["disc_count"], 1);
    assert_eq!(probe["details"]["pbp"]["has_index_end_offsets"], true);
    let single_out = temp.child("single-out").path().to_path_buf();
    extract_all(&single_pbp, &single_out);
    assert_eq!(
        fs::read(single_out.join("single.bin")).expect("single bin"),
        d1_data
    );

    // Multi-disc with audio tracks (split BIN with INDEX 00/01 on disc 2) + --level min stored check
    let d2_t1 = build_ps1_mode2_track(40, Some("SLUS_012.35"), 0x22);
    let d2_t2 = build_audio_sectors(160, 0x77);
    fs::write(temp.child("d2_t1.bin").path(), &d2_t1).expect("d2 t1");
    fs::write(temp.child("d2_t2.bin").path(), &d2_t2).expect("d2 t2");
    let d2_cue = temp.child("disc2.cue").path().to_path_buf();
    fs::write(
        &d2_cue,
        "FILE \"d2_t1.bin\" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n\
         FILE \"d2_t2.bin\" BINARY\n  TRACK 02 AUDIO\n    INDEX 00 00:00:00\n    INDEX 01 00:02:00\n",
    )
    .expect("d2 cue");

    let multi_pbp = temp.child("multi-created.pbp").path().to_path_buf();
    command_stdout(
        &[
            "compress",
            "--input",
            path_str(&d1_cue),
            "--input",
            path_str(&d2_cue),
            "--format",
            "pbp",
            "--level",
            "min",
            "--output",
            path_str(&multi_pbp),
            "--jsonl",
        ],
        0,
    );
    let multi_probe = parse_single_json_line(&command_stdout(
        &[
            "probe",
            "--input",
            path_str(&multi_pbp),
            "--no-extract",
            "--json",
        ],
        0,
    ));
    assert_eq!(multi_probe["details"]["pbp"]["disc_count"], 2);
    assert_eq!(multi_probe["details"]["pbp"]["has_index_end_offsets"], true);
    assert!(
        multi_probe["details"]["pbp"]["stored_block_count"]
            .as_u64()
            .unwrap_or(0)
            > 0,
        "--level min should store raw blocks"
    );

    let multi_out = temp.child("multi-out").path().to_path_buf();
    extract_all(&multi_pbp, &multi_out);
    assert_eq!(
        fs::read(multi_out.join("multi-created.disc01.bin")).expect("disc1"),
        d1_data
    );
    let mut expected_d2 = d2_t1.clone();
    expected_d2.extend_from_slice(&d2_t2);
    assert_eq!(
        fs::read(multi_out.join("multi-created.disc02.bin")).expect("disc2"),
        expected_d2
    );

    let split_out = temp.child("multi-split").path().to_path_buf();
    extract_split(&multi_pbp, &split_out, &[]);
    assert_eq!(
        fs::read(split_out.join("multi-created.disc02 (Track 1).bin")).expect("d2 track 1"),
        d2_t1
    );
    assert_eq!(
        fs::read(split_out.join("multi-created.disc02 (Track 2).bin")).expect("d2 track 2"),
        d2_t2
    );

    // Overwriting a CUE-referenced track must be refused even with --force.
    let overwrite_err = command_stdout(
        &[
            "compress",
            "--input",
            path_str(&d1_cue),
            "--format",
            "pbp",
            "--force",
            "--output",
            path_str(&d1_bin),
            "--jsonl",
        ],
        1,
    );
    let overwrite_err = String::from_utf8_lossy(&overwrite_err);
    assert!(
        overwrite_err.contains("refers to input"),
        "expected input-overwrite protection: {overwrite_err}"
    );
}

#[test]
fn convert_ps1_chd_to_pbp_round_trips() {
    let temp = setup_temp_dir();
    let data = build_ps1_mode2_track(48, Some("SCUS_941.63"), 0x33);
    let cue = temp.child("game.cue").path().to_path_buf();
    fs::write(temp.child("game.bin").path(), &data).expect("bin");
    fs::write(
        &cue,
        "FILE \"game.bin\" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n",
    )
    .expect("cue");

    let chd = temp.child("game.chd").path().to_path_buf();
    command_stdout(
        &[
            "compress",
            "--input",
            path_str(&cue),
            "--output",
            path_str(&chd),
            "--jsonl",
        ],
        0,
    );
    let pbp = temp.child("game.pbp").path().to_path_buf();
    command_stdout(
        &[
            "convert",
            "--input",
            path_str(&chd),
            "--output",
            path_str(&pbp),
            "--jsonl",
        ],
        0,
    );
    let out_dir = temp.child("from-pbp").path().to_path_buf();
    extract_all(&pbp, &out_dir);
    assert_eq!(
        fs::read(out_dir.join("game.bin")).expect("extracted bin"),
        data
    );
}

#[test]
fn top_level_help_lists_pbp_as_a_writable_format() {
    for command in ["compress", "convert"] {
        let help = String::from_utf8(command_stdout(&[command, "--help"], 0)).expect("utf-8");
        assert!(
            help.contains("chd, pbp, rvz"),
            "{command} --help omits pbp: {help}"
        );
    }
}

#[test]
fn patch_apply_disc_to_pbp_writes_the_patched_track() {
    let temp = setup_temp_dir();
    let original = build_ps1_mode2_track(32, Some("SLUS_012.34"), 0x11);
    let patch_offset = 25 * 2352 + 100;
    let mut patched = original.clone();
    let replacement = vec![0xC3; 8];
    patched[patch_offset..patch_offset + replacement.len()].copy_from_slice(&replacement);
    fs::write(temp.child("disc.bin").path(), &original).expect("disc bin");
    let cue = temp.child("disc.cue").path().to_path_buf();
    fs::write(
        &cue,
        "FILE \"disc.bin\" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n",
    )
    .expect("cue");
    let patch = build_ips_patch(
        vec![TestIpsRecord::Literal {
            offset: patch_offset as u32,
            data: replacement,
        }],
        None,
    );
    let patch_path = temp.child("update.ips").path().to_path_buf();
    fs::write(&patch_path, &patch).expect("ips");

    let pbp = temp.child("patched.pbp").path().to_path_buf();
    command_stdout(
        &[
            "patch",
            "apply",
            "--input",
            path_str(&cue),
            "--target",
            "*disc.bin*",
            "--patch",
            path_str(&patch_path),
            "--compress-format",
            "pbp",
            "--threads",
            "1",
            "--output",
            path_str(&pbp),
            "--json",
        ],
        0,
    );
    let out_dir = temp.child("patched-out").path().to_path_buf();
    extract_all(&pbp, &out_dir);
    assert_eq!(
        fs::read(out_dir.join("patched.bin")).expect("extracted patched bin"),
        patched
    );
}

#[test]
fn convert_refusal_omits_pbp_for_a_mode1_cue() {
    let temp = setup_temp_dir();
    let data = build_ps1_mode2_track(32, Some("SLUS_012.34"), 0x11);
    fs::write(temp.child("mode1.bin").path(), &data).expect("bin");
    let cue = temp.child("mode1.cue").path().to_path_buf();
    fs::write(
        &cue,
        "FILE \"mode1.bin\" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n",
    )
    .expect("cue");
    let output = temp.child("out.gcm").path().to_path_buf();
    let stdout = command_stdout(
        &[
            "convert",
            "--input",
            path_str(&cue),
            "--output",
            path_str(&output),
            "--jsonl",
        ],
        1,
    );
    let text = String::from_utf8_lossy(&stdout);
    assert!(text.contains(".chd"), "{text}");
    assert!(!text.contains(".pbp"), "{text}");
}

#[test]
fn compress_pbp_rejects_a_second_data_track() {
    let temp = setup_temp_dir();
    let data = build_ps1_mode2_track(32, Some("SLUS_012.34"), 0x11);
    fs::write(temp.child("two.bin").path(), &data).expect("bin");
    let cue = temp.child("two.cue").path().to_path_buf();
    fs::write(
        &cue,
        "FILE \"two.bin\" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n\
         FILE \"two.bin\" BINARY\n  TRACK 02 MODE2/2352\n    INDEX 01 00:00:32\n",
    )
    .expect("cue");
    let output = temp.child("two.pbp").path().to_path_buf();
    let stdout = command_stdout(
        &[
            "compress",
            "--input",
            path_str(&cue),
            "--format",
            "pbp",
            "--output",
            path_str(&output),
            "--jsonl",
        ],
        1,
    );
    let terminal = parse_json_lines(&stdout).pop().expect("terminal event");
    assert_eq!(terminal["error_code"], "disc.not_ps1");
    assert!(!output.exists());
}
