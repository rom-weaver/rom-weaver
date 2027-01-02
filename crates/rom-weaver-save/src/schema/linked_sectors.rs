//! Flash save slots whose header sector lists the sectors that hold the other parts.

use std::collections::HashSet;
use std::ops::Range;

use super::crc32;
use super::layout::{
    Copies, Group, MAX_COPIES, ResolvedCopy, Selection, Span, WritePolicy, check_span, invalid,
    read_u32,
};
use rom_weaver_core::Result;

const WORD: usize = 4;

/// Offsets are relative to the header sector, which is also the first part.
#[derive(Clone, Debug)]
pub struct LinkedSectors {
    pub sector_size: usize,
    /// Bytes that start every header sector.
    pub signature: Vec<u8>,
    pub slot_offset: usize,
    pub slot: u8,
    pub counter_offset: usize,
    /// Little-endian CRC-32 of the joined parts, with `crc_zeroed` read as zero.
    pub crc_offset: usize,
    pub crc_zeroed: Vec<Range<usize>>,
    /// Where the header stores the sector numbers of the second and later parts.
    pub links: Vec<usize>,
}

impl LinkedSectors {
    /// Maps the slot to one layout group that is edited in place.
    pub(super) fn into_group(self, id: String, logical: Range<usize>) -> Group {
        Group {
            id,
            logical_offset: logical.start,
            logical_length: logical.len(),
            copies: Copies::Linked(self),
            selection: Selection::FirstValid,
            write: WritePolicy::Selected,
            empty: Vec::new(),
            empty_if_no_signature: false,
        }
    }

    pub(super) fn integrity_bytes(&self, length: usize, save_size: usize) -> Result<usize> {
        save_size
            .checked_div(self.sector_size)
            .and_then(|sectors| sectors.checked_mul(length))
            .ok_or_else(|| invalid("layout integrity work overflows"))
    }

    pub(super) fn validate(&self, length: usize, save_size: usize) -> Result<()> {
        let size = self.sector_size;
        if size == 0 || !save_size.is_multiple_of(size) || save_size / size > MAX_COPIES {
            return Err(invalid(
                "linked sectors must divide the save into 1 to 128 parts",
            ));
        }
        if length.div_ceil(size) != self.links.len() + 1 {
            return Err(invalid("linked sectors must cover their layout group"));
        }
        let header = size.min(length);
        check_span(0, self.signature.len(), header, "linked signature")?;
        check_span(self.slot_offset, 1, header, "linked slot")?;
        check_span(self.counter_offset, WORD, header, "linked counter")?;
        check_span(self.crc_offset, WORD, header, "linked checksum")?;
        for link in &self.links {
            check_span(*link, 1, header, "sector link")?;
        }
        for range in &self.crc_zeroed {
            check_span(range.start, range.len(), length, "linked checksum gap")?;
        }
        Ok(())
    }

    /// Returns only the newest copy, because the games never fall back to an older one.
    /// A copy is invalid when it shares a sector with another slot, so an edit cannot damage both.
    pub(super) fn resolve(&self, save: &[u8], group: &Group) -> Vec<ResolvedCopy> {
        let Some(header) = self.newest_header(save, self.slot) else {
            return Vec::new();
        };
        let spans = self.valid_spans(save, header, group);
        let valid = spans
            .as_ref()
            .is_some_and(|spans| !self.shares_a_sector(save, spans, group));
        vec![ResolvedCopy {
            passed_over: false,
            valid,
            empty: false,
            counter: Some(self.counter(save, header)),
            sections: Vec::new(),
            spans: spans.unwrap_or_default(),
        }]
    }

    pub(super) fn repair_crc(&self, save: &mut [u8], spans: &[Span]) {
        let crc = self.crc(save, spans);
        let offset = spans[0].physical_offset + self.crc_offset;
        save[offset..offset + WORD].copy_from_slice(&crc.to_le_bytes());
    }

    /// Returns the slot number of a header sector.
    fn header_slot(&self, save: &[u8], sector: usize) -> Option<u8> {
        let bytes = &save[sector * self.sector_size..][..self.sector_size];
        bytes
            .starts_with(&self.signature)
            .then(|| bytes[self.slot_offset])
    }

    /// The first sector wins a counter tie, as in Tactics Ogre: The Knight of Lodis.
    fn newest_header(&self, save: &[u8], slot: u8) -> Option<usize> {
        (0..save.len() / self.sector_size)
            .rev()
            .filter(|sector| self.header_slot(save, *sector) == Some(slot))
            .max_by_key(|sector| self.counter(save, *sector))
    }

