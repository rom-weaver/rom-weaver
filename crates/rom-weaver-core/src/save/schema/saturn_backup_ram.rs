use super::*;
use crate::natural_cmp_by;
use std::cmp::Ordering;

// Backup RAM directory, file-header, and block-chain rules follow the MIT-licensed Game Tools Collection reader:
// https://github.com/RyudoSynbios/game-tools-collection/blob/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/utils/common/saturn/backupRam.ts
// Only the internal backup RAM is supported: 32 KiB plain, or 64 KiB with every logical byte on an odd
// physical byte. Upstream also guesses external cartridge RAM from the zero-block count; this reader
// takes the block size from the accepted dump sizes instead.
const HEADER: &[u8; 16] = b"BackUpRam Format";
const HEADER_COPIES: usize = 4;
const RAM_SIZE: usize = 0x8000;
const INTERLEAVED_SIZE: usize = RAM_SIZE * 2;
/// The dump sizes a backup RAM image may have.
pub(super) const SIZES: [usize; 2] = [RAM_SIZE, INTERLEAVED_SIZE];
const BLOCK_SIZE: usize = 0x40;
const BLOCK_COUNT: usize = RAM_SIZE / BLOCK_SIZE;
const USED_MARK: u8 = 0x80;
const NAME_OFFSET: usize = 4;
const NAME_LENGTH: usize = 12;
const FILE_HEADER_SIZE: usize = 0x20;
const SIZE_OFFSET: usize = 0x20;
const LIST_OFFSET: usize = 0x22;
/// Continuation blocks carry this many tag bytes before the rest of the block list.
const CONTINUATION_TAG: usize = 4;

/// The bytes of one backup RAM file: a 0x20-byte header and the data, without the block lists.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(super) struct SaturnBackupFile {
    /// Physical offsets of the window bytes, in file order.
    offsets: Vec<usize>,
}

/// What a lookup found in the input bytes.
pub(super) enum FileLookup {
    /// The bytes are not internal backup RAM.
    NotBackupRam,
    /// Fewer files than the slot needs, whose names contain the prefix.
    Missing,
    /// The file holds fewer bytes than the window needs.
    TooShort,
    Found(SaturnBackupFile),
}

struct Ram<'a> {
    bytes: &'a [u8],
    interleaved: bool,
}

struct Entry {
    name: Vec<u8>,
    size: usize,
    blocks: Vec<usize>,
}

impl Ram<'_> {
    fn physical(&self, logical: usize) -> usize {
        if self.interleaved {
            logical * 2 + 1
        } else {
            logical
        }
    }

    fn byte(&self, logical: usize) -> Option<u8> {
        self.bytes.get(self.physical(logical)).copied()
    }

    fn u16(&self, logical: usize) -> Option<usize> {
        Some(usize::from(u16::from_be_bytes([
            self.byte(logical)?,
            self.byte(logical + 1)?,
        ])))
    }

    fn has_header_copies(&self) -> bool {
        (0..HEADER_COPIES * HEADER.len())
            .all(|offset| self.byte(offset) == Some(HEADER[offset % HEADER.len()]))
    }

    /// Reads the file that starts at `first`, as upstream `generateRoot` does. `cursor` is the block
    /// the list scan has advanced to, so continuation blocks are not read as files.
    fn entry(&self, cursor: &mut usize, used: &mut Vec<usize>) -> Option<Entry> {
        let first = *cursor;
        let base = first * BLOCK_SIZE;
        let name = (0..NAME_LENGTH)
            .map_while(|index| {
                self.byte(base + NAME_OFFSET + index)
                    .filter(|byte| *byte != 0)
            })
            .collect();
        let size = FILE_HEADER_SIZE + self.u16(base + SIZE_OFFSET)?;
        let mut blocks = vec![first];
        let mut offset = base + LIST_OFFSET;
        loop {
            let index = self.u16(offset)?;
            if index == 0 {
                break;
            }
            offset += 2;
            if offset.is_multiple_of(BLOCK_SIZE) {
                *cursor += 1;
                offset += CONTINUATION_TAG;
                used.push(*cursor);
            }
            if index >= BLOCK_COUNT || blocks.contains(&index) {
                return None;
            }
            blocks.push(index);
            used.push(index);
        }
        Some(Entry { name, size, blocks })
    }

    fn files(&self) -> Vec<Entry> {
        let mut used = Vec::new();
        let mut files = Vec::new();
        let mut cursor = 1;
        while cursor < BLOCK_COUNT {
            if self.byte(cursor * BLOCK_SIZE) == Some(USED_MARK) && !used.contains(&cursor) {
                let first = cursor;
                let marked = used.len();
                match self.entry(&mut cursor, &mut used) {
                    Some(entry) => files.push(entry),
                    None => {
                        trace!(
                            block = first,
                            "skipped a backup RAM file with a broken block list"
                        );
                        cursor = first;
                        used.truncate(marked);
                    }
                }
                used.push(cursor);
            }
            cursor += 1;
        }
        files
    }
}

