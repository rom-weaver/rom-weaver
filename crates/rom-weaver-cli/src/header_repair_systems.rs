//! Per-system header/checksum repair routines.
//!
//! Each `repair_*`/`validate_*` function inspects an already-open ROM [`File`],
//! decides whether it matches that platform's header format, and either repairs
//! the checksum/padding in place or reports a non-match. They are orchestrated
//! by `CliApp::repair_checksum_file_in_place` (see `header_repair.rs`) and lean
//! on the generic byte helpers in `header_repair_byte_io`.

use super::*;

/// The bytes of an SNES internal header, from the title to the vectors the repair checks for.
pub(super) const SNES_HEADER_BYTES: usize = 0x30;
/// The bytes before an SNES internal header that hold its extended fields.
pub(super) const SNES_EXTENDED_HEADER_BYTES: usize = 0x10;

/// Where a LoROM, a HiROM, and an ExHiROM image keep the internal header, and the low nibbles of
/// the map mode byte that each mapping uses.
const SNES_LOROM_HEADER: (usize, &[u8]) = (0x7FC0, &[0x0, 0x2, 0x3]);
const SNES_HIROM_HEADER: (usize, &[u8]) = (0xFFC0, &[0x1, 0x5, 0xA]);
const SNES_EXHIROM_HEADER: (usize, &[u8]) = (0x40_FFC0, &[0x5]);

/// The map mode and chipset bytes of an SPC7110 cartridge, without and with a clock chip.
const SNES_SPC7110_IDS: [[u8; 2]; 2] = [[0x3A, 0xF5], [0x3A, 0xF9]];
const SNES_SPC7110_3_MIB: usize = 0x30_0000;
/// A complement of `0xFFFF` and a checksum of zero.
const SNES_CHECKSUM_PLACEHOLDER: [u8; 4] = [0xFF, 0xFF, 0x00, 0x00];

/// Where the internal header of an ExHiROM image of `file_len` bytes would be.
pub(super) fn snes_exhirom_header_offset(file_len: u64) -> usize {
    snes_copier_offset(file_len) + SNES_EXHIROM_HEADER.0
}

/// The bytes of copier header in front of an SNES image of `file_len` bytes.
pub(super) fn snes_copier_offset(file_len: u64) -> usize {
    if file_len % SNES_COPIER_HEADER_MODULUS == ROM_HEADER_BYTES as u64 {
        ROM_HEADER_BYTES
    } else {
        0
    }
}

/// Whether the map mode and ROM size bytes hold values an SNES header can have.
pub(super) fn snes_header_is_plausible(header: &[u8]) -> bool {
    (0x20..=0x3F).contains(&header[0x15]) && (0x07..=0x0D).contains(&header[0x17])
}

/// Whether an iNES header has text such as "DiskDude!" over all of bytes 7 to 15. Such a header
/// has no upper mapper number. Shorter stamps start later and keep the one in byte 7.
pub(super) fn nes_header_has_text_from_byte_7(header: &[u8]) -> bool {
    header[7..16]
        .iter()
        .all(|value| (0x20..=0x7E).contains(value))
}

struct SnesHeaderCandidate {
    offset: usize,
    score: u8,
    /// The title is printable, or all the evidence fits, as with a Japanese title.
    recognized: bool,
    plausible: bool,
    /// The stored complement and checksum are both nonzero and add up to 0xFFFF.
    has_checksum_pair: bool,
}

impl SnesHeaderCandidate {
    /// `None` unless the title is printable, all three checks pass, or the map mode and ROM size
    /// byte fit a title in Japanese characters.
    fn new(offset: usize, mapping_nibbles: &[u8], header: &[u8]) -> Option<Self> {
        let map_mode = header[0x15];
        let complement = u16::from_le_bytes([header[0x1C], header[0x1D]]);
        let checksum = u16::from_le_bytes([header[0x1E], header[0x1F]]);
        let evidence = [
            (0x20..=0x3F).contains(&map_mode) && mapping_nibbles.contains(&(map_mode & 0x0F)),
            (0x07..=0x0D).contains(&header[0x17]),
            complement == !checksum,
        ];
        let score = evidence.into_iter().map(u8::from).sum();
        let title = header[..21].iter();
        let has_title = title.filter(|value| (0x20..=0x7E).contains(*value)).count() >= 10;
        let recognized = has_title || usize::from(score) == evidence.len();
        // ASCII and half-width katakana, the characters a title can hold.
        let is_title_text = header[..21]
            .iter()
            .all(|value| matches!(value, 0x20..=0x7E | 0xA1..=0xDF));
        (recognized || (is_title_text && evidence[0] && evidence[1])).then(|| Self {
            offset,
            score,
            recognized,
            plausible: snes_header_is_plausible(header),
            has_checksum_pair: complement == !checksum && complement != 0 && checksum != 0,
        })
    }

