use super::*;

pub(super) struct PatchApplyFinalizeOptions<'a> {
    pub repair_hint_path: Option<&'a Path>,
    pub restore_n64_order: Option<N64ByteOrderTransform>,
}

impl CliApp {
    pub(super) fn append_compress_recommendation_label(
        base: &str,
        recommendation: &CompressFormatRecommendation,
    ) -> String {
        format!(
            "{base}; recommended_compress_format={} reason={}",
            recommendation.format_name, recommendation.reason
        )
    }

    pub(super) fn detect_known_rom_header_from_prefix(
        path: &Path,
        prefix: &[u8],
    ) -> Option<KnownRomHeaderMatch> {
        detect_known_header_from_prefix(prefix, Self::header_extension(path).as_deref())
    }

    pub(super) fn detect_known_rom_header(path: &Path) -> Result<Option<KnownRomHeaderMatch>> {
        let prefix = rom_weaver_core::read_up_to(File::open(path)?, ROM_HEADER_SCAN_BYTES)?;
        Ok(Self::detect_known_rom_header_from_prefix(path, &prefix))
    }

    pub(super) fn header_extension(path: &Path) -> Option<String> {
        path.extension()
            .and_then(|value| value.to_str())
            .map(|value| format!(".{value}"))
    }

    pub(super) fn detect_strippable_rom_header(path: &Path) -> Result<KnownRomHeaderMatch> {
        let input_len = fs::metadata(path)?.len();
        let mut source = BufReader::new(File::open(path)?);
        let probe_len =
            ROM_HEADER_SCAN_BYTES.min(usize::try_from(input_len).unwrap_or(ROM_HEADER_SCAN_BYTES));
        let mut probe_bytes = vec![0_u8; probe_len];
        source.read_exact(&mut probe_bytes)?;
        let matched_header = detect_strippable_rom_header_from_prefix(
            &probe_bytes,
            input_len,
            Self::header_extension(path).as_deref(),
        );
        let Some(header_match) = matched_header else {
            return Err(RomWeaverError::Validation(format!(
                "could not detect a supported removable ROM header for `{}`",
                path.display()
            )));
        };
        let Some(header_len) = header_match.stripped_bytes() else {
            return Err(RomWeaverError::Validation(format!(
                "could not detect a supported removable ROM header for `{}`",
                path.display()
            )));
        };
        if input_len < header_len as u64 {
            return Err(RomWeaverError::Validation(format!(
                "cannot strip {header_len}-byte header from `{}` (file is only {input_len} byte(s))",
                path.display()
            )));
        }
        Ok(header_match)
    }

    pub(super) fn strip_header_to_temp(
        input: &Path,
        stripped_path: &Path,
    ) -> Result<StripHeaderResult> {
        let header_match = Self::detect_strippable_rom_header(input)?;
        let header_len = header_match.stripped_bytes().unwrap_or(ROM_HEADER_BYTES);
        if let Some(parent) = stripped_path.parent() {
            fs::create_dir_all(parent)?;
        }

        let mut source = BufReader::new(File::open(input)?);
        source.seek(SeekFrom::Start(0))?;
        let mut header = vec![0_u8; header_len];
        source.read_exact(&mut header)?;

        let mut stripped = BufWriter::new(File::create(stripped_path)?);
        rom_weaver_core::copy_retrying_interrupted(&mut source, &mut stripped)?;
        stripped.flush()?;
        Ok(StripHeaderResult {
            header_bytes: header,
            matched_header: Some(header_match),
        })
    }

