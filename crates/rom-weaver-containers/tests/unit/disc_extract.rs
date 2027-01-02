//! Unit coverage for CHD disc-extraction track layouts and mode dispatch
//! (`src/chd/disc_extract.rs`).
//!
//! Focuses on pure helpers: the per-frame track router shared by the CD
//! single-bin/split-track/GD-ROM writers, sector-mode byte handling, and the
//! CD output-selection plan. None of these require a real CHD binary.

use rom_weaver_core::{ArchiveEntryKindFilter, OperationStatus};

use super::*;

/// Builds a `DiscTrack` with sane defaults; callers override only the fields
/// a given test cares about.
fn track(number: u32, mode: DiscTrackMode, frames: u32, pad_frames: u32) -> DiscTrack {
    DiscTrack {
        number,
        mode,
        file_path: PathBuf::from(format!("track{number}.bin")),
        memory_source: None,
        file_offset_bytes: 0,
        frames,
        pregap_frames: 0,
        postgap_frames: 0,
        pregap_has_data: false,
        has_subcode: false,
        pad_frames,
        align_pad_frames: 0,
        pgtype_track_mode: false,
        tail: None,
        swap_audio_on_read: false,
    }
}

fn extract_request(selections: Vec<&str>, split_bin: bool) -> ContainerExtractRequest {
    ContainerExtractRequest {
        source: PathBuf::from("game.chd"),
        selections: selections.into_iter().map(str::to_string).collect(),
        kind_filter: ArchiveEntryKindFilter::default(),
        out_dir: PathBuf::from("."),
        split_bin,
        ignore_common_files: false,
        overwrite: true,
        parent: None,
        containing_archive: None,
    }
}

// --- DiscFrameRouter: track offsets/sizes across multi-track layouts -------

#[test]
fn expected_frames_sums_and_saturates() {
    let tracks = [
        track(1, DiscTrackMode::Mode1, 100, 0),
        track(2, DiscTrackMode::Audio, 200, 0),
    ];
    assert_eq!(DiscFrameRouter::expected_frames(&tracks), 300);
    assert_eq!(DiscFrameRouter::expected_frames(&[]), 0);

    // Saturating add: two tracks each claiming u32::MAX frames must not wrap.
    let huge = [
        track(1, DiscTrackMode::Mode1, u32::MAX, 0),
        track(2, DiscTrackMode::Mode1, u32::MAX, 0),
    ];
    assert_eq!(
        DiscFrameRouter::expected_frames(&huge),
        u64::from(u32::MAX) * 2
    );
}

#[test]
fn route_frame_empty_track_list_is_immediately_finished() {
    let tracks: Vec<DiscTrack> = Vec::new();
    let mut router = DiscFrameRouter::new(&tracks);
    assert!(router.finished());
    assert_eq!(router.processed_frames(), 0);

    let frame = vec![0_u8; ChdContainerHandler::CD_FRAME_BYTES as usize];
    let mut emitted = 0;
    router
        .route_frame(&frame, |_, _, _| {
            emitted += 1;
            Ok(())
        })
        .unwrap();
    assert_eq!(emitted, 0, "no track to route into");
}

#[test]
fn route_frame_single_track_emits_trimmed_data_bytes() {
    // Mode1 trims each 2352-byte frame down to its 2048-byte data payload.
    let tracks = [track(1, DiscTrackMode::Mode1, 2, 0)];
    let mut router = DiscFrameRouter::new(&tracks);

    let mut frame = vec![0xAA_u8; ChdContainerHandler::CD_FRAME_BYTES as usize];
    frame[0] = 0x11;

    let mut seen = Vec::new();
    router
        .route_frame(&frame, |index, track, data| {
            seen.push((index, track.number, data.len(), data[0]));
            Ok(())
        })
        .unwrap();
    assert_eq!(seen, vec![(0, 1, 2048, 0x11)]);
    assert_eq!(router.processed_frames(), 1);
    assert!(!router.finished());

    router.route_frame(&frame, |_, _, _| Ok(())).unwrap();
    assert_eq!(router.processed_frames(), 2);
    assert!(router.finished(), "both data frames consumed");
}

#[test]
fn route_frame_pad_frames_are_silently_consumed() {
    // 3 data frames + 2 pad frames = 5 total; only the first 3 calls reach `emit`.
    let tracks = [track(1, DiscTrackMode::Mode1Raw, 5, 2)];
    let mut router = DiscFrameRouter::new(&tracks);
    let frame = vec![0_u8; ChdContainerHandler::CD_FRAME_BYTES as usize];

    let mut emit_count = 0;
    for _ in 0..5 {
        assert!(!router.finished());
        router
            .route_frame(&frame, |_, _, _| {
                emit_count += 1;
                Ok(())
            })
            .unwrap();
    }
    assert_eq!(emit_count, 3, "only data frames reach the emit callback");
    assert_eq!(router.processed_frames(), 5);
    assert!(router.finished());
}

#[test]
fn route_frame_advances_across_tracks_including_a_zero_frame_track() {
    let tracks = [
        track(1, DiscTrackMode::Mode1, 1, 0),
        // A degenerate zero-length track: nothing to consume, so the router
        // must skip straight past it without desyncing frame accounting.
        track(2, DiscTrackMode::Mode1, 0, 0),
        track(3, DiscTrackMode::Audio, 1, 0),
    ];
    let mut router = DiscFrameRouter::new(&tracks);
    let frame = vec![0_u8; ChdContainerHandler::CD_FRAME_BYTES as usize];

    let mut track_numbers = Vec::new();
    for _ in 0..2 {
        router
            .route_frame(&frame, |_, track, _| {
                track_numbers.push(track.number);
                Ok(())
            })
            .unwrap();
    }
    assert_eq!(track_numbers, vec![1, 3]);
    assert_eq!(router.processed_frames(), 2);
    assert!(router.finished());
}

#[test]
fn route_frame_is_a_no_op_once_finished() {
    let tracks = [track(1, DiscTrackMode::Mode1, 1, 0)];
    let mut router = DiscFrameRouter::new(&tracks);
    let frame = vec![0_u8; ChdContainerHandler::CD_FRAME_BYTES as usize];
    router.route_frame(&frame, |_, _, _| Ok(())).unwrap();
    assert!(router.finished());

    // Extra frames after the layout is exhausted (e.g. trailing CHD padding)
    // must not panic or re-invoke emit.
    let mut emitted_again = false;
    router
        .route_frame(&frame, |_, _, _| {
            emitted_again = true;
            Ok(())
        })
        .unwrap();
    assert!(!emitted_again);
    assert_eq!(router.processed_frames(), 1);
}

// --- Sector-mode data-byte handling ----------------------------------------

#[test]
fn data_bytes_matches_each_track_mode() {
    assert_eq!(DiscTrackMode::Mode1.data_bytes(), 2048);
    assert_eq!(DiscTrackMode::Mode2Form1.data_bytes(), 2048);
    assert_eq!(DiscTrackMode::Mode2.data_bytes(), 2336);
    assert_eq!(DiscTrackMode::Mode2FormMix.data_bytes(), 2336);
    assert_eq!(DiscTrackMode::Mode2Form2.data_bytes(), 2324);
    assert_eq!(DiscTrackMode::Mode1Raw.data_bytes(), 2352);
    assert_eq!(DiscTrackMode::Mode2Raw.data_bytes(), 2352);
    assert_eq!(DiscTrackMode::Audio.data_bytes(), 2352);
}

#[test]
fn cook_disc_frame_payload_swaps_only_audio_bytes() {
    let audio = track(1, DiscTrackMode::Audio, 1, 0);
    let data = [0x11_u8, 0x22, 0x33, 0x44];
    let cooked = cook_disc_frame_payload(&audio, &data);
    assert_eq!(cooked.as_ref(), &[0x22, 0x11, 0x44, 0x33]);
    assert!(matches!(cooked, std::borrow::Cow::Owned(_)));

    let data_track = track(1, DiscTrackMode::Mode1, 1, 0);
    let cooked = cook_disc_frame_payload(&data_track, &data);
    assert_eq!(cooked.as_ref(), &data);
    // Non-audio tracks pass through the original slice with no copy.
    assert!(matches!(cooked, std::borrow::Cow::Borrowed(_)));
}

#[test]
fn swap_audio_bytes_only_affects_audio_mode() {
    let mut buf = [0x11_u8, 0x22, 0x33, 0x44, 0x55];
    DiscTrackMode::Audio.swap_audio_bytes(&mut buf);
    // Trailing odd byte is left untouched by `chunks_exact_mut(2)`.
    assert_eq!(buf, [0x22, 0x11, 0x44, 0x33, 0x55]);

    let mut untouched = [0x11_u8, 0x22, 0x33, 0x44];
    DiscTrackMode::Mode1.swap_audio_bytes(&mut untouched);
    assert_eq!(untouched, [0x11, 0x22, 0x33, 0x44]);
}

// --- DiscLayout track-offset/size math --------------------------------------

#[test]
fn logical_bytes_sums_track_frame_sizes() {
    let layout = DiscLayout {
        kind: DiscKind::CdRom,
        tracks: vec![
            track(1, DiscTrackMode::Mode1, 10, 0),
            track(2, DiscTrackMode::Audio, 20, 0),
        ],
    };
    assert_eq!(
        layout.logical_bytes().unwrap(),
        30 * u64::from(ChdContainerHandler::CD_FRAME_BYTES)
    );
}

#[test]
fn logical_bytes_succeeds_for_track_sizes_near_u32_max() {
    // Neither the per-track multiply nor the running-total add can actually
    // overflow u64 here: `u32::MAX as u64 * CD_FRAME_BYTES` is ~1.05e13, and
    // even summing several such tracks stays far below u64::MAX (~1.8e19) -
    // reaching that would take on the order of a million tracks, not a
    // realistic test fixture. This asserts the near-the-u32-boundary case
    // that `checked_mul`/`checked_add` guard against a false positive on,
    // not the overflow path itself (`logical_bytes` returns `Err` via
    // `checked_add`/`checked_mul`; it never saturates).
    let layout = DiscLayout {
        kind: DiscKind::CdRom,
        tracks: vec![track(1, DiscTrackMode::Mode1, u32::MAX, 0)],
    };
    let two_huge_tracks = DiscLayout {
        kind: DiscKind::CdRom,
        tracks: vec![
            track(1, DiscTrackMode::Mode1, u32::MAX, 0),
            track(2, DiscTrackMode::Mode1, u32::MAX, 0),
        ],
    };
    assert!(layout.logical_bytes().is_ok());
    assert!(two_huge_tracks.logical_bytes().is_ok());
}

