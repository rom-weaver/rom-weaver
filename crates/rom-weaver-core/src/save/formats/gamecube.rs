use super::SaveFormatDefinition;

pub const HEADER_SIZE: usize = 0x40;
pub const BLOCK_SIZE: usize = 0x2000;

/// The `.gci` size of a card file of `blocks` blocks.
pub const fn file_size(blocks: usize) -> usize {
    HEADER_SIZE + blocks * BLOCK_SIZE
}

/// Whether the directory entry of a `.gci` of exactly `file_size(blocks)` bytes is well formed.
/// It needs 0xff at offset 6, then the big-endian block count at 0x38, then 0xffff.
/// <https://github.com/dolphin-emu/dolphin/blob/master/Source/Core/Core/HW/GCMemcard/GCMemcard.h>
pub fn directory_entry_fits(bytes: &[u8], blocks: usize) -> bool {
    let has_padding_byte = bytes[6] == 0xff;
    let counts_file_blocks = usize::from(u16::from_be_bytes([bytes[0x38], bytes[0x39]])) == blocks;
    let has_comment_marker = bytes[0x3a..0x3c] == [0xff, 0xff];
    has_padding_byte && counts_file_blocks && has_comment_marker
}

/// A `.gci` is one card file: a 0x40-byte directory entry, then whole 0x2000-byte blocks.
pub fn is_gci(bytes: &[u8]) -> bool {
    let Some(data) = bytes.len().checked_sub(HEADER_SIZE) else {
        return false;
    };
    if data == 0 || !data.is_multiple_of(BLOCK_SIZE) {
        return false;
    }
    let game_code_is_alphanumeric = bytes[..4].iter().all(u8::is_ascii_alphanumeric);
    game_code_is_alphanumeric && directory_entry_fits(bytes, data / BLOCK_SIZE)
}

/// Card file sizes the catalog's GameCube games use.
pub const FORMATS: &[SaveFormatDefinition] = &[SaveFormatDefinition {
    id: "gamecube_gci",
    display_name: "Memory card file (.gci)",
    platform: "gamecube",
    platform_name: "Nintendo GameCube",
    supported_sizes: &[
        file_size(1),
        file_size(2),
        file_size(3),
        file_size(4),
        file_size(5),
        file_size(7),
        file_size(9),
        file_size(11),
        file_size(12),
        file_size(15),
        file_size(17),
        file_size(19),
        file_size(21),
        file_size(22),
        file_size(27),
        file_size(43),
        file_size(48),
        file_size(57),
        file_size(59),
    ],
    signature: Some(is_gci),
}];

#[cfg(test)]
mod tests {
    use super::super::{SaveFormatDefinition, candidate_save_formats};
    use super::*;
    use crate::save::SaveGameRegistry;

    fn gci(blocks: usize) -> Vec<u8> {
        let mut bytes = vec![0u8; file_size(blocks)];
        bytes[..6].copy_from_slice(b"GZLE01");
        bytes[6] = 0xff;
        bytes[0x38..0x3a].copy_from_slice(&(blocks as u16).to_be_bytes());
        bytes[0x3a..0x3c].copy_from_slice(&[0xff, 0xff]);
        bytes
    }

    #[test]
    fn a_gci_input_yields_the_gamecube_candidate() {
        let candidates = candidate_save_formats(&gci(12));
        assert_eq!(candidates.len(), 1);
        assert_eq!(candidates[0].id, "gamecube_gci");
        assert!(candidates[0].signature_checked);
    }

    #[test]
    fn a_wrong_block_count_or_marker_is_not_a_gci() {
        let format: &SaveFormatDefinition = &FORMATS[0];
        let mut wrong_count = gci(12);
        wrong_count[0x39] = 11;
        let mut no_marker = gci(12);
        no_marker[0x3b] = 0;
        let mut bad_code = gci(12);
        bad_code[0] = b'-';
        for bytes in [wrong_count, no_marker, bad_code] {
            assert!(!format.matches(&bytes));
        }
        assert!(format.matches(&gci(12)));
    }

    #[test]
    fn every_catalog_card_file_size_is_listed() {
        let definitions = SaveGameRegistry::default().definitions();
        let mut checked = 0;
        for definition in definitions
            .iter()
            .filter(|definition| definition.platform == FORMATS[0].platform)
        {
            for size in &definition.supported_save_sizes {
                assert!(
                    FORMATS[0].supported_sizes.contains(&(*size as usize)),
                    "{}: {size:#x} bytes is not a listed card file size",
                    definition.identity.id
                );
                checked += 1;
            }
        }
        assert!(checked > 0, "no GameCube game is registered");
    }
}