    /// Whether this header has better evidence than `other`. One stray matching byte, such as a
    /// space read as a map mode, is not enough, but a checksum pair beats no evidence at all.
    fn outranks(&self, other: &Self) -> bool {
        self.score > other.score
            && (self.score >= 2 || self.plausible || (other.score == 0 && self.has_checksum_pair))
    }
}

/// The file offset of an SNES image's internal header. The HiROM place wins unless the LoROM
/// or ExHiROM place has better evidence. Returns `None` when no place holds a header. `read` returns the
/// [`SNES_HEADER_BYTES`] at an offset, or `None` past the end of the file.
pub(super) fn snes_header_offset(
    copier_offset: usize,
    mut read: impl FnMut(usize) -> Result<Option<Vec<u8>>>,
) -> Result<Option<usize>> {
    let mut candidate = |(offset, mapping_nibbles): (usize, &[u8])| -> Result<_> {
        let offset = copier_offset.saturating_add(offset);
        Ok(read(offset)?
            .and_then(|header| SnesHeaderCandidate::new(offset, mapping_nibbles, &header)))
    };
    let hirom = candidate(SNES_HIROM_HEADER)?;
    let lorom = candidate(SNES_LOROM_HEADER)?;
    let exhirom = candidate(SNES_EXHIROM_HEADER)?;
    // Without a printable title, a fitting map mode and ROM size only count against printable data
    // that has no evidence of being a header.
    let only_text = {
        let mut recognized = [&hirom, &lorom, &exhirom]
            .into_iter()
            .flatten()
            .filter(|header| header.recognized)
            .peekable();
        recognized.peek().is_some() && recognized.all(|header| header.score == 0)
    };
    let [hirom, lorom, exhirom] = [hirom, lorom, exhirom]
        .map(|header| header.filter(|header| header.recognized || only_text));
    let low = match (lorom, hirom) {
        (Some(lorom), Some(hirom)) => Some(if lorom.outranks(&hirom) { lorom } else { hirom }),
        (lorom, hirom) => hirom.or(lorom),
    };
    let chosen = match (exhirom, low) {
        // The console reads an image past 4 MiB at the ExHiROM place, so it also wins a tie.
        (Some(exhirom), Some(low)) => {
            let wins = exhirom.score >= 2 && exhirom.score >= low.score;
            Some(if wins { exhirom } else { low })
        }
        (exhirom, low) => low.or(exhirom.filter(|header| header.score >= 2)),
    };
    Ok(chosen.map(|candidate| candidate.offset))
}

