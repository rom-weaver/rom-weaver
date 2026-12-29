//! Header/checksum repair orchestration.
//!
//! [`CliApp::repair_checksum_file_in_place`] walks an open ROM file through
//! every supported platform's `repair_*`/`validate_*` routine (defined in
//! `header_repair_systems`) and records each outcome. The N64 byte-order
//! machinery lives in `header_repair_n64` and the generic byte/checksum helpers
//! in `header_repair_byte_io`.

use super::*;

/// Bytes read to tell which system a ROM is: enough for every header signature and for the
/// ISO 9660 descriptor at sector 16.
const SYSTEM_PROBE_BYTES: usize = 0x1_0000;

/// Extensions that name a ROM or disc image of a system other than SNES and MSX.
const OTHER_SYSTEM_EXTENSIONS: &[&str] = &[
    "32x", "3ds", "3dsx", "a26", "a52", "a78", "agb", "app", "cci", "ccd", "chd", "cia", "ciso",
    "col", "cso", "cue", "cv", "cxi", "dol", "dsi", "ecm", "fds", "gb", "gba", "gbc", "gcm", "gcz",
    "gd", "gdi", "gen", "gg", "int", "iso", "j64", "jag", "lnx", "lyx", "md", "mdf", "mds", "n64",
    "nds", "nes", "nfs", "ngc", "ngp", "pbp", "pce", "rvz", "sg", "sgb", "sgx", "smd", "sms",
    "srl", "sv", "tg16", "tgc", "toc", "unf", "unif", "v64", "vb", "vboy", "wbfs", "wia", "ws",
    "wsc", "xiso", "z3ds", "z3dsx", "z64", "zcci", "zcia", "zcxi", "zso",
];

pub(super) const SNES_EXTENSIONS: &[&str] = &["bs", "fig", "gd3", "gd7", "sfc", "smc", "swc"];

/// Header signatures that positively name another system. GBA is checked by its whole boot
/// logo instead, and MSX's two bytes are too weak to count.
const OTHER_SYSTEM_SIGNATURES: &[KnownRomHeader] = &[
    KnownRomHeader::A78,
    KnownRomHeader::Lnx,
    KnownRomHeader::Nes,
    KnownRomHeader::Fds,
    KnownRomHeader::GameBoy,
    KnownRomHeader::MegaDrive,
    KnownRomHeader::SmsTmr,
    KnownRomHeader::N64,
    KnownRomHeader::Nds,
    KnownRomHeader::NeoGeoPocket,
];

/// Which of the weakly detected platforms' repairs may write into a ROM. SNES matches on
/// printable title text and MSX on a leading `AB`, both of which other systems' ROMs carry.
/// Mega Drive matches on header text that Sega CD disc images carry too.
struct WeakRepairGate {
    snes: bool,
    msx: bool,
    mega_drive: bool,
}

impl CliApp {
    fn weak_repair_gate(
        file: &mut File,
        file_len: usize,
        extension: Option<&str>,
    ) -> Result<WeakRepairGate> {
        let prefix = read_vec_at(file, 0, file_len.min(SYSTEM_PROBE_BYTES))?;
        let is_one_of =
            |list: &[&str]| extension.is_some_and(|extension| list.contains(&extension));
        let is_disc = rom_weaver_checksum::detect_rom_identity(&prefix, file_len as u64, None)
            .disc_format
            .is_some();
        let is_other_system =
            is_one_of(OTHER_SYSTEM_EXTENSIONS) || Self::has_other_system_marker(&prefix) || is_disc;
        let is_msx =
            is_one_of(&["msx", "mx1", "mx2"]) || (is_one_of(&["rom"]) && prefix.starts_with(b"AB"));
        debug!(
            is_other_system,
            is_msx, "checked which system the ROM belongs to"
        );
        Ok(WeakRepairGate {
            // A Satellaview dump leaves its header out of the sum, unlike a cartridge.
            snes: !is_other_system && !is_msx && !is_one_of(&["bs"]),
            msx: !is_other_system && !is_one_of(SNES_EXTENSIONS),
            mega_drive: !is_disc,
        })
    }

    /// Whether the first bytes carry another system's signature, ID or licence text.
    fn has_other_system_marker(prefix: &[u8]) -> bool {
        let has_signature = OTHER_SYSTEM_SIGNATURES
            .iter()
            .any(|header| header.signature_matches(prefix));
        let has_smd_id = rom_weaver_checksum::rom_headers::header_declares_smd_interleave(prefix);
        let has_ngp_licence = prefix.starts_with(b" LICENSED BY SNK");
        has_signature || header_has_gba_boot_signature(prefix) || has_smd_id || has_ngp_licence
    }

    /// Report which platforms' internal checksums a ROM already satisfies,
    /// leaving the ROM untouched.
    ///
    /// The `repair_*` routines compute and write in one pass. Splitting each of
    /// the twenty into compute-then-write would leave two copies of every
    /// checksum rule to drift apart, so this runs the real repair over a
    /// throwaway copy instead: `matched_without_changes` names the platforms
    /// whose checksum was already correct, `repaired_profiles` the ones whose
    /// checksum was wrong. The caller owns `scratch` and its cleanup.
    pub(super) fn validate_checksum_file(
        path: &Path,
        hint_path: Option<&Path>,
        scratch: &Path,
    ) -> Result<HeaderRepairOutcome> {
        drop(rom_weaver_patches::copy_input_to_output(path, scratch)?);
        let outcome = Self::repair_checksum_file_in_place(scratch, hint_path)?;
        trace!(
            rom = %path.display(),
            valid = ?outcome.matched_without_changes,
            invalid = ?outcome.repaired_profiles,
            "checksum validate: internal ROM checksums inspected"
        );
        Ok(outcome)
    }