impl Entry {
    /// The physical-independent offsets of the file bytes: the header, then each block's data after the
    /// block-list bytes, as upstream `getFile` joins them.
    fn offsets(&self) -> Vec<usize> {
        let mut offsets: Vec<usize> = (0..FILE_HEADER_SIZE)
            .map(|index| self.blocks[0] * BLOCK_SIZE + index)
            .collect();
        let mut listed = (self.blocks.len() + 1) * 2;
        for (position, block) in self.blocks.iter().enumerate() {
            let shift = if position == 0 {
                FILE_HEADER_SIZE
            } else {
                CONTINUATION_TAG
            };
            let start = block * BLOCK_SIZE + shift + listed;
            offsets.extend(start..(block + 1) * BLOCK_SIZE);
            listed = listed.saturating_sub(BLOCK_SIZE - shift);
        }
        offsets
    }
}

/// ICU root collation order of ASCII punctuation and symbols, all of which sort before digits.
const PUNCTUATION_ORDER: &[u8] = b" _-,;:!?.'\"()[]{}@*/\\&#%`^+<=>|~$";

/// Orders names like upstream `getRegionSaves`, `a.localeCompare(b, "en", { numeric: true })`
/// (`src/lib/utils/common/saturn/backupRam.ts` in the upstream save-transfer companion), for ASCII: punctuation,
/// then digits, then letters compared case-insensitively; digit runs compare as numbers. Names
/// equal that way put lowercase before uppercase at the first differing letter, and names that
/// differ only in leading zeros compare equal, so a stable sort keeps their RAM order as upstream's does.
fn collation_order(left: &[u8], right: &[u8]) -> Ordering {
    let rank = |byte: u8| -> u16 {
        match PUNCTUATION_ORDER.iter().position(|punct| *punct == byte) {
            Some(at) => at as u16,
            None if byte.is_ascii_digit() => 100,
            None => 200 + u16::from(byte.to_ascii_lowercase()),
        }
    };
    let letter_cases = |name: &[u8]| {
        name.iter()
            .filter(|byte| byte.is_ascii_alphabetic())
            .map(u8::is_ascii_uppercase)
            .collect::<Vec<_>>()
    };
    natural_cmp_by(left, right, |a, b| rank(a).cmp(&rank(b)))
        .then_with(|| letter_cases(left).cmp(&letter_cases(right)))
}

/// How many files whose `window` bytes fit in the 511 usable blocks, the most slots a game can have.
/// A file of `n` blocks holds `58 * n - 30` bytes after its 0x20-byte header, once the block list is
/// counted.
pub(super) const fn max_files(window: usize) -> usize {
    let blocks = (window - 2).div_ceil(58);
    (BLOCK_COUNT - 1) / blocks
}

fn open(bytes: &[u8]) -> Option<Ram<'_>> {
    let ram = match bytes.len() {
        RAM_SIZE => Ram {
            bytes,
            interleaved: false,
        },
        INTERLEAVED_SIZE => Ram {
            bytes,
            interleaved: true,
        },
        _ => return None,
    };
    ram.has_header_copies().then_some(ram)
}

