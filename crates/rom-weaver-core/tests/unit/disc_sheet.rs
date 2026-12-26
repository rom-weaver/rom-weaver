use super::*;

#[test]
fn source_names_preserve_case_and_repeated_declarations() {
    let temp = assert_fs::TempDir::new().expect("temp");
    for (extension, kind, text) in [
        (
            "cue",
            DiscSheetKind::Cue,
            "FILE track.bin BINARY\nFILE TRACK.bin BINARY\nFILE track.bin BINARY\n",
        ),
        (
            "gdi",
            DiscSheetKind::Gdi,
            "3\n1 0 4 2048 track.bin 0\n2 10 4 2048 TRACK.bin 0\n3 20 4 2048 track.bin 0\n",
        ),
    ] {
        let path = temp.path().join(format!("disc.{extension}"));
        std::fs::write(&path, text).expect("sheet");
        assert_eq!(
            enumerate_disc_sheet_file_names(&path).expect("all sources"),
            ["track.bin", "TRACK.bin", "track.bin"]
        );
        let references = enumerate_disc_sheet_refs(&path).expect("logical references");
        assert_eq!(references.kind, kind);
        assert_eq!(references.sheet_path, path);
        assert_eq!(references.referenced_files, ["track.bin"]);
    }
}

#[test]
fn gdi_file_offsets_pair_each_track_name_with_its_offset_column() {
    let temp = assert_fs::TempDir::new().expect("temp");
    let path = temp.path().join("disc.gdi");
    std::fs::write(
        &path,
        "3\n1 0 4 2048 \"track 01.bin\" 0\n2 10 4 2048 track02.raw 2048\n3 20 4 2048 track03.bin bad\n",
    )
    .expect("sheet");
    assert_eq!(
        enumerate_gdi_file_offsets(&path).expect("offsets"),
        [
            ("track 01.bin".to_string(), 0),
            ("track02.raw".to_string(), 2048)
        ]
    );
}

#[test]
fn a_byte_order_mark_does_not_hide_the_first_line() {
    for (kind, text) in [
        (
            DiscSheetKind::Cue,
            "\u{feff}FILE a.bin BINARY\nFILE b.bin BINARY\n",
        ),
        (
            DiscSheetKind::Gdi,
            "\u{feff}2\n1 0 4 2352 a.bin 0\n2 600 0 2352 b.bin 0\n",
        ),
    ] {
        assert_eq!(
            parse_disc_sheet_refs_from_text(kind, text, "game").expect("parse"),
            ["a.bin", "b.bin"],
            "{kind:?}"
        );
    }
}
