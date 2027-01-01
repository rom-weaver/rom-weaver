//! Builds a new wrapper around a raw save, for a conversion with no template.

use sha1::{Digest, Sha1};
use tracing::trace;

use super::{
    DESMUME_COOKIE, DESMUME_NOTICE, DEXDRIVE_HEADER_SIZE, DEXDRIVE_MAGIC, MEMORY_CARD_FRAME_SIZE,
    MEMORY_CARD_SAVE_BLOCKS, PS1_SIGNATURE_SIZE, PSV_HEADER_SIZE, PSV_MAGIC, PSV_PRODUCT_OFFSET,
    PSV_SAVE_SIZE_OFFSET, PSV_SAVE_TYPE_OFFSET, PSV_SAVE_TYPE_PS1, PSV_SEED_OFFSET,
    PSV_SIGNATURE_OFFSET, Ps1Signature, SHARK_PORT_INFO_SIZE, SHARK_PORT_MAGIC, VGS_HEADER_SIZE,
    VGS_MAGIC, VMP_HEADER_SIZE, VMP_MAGIC, VMP_SEED_OFFSET, VMP_SIGNATURE_OFFSET, ps1_signature,
    shark_port_checksum,
};
use rom_weaver_core::{Result, RomWeaverError, ValidationCodeError};

/// Raw size, save type, and address size of each DeSmuME save type (`save_types` in
/// <https://github.com/TASEmulators/desmume/blob/master/desmume/src/mc.cpp>). The type is the row's
/// index there.
const DESMUME_SAVE_TYPES: [(usize, u32, u32); 13] = [
    (512, 1, 1),
    (8 * 1024, 2, 2),
    (64 * 1024, 3, 2),
    (32 * 1024, 4, 2),
    (256 * 1024, 5, 3),
    (512 * 1024, 6, 3),
    (1024 * 1024, 7, 3),
    (2 * 1024 * 1024, 8, 3),
    (4 * 1024 * 1024, 9, 3),
    (8 * 1024 * 1024, 10, 3),
    (16 * 1024 * 1024, 11, 3),
    (32 * 1024 * 1024, 12, 3),
    (64 * 1024 * 1024, 13, 3),
];

/// The version field VBA-M writes for a Game Boy Advance save (`CPUWriteGSASnapshot`).
const SHARK_PORT_GBA_VERSION: u32 = 0x000f_0000;
const GBA_HEADER_END: usize = 0xc0;
const GBA_NAME: std::ops::Range<usize> = 0xa0..0xb0;
const GBA_TITLE_SIZE: usize = 12;
const GBA_MAKER: usize = 0xb0;
const GBA_FIXED_VALUE_OFFSET: usize = 0xb2;
const GBA_FIXED_VALUE: u8 = 0x96;
const GBA_COMPLEMENT: usize = 0xbd;
const GBA_CHECKSUM: std::ops::Range<usize> = 0xbe..0xc0;

/// The footer `BackupDevice::ensure` writes for a save of one of DeSmuME's own sizes.
pub(crate) fn build_desmume_dsv(raw: &[u8]) -> Result<Vec<u8>> {
    let Some((_, save_type, address_size)) = DESMUME_SAVE_TYPES
        .iter()
        .find(|(size, _, _)| *size == raw.len())
    else {
        return Err(RomWeaverError::ValidationCode(
            ValidationCodeError::new("save_convert_size_unsupported")
                .with_message(
                    "DeSmuME has no save type of this size; set the size of the game's save chip",
                )
                .with_field("save_size", raw.len()),
        ));
    };
    let size = raw.len() as u32;
    let mut out = [raw, DESMUME_NOTICE].concat();
    for field in [size, size, *save_type, *address_size, size, 0] {
        out.extend_from_slice(&field.to_le_bytes());
    }
    out.extend_from_slice(DESMUME_COOKIE);
    trace!(size, save_type, "built a DeSmuME footer");
    Ok(out)
}

/// The file `CPUWriteGSASnapshot` writes, titled with the ROM's own title. The game block MUST match
/// the ROM, because VBA-M refuses a `.sps` of another game.
pub(crate) fn build_shark_port_save(raw: &[u8], rom: &[u8]) -> Result<Vec<u8>> {
    let header = rom
        .get(..GBA_HEADER_END)
        .filter(|header| header[GBA_FIXED_VALUE_OFFSET] == GBA_FIXED_VALUE)
        .ok_or_else(|| {
            RomWeaverError::ValidationCode(
                ValidationCodeError::new("save_convert_rom_invalid")
                    .with_message("the ROM is not an unpacked Game Boy Advance ROM"),
            )
        })?;
    let title: Vec<u8> = header[GBA_NAME][..GBA_TITLE_SIZE]
        .iter()
        .copied()
        .take_while(|byte| *byte != 0)
        .collect();
    let mut info = [0u8; SHARK_PORT_INFO_SIZE];
    info[..0x10].copy_from_slice(&header[GBA_NAME]);
    info[0x10..0x12].copy_from_slice(&header[GBA_CHECKSUM]);
    info[0x12] = header[GBA_COMPLEMENT];
    info[0x13] = header[GBA_MAKER];
    info[0x14] = 1;
    let payload = [&info[..], raw].concat();

    let mut out = Vec::new();
    push_length_prefixed(&mut out, SHARK_PORT_MAGIC);
    out.extend_from_slice(&SHARK_PORT_GBA_VERSION.to_le_bytes());
    for text in [title.as_slice(), b"", b""] {
        push_length_prefixed(&mut out, text);
    }
    push_length_prefixed(&mut out, &payload);
    out.extend_from_slice(&shark_port_checksum(&payload).to_le_bytes());
    Ok(out)
}

