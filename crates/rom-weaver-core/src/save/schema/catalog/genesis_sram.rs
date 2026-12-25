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
