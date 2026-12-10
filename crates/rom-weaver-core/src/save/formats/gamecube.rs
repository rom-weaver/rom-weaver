use super::SaveFormatDefinition;

const HEADER_SIZE: usize = 0x40;
const BLOCK_SIZE: usize = 0x2000;

/// A `.gci` is one card file: a 0x40-byte directory entry, then whole 0x2000-byte blocks. The
/// entry stores the block count at 0x38, followed by 0xffff, and 0xff at offset 6.
/// <https://github.com/dolphin-emu/dolphin/blob/master/Source/Core/Core/HW/GCMemcard/GCMemcard.h>
fn is_gci(bytes: &[u8]) -> bool {
    let blocks = (bytes.len() - HEADER_SIZE) / BLOCK_SIZE;
    bytes[..4].iter().all(u8::is_ascii_alphanumeric)
        && bytes[6] == 0xff
        && usize::from(u16::from_be_bytes([bytes[0x38], bytes[0x39]])) == blocks
        && bytes[0x3a..0x3c] == [0xff, 0xff]
}

/// The `.gci` size of a card file of `blocks` blocks.
const fn size(blocks: usize) -> usize {
    HEADER_SIZE + blocks * BLOCK_SIZE
}

/// Card file sizes the catalog's GameCube games use.
pub const FORMATS: &[SaveFormatDefinition] = &[SaveFormatDefinition {
    id: "gamecube_gci",
    display_name: "Memory card file (.gci)",
    platform: "gamecube",
    platform_name: "Nintendo GameCube",
    supported_sizes: &[
        size(2),
        size(3),
        size(4),
        size(7),
        size(8),
        size(9),
        size(11),
        size(12),
        size(17),
    ],
    signature: Some(is_gci),
}];