impl CliApp {
    pub(super) fn repair_snes_checksum_file(
        file: &mut File,
        file_len: usize,
    ) -> Result<HeaderRepairStatus> {
        if file_len <= ROM_HEADER_BYTES {
            return Ok(HeaderRepairStatus::NotMatched);
        }

        let copier_offset = snes_copier_offset(file_len as u64);
        let rom_size = file_len.saturating_sub(copier_offset);
        if rom_size == 0 {
            return Ok(HeaderRepairStatus::NotMatched);
        }

        let header_offset = snes_header_offset(copier_offset, |offset| {
            if offset.saturating_add(SNES_HEADER_BYTES) > file_len {
                return Ok(None);
            }
            Ok(Some(read_vec_at(file, offset as u64, SNES_HEADER_BYTES)?))
        })?;
        let Some(header_offset) = header_offset else {
            return Ok(HeaderRepairStatus::NotMatched);
        };

        let checksum_complement_offset = header_offset + 0x1C;
        let checksum_offset = header_offset + 0x1E;
        if checksum_offset + 2 > file_len || checksum_complement_offset + 2 > file_len {
            return Ok(HeaderRepairStatus::NotMatched);
        }

        let old_complement_bytes = read_vec_at(file, checksum_complement_offset as u64, 2)?;
        let old_checksum_bytes = read_vec_at(file, checksum_offset as u64, 2)?;
        let old_complement = u16::from_le_bytes([old_complement_bytes[0], old_complement_bytes[1]]);
        let old_checksum = u16::from_le_bytes([old_checksum_bytes[0], old_checksum_bytes[1]]);

        let Some(mapped_size) = rom_size.checked_next_power_of_two() else {
            return Ok(HeaderRepairStatus::NotMatched);
        };
        let board_id = read_vec_at(file, (header_offset + 0x15) as u64, 2)?;
        let is_spc7110 = SNES_SPC7110_IDS.iter().any(|id| board_id == id);
        // Sum with a placeholder pair, which adds the same 0x1FE as any real pair. A mirrored
        // ExHiROM header is then counted once for each copy of it.
        write_all_at(
            file,
            checksum_complement_offset as u64,
            &SNES_CHECKSUM_PLACEHOLDER,
        )?;
        let sum = if is_spc7110 {
            // This board sums its ROM without mirroring, and a 3 MiB one twice.
            let sum = sum_range_with_zeroed(file, copier_offset, file_len, &[])?;
            let passes = if rom_size == SNES_SPC7110_3_MIB { 2 } else { 1 };
            sum.wrapping_mul(passes)
        } else {
            sum_snes_mirrored_file(file, copier_offset, rom_size, mapped_size)?
        };
        let new_checksum = (sum & 0xFFFF) as u16;
        let new_complement = new_checksum ^ 0xFFFF;
        write_all_at(
            file,
            checksum_complement_offset as u64,
            &new_complement.to_le_bytes(),
        )?;
        write_all_at(file, checksum_offset as u64, &new_checksum.to_le_bytes())?;

        if old_checksum == new_checksum && old_complement == new_complement {
            Ok(HeaderRepairStatus::MatchedNoChange)
        } else {
            Ok(HeaderRepairStatus::Repaired)
        }
    }

    pub(super) fn repair_nes_header_padding_file(
        file: &mut File,
        file_len: usize,
    ) -> Result<HeaderRepairStatus> {
        if file_len < 16 {
            return Ok(HeaderRepairStatus::NotMatched);
        }
        let mut header = read_vec_at(file, 0, 16)?;
        if header[..4] != INES_HEADER_MAGIC {
            return Ok(HeaderRepairStatus::NotMatched);
        }
        let is_nes2 = (header[7] & 0x0C) == 0x08;
        if is_nes2 {
            return Ok(HeaderRepairStatus::MatchedNoChange);
        }

        let start = if nes_header_has_text_from_byte_7(&header) {
            7
        } else {
            11
        };
        let mut changed = false;
        for value in &mut header[start..16] {
            if *value != 0 {
                *value = 0;
                changed = true;
            }
        }
        if changed {
            write_all_at(file, start as u64, &header[start..16])?;
            Ok(HeaderRepairStatus::Repaired)
        } else {
            Ok(HeaderRepairStatus::MatchedNoChange)
        }
    }

    pub(super) fn validate_fds_header_file(
        file: &mut File,
        file_len: usize,
    ) -> Result<HeaderRepairStatus> {
        if file_len < 16 {
            return Ok(HeaderRepairStatus::NotMatched);
        }
        let prefix = read_vec_at(file, 0, FDS_HEADER_MAGIC.len())?;
        if prefix == FDS_HEADER_MAGIC {
            Ok(HeaderRepairStatus::MatchedNoChange)
        } else {
            Ok(HeaderRepairStatus::NotMatched)
        }
    }