impl SaturnBackupFile {
    /// Finds the `slot`th (0-based) file whose name contains `name` and keeps its first `window`
    /// bytes. Matching files are ordered by name with digit runs compared as numbers, as upstream
    /// `getRegionSaves` orders them, so each file is one slot.
    pub(super) fn find(bytes: &[u8], name: &str, slot: usize, window: usize) -> FileLookup {
        let Some(ram) = open(bytes) else {
            return FileLookup::NotBackupRam;
        };
        let mut matches: Vec<Entry> = ram
            .files()
            .into_iter()
            .filter(|file| {
                file.name
                    .windows(name.len())
                    .any(|part| part == name.as_bytes())
            })
            .collect();
        matches.sort_by(|left, right| collation_order(&left.name, &right.name));
        if slot >= matches.len() {
            return FileLookup::Missing;
        }
        let file = matches.swap_remove(slot);
        let mut offsets = file.offsets();
        if file.size.min(offsets.len()) < window {
            return FileLookup::TooShort;
        }
        offsets.truncate(window);
        let interleaved = ram.interleaved;
        FileLookup::Found(Self {
            offsets: offsets
                .into_iter()
                .map(|offset| if interleaved { offset * 2 + 1 } else { offset })
                .collect(),
        })
    }

    pub(super) fn len(&self) -> usize {
        self.offsets.len()
    }

    /// The file window in order.
    pub(super) fn read(&self, ram: &[u8]) -> Vec<u8> {
        self.offsets.iter().map(|offset| ram[*offset]).collect()
    }

    /// A copy of `ram` with the window written back. Every other byte, including the interleave
    /// padding, is unchanged.
    pub(super) fn write(&self, ram: &[u8], window: &[u8]) -> Result<Vec<u8>> {
        if window.len() != self.len() {
            return Err(validation(
                "save_file_size_changed",
                "the edited file no longer fits its backup RAM blocks",
            ));
        }
        let mut out = ram.to_vec();
        for (offset, byte) in self.offsets.iter().zip(window) {
            out[*offset] = *byte;
        }
        Ok(out)
    }
}

#[cfg(test)]
pub(super) mod test_support {
    use super::*;