#[test]
fn apply_cd_track_padding_rounds_up_to_four_frame_boundary() {
    let mut layout = DiscLayout {
        kind: DiscKind::CdRom,
        tracks: vec![
            track(1, DiscTrackMode::Mode1, 10, 0), // 10 -> pad 2 -> 12
            track(2, DiscTrackMode::Audio, 12, 0), // already aligned -> pad 0
            track(3, DiscTrackMode::Mode1, 1, 0),  // 1 -> pad 3 -> 4
        ],
    };
    layout.apply_cd_track_padding();
    assert_eq!(
        (layout.tracks[0].frames, layout.tracks[0].pad_frames),
        (12, 2)
    );
    assert_eq!(
        (layout.tracks[1].frames, layout.tracks[1].pad_frames),
        (12, 0)
    );
    assert_eq!(
        (layout.tracks[2].frames, layout.tracks[2].pad_frames),
        (4, 3)
    );
}

#[test]
fn apply_cd_track_padding_aligns_gd_rom_tracks_on_top_of_explicit_pad() {
    // chdman aligns every GD track to 4 frames; the explicit PAD frames are kept
    // and the alignment tail is tracked separately so metadata can omit it.
    let mut layout = DiscLayout {
        kind: DiscKind::GdRom,
        tracks: vec![
            track(1, DiscTrackMode::Mode1, 10, 6),
            track(2, DiscTrackMode::Mode1, 8, 0),
        ],
    };
    layout.apply_cd_track_padding();
    assert_eq!(layout.tracks[0].frames, 12);
    assert_eq!(layout.tracks[0].pad_frames, 8);
    assert_eq!(layout.tracks[0].align_pad_frames, 2);
    assert_eq!(layout.tracks[1].frames, 8);
    assert_eq!(layout.tracks[1].pad_frames, 0);
    assert_eq!(layout.tracks[1].align_pad_frames, 0);
}

// --- CD selection plan: single-bin vs split-track mode dispatch -------------

#[test]
fn plan_cd_selection_uses_single_bin_when_modes_match_and_not_forced_split() {
    let handler = ChdContainerHandler;
    let layout = DiscLayout {
        kind: DiscKind::CdRom,
        tracks: vec![
            track(1, DiscTrackMode::Mode1, 10, 0),
            track(2, DiscTrackMode::Mode1, 10, 0),
        ],
    };
    let request = extract_request(vec![], false);
    let plan = handler
        .plan_cd_selection(&layout, &request, "game")
        .unwrap();
    assert!(plan.single_bin);
    assert!(plan.write_single_bin);
    assert!(plan.split_track_names.is_empty());
}

#[test]
fn plan_cd_selection_merges_tracks_with_different_sector_sizes_like_chdman() {
    let handler = ChdContainerHandler;
    let layout = DiscLayout {
        kind: DiscKind::CdRom,
        tracks: vec![
            track(1, DiscTrackMode::Mode1, 10, 0),
            track(2, DiscTrackMode::Audio, 10, 0),
        ],
    };
    let request = extract_request(vec![], false);
    let plan = handler
        .plan_cd_selection(&layout, &request, "game")
        .unwrap();
    // chdman `extractcd` writes one bin even when the sector sizes differ.
    assert!(plan.single_bin, "mixed sector sizes still share one .bin");
    assert!(plan.write_single_bin);
    assert!(plan.split_track_names.is_empty());
}

#[test]
fn plan_cd_selection_honors_explicit_split_bin_request() {
    let handler = ChdContainerHandler;
    // Uniform track modes would normally use a single bin, but `split_bin`
    // forces per-track output.
    let layout = DiscLayout {
        kind: DiscKind::CdRom,
        tracks: vec![
            track(1, DiscTrackMode::Mode1, 10, 0),
            track(2, DiscTrackMode::Mode1, 10, 0),
        ],
    };
    let request = extract_request(vec![], true);
    let plan = handler
        .plan_cd_selection(&layout, &request, "game")
        .unwrap();
    assert!(!plan.single_bin);
    assert_eq!(plan.split_track_names.len(), 2);
}

#[test]
fn plan_cd_selection_filters_to_a_specific_track_selection() {
    let handler = ChdContainerHandler;
    let layout = DiscLayout {
        kind: DiscKind::CdRom,
        tracks: vec![
            track(1, DiscTrackMode::Mode1, 10, 0),
            track(2, DiscTrackMode::Audio, 10, 0),
        ],
    };
    let track_two_name = handler.track_output_name("game", 2);
    let request = extract_request(vec![track_two_name.as_str()], true);
    let plan = handler
        .plan_cd_selection(&layout, &request, "game")
        .unwrap();
    assert!(plan.selection_requested);
    assert!(!plan.write_cue, "the cue itself was not selected");
    assert_eq!(plan.write_split_tracks, vec![false, true]);
}

#[test]
fn plan_cd_selection_rejects_a_selection_matching_nothing() {
    let handler = ChdContainerHandler;
    let layout = DiscLayout {
        kind: DiscKind::CdRom,
        tracks: vec![track(1, DiscTrackMode::Mode1, 10, 0)],
    };
    let request = extract_request(vec!["nonexistent-track.bin"], false);
    let err = match handler.plan_cd_selection(&layout, &request, "game") {
        Ok(_) => panic!("expected a selection-mismatch error"),
        Err(err) => err,
    };
    assert!(matches!(err, RomWeaverError::Validation(_)));
}

#[test]
fn track_output_name_formats_with_track_number() {
    let handler = ChdContainerHandler;
    assert_eq!(handler.track_output_name("Sonic", 3), "Sonic (Track 3).bin");
}

// --- Cue / gdi sheet parsing ------------------------------------------------

/// Per-test scratch directory. The label keeps parallel tests from sharing a
/// path; the guard removes the tree when the test ends, even on panic.
fn scratch_dir(label: &str) -> crate::test_support::TempPath {
    let dir = crate::test_support::TempPath::new(std::env::temp_dir().join(format!(
        "rw-chd-disc-extract-{}-{label}",
        std::process::id()
    )));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).expect("create scratch dir");
    dir
}

fn write_file(dir: &Path, name: &str, bytes: &[u8]) -> PathBuf {
    let path = dir.join(name);
    fs::write(&path, bytes).expect("write fixture file");
    path
}

/// `frames` raw 2352-byte CD frames with a per-frame marker byte so track
/// offsets are distinguishable in round-trip assertions.
fn raw_frames(frames: usize) -> Vec<u8> {
    let mut bytes = vec![0_u8; frames * 2352];
    for (index, chunk) in bytes.chunks_mut(2352).enumerate() {
        chunk[0] = (index % 251) as u8;
    }
    bytes
}

