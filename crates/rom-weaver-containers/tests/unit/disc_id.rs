use super::*;
use crate::nod::{
    common::{Compression, Format},
    disc::fst::FstBuilder,
    read::{DiscOptions, DiscReader},
    tests::{
        GC_DOL_OFFSET, GC_FILE_A_OFFSET, GC_FILE_B_OFFSET, GC_FILE_SIZE, GC_FST_OFFSET,
        build_gamecube_iso,
    },
    write::{DiscWriter, FormatOptions, ProcessOptions},
};
use crate::test_support::TempPath;
use std::fs;

fn convert(image: &[u8], format: Format, compression: Compression) -> Vec<u8> {
    let disc = DiscReader::new_stream(Box::new(image.to_vec()), &DiscOptions::default())
        .expect("fixture opens");
    let options = FormatOptions {
        format,
        compression,
        block_size: format.default_block_size(),
    };
    let writer = DiscWriter::new(disc, &options).expect("writer");
    let mut out = Vec::new();
    let finalization = writer
        .process(
            |data, _, _| {
                out.extend_from_slice(data.as_ref());
                Ok(())
            },
            &ProcessOptions::default(),
        )
        .expect("convert");
    out[..finalization.header.len()].copy_from_slice(finalization.header.as_ref());
    out
}

fn id_of(image: &[u8], name: &str) -> Option<String> {
    let dir = TempPath::new(std::env::temp_dir().join(format!(
        "rom-weaver-disc-id-{}-{:?}-{name}",
        std::process::id(),
        std::thread::current().id()
    )));
    fs::create_dir_all(&*dir).expect("dir");
    let path = dir.join(name);
    fs::write(&path, image).expect("image");
    read_disc_id(&path).expect("disc id")
}

#[test]
fn every_gamecube_container_gives_the_id_of_its_iso() {
    let iso = build_gamecube_iso();
    let id = id_of(&iso, "disc.iso");
    assert!(id.is_some());
    for (name, format, compression) in [
        ("disc.rvz", Format::Rvz, Compression::Zstandard(5)),
        ("disc.wia", Format::Wia, Compression::Lzma2(5)),
        ("disc.gcz", Format::Gcz, Compression::Deflate(9)),
        ("disc.ciso", Format::Ciso, Compression::None),
    ] {
        let container = convert(&iso, format, compression);
        assert_ne!(container, iso, "{name}");
        assert_eq!(id_of(&container, name), id, "{name}");
        // The name does not matter, only the bytes.
        assert_eq!(id_of(&container, "disc.iso"), id, "{name} as an iso");
    }
}

#[test]
fn a_scrubbed_or_trimmed_gamecube_disc_keeps_its_id() {
    let mut iso = build_gamecube_iso();
    let id = id_of(&iso, "disc.iso");
    let end = (GC_FILE_B_OFFSET + u64::from(GC_FILE_SIZE)) as usize;
    iso[end..].fill(0);
    assert_eq!(id_of(&iso, "scrubbed.iso"), id);
    iso.truncate(end);
    assert_eq!(id_of(&iso, "trimmed.iso"), id);
}

#[test]
fn a_patched_gamecube_disc_has_another_id() {
    let iso = build_gamecube_iso();
    let id = id_of(&iso, "disc.iso");
    for offset in [
        0x20,
        GC_DOL_OFFSET as usize + 0x120,
        GC_FST_OFFSET as usize + 11,
        GC_FILE_A_OFFSET as usize,
        (GC_FILE_B_OFFSET + u64::from(GC_FILE_SIZE)) as usize - 1,
    ] {
        let mut patched = iso.clone();
        patched[offset] ^= 1;
        assert_ne!(id_of(&patched, "patched.iso"), id, "byte {offset:#x}");
    }
}

#[test]
fn other_files_have_no_disc_id() {
    assert_eq!(id_of(b"", "empty.iso"), None);
    assert_eq!(id_of(&[7; 4096], "game.nes"), None);
    let mut wii = build_gamecube_iso();
    wii[0x18..0x1c].copy_from_slice(&[0x5d, 0x1c, 0x9e, 0xa3]);
    wii[0x1c..0x20].fill(0);
    assert_eq!(id_of(&wii, "wii.iso"), None);
}

