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

/// Keeps a Phantasy Star character's current HP or TP at or below its maximum.
pub(super) fn points_within_maximum(
    current: rules::Scalar,
    maximum: rules::Scalar,
) -> rules::Store {
    within_maximum(
        current,
        maximum,
        "phantasy_star_current_above_maximum",
        "current HP or TP cannot be more than its maximum",
    )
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
