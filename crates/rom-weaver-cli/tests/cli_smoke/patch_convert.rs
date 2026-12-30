//! `patch create --patch`: changing a patch's format, or merging patches, with the original ROM.

use super::shared::*;

fn text(path: &Path) -> String {
    path.to_str().expect("utf-8 path").to_owned()
}

/// Runs the command and returns its last JSON event.
fn run(args: &[&str], code: i32) -> Value {
    let mut args = args.to_vec();
    args.push("--jsonl");
    parse_json_lines(&command_stdout(&args, code))
        .last()
        .expect("terminal event")
        .clone()
}

fn create(original: &Path, modified: &Path, output: &Path) {
    run(
        &[
            "patch",
            "create",
            "--original",
            &text(original),
            "--modified",
            &text(modified),
            "--output",
            &text(output),
        ],
        0,
    );
}

fn convert(original: &Path, patches: &[&Path], output: &Path, code: i32) -> Value {
    let original = text(original);
    let output = text(output);
    let patches = patches.iter().map(|patch| text(patch)).collect::<Vec<_>>();
    let mut args = vec!["patch", "create", "--original", &original];
    for patch in &patches {
        args.extend(["--patch", patch]);
    }
    args.extend(["--output", &output]);
    run(&args, code)
}

/// The original with `patch` applied, keeping its copier header.
fn applied(temp: &TempDir, original: &Path, patch: &Path) -> Vec<u8> {
    let output = temp.child("applied.bin");
    run(
        &[
            "patch",
            "apply",
            "--input",
            &text(original),
            "--patch",
            &text(patch),
            "--output",
            &text(output.path()),
            "--no-compress",
            "--output-header",
            "keep",
            "--force",
        ],
        0,
    );
    fs::read(output.path()).expect("applied ROM")
}

fn label(event: &Value) -> &str {
    event["label"].as_str().expect("label")
}

/// An original and a longer ROM with three separate edits.
fn rom_pair(temp: &TempDir) -> (PathBuf, PathBuf) {
    let original = pseudo_random_bytes(0x8000, 11);
    let mut modified = original.clone();
    modified[0x10..0x18].copy_from_slice(b"converts");
    modified[0x4000..0x4100].fill(0xEA);
    modified.extend_from_slice(b"appended tail");
    let paths = (
        temp.child("game.bin").path().to_path_buf(),
        temp.child("hack.bin").path().to_path_buf(),
    );
    fs::write(&paths.0, original).expect("original");
    fs::write(&paths.1, modified).expect("modified");
    paths
}

#[test]
fn converts_between_patch_formats() {
    let temp = setup_temp_dir();
    let (original, modified) = rom_pair(&temp);
    let expected = fs::read(&modified).expect("modified");
    let formats = ["ips", "bps", "ups", "xdelta", "ppf", "rup"];
    for from in formats {
        let source = temp.child(format!("source.{from}"));
        create(&original, &modified, source.path());
        for to in formats.into_iter().filter(|to| *to != from) {
            let output = temp.child(format!("{from}-to.{to}"));
            let event = convert(&original, &[source.path()], output.path(), 0);
            assert_eq!(event["command"], "patch-create", "{from} to {to}");
            assert_eq!(event["status"], "succeeded", "{from} to {to}");
            assert_eq!(
                applied(&temp, &original, output.path()),
                expected,
                "{from} to {to}"
            );
        }
    }
}

#[test]
fn converted_patch_equals_one_made_from_the_changed_rom() {
    let temp = setup_temp_dir();
    let (original, modified) = rom_pair(&temp);
    let source = temp.child("source.ips");
    let direct = temp.child("direct.bps");
    let converted = temp.child("converted.bps");
    create(&original, &modified, source.path());
    create(&original, &modified, direct.path());
    convert(&original, &[source.path()], converted.path(), 0);
    assert_eq!(
        fs::read(converted.path()).expect("converted"),
        fs::read(direct.path()).expect("direct")
    );
}

#[test]
fn merges_patches_in_order() {
    let temp = setup_temp_dir();
    let original = temp.child("game.bin");
    let first = temp.child("first.bin");
    let second = temp.child("second.bin");
    let mut bytes = pseudo_random_bytes(0x4000, 23);
    fs::write(original.path(), &bytes).expect("original");
    bytes[0x100..0x104].copy_from_slice(b"ONE!");
    fs::write(first.path(), &bytes).expect("first");
    // The second patch overwrites part of the first, so the order shows.
    bytes[0x102..0x106].copy_from_slice(b"TWO!");
    fs::write(second.path(), &bytes).expect("second");
    let (one, two) = (temp.child("one.ips"), temp.child("two.bps"));
    create(original.path(), first.path(), one.path());
    create(first.path(), second.path(), two.path());

    let merged = temp.child("merged.ups");
    convert(original.path(), &[one.path(), two.path()], merged.path(), 0);
    assert_eq!(applied(&temp, original.path(), merged.path()), bytes);
}

