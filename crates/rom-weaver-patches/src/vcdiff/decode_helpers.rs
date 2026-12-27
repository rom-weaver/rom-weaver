use super::*;
pub(super) fn build_native_window_header(
    window: &WindowIndex,
    source_len: u64,
) -> OxideltaWindowHeader {
    let mut win_ind = 0u8;
    match window.source_kind {
        Some(WindowSourceKind::Source) => {
            win_ind |= VCD_SOURCE;
        }
        Some(WindowSourceKind::Target) => {
            win_ind |= VCD_TARGET;
        }
        None => {}
    }

    if window.checksum.is_some() {
        win_ind |= VCD_ADLER32;
    }

    let mut header = OxideltaWindowHeader {
        win_ind,
        copy_window_len: source_len,
        copy_window_offset: 0,
        enc_len: 0,
        target_window_len: window.target_window_size,
        del_ind: 0,
        data_len: window.data_len,
        inst_len: window.inst_len,
        addr_len: window.addr_len,
        adler32: window.checksum,
    };
    header.enc_len = header.compute_enc_len();
    header
}

pub(super) fn ensure_supported_secondary_compressor(secondary_id: Option<u8>) -> Result<()> {
    match secondary_id {
        Some(id)
            if id != XDELTA_LZMA_SECONDARY_ID
                && id != XDELTA_DJW_SECONDARY_ID
                && id != XDELTA_FGK_SECONDARY_ID =>
        {
            Err(RomWeaverError::Validation(format!(
                "native VCDIFF backend does not support secondary compressor ID {id}"
            )))
        }
        _ => Ok(()),
    }
}

/// A decoded window that fails its Adler-32. xdelta stores no source checksum, so a wrong source
/// shows up here.
pub(super) fn window_checksum_mismatch(
    window: &WindowIndex,
    expected: u32,
    actual: u32,
) -> RomWeaverError {
    rom_weaver_core::patch_checksum_mismatch(
        "output",
        format_args!("adler32 at offset {}", window.output_offset),
        format_args!("{expected:08x}"),
        format_args!("{actual:08x}"),
    )
}

pub(super) fn native_decode_error(
    error: OxideltaDecodeError,
    window: &WindowIndex,
) -> RomWeaverError {
    if let OxideltaDecodeError::ChecksumMismatch { expected, actual } = error {
        return window_checksum_mismatch(window, expected, actual);
    }
    RomWeaverError::Validation(format!(
        "native VCDIFF decoder failed at output offset {}: {error}",
        window.output_offset
    ))
}

/// First default-code-table COPY mode that reads a one-byte "same" cache index instead of a
/// varint address (RFC 3284 section 5.3 with 4 near and 3 same slots).
const COPY_MODE_SAME_START: u8 = 6;

/// Walks a window's instruction section with the default code table before the instruction
/// engine runs. It rejects instructions that write past the declared target window (xdelta3's
/// "size too large"), so a hostile size never reaches an allocation, and sections with bytes the
/// instructions never consume (xdelta3's "extra data section" and "extra address section").
pub(super) fn ensure_instructions_match_sections(
    window: &WindowIndex,
    data: &[u8],
    inst: &[u8],
    addr: &[u8],
) -> Result<()> {
    let code_table = default_code_table();
    let sections = WindowSections {
        window,
        data,
        inst,
        addr,
    };
    let mut cursor = SectionCursor::default();

    while let Some(&opcode) = inst.get(cursor.inst_pos) {
        cursor.inst_pos += 1;
        let entry = code_table[usize::from(opcode)];
        for (kind, table_size) in [(entry.type1, entry.size1), (entry.type2, entry.size2)] {
            if kind != XD3_NOOP {
                cursor.consume(kind, table_size, &sections)?;
            }
        }
    }

    if cursor.data_pos < data.len() {
        return Err(invalid_instructions(window, "extra data section"));
    }
    if cursor.addr_pos < addr.len() {
        return Err(invalid_instructions(window, "extra address section"));
    }
    Ok(())
}

struct WindowSections<'a> {
    window: &'a WindowIndex,
    data: &'a [u8],
    inst: &'a [u8],
    addr: &'a [u8],
}

/// How far [`ensure_instructions_match_sections`] has read into each section, and how many
/// target bytes the instructions so far write.
#[derive(Default)]
struct SectionCursor {
    inst_pos: usize,
    data_pos: usize,
    addr_pos: usize,
    written: u64,
}

