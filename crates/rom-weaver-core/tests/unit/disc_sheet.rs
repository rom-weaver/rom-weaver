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

#[test]
fn token_ranges_skip_leading_space_and_leave_quotes_out() {
    let line = "  \"a b\" cd e";
    assert_eq!(disc_sheet_token_range(line, 1), Some((3..6, 7)));
    assert_eq!(disc_sheet_token_range(line, 7), Some((8..10, 10)));
    assert_eq!(disc_sheet_token_range(line, 10), Some((11..12, 12)));
    assert_eq!(disc_sheet_token_range(line, 12), None);
    assert_eq!(disc_sheet_token_range("a  ", 1), None);
    assert_eq!(disc_sheet_token_range("a \"open", 1), None);
}

#[test]
fn gdi_field_range_finds_each_column_and_none_past_the_last() {
    let line = "1 0 4 2352 \"track 01.bin\" 7";
    let field = |index| gdi_field_range(line, index).map(|range| &line[range]);
    assert_eq!(field(0), Some("1"));
    assert_eq!(field(3), Some("2352"));
    assert_eq!(field(4), Some("track 01.bin"));
    assert_eq!(field(5), Some("7"));
    assert_eq!(field(6), None);
}

#[test]
fn a_cue_reference_is_the_name_after_an_unquoted_file_keyword() {
    for (line, expected) in [
        ("FILE track.bin BINARY", Some("track.bin")),
        ("  file \"my track.bin\" BINARY", Some("my track.bin")),
        ("\"FILE\" track.bin BINARY", None),
        ("TRACK 01 MODE1/2352", None),
        ("FILE", None),
        ("", None),
    ] {
        let mut saw_gdi_header = false;
        assert_eq!(
            disc_sheet_reference_range(DiscSheetKind::Cue, line, &mut saw_gdi_header)
                .map(|range| &line[range]),
            expected,
            "{line:?}"
        );
        assert!(!saw_gdi_header);
    }
}

#[test]
fn a_gdi_reference_comes_only_after_the_track_count_line() {
    let mut saw_gdi_header = false;
    for (line, expected, header_after) in [
        ("  \n", None, false),
        ("1\n", None, true),
        ("\n", None, true),
        ("1 0 4 2352 track01.bin 0\n", Some("track01.bin"), true),
    ] {
        assert_eq!(
            disc_sheet_reference_range(DiscSheetKind::Gdi, line, &mut saw_gdi_header)
                .map(|range| &line[range]),
            expected,
            "{line:?}"
        );
        assert_eq!(saw_gdi_header, header_after, "{line:?}");
    }
}

#[test]
fn renaming_references_keeps_every_other_byte() {
    for (kind, text, expected) in [
        (
            DiscSheetKind::Cue,
            "\u{feff}REM x\r\nFILE a.bin BINARY\r\n  FILE \"b.bin\"  WAVE\n  TRACK 01 AUDIO",
            "\u{feff}REM x\r\nFILE \"new a.bin\" BINARY\r\n  FILE \"new b.bin\"  WAVE\n  TRACK 01 AUDIO",
        ),
        (
            DiscSheetKind::Gdi,
            "\n2\n1 0 4 2352 a.bin 0\n2  600 0 2352 \"b.bin\" 0\n",
            "\n2\n1 0 4 2352 \"new a.bin\" 0\n2  600 0 2352 \"new b.bin\" 0\n",
        ),
    ] {
        assert_eq!(
            rename_disc_sheet_references(kind, text, |name| format!("new {name}")),
            expected
        );
    }
    assert_eq!(
        rename_disc_sheet_references(DiscSheetKind::Cue, "FILE a.bin BINARY\n", |_| {
            "b.bin".to_string()
        }),
        "FILE b.bin BINARY\n"
    );
}