    /// Ignores damaged copies of other slots, whose old links can name reused sectors.
    fn shares_a_sector(&self, save: &[u8], spans: &[Span], group: &Group) -> bool {
        let others: HashSet<u8> = (0..save.len() / self.sector_size)
            .filter_map(|sector| self.header_slot(save, sector))
            .filter(|slot| *slot != self.slot)
            .collect();
        others
            .into_iter()
            .filter_map(|slot| self.valid_spans(save, self.newest_header(save, slot)?, group))
            .flatten()
            .any(|other| {
                spans
                    .iter()
                    .any(|span| span.physical_offset == other.physical_offset)
            })
    }

    fn valid_spans(&self, save: &[u8], header: usize, group: &Group) -> Option<Vec<Span>> {
        self.spans(save, header, group)
            .filter(|spans| self.crc(save, spans) == self.stored_crc(save, header))
    }

    fn counter(&self, save: &[u8], sector: usize) -> u32 {
        read_u32(save, sector * self.sector_size + self.counter_offset)
    }

    fn stored_crc(&self, save: &[u8], sector: usize) -> u32 {
        read_u32(save, sector * self.sector_size + self.crc_offset)
    }

    /// Returns `None` when a link is outside the save or repeats a sector.
    fn spans(&self, save: &[u8], header: usize, group: &Group) -> Option<Vec<Span>> {
        let links = &save[header * self.sector_size..][..self.sector_size];
        let sectors =
            std::iter::once(header).chain(self.links.iter().map(|link| usize::from(links[*link])));
        let mut seen = HashSet::new();
        sectors
            .enumerate()
            .map(|(part, sector)| {
                let start = part * self.sector_size;
                let in_save = sector < save.len() / self.sector_size;
                (in_save && seen.insert(sector)).then(|| Span {
                    logical_offset: group.logical_offset + start,
                    physical_offset: sector * self.sector_size,
                    length: self.sector_size.min(group.logical_length - start),
                })
            })
            .collect()
    }

    fn crc(&self, save: &[u8], spans: &[Span]) -> u32 {
        let mut joined: Vec<u8> = spans
            .iter()
            .flat_map(|span| &save[span.physical_offset..][..span.length])
            .copied()
            .collect();
        for range in &self.crc_zeroed {
            joined[range.clone()].fill(0);
        }
        crc32(&joined)
    }
}

#[cfg(test)]
mod tests {
    use super::super::layout::Layout;
    use super::*;

    const SECTOR: usize = 32;
    const LENGTH: usize = 72;

    type Change = fn(&mut LinkedSectors);

    fn sectors() -> LinkedSectors {
        LinkedSectors {
            sector_size: SECTOR,
            signature: b"SAVE".to_vec(),
            slot_offset: 12,
            slot: 1,
            counter_offset: 4,
            crc_offset: 8,
            crc_zeroed: vec![8..12, 13..15],
            links: vec![13, 14],
        }
    }

    fn layout() -> Layout {
        Layout {
            groups: vec![sectors().into_group("slot".into(), 0..LENGTH)],
        }
    }

    /// Writes slot 1 with its parts in the given sectors, each filled with its part number.
    fn put(save: &mut [u8], counter: u8, parts: [usize; 3]) {
        for (part, sector) in parts.into_iter().enumerate() {
            save[sector * SECTOR..][..SECTOR].fill(part as u8 + 1);
        }
        let header = &mut save[parts[0] * SECTOR..][..SECTOR];
        header[..8].copy_from_slice(&[b'S', b'A', b'V', b'E', counter, 0, 0, 0]);
        header[12..15].copy_from_slice(&[1, parts[1] as u8, parts[2] as u8]);
        seal(save, parts);
    }

    fn seal(save: &mut [u8], parts: [usize; 3]) {
        let mut joined: Vec<u8> = parts
            .iter()
            .flat_map(|sector| save[sector * SECTOR..][..SECTOR].to_vec())
            .take(LENGTH)
            .collect();
        joined[8..12].fill(0);
        joined[13..15].fill(0);
        save[parts[0] * SECTOR + 8..][..4].copy_from_slice(&crc32(&joined).to_le_bytes());
    }

    fn selected(save: &[u8]) -> Option<Vec<u8>> {
        let resolved = layout().resolve(save, LENGTH, true).unwrap();
        resolved.groups[0].selected.map(|_| resolved.bytes)
    }

