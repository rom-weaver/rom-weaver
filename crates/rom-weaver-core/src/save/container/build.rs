//! Builds a new wrapper around a raw save, for a conversion with no file to copy one from.

use sha1::{Digest, Sha1};
use tracing::trace;

use super::{
    DESMUME_COOKIE, DESMUME_NOTICE, DEXDRIVE_HEADER_SIZE, DEXDRIVE_MAGIC, MEMORY_CARD_FRAME_SIZE,
    PS1_SIGNATURE_SIZE, Ps1Signature, SHARK_PORT_INFO_SIZE, SHARK_PORT_MAGIC, VGS_HEADER_SIZE,
    VGS_MAGIC, VMP_HEADER_SIZE, VMP_MAGIC, VMP_SEED_OFFSET, VMP_SIGNATURE_OFFSET, ps1_signature,
    shark_port_checksum,
};
use crate::{Result, RomWeaverError, ValidationCodeError};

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
pub(in crate::save) fn build_desmume_dsv(raw: &[u8]) -> Result<Vec<u8>> {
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
pub(in crate::save) fn build_shark_port_save(raw: &[u8], rom: &[u8]) -> Result<Vec<u8>> {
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
pub(in crate::save) fn build_dexdrive_card(card: &[u8]) -> Vec<u8> {
    const SLOTS: usize = 15;
    let mut header = vec![0u8; DEXDRIVE_HEADER_SIZE];
    header[..DEXDRIVE_MAGIC.len()].copy_from_slice(DEXDRIVE_MAGIC);
    header[18] = 1;
    header[20] = 1;
    header[21] = b'M';
    for slot in 0..SLOTS {
        let frame = &card[(slot + 1) * MEMORY_CARD_FRAME_SIZE..];
        header[22 + slot] = frame[0];
        header[38 + slot] = frame[8];
    }
    [header.as_slice(), card].concat()
}

/// The Virtual Game Station header MemcardRex writes (`getVGSheader`).
pub(in crate::save) fn build_vgs_card(card: &[u8]) -> Vec<u8> {
    let mut header = [0u8; VGS_HEADER_SIZE];
    header[..VGS_MAGIC.len()].copy_from_slice(VGS_MAGIC);
    header[4] = 1;
    header[8] = 1;
    header[12] = 1;
    header[17] = 2;
    [&header[..], card].concat()
}

/// A signed PSP `.vmp`. Like MemcardRex (`MakeVmpCard`), the signature seed is the SHA-1 of the
/// unsigned file.
pub(in crate::save) fn build_psp_vmp(card: &[u8]) -> Vec<u8> {
    let mut header = [0u8; VMP_HEADER_SIZE];
    header[..VMP_MAGIC.len()].copy_from_slice(VMP_MAGIC);
    header[4] = VMP_HEADER_SIZE as u8;
    let mut out = [&header[..], card].concat();
    let seed: [u8; PS1_SIGNATURE_SIZE] = Sha1::digest(&out).into();
    let signature = Ps1Signature {
        seed: VMP_SEED_OFFSET,
        hash: VMP_SIGNATURE_OFFSET,
    };
    out[signature.seed..][..PS1_SIGNATURE_SIZE].copy_from_slice(&seed);
    let hash = ps1_signature(&out, signature);
    out[signature.hash..][..PS1_SIGNATURE_SIZE].copy_from_slice(&hash);
    out
}