#[test]
fn new_patch_fits_the_supplied_file_with_its_copier_header() {
    let temp = setup_temp_dir();
    let plain = temp.child("plain.sfc");
    let plain_hack = temp.child("plain-hack.sfc");
    let headered = temp.child("headered.smc");
    let mut rom = pseudo_random_bytes(0x8_0000, 31);
    let mut expected = vec![0_u8; 512];
    expected[0] = 0x40;
    fs::write(plain.path(), &rom).expect("plain");
    fs::write(headered.path(), [expected.as_slice(), &rom].concat()).expect("headered");
    rom[0x1234..0x1240].copy_from_slice(b"HELLO WORLD!");
    fs::write(plain_hack.path(), &rom).expect("hack");
    expected.extend_from_slice(&rom);

    // A BPS made for the headerless ROM, converted with the headered dump.
    let source = temp.child("headerless.bps");
    let output = temp.child("headered.ups");
    create(plain.path(), plain_hack.path(), source.path());
    convert(headered.path(), &[source.path()], output.path(), 0);
    assert_eq!(applied(&temp, headered.path(), output.path()), expected);
}

#[test]
fn converts_for_a_headered_rom_whose_output_extension_changes() {
    for (extension, payload_len) in [("sfc", 0x8_0000), ("tg16", 0x4_0000)] {
        let temp = setup_temp_dir();
        let plain = temp.child("plain.bin");
        let first = temp.child("first.bin");
        let second = temp.child("second.bin");
        let headered = temp.child(format!("headered.{extension}"));
        let mut header = vec![0_u8; 512];
        header[0] = 0x40;
        let mut rom = pseudo_random_bytes(payload_len, 31);
        fs::write(plain.path(), &rom).expect("plain");
        fs::write(headered.path(), [header.as_slice(), &rom].concat()).expect("headered");
        rom[0x1234..0x1240].copy_from_slice(b"HELLO WORLD!");
        fs::write(first.path(), &rom).expect("first hack");
        rom[0x2000..0x2004].copy_from_slice(b"MORE");
        fs::write(second.path(), &rom).expect("second hack");
        let (one, two) = (temp.child("one.bps"), temp.child("two.bps"));
        create(plain.path(), first.path(), one.path());
        create(first.path(), second.path(), two.path());

        let single = temp.child("single.ups");
        convert(headered.path(), &[one.path()], single.path(), 0);
        assert_eq!(
            applied(&temp, headered.path(), single.path()),
            applied(&temp, headered.path(), one.path()),
            "{extension}"
        );
        let chain = temp.child("chain.ups");
        convert(headered.path(), &[one.path(), two.path()], chain.path(), 0);
        assert_eq!(
            applied(&temp, headered.path(), chain.path()),
            [header, rom].concat(),
            "{extension}"
        );
    }
}

#[test]
fn reports_a_guessed_header_basis_as_a_warning() {
    let temp = setup_temp_dir();
    let base = vec![0xA5_u8; 0x8000];
    let mut modified = base.clone();
    modified[0] = b'Z';
    let plain = temp.child("base.sfc");
    let hack = temp.child("hack.sfc");
    let headered = temp.child("input.smc");
    fs::write(plain.path(), &base).expect("base");
    fs::write(hack.path(), &modified).expect("hack");
    fs::write(headered.path(), [vec![0_u8; 512], base].concat()).expect("headered");
    let source = temp.child("source.ips");
    create(plain.path(), hack.path(), source.path());

    let event = convert(
        headered.path(),
        &[source.path()],
        temp.child("out.bps").path(),
        0,
    );
    let warnings = event["details"]["warnings"].to_string();
    assert!(
        warnings.contains("patch header basis inferred as headerless"),
        "{event}"
    );
}