    #[test]
    fn joins_scattered_parts_of_the_newest_copy() {
        let mut save = vec![0xff; 8 * SECTOR];
        put(&mut save, 3, [0, 1, 2]);
        put(&mut save, 9, [6, 3, 5]);
        let bytes = selected(&save).unwrap();
        assert_eq!(bytes[4], 9);
        assert_eq!(bytes[32..64], [2; 32]);
        assert_eq!(bytes[64..], [3; 8]);
    }

    #[test]
    fn a_damaged_newest_copy_never_falls_back_to_an_older_one() {
        let mut save = vec![0xff; 8 * SECTOR];
        put(&mut save, 3, [0, 1, 2]);
        put(&mut save, 9, [6, 3, 5]);
        let damage: [(usize, u8); 4] = [
            (3 * SECTOR, 0x55),
            (6 * SECTOR + 8, 0x55),
            (6 * SECTOR + 13, 8),
            (6 * SECTOR + 14, 6),
        ];
        for (offset, value) in damage {
            let mut damaged = save.clone();
            damaged[offset] = value;
            assert_eq!(selected(&damaged), None, "{offset:#x}");
        }
    }

    #[test]
    fn rejects_a_repeated_sector_even_with_a_matching_checksum() {
        let mut save = vec![0xff; 8 * SECTOR];
        put(&mut save, 1, [2, 4, 4]);
        assert_eq!(selected(&save), None);
    }

    #[test]
    fn the_first_sector_wins_a_counter_tie_even_when_damaged() {
        let mut save = vec![0xff; 8 * SECTOR];
        put(&mut save, 9, [0, 1, 2]);
        put(&mut save, 9, [6, 3, 5]);
        save[6 * SECTOR + 20] = 0x55;
        assert_eq!(selected(&save).unwrap()[20], 1);
        save[20] = 0x55;
        seal(&mut save, [6, 3, 5]);
        assert_eq!(selected(&save), None);
    }

    #[test]
    fn a_sector_shared_with_another_valid_slot_blocks_the_copy() {
        for shared in [[6, 2, 5], [6, 0, 5]] {
            let mut save = vec![0xff; 8 * SECTOR];
            put(&mut save, 9, [6, 3, 5]);
            put(&mut save, 1, [0, 1, 2]);
            save[12] = 2;
            seal(&mut save, [0, 1, 2]);
            assert!(selected(&save).is_some());
            save[6 * SECTOR + 13] = shared[1] as u8;
            seal(&mut save, shared);
            assert_eq!(selected(&save), None, "{shared:?}");
            save[SECTOR] ^= 1;
            assert!(selected(&save).is_some(), "{shared:?}");
        }
    }

    #[test]
    fn other_slots_are_ignored() {
        let mut save = vec![0xff; 8 * SECTOR];
        put(&mut save, 9, [6, 3, 5]);
        save[6 * SECTOR + 12] = 2;
        seal(&mut save, [6, 3, 5]);
        assert_eq!(selected(&save), None);
    }

    #[test]
    fn writes_only_the_edited_byte_and_the_checksum() {
        let mut save = vec![0xff; 8 * SECTOR];
        put(&mut save, 3, [0, 1, 2]);
        put(&mut save, 9, [6, 3, 5]);
        let resolved = layout().resolve(&save, LENGTH, true).unwrap();
        let mut edited = resolved.bytes.clone();
        edited[40] = 0x77;
        let (output, _) = layout().write_back(&save, &resolved, &edited, &[]).unwrap();
        let mut expected = save.clone();
        expected[3 * SECTOR + 8] = 0x77;
        seal(&mut expected, [6, 3, 5]);
        assert_eq!(output, expected);
        assert_eq!(selected(&output).unwrap()[40], 0x77);
    }

    #[test]
    fn rejects_layouts_that_do_not_fit_the_save() {
        let cases: [(Change, &str); 4] = [
            (|sectors| sectors.sector_size = 0, "zero sector size"),
            (|sectors| sectors.sector_size = 48, "uneven sectors"),
            (|sectors| sectors.links.truncate(1), "missing link"),
            (
                |sectors| sectors.crc_offset = 30,
                "checksum past the header",
            ),
        ];
        for (change, name) in cases {
            let mut sectors = sectors();
            change(&mut sectors);
            assert!(sectors.validate(LENGTH, 8 * SECTOR).is_err(), "{name}");
        }
        sectors().validate(LENGTH, 8 * SECTOR).unwrap();
    }
}
