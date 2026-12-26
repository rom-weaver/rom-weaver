//! Writes the 2048-byte user data of a disc's only data track as an `.iso`.

use super::gdrom::sector::{LOGICAL_SECTOR_SIZE, SectorFormat};
use super::*;

/// The first 12 bytes of every raw 2352-byte data sector.
const SECTOR_SYNC: [u8; 12] = [
    0x00, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0x00,
];
/// The submode bit that marks a mode 2 sector as form 2, whose 2324-byte payload an `.iso`
/// cannot hold.
const SUBMODE_FORM2: u8 = 0x20;

/// A track file an `.iso` can be read from, and how its sectors are laid out.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(super) struct IsoTrack {
    pub(super) path: PathBuf,
    format: SectorFormat,
}

fn refuse(source: &Path, reason: &str) -> RomWeaverError {
    RomWeaverError::Validation(format!(
        "`{}` cannot be converted to .iso: {reason}",
        playlist::file_name_of(source)
    ))
}

/// The only data track of a `.cue`, or why the disc has no `.iso` form.
fn cue_iso_track(cue: &Path) -> Result<IsoTrack> {
    let text = fs::read_to_string(cue)?;
    let mut modes = Vec::new();
    let mut starts_at_zero = true;
    for line in text.lines() {
        let mut words = line.split_whitespace();
        match words.next().map(str::to_ascii_uppercase).as_deref() {
            Some("TRACK") => modes.push(words.nth(1).unwrap_or_default().to_ascii_uppercase()),
            Some("INDEX") if words.next() == Some("01") => {
                starts_at_zero &= words.next() == Some("00:00:00");
            }
            _ => {}
        }
    }
    let refs = enumerate_disc_sheet_refs(cue)?.referenced_files;
    let ([mode], [track]) = (modes.as_slice(), refs.as_slice()) else {
        return Err(refuse(
            cue,
            &format!(
                "an .iso holds one data track and this disc has {} tracks",
                modes.len()
            ),
        ));
    };
    if !starts_at_zero {
        return Err(refuse(cue, "its track file starts with a pregap"));
    }
    let format = match mode.as_str() {
        "MODE1/2048" | "MODE2/2048" => SectorFormat::COOKED_2048,
        "MODE1/2352" => SectorFormat::MODE1_2352,
        "MODE2/2352" => SectorFormat::MODE2_FORM1_2352,
        "MODE2/2336" => SectorFormat::MODE2_2336,
        _ => return Err(refuse(cue, &format!("its only track is {mode}, not data"))),
    };
    let path = cue
        .parent()
        .unwrap_or_else(|| Path::new(""))
        .join(track.replace('\\', "/"));
    Ok(IsoTrack { path, format })
}

/// A loose `.bin`/`.img` track that begins with a raw data sector.
fn raw_iso_track(track: &Path) -> Result<Option<IsoTrack>> {
    let head = rom_weaver_core::read_up_to(File::open(track)?, 16)?;
    if !head.starts_with(&SECTOR_SYNC) {
        return Ok(None);
    }
    let len = fs::metadata(track)?.len();
    let format = SectorFormat::detect(&head, len)?;
    Ok(Some(IsoTrack {
        path: track.to_path_buf(),
        format,
    }))
}

/// The track an `.iso` of `source` holds. `None` when `source` is not a CD image.
pub(super) fn iso_track(source: &Path) -> Result<Option<IsoTrack>> {
    let track = match detect_disc_sheet(source) {
        Some(DiscSheetKind::Cue) => Some(cue_iso_track(source)?),
        Some(DiscSheetKind::Gdi) => {
            return Err(refuse(source, "a GD-ROM has more than one track"));
        }
        None => raw_iso_track(source)?,
    };
    if let Some(track) = &track {
        let len = fs::metadata(&track.path)
            .io_op(IoOp::Inspect, &track.path)?
            .len();
        let sector = u64::from(track.format.physical_size);
        if len == 0 || !len.is_multiple_of(sector) {
            return Err(refuse(
                source,
                &format!("its track is not a whole number of {sector}-byte sectors"),
            ));
        }
    }
    Ok(track)
}

/// The user data of one physical sector, or why an `.iso` cannot hold it.
fn sector_payload(format: SectorFormat, sector: &[u8]) -> std::result::Result<&[u8], &'static str> {
    let mode2 = format == SectorFormat::MODE2_FORM1_2352 || format == SectorFormat::MODE2_2336;
    if sector.len() == 2352 {
        if !sector.starts_with(&SECTOR_SYNC) {
            return Err("is not a data sector");
        }
        if sector[15] != if mode2 { 2 } else { 1 } {
            return Err("has a different sector mode than the rest of the track");
        }
    }
    let offset = format.data_offset as usize;
    // The four-byte subheader is stored twice, right before the user data; its third byte is
    // the submode.
    if mode2 && sector[offset - 6] & SUBMODE_FORM2 != 0 {
        return Err("is a mode 2 form 2 sector, such as streamed audio or video");
    }
    Ok(&sector[offset..offset + LOGICAL_SECTOR_SIZE])
}

/// Write the user data of every sector of `track` to `output`.
pub(super) fn write_iso(track: &IsoTrack, output: &Path, context: &OperationContext) -> Result<()> {
    debug!(track = %track.path.display(), format = ?track.format, output = %output.display(), "convert: writing iso from track");
    let mut reader = BufReader::with_capacity(
        1 << 20,
        File::open(&track.path).io_op(IoOp::Open, &track.path)?,
    );
    let mut writer =
        BufWriter::with_capacity(1 << 20, File::create(output).io_op(IoOp::Create, output)?);
    let mut sector = vec![0_u8; track.format.physical_size as usize];
    let sectors = fs::metadata(&track.path)?.len() / u64::from(track.format.physical_size);
    for index in 0..sectors {
        if index % 512 == 0 {
            context.cancel().check()?;
        }
        reader.read_exact(&mut sector)?;
        let payload = sector_payload(track.format, &sector)
            .map_err(|reason| refuse(&track.path, &format!("sector {index} {reason}")))?;
        writer.write_all(payload)?;
    }
    writer.flush()?;
    Ok(())
}

#[cfg(test)]
#[path = "../tests/unit/convert_iso.rs"]
mod tests;