#[test]
fn byte_order_guess_advice_names_no_missing_flag() {
    let temp = setup_temp_dir();
    let mut base = pseudo_random_bytes(0x8000, 17);
    base[..4].copy_from_slice(&[0x37, 0x80, 0x40, 0x12]);
    let mut modified = base.clone();
    modified[0x2000..0x2004].copy_from_slice(b"EDIT");
    let original = temp.child("game.v64");
    let hack = temp.child("hack.v64");
    fs::write(original.path(), &base).expect("original");
    fs::write(hack.path(), &modified).expect("hack");
    let source = temp.child("source.ips");
    create(original.path(), hack.path(), source.path());

    let event = convert(
        original.path(),
        &[source.path()],
        temp.child("out.bps").path(),
        0,
    );
    let warnings = event["details"]["warnings"].to_string();
    assert!(
        warnings.contains("apply the patch with `patch apply`"),
        "{event}"
    );
    assert!(!event.to_string().contains("--n64-byte-order"), "{event}");
}

/// The bytes of a z64 ROM as its v64 dump stores them.
fn v64_order(z64: &[u8]) -> Vec<u8> {
    z64.chunks_exact(2)
        .flat_map(|pair| [pair[1], pair[0]])
        .collect()
}

#[test]
fn reports_an_inferred_n64_byte_order_as_a_warning() {
    let temp = setup_temp_dir();
    let mut z64 = pseudo_random_bytes(0x8000, 19);
    z64[..4].copy_from_slice(&[0x80, 0x37, 0x12, 0x40]);
    let original = temp.child("game.v64");
    fs::write(original.path(), v64_order(&z64)).expect("ROM");
    // An IPS patch that writes the z64 magic names the order it was made for.
    let source = temp.child("source.ips");
    fs::write(source.path(), b"PATCH\0\0\0\0\x08\x80\x37\x12\x40EDITEOF").expect("patch");
    let output = temp.child("out.bps");

    let stdout = command_stdout(
        &[
            "patch",
            "create",
            "--original",
            &text(original.path()),
            "--patch",
            &text(source.path()),
            "--output",
            &text(output.path()),
            "--json",
        ],
        0,
    );
    let result: Value = serde_json::from_slice(&stdout).expect("JSON result");
    let warnings = result["details"]["warnings"].to_string();
    assert!(
        warnings.contains("patch N64 byte order inferred as big-endian"),
        "{result}"
    );
}

#[test]
fn byte_order_mismatch_advice_keeps_the_error_code() {
    let temp = setup_temp_dir();
    let mut z64 = pseudo_random_bytes(0x8000, 19);
    z64[..4].copy_from_slice(&[0x80, 0x37, 0x12, 0x40]);
    let original = temp.child("game.v64");
    fs::write(original.path(), v64_order(&z64)).expect("ROM");
    // A type 1 APS patch for the z64 dump of another ROM, so no byte order fits it.
    let mut patch = b"APS10\x01\0".to_vec();
    patch.extend([0; 50]); // description
    patch.push(1); // made from a non-v64 ROM
    patch.extend_from_slice(&z64[0x3C..0x3F]); // cart id and country
    patch.extend(z64[0x10..0x18].iter().map(|byte| !byte)); // CRC
    patch.extend([0; 5]);
    patch.extend(0x8000_u32.to_le_bytes());
    patch.extend(0x2000_u32.to_le_bytes());
    patch.extend(*b"\x04EDIT");
    let source = temp.child("source.aps");
    fs::write(source.path(), patch).expect("patch");

    let event = convert(
        original.path(),
        &[source.path()],
        temp.child("out.bps").path(),
        1,
    );
    assert!(
        label(&event).ends_with(
            "apply the patch with `patch apply` in big-endian order, then pass the result to \
             `patch create` as --modified [patch.checksum_mismatch]"
        ),
        "{event}"
    );
}

#[test]
fn refuses_patch_with_plan_in_real_and_dry_runs() {
    let temp = setup_temp_dir();
    let (original, modified) = rom_pair(&temp);
    let source = temp.child("source.ips");
    create(&original, &modified, source.path());
    let (original, modified) = (text(&original), text(&modified));
    let patch = text(source.path());
    let base = [
        "patch",
        "create",
        "--plan",
        "--original",
        &original,
        "--patch",
        &patch,
    ];
    for extra in [
        &[][..],
        &["--modified", &modified],
        &["--dry-run"],
        &["--modified", &modified, "--dry-run"],
    ] {
        let event = run(&[&base[..], extra].concat(), 2);
        assert!(
            label(&event).contains("--patch cannot be combined with --plan"),
            "{event}"
        );
    }
}