#[test]
fn parse_cue_file_resolves_track_offsets_and_applies_cd_padding() {
    let dir = scratch_dir("cue-basic");
    write_file(&dir, "game.bin", &raw_frames(15));
    let cue = write_file(
        &dir,
        "game.cue",
        concat!(
            "REM GENRE Action\n",
            "TITLE \"Some Game\"\n",
            "PERFORMER \"Nobody\"\n",
            "CATALOG 0000000000000\n",
            "FILE \"game.bin\" BINARY\n",
            "  TRACK 01 MODE1/2352\n",
            "    INDEX 01 00:00:00\n",
            "  TRACK 02 AUDIO\n",
            "    ISRC ABCDE0000000\n",
            "    INDEX 01 00:00:10\n",
        )
        .as_bytes(),
    );

    let handler = ChdContainerHandler;
    let layout = handler.parse_cue_file(&cue).expect("parse cue");
    assert_eq!(layout.kind, DiscKind::CdRom);
    assert_eq!(layout.tracks.len(), 2);

    let first = &layout.tracks[0];
    assert_eq!(first.number, 1);
    assert_eq!(first.mode, DiscTrackMode::Mode1Raw);
    assert_eq!(first.file_offset_bytes, 0);
    // 10 data frames rounded up to the 4-frame CD boundary.
    assert_eq!((first.frames, first.pad_frames), (12, 2));
    assert!(first.swap_audio_on_read, "BINARY cue files store audio LE");

    let second = &layout.tracks[1];
    assert_eq!(second.number, 2);
    assert_eq!(second.mode, DiscTrackMode::Audio);
    assert_eq!(second.file_offset_bytes, 10 * 2352);
    assert_eq!((second.frames, second.pad_frames), (8, 3));
    assert_eq!(second.pregap_frames, 0);
    assert!(!second.pregap_has_data);

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn parse_cue_file_reads_motorola_files_without_audio_swapping() {
    let dir = scratch_dir("cue-motorola");
    write_file(&dir, "game.bin", &raw_frames(4));
    let cue = write_file(
        &dir,
        "game.cue",
        b"FILE \"game.bin\" MOTOROLA\n  TRACK 01 AUDIO\n    INDEX 01 00:00:00\n",
    );

    let layout = ChdContainerHandler.parse_cue_file(&cue).expect("parse cue");
    assert!(
        !layout.tracks[0].swap_audio_on_read,
        "MOTOROLA cue files already store audio big-endian"
    );

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn parse_cue_file_keeps_pregap_and_postgap_directives() {
    let dir = scratch_dir("cue-gaps");
    write_file(&dir, "game.bin", &raw_frames(15));
    let cue = write_file(
        &dir,
        "game.cue",
        concat!(
            "FILE \"game.bin\" BINARY\n",
            "  TRACK 01 MODE1/2352\n",
            "    INDEX 01 00:00:00\n",
            "  TRACK 02 AUDIO\n",
            "    PREGAP 00:00:02\n",
            "    INDEX 01 00:00:10\n",
            "    POSTGAP 00:00:03\n",
        )
        .as_bytes(),
    );

    let layout = ChdContainerHandler.parse_cue_file(&cue).expect("parse cue");
    let second = &layout.tracks[1];
    assert_eq!(second.pregap_frames, 2);
    assert_eq!(second.postgap_frames, 3);
    assert!(
        !second.pregap_has_data,
        "a PREGAP directive declares silence, not stored frames"
    );

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn parse_cue_file_treats_index_00_as_a_pregap_with_data() {
    let dir = scratch_dir("cue-index00");
    write_file(&dir, "game.bin", &raw_frames(12));
    let cue = write_file(
        &dir,
        "game.cue",
        concat!(
            "FILE \"game.bin\" BINARY\n",
            "  TRACK 01 MODE1/2352\n",
            "    INDEX 01 00:00:00\n",
            "  TRACK 02 AUDIO\n",
            "    INDEX 00 00:00:08\n",
            "    INDEX 01 00:00:10\n",
        )
        .as_bytes(),
    );

    let layout = ChdContainerHandler.parse_cue_file(&cue).expect("parse cue");
    // Track 1 ends where track 2's INDEX 00 begins, not at its INDEX 01.
    assert_eq!(layout.tracks[0].frames, 8);
    let second = &layout.tracks[1];
    assert_eq!(second.file_offset_bytes, 8 * 2352);
    assert_eq!(second.pregap_frames, 2);
    assert!(second.pregap_has_data);

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn parse_cue_file_reads_the_first_track_of_each_file_from_the_file_start() {
    // chdman ignores the INDEX times of a file's first track when placing its
    // data: the whole file is the track and the pregap is `INDEX 01 - INDEX 00`.
    let dir = scratch_dir("cue-first-in-file");
    write_file(&dir, "track01.bin", &raw_frames(8));
    write_file(&dir, "track02.bin", &raw_frames(10));
    let cue = write_file(
        &dir,
        "game.cue",
        concat!(
            "FILE \"track01.bin\" BINARY\n",
            "  TRACK 01 MODE1/2352\n",
            "    INDEX 01 00:00:00\n",
            "FILE \"track02.bin\" BINARY\n",
            "  TRACK 02 AUDIO\n",
            "    INDEX 00 00:00:05\n",
            "    INDEX 01 00:00:07\n",
        )
        .as_bytes(),
    );

    let layout = ChdContainerHandler.parse_cue_file(&cue).expect("parse cue");
    let second = &layout.tracks[1];
    assert_eq!(second.file_offset_bytes, 0);
    assert_eq!(second.frames - second.align_pad_frames, 10);
    assert_eq!(second.pregap_frames, 2);
    assert!(second.pregap_has_data);

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn gd_cue_index00_pregap_moves_onto_the_previous_track() {
    // chdman files a GD cue track's pregap frames under the end of the previous
    // track: the hunk stream is unchanged, the boundary moves.
    let dir = scratch_dir("gd-cue-pregap-move");
    write_file(&dir, "track01.bin", &raw_frames(6));
    write_file(&dir, "track02.bin", &raw_frames(9));
    write_file(&dir, "track03.bin", &raw_frames(8));
    let cue = write_file(
        &dir,
        "game.cue",
        concat!(
            "REM SINGLE-DENSITY AREA\n",
            "FILE \"track01.bin\" BINARY\n",
            "  TRACK 01 MODE1/2352\n",
            "    INDEX 01 00:00:00\n",
            "FILE \"track02.bin\" BINARY\n",
            "  TRACK 02 AUDIO\n",
            "    INDEX 00 00:00:00\n",
            "    INDEX 01 00:00:03\n",
            "REM HIGH-DENSITY AREA\n",
            "FILE \"track03.bin\" BINARY\n",
            "  TRACK 03 MODE1/2352\n",
            "    INDEX 00 00:00:00\n",
            "    INDEX 01 00:00:02\n",
        )
        .as_bytes(),
    );

    let layout = ChdContainerHandler
        .parse_disc_input(&cue)
        .expect("parse gd cue");
    let [first, second, third] = &layout.tracks[..] else {
        panic!("expected three tracks");
    };
    // Track 2's 3 pregap frames end track 1; track 3's 2 end track 2.
    assert_eq!(first.frames - first.align_pad_frames, 9);
    assert_eq!(first.tail.as_ref().map(|tail| tail.frames), Some(3));
    assert_eq!(second.file_offset_bytes, 3 * 2352);
    assert_eq!(second.frames - second.align_pad_frames, 45_000 - 9);
    assert_eq!(second.tail.as_ref().map(|tail| tail.frames), Some(2));
    assert_eq!(third.file_offset_bytes, 2 * 2352);
    assert_eq!(third.frames - third.align_pad_frames, 6);
    for track in &layout.tracks {
        assert_eq!(track.pregap_frames, 0);
        assert!(!track.pregap_has_data);
    }

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn parse_cue_file_accepts_a_wave_audio_track() {
    let dir = scratch_dir("cue-wave");
    write_file(&dir, "game.bin", &raw_frames(4));
    write_file(&dir, "track02.wav", &pcm_wave_bytes(3));
    let cue = write_file(
        &dir,
        "game.cue",
        concat!(
            "FILE \"game.bin\" BINARY\n",
            "  TRACK 01 MODE1/2352\n",
            "    INDEX 01 00:00:00\n",
            "FILE \"track02.wav\" WAVE\n",
            "  TRACK 02 AUDIO\n",
            "    INDEX 01 00:00:00\n",
        )
        .as_bytes(),
    );

    let layout = ChdContainerHandler.parse_cue_file(&cue).expect("parse cue");
    let second = &layout.tracks[1];
    assert_eq!(second.mode, DiscTrackMode::Audio);
    // The WAVE data chunk starts after the 12-byte RIFF header, the 24-byte
    // fmt chunk, and the 8-byte data chunk header.
    assert_eq!(second.file_offset_bytes, 44);
    assert_eq!(second.frames, 4, "3 data frames padded to the CD boundary");
    assert_eq!(second.pad_frames, 1);

    let _ = fs::remove_dir_all(&dir);
}

/// A minimal 44.1 kHz 16-bit stereo PCM WAVE file holding `frames` CD frames.
fn pcm_wave_bytes(frames: usize) -> Vec<u8> {
    let data_len = frames * 2352;
    let mut bytes = Vec::new();
    bytes.extend_from_slice(b"RIFF");
    bytes.extend_from_slice(&(36 + data_len as u32).to_le_bytes());
    bytes.extend_from_slice(b"WAVE");
    bytes.extend_from_slice(b"fmt ");
    bytes.extend_from_slice(&16_u32.to_le_bytes());
    bytes.extend_from_slice(&1_u16.to_le_bytes()); // PCM
    bytes.extend_from_slice(&2_u16.to_le_bytes()); // stereo
    bytes.extend_from_slice(&44_100_u32.to_le_bytes());
    bytes.extend_from_slice(&176_400_u32.to_le_bytes());
    bytes.extend_from_slice(&4_u16.to_le_bytes()); // block align
    bytes.extend_from_slice(&16_u16.to_le_bytes()); // bits per sample
    bytes.extend_from_slice(b"data");
    bytes.extend_from_slice(&(data_len as u32).to_le_bytes());
    bytes.resize(bytes.len() + data_len, 0);
    bytes
}

#[test]
fn parse_cue_file_rejects_a_wave_file_backing_a_data_track() {
    let dir = scratch_dir("cue-wave-data");
    write_file(&dir, "track01.wav", &pcm_wave_bytes(2));
    let cue = write_file(
        &dir,
        "game.cue",
        b"FILE \"track01.wav\" WAVE\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n",
    );

    let err = ChdContainerHandler
        .parse_cue_file(&cue)
        .expect_err("a WAVE file cannot back a data track");
    assert!(
        err.to_string().contains("WAVE file for non-audio track"),
        "unexpected error: {err}"
    );

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn parse_cue_file_rejects_malformed_sheets() {
    let dir = scratch_dir("cue-errors");
    write_file(&dir, "game.bin", &raw_frames(4));
    write_file(&dir, "odd.bin", &[0_u8; 2353]);
    let handler = ChdContainerHandler;
    let cue = dir.join("game.cue");

    let cases: [(&str, &str); 18] = [
        ("FILE\n", "invalid FILE entry"),
        ("FILE \"game.bin\"\n", "missing FILE type"),
        (
            "FILE \"game.bin\" AIFF\n",
            "accepts BINARY, MOTOROLA, and WAVE files",
        ),
        (
            "  TRACK 01 MODE1/2352\n",
            "TRACK entry appeared before FILE",
        ),
        ("FILE \"game.bin\" BINARY\n  TRACK\n", "invalid TRACK entry"),
        (
            "FILE \"game.bin\" BINARY\n  TRACK 01\n",
            "missing TRACK type",
        ),
        (
            "FILE \"game.bin\" BINARY\n  TRACK xx MODE1/2352\n",
            "invalid TRACK number `xx`",
        ),
        (
            "FILE \"game.bin\" BINARY\n  TRACK 01 MODE9\n",
            "unsupported disc track type",
        ),
        (
            "FILE \"game.bin\" BINARY\n    INDEX 01 00:00:00\n",
            "INDEX entry appeared before TRACK",
        ),
        (
            "FILE \"game.bin\" BINARY\n  TRACK 01 MODE1/2352\n    INDEX\n",
            "invalid INDEX entry",
        ),
        (
            "FILE \"game.bin\" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01\n",
            "missing INDEX time",
        ),
        (
            "FILE \"game.bin\" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 02 00:00:00\n",
            "accepts INDEX 00 and INDEX 01",
        ),
        (
            "FILE \"game.bin\" BINARY\n    PREGAP 00:00:02\n",
            "PREGAP entry appeared before TRACK",
        ),
        (
            "FILE \"game.bin\" BINARY\n    POSTGAP 00:00:02\n",
            "POSTGAP entry appeared before TRACK",
        ),
        ("WOMBAT 1\n", "unsupported directive `WOMBAT`"),
        ("REM nothing at all\n\n", "did not define any tracks"),
        (
            "FILE \"game.bin\" BINARY\n  TRACK 01 MODE1/2352\n",
            "is missing INDEX 01",
        ),
        (
            concat!(
                "FILE \"game.bin\" BINARY\n",
                "  TRACK 01 MODE1/2352\n",
                "    PREGAP 00:00:01\n",
                "    INDEX 00 00:00:00\n",
                "    INDEX 01 00:00:01\n",
            ),
            "uses both INDEX 00 and PREGAP",
        ),
    ];

    for (body, expected) in cases {
        fs::write(&cue, body).expect("write cue");
        let err = match handler.parse_cue_file(&cue) {
            Ok(_) => panic!("expected an error for cue body {body:?}"),
            Err(err) => err,
        };
        assert!(
            err.to_string().contains(expected),
            "cue body {body:?} produced {err}"
        );
    }

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn parse_cue_file_rejects_inconsistent_track_geometry() {
    let dir = scratch_dir("cue-geometry");
    write_file(&dir, "game.bin", &raw_frames(4));
    write_file(&dir, "odd.bin", &[0_u8; 2353]);
    let handler = ChdContainerHandler;
    let cue = dir.join("game.cue");

    let cases: [(&str, &str); 3] = [
        (
            "FILE \"game.bin\" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:10\n",
            "starts past the end of",
        ),
        (
            concat!(
                "FILE \"game.bin\" BINARY\n",
                "  TRACK 01 MODE1/2352\n",
                "    INDEX 01 00:00:02\n",
                "  TRACK 02 MODE1/2352\n",
                "    INDEX 01 00:00:00\n",
            ),
            "descending frame offsets",
        ),
        (
            "FILE \"odd.bin\" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n",
            "is not divisible by 2352 bytes",
        ),
    ];

    for (body, expected) in cases {
        fs::write(&cue, body).expect("write cue");
        let err = match handler.parse_cue_file(&cue) {
            Ok(_) => panic!("expected an error for cue body {body:?}"),
            Err(err) => err,
        };
        assert!(
            err.to_string().contains(expected),
            "cue body {body:?} produced {err}"
        );
    }

    let _ = fs::remove_dir_all(&dir);
}

// --- Disc-input auto-detection ---------------------------------------------

fn iso_root_record(extent: u32, data_len: u32, name: u8) -> [u8; 34] {
    let mut record = [0; 34];
    record[0] = 34;
    record[2..6].copy_from_slice(&extent.to_le_bytes());
    record[6..10].copy_from_slice(&extent.to_be_bytes());
    record[10..14].copy_from_slice(&data_len.to_le_bytes());
    record[14..18].copy_from_slice(&data_len.to_be_bytes());
    record[25] = 2;
    record[28..30].copy_from_slice(&1_u16.to_le_bytes());
    record[30..32].copy_from_slice(&1_u16.to_be_bytes());
    record[32] = 1;
    record[33] = name;
    record
}

fn iso_disc_track(bias: u32, signature: &[u8]) -> Vec<u8> {
    let mut bytes = vec![0; 24 * 2048];
    bytes[..signature.len()].copy_from_slice(signature);
    let root = iso_root_record(bias + 18, 2048, 0);
    let pvd = &mut bytes[16 * 2048..17 * 2048];
    pvd[0] = 1;
    pvd[1..6].copy_from_slice(b"CD001");
    pvd[6] = 1;
    pvd[80..84].copy_from_slice(&24_u32.to_le_bytes());
    pvd[84..88].copy_from_slice(&24_u32.to_be_bytes());
    pvd[128..130].copy_from_slice(&2048_u16.to_le_bytes());
    pvd[130..132].copy_from_slice(&2048_u16.to_be_bytes());
    pvd[156..190].copy_from_slice(&root);
    bytes[17 * 2048] = 255;
    bytes[17 * 2048 + 1..17 * 2048 + 6].copy_from_slice(b"CD001");
    bytes[17 * 2048 + 6] = 1;
    bytes[18 * 2048..18 * 2048 + 34].copy_from_slice(&root);
    bytes[18 * 2048 + 34..18 * 2048 + 68].copy_from_slice(&iso_root_record(bias + 18, 2048, 1));
    bytes
}

fn store_iso_sectors(cooked: &[u8], sector_bytes: usize, user_offset: usize) -> Vec<u8> {
    let mut bytes = vec![0; cooked.len() / 2048 * sector_bytes];
    for (source, sector) in cooked
        .chunks_exact(2048)
        .zip(bytes.chunks_exact_mut(sector_bytes))
    {
        sector[user_offset..user_offset + 2048].copy_from_slice(source);
    }
    bytes
}

#[test]
fn parse_disc_input_infers_unmarked_gd_from_biased_iso_root() {
    for (mode, sector_bytes, user_offset) in [
        ("MODE1/2048", 2048, 0),
        ("MODE1/2352", 2352, 16),
        ("MODE2/2048", 2048, 0),
        ("MODE2/2336", 2336, 8),
        ("MODE2/2352", 2352, 24),
    ] {
        let dir = scratch_dir(&format!("unmarked-gd-{sector_bytes}-{user_offset}"));
        write_file(&dir, "low.bin", &raw_frames(4));
        write_file(&dir, "audio.bin", &raw_frames(4));
        write_file(
            &dir,
            "high.bin",
            &store_iso_sectors(&iso_disc_track(45000, b""), sector_bytes, user_offset),
        );
        let body = format!(
            "FILE \"low.bin\" BINARY\nTRACK 01 MODE1/2352\nINDEX 01 00:00:00\n\
             FILE \"audio.bin\" BINARY\nTRACK 02 AUDIO\nINDEX 01 00:00:00\n\
             FILE \"high.bin\" BINARY\nTRACK 03 {mode}\nINDEX 01 00:00:00\n"
        );
        let cue = write_file(&dir, "game.cue", body.as_bytes());
        let inferred = ChdContainerHandler
            .parse_disc_input(&cue)
            .expect("parse unmarked GD cue");
        assert_eq!(inferred.kind, DiscKind::GdRom, "{mode}");
        assert_eq!(inferred.tracks[1].pad_frames, 45000 - 8, "{mode}");
        assert_eq!(
            ChdContainerHandler.infer_auto_create_mode_label(&cue),
            Some("gd")
        );
        let forced_cd = ChdContainerHandler
            .infer_create_kind_with_override(&cue, 0, ChdCreateModeOverride::Cd)
            .expect("explicit CD mode");
        assert_eq!(ChdContainerHandler::create_kind_label(&forced_cd), "cd");
        fs::write(
            &cue,
            body.replace("TRACK 03", "REM HIGH-DENSITY AREA\nTRACK 03"),
        )
        .expect("mark high-density track");
        let marked = ChdContainerHandler
            .parse_disc_input(&cue)
            .expect("parse marked GD cue");
        assert_eq!(inferred.tracks, marked.tracks, "{mode}");
    }
}

#[test]
fn parse_disc_input_infers_gd_at_resolved_offsets_and_pregaps() {
    for shared in [false, true] {
        for gap in [
            "INDEX 00 00:00:08\nINDEX 01 00:00:10",
            "PREGAP 00:00:02\nINDEX 01 00:00:08",
        ] {
            let dir = scratch_dir(&format!("gd-offset-{shared}-{}", gap.starts_with("INDEX")));
            let low = vec![0; 4 * 2048];
            let audio = raw_frames(4);
            let mut high = vec![0; 2 * 2048];
            high.extend_from_slice(&iso_disc_track(45000, b"SEGA SEGAKATANA "));
            let body = if shared {
                let mut all = low;
                all.extend_from_slice(&audio);
                all.extend_from_slice(&high);
                write_file(&dir, "all.bin", &all);
                format!(
                    "FILE \"all.bin\" BINARY\nTRACK 01 MODE1/2048\nINDEX 01 00:00:00\n\
                     TRACK 02 AUDIO\nINDEX 01 00:00:04\nTRACK 03 MODE1/2048\n{gap}\n"
                )
            } else {
                write_file(&dir, "low.bin", &low);
                write_file(&dir, "audio.bin", &audio);
                write_file(&dir, "high.bin", &high);
                format!(
                    "FILE \"low.bin\" BINARY\nTRACK 01 MODE1/2048\nINDEX 01 00:00:00\n\
                     FILE \"audio.bin\" BINARY\nTRACK 02 AUDIO\nINDEX 01 00:00:00\n\
                     FILE \"high.bin\" BINARY\nTRACK 03 MODE1/2048\n{gap}\n"
                )
            };
            let cue = write_file(&dir, "game.cue", body.as_bytes());
            let inferred = ChdContainerHandler
                .parse_disc_input(&cue)
                .expect("parse offset GD cue");
            assert_eq!(inferred.kind, DiscKind::GdRom, "shared={shared}, {gap}");
            assert_eq!(
                inferred.tracks[2].file_offset_bytes,
                if shared {
                    4 * 2048 + 4 * 2352 + 2 * 2048
                } else {
                    2 * 2048
                }
            );
            fs::write(
                &cue,
                body.replace("TRACK 03", "REM HIGH-DENSITY AREA\nTRACK 03"),
            )
            .expect("mark offset GD cue");
            let marked = ChdContainerHandler
                .parse_disc_input(&cue)
                .expect("parse marked offset cue");
            assert_eq!(inferred.tracks, marked.tracks);
        }
    }
}

#[test]
fn parse_disc_input_keeps_dreamcast_selfboot_and_saturn_cues_as_cd() {
    for (label, signature, bias) in [
        ("dreamcast", b"SEGA SEGAKATANA ".as_slice(), 0),
        ("dreamcast-session", b"SEGA SEGAKATANA ".as_slice(), 11700),
        ("saturn", b"SEGA SEGASATURN ".as_slice(), 0),
    ] {
        let dir = scratch_dir(label);
        write_file(&dir, "audio.bin", &raw_frames(4));
        write_file(
            &dir,
            "data.bin",
            &store_iso_sectors(&iso_disc_track(bias, signature), 2352, 16),
        );
        let cue = write_file(&dir, "game.cue", b"FILE \"audio.bin\" BINARY\nTRACK 01 AUDIO\nINDEX 01 00:00:00\nFILE \"data.bin\" BINARY\nTRACK 02 MODE1/2352\nINDEX 01 00:00:00\n");
        assert_eq!(
            ChdContainerHandler
                .parse_disc_input(&cue)
                .expect("parse CD control")
                .kind,
            DiscKind::CdRom,
            "{label}"
        );
        assert_eq!(
            ChdContainerHandler.infer_auto_create_mode_label(&cue),
            Some("cd"),
            "{label}"
        );
    }
}

#[test]
fn parse_disc_input_rejects_malformed_biased_iso_evidence() {
    for case in 0..12 {
        let dir = scratch_dir(&format!("gd-malformed-{case}"));
        let mut bytes = iso_disc_track(45000, b"SEGA SEGAKATANA ");
        let pvd_root = 16 * 2048 + 156;
        match case {
            0 => bytes[16 * 2048 + 6] = 2,
            1 => bytes[16 * 2048 + 129] = 0,
            2 => bytes[pvd_root] = 33,
            3 => bytes[pvd_root + 25] = 0,
            4 => bytes[pvd_root + 6] ^= 1,
            5 => bytes[pvd_root + 10..pvd_root + 18].copy_from_slice(&[0xff; 8]),
            6 => bytes[pvd_root + 2..pvd_root + 10].copy_from_slice(&[0xff; 8]),
            7 => bytes[18 * 2048..19 * 2048].fill(0),
            8 => bytes[18 * 2048 + 33] = 1,
            9 => bytes[18 * 2048 + 34 + 33] = 0,
            10 => bytes[pvd_root + 10..pvd_root + 18].fill(0),
            11 => bytes.truncate(18 * 2048),
            _ => unreachable!(),
        }
        write_file(&dir, "game.bin", &bytes);
        let cue = write_file(
            &dir,
            "game.cue",
            b"FILE \"game.bin\" BINARY\nTRACK 01 MODE1/2048\nINDEX 01 00:00:00\n",
        );
        assert_eq!(
            ChdContainerHandler
                .parse_disc_input(&cue)
                .expect("parse malformed ISO as CD")
                .kind,
            DiscKind::CdRom,
            "case {case}"
        );
    }
}

#[test]
fn parse_disc_input_bounds_iso_root_to_its_resolved_track() {
    let dir = scratch_dir("gd-root-track-boundary");
    write_file(&dir, "game.bin", &iso_disc_track(45000, b""));
    let cue = write_file(
        &dir,
        "game.cue",
        b"FILE \"game.bin\" BINARY\nTRACK 01 MODE1/2048\nINDEX 01 00:00:00\nTRACK 02 MODE1/2048\nINDEX 01 00:00:17\n",
    );
    assert_eq!(
        ChdContainerHandler
            .parse_disc_input(&cue)
            .expect("parse split root image")
            .kind,
        DiscKind::CdRom,
    );
}

#[test]
fn parse_disc_input_checks_the_entire_biased_root_extent() {
    for (sectors, kind) in [(6, DiscKind::GdRom), (7, DiscKind::CdRom)] {
        let dir = scratch_dir(&format!("gd-root-length-{sectors}"));
        let mut bytes = iso_disc_track(45000, b"");
        let root = iso_root_record(45018, sectors * 2048, 0);
        bytes[16 * 2048 + 156..16 * 2048 + 190].copy_from_slice(&root);
        bytes[18 * 2048..18 * 2048 + 34].copy_from_slice(&root);
        bytes[18 * 2048 + 34..18 * 2048 + 68].copy_from_slice(&iso_root_record(
            45018,
            sectors * 2048,
            1,
        ));
        write_file(&dir, "game.bin", &bytes);
        let cue = write_file(
            &dir,
            "game.cue",
            b"FILE \"game.bin\" BINARY\nTRACK 01 MODE1/2048\nINDEX 01 00:00:00\n",
        );
        assert_eq!(
            ChdContainerHandler
                .parse_disc_input(&cue)
                .expect("parse root extent boundary")
                .kind,
            kind,
            "{sectors} sectors"
        );
    }
}

#[test]
fn parse_disc_input_ignores_iso_shaped_audio_and_form2_tracks() {
    for (mode, sector_bytes, user_offset) in [("AUDIO", 2352, 16), ("MODE2/2324", 2324, 0)] {
        let dir = scratch_dir(&format!("gd-non-data-{sector_bytes}"));
        write_file(
            &dir,
            "game.bin",
            &store_iso_sectors(&iso_disc_track(45000, b""), sector_bytes, user_offset),
        );
        let cue = write_file(
            &dir,
            "game.cue",
            format!("FILE \"game.bin\" BINARY\nTRACK 01 {mode}\nINDEX 01 00:00:00\n").as_bytes(),
        );
        assert_eq!(
            ChdContainerHandler
                .parse_disc_input(&cue)
                .expect("parse non-data control")
                .kind,
            DiscKind::CdRom,
            "{mode}"
        );
    }
}

#[test]
fn infer_auto_create_mode_label_uses_gdi_and_sibling_precedence() {
    let dir = scratch_dir("gd-sheet-mode-label");
    write_file(&dir, "track.bin", &raw_frames(4));
    let gdi = write_file(&dir, "Disc 世界.gdi", b"1\n1 0 4 2352 \"track.bin\" 0\n");
    let cue = write_file(&dir, "Disc 世界.cue", b"invalid cue data\n");
    assert_eq!(
        ChdContainerHandler.infer_auto_create_mode_label(&gdi),
        Some("gd")
    );
    assert_eq!(
        ChdContainerHandler.infer_auto_create_mode_label(&cue),
        Some("gd")
    );
    let unsupported = write_file(&dir, "Disc 世界.txt", b"invalid cue data\n");
    assert_eq!(
        ChdContainerHandler.infer_auto_create_mode_label(&unsupported),
        None
    );
    let malformed = write_file(&dir, "broken.gdi", b"invalid gdi data\n");
    assert_eq!(
        ChdContainerHandler.infer_auto_create_mode_label(&malformed),
        None
    );
}

#[test]
fn parse_disc_input_synthesizes_a_gd_rom_from_high_density_markers() {
    let dir = scratch_dir("cue-high-density");
    write_file(&dir, "game.bin", &raw_frames(15));
    let cue = write_file(
        &dir,
        "game.cue",
        concat!(
            "FILE \"game.bin\" BINARY\n",
            "  TRACK 01 MODE1/2352\n",
            "    INDEX 01 00:00:00\n",
            "REM HIGH-DENSITY AREA\n",
            "  TRACK 02 MODE1/2352\n",
            "    INDEX 01 00:00:10\n",
        )
        .as_bytes(),
    );

    let layout = ChdContainerHandler
        .parse_disc_input(&cue)
        .expect("parse disc input");
    assert_eq!(layout.kind, DiscKind::GdRom);
    // The high-density area is anchored at LBA 45000, so track 1's gap to it
    // becomes padding rather than stored frames.
    assert_eq!(layout.tracks[0].pad_frames, 45000 - 10);
    assert_eq!(layout.tracks[0].frames, 45000);
    // 5 frames align up to 8 (chdman's 4-frame track alignment).
    assert_eq!(layout.tracks[1].frames, 8);
    assert_eq!(layout.tracks[1].pad_frames, 3);
    assert_eq!(layout.tracks[1].pregap_frames, 0);

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn parse_disc_input_falls_back_to_cd_rom_without_markers() {
    let dir = scratch_dir("cue-plain-disc-input");
    write_file(&dir, "game.bin", &raw_frames(10));
    let cue = write_file(
        &dir,
        "game.cue",
        b"FILE \"game.bin\" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n",
    );

    let layout = ChdContainerHandler
        .parse_disc_input(&cue)
        .expect("parse disc input");
    assert_eq!(layout.kind, DiscKind::CdRom);
    assert_eq!(layout.tracks[0].frames, 12);

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn parse_disc_input_prefers_a_sibling_gdi_over_the_cue() {
    let dir = scratch_dir("cue-sibling-gdi");
    write_file(&dir, "game.bin", &raw_frames(10));
    write_file(&dir, "track01.bin", &raw_frames(4));
    write_file(&dir, "game.gdi", b"1\n1 0 4 2352 \"track01.bin\" 0\n");
    let cue = write_file(
        &dir,
        "game.cue",
        b"FILE \"game.bin\" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n",
    );

    let layout = ChdContainerHandler
        .parse_disc_input(&cue)
        .expect("parse disc input");
    assert_eq!(layout.kind, DiscKind::GdRom);
    assert_eq!(layout.tracks.len(), 1);
    assert_eq!(
        layout.tracks[0].file_path,
        dir.join("track01.bin"),
        "the sibling .gdi's own track file is authoritative"
    );

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn parse_disc_input_ignores_a_gdi_next_to_a_non_cue_sheet() {
    let dir = scratch_dir("cue-non-cue-extension");
    write_file(&dir, "game.bin", &raw_frames(10));
    write_file(&dir, "track01.bin", &raw_frames(4));
    write_file(&dir, "game.gdi", b"1\n1 0 4 2352 \"track01.bin\" 0\n");
    // A sheet whose extension is not `.cue` never looks for a sibling `.gdi`.
    let sheet = write_file(
        &dir,
        "game.txt",
        b"FILE \"game.bin\" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n",
    );

    let layout = ChdContainerHandler
        .parse_disc_input(&sheet)
        .expect("parse disc input");
    assert_eq!(layout.kind, DiscKind::CdRom);

    let _ = fs::remove_dir_all(&dir);
}

// --- gdi sheet parsing ------------------------------------------------------

#[test]
fn parse_gdi_file_resolves_physical_offsets_into_pad_frames() {
    let dir = scratch_dir("gdi-basic");
    write_file(&dir, "track01.bin", &raw_frames(4));
    write_file(&dir, "track02.raw", &raw_frames(2));
    write_file(&dir, "track03.bin", &raw_frames(4));
    let gdi = write_file(
        &dir,
        "game.gdi",
        concat!(
            "3\n",
            "1 0 4 2352 \"track01.bin\" 0\n",
            "2 10 0 2352 \"track02.raw\" 0\n",
            "3 45000 4 2352 \"track03.bin\" 0\n",
        )
        .as_bytes(),
    );

    let layout = ChdContainerHandler.parse_gdi_file(&gdi).expect("parse gdi");
    assert_eq!(layout.kind, DiscKind::GdRom);
    assert_eq!(layout.tracks.len(), 3);

    assert_eq!(layout.tracks[0].mode, DiscTrackMode::Mode1Raw);
    assert!(!layout.tracks[0].swap_audio_on_read);
    assert_eq!(
        (layout.tracks[0].frames, layout.tracks[0].pad_frames),
        // 10 frames up to the next track, then aligned to 4 frames like chdman.
        (12, 8)
    );

    assert_eq!(layout.tracks[1].mode, DiscTrackMode::Audio);
    assert!(layout.tracks[1].swap_audio_on_read);
    assert_eq!(
        (layout.tracks[1].frames, layout.tracks[1].pad_frames),
        (45000 - 8, 45000 - 12 + 2)
    );

    assert_eq!(layout.tracks[2].frames, 4);
    assert_eq!(
        layout.tracks[2].pad_frames, 0,
        "the last track has no explicit gdi pad"
    );

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn parse_gdi_file_accepts_cooked_sectors_and_a_file_offset() {
    let dir = scratch_dir("gdi-cooked");
    // 2048-byte sectors with a 2048-byte prefix skipped by the file offset.
    write_file(&dir, "track01.bin", &[0_u8; 2048 * 4]);
    let gdi = write_file(&dir, "game.gdi", b"1\n1 0 4 2048 \"track01.bin\" 2048\n");

    let layout = ChdContainerHandler.parse_gdi_file(&gdi).expect("parse gdi");
    assert_eq!(layout.tracks[0].mode, DiscTrackMode::Mode1);
    assert_eq!(layout.tracks[0].file_offset_bytes, 2048);
    // 3 data frames, aligned up to 4 like chdman.
    assert_eq!(layout.tracks[0].frames, 4);
    assert_eq!(layout.tracks[0].pad_frames, 1);

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn parse_gdi_file_sorts_out_of_order_track_entries() {
    let dir = scratch_dir("gdi-sorted");
    write_file(&dir, "track01.bin", &raw_frames(4));
    write_file(&dir, "track02.bin", &raw_frames(4));
    let gdi = write_file(
        &dir,
        "game.gdi",
        b"2\n2 4 4 2352 \"track02.bin\" 0\n1 0 4 2352 \"track01.bin\" 0\n",
    );

    let layout = ChdContainerHandler.parse_gdi_file(&gdi).expect("parse gdi");
    assert_eq!(
        layout.tracks.iter().map(|t| t.number).collect::<Vec<_>>(),
        vec![1, 2]
    );

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn parse_gdi_file_rejects_malformed_sheets() {
    let dir = scratch_dir("gdi-errors");
    write_file(&dir, "track01.bin", &raw_frames(4));
    write_file(&dir, "odd.bin", &[0_u8; 2353]);
    let handler = ChdContainerHandler;
    let gdi = dir.join("game.gdi");

    let cases: [(&str, &str); 16] = [
        ("abc\n", "invalid track count header"),
        ("0\n", "does not define any tracks"),
        ("\n   \n", "missing its track count header"),
        ("1\n\"unterminated\n", "invalid gdi track entry"),
        ("1\n1\n", "missing its physical offset"),
        ("1\n1 0\n", "missing its track type"),
        ("1\n1 0 4\n", "missing its sector size"),
        ("1\n1 0 4 2352\n", "missing its filename"),
        ("1\n1 0 4 2352 \"track01.bin\"\n", "missing its file offset"),
        (
            "1\nx 0 4 2352 \"track01.bin\" 0\n",
            "invalid track number `x`",
        ),
        (
            "1\n1 x 4 2352 \"track01.bin\" 0\n",
            "invalid physical offset `x`",
        ),
        (
            "1\n1 0 x 2352 \"track01.bin\" 0\n",
            "invalid track type `x`",
        ),
        ("1\n1 0 4 x \"track01.bin\" 0\n", "invalid sector size `x`"),
        (
            "1\n1 0 4 2352 \"track01.bin\" x\n",
            "invalid file offset `x`",
        ),
        (
            "1\n1 0 7 1234 \"track01.bin\" 0\n",
            "unsupported track type/sector-size pair `7/1234`",
        ),
        (
            "1\n1 0 4 2352 \"odd.bin\" 0\n",
            "is not divisible by 2352 bytes",
        ),
    ];

    for (body, expected) in cases {
        fs::write(&gdi, body).expect("write gdi");
        let err = match handler.parse_gdi_file(&gdi) {
            Ok(_) => panic!("expected an error for gdi body {body:?}"),
            Err(err) => err,
        };
        assert!(
            err.to_string().contains(expected),
            "gdi body {body:?} produced {err}"
        );
    }

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn parse_gdi_file_rejects_inconsistent_track_tables() {
    let dir = scratch_dir("gdi-tables");
    write_file(&dir, "track01.bin", &raw_frames(4));
    write_file(&dir, "track02.bin", &raw_frames(4));
    let handler = ChdContainerHandler;
    let gdi = dir.join("game.gdi");

    let cases: [(&str, &str); 4] = [
        (
            "1\n1 0 4 2352 \"track01.bin\" 99999\n",
            "starts past the end of",
        ),
        (
            "2\n1 0 4 2352 \"track01.bin\" 0\n",
            "declared 2 tracks but defined 1",
        ),
        (
            concat!(
                "2\n",
                "1 0 4 2352 \"track01.bin\" 0\n",
                "3 4 4 2352 \"track02.bin\" 0\n",
            ),
            "is missing track 2",
        ),
        (
            concat!(
                "2\n",
                "1 0 4 2352 \"track01.bin\" 0\n",
                "2 2 4 2352 \"track02.bin\" 0\n",
            ),
            "overlaps the next track",
        ),
    ];

    for (body, expected) in cases {
        fs::write(&gdi, body).expect("write gdi");
        let err = match handler.parse_gdi_file(&gdi) {
            Ok(_) => panic!("expected an error for gdi body {body:?}"),
            Err(err) => err,
        };
        assert!(
            err.to_string().contains(expected),
            "gdi body {body:?} produced {err}"
        );
    }

    let _ = fs::remove_dir_all(&dir);
}

// --- Multi-track create/extract round trips ---------------------------------

fn test_context(temp_root: &Path) -> OperationContext {
    OperationContext::new(
        rom_weaver_core::ThreadBudget::Fixed(2),
        temp_root.to_path_buf(),
        Arc::new(rom_weaver_core::NoopProgressSink),
        rom_weaver_core::CancellationToken::new(),
    )
}

fn create_request(input: &Path, output: &Path) -> ContainerCreateRequest {
    ContainerCreateRequest {
        rvz_block_size: None,
        archive_names: None,
        inputs: vec![input.to_path_buf()],
        output: output.to_path_buf(),
        format: "chd".to_string(),
        codec: None,
        level: None,
        parent: None,
        overwrite: false,
    }
}

fn extract_request_for(
    source: &Path,
    out_dir: &Path,
    selections: Vec<String>,
    split_bin: bool,
) -> ContainerExtractRequest {
    ContainerExtractRequest {
        source: source.to_path_buf(),
        out_dir: out_dir.to_path_buf(),
        selections,
        kind_filter: ArchiveEntryKindFilter::default(),
        containing_archive: None,
        split_bin,
        ignore_common_files: false,
        overwrite: true,
        parent: None,
    }
}

/// A two-track CD fixture (one data track, one audio track) sharing one `.bin`,
/// with both tracks already aligned to the 4-frame CD boundary so extraction
/// output equals the source payload byte for byte.
fn write_two_track_cd_fixture(dir: &Path) -> (PathBuf, Vec<u8>) {
    let payload = raw_frames(16);
    write_file(dir, "disc.bin", &payload);
    let cue = write_file(
        dir,
        "disc.cue",
        concat!(
            "FILE \"disc.bin\" BINARY\n",
            "  TRACK 01 MODE1/2352\n",
            "    INDEX 01 00:00:00\n",
            "  TRACK 02 AUDIO\n",
            "    INDEX 01 00:00:08\n",
        )
        .as_bytes(),
    );
    (cue, payload)
}

#[test]
fn extract_cd_writes_a_single_bin_and_a_multi_track_cue() {
    let dir = scratch_dir("extract-cd-single-bin");
    let (cue, payload) = write_two_track_cd_fixture(&dir);
    let chd_path = dir.join("disc.chd");
    let out_dir = dir.join("out");
    let handler = ChdContainerHandler;

    handler
        .create(&create_request(&cue, &chd_path), &test_context(&dir))
        .expect("create cd chd");
    let report = handler
        .extract(
            &extract_request_for(&chd_path, &out_dir, Vec::new(), false),
            &test_context(&dir),
        )
        .expect("extract cd chd");

    assert_eq!(report.status, OperationStatus::Succeeded);
    assert_eq!(
        fs::read(out_dir.join("disc.bin")).expect("read extracted bin"),
        payload,
        "a merged single-bin extract must reproduce the source payload"
    );
    let extracted_cue = fs::read_to_string(out_dir.join("disc.cue")).expect("read cue");
    assert!(extracted_cue.contains("FILE \"disc.bin\" BINARY"));
    assert!(extracted_cue.contains("TRACK 01 MODE1/2352"));
    assert!(extracted_cue.contains("TRACK 02 AUDIO"));
    // Track 2 starts 8 frames into the merged bin.
    assert!(
        extracted_cue.contains("INDEX 01 00:00:08"),
        "cue offsets must advance with output frames: {extracted_cue}"
    );

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn extract_cd_split_bin_writes_one_file_per_track() {
    let dir = scratch_dir("extract-cd-split-bin");
    let (cue, payload) = write_two_track_cd_fixture(&dir);
    let chd_path = dir.join("disc.chd");
    let out_dir = dir.join("out");
    let handler = ChdContainerHandler;

    handler
        .create(&create_request(&cue, &chd_path), &test_context(&dir))
        .expect("create cd chd");
    handler
        .extract(
            &extract_request_for(&chd_path, &out_dir, Vec::new(), true),
            &test_context(&dir),
        )
        .expect("extract cd chd split");

    let first = fs::read(out_dir.join("disc (Track 1).bin")).expect("read track 1");
    let second = fs::read(out_dir.join("disc (Track 2).bin")).expect("read track 2");
    assert_eq!(first.len(), 8 * 2352);
    assert_eq!(second.len(), 8 * 2352);
    assert_eq!(
        [first, second].concat(),
        payload,
        "the per-track bins concatenate back into the source payload"
    );

    let extracted_cue = fs::read_to_string(out_dir.join("disc.cue")).expect("read cue");
    assert!(extracted_cue.contains("FILE \"disc (Track 1).bin\" BINARY"));
    assert!(extracted_cue.contains("FILE \"disc (Track 2).bin\" BINARY"));
    // Each split track restarts its own file, so every INDEX 01 is at zero.
    assert_eq!(extracted_cue.matches("INDEX 01 00:00:00").count(), 2);

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn extract_cd_honors_a_single_track_selection() {
    let dir = scratch_dir("extract-cd-selection");
    let (cue, payload) = write_two_track_cd_fixture(&dir);
    let chd_path = dir.join("disc.chd");
    let out_dir = dir.join("out");
    let handler = ChdContainerHandler;

    handler
        .create(&create_request(&cue, &chd_path), &test_context(&dir))
        .expect("create cd chd");
    handler
        .extract(
            &extract_request_for(
                &chd_path,
                &out_dir,
                vec!["disc (Track 2).bin".to_string()],
                true,
            ),
            &test_context(&dir),
        )
        .expect("extract selected cd track");

    assert!(
        !out_dir.join("disc (Track 1).bin").exists(),
        "an unselected track must not be written"
    );
    assert!(
        !out_dir.join("disc.cue").exists(),
        "the cue was not selected"
    );
    assert_eq!(
        fs::read(out_dir.join("disc (Track 2).bin")).expect("read track 2"),
        payload[8 * 2352..],
        "the selected track must hold exactly its own frames"
    );

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn extract_cd_rejects_a_selection_that_matches_nothing() {
    let dir = scratch_dir("extract-cd-bad-selection");
    let (cue, _payload) = write_two_track_cd_fixture(&dir);
    let chd_path = dir.join("disc.chd");
    let handler = ChdContainerHandler;

    handler
        .create(&create_request(&cue, &chd_path), &test_context(&dir))
        .expect("create cd chd");
    let err = match handler.extract(
        &extract_request_for(
            &chd_path,
            &dir.join("out"),
            vec!["disc (Track 9).bin".to_string()],
            true,
        ),
        &test_context(&dir),
    ) {
        Ok(_) => panic!("expected an unmatched-selection error"),
        Err(err) => err,
    };
    assert!(matches!(err, RomWeaverError::Validation(_)), "{err}");

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn extract_gd_writes_a_gdi_and_per_track_bins() {
    let dir = scratch_dir("extract-gd");
    let first_payload = raw_frames(4);
    let second_payload = raw_frames(6);
    write_file(&dir, "track01.bin", &first_payload);
    write_file(&dir, "track02.raw", &second_payload);
    let gdi = write_file(
        &dir,
        "disc.gdi",
        concat!(
            "2\n",
            "1 0 4 2352 \"track01.bin\" 0\n",
            "2 4 0 2352 \"track02.raw\" 0\n",
        )
        .as_bytes(),
    );
    let chd_path = dir.join("disc.chd");
    let out_dir = dir.join("out");
    let handler = ChdContainerHandler;

    handler
        .create(&create_request(&gdi, &chd_path), &test_context(&dir))
        .expect("create gd chd");
    handler
        .extract(
            &extract_request_for(&chd_path, &out_dir, Vec::new(), false),
            &test_context(&dir),
        )
        .expect("extract gd chd");

    assert_eq!(
        fs::read(out_dir.join("disc (Track 1).bin")).expect("read track 1"),
        first_payload
    );
    assert_eq!(
        fs::read(out_dir.join("disc (Track 2).bin")).expect("read track 2"),
        second_payload,
        "the audio track must round-trip through CHD's big-endian storage"
    );
    let extracted_gdi = fs::read_to_string(out_dir.join("disc.gdi")).expect("read gdi");
    let lines = extracted_gdi.lines().collect::<Vec<_>>();
    assert_eq!(lines[0], "2", "the gdi header counts its track lines");
    assert_eq!(lines[1], "1 0 4 2352 \"disc (Track 1).bin\" 0");
    assert_eq!(lines[2], "2 4 0 2352 \"disc (Track 2).bin\" 0");

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn extract_gd_honors_a_single_track_selection() {
    let dir = scratch_dir("extract-gd-selection");
    write_file(&dir, "track01.bin", &raw_frames(4));
    let second_payload = raw_frames(6);
    write_file(&dir, "track02.bin", &second_payload);
    let gdi = write_file(
        &dir,
        "disc.gdi",
        concat!(
            "2\n",
            "1 0 4 2352 \"track01.bin\" 0\n",
            "2 4 4 2352 \"track02.bin\" 0\n",
        )
        .as_bytes(),
    );
    let chd_path = dir.join("disc.chd");
    let out_dir = dir.join("out");
    let handler = ChdContainerHandler;

    handler
        .create(&create_request(&gdi, &chd_path), &test_context(&dir))
        .expect("create gd chd");
    handler
        .extract(
            &extract_request_for(
                &chd_path,
                &out_dir,
                vec!["disc (Track 2).bin".to_string()],
                false,
            ),
            &test_context(&dir),
        )
        .expect("extract selected gd track");

    assert!(!out_dir.join("disc (Track 1).bin").exists());
    assert!(!out_dir.join("disc.gdi").exists());
    assert_eq!(
        fs::read(out_dir.join("disc (Track 2).bin")).expect("read track 2"),
        second_payload
    );

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn read_disc_tracks_recovers_the_cd_layout_written_at_create_time() {
    let dir = scratch_dir("read-disc-tracks");
    let (cue, _payload) = write_two_track_cd_fixture(&dir);
    let chd_path = dir.join("disc.chd");
    let handler = ChdContainerHandler;

    handler
        .create(&create_request(&cue, &chd_path), &test_context(&dir))
        .expect("create cd chd");

    let session = ChdReadSession::open(&chd_path, None).expect("open chd");
    let layout = handler
        .read_disc_tracks(&session, DiscKind::CdRom)
        .expect("read cd track metadata");
    assert_eq!(layout.kind, DiscKind::CdRom);
    assert_eq!(
        layout
            .tracks
            .iter()
            .map(|track| (track.number, track.mode, track.frames, track.pad_frames))
            .collect::<Vec<_>>(),
        vec![
            (1, DiscTrackMode::Mode1Raw, 8, 0),
            (2, DiscTrackMode::Audio, 8, 0),
        ]
    );

    // A CD image carries no GD-ROM track metadata at all.
    let err = match handler.read_disc_tracks(&session, DiscKind::GdRom) {
        Ok(_) => panic!("expected missing gd metadata"),
        Err(err) => err,
    };
    assert!(
        err.to_string().contains("missing GD track metadata"),
        "unexpected error: {err}"
    );

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn extract_cd_rejects_a_chd_whose_units_are_not_cd_frames() {
    let dir = scratch_dir("extract-cd-wrong-units");
    // A DVD image uses 2048-byte units, so the CD extract path must refuse it
    // rather than mis-framing the payload.
    let iso = write_file(&dir, "movie.iso", &[0_u8; 2048 * 64]);
    let chd_path = dir.join("movie.chd");
    let handler = ChdContainerHandler;
    handler
        .create(
            &ContainerCreateRequest {
                rvz_block_size: None,
                archive_names: None,
                inputs: vec![iso],
                output: chd_path.clone(),
                format: "chd-dvd".to_string(),
                codec: None,
                level: None,
                parent: None,
                overwrite: false,
            },
            &test_context(&dir),
        )
        .expect("create dvd chd");

    let session = ChdReadSession::open(&chd_path, None).expect("open chd");
    let context = test_context(&dir);
    let execution = context.plan_threads(ThreadCapability::parallel(None));
    let err = match handler.extract_cd(
        session,
        &extract_request_for(&chd_path, &dir.join("out"), Vec::new(), false),
        &context,
        execution,
    ) {
        Ok(_) => panic!("expected a unit-size rejection"),
        Err(err) => err,
    };
    assert!(
        err.to_string().contains("current extract expects"),
        "unexpected error: {err}"
    );

    let _ = fs::remove_dir_all(&dir);
}

// --- gd-rom chdman parity (track alignment and PGTYPE) -----------------------

fn gd_metadata_lines(layout: DiscLayout) -> Vec<String> {
    ChdContainerHandler
        .rust_metadata_entries(&ChdCreateKind::Disc(layout))
        .expect("metadata")
        .into_iter()
        .map(|entry| {
            String::from_utf8(entry.data)
                .expect("utf8")
                .trim_end_matches('\0')
                .to_string()
        })
        .collect()
}

#[test]
fn gdi_tracks_are_aligned_to_four_frames_like_chdman() {
    // Mirrors chdman createcd on a gdi: every track is rounded up to a multiple
    // of 4 frames in the hunk stream while metadata keeps the unaligned counts.
    let dir = scratch_dir("gdi-align");
    write_file(&dir, "t1.bin", &raw_frames(5));
    write_file(&dir, "t2.bin", &raw_frames(3));
    write_file(&dir, "t3.bin", &raw_frames(7));
    let gdi = write_file(
        &dir,
        "a.gdi",
        b"3\n1 0 4 2352 t1.bin 0\n2 10 0 2352 t2.bin 0\n3 45000 4 2352 t3.bin 0\n",
    );

    let layout = ChdContainerHandler.parse_gdi_file(&gdi).expect("parse gdi");
    let stream_frames: Vec<u32> = layout.tracks.iter().map(|t| t.frames).collect();
    assert_eq!(stream_frames, vec![12, 44992, 8]);
    assert_eq!(layout.logical_bytes().expect("bytes"), 45012 * 2448);

    // Reference values captured from chdman 0.289 `createcd -c none`.
    assert_eq!(
        gd_metadata_lines(layout),
        vec![
            "TRACK:1 TYPE:MODE1_RAW SUBTYPE:NONE FRAMES:10 PAD:5 PREGAP:0 PGTYPE:MODE1 PGSUB:NONE POSTGAP:0",
            "TRACK:2 TYPE:AUDIO SUBTYPE:NONE FRAMES:44990 PAD:44987 PREGAP:0 PGTYPE:MODE1 PGSUB:NONE POSTGAP:0",
            "TRACK:3 TYPE:MODE1_RAW SUBTYPE:NONE FRAMES:7 PAD:0 PREGAP:0 PGTYPE:MODE1 PGSUB:NONE POSTGAP:0",
        ]
    );

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn gdi_audio_track_reports_mode1_pgtype_like_chdman() {
    // chdman's gdi parser never sets a pregap type, so the audio track 2 of a
    // real GD-ROM is written with `PGTYPE:MODE1`, not `PGTYPE:AUDIO`.
    let dir = scratch_dir("gdi-pgtype");
    write_file(&dir, "t1.bin", &raw_frames(4));
    write_file(&dir, "t2.bin", &raw_frames(4));
    let gdi = write_file(
        &dir,
        "a.gdi",
        b"2\n1 0 4 2352 t1.bin 0\n2 4 0 2352 t2.bin 0\n",
    );

    let lines = gd_metadata_lines(ChdContainerHandler.parse_gdi_file(&gdi).expect("parse gdi"));
    assert!(lines[1].contains("TYPE:AUDIO"), "{}", lines[1]);
    assert!(lines[1].contains("PGTYPE:MODE1"), "{}", lines[1]);

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn gdi_unaligned_last_track_is_padded_in_the_hunk_stream_only() {
    // Mirrors Sonic Adventure 2 track 3 (504150 frames): chdman streams two
    // extra frames but keeps FRAMES/PAD in the metadata unchanged.
    let dir = scratch_dir("gdi-last-track-pad");
    write_file(&dir, "t1.bin", &raw_frames(6));
    let gdi = write_file(&dir, "a.gdi", b"1\n1 0 4 2352 t1.bin 0\n");

    let layout = ChdContainerHandler.parse_gdi_file(&gdi).expect("parse gdi");
    assert_eq!(layout.tracks[0].frames, 8);
    assert_eq!(layout.tracks[0].pad_frames, 2);
    let lines = gd_metadata_lines(layout);
    assert!(lines[0].contains("FRAMES:6 PAD:0 "), "{}", lines[0]);

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn read_disc_tracks_keeps_legacy_unaligned_gd_streams() {
    // Earlier rom-weaver versions wrote GD CHDs whose hunk stream held exactly
    // the metadata frames (no 4-frame alignment). They must still read back.
    let dir = scratch_dir("legacy-unaligned-gd");
    let input = dir.join("frames.raw");
    fs::write(&input, vec![0x5A_u8; 3 * 2448]).expect("write frames");
    let output = dir.join("legacy.chd");
    let legacy = track(1, DiscTrackMode::Mode1Raw, 3, 0);
    let layout = DiscLayout {
        kind: DiscKind::GdRom,
        tracks: vec![legacy],
    };
    let handler = ChdContainerHandler;
    handler
        .create_uncompressed_rust_raw(
            &input,
            UncompressedCreateParams {
                output: &output,
                logical_bytes: 3 * 2448,
                create_kind: &ChdCreateKind::Disc(layout),
                on_progress: None,
                cancel: &CancellationToken::new(),
            },
        )
        .expect("write legacy gd chd");

    let session = ChdReadSession::open(&output, None).expect("open chd");
    let layout = handler
        .read_disc_tracks(&session, DiscKind::GdRom)
        .expect("read legacy gd layout");
    assert_eq!(
        (layout.tracks[0].frames, layout.tracks[0].pad_frames),
        (3, 0),
        "a legacy stream must not gain alignment frames"
    );

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn parse_cue_file_splits_a_shared_file_with_mixed_sector_sizes_like_chdman() {
    // chdman counts INDEX times in frames and starts each later track after
    // the previous track's bytes, whatever the sector sizes involved.
    let dir = scratch_dir("cue-mixed-shared");
    let mut bytes = vec![0_u8; 3 * 2048];
    bytes.extend_from_slice(&raw_frames(2));
    write_file(&dir, "game.bin", &bytes);
    let cue = dir.join("game.cue");
    fs::write(
        &cue,
        concat!(
            "FILE \"game.bin\" BINARY\n",
            "  TRACK 01 MODE1/2048\n",
            "    INDEX 01 00:00:00\n",
            "  TRACK 02 AUDIO\n",
            "    INDEX 01 00:00:03\n",
        ),
    )
    .expect("write cue");
    let layout = ChdContainerHandler.parse_cue_file(&cue).expect("layout");
    let spans: Vec<(u64, u32)> = layout
        .tracks
        .iter()
        .map(|track| (track.file_offset_bytes, track.frames - track.pad_frames))
        .collect();
    assert_eq!(spans, [(0, 3), (3 * 2048, 2)]);
}

#[test]
fn parse_disc_input_needs_a_whole_non_empty_biased_root_past_the_descriptors() {
    for (label, root_sector, data_len) in [
        ("empty root", 18_usize, 0_u32),
        ("root length that is not whole sectors", 18, 1000),
        ("root inside the volume descriptors", 10, 2048),
    ] {
        let dir = scratch_dir(&format!("gd-root-{root_sector}-{data_len}"));
        let mut bytes = iso_disc_track(45000, b"");
        let extent = 45000 + root_sector as u32;
        let root = iso_root_record(extent, data_len, 0);
        bytes[16 * 2048 + 156..16 * 2048 + 190].copy_from_slice(&root);
        let at = root_sector * 2048;
        bytes[at..at + 34].copy_from_slice(&root);
        bytes[at + 34..at + 68].copy_from_slice(&iso_root_record(extent, data_len, 1));
        write_file(&dir, "game.bin", &bytes);
        let cue = write_file(
            &dir,
            "game.cue",
            b"FILE \"game.bin\" BINARY\nTRACK 01 MODE1/2048\nINDEX 01 00:00:00\n",
        );

        assert_eq!(
            ChdContainerHandler
                .parse_disc_input(&cue)
                .expect("parse as CD")
                .kind,
            DiscKind::CdRom,
            "{label}"
        );
    }
}

#[test]
fn gd_iso_root_record_rejects_extended_attributes() {
    let mut record = iso_root_record(45018, 2048, 0);
    assert_eq!(
        ChdContainerHandler::gd_iso_root_record(&record, 0),
        Some((45018, 2048))
    );

    record[1] = 1;

    assert_eq!(ChdContainerHandler::gd_iso_root_record(&record, 0), None);
}

#[test]
fn synthesized_gd_keeps_only_a_real_pregap_of_the_first_track() {
    // (pregap frames, pregap has data) for track 1.
    for (pregap_frames, pregap_has_data) in [(150, false), (0, true), (0, false)] {
        let mut first = track(1, DiscTrackMode::Mode1Raw, 600, 0);
        first.pregap_frames = pregap_frames;
        first.pregap_has_data = pregap_has_data;
        let mut high = track(2, DiscTrackMode::Mode1Raw, 600, 0);
        high.pregap_has_data = true;

        let layout = ChdContainerHandler
            .synthesize_gd_from_cue_tracks(vec![first, high], 2)
            .expect("synthesize a GD layout");

        let case = format!("pregap {pregap_frames}, data {pregap_has_data}");
        assert_eq!(layout.tracks[0].pregap_frames, pregap_frames, "{case}");
        assert_eq!(
            layout.tracks[0].pgtype_track_mode, pregap_has_data,
            "{case}"
        );
        assert_eq!(layout.tracks[1].pregap_frames, 0, "{case}");
        assert!(!layout.tracks[1].pgtype_track_mode, "{case}");
    }
}

#[test]
fn frames_are_split_whatever_the_chunk_sizes() {
    let frame_len = ChdContainerHandler::CD_FRAME_BYTES as usize;
    let stream: Vec<u8> = (0..5 * frame_len)
        .map(|index| (index % 253) as u8)
        .collect();
    for chunk_len in [
        1000,
        frame_len / 2,
        frame_len,
        frame_len * 3 / 2,
        frame_len * 2,
        stream.len(),
    ] {
        let mut frames: Vec<Vec<u8>> = Vec::new();
        let mut on_frame = |frame: &[u8]| {
            frames.push(frame.to_vec());
            Ok(())
        };
        let mut splitter = CdFrameSplitter::default();
        for chunk in stream.chunks(chunk_len) {
            splitter.push(chunk, &mut on_frame).unwrap();
        }
        splitter.finish().unwrap();
        assert!(
            frames.iter().eq(stream.chunks(frame_len)),
            "chunks of {chunk_len} bytes"
        );
    }

    let mut splitter = CdFrameSplitter::default();
    splitter
        .push(&stream[..frame_len + 1], &mut |_| Ok(()))
        .unwrap();
    let error = splitter.finish().unwrap_err();
    assert!(error.to_string().contains("partial frame"), "{error}");
}

#[test]
fn a_cue_track_that_starts_with_the_next_one_has_no_frames() {
    let dir = scratch_dir("cue-empty-track");
    write_file(&dir, "game.bin", &raw_frames(4));
    let cue = write_file(
        &dir,
        "game.cue",
        b"FILE \"game.bin\" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n  \
          TRACK 02 MODE1/2352\n    INDEX 01 00:00:00\n",
    );
    let error = ChdContainerHandler.parse_cue_file(&cue).err().unwrap();
    assert!(
        error.to_string().contains("has no frames before the next"),
        "{error}"
    );
}

#[test]
fn a_merged_cue_writes_a_postgap_only_for_the_track_that_has_one() {
    let dir = scratch_dir("cue-postgap");
    let path = dir.join("game.cue");
    let mut first = track(1, DiscTrackMode::Mode1Raw, 10, 0);
    first.postgap_frames = 150;
    let layout = DiscLayout {
        kind: DiscKind::CdRom,
        tracks: vec![first, track(2, DiscTrackMode::Audio, 5, 0)],
    };
    let mut writer = BufWriter::new(File::create(&path).unwrap());
    ChdContainerHandler
        .write_single_bin_cue(&mut writer, &layout, "game.bin", None)
        .unwrap();
    writer.flush().unwrap();
    assert_eq!(
        fs::read_to_string(&path).unwrap(),
        "FILE \"game.bin\" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n    \
         POSTGAP 00:02:00\n  TRACK 02 AUDIO\n    INDEX 01 00:00:10\n"
    );
}

#[test]
fn listing_a_cd_chd_names_the_files_an_extract_writes() {
    let dir = scratch_dir("list-cd");
    let (cue, _) = write_two_track_cd_fixture(&dir);
    let chd_path = dir.join("disc.chd");
    let context = test_context(&dir);
    ChdContainerHandler
        .create(&create_request(&cue, &chd_path), &context)
        .expect("create cd chd");
    let list = |split_bin| {
        let request = ContainerProbeRequest {
            source: chd_path.clone(),
            split_bin,
            parent: None,
        };
        ChdContainerHandler
            .list_entries(&request, &context)
            .unwrap()
    };
    assert_eq!(list(false), ["disc.cue", "disc.bin"]);
    assert_eq!(
        list(true),
        ["disc.cue", "disc (Track 1).bin", "disc (Track 2).bin"]
    );
}

#[test]
fn a_finished_extract_checksum_is_recorded_for_its_file() {
    let dir = scratch_dir("extract-checksum");
    let path = write_file(&dir, "track.bin", b"123456789");
    let mut checksum = StreamingChecksum::new(&["crc32".to_string()])
        .unwrap()
        .unwrap();
    checksum.update(b"123456789").unwrap();
    let mut recorded = Vec::new();
    push_finalized_extract_checksum(&mut recorded, path.clone(), None).unwrap();
    assert!(recorded.is_empty());
    push_finalized_extract_checksum(&mut recorded, path.clone(), Some(checksum)).unwrap();
    assert_eq!(recorded.len(), 1);
    assert_eq!(recorded[0].path, path);
    assert_eq!(recorded[0].size_bytes, 9);
}

#[test]
fn the_disc_id_of_a_cd_chd_needs_a_full_hunk_after_its_volume_descriptor() {
    for (frames, has_id) in [(16, false), (32, true)] {
        let dir = scratch_dir("disc-id");
        write_file(&dir, "disc.bin", &raw_frames(frames));
        let sheet = "FILE \"disc.bin\" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n";
        let cue = write_file(&dir, "disc.cue", sheet.as_bytes());
        let chd = dir.join("disc.chd");
        ChdContainerHandler
            .create(&create_request(&cue, &chd), &test_context(&dir))
            .expect("create cd chd");
        let id = ChdContainerHandler.read_disc_id(&chd).expect("disc id");
        assert_eq!(id.is_some(), has_id, "{frames} frames: {id:?}");
    }
}

#[test]
fn a_disc_extract_must_write_a_file_only_when_it_was_narrowed() {
    let none = Vec::new();
    let some = vec![PathBuf::from("game.bin")];
    let result = |filtered, selected, outputs: &[PathBuf]| {
        let mut request = extract_request(Vec::new(), false);
        request.kind_filter = ArchiveEntryKindFilter::new(filtered, false);
        ensure_disc_outputs_produced(&request, selected, outputs, "cd")
            .map_err(|error| error.to_string())
    };
    for (filtered, selected) in [(false, false), (true, false), (false, true)] {
        assert_eq!(result(filtered, selected, &some), Ok(()));
    }
    assert_eq!(result(false, false, &none), Ok(()));
    let filtered = result(true, false, &none).expect_err("the filter matched nothing");
    assert!(
        filtered.contains("no extract entries from `game.chd`"),
        "{filtered}"
    );
    let selected = result(false, true, &none).expect_err("the selection matched nothing");
    assert!(selected.contains("no extractable cd outputs"), "{selected}");
}
