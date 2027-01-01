use std::path::PathBuf;

use assert_fs::{TempDir, fixture::PathChild};

use crate::{CliApp, TrimSelection};

/// A selection whose only pattern picked a member of an opened archive.
fn reached_selection(select: &[String]) -> TrimSelection {
    let mut selection = TrimSelection::new(select);
    selection.opened_archive = true;
    assert!(selection.matcher.matches("game.gba"));
    selection
}

#[test]
fn a_selection_without_a_trimmable_rom_fails_only_for_a_lone_file() {
    let temp = TempDir::new().expect("temp dir");
    let select = ["*.gba".to_string()];
    let files = ["one.zip", "two.zip"].map(|name| {
        let path = temp.child(name).path().to_path_buf();
        std::fs::write(&path, b"archive").expect("fixture");
        path
    });
    let check = |inputs: &[PathBuf]| {
        CliApp::require_select_reached(&select, inputs, &[], reached_selection(&select))
    };

    let error = check(&files[..1]).expect_err("a lone file").to_string();
    assert!(error.contains("[trim.unsupported_input]"), "{error}");
    check(&files).expect("a batch");
    check(&[temp.path().to_path_buf()]).expect("a folder");
}