#[test]
fn a_patch_for_another_rom_writes_nothing() {
    let temp = setup_temp_dir();
    let (original, modified) = rom_pair(&temp);
    let source = temp.child("source.bps");
    let output = temp.child("converted.ips");
    create(&original, &modified, source.path());
    let wrong = temp.child("wrong.bin");
    fs::write(wrong.path(), pseudo_random_bytes(0x8000, 12)).expect("wrong ROM");

    let event = convert(wrong.path(), &[source.path()], output.path(), 1);
    assert_eq!(event["command"], "patch-create");
    assert_eq!(event["status"], "failed");
    assert!(label(&event).to_lowercase().contains("checksum"), "{event}");
    assert!(!output.path().exists());
}

#[test]
fn a_target_format_that_cannot_hold_the_change_fails() {
    let temp = setup_temp_dir();
    let (original, modified) = rom_pair(&temp);
    // The reverse patch shrinks the ROM, which PPF cannot record.
    let source = temp.child("shrink.bps");
    let output = temp.child("shrink.ppf");
    create(&modified, &original, source.path());
    let event = convert(&modified, &[source.path()], output.path(), 1);
    assert!(label(&event).contains("cannot shrink"), "{event}");
    assert!(!output.path().exists());
}

#[test]
fn refuses_inputs_it_cannot_convert() {
    let temp = setup_temp_dir();
    let (original, modified) = rom_pair(&temp);
    let source = temp.child("source.ips");
    let output = temp.child("out.bps");
    create(&original, &modified, source.path());

    let archive = temp.child("game.zip");
    run(
        &[
            "compress",
            &text(&original),
            "--output",
            &text(archive.path()),
        ],
        0,
    );
    let sheet = temp.child("game.cue");
    fs::write(sheet.path(), "FILE \"game.bin\" BINARY\n").expect("sheet");
    let dcp = temp.child("disc.dcp");
    fs::write(dcp.path(), b"dcp").expect("dcp");
    for (rom, patch, reason) in [
        (archive.path(), source.path(), "extract the ROM first"),
        (sheet.path(), source.path(), "pass the track file"),
        (original.as_path(), dcp.path(), "DCP patch"),
    ] {
        let (rom, patch, output_path) = (text(rom), text(patch), text(output.path()));
        let mut args = vec!["patch", "create", "--original", &rom, "--patch", &patch];
        args.extend(["--output", &output_path]);
        for dry_run in [false, true] {
            if dry_run {
                args.push("--dry-run");
            }
            let event = run(&args, 1);
            assert!(label(&event).contains(reason), "{reason}: {event}");
            assert!(!output.path().exists(), "{reason}");
        }
    }
}

#[test]
fn never_overwrites_the_source_patch() {
    let temp = setup_temp_dir();
    let (original, modified) = rom_pair(&temp);
    let source = temp.child("source.ips");
    create(&original, &modified, source.path());
    let before = fs::read(source.path()).expect("patch");
    let patch = text(source.path());
    let event = run(
        &[
            "patch",
            "create",
            "--original",
            &text(&original),
            "--patch",
            &patch,
            "--output",
            &patch,
            "--force",
        ],
        1,
    );
    assert!(label(&event).contains("same file"), "{event}");
    assert_eq!(fs::read(source.path()).expect("patch"), before);
}

#[test]
fn patch_conflicts_with_the_other_sources_in_real_and_dry_runs() {
    let temp = setup_temp_dir();
    let (original, modified) = rom_pair(&temp);
    let source = temp.child("source.ips");
    let output = temp.child("out.bps");
    create(&original, &modified, source.path());
    let (original, modified) = (text(&original), text(&modified));
    let (patch, output_path) = (text(source.path()), text(output.path()));
    let base = [
        "patch",
        "create",
        "--original",
        &original,
        "--patch",
        &patch,
        "--output",
        &output_path,
    ];
    for (extra, reason) in [
        (["--modified", modified.as_str()], "--modified"),
        (["--code", "AKE-LVS"], "--code or --cheat"),
        (["--cheat", "1"], "--code or --cheat"),
    ] {
        for dry_run in [false, true] {
            let mut args = base.to_vec();
            args.extend(extra);
            if dry_run {
                args.push("--dry-run");
            }
            let event = run(&args, 2);
            assert!(
                label(&event).contains(&format!("--patch cannot be combined with {reason}")),
                "{event}"
            );
        }
    }

    let mut dry = base.to_vec();
    dry.push("--dry-run");
    assert_eq!(run(&dry, 0)["status"], "succeeded");
    dry[5] = "missing.ips";
    assert_eq!(run(&dry, 1)["status"], "failed");
    assert!(!output.path().exists());
}