    pub(super) fn finalize_patch_apply_output(
        staged_output: &Path,
        final_output: &Path,
        add_header: bool,
        stripped_header: Option<&[u8]>,
        strip_output_header: bool,
        repair_checksum: bool,
        options: PatchApplyFinalizeOptions<'_>,
    ) -> Result<PatchApplyFinalizeResult> {
        let PatchApplyFinalizeOptions {
            repair_hint_path,
            restore_n64_order,
        } = options;
        // A re-add always restores the real bytes captured at strip time; the
        // decision layer never sets `add_header` without a captured header.
        let header_bytes = if add_header { stripped_header } else { None };
        // `--output-header strip` on an apply that ran against the headered bytes:
        // drop the still-present header while writing the final output. A missing
        // header is not an error - the request is "make the output headerless" and
        // it already is.
        let skip_prefix_bytes = if strip_output_header && header_bytes.is_none() {
            match Self::detect_strippable_rom_header(staged_output) {
                Ok(header_match) => {
                    let stripped = header_match.stripped_bytes().unwrap_or(ROM_HEADER_BYTES);
                    debug!(
                        header = ?header_match.header,
                        stripped_bytes = stripped,
                        "stripping ROM header from patched output"
                    );
                    stripped as u64
                }
                Err(error) => {
                    trace!(
                        %error,
                        "output header strip requested but no removable header detected; output left as-is"
                    );
                    0
                }
            }
        } else {
            0
        };

        if let Some(transform) = restore_n64_order {
            Self::rewrite_n64_byte_order(
                staged_output,
                final_output,
                transform.from,
                transform.to,
            )?;
        } else if skip_prefix_bytes > 0 {
            Self::copy_skipping_prefix(staged_output, final_output, skip_prefix_bytes)?;
        } else {
            Self::copy_with_optional_header(staged_output, final_output, header_bytes)?;
        }

        if repair_checksum {
            let repair_outcome =
                Self::repair_checksum_file_in_place(final_output, repair_hint_path)?;
            let repair_warning = if let Some(cic) = repair_outcome.unsupported_n64_cic {
                Some(format!(
                    "N64 CIC-{} checksum is not supported; output left unchanged",
                    cic.label()
                ))
            } else if repair_outcome.repaired_profiles.is_empty() {
                if repair_outcome.matched_without_changes.is_empty() {
                    Some(
                        "no supported header repair profile matched; output left unchanged"
                            .to_string(),
                    )
                } else {
                    Some(format!(
                        "header repair matched profile(s) {} but no writable changes were required",
                        repair_outcome.matched_without_changes.join(", ")
                    ))
                }
            } else {
                None
            };
            return Ok(PatchApplyFinalizeResult {
                repaired_profiles: repair_outcome.repaired_profiles,
                repair_warning,
            });
        }

        Ok(PatchApplyFinalizeResult {
            repaired_profiles: Vec::new(),
            repair_warning: None,
        })
    }

    pub(super) fn copy_skipping_prefix(
        source: &Path,
        destination: &Path,
        prefix_bytes: u64,
    ) -> Result<()> {
        if let Some(parent) = destination.parent() {
            fs::create_dir_all(parent)?;
        }
        let mut reader = BufReader::new(File::open(source)?);
        reader.seek(SeekFrom::Start(prefix_bytes))?;
        let mut writer = BufWriter::new(File::create(destination)?);
        rom_weaver_core::copy_retrying_interrupted(&mut reader, &mut writer)?;
        writer.flush()?;
        Ok(())
    }

    pub(super) fn copy_with_optional_header(
        source: &Path,
        destination: &Path,
        header: Option<&[u8]>,
    ) -> Result<()> {
        if let Some(parent) = destination.parent() {
            fs::create_dir_all(parent)?;
        }
        let mut reader = BufReader::new(File::open(source)?);
        let mut writer = BufWriter::new(File::create(destination)?);
        if let Some(header) = header {
            writer.write_all(header)?;
        }
        rom_weaver_core::copy_retrying_interrupted(&mut reader, &mut writer)?;
        writer.flush()?;
        Ok(())
    }

    pub(super) fn record_header_repair_status(
        outcome: &mut HeaderRepairOutcome,
        profile: &'static str,
        status: HeaderRepairStatus,
    ) {
        match status {
            HeaderRepairStatus::NotMatched => {}
            HeaderRepairStatus::MatchedNoChange => outcome.matched_without_changes.push(profile),
            HeaderRepairStatus::Repaired => outcome.repaired_profiles.push(profile),
            HeaderRepairStatus::UnsupportedN64Cic(cic) => outcome.unsupported_n64_cic = Some(cic),
        }
    }
}

/// The repair note for a run whose only change dropped a PC Engine copier header, which is no
/// checksum fix.
pub(super) fn pce_header_removal_note(repaired_profiles: &[&str]) -> Option<String> {
    (repaired_profiles == ["pce-tg16"])
        .then(|| format!("removed {ROM_HEADER_BYTES}-byte copier header (pce-tg16)"))
}
