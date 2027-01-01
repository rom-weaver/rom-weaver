//! Unit coverage for the vendored xdvdfs write/read path
//! (`src/xdvdfs/{layout.rs,read.rs,write/dirtab.rs,write/img.rs}`).
//!
//! Round-trips a small synthetic directory tree through
//! `write::img::create_xdvdfs_image` and back through
//! `write::fs::XDVDFSFilesystem` (the same pair the xiso container handler
//! uses to repack an image), plus direct unit coverage of the pure
//! `layout.rs` structures and `write::dirtab` table building.

use std::{
    fs::{self, File},
    io::BufReader,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

use blockdev::OffsetWrapper;
use write::dirtab::DirectoryEntryTableWriter;
use write::fs::{Filesystem, PathVec, StdFilesystem, XDVDFSFilesystem};
use write::img::create_xdvdfs_image;

use super::*;

/// The generic `Filesystem<RawHandle, E>` trait only needs `RawHandle` to
/// pick a `BlockDeviceWrite` impl to write back through, which these
/// read-only round-trip tests never do; `std::fs::File` is used purely to
/// pin the otherwise-ambiguous type parameter.
type ImageFilesystem =
    XDVDFSFilesystem<std::io::Error, OffsetWrapper<BufReader<File>, std::io::Error>>;

fn read_dir(image_fs: &mut ImageFilesystem, dir: &PathVec) -> Vec<write::fs::FileEntry> {
    <ImageFilesystem as Filesystem<File, std::io::Error>>::read_dir(image_fs, dir).unwrap()
}

fn copy_file_buf(image_fs: &mut ImageFilesystem, path: &PathVec, buf: &mut [u8]) -> u64 {
    <ImageFilesystem as Filesystem<File, std::io::Error>>::copy_file_buf(image_fs, path, buf, 0)
        .unwrap()
}

struct TempDir(PathBuf);

impl TempDir {
    fn new(tag: &str) -> Self {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let path = std::env::temp_dir().join(format!(
            "rom-weaver-xdvdfs-test-{tag}-{}-{nanos}",
            std::process::id()
        ));
        fs::create_dir_all(&path).unwrap();
        Self(path)
    }

    fn path(&self) -> &Path {
        &self.0
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

/// Builds a small source directory tree:
/// ```text
/// root/
///   top.txt        (11 bytes)
///   sub/
///     nested.bin   (4096 bytes)
/// ```
fn build_source_tree(root: &Path) {
    fs::write(root.join("top.txt"), b"hello world").unwrap();
    let sub = root.join("sub");
    fs::create_dir_all(&sub).unwrap();
    let nested_payload: Vec<u8> = (0..4096_u32).map(|value| (value % 256) as u8).collect();
    fs::write(sub.join("nested.bin"), &nested_payload).unwrap();
}

/// Packs `source_root` into a fresh XDVDFS image file and returns its path.
fn pack_image(temp: &TempDir, source_root: &Path) -> PathBuf {
    let image_path = temp.path().join("image.iso");
    let mut image_file = File::create(&image_path).unwrap();
    let mut fs = StdFilesystem::create(source_root);
    create_xdvdfs_image(&mut fs, &mut image_file, |_progress| {}).expect("packing should succeed");
    image_path
}

fn open_image_filesystem(image_path: &Path) -> Option<ImageFilesystem> {
    let file = File::open(image_path).unwrap();
    let device = OffsetWrapper::new(BufReader::new(file)).ok()?;
    XDVDFSFilesystem::new(device)
}

// --- Round trip: write a directory tree, then read it back -----------------

#[test]
fn write_then_read_round_trips_directory_listing_and_file_sizes() {
    let temp = TempDir::new("round-trip");
    let source_root = temp.path().join("source");
    fs::create_dir_all(&source_root).unwrap();
    build_source_tree(&source_root);

    let image_path = pack_image(&temp, &source_root);
    let mut image_fs =
        open_image_filesystem(&image_path).expect("freshly packed image should be readable");

    let root_listing = read_dir(&mut image_fs, &PathVec::default());
    let mut names: Vec<_> = root_listing
        .iter()
        .map(|entry| entry.name.clone())
        .collect();
    names.sort();
    assert_eq!(names, vec!["sub", "top.txt"]);

    let top_entry = root_listing
        .iter()
        .find(|entry| entry.name == "top.txt")
        .unwrap();
    assert!(matches!(top_entry.file_type, write::fs::FileType::File));
    assert_eq!(top_entry.len, 11);

    let sub_entry = root_listing
        .iter()
        .find(|entry| entry.name == "sub")
        .unwrap();
    assert!(matches!(
        sub_entry.file_type,
        write::fs::FileType::Directory
    ));

    let sub_path = PathVec::from_base(&PathVec::default(), "sub");
    let sub_listing = read_dir(&mut image_fs, &sub_path);
    assert_eq!(sub_listing.len(), 1);
    assert_eq!(sub_listing[0].name, "nested.bin");
    assert_eq!(sub_listing[0].len, 4096);
}

#[test]
fn write_then_read_round_trips_file_bytes() {
    let temp = TempDir::new("round-trip-bytes");
    let source_root = temp.path().join("source");
    fs::create_dir_all(&source_root).unwrap();
    build_source_tree(&source_root);

    let image_path = pack_image(&temp, &source_root);
    let mut image_fs =
        open_image_filesystem(&image_path).expect("freshly packed image should be readable");

    let root_listing = read_dir(&mut image_fs, &PathVec::default());
    let top_entry = root_listing
        .iter()
        .find(|entry| entry.name == "top.txt")
        .unwrap();

    let mut buf = vec![0_u8; top_entry.len as usize];
    let path = PathVec::from_base(&PathVec::default(), "top.txt");
    let read = copy_file_buf(&mut image_fs, &path, &mut buf);
    assert_eq!(read as usize, buf.len());
    assert_eq!(&buf, b"hello world");
}

// --- Corrupt-image error case -----------------------------------------------

#[test]
fn opening_a_corrupted_image_fails_cleanly_rather_than_panicking() {
    let temp = TempDir::new("corrupt");
    let source_root = temp.path().join("source");
    fs::create_dir_all(&source_root).unwrap();
    build_source_tree(&source_root);

    let image_path = pack_image(&temp, &source_root);

    // The volume descriptor lives at sector 32 (offset 32 * SECTOR_SIZE) and
    // must start with the `VOLUME_HEADER_MAGIC` bytes. Corrupting that
    // header must make the image unreadable, not panic.
    let mut bytes = fs::read(&image_path).unwrap();
    let volume_offset = 32 * layout::SECTOR_SIZE as usize;
    bytes[volume_offset..volume_offset + 8].fill(0xFF);
    fs::write(&image_path, &bytes).unwrap();

    assert!(open_image_filesystem(&image_path).is_none());
}

#[test]
fn opening_a_truncated_image_fails_cleanly_rather_than_panicking() {
    let temp = TempDir::new("truncated");
    let source_root = temp.path().join("source");
    fs::create_dir_all(&source_root).unwrap();
    build_source_tree(&source_root);

    let image_path = pack_image(&temp, &source_root);

    // Cut the image off entirely before the volume descriptor sector.
    let bytes = fs::read(&image_path).unwrap();
    let truncated_len = (16 * layout::SECTOR_SIZE as usize).min(bytes.len());
    fs::write(&image_path, &bytes[..truncated_len]).unwrap();

    assert!(open_image_filesystem(&image_path).is_none());
}

// --- Pure layout.rs structures ----------------------------------------------

#[test]
fn directory_entry_table_offset_math() {
    let table = layout::DirectoryEntryTable::new(4096, 40);
    let offset = table.offset::<std::io::Error>(100).unwrap();
    assert_eq!(offset, 40 * layout::SECTOR_SIZE as u64 + 100);

    // An offset at or beyond the declared size is out of bounds.
    assert!(table.offset::<std::io::Error>(4096).is_err());
}

#[test]
fn volume_descriptor_round_trips_through_serialize_and_deserialize() {
    let root_table = layout::DirectoryEntryTable::new(2048, 33);
    let volume = layout::VolumeDescriptor::new(root_table);
    assert!(volume.is_valid());

    let serialized = volume.serialize::<std::io::Error>().unwrap();
    assert_eq!(serialized.len(), layout::SECTOR_SIZE as usize);

    let mut buf = [0_u8; 0x800];
    buf.copy_from_slice(&serialized);
    let deserialized = layout::VolumeDescriptor::deserialize::<std::io::Error>(&buf).unwrap();
    assert!(deserialized.is_valid());
    // `DiskRegion` is `#[repr(packed)]`; copy each field into a local before
    // comparing to avoid an unaligned-reference error.
    let region = deserialized.root_table.region;
    let sector = region.sector;
    let size = region.size;
    assert_eq!(sector, 33);
    assert_eq!(size, 2048);
}

#[test]
fn volume_descriptor_deserialize_rejects_garbage_bytes() {
    // A buffer of the right length but the wrong magic still deserializes
    // structurally (bincode has no magic-check of its own), but `is_valid`
    // must report it as not a real volume descriptor.
    let buf = [0x41_u8; 0x800];
    let volume = layout::VolumeDescriptor::deserialize::<std::io::Error>(&buf).unwrap();
    assert!(!volume.is_valid());
}

// --- write::dirtab table building -------------------------------------------

#[test]
fn directory_entry_table_writer_rejects_names_that_are_too_long() {
    let mut writer = DirectoryEntryTableWriter::default();
    let long_name = "a".repeat(300);
    let err = writer
        .add_file::<std::io::Error>(&long_name, 10)
        .unwrap_err();
    assert!(matches!(err, util::Error::NameTooLong));
}

#[test]
fn directory_entry_table_writer_rejects_duplicate_names() {
    let mut writer = DirectoryEntryTableWriter::default();
    writer.add_file::<std::io::Error>("dup.bin", 10).unwrap();
    let err = writer
        .add_file::<std::io::Error>("dup.bin", 20)
        .unwrap_err();
    assert!(matches!(err, util::Error::InvalidFileName));
}

#[test]
fn directory_entry_table_writer_computes_a_nonzero_size_for_entries() {
    let mut writer = DirectoryEntryTableWriter::default();
    writer.add_file::<std::io::Error>("a.bin", 100).unwrap();
    writer.add_file::<std::io::Error>("b.bin", 200).unwrap();
    writer.compute_size::<std::io::Error>().unwrap();
    assert!(writer.dirtab_size() > 0);
}

struct BoundedImage {
    bytes: Vec<u8>,
    reads_left: usize,
}

impl blockdev::BlockDeviceRead<std::io::Error> for BoundedImage {
    fn read(&mut self, offset: u64, buffer: &mut [u8]) -> std::io::Result<()> {
        self.reads_left = self
            .reads_left
            .checked_sub(1)
            .ok_or_else(|| std::io::Error::other("bounded fixture read limit exceeded"))?;
        let start = offset as usize;
        let source = self
            .bytes
            .get(start..start + buffer.len())
            .ok_or_else(|| std::io::Error::from(std::io::ErrorKind::UnexpectedEof))?;
        buffer.copy_from_slice(source);
        Ok(())
    }
}

fn cyclic_image(directory_cycle: bool) -> (layout::DirectoryEntryTable, BoundedImage) {
    let table = layout::DirectoryEntryTable::new(2048, 33);
    let mut bytes = vec![0; 34 * layout::SECTOR_SIZE as usize];
    let volume = layout::VolumeDescriptor::new(table)
        .serialize::<std::io::Error>()
        .unwrap();
    bytes[32 * 2048..33 * 2048].copy_from_slice(&volume);
    let base = 33 * 2048;
    if directory_cycle {
        bytes[base + 4..base + 8].copy_from_slice(&33_u32.to_le_bytes());
        bytes[base + 8..base + 12].copy_from_slice(&2048_u32.to_le_bytes());
        bytes[base + 12] = 0x10;
        bytes[base + 13] = 4;
        bytes[base + 14..base + 18].copy_from_slice(b"loop");
    } else {
        bytes[base..base + 2].copy_from_slice(&8_u16.to_le_bytes());
        bytes[base + 13] = 1;
        bytes[base + 14] = b'z';
        bytes[base + 32..base + 34].copy_from_slice(&8_u16.to_le_bytes());
        bytes[base + 45] = 1;
        bytes[base + 46] = b'm';
    }
    (
        table,
        BoundedImage {
            bytes,
            reads_left: 64,
        },
    )
}

#[test]
fn cyclic_directory_node_is_rejected_by_tree_walk() {
    let (table, mut image) = cyclic_image(false);
    let error = table.walk_dirent_tree(&mut image).unwrap_err();
    assert!(error.to_string().contains("Cyclic directory"), "{error}");
}

#[test]
fn cyclic_directory_node_is_rejected_by_path_lookup() {
    let (table, mut image) = cyclic_image(false);
    let error = table.walk_path(&mut image, "/a").unwrap_err();
    assert!(error.to_string().contains("Cyclic directory"), "{error}");
}

#[test]
fn cyclic_directory_recursion_is_rejected_by_file_tree() {
    let (table, mut image) = cyclic_image(true);
    let error = table.file_tree(&mut image).unwrap_err();
    assert!(error.to_string().contains("Cyclic directory"), "{error}");
}

#[test]
fn cyclic_directory_recursion_is_rejected_during_rebuild() {
    let (_, image) = cyclic_image(true);
    let mut filesystem = XDVDFSFilesystem::new(image).unwrap();
    let mut output = UnwrittenOutput;
    let error = create_xdvdfs_image(&mut filesystem, &mut output, |_| {}).unwrap_err();
    assert!(error.to_string().contains("Cyclic directory"), "{error}");
}

struct UnwrittenOutput;

impl blockdev::BlockDeviceWrite<std::io::Error> for UnwrittenOutput {
    fn write(&mut self, _offset: u64, _buffer: &[u8]) -> std::io::Result<()> {
        panic!("cyclic input must be rejected before writing output");
    }

    fn len(&mut self) -> std::io::Result<u64> {
        Ok(0)
    }
}

#[test]
fn shared_directory_extent_is_allowed_when_it_is_not_an_ancestor() {
    let (table, mut image) = cyclic_image(true);
    image.bytes.resize(35 * 2048, 0);
    let base = 33 * 2048;
    image.bytes[base + 2..base + 4].copy_from_slice(&8_u16.to_le_bytes());
    image.bytes[base + 4..base + 8].copy_from_slice(&34_u32.to_le_bytes());
    image.bytes[base + 13] = 1;
    image.bytes[base + 14] = b'a';
    let entry = image.bytes[base..base + 15].to_vec();
    image.bytes[base + 32..base + 47].copy_from_slice(&entry);
    image.bytes[base + 34..base + 36].fill(0);
    image.bytes[base + 46] = b'b';
    image.bytes[34 * 2048 + 13] = 1;
    image.bytes[34 * 2048 + 14] = b'c';

    let entries = table.file_tree(&mut image).unwrap();
    assert_eq!(entries.len(), 4);
    assert!(entries.iter().any(|(parent, _)| parent == "/a"));
    assert!(entries.iter().any(|(parent, _)| parent == "/b"));
}

#[test]
fn empty_directory_extent_may_use_an_ancestor_sector() {
    let (table, mut image) = cyclic_image(true);
    image.bytes[33 * 2048 + 8..33 * 2048 + 12].fill(0);
    assert_eq!(table.file_tree(&mut image).unwrap().len(), 1);
    assert!(table.walk_path(&mut image, "/loop").is_ok());
}

#[test]
fn errors_convert_to_their_display_text() {
    let error = util::Error::<std::io::Error>::DirectoryEmpty;
    let text = error.to_string();

    assert!(!text.is_empty());
    assert_eq!(String::from(error), text);
}

#[test]
fn a_name_that_prefixes_another_sorts_before_it() {
    use std::cmp::Ordering;

    assert_eq!(util::cmp_ignore_case_utf8("a", "AB"), Ordering::Less);
    assert_eq!(util::cmp_ignore_case_utf8("AB", "a"), Ordering::Greater);
    assert_eq!(util::cmp_ignore_case_utf8("ab", "AB"), Ordering::Equal);
}

#[test]
fn a_blank_directory_entry_is_not_listed() {
    for fill in [0x00, 0xff] {
        let table = layout::DirectoryEntryTable::new(2048, 33);
        let mut bytes = vec![0; 34 * layout::SECTOR_SIZE as usize];
        bytes[33 * 2048..33 * 2048 + 0xe].fill(fill);
        let mut image = BoundedImage {
            bytes,
            reads_left: 64,
        };

        let entries = table
            .walk_dirent_tree(&mut image)
            .expect("walk a blank table");

        assert!(entries.is_empty(), "fill {fill:#04x}: {entries:?}");
    }
}

#[test]
fn the_volume_descriptor_reads_its_root_entry() {
    let (table, mut image) = cyclic_image(false);

    let root = layout::VolumeDescriptor::new(table)
        .root_dirent(&mut image)
        .expect("read the root entry")
        .expect("the root table holds an entry");

    assert_eq!(root.name_str::<std::io::Error>().unwrap(), "z");
}

#[test]
fn path_lookup_rejects_an_empty_path_and_the_root() {
    let (table, mut image) = cyclic_image(false);

    for path in ["", "/"] {
        let error = table.walk_path(&mut image, path).unwrap_err();
        assert!(matches!(error, util::Error::NoDirent), "{path:?}: {error}");
    }
}

#[test]
fn path_lookup_rejects_a_directory_that_holds_itself() {
    let (table, mut image) = cyclic_image(true);

    let error = table.walk_path(&mut image, "/loop").unwrap_err();

    assert!(matches!(error, util::Error::CyclicDirectory), "{error}");
}

#[test]
fn tree_walk_follows_the_right_child() {
    let table = layout::DirectoryEntryTable::new(2048, 33);
    let mut bytes = vec![0; 34 * layout::SECTOR_SIZE as usize];
    let base = 33 * 2048;
    // `a` at offset 0 with `b` as its right child, 8 words (32 bytes) on.
    bytes[base + 2..base + 4].copy_from_slice(&8_u16.to_le_bytes());
    bytes[base + 13] = 1;
    bytes[base + 14] = b'a';
    bytes[base + 45] = 1;
    bytes[base + 46] = b'b';
    let mut image = BoundedImage {
        bytes,
        reads_left: 64,
    };

    let names: Vec<String> = table
        .walk_dirent_tree(&mut image)
        .expect("walk both entries")
        .iter()
        .map(|entry| entry.name_str::<std::io::Error>().unwrap().into_owned())
        .collect();

    assert_eq!(names, ["a", "b"]);
}

#[test]
fn required_sectors_rounds_up_only_a_partial_sector() {
    for (bytes, sectors) in [(0, 1), (1, 1), (2048, 1), (2049, 2), (4096, 2)] {
        assert_eq!(
            write::sector::required_sectors(bytes),
            sectors,
            "{bytes} bytes"
        );
    }
}

#[test]
fn a_directory_entry_points_to_both_of_its_subtrees() {
    let mut writer = DirectoryEntryTableWriter::default();
    for name in ["a", "b", "c"] {
        writer.add_file::<std::io::Error>(name, 1).unwrap();
    }
    writer.compute_size::<std::io::Error>().unwrap();
    let table = writer
        .disk_repr::<std::io::Error>(&mut write::sector::SectorAllocator::default())
        .unwrap()
        .entry_table;
    // Entries of 16 bytes with the root `b` first. Offsets count 4-byte words.
    assert_eq!(table[0xe..0xf], *b"b");
    assert_eq!(table[..4], [4, 0, 8, 0]);
    assert_eq!(table[16 + 0xe], b'a');
    assert_eq!(table[32 + 0xe], b'c');
}

#[test]
fn a_directory_entry_never_crosses_a_sector() {
    let mut writer = DirectoryEntryTableWriter::default();
    for index in 0..60 {
        // 14 bytes and a 30-byte name: 46 entries leave 24 bytes of the first sector.
        writer
            .add_file::<std::io::Error>(&format!("{index:030}"), 1)
            .unwrap();
    }
    writer.compute_size::<std::io::Error>().unwrap();
    assert_eq!(writer.dirtab_size(), 2048 + 14 * 44);
}