    pub(super) fn repair_gba_header_checksum_file(
        file: &mut File,
        file_len: usize,
    ) -> Result<HeaderRepairStatus> {
        if file_len < 0xBE {
            return Ok(HeaderRepairStatus::NotMatched);
        }
        let header = read_vec_at(file, 0, 0xBE)?;
        if !header_has_gba_boot_signature(&header) {
            return Ok(HeaderRepairStatus::NotMatched);
        }
        let old_checksum = header[0xBD];
        let mut checksum = 0_i32;
        for value in &header[0xA0..=0xBC] {
            checksum -= i32::from(*value);
        }
        let new_checksum = ((checksum - 0x19) & 0xFF) as u8;
        write_all_at(file, 0xBD, &[new_checksum])?;

        if old_checksum == new_checksum {
            Ok(HeaderRepairStatus::MatchedNoChange)
        } else {
            Ok(HeaderRepairStatus::Repaired)
        }
    }

    pub(super) fn repair_sega_genesis_checksum_file(
        file: &mut File,
        file_len: usize,
    ) -> Result<HeaderRepairStatus> {
        if file_len <= 0x18F || file_len < 0x200 {
            return Ok(HeaderRepairStatus::NotMatched);
        }
        let sega_probe = read_vec_at(file, 0x100, 5)?;
        if sega_probe[0..4] != *b"SEGA" && sega_probe[1..5] != *b"SEGA" {
            return Ok(HeaderRepairStatus::NotMatched);
        }

        let old_checksum_bytes = read_vec_at(file, 0x18E, 2)?;
        let old_checksum = u16::from_be_bytes([old_checksum_bytes[0], old_checksum_bytes[1]]);
        let sum = sum_sega_words(file, 0x200, file_len)?;
        let new_checksum = (sum & 0xFFFF) as u16;
        write_all_at(file, 0x18E, &new_checksum.to_be_bytes())?;

        if old_checksum == new_checksum {
            Ok(HeaderRepairStatus::MatchedNoChange)
        } else {
            Ok(HeaderRepairStatus::Repaired)
        }
    }

    pub(super) fn repair_game_boy_checksum_file(
        file: &mut File,
        file_len: usize,
    ) -> Result<HeaderRepairStatus> {
        if file_len <= 0x14F {
            return Ok(HeaderRepairStatus::NotMatched);
        }

        let header = read_vec_at(file, 0, 0x150)?;
        if header[0x104..0x134] != GAME_BOY_NINTENDO_LOGO {
            return Ok(HeaderRepairStatus::NotMatched);
        }

        let old_header_checksum = header[0x14D];
        let old_global_checksum = u16::from_be_bytes([header[0x14E], header[0x14F]]);

        let mut header_checksum = 0_u8;
        for value in &header[0x134..=0x14C] {
            header_checksum = header_checksum.wrapping_sub(*value).wrapping_sub(1);
        }

        let global_sum = sum_range_with_zeroed(file, 0, file_len, &[(0x14D, 0x150)])?
            .wrapping_add(u32::from(header_checksum));
        let global_checksum = (global_sum & 0xFFFF) as u16;

        write_all_at(file, 0x14D, &[header_checksum])?;
        write_all_at(file, 0x14E, &global_checksum.to_be_bytes())?;

        if old_header_checksum == header_checksum && old_global_checksum == global_checksum {
            Ok(HeaderRepairStatus::MatchedNoChange)
        } else {
            Ok(HeaderRepairStatus::Repaired)
        }
    }

    pub(super) fn repair_sms_tmr_checksum_file(
        file: &mut File,
        file_len: usize,
    ) -> Result<HeaderRepairStatus> {
        let mut header_offset = None;
        for offset in [0x7FF0usize, 0x3FF0, 0x1FF0] {
            if offset + SMS_TMR_SEGA_MAGIC.len() > file_len {
                continue;
            }
            let probe = read_vec_at(file, offset as u64, SMS_TMR_SEGA_MAGIC.len())?;
            if probe == SMS_TMR_SEGA_MAGIC {
                header_offset = Some(offset);
                break;
            }
        }
        let Some(header_offset) = header_offset else {
            return Ok(HeaderRepairStatus::NotMatched);
        };

        if header_offset + 0x10 > file_len {
            return Ok(HeaderRepairStatus::NotMatched);
        }
        let checksum_offset = header_offset + 0x0A;
        if checksum_offset + 2 > file_len {
            return Ok(HeaderRepairStatus::NotMatched);
        }

        let header = read_vec_at(file, header_offset as u64, 16)?;
        let old_checksum = u16::from_le_bytes([header[0x0A], header[0x0B]]);
        let size_nibble = header[0x0F] & 0x0F;
        let declared_end = match size_nibble {
            0xA => 0x2000usize,
            0xB => 0x4000,
            0xC => 0x8000,
            0xD => 0xC000,
            0xE => 0x10000,
            0xF => 0x20000,
            0x0 => 0x40000,
            0x1 => 0x80000,
            0x2 => 0x100000,
            _ => file_len,
        };
        let checksum_end = declared_end.min(file_len);

        let sum = sum_range_with_zeroed(
            file,
            0,
            checksum_end,
            &[(header_offset, header_offset + 16)],
        )?;
        let new_checksum = (sum & 0xFFFF) as u16;
        write_all_at(file, checksum_offset as u64, &new_checksum.to_le_bytes())?;

        if old_checksum == new_checksum {
            Ok(HeaderRepairStatus::MatchedNoChange)
        } else {
            Ok(HeaderRepairStatus::Repaired)
        }
    }

