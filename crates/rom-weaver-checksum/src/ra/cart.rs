//! RetroAchievements hashes for cartridge consoles, ported from [rcheevos] `rc_hash_rom.c`.
//!
//! [rcheevos]: https://github.com/RetroAchievements/rcheevos

use md5::{Digest, Md5};
use tracing::{debug, trace};

use crate::{
    engine::hex_encode,
    platform_detection::{platform, read_le32},
};

/// The most bytes rcheevos hashes from one buffer.
const MAX_HASH_BYTES: usize = 64 * 1024 * 1024;
const NES_HEADER_LEN: usize = 16;
const LYNX_HEADER_LEN: usize = 64;
const A7800_HEADER_LEN: usize = 128;
const PCE_HEADER_LEN: usize = 512;
const SNES_HEADER_LEN: usize = 512;
const SNES_BANK_LEN: usize = 0x2000;
const NDS_HEADER_LEN: usize = 512;
const NDS_HASHED_HEADER_LEN: usize = 0x160;
const NDS_ICON_LEN: usize = 0xA00;
const NDS_MAX_CODE_LEN: u64 = 16 * 1024 * 1024;

/// How rcheevos hashes one cartridge platform.
#[derive(Clone, Copy)]
enum CartRule {
    /// iNES or FDS header stripped when present.
    Nes,
    Snes,
    Lynx,
    Atari7800,
    Pce,
    /// The whole image, no header handling.
    Plain,
    N64,
    Nds,
}

fn cartridge_rule(platform: &str) -> Option<CartRule> {
    match platform {
        platform::NES | platform::FDS => Some(CartRule::Nes),
        platform::SNES => Some(CartRule::Snes),
        platform::LYNX => Some(CartRule::Lynx),
        platform::ATARI_7800 => Some(CartRule::Atari7800),
        platform::PCE => Some(CartRule::Pce),
        platform::GAME_BOY
        | platform::GAME_BOY_COLOR
        | platform::GBA
        | platform::GENESIS
        | platform::MASTER_SYSTEM
        | platform::GAME_GEAR
        | platform::NEO_GEO_POCKET
        | platform::NEO_GEO_POCKET_COLOR => Some(CartRule::Plain),
        platform::N64 => Some(CartRule::N64),
        platform::NDS => Some(CartRule::Nds),
        _ => None,
    }
}

/// Whether [`ra_hash_cartridge`] has a rule for `platform`.
#[must_use]
pub fn has_cartridge_rule(platform: &str) -> bool {
    cartridge_rule(platform).is_some()
}

/// How many leading image bytes the rule for `platform` can hash, or `None` when its
/// result depends on the whole image (SNES and PC Engine test the length, NDS follows offsets)
/// or the platform has no rule.
#[must_use]
pub fn cartridge_hash_prefix_bytes(platform: &str) -> Option<usize> {
    match cartridge_rule(platform)? {
        CartRule::Snes | CartRule::Pce | CartRule::Nds => None,
        CartRule::Nes | CartRule::Lynx | CartRule::Atari7800 | CartRule::Plain | CartRule::N64 => {
            Some(MAX_HASH_BYTES)
        }
    }
}

/// Compute the RetroAchievements hash of a cartridge image for `platform`.
///
/// Returns `None` when the platform has no cartridge rule or the data is not a
/// valid image for it, such as a bad N64 byte order or a truncated NDS header.
#[must_use]
pub fn ra_hash_cartridge(platform: &str, data: &[u8]) -> Option<String> {
    let Some(rule) = cartridge_rule(platform) else {
        trace!(platform, "no RetroAchievements cartridge hash rule");
        return None;
    };
    let buffer = data.get(..MAX_HASH_BYTES).unwrap_or(data);
    let hashed = match rule {
        CartRule::Nes => strip_if(
            buffer,
            NES_HEADER_LEN,
            data.len() > NES_HEADER_LEN
                && (data.starts_with(b"NES\x1a") || data.starts_with(b"FDS\x1a")),
        ),
        CartRule::Snes => {
            let calc = data.len() / SNES_BANK_LEN * SNES_BANK_LEN;
            strip_if(
                buffer,
                SNES_HEADER_LEN,
                data.len() - calc == SNES_HEADER_LEN,
            )
        }
        CartRule::Lynx => strip_if(
            buffer,
            LYNX_HEADER_LEN,
            data.len() > LYNX_HEADER_LEN && data.starts_with(b"LYNX\0"),
        ),
        CartRule::Atari7800 => strip_if(
            buffer,
            A7800_HEADER_LEN,
            data.len() > A7800_HEADER_LEN && data.get(1..10) == Some(b"ATARI7800".as_slice()),
        ),
        CartRule::Pce => strip_if(buffer, PCE_HEADER_LEN, data.len() & PCE_HEADER_LEN != 0),
        CartRule::Plain => buffer,
        CartRule::N64 => return hash_n64(data),
        CartRule::Nds => return hash_nds_bytes(data),
    };
    debug!(
        platform,
        bytes = hashed.len(),
        "RetroAchievements cartridge hash"
    );
    Some(hex_encode(&Md5::digest(hashed)))
}

