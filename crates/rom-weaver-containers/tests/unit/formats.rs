//! Unit coverage for the split-WBFS input checks and disc-header helpers in `src/formats.rs`.

use super::*;
use crate::test_support::TempDir;

/// A WBFS header declaring `sectors << shift` bytes, padded to `len` bytes.
fn wbfs_part(sectors: u32, shift: u8, len: usize) -> Vec<u8> {
    let mut bytes = vec![0; len];
    bytes[..4].copy_from_slice(b"WBFS");
    bytes[4..8].copy_from_slice(&sectors.to_be_bytes());
    bytes[8] = shift;
    bytes
}

fn write(dir: &TempDir, name: &str, bytes: &[u8]) -> PathBuf {
    let path = dir.join(name);
    std::fs::write(&path, bytes).expect("write fixture");
    path
}

#[test]
fn split_wbfs_parts_lists_the_consecutive_continuations() {
    let dir = TempDir::new("wbfs-parts");
    let first = write(&dir, "game.wbfs", b"first");
    let second = write(&dir, "game.wbf1", b"second");
    let third = write(&dir, "game.wbf2", b"third");
    write(&dir, "game.wbf4", b"after a gap");

    assert_eq!(split_wbfs_parts(&first), [second, third]);
}

#[test]
fn split_wbfs_parts_is_empty_for_other_extensions() {
    let dir = TempDir::new("wbfs-other");
    let other = write(&dir, "game.iso", b"disc");
    write(&dir, "game.is1", b"not a part");

    assert_eq!(split_wbfs_parts(&other), Vec::<PathBuf>::new());
}

#[test]
fn an_archive_output_needs_every_split_wbfs_part_on_disk() {
    let dir = TempDir::new("wbfs-inputs");
    let first = write(&dir, "game.wbfs", b"first");
    let second = write(&dir, "game.wbf1", b"second");

    let error = ensure_split_wbfs_inputs_complete(std::slice::from_ref(&first), "zip")
        .expect_err("the second part is missing from the inputs");
    let message = error.to_string();
    assert!(message.contains("split WBFS set"), "{message}");
    assert!(message.contains(&second.display().to_string()), "{message}");

    ensure_split_wbfs_inputs_complete(&[first.clone(), second], "zip")
        .expect("every part is an input");
    for format in ["rvz", "wbfs"] {
        ensure_split_wbfs_inputs_complete(std::slice::from_ref(&first), format)
            .expect("nod joins the parts itself");
    }
}

#[test]
fn a_wbfs_input_must_hold_the_size_its_header_declares() {
    let dir = TempDir::new("wbfs-header");
    // 4 sectors of 1 KiB.
    for (len, complete) in [(4095, false), (4096, true), (4097, true)] {
        let input = write(&dir, "game.wbfs", &wbfs_part(4, 10, len));
        let result = ensure_split_wbfs_inputs_complete(std::slice::from_ref(&input), "zip");
        assert_eq!(result.is_ok(), complete, "{len} bytes: {result:?}");
    }
}

#[test]
fn a_header_that_is_not_a_usable_wbfs_header_is_not_checked() {
    let dir = TempDir::new("wbfs-unchecked");
    let mut wrong_magic = wbfs_part(4, 10, 16);
    wrong_magic[..4].copy_from_slice(b"XXXX");
    for (label, bytes) in [
        ("other magic", wrong_magic),
        ("sector shift out of range", wbfs_part(4, 64, 16)),
    ] {
        let input = write(&dir, "game.wbfs", &bytes);
        ensure_split_wbfs_inputs_complete(std::slice::from_ref(&input), "zip")
            .unwrap_or_else(|error| panic!("{label}: {error}"));
    }
}

#[test]
fn the_declared_size_counts_every_part_given() {
    let dir = TempDir::new("wbfs-split-size");
    let first = write(&dir, "game.wbfs", &wbfs_part(300, 0, 100));
    let second = write(&dir, "game.wbf1", &[0; 100]);
    ensure_split_wbfs_inputs_complete(&[first.clone(), second.clone()], "zip")
        .expect_err("200 bytes of 300");

    write(&dir, "game.wbf1", &[0; 200]);
    ensure_split_wbfs_inputs_complete(&[first, second], "zip").expect("all 300 bytes");
}

#[test]
fn a_part_whose_name_differs_only_in_case_is_counted() {
    let dir = TempDir::new("wbfs-case");
    let first = write(&dir, "game.wbfs", &wbfs_part(200, 0, 100));
    // Not found next to the input as `game.wbf1` on a case-sensitive file system.
    let second = write(&dir, "game.WBF1", &[0; 100]);

    ensure_split_wbfs_inputs_complete(&[first, second], "zip").expect("both parts are given");
}

#[test]
fn same_file_path_compares_files_rather_than_spellings() {
    let dir = TempDir::new("same-file");
    let file = write(&dir, "a.bin", b"a");
    let other = write(&dir, "b.bin", b"b");

    assert!(same_file_path(&file, &dir.join(".").join("a.bin")));
    assert!(!same_file_path(&file, &other));
}

#[test]
fn disc_header_detection_needs_the_gamecube_magic() {
    let mut header = [0_u8; GAMECUBE_WII_DISC_HEADER_LEN];
    header[..6].copy_from_slice(b"GALE01");
    assert!(!is_gamecube_wii_disc_header(&header));

    header[0x1C..].copy_from_slice(&[0xC2, 0x33, 0x9F, 0x3D]);
    assert!(is_gamecube_wii_disc_header(&header));
}

#[test]
fn an_unknown_output_format_is_answered_with_the_known_ones() {
    let message = unregistered_output_format_message("rvzz");
    assert!(
        message.starts_with("requested output format is not registered; supported output formats"),
        "{message}"
    );
    assert!(message.contains(&supported_create_formats_text()));
    assert!(
        message.contains("did you mean") && message.contains("rvz"),
        "{message}"
    );
}
