use super::shared::*;
use sha2::{Digest as _, Sha256};

#[path = "../../../rom-weaver-containers/tests/support/cia_builder.rs"]
pub(super) mod cia_builder;
use cia_builder::{Cia, GAME_TITLE_ID, content, game};

fn run_extract(source: &Path, out_dir: &Path, extra: &[&str], code: i32) -> Value {
    let mut args = vec![
        "extract",
        source.to_str().expect("path"),
        "--output",
        out_dir.to_str().expect("path"),
        "--json",
    ];
    args.extend_from_slice(extra);
    parse_single_json_line(&command_stdout(&args, code))
}

fn u32_at(bytes: &[u8], offset: usize) -> u32 {
    u32::from_le_bytes(bytes[offset..offset + 4].try_into().expect("u32"))
}

fn u64_at(bytes: &[u8], offset: usize) -> u64 {
    u64::from_le_bytes(bytes[offset..offset + 8].try_into().expect("u64"))
}

#[test]
fn cia_extract_writes_a_cartridge_image_with_the_same_partitions() {
    let temp = setup_temp_dir();
    let mut cia = game();
    // A download play child sits in partition 2. Its odd size is padded to a media unit.
    let mut child = content(2, 0x600, 0x33);
    child.data.extend_from_slice(&[0x44; 5]);
    cia.contents.push(child);
    let source = temp.child("Game (USA).cia");
    fs::write(source.path(), cia.bytes()).expect("cia fixture");
    let out_dir = temp.child("out");
    let report = run_extract(source.path(), out_dir.path(), &["--checksum", "sha256"], 0);
    assert_eq!(report["format"], "cia");
    assert!(report["details"]["warnings"].is_null(), "{report}");

    let output = out_dir.child("Game (USA).cci");
    let cci = fs::read(output.path()).expect("cci");
    assert_eq!(cci.len(), 0x4000 + 0x6000 + 0x1200 + 0x800);
    assert_eq!(&cci[0x100..0x104], b"NCSD");
    assert!(
        cci[..0x100].iter().all(|byte| *byte == 0),
        "unsigned header"
    );
    assert_eq!(u32_at(&cci, 0x104), 128 * 1024 * 1024 / 0x200);
    assert_eq!(u64_at(&cci, 0x108), GAME_TITLE_ID);
    assert_eq!(&cci[0x188..0x190], &[0, 0, 0, 1, 1, 1, 0, 0]);
    assert_eq!(u32_at(&cci, 0x200), u32::MAX);
    assert_eq!(u64_at(&cci, 0x300), cci.len() as u64);
    assert_eq!(&cci[0x310..0x312], &0x0410_u16.to_le_bytes());
    assert_eq!(u64_at(&cci, 0x1000), GAME_TITLE_ID);
    assert_eq!(&cci[0x1100..0x1200], &cia.contents[0].data[0x100..0x200]);
    for content in &cia.contents {
        let slot = usize::from(content.index);
        let start = u32_at(&cci, 0x120 + slot * 8) as usize * 0x200;
        let end = start + u32_at(&cci, 0x124 + slot * 8) as usize * 0x200;
        let (data, padding) = cci[start..end].split_at(content.data.len());
        assert_eq!(data, content.data, "partition {slot}");
        assert!(padding.iter().all(|byte| *byte == 0) && padding.len() < 0x200);
        assert_eq!(&cci[0x190 + slot * 8..][..8], &content.data[0x108..0x110]);
    }
    assert!(cci[0x138..0x160].iter().all(|byte| *byte == 0));

    let digest: String = Sha256::digest(&cci)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();
    let emitted = &report["details"]["emitted_files"][0];
    assert_eq!(emitted["checksums"]["sha256"], digest);

    // Trim validates the NCSD table and every partition header before it accepts the image.
    let trimmed = temp.child("trimmed.cci");
    let terminal = parse_single_json_line(&command_stdout(
        &[
            "trim",
            output.path().to_str().expect("path"),
            "--output",
            trimmed.path().to_str().expect("path"),
            "--json",
        ],
        0,
    ));
    assert_eq!(terminal["status"], "succeeded", "{terminal}");
}

#[test]
fn a_cia_with_no_save_data_names_no_save_chip() {
    let temp = setup_temp_dir();
    let cia = Cia {
        save_data_size: 0,
        ..game()
    };
    let source = temp.child("homebrew.cia");
    fs::write(source.path(), cia.bytes()).expect("cia fixture");
    run_extract(source.path(), temp.child("out").path(), &[], 0);
    let cci = fs::read(temp.child("out/homebrew.cci").path()).expect("cci");
    assert_eq!(cci[0x18B], 2);
}