    pub(super) fn repair_n64_checksum_file(
        file: &mut File,
        file_len: usize,
    ) -> Result<HeaderRepairStatus> {
        if file_len < 0x101000 {
            return Ok(HeaderRepairStatus::NotMatched);
        }

        let Some(order) = Self::detect_n64_byte_order_file(file, file_len)? else {
            return Ok(HeaderRepairStatus::NotMatched);
        };

        // The seed and rounds below are CIC-6102's. Unrecognised boot code (homebrew) keeps
        // that default.
        let boot = read_vec_at(file, 0, 0x1000)?;
        if let Some(cic) = detect_n64_cic(&boot, order)
            && !cic.uses_6102_algorithm()
        {
            debug!(
                cic = cic.label(),
                "N64 checksum not repaired: unsupported boot chip"
            );
            return Ok(HeaderRepairStatus::UnsupportedN64Cic(cic));
        }

        let old_crc1 = Self::read_n64_word_normalized(file, 0x10, order)?;
        let old_crc2 = Self::read_n64_word_normalized(file, 0x14, order)?;

        let (new_crc1, new_crc2) = Self::n64_6102_checksums(file, order)?;
        Self::write_n64_word_original_order(file, 0x10, new_crc1, order)?;
        Self::write_n64_word_original_order(file, 0x14, new_crc2, order)?;

        if old_crc1 == new_crc1 && old_crc2 == new_crc2 {
            Ok(HeaderRepairStatus::MatchedNoChange)
        } else {
            Ok(HeaderRepairStatus::Repaired)
        }
    }

    fn n64_6102_checksums(file: &mut File, order: N64ByteOrder) -> Result<(u32, u32)> {
        let seed = 0xF8CA4DDCu32;
        let mut t1 = seed;
        let mut t2 = seed;
        let mut t3 = seed;
        let mut t4 = seed;
        let mut t5 = seed;
        let mut t6 = seed;

        for offset in (0x1000usize..0x101000usize).step_by(4) {
            let d = Self::read_n64_word_normalized(file, offset as u64, order)?;
            if t6.wrapping_add(d) < t6 {
                t4 = t4.wrapping_add(1);
            }
            t6 = t6.wrapping_add(d);
            t3 ^= d;

            let shift = d & 0x1F;
            let rotated = if shift == 0 { d } else { d.rotate_left(shift) };

            t5 = t5.wrapping_add(rotated);
            if t2 > d {
                t2 ^= rotated;
            } else {
                t2 ^= t6 ^ d;
            }
            t1 = t1.wrapping_add(t5 ^ d);
        }

        Ok((t6 ^ t4 ^ t3, t5 ^ t2 ^ t1))
    }

    pub(super) fn repair_atari_7800_header_file(
        file: &mut File,
        file_len: usize,
    ) -> Result<HeaderRepairStatus> {
        if file_len < 128 {
            return Ok(HeaderRepairStatus::NotMatched);
        }
        let probe = read_vec_at(file, 0, 1 + A78_HEADER_MAGIC.len())?;
        if probe[1..1 + A78_HEADER_MAGIC.len()] != A78_HEADER_MAGIC {
            return Ok(HeaderRepairStatus::NotMatched);
        }
        let mut header_tail = read_vec_at(file, 0x64, 0x80 - 0x64)?;
        let mut changed = false;
        for value in &mut header_tail {
            if *value != 0 {
                *value = 0;
                changed = true;
            }
        }
        if changed {
            write_all_at(file, 0x64, &header_tail)?;
            Ok(HeaderRepairStatus::Repaired)
        } else {
            Ok(HeaderRepairStatus::MatchedNoChange)
        }
    }