#[test]
fn pieces_are_spread_over_the_file_data_and_stay_inside_it() {
    let table = |files: &[(u64, u32)]| {
        let mut builder = FstBuilder::new(false);
        for (index, (offset, len)) in files.iter().enumerate() {
            builder.add_file(&format!("{index}.bin"), *offset, *len);
        }
        builder.finalize()
    };
    // The files are listed out of disc order, and one is empty.
    let big = 32 * 1024 * 1024;
    let fst = table(&[(100_000_000, big), (0x10000, big), (0x9000, 0)]);
    let pieces = file_pieces(&fst, 1_459_978_240);
    assert_eq!(pieces.len(), 8);
    assert_eq!(pieces[0], (0x10000, 131_072));
    assert_eq!(pieces[1], (0x10000 + 8 * 1024 * 1024, 131_072));
    assert_eq!(pieces[4], (100_000_000, 131_072));
    assert_eq!(pieces[7], (100_000_000 + 24 * 1024 * 1024, 131_072));

    // A piece ends with its file, and small files are covered whole.
    let fst = table(&[(0x10000, 100), (0x20000, 100)]);
    let covered = file_pieces(&fst, 1 << 20);
    assert!(covered.iter().all(|&(offset, len)| {
        [0x10000, 0x20000]
            .iter()
            .any(|start| offset >= *start && offset + len == start + 100)
    }));
    assert!(covered.contains(&(0x10000, 100)) && covered.contains(&(0x20000, 100)));

    // A file past the end of the disc is not read.
    assert!(file_pieces(&table(&[(2 << 20, 100)]), 1 << 20).is_empty());
    assert!(file_pieces(&table(&[]), 1 << 20).is_empty());
    assert!(file_pieces(b"junk", 1 << 20).is_empty());
}

#[test]
fn a_table_that_declares_an_impossible_size_is_an_error() {
    let mut iso = build_gamecube_iso();
    iso[0x428..0x42c].fill(0xff);
    let blocks = crate::nod::io::block::new(Box::new(iso)).expect("fixture opens");
    let mut disc = GameCubeDisc::new(blocks).expect("header").expect("disc");
    let error = gamecube_disc_id(&mut disc).expect_err("too large");
    assert_eq!(error.kind(), io::ErrorKind::InvalidData);
}

#[test]
fn the_read_ahead_stream_returns_the_file_bytes_with_few_reads() {
    let bytes = (0..3 * 1024 * 1024_u32)
        .map(|index| (index * 31 + (index >> 8)) as u8)
        .collect::<Vec<_>>();
    let path = TempPath::new(
        std::env::temp_dir().join(format!("rom-weaver-read-ahead-{}", std::process::id())),
    );
    fs::write(&*path, &bytes).expect("file");
    let mut stream = ReadAheadStream::new(&path);
    assert_eq!(stream.stream_len().expect("length"), bytes.len() as u64);
    let mut windows = Vec::new();
    let read = |stream: &mut ReadAheadStream, offset: usize, len: usize| {
        let mut buf = vec![0; len];
        stream.read_exact_at(&mut buf, offset as u64).expect("read");
        assert_eq!(buf, bytes[offset..offset + len], "{len} at {offset}");
    };
    for offset in (0..2 * 1024 * 1024).step_by(32 * 1024) {
        read(&mut stream, offset, 32 * 1024);
        if windows.last() != Some(&stream.window_start) {
            windows.push(stream.window_start);
        }
    }
    // 256 KiB, then 512 KiB, 1 MiB and what is left of the file.
    assert_eq!(windows, [0, 256 * 1024, 768 * 1024, 1792 * 1024]);
    read(&mut stream, 100, 1024 * 1024);
    read(&mut stream, bytes.len() - 10, 10);
    let mut past_end = [0; 11];
    let error = stream
        .read_exact_at(&mut past_end, bytes.len() as u64 - 10)
        .expect_err("past the end");
    assert_eq!(error.kind(), io::ErrorKind::UnexpectedEof);
}