impl SectionCursor {
    /// Consumes one half of a code-table entry from the sections.
    fn consume(&mut self, kind: u8, table_size: u8, sections: &WindowSections) -> Result<()> {
        let window = sections.window;
        let size = if table_size == 0 {
            let (size, consumed) = oxidelta_varint::read_u32(&sections.inst[self.inst_pos..])
                .map_err(|error| {
                    invalid_instructions(window, &format!("bad instruction size: {error}"))
                })?;
            self.inst_pos += consumed;
            size
        } else {
            u32::from(table_size)
        };
        self.written += u64::from(size);
        if self.written > window.target_window_size {
            return Err(invalid_instructions(
                window,
                "instruction size too large for the target window",
            ));
        }
        match kind {
            XD3_ADD => self.data_pos += size as usize,
            XD3_RUN => self.data_pos += 1,
            _ => self.addr_pos += copy_address_len(kind, sections, self.addr_pos)?,
        }
        if self.data_pos > sections.data.len() {
            return Err(invalid_instructions(window, "data section underflow"));
        }
        if self.addr_pos > sections.addr.len() {
            return Err(invalid_instructions(window, "address section underflow"));
        }
        Ok(())
    }
}

/// Bytes a COPY of mode `kind - XD3_CPY` reads from the address section at `addr_pos`.
fn copy_address_len(kind: u8, sections: &WindowSections, addr_pos: usize) -> Result<usize> {
    if kind - XD3_CPY >= COPY_MODE_SAME_START {
        return Ok(1);
    }
    let remaining = sections.addr.get(addr_pos..).unwrap_or_default();
    let (_, consumed) = oxidelta_varint::read_u64(remaining).map_err(|error| {
        invalid_instructions(sections.window, &format!("address decode: {error}"))
    })?;
    Ok(consumed)
}

fn invalid_instructions(window: &WindowIndex, message: &str) -> RomWeaverError {
    native_decode_error(OxideltaDecodeError::InvalidInput(message.into()), window)
}

pub(super) fn read_section<R: Read + Seek>(
    reader: &mut R,
    start: u64,
    len: u64,
) -> Result<Vec<u8>> {
    let size = usize::try_from(len).map_err(|_| {
        RomWeaverError::Validation("section is too large to fit in memory on this platform".into())
    })?;
    // Validate the declared extent against the real patch length *before*
    // allocating: a malformed window can claim a multi-gigabyte section that
    // would otherwise abort the process on the `vec![0; size]` below.
    let patch_len = reader.seek(SeekFrom::End(0))?;
    let end = checked_add(start, len, "section end")?;
    if end > patch_len {
        return Err(RomWeaverError::Validation(format!(
            "section [{start}, {end}) extends past the {patch_len}-byte patch"
        )));
    }
    let mut buffer = vec![0; size];
    reader.seek(SeekFrom::Start(start))?;
    reader.read_exact(&mut buffer)?;
    Ok(buffer)
}

pub(super) fn skip_bytes<R: Read>(reader: &mut R, len: u64) -> Result<()> {
    // Discard `len` bytes by streaming them into a sink instead of allocating a
    // `len`-sized buffer, so an attacker-controlled section length cannot trigger
    // an out-of-memory abort. `io::copy` stops short at EOF, so verify the full
    // span was actually present.
    let copied = std::io::copy(&mut (&mut *reader).take(len), &mut std::io::sink())?;
    if copied != len {
        return Err(RomWeaverError::Validation(format!(
            "section declares {len} byte(s) but only {copied} are available"
        )));
    }
    Ok(())
}

pub(super) fn read_optional_u8<R: Read>(reader: &mut R) -> Result<Option<u8>> {
    let mut buffer = [0; 1];
    match reader.read_exact(&mut buffer) {
        Ok(()) => Ok(Some(buffer[0])),
        Err(error) if error.kind() == std::io::ErrorKind::UnexpectedEof => Ok(None),
        Err(error) => Err(error.into()),
    }
}

pub(super) fn read_u8<R: Read>(reader: &mut R) -> Result<u8> {
    let mut buffer = [0; 1];
    reader.read_exact(&mut buffer)?;
    Ok(buffer[0])
}

pub(super) fn read_be_u32<R: Read>(reader: &mut R) -> Result<u32> {
    let mut buffer = [0; 4];
    reader.read_exact(&mut buffer)?;
    Ok(u32::from_be_bytes(buffer))
}

pub(super) fn read_varint<R: Read>(reader: &mut R) -> Result<(u64, usize)> {
    let mut count = 0usize;
    let mut read_error = None;
    let value = decode_base128(|| match read_u8(reader) {
        Ok(byte) => {
            count += 1;
            Some(byte)
        }
        Err(error) => {
            read_error = Some(error);
            None
        }
    });
    // Preserve the original I/O error (e.g. EOF) over the generic length error.
    if let Some(error) = read_error {
        return Err(error);
    }
    Ok((value?, count))
}

pub(super) fn checked_add(lhs: u64, rhs: u64, label: &str) -> Result<u64> {
    lhs.checked_add(rhs)
        .ok_or_else(|| RomWeaverError::Validation(format!("{label} overflowed u64")))
}
