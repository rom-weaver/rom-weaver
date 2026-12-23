use super::*;

// Controller Pak layout and page-chain rules follow the MIT-licensed Game Tools Collection reader:
// https://github.com/RyudoSynbios/game-tools-collection/blob/ea24938c403e5e6b54a14d701b791f654080faa5/src/lib/utils/common/nintendo64/mpk.ts
pub(super) const PAK_SIZE: usize = 0x8000;
const PAGE_SIZE: usize = 0x100;
const PAGE_COUNT: usize = PAK_SIZE / PAGE_SIZE;
/// Pages 0 to 4 hold the pak's own tables; note data starts after them.
const FIRST_DATA_PAGE: u16 = 5;
const ID_CHECKSUM_RANGE: std::ops::Range<usize> = 0x20..0x3c;
const ID_CHECKSUM_OFFSET: usize = 0x3c;
const INDEX_TABLE: usize = 0x100;
const NOTE_TABLE: usize = 0x300;
const NOTE_ENTRY_SIZE: usize = 0x20;
const NOTE_ENTRIES: usize = 16;
const SERIAL_LENGTH: usize = 4;
const START_PAGE_OFFSET: usize = 6;
const LAST_PAGE_MARK: u16 = 1;

/// The pages of one note in a Controller Pak, in chain order.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(super) struct ControllerPakNote {
    pages: Vec<usize>,
}

/// What a lookup found in the input bytes.
pub(super) enum NoteLookup {
    /// The bytes are not a Controller Pak, so the caller treats them as a raw save.
    NotPak,
    /// A pak without a note carrying the serial.
    Missing,
    /// A pak with several notes carrying the serial.
    Ambiguous,
    Found(ControllerPakNote),
}

pub(super) fn read_u16(bytes: &[u8], offset: usize) -> u16 {
    u16::from_be_bytes([bytes[offset], bytes[offset + 1]])
}

/// The id page checksum: the sum of the words in `0x20..0x3c`, then that sum again as the high
/// half and `0xfff2` minus it as the low half. Callers MUST pass a full-size pak.
pub(super) fn id_checksum_valid(pak: &[u8]) -> bool {
    let sum = pak[ID_CHECKSUM_RANGE]
        .chunks_exact(2)
        .fold(0u16, |sum, word| {
            sum.wrapping_add(u16::from_be_bytes([word[0], word[1]]))
        });
    let expected = (u32::from(sum) << 16) | u32::from(0xfff2u16.wrapping_sub(sum));
    let stored = u32::from_be_bytes([
        pak[ID_CHECKSUM_OFFSET],
        pak[ID_CHECKSUM_OFFSET + 1],
        pak[ID_CHECKSUM_OFFSET + 2],
        pak[ID_CHECKSUM_OFFSET + 3],
    ]);
    expected == stored
}

/// Follows the index table from a note's first page to the page marked last. A free page, a page
/// outside the data area, or a loop makes the chain invalid.
fn page_chain(pak: &[u8], first: u16) -> Option<Vec<usize>> {
    let mut pages = Vec::new();
    let mut page = first;
    loop {
        if !(FIRST_DATA_PAGE..PAGE_COUNT as u16).contains(&page)
            || pages.len() >= PAGE_COUNT
            || pages.contains(&usize::from(page))
        {
            return None;
        }
        pages.push(usize::from(page));
        let next = read_u16(pak, INDEX_TABLE + usize::from(page) * 2);
        if next == LAST_PAGE_MARK {
            return Some(pages);
        }
        page = next;
    }
}

impl ControllerPakNote {
    pub(super) fn find(bytes: &[u8], serial: &str) -> NoteLookup {
        let Some(mut notes) = Self::find_all(bytes, serial) else {
            return NoteLookup::NotPak;
        };
        match notes.len() {
            0 => NoteLookup::Missing,
            1 => NoteLookup::Found(notes.remove(0)),
            _ => NoteLookup::Ambiguous,
        }
    }

    /// Every note carrying the serial in note table order, or `None` when the bytes are not a pak.
    pub(super) fn find_all(bytes: &[u8], serial: &str) -> Option<Vec<Self>> {
        if bytes.len() != PAK_SIZE || !id_checksum_valid(bytes) {
            return None;
        }
        let mut found = Vec::new();
        for entry in 0..NOTE_ENTRIES {
            let offset = NOTE_TABLE + entry * NOTE_ENTRY_SIZE;
            let start = read_u16(bytes, offset + START_PAGE_OFFSET);
            if start == 0 || &bytes[offset..offset + SERIAL_LENGTH] != serial.as_bytes() {
                continue;
            }
            let Some(pages) = page_chain(bytes, start) else {
                trace!(serial, entry, "skipped a note with a broken page chain");
                continue;
            };
            found.push(Self { pages });
        }
        Some(found)
    }