fn push_length_prefixed(out: &mut Vec<u8>, bytes: &[u8]) {
    out.extend_from_slice(&(bytes.len() as u32).to_le_bytes());
    out.extend_from_slice(bytes);
}

/// The DexDrive header MemcardRex writes (`getGmeHeader` in
/// <https://github.com/ShendoXT/memcardrex/blob/master/MemcardRex.Core/ps1card.cs>), with no comments.
/// `card` MUST be a 128 KiB card.
pub(crate) fn build_dexdrive_card(card: &[u8]) -> Vec<u8> {
    let mut header = vec![0u8; DEXDRIVE_HEADER_SIZE];
    header[..DEXDRIVE_MAGIC.len()].copy_from_slice(DEXDRIVE_MAGIC);
    header[18] = 1;
    header[20] = 1;
    header[21] = b'M';
    for slot in 0..MEMORY_CARD_SAVE_BLOCKS {
        let frame = &card[(slot + 1) * MEMORY_CARD_FRAME_SIZE..];
        header[22 + slot] = frame[0];
        header[38 + slot] = frame[8];
    }
    [header.as_slice(), card].concat()
}

/// The Virtual Game Station header MemcardRex writes (`getVGSheader`).
pub(crate) fn build_vgs_card(card: &[u8]) -> Vec<u8> {
    let mut header = [0u8; VGS_HEADER_SIZE];
    header[..VGS_MAGIC.len()].copy_from_slice(VGS_MAGIC);
    header[4] = 1;
    header[8] = 1;
    header[12] = 1;
    header[17] = 2;
    [&header[..], card].concat()
}

/// A signed PS3 `.psv` of one PlayStation save, with the header `MakePsvSave` of MemcardRex writes.
/// `data` is the save's whole blocks and `product` its card directory name.
pub(crate) fn build_ps3_psv(product: &[u8], data: &[u8]) -> Vec<u8> {
    const DATA_OFFSET_FIELD: usize = 0x44;
    const DISPLAY_SIZE_FIELD: usize = 0x5c;
    let mut out = vec![0u8; PSV_HEADER_SIZE];
    out[..PSV_MAGIC.len()].copy_from_slice(PSV_MAGIC);
    out[0x38] = 0x14;
    out[PSV_SAVE_TYPE_OFFSET] = PSV_SAVE_TYPE_PS1 as u8;
    out[DATA_OFFSET_FIELD] = PSV_HEADER_SIZE as u8;
    out[0x49] = 2;
    out[0x60..0x62].copy_from_slice(&[3, 0x90]);
    for field in [PSV_SAVE_SIZE_OFFSET, DISPLAY_SIZE_FIELD] {
        out[field..field + 4].copy_from_slice(&(data.len() as u32).to_le_bytes());
    }
    out[PSV_PRODUCT_OFFSET..][..product.len()].copy_from_slice(product);
    out.extend_from_slice(data);
    sign(
        out,
        Ps1Signature {
            seed: PSV_SEED_OFFSET,
            hash: PSV_SIGNATURE_OFFSET,
        },
    )
}

/// A signed PSP `.vmp`. Like MemcardRex (`MakeVmpCard`), the signature seed is the SHA-1 of the
/// unsigned file.
pub(crate) fn build_psp_vmp(card: &[u8]) -> Vec<u8> {
    let mut header = [0u8; VMP_HEADER_SIZE];
    header[..VMP_MAGIC.len()].copy_from_slice(VMP_MAGIC);
    header[4] = VMP_HEADER_SIZE as u8;
    sign(
        [&header[..], card].concat(),
        Ps1Signature {
            seed: VMP_SEED_OFFSET,
            hash: VMP_SIGNATURE_OFFSET,
        },
    )
}

/// Fills in a new signature. The seed is free to choose, and this takes the unsigned file's SHA-1.
fn sign(mut out: Vec<u8>, signature: Ps1Signature) -> Vec<u8> {
    let seed: [u8; PS1_SIGNATURE_SIZE] = Sha1::digest(&out).into();
    out[signature.seed..][..PS1_SIGNATURE_SIZE].copy_from_slice(&seed);
    let hash = ps1_signature(&out, signature);
    out[signature.hash..][..PS1_SIGNATURE_SIZE].copy_from_slice(&hash);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_desmume_save_type_has_its_chip_size() {
        // DeSmuME names its flash chips by megabits.
        let mbit = 1_048_576 / 8;
        assert_eq!(
            DESMUME_SAVE_TYPES,
            [
                (512, 1, 1),
                (8_192, 2, 2),
                (65_536, 3, 2),
                (32_768, 4, 2),
                (2 * mbit, 5, 3),
                (4 * mbit, 6, 3),
                (8 * mbit, 7, 3),
                (16 * mbit, 8, 3),
                (32 * mbit, 9, 3),
                (64 * mbit, 10, 3),
                (128 * mbit, 11, 3),
                (256 * mbit, 12, 3),
                (512 * mbit, 13, 3),
            ]
        );
    }
}