#[test]
fn a_cia_that_cannot_convert_fails_and_writes_nothing() {
    let temp = setup_temp_dir();
    let mut title_key = game();
    title_key.contents[0].flags = 1;
    let mut partition = game();
    partition.contents[0].data[0x18F] = 0;
    let update = Cia {
        title_id: 0x0004_000E_00F0_0100,
        ..game()
    };
    let mut truncated = game().bytes();
    truncated.truncate(truncated.len() - 0x200);
    for (name, bytes, code, message) in [
        ("title-key", title_key.bytes(), "cia.encrypted", "encrypted"),
        ("partition", partition.bytes(), "cia.encrypted", "encrypted"),
        (
            "update",
            update.bytes(),
            "cia.unsupported_title",
            "an update",
        ),
        ("truncated", truncated, "", "cut short"),
    ] {
        let source = temp.child(format!("{name}.cia"));
        fs::write(source.path(), bytes).expect("cia fixture");
        let out_dir = temp.child(format!("{name}-out"));
        // A dry run refuses what the real run refuses.
        for flags in [&[][..], &["--dry-run"]] {
            let report = run_extract(source.path(), out_dir.path(), flags, 1);
            assert_eq!(report["status"], "failed", "{name} {flags:?}");
            let label = report["label"].as_str().expect("label");
            assert!(label.contains(message), "{name} {flags:?}: {label}");
            assert_eq!(
                report["error_code"].as_str().unwrap_or(""),
                code,
                "{name} {flags:?}"
            );
            assert!(
                !out_dir.path().exists(),
                "{name} {flags:?} left an output directory"
            );
        }
    }
}

#[test]
fn a_content_that_does_not_match_its_hash_converts_with_a_warning() {
    let temp = setup_temp_dir();
    let (mut bytes, content_offset) = game().build();
    bytes[content_offset + 0x6000 + 0x300] ^= 1;
    let source = temp.child("game.cia");
    fs::write(source.path(), &bytes).expect("cia fixture");
    let report = run_extract(source.path(), temp.child("out").path(), &[], 0);
    let warnings = report["details"]["warnings"].as_array().expect("warnings");
    assert_eq!(warnings.len(), 1, "{report}");
    let warning = warnings[0].as_str().expect("warning");
    assert!(warning.starts_with("content 1 does not match"), "{warning}");
    assert!(temp.child("out/game.cci").path().exists());
}

#[test]
fn an_existing_cci_is_kept_without_force_and_a_source_is_never_replaced() {
    let temp = setup_temp_dir();
    let source = temp.child("game.cia");
    fs::write(source.path(), game().bytes()).expect("cia fixture");
    fs::write(temp.child("game.cci").path(), b"keep").expect("existing output");
    run_extract(source.path(), temp.path(), &["--dry-run"], 1);
    run_extract(source.path(), temp.path(), &["--dry-run", "--force"], 0);
    run_extract(source.path(), temp.path(), &[], 1);
    assert_eq!(
        fs::read(temp.child("game.cci").path()).expect("kept"),
        b"keep"
    );
    run_extract(source.path(), temp.path(), &["--force"], 0);
    assert_eq!(
        &fs::read(temp.child("game.cci").path()).expect("cci")[0x100..0x104],
        b"NCSD"
    );

    // A CIA that already has the output's name.
    let misnamed = temp.child("misnamed.cci");
    fs::write(misnamed.path(), game().bytes()).expect("misnamed fixture");
    for flags in [&["--force"][..], &["--force", "--dry-run"]] {
        let report = run_extract(misnamed.path(), temp.path(), flags, 1);
        let label = report["label"].as_str().expect("label");
        assert!(label.contains("over its own source file"), "{label}");
    }
    assert_eq!(fs::read(misnamed.path()).expect("source"), game().bytes());
}

#[test]
fn other_commands_keep_reading_the_cia_itself() {
    let temp = setup_temp_dir();
    let bytes = game().bytes();
    let source = temp.child("game.cia");
    fs::write(source.path(), &bytes).expect("cia fixture");
    let source_arg = source.path().to_str().expect("path");
    let digest: String = Sha256::digest(&bytes)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();
    let stdout = String::from_utf8(command_stdout(
        &["checksum", "--input", source_arg, "--algo", "sha256"],
        0,
    ))
    .expect("utf-8 stdout");
    assert!(stdout.contains(&digest), "{stdout}");

    let compressed = temp.child("game.zcia");
    command_stdout(
        &[
            "compress",
            "--input",
            source_arg,
            "--format",
            "z3ds",
            "--output",
            compressed.path().to_str().expect("path"),
            "--json",
        ],
        0,
    );
    // A nested or wrapped CIA is a leaf: only the file named on the command line converts.
    run_extract(compressed.path(), temp.child("out").path(), &[], 0);
    assert_eq!(
        fs::read(temp.child("out/game.cia").path()).expect("cia"),
        bytes
    );
    assert!(!temp.child("out/game.cci").path().exists());
}
