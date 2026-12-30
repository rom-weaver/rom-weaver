//! Copies must finish after an interrupted read and stop at a real error.
//! They must never confuse two files.

use std::{
    fs,
    io::{self, Read},
};

use assert_fs::TempDir;
use rom_weaver_core::{
    CancellationToken, RomWeaverError, copy_cancelable, copy_file_naming_paths,
    paths_refer_to_same_file,
};

/// Fails once, partway through, with `kind`, and then carries on.
struct FailsOnce {
    chunks: Vec<&'static [u8]>,
    fail_before: usize,
    kind: Option<io::ErrorKind>,
}

impl Read for FailsOnce {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        if self.chunks.len() == self.fail_before
            && let Some(kind) = self.kind.take()
        {
            return Err(kind.into());
        }
        if self.chunks.is_empty() {
            return Ok(0);
        }
        let chunk = self.chunks.remove(0);
        buffer[..chunk.len()].copy_from_slice(chunk);
        Ok(chunk.len())
    }
}

#[test]
fn copy_cancelable_finishes_after_an_interrupted_read() {
    let mut reader = FailsOnce {
        chunks: vec![b"first ", b"second ", b"third"],
        fail_before: 2,
        kind: Some(io::ErrorKind::Interrupted),
    };
    let mut output = Vec::new();
    let copied = copy_cancelable(&mut reader, &mut output, &CancellationToken::new())
        .expect("an interrupted read is retried");
    assert_eq!(output, b"first second third");
    assert_eq!(copied, output.len() as u64);
}

#[test]
fn copy_cancelable_reports_a_read_that_fails_partway() {
    let mut reader = FailsOnce {
        chunks: vec![b"first ", b"second"],
        fail_before: 1,
        kind: Some(io::ErrorKind::UnexpectedEof),
    };
    let mut output = Vec::new();
    let error = copy_cancelable(&mut reader, &mut output, &CancellationToken::new())
        .expect_err("a partial copy must not pass as a whole one");
    assert!(
        matches!(&error, RomWeaverError::Io(error) if error.kind() == io::ErrorKind::UnexpectedEof),
        "{error:?}"
    );
}

#[test]
fn copy_file_naming_paths_copies_the_bytes_and_names_the_path_at_fault() {
    let temp = TempDir::new().expect("temp dir");
    let source = temp.path().join("game.rom");
    let copy = temp.path().join("copy.rom");
    fs::write(&source, b"cartridge").expect("write source");

    assert_eq!(copy_file_naming_paths(&source, &copy).expect("copy"), 9);
    assert_eq!(fs::read(&copy).expect("read copy"), b"cartridge");

    let missing = temp.path().join("missing.rom");
    let error = copy_file_naming_paths(&missing, &copy)
        .expect_err("a missing source")
        .to_string();
    assert!(error.contains("missing.rom"), "{error}");

    let blocked = temp.path().join("no-such-folder").join("copy.rom");
    let error = copy_file_naming_paths(&source, &blocked)
        .expect_err("a missing destination folder")
        .to_string();
    assert!(error.contains("no-such-folder"), "{error}");
    assert_eq!(fs::read(&source).expect("read source"), b"cartridge");
}

#[test]
fn paths_refer_to_same_file_needs_the_same_file_and_not_the_same_bytes() {
    let temp = TempDir::new().expect("temp dir");
    let source = temp.path().join("game.rom");
    let linked = temp.path().join("linked.rom");
    let twin = temp.path().join("twin.rom");
    fs::create_dir(temp.path().join("folder")).expect("folder");
    fs::write(&source, b"cartridge").expect("write source");
    fs::write(&twin, b"cartridge").expect("write twin");
    fs::hard_link(&source, &linked).expect("hard link");

    assert!(paths_refer_to_same_file(&source, &source));
    assert!(paths_refer_to_same_file(
        &source,
        &temp.path().join("folder").join("..").join("game.rom")
    ));
    assert!(paths_refer_to_same_file(&source, &linked));
    assert!(!paths_refer_to_same_file(&source, &twin));
    assert!(!paths_refer_to_same_file(
        &source,
        &temp.path().join("missing.rom")
    ));
}