    pub(super) fn repair_checksum_file_in_place(
        path: &Path,
        hint_path: Option<&Path>,
    ) -> Result<HeaderRepairOutcome> {
        let extension = hint_path
            .and_then(|path| path.extension())
            .and_then(|value| value.to_str())
            .map(|value| value.to_ascii_lowercase());
        let extension = extension.as_deref();

        let mut outcome = HeaderRepairOutcome {
            repaired_profiles: Vec::new(),
            matched_without_changes: Vec::new(),
            unsupported_n64_cic: None,
        };

        let mut file = File::options().read(true).write(true).open(path)?;
        let mut repaired_len = usize::try_from(file.metadata()?.len()).map_err(|_| {
            RomWeaverError::Validation("header repair file length overflowed usize".into())
        })?;

        let gate = Self::weak_repair_gate(&mut file, repaired_len, extension)?;
        let snes_status = if gate.snes {
            Self::repair_snes_checksum_file(&mut file, repaired_len)?
        } else {
            HeaderRepairStatus::NotMatched
        };
        Self::record_header_repair_status(&mut outcome, "snes", snes_status);
        Self::record_header_repair_status(
            &mut outcome,
            "nes",
            Self::repair_nes_header_padding_file(&mut file, repaired_len)?,
        );
        Self::record_header_repair_status(
            &mut outcome,
            "fds",
            Self::validate_fds_header_file(&mut file, repaired_len)?,
        );
        Self::record_header_repair_status(
            &mut outcome,
            "game-boy",
            Self::repair_game_boy_checksum_file(&mut file, repaired_len)?,
        );
        Self::record_header_repair_status(
            &mut outcome,
            "gba",
            Self::repair_gba_header_checksum_file(&mut file, repaired_len)?,
        );
        let mega_drive_status = if gate.mega_drive {
            Self::repair_sega_genesis_checksum_file(&mut file, repaired_len)?
        } else {
            HeaderRepairStatus::NotMatched
        };
        Self::record_header_repair_status(&mut outcome, "sega-genesis", mega_drive_status);
        Self::record_header_repair_status(
            &mut outcome,
            "sms-gg",
            Self::repair_sms_tmr_checksum_file(&mut file, repaired_len)?,
        );
        Self::record_header_repair_status(
            &mut outcome,
            "n64",
            Self::repair_n64_checksum_file(&mut file, repaired_len)?,
        );
        Self::record_header_repair_status(
            &mut outcome,
            "atari-7800",
            Self::repair_atari_7800_header_file(&mut file, repaired_len)?,
        );
        Self::record_header_repair_status(
            &mut outcome,
            "atari-lynx",
            Self::repair_atari_lynx_header_file(&mut file, repaired_len)?,
        );

        let pce_status = Self::repair_pce_copier_header(repaired_len, extension);
        if pce_status == HeaderRepairStatus::Repaired {
            repaired_len = remove_prefix_in_place(&mut file, ROM_HEADER_BYTES, repaired_len)?;
        }
        Self::record_header_repair_status(&mut outcome, "pce-tg16", pce_status);

        Self::record_header_repair_status(
            &mut outcome,
            "virtual-boy",
            Self::repair_virtual_boy_header_file(&mut file, repaired_len, extension)?,
        );
        Self::record_header_repair_status(
            &mut outcome,
            "neo-geo-pocket",
            Self::validate_neo_geo_pocket_header_file(&mut file, repaired_len)?,
        );
        let msx_status = if gate.msx && snes_status == HeaderRepairStatus::NotMatched {
            Self::repair_msx_header_file(&mut file, repaired_len)?
        } else {
            HeaderRepairStatus::NotMatched
        };
        Self::record_header_repair_status(&mut outcome, "msx", msx_status);
        Self::record_header_repair_status(
            &mut outcome,
            "nds",
            Self::repair_nintendo_ds_header_crc_file(&mut file, repaired_len)?,
        );
        Self::record_header_repair_status(
            &mut outcome,
            "atari-jaguar",
            Self::validate_atari_jaguar_header_file(repaired_len, extension),
        );
        Self::record_header_repair_status(
            &mut outcome,
            "colecovision",
            Self::validate_colecovision_header_file(&mut file, repaired_len, extension)?,
        );
        Self::record_header_repair_status(
            &mut outcome,
            "watara-supervision",
            Self::validate_watara_supervision_header_file(repaired_len, extension),
        );
        Self::record_header_repair_status(
            &mut outcome,
            "intellivision",
            Self::validate_intellivision_header_file(repaired_len, extension),
        );

        file.flush()?;
        Ok(outcome)
    }
}

#[cfg(test)]
#[path = "../tests/unit/header_repair.rs"]
mod tests;