    pub(super) fn repair_atari_lynx_header_file(
        file: &mut File,
        file_len: usize,
    ) -> Result<HeaderRepairStatus> {
        if file_len < 64 {
            return Ok(HeaderRepairStatus::NotMatched);
        }
        let mut header = read_vec_at(file, 0, 64)?;
        if header[..4] != LNX_HEADER_MAGIC {
            return Ok(HeaderRepairStatus::NotMatched);
        }
        let mut changed = false;
        let page_size = u16::from_le_bytes([header[4], header[5]]);
        if page_size == 0 {
            header[4] = 0x00;
            header[5] = 0x01;
            changed = true;
        }
        for value in &mut header[59..64] {
            if *value != 0 {
                *value = 0;
                changed = true;
            }
        }
        if changed {
            write_all_at(file, 0, &header)?;
            Ok(HeaderRepairStatus::Repaired)
        } else {
            Ok(HeaderRepairStatus::MatchedNoChange)
        }
    }

    /// A Neo Geo Pocket header carries no checksum, and its bytes `0x24..0x30` are the title.
    pub(super) fn validate_neo_geo_pocket_header_file(
        file: &mut File,
        file_len: usize,
    ) -> Result<HeaderRepairStatus> {
        if file_len < 0x30 {
            return Ok(HeaderRepairStatus::NotMatched);
        }
        let magic = read_vec_at(file, 0, NGP_COPYRIGHT_MAGIC.len())?;
        if magic == NGP_COPYRIGHT_MAGIC {
            Ok(HeaderRepairStatus::MatchedNoChange)
        } else {
            Ok(HeaderRepairStatus::NotMatched)
        }
    }

    pub(super) fn repair_msx_header_file(
        file: &mut File,
        file_len: usize,
    ) -> Result<HeaderRepairStatus> {
        if file_len < 16 {
            return Ok(HeaderRepairStatus::NotMatched);
        }
        let mut header = read_vec_at(file, 0, 16)?;
        if header[..2] != *b"AB" {
            return Ok(HeaderRepairStatus::NotMatched);
        }
        let mut changed = false;
        for value in &mut header[0x0A..0x10] {
            if *value != 0 {
                *value = 0;
                changed = true;
            }
        }
        if changed {
            write_all_at(file, 0x0A, &header[0x0A..0x10])?;
            Ok(HeaderRepairStatus::Repaired)
        } else {
            Ok(HeaderRepairStatus::MatchedNoChange)
        }
    }

    pub(super) fn repair_nintendo_ds_header_crc_file(
        file: &mut File,
        file_len: usize,
    ) -> Result<HeaderRepairStatus> {
        if file_len < 0x200 {
            return Ok(HeaderRepairStatus::NotMatched);
        }
        let header = read_vec_at(file, 0, 0x200)?;
        if header[0xC0..0xC4] != GBA_HEADER_MAGIC {
            return Ok(HeaderRepairStatus::NotMatched);
        }
        let old_crc = u16::from_le_bytes([header[0x15E], header[0x15F]]);
        let new_crc = Self::nds_crc16(&header[..0x15E]);
        write_all_at(file, 0x15E, &new_crc.to_le_bytes())?;
        if old_crc == new_crc {
            Ok(HeaderRepairStatus::MatchedNoChange)
        } else {
            Ok(HeaderRepairStatus::Repaired)
        }
    }

    pub(super) fn repair_pce_copier_header(
        repaired_len: usize,
        extension: Option<&str>,
    ) -> HeaderRepairStatus {
        let is_pce = matches!(extension, Some("pce" | "tg16"));
        if !is_pce {
            return HeaderRepairStatus::NotMatched;
        }
        if repaired_len <= ROM_HEADER_BYTES || repaired_len < PCE_COPIER_HEADER_MODULUS as usize {
            return HeaderRepairStatus::MatchedNoChange;
        }
        if repaired_len as u64 % PCE_COPIER_HEADER_MODULUS != ROM_HEADER_BYTES as u64 {
            return HeaderRepairStatus::MatchedNoChange;
        }
        HeaderRepairStatus::Repaired
    }