    /// Whether two of the notes list the same page.
    pub(super) fn share_pages(notes: &[Self]) -> bool {
        let mut seen = Vec::new();
        notes.iter().flat_map(|note| &note.pages).any(|page| {
            let shared = seen.contains(page);
            seen.push(*page);
            shared
        })
    }

    pub(super) fn len(&self) -> usize {
        self.pages.len() * PAGE_SIZE
    }

    /// The note's pages joined in chain order.
    pub(super) fn read(&self, pak: &[u8]) -> Vec<u8> {
        self.pages
            .iter()
            .flat_map(|page| &pak[page * PAGE_SIZE..(page + 1) * PAGE_SIZE])
            .copied()
            .collect()
    }

    /// A copy of `pak` with consecutive slices of `window` written back to `notes` in order.
    pub(super) fn write_all(notes: &[Self], pak: &[u8], window: &[u8]) -> Result<Vec<u8>> {
        let mut out = pak.to_vec();
        let mut start = 0;
        for note in notes {
            let end = start + note.len();
            let part = window.get(start..end).ok_or_else(|| {
                validation(
                    "save_note_size_changed",
                    "the edited notes no longer fit their Controller Pak pages",
                )
            })?;
            out = note.write(&out, part)?;
            start = end;
        }
        Ok(out)
    }

    /// A copy of `pak` with `note` written back page by page. Every other byte is unchanged.
    pub(super) fn write(&self, pak: &[u8], note: &[u8]) -> Result<Vec<u8>> {
        if note.len() != self.len() {
            return Err(validation(
                "save_note_size_changed",
                "the edited note no longer fits its Controller Pak pages",
            ));
        }
        let mut out = pak.to_vec();
        for (page, data) in self.pages.iter().zip(note.chunks_exact(PAGE_SIZE)) {
            out[page * PAGE_SIZE..(page + 1) * PAGE_SIZE].copy_from_slice(data);
        }
        Ok(out)
    }
}

#[cfg(test)]
pub(super) mod test_support {
    fn set_id_checksum(pak: &mut [u8]) {
        let sum = pak[0x20..0x3c].chunks_exact(2).fold(0u16, |sum, word| {
            sum.wrapping_add(u16::from_be_bytes([word[0], word[1]]))
        });
        let checksum = (u32::from(sum) << 16) | u32::from(0xfff2u16.wrapping_sub(sum));
        pak[0x3c..0x40].copy_from_slice(&checksum.to_be_bytes());
    }

    /// A pak with a one-page `serial` note in each of `pages`, holding `data`. It also has another
    /// game's note.
    pub(in crate::save) fn game_pak(serial: &str, pages: &[usize], data: &[u8]) -> Vec<u8> {
        let mut notes: Vec<(&str, &[usize])> = vec![("OTHR", &[60, 61])];
        notes.extend(pages.chunks(1).map(|page| (serial, page)));
        let empty = pak(&notes);
        let found = super::ControllerPakNote::find_all(&empty, serial).unwrap();
        super::ControllerPakNote::write_all(&found, &empty, data).unwrap()
    }

    /// A pak whose note table lists `notes` as (serial, page chain). Each data page is filled with
    /// its own page number, so a misplaced write shows up as a changed fill.
    pub(in crate::save) fn pak(notes: &[(&str, &[usize])]) -> Vec<u8> {
        let mut pak = vec![0u8; 0x8000];
        for (index, byte) in pak[0x20..0x3c].iter_mut().enumerate() {
            *byte = index as u8 + 1;
        }
        set_id_checksum(&mut pak);
        for page in 5..128 {
            pak[page * 0x100..(page + 1) * 0x100].fill(page as u8);
        }
        for (entry, (serial, pages)) in notes.iter().enumerate() {
            let offset = 0x300 + entry * 0x20;
            pak[offset..offset + 4].copy_from_slice(serial.as_bytes());
            pak[offset + 6..offset + 8].copy_from_slice(&(pages[0] as u16).to_be_bytes());
            for (position, page) in pages.iter().enumerate() {
                let next = pages.get(position + 1).map_or(1, |next| *next as u16);
                let table = 0x100 + page * 2;
                pak[table..table + 2].copy_from_slice(&next.to_be_bytes());
            }
        }
        pak
    }
}
