use std::path::{Path, PathBuf};

use super::*;

fn task(index: usize, name: &str, is_dir: bool) -> LibarchiveExtractTask {
    let path = PathBuf::from(FileNameRule::default().clean_path(name));
    LibarchiveExtractTask {
        index,
        archive_name: name.to_string(),
        entry_path: name.to_string(),
        output_path: Path::new("out").join(&path),
        write_path: Path::new("out").join(&path),
        relative_path: path,
        is_dir,
        logical_bytes: Some(3),
        solid_block: None,
        decoder_bytes: None,
    }
}

fn clean(names: &[&str]) -> Vec<String> {
    let mut tasks: Vec<_> = names
        .iter()
        .enumerate()
        .map(|(index, name)| task(index, name.trim_end_matches('/'), name.ends_with('/')))
        .collect();
    separate_task_names(&mut tasks, Path::new("out"), FileNameRule::default());
    tasks
        .iter()
        .map(|task| {
            assert_eq!(task.output_path, Path::new("out").join(&task.relative_path));
            assert_eq!(task.write_path, task.output_path);
            task.relative_path.to_string_lossy().replace('\\', "/")
        })
        .collect()
}

#[test]
fn only_names_a_filesystem_refuses_change() {
    assert_eq!(
        clean(&["A: B/", "A: B/c?.bin", "A  b.bin", "CON", "X:y.bin"]),
        ["A - B", "A - B/c.bin", "A  b.bin", "CON_", "X - y.bin"]
    );
}

#[test]
fn names_that_become_the_same_stay_two_files() {
    assert_eq!(
        clean(&["a?.bin", "a*.bin", "A.BIN", "a|.bin"]),
        ["a (2).bin", "a (3).bin", "A.BIN", "a (4).bin"],
        "a name that was fine keeps it, whatever the order or letter case"
    );
    assert_eq!(
        clean(&["d?", "D/x.bin", "e?", "E/", "f?/", "f*/y.bin"]),
        ["d (2)", "D/x.bin", "e (2)", "E", "f", "f/y.bin"],
        "a file cannot take a folder's name, and folders merge"
    );
}

#[test]
fn one_name_held_twice_keeps_one_destination() {
    assert_eq!(clean(&["a?.bin", "a?.bin"]), ["a.bin", "a.bin"]);
}

#[test]
fn a_warning_names_one_renamed_file_and_counts_the_rest() {
    let rule = FileNameRule::default();
    let warn = |names: &[&str]| {
        let mut tasks: Vec<_> = names
            .iter()
            .enumerate()
            .map(|(index, name)| task(index, name, false))
            .collect();
        separate_task_names(&mut tasks, Path::new("out"), rule);
        renamed_files_warning(&tasks, rule)
    };
    assert_eq!(warn(&["a.bin", " b.bin"]), None);
    assert_eq!(
        warn(&["a:b.bin", "c.bin"]).as_deref(),
        Some(
            "renamed `a:b.bin` to `a - b.bin`, because Windows or an SD card would refuse the name"
        )
    );
    assert_eq!(
        warn(&["a:b.bin", "c?.bin"]).as_deref(),
        Some(
            "renamed 2 files whose names Windows or an SD card would refuse, such as `a:b.bin` to `a - b.bin`"
        )
    );
}

#[test]
fn references_follow_the_files_they_name() {
    let rule = FileNameRule::default();
    let mut tasks = [
        task(0, "disc/Game: A (Track 1).bin", false),
        task(1, "top?.bin", false),
    ];
    tasks[0].relative_path = PathBuf::from("disc/Numbered (2).bin");
    let files = ExtractedFiles::new(&tasks, rule);
    for (reference, expected) in [
        ("Game: A (Track 1).bin", "Numbered (2).bin"),
        ("./GAME: A (Track 1).BIN", "./Numbered (2).bin"),
        ("..\\top?.bin", "..\\top.bin"),
        ("s:b/track?.bin", "s - b/track.bin"),
        ("Packed: inside.bin", "Packed - inside.bin"),
        ("plain.bin", "plain.bin"),
        ("C:\\dump\\a?.bin", "C:\\dump\\a?.bin"),
        ("/dump/a?.bin", "/dump/a?.bin"),
        ("http://host/a?.bin", "http://host/a?.bin"),
    ] {
        assert_eq!(files.new_reference(reference, "disc", rule), expected);
    }
}

#[test]
fn a_playlist_keeps_its_comments_labels_and_line_ends() {
    let text = "\u{feff}#EXTM3U: ?\r\n  a:1.cue|Disc: 1\r\n\r\nb.cue\n c?.cue";
    let renamed = rename_references(Path::new("x.M3U"), text, |name| {
        FileNameRule::default().clean(name)
    });
    assert_eq!(
        renamed,
        "\u{feff}#EXTM3U: ?\r\n  a - 1.cue|Disc: 1\r\n\r\nb.cue\n c.cue"
    );
}

#[test]
fn a_file_does_not_take_a_cleaned_folder_name() {
    assert_eq!(clean(&["Art?/", "Art*"]), ["Art", "Art (2)"]);
}