fn strip_if(data: &[u8], header_len: usize, has_header: bool) -> &[u8] {
    if has_header {
        trace!(
            header_len,
            "ignoring cartridge header for RetroAchievements hash"
        );
        data.get(header_len..).unwrap_or(data)
    } else {
        data
    }
}

/// rcheevos `rc_hash_n64` read-buffer size.
const RCHEEVOS_N64_BLOCK: usize = 65536;

/// N64: normalise z64 / v64 / n64 byte orders to big-endian z64 before hashing.
fn hash_n64(data: &[u8]) -> Option<String> {
    let data = data.get(..MAX_HASH_BYTES).unwrap_or(data);
    let swap = match *data.first()? {
        0x80 | 0xE8 | 0x22 => None,
        0x37 => Some(true),
        0x40 => Some(false),
        other => {
            debug!(first_byte = other, "not a Nintendo 64 ROM");
            return None;
        }
    };
    let mut hasher = Md5::new();
    match swap {
        None => hasher.update(data),
        Some(is_v64) => {
            trace!(is_v64, "converting N64 ROM to z64 byte order");
            hash_n64_swapped(&mut hasher, data, is_v64);
        }
    }
    Some(hex_encode(&hasher.finalize()))
}

/// Feeds `data` to `hasher` in z64 order, matching rcheevos.
/// rcheevos swaps whole 4-byte words in 64 KiB blocks through one reused buffer.
/// A trailing partial word is swapped too, using stale bytes from the previous block.
fn hash_n64_swapped(hasher: &mut Md5, data: &[u8], is_v64: bool) {
    let mut block = vec![0_u8; RCHEEVOS_N64_BLOCK];
    for chunk in data.chunks(RCHEEVOS_N64_BLOCK) {
        block[..chunk.len()].copy_from_slice(chunk);
        for word in block.chunks_exact_mut(4).take(chunk.len().div_ceil(4)) {
            if is_v64 {
                word.swap(0, 1);
                word.swap(2, 3);
            } else {
                word.reverse();
            }
        }
        hasher.update(&block[..chunk.len()]);
    }
}

/// Reads up to `len` bytes at `offset`; a short or empty result means the source ended.
type ReadAt<'a> = dyn FnMut(u64, usize) -> Option<Vec<u8>> + 'a;

/// NDS: header (0x160 bytes) + ARM9 code + ARM7 code + 0xA00 icon block, read by offset.
pub(crate) fn hash_nds(read_at: &mut ReadAt) -> Option<String> {
    let mut base = 0u64;
    let mut header = read_at(base, NDS_HEADER_LEN)?;
    if header.len() < NDS_HEADER_LEN {
        return None;
    }
    if header.starts_with(&[0x2E, 0, 0, 0xEA])
        && header.get(0xB0..0xB4) == Some(&[0x44, 0x46, 0x96, 0])
    {
        trace!("ignoring SuperCard header for NDS hash");
        base = NDS_HEADER_LEN as u64;
        header = read_at(base, NDS_HEADER_LEN)?;
        if header.len() < NDS_HEADER_LEN {
            return None;
        }
    }
    let arm9_addr = read_le32(&header, 0x20)?;
    let arm9_size = read_le32(&header, 0x2C)?;
    let arm7_addr = read_le32(&header, 0x30)?;
    let arm7_size = read_le32(&header, 0x3C)?;
    let icon_addr = read_le32(&header, 0x68)?;
    if u64::from(arm9_size) + u64::from(arm7_size) > NDS_MAX_CODE_LEN {
        debug!(
            arm9_size,
            arm7_size, "NDS code size exceeds 16MB; not a DS ROM"
        );
        return None;
    }
    let mut region = |addr: u32, len: u32| -> Option<Vec<u8>> {
        let len = usize::try_from(len).ok()?;
        let bytes = read_at(base + u64::from(addr), len)?;
        (bytes.len() == len).then_some(bytes)
    };
    let mut hasher = Md5::new();
    hasher.update(header.get(..NDS_HASHED_HEADER_LEN)?);
    hasher.update(region(arm9_addr, arm9_size)?);
    hasher.update(region(arm7_addr, arm7_size)?);
    let mut icon = [0u8; NDS_ICON_LEN];
    let available = read_at(base + u64::from(icon_addr), NDS_ICON_LEN).unwrap_or_default();
    let copied = available.len().min(NDS_ICON_LEN);
    icon[..copied].copy_from_slice(&available[..copied]);
    hasher.update(icon);
    debug!(
        arm9_size,
        arm7_size,
        icon_bytes = copied,
        "RetroAchievements NDS hash"
    );
    Some(hex_encode(&hasher.finalize()))
}

/// Serves [`hash_nds`] reads from an in-memory image.
fn hash_nds_bytes(data: &[u8]) -> Option<String> {
    hash_nds(&mut |offset, len| {
        let start = usize::try_from(offset).ok()?;
        let tail = data.get(start..).unwrap_or_default();
        Some(tail[..tail.len().min(len)].to_vec())
    })
}

#[cfg(test)]
#[path = "../../tests/unit/ra_cart.rs"]
mod ra_cart_tests;
