use super::*;

/// How a save file holds the odd-address cartridge SRAM.
#[derive(Clone, Copy)]
pub(super) enum Lane {
    /// Every SRAM byte has an unused byte before it.
    Odd,
    /// Only the used bytes are stored.
    Packed,
}

impl Lane {
    pub(super) fn physical(self, offset: usize) -> usize {
        match self {
            Self::Odd => offset * 2 + 1,
            Self::Packed => offset,
        }
    }

    pub(super) fn read(self, save: &[u8], offset: usize, length: usize) -> Vec<u8> {
        (offset..offset + length)
            .map(|offset| save[self.physical(offset)])
            .collect()
    }

    /// Maps SRAM bytes from `source` to the logical offset `target`.
    pub(super) fn spans(self, target: usize, source: usize, length: usize) -> Vec<layout::Span> {
        (0..length)
            .map(|index| layout::Span {
                logical_offset: target + index,
                physical_offset: self.physical(source + index),
                length: 1,
            })
            .collect()
    }

    /// The part of a profile ID that names this file form and size.
    pub(super) fn id_suffix(self, size: usize) -> String {
        match self {
            Self::Odd => size.to_string(),
            Self::Packed => format!("packed-{size}"),
        }
    }
}

/// A slot the game stores twice in SRAM.
pub(super) struct BackedUpSlot {
    pub(super) id: String,
    /// SRAM offset of the first copy, which is also its logical offset.
    pub(super) start: usize,
    /// SRAM offset of the second copy.
    pub(super) backup: usize,
    pub(super) length: usize,
    pub(super) is_valid: fn(&[u8]) -> bool,
}

/// Reads the first valid copy of `slot` and writes edits to both.
pub(super) fn backed_up_slot_group(slot: BackedUpSlot, lane: Lane) -> layout::Group {
    let BackedUpSlot {
        id,
        start: base,
        backup,
        length,
        is_valid,
    } = slot;
    let candidates = [base, backup]
        .into_iter()
        .map(|start| layout::Candidate {
            spans: lane.spans(base, start, length),
            predicates: vec![rules::Condition::new(move |save| {
                Ok(is_valid(&lane.read(save, start, length)))
            })],
            ..Default::default()
        })
        .collect();
    layout::Group {
        id,
        logical_offset: base,
        logical_length: length,
        copies: layout::Copies::Fixed { candidates },
        selection: layout::Selection::FirstValid,
        write: layout::WritePolicy::CloneSelectedToAll,
        empty: vec![0, 0xff],
        empty_if_no_signature: false,
    }
}

/// One profile per file size of an 8 KiB cartridge SRAM dump. 8 KiB files are packed.
pub(super) fn sram_profiles(
    definition: fn((usize, Lane)) -> GameDefinition,
) -> Vec<SchemaSaveHandler> {
    let games = [
        (8192, Lane::Packed),
        (16384, Lane::Odd),
        (32768, Lane::Odd),
        (65536, Lane::Odd),
    ]
    .into_iter()
    .map(definition)
    .collect();
    build(games, BTreeMap::new(), false)
}

/// Maps cartridge SRAM bytes to the file.
pub(super) fn sram_layout(logical_length: usize, lane: Lane) -> layout::Layout {
    // A candidate holds at most 4096 spans.
    const GROUP_LENGTH: usize = 0x1000;
    let groups = (0..logical_length)
        .step_by(GROUP_LENGTH)
        .map(|start| {
            let length = (logical_length - start).min(GROUP_LENGTH);
            sram_group(
                format!("data_{start:x}"),
                start..start + length,
                lane,
                vec![0xff],
            )
        })
        .collect();
    layout::Layout { groups }
}

/// Maps one range of cartridge SRAM. A save filled with an `empty` byte counts as unused.
pub(super) fn sram_group(
    id: String,
    range: std::ops::Range<usize>,
    lane: Lane,
    empty: Vec<u8>,
) -> layout::Group {
    layout::Group {
        id,
        logical_offset: range.start,
        logical_length: range.len(),
        copies: layout::Copies::Fixed {
            candidates: vec![layout::Candidate {
                spans: lane.spans(range.start, range.start, range.len()),
                ..Default::default()
            }],
        },
        selection: layout::Selection::FirstValid,
        write: layout::WritePolicy::Selected,
        empty,
        empty_if_no_signature: false,
    }
}

#[cfg(test)]
pub(super) mod testing {
    /// Writes the low `width` bytes of `value`, big-endian.
    pub(in super::super) fn put(bytes: &mut [u8], offset: usize, value: u32, width: usize) {
        bytes[offset..offset + width].copy_from_slice(&value.to_be_bytes()[4 - width..]);
    }

    /// An odd-lane file that holds `logical`, with `filler` in the unused lane.
    pub(in super::super) fn odd_lane(logical: &[u8], filler: u8) -> Vec<u8> {
        logical.iter().flat_map(|&byte| [filler, byte]).collect()
    }

    pub(in super::super) fn used_lane(file: &[u8]) -> Vec<u8> {
        file.iter().skip(1).step_by(2).copied().collect()
    }
}