    /// One backup RAM file: `window` is the 0x20-byte header and the data. The builder sets the used
    /// mark, the name, and the size word. The file starts at block `first`, lists the sequential
    /// continuation blocks its block list needs, then the `data` blocks in order.
    pub(in crate::save::schema) struct TestFile<'a> {
        pub name: &'a str,
        pub window: Vec<u8>,
        pub first: usize,
        pub data: Vec<usize>,
    }

    /// The data blocks `count` bytes need after the first block and the list blocks.
    fn continuation_blocks(data_blocks: usize) -> usize {
        (0..)
            .find(|blocks| {
                let list = (1 + blocks + data_blocks + 1) * 2;
                list.saturating_sub(FILE_HEADER_SIZE).div_ceil(0x3c) <= *blocks
            })
            .expect("a continuation count exists")
    }

    /// Builds the logical 32 KiB image; `interleave` spreads it over the odd bytes of a 64 KiB image.
    pub(in crate::save::schema) fn ram(files: &[TestFile], interleave: bool) -> Vec<u8> {
        let mut logical = vec![0u8; RAM_SIZE];
        for copy in 0..HEADER_COPIES {
            logical[copy * 16..(copy + 1) * 16].copy_from_slice(HEADER);
        }
        for file in files {
            let continuation = continuation_blocks(file.data.len());
            let mut chain = vec![file.first];
            chain.extend((1..=continuation).map(|step| file.first + step));
            chain.extend(&file.data);
            let mut window = file.window.clone();
            window[0] = USED_MARK;
            window[NAME_OFFSET..NAME_OFFSET + NAME_LENGTH].fill(0);
            window[NAME_OFFSET..NAME_OFFSET + file.name.len()]
                .copy_from_slice(file.name.as_bytes());
            let mut stream = ((window.len() - FILE_HEADER_SIZE) as u16)
                .to_be_bytes()
                .to_vec();
            for block in &chain[1..] {
                stream.extend((*block as u16).to_be_bytes());
            }
            stream.extend([0, 0]);
            let list = stream.len();
            stream.extend(&window[FILE_HEADER_SIZE..]);
            let base = file.first * BLOCK_SIZE;
            logical[base..base + FILE_HEADER_SIZE].copy_from_slice(&window[..FILE_HEADER_SIZE]);
            let mut rest = stream.as_slice();
            for (position, block) in chain.iter().enumerate() {
                let shift = if position == 0 {
                    FILE_HEADER_SIZE
                } else {
                    // A used mark in a tag must not start a file.
                    logical[block * BLOCK_SIZE] = USED_MARK;
                    CONTINUATION_TAG
                };
                let start = block * BLOCK_SIZE + shift;
                let take = (BLOCK_SIZE - shift).min(rest.len());
                logical[start..start + take].copy_from_slice(&rest[..take]);
                rest = &rest[take..];
            }
            assert!(
                rest.is_empty(),
                "the file needs more blocks ({list} list bytes)"
            );
        }
        if !interleave {
            return logical;
        }
        logical
            .iter()
            .enumerate()
            .flat_map(|(index, byte)| [0xa0 | (index % 16) as u8, *byte])
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::test_support::{TestFile, ram};
    use super::*;

    const NAME: &str = "GAME_";

    fn window(length: usize) -> Vec<u8> {
        (0..length).map(|index| (index * 7 + 3) as u8).collect()
    }

    fn file<'a>(name: &'a str, first: usize, data: Vec<usize>, length: usize) -> TestFile<'a> {
        TestFile {
            name,
            window: window(length),
            first,
            data,
        }
    }

    fn found(bytes: &[u8], window: usize) -> SaturnBackupFile {
        match SaturnBackupFile::find(bytes, NAME, 0, window) {
            FileLookup::Found(file) => file,
            _ => panic!("the file was not found"),
        }
    }

    /// Eleven blocks of data hold 0x2d4 bytes; the list needs one continuation block.
    fn files() -> Vec<TestFile<'static>> {
        vec![
            file("OTHER_FILE", 2, vec![5, 6], 0x60),
            file("GAME_01", 10, (60..80).rev().collect(), 0x4a0),
        ]
    }

    fn ram_files(bytes: &[u8]) -> usize {
        open(bytes).expect("backup RAM").files().len()
    }

    #[test]
    fn plain_and_interleaved_images_read_the_same_window() {
        let plain = ram(&files(), false);
        let wide = ram(&files(), true);
        assert_eq!((plain.len(), wide.len()), (RAM_SIZE, INTERLEAVED_SIZE));
        let expected = {
            let mut window = window(0x4a0);
            window[0] = USED_MARK;
            window[4..16].fill(0);
            window[4..11].copy_from_slice(b"GAME_01");
            window
        };
        for bytes in [&plain, &wide] {
            let file = found(bytes, 0x4a0);
            assert_eq!(file.read(bytes), expected);
        }
    }

    #[test]
    fn a_prefix_window_covers_the_first_bytes_of_the_file() {
        let plain = ram(&files(), false);
        let full = found(&plain, 0x4a0).read(&plain);
        assert_eq!(found(&plain, 0x100).read(&plain), full[..0x100]);
    }

    #[test]
    fn a_write_changes_only_the_window_and_keeps_the_interleave_padding() {
        for interleave in [false, true] {
            let bytes = ram(&files(), interleave);
            let file = found(&bytes, 0x4a0);
            let mut edited = file.read(&bytes);
            edited[0x40] ^= 0xff;
            edited[0x4a0 - 1] ^= 0x0f;
            let out = file.write(&bytes, &edited).unwrap();
            let changed: Vec<usize> = (0..bytes.len()).filter(|i| bytes[*i] != out[*i]).collect();
            assert_eq!(changed.len(), 2);
            assert!(changed.iter().all(|offset| !interleave || offset % 2 == 1));
            assert_eq!(file.read(&out), edited);
            assert_eq!(file.write(&bytes, &file.read(&bytes)).unwrap(), bytes);
        }
    }

    #[test]
    fn continuation_and_data_blocks_are_not_read_as_files() {
        let list = files();
        let bytes = ram(&list, false);
        assert_eq!(bytes[11 * BLOCK_SIZE], USED_MARK);
        assert_eq!(bytes[60 * BLOCK_SIZE], USED_MARK);
        assert_eq!(ram_files(&bytes), 2);
        assert!(matches!(
            SaturnBackupFile::find(&bytes, "OTHER", 0, 0x60),
            FileLookup::Found(_)
        ));
        assert!(matches!(
            SaturnBackupFile::find(&bytes, "GAME_", 0, 0x20),
            FileLookup::Found(_)
        ));
    }

    #[test]
    fn an_unlisted_continuation_block_is_skipped_like_upstream() {
        // Upstream `generateRoot` steps over the block that holds the rest of the block list even when
        // the list does not name it. Here that block starts with a used mark and its bytes at 0x20
        // and 0x22 are zero data, so read as a file it would be a valid file with no blocks.
        let zeroed = TestFile {
            name: "GAME_01",
            window: vec![0; 0x4a0],
            first: 10,
            data: (60..80).rev().collect(),
        };
        let mut bytes = ram(&[zeroed], false);
        let continuation = 11 * BLOCK_SIZE;
        assert_eq!(bytes[continuation], USED_MARK);
        assert_eq!(&bytes[continuation + 0x20..continuation + 0x24], &[0; 4]);
        // The first listed block is the continuation block itself; list a free block instead.
        let first_listed = 10 * BLOCK_SIZE + LIST_OFFSET;
        assert_eq!(bytes[first_listed..first_listed + 2], 11u16.to_be_bytes());
        bytes[first_listed..first_listed + 2].copy_from_slice(&100u16.to_be_bytes());
        assert_eq!(ram_files(&bytes), 1);
    }

    #[test]
    fn names_order_like_upstream_locale_compare() {
        // `node -e` over these names with `a.localeCompare(b, "en", { numeric: true })`.
        let expected = [
            "_X",
            "1X",
            "a",
            "A",
            "A 1",
            "A_2",
            "A_9",
            "A_10",
            "A-1",
            "A.1",
            "A1",
            "ab",
            "aB",
            "Ab",
            "AB",
            "B",
            "HOLY_ARK__",
            "HOLY_ARK_1",
            "HOLY_ARK_A",
            "SF3__",
            "SF3_9",
            "SF3_10",
            "SFORCE31_a",
            "SFORCE31_B",
            "ZZ@",
            "ZZ#",
            "ZZ~",
            "ZZ$",
        ];
        let mut names = expected;
        names.reverse();
        names.sort_by(|left, right| collation_order(left.as_bytes(), right.as_bytes()));
        assert_eq!(names, expected);
        // localeCompare returns 0 both ways for names that differ only in leading zeros.
        for [left, right] in [["SF3_01", "SF3_1"], ["a01", "a1"]] {
            assert_eq!(
                collation_order(left.as_bytes(), right.as_bytes()),
                Ordering::Equal
            );
            assert_eq!(
                collation_order(right.as_bytes(), left.as_bytes()),
                Ordering::Equal
            );
        }
        assert_eq!(max_files(0x3288), 2);
        assert_eq!(max_files(0x3f98), 1);
        assert_eq!(max_files(0xbdc), 9);
    }

    #[test]
    fn missing_short_and_garbage_inputs_are_rejected() {
        let bytes = ram(&files(), false);
        assert!(matches!(
            SaturnBackupFile::find(&bytes, "ABSENT", 0, 0x20),
            FileLookup::Missing
        ));
        assert!(matches!(
            SaturnBackupFile::find(&bytes, "GAME_", 0, 0x4a1),
            FileLookup::TooShort
        ));
        let mut twin = files();
        twin.push(file("GAME_02", 100, vec![101, 102], 0x80));
        let twins = ram(&twin, false);
        for slot in 0..2 {
            assert!(matches!(
                SaturnBackupFile::find(&twins, NAME, slot, 0x20),
                FileLookup::Found(_)
            ));
        }
        assert!(matches!(
            SaturnBackupFile::find(&twins, NAME, 2, 0x20),
            FileLookup::Missing
        ));
        let mut wrong_header = bytes.clone();
        wrong_header[0x30] ^= 1;
        for garbage in [
            wrong_header,
            bytes[..RAM_SIZE - 1].to_vec(),
            vec![0; RAM_SIZE],
            vec![0xff; INTERLEAVED_SIZE],
            Vec::new(),
        ] {
            assert!(matches!(
                SaturnBackupFile::find(&garbage, NAME, 0, 0x20),
                FileLookup::NotBackupRam
            ));
        }
    }

    #[test]
    fn a_file_with_a_broken_block_list_is_skipped() {
        let mut bytes = ram(&files(), false);
        // Point the first listed block of GAME_01 outside the RAM.
        let base = 10 * BLOCK_SIZE;
        bytes[base + 0x22..base + 0x24].copy_from_slice(&0x7fffu16.to_be_bytes());
        assert!(matches!(
            SaturnBackupFile::find(&bytes, NAME, 0, 0x20),
            FileLookup::Missing
        ));
    }

    #[test]
    fn a_window_of_the_wrong_length_is_not_written() {
        let bytes = ram(&files(), false);
        let file = found(&bytes, 0x40);
        assert!(file.write(&bytes, &[0; 0x3f]).is_err());
    }
}