    pub(super) fn repair_virtual_boy_header_file(
        file: &mut File,
        file_len: usize,
        extension: Option<&str>,
    ) -> Result<HeaderRepairStatus> {
        let is_virtual_boy = matches!(extension, Some("vb" | "vboy"));
        if !is_virtual_boy || file_len < 1024 {
            return Ok(HeaderRepairStatus::NotMatched);
        }
        if file_len < 0x220 {
            return Ok(HeaderRepairStatus::MatchedNoChange);
        }
        let header_offset = file_len - 0x220;
        let mut bytes = read_vec_at(file, (header_offset + 0x14) as u64, 5)?;
        let mut changed = false;
        for value in &mut bytes {
            if *value != 0 {
                *value = 0;
                changed = true;
            }
        }
        if changed {
            write_all_at(file, (header_offset + 0x14) as u64, &bytes)?;
            Ok(HeaderRepairStatus::Repaired)
        } else {
            Ok(HeaderRepairStatus::MatchedNoChange)
        }
    }

    pub(super) fn validate_atari_jaguar_header_file(
        file_len: usize,
        extension: Option<&str>,
    ) -> HeaderRepairStatus {
        if !matches!(extension, Some("j64" | "jag")) {
            return HeaderRepairStatus::NotMatched;
        }
        if file_len >= 0x2000 {
            HeaderRepairStatus::MatchedNoChange
        } else {
            HeaderRepairStatus::NotMatched
        }
    }

    pub(super) fn validate_colecovision_header_file(
        file: &mut File,
        file_len: usize,
        extension: Option<&str>,
    ) -> Result<HeaderRepairStatus> {
        if !matches!(extension, Some("col" | "cv")) {
            return Ok(HeaderRepairStatus::NotMatched);
        }
        if file_len < 16 {
            return Ok(HeaderRepairStatus::NotMatched);
        }
        let bytes = read_vec_at(file, 0, 2)?;
        if (bytes[0] == 0xAA && bytes[1] == 0x55) || (bytes[0] == 0x55 && bytes[1] == 0xAA) {
            Ok(HeaderRepairStatus::MatchedNoChange)
        } else {
            Ok(HeaderRepairStatus::NotMatched)
        }
    }

    pub(super) fn validate_watara_supervision_header_file(
        file_len: usize,
        extension: Option<&str>,
    ) -> HeaderRepairStatus {
        if !matches!(extension, Some("sv")) {
            return HeaderRepairStatus::NotMatched;
        }
        if file_len >= 64 {
            HeaderRepairStatus::MatchedNoChange
        } else {
            HeaderRepairStatus::NotMatched
        }
    }

    pub(super) fn validate_intellivision_header_file(
        file_len: usize,
        extension: Option<&str>,
    ) -> HeaderRepairStatus {
        if !matches!(extension, Some("int")) {
            return HeaderRepairStatus::NotMatched;
        }
        if file_len >= 0x50 {
            HeaderRepairStatus::MatchedNoChange
        } else {
            HeaderRepairStatus::NotMatched
        }
    }
}

/// Sum the mapped ROM, recursively mirroring each partial tail to its bank size.
/// Snes9x checksum_mirror_sum: <https://github.com/snes9xgit/snes9x/blob/master/memmap.cpp>
fn sum_snes_mirrored_file(
    file: &mut File,
    start: usize,
    physical_len: usize,
    mapped_len: usize,
) -> Result<u32> {
    if physical_len == mapped_len {
        return sum_range_with_zeroed(file, start, start + physical_len, &[]);
    }
    let base_len = mapped_len / 2;
    let tail_len = physical_len - base_len;
    let tail_mapped_len = tail_len.next_power_of_two();
    let base_sum = sum_range_with_zeroed(file, start, start + base_len, &[])?;
    let tail_sum = sum_snes_mirrored_file(file, start + base_len, tail_len, tail_mapped_len)?;
    Ok(base_sum.wrapping_add(tail_sum.wrapping_mul((base_len / tail_mapped_len) as u32)))
}
