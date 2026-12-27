//! Orchestration for baking cheat codes into ROMs. The pure decode/resolve logic lives in
//! `cheats`; this module detects the system (reusing the
//! `KnownRomHeader` detection), reads the ROM bytes, resolves the writes, and
//! produces either a synthetic IPS/IPS32 patch (for `patch apply`) or a patched ROM
//! file (for `patch create`).

use super::*;

use crate::cheats::{
    self, CheatKind, CheatRecord, CheatResolution, CheatSystem, CheatWrite, RomLayout,
};

/// Summary of a cheat-code resolution, used to enrich operation labels.
pub(super) struct CheatApplySummary {
    pub system: CheatSystem,
    pub code_count: usize,
    pub write_count: usize,
}

pub(super) struct CheatIpsRequest<'a> {
    pub source: &'a Path,
    pub codes: &'a [String],
    pub system_override: Option<&'a str>,
    pub kind_id: &'a str,
    pub context: &'a OperationContext,
    pub temp_paths: &'a mut Vec<PathBuf>,
}

impl CheatApplySummary {
    pub(super) fn label(&self) -> String {
        format!(
            "baked {} cheat code(s) into {} ROM ({} byte write(s))",
            self.code_count,
            self.system.id(),
            self.write_count
        )
    }

    /// Human-readable record of the raw codes for patch metadata.
    pub(super) fn comment(&self, codes: &[String]) -> String {
        format!("cheat codes ({}): {}", self.system.id(), codes.join(" + "))
    }
}

/// The Mega Drive header covers 32X carts too; the console name at 0x100 is
/// what separates them.
fn cheat_system_from_header(header: KnownRomHeader, source: &Path) -> Result<Option<CheatSystem>> {
    Ok(match header {
        KnownRomHeader::Nes => Some(CheatSystem::Nes),
        KnownRomHeader::MegaDrive => Some(
            if read_console_name(source)?.windows(3).any(|w| w == b"32X") {
                CheatSystem::Sega32x
            } else {
                CheatSystem::Genesis
            },
        ),
        KnownRomHeader::SmsTmr => Some(CheatSystem::MasterSystem),
        KnownRomHeader::GameBoy => Some(CheatSystem::GameBoy),
        KnownRomHeader::Gba => Some(CheatSystem::GameBoyAdvance),
        KnownRomHeader::SnesCopier
        | KnownRomHeader::SmcZero
        | KnownRomHeader::SmcGameDoctor1
        | KnownRomHeader::SmcGameDoctor2 => Some(CheatSystem::Snes),
        _ => None,
    })
}

/// Serialize resolved writes as an IPS patch over `rom`'s bytes. A record may
/// not START on the reserved `EOF` offset (0x454F46); like canonical IPS
/// writers, a write landing there is emitted one byte earlier with the
/// unchanged preceding ROM byte re-included.
fn serialize_cheat_ips(writes: &[CheatWrite], rom: &[u8], system: CheatSystem) -> Result<Vec<u8>> {
    const IPS_EOF_OFFSET: usize = 0x45_4F46; // "EOF"
    let mut out = b"PATCH".to_vec();
    for write in writes {
        let mut data = cheat_write_data(write, system)?;
        let mut offset = write.offset;
        if offset == IPS_EOF_OFFSET {
            // Shift the record one byte earlier and re-include the original byte
            // so the (unrepresentable) reserved offset is never a record start.
            let preceding = offset
                .checked_sub(1)
                .and_then(|i| rom.get(i))
                .ok_or_else(|| {
                    RomWeaverError::Validation(
                        "cheat write lands on the IPS reserved `EOF` offset with no preceding byte"
                            .to_string(),
                    )
                })?;
            offset -= 1;
            data.insert(0, *preceding);
        }
        if offset >= 0x100_0000 {
            return Err(RomWeaverError::Validation(format!(
                "cheat write offset {offset:#X} exceeds the 16 MiB IPS addressing limit"
            )));
        }
        out.push((offset >> 16) as u8);
        out.push((offset >> 8) as u8);
        out.push(offset as u8);
        out.extend_from_slice(&(data.len() as u16).to_be_bytes());
        out.extend_from_slice(&data);
    }
    out.extend_from_slice(b"EOF");
    Ok(out)
}

fn serialize_cheat_ips32(writes: &[CheatWrite], system: CheatSystem) -> Result<Vec<u8>> {
    const IPS32_RESERVED_EOF_OFFSET: u32 = 0x4545_4F46; // "EEOF"
    let mut out = b"IPS32".to_vec();
    for write in writes {
        let offset = u32::try_from(write.offset).map_err(|_| {
            RomWeaverError::Validation(format!(
                "cheat write offset {:#X} exceeds the IPS32 addressing limit",
                write.offset
            ))
        })?;
        if offset == IPS32_RESERVED_EOF_OFFSET {
            return Err(RomWeaverError::Validation(
                "cheat write lands on the IPS32 reserved `EEOF` offset".to_string(),
            ));
        }
        let data = cheat_write_data(write, system)?;
        let length = u16::try_from(data.len()).map_err(|_| {
            RomWeaverError::Validation("cheat write is too large for an IPS32 record".to_string())
        })?;
        out.extend_from_slice(&offset.to_be_bytes());
        out.extend_from_slice(&length.to_be_bytes());
        out.extend_from_slice(&data);
    }
    out.extend_from_slice(b"EEOF");
    Ok(out)
}

fn cheat_write_data(write: &CheatWrite, system: CheatSystem) -> Result<Vec<u8>> {
    cheats::write_bytes(write, system).map_err(|_| {
        RomWeaverError::Validation(format!("unsupported cheat write width {}", write.width))
    })
}

pub(super) fn serialize_cheat_patch(
    writes: &[CheatWrite],
    rom: &[u8],
    system: CheatSystem,
) -> Result<Vec<u8>> {
    if writes.iter().any(|write| write.offset > 0xFF_FFFF) {
        serialize_cheat_ips32(writes, system)
    } else {
        serialize_cheat_ips(writes, rom, system)
    }
}

impl CliApp {
    /// Resolve the cheat system from an explicit override or by detecting the
    /// ROM header. `flag` names the option the caller took `override_id` from,
    /// so the error tells the user which spelling to correct.
    pub(super) fn cheat_system_for(
        &self,
        source: &Path,
        override_id: Option<&str>,
        flag: &str,
    ) -> Result<CheatSystem> {
        if let Some(id) = override_id.map(str::trim).filter(|id| !id.is_empty()) {
            return CheatSystem::parse(id).ok_or_else(|| {
                RomWeaverError::Validation(format!(
                    "unknown {flag} `{id}`; expected nes, snes, genesis, 32x, sms, gamegear, \
                     sg1000, gameboy, gameboy-color, gba, or psx"
                ))
            });
        }
        if is_playstation_executable(source)? {
            return Ok(CheatSystem::PlayStation);
        }
        match Self::detect_known_rom_header(source)? {
            Some(matched) => {
                cheat_system_from_header(matched.header, source)?.ok_or_else(
                    || {
                        RomWeaverError::Validation(format!(
                            "could not map detected ROM header ({}) for `{}` to a cheat system; pass {flag}",
                            matched.profile_name(),
                            source.display()
                        ))
                    },
                )
            }
            None => Err(RomWeaverError::Validation(format!(
                "could not detect the ROM system for `{}`; pass {flag} nes|snes|genesis|32x|sms|gamegear|sg1000|gameboy|gameboy-color|gba|psx",
                source.display()
            ))),
        }
    }

    /// Decode + resolve every code against the ROM bytes into concrete writes.
    pub(super) fn resolve_cheat_writes(
        rom: &[u8],
        system: CheatSystem,
        codes: &[String],
        kind_id: &str,
    ) -> Result<Vec<CheatWrite>> {
        let layout = RomLayout::detect(rom, system);
        let mut all = Vec::new();
        if let Some(kind) = CheatKind::parse(kind_id).filter(|kind| kind.is_gba_action_replay()) {
            // Each `--code` value is one block that starts from the default
            // seeds; a reseed in one block MUST NOT change the next block.
            for code in codes_for_kind(codes, system, kind_id) {
                for decoded in cheats::decode_gba_codes(&code, system, kind)? {
                    all.extend(cheats::resolve_writes(rom, &layout, &decoded)?);
                }
            }
            return Ok(all);
        }
        // A single `--code` value may carry several `+`/comma/space-joined codes.
        for code in codes_for_kind(codes, system, kind_id) {
            let decoded = if kind_id.eq_ignore_ascii_case("auto") {
                cheats::decode_auto(&code, system)?
            } else {
                let kind = CheatKind::parse(kind_id).ok_or_else(|| {
                    RomWeaverError::Validation(format!(
                        "unknown --code-kind `{kind_id}`; expected auto, game-genie, gameshark, xploder, pro-action-rocky, gold-finger, game-shark-v1[-raw], or action-replay-v3[-raw]"
                    ))
                })?;
                cheats::decode(&code, system, kind)?
            };
            all.extend(cheats::resolve_writes(rom, &layout, &decoded)?);
        }
        Ok(all)
    }

    /// Build a synthetic IPS or IPS32 patch file carrying the resolved cheat writes for
    /// `source`, written under a temp path (registered for cleanup). The patch
    /// applies cleanly to `source`'s bytes via the normal IPS handler.
    pub(super) fn synthesize_cheat_ips(
        &self,
        request: CheatIpsRequest<'_>,
    ) -> Result<(PathBuf, CheatApplySummary)> {
        let CheatIpsRequest {
            source,
            codes,
            system_override,
            kind_id,
            context,
            temp_paths,
        } = request;
        let system = self.cheat_system_for(source, system_override, "--code-system")?;
        let rom = fs::read(source)?;
        trace!(
            source = %source.display(),
            system = system.id(),
            rom_len = rom.len(),
            codes = codes.len(),
            "resolving cheat codes into patch"
        );
        let writes = Self::resolve_cheat_writes(&rom, system, codes, kind_id)?;
        let use_ips32 = writes.iter().any(|write| write.offset > 0xFF_FFFF);
        let ips = serialize_cheat_patch(&writes, &rom, system)?;
        let patch_path = context.temp_paths().next_path(
            "patch-apply-cheat",
            Some(if use_ips32 { "ips32" } else { "ips" }),
        );
        if let Some(parent) = patch_path.parent() {
            fs::create_dir_all(parent).io_op(IoOp::CreateDir, parent)?;
        }
        fs::write(&patch_path, ips).io_op(IoOp::Create, &patch_path)?;
        temp_paths.push(patch_path.clone());
        Ok((
            patch_path,
            CheatApplySummary {
                system,
                code_count: count_codes(codes, system, kind_id),
                write_count: writes.len(),
            },
        ))
    }

    /// `allow_conflicts` turns a same-offset disagreement from an error into
    /// last-one-wins, which is what `--allow-cheat-conflicts` asks for.
    pub(super) fn resolve_database_cheat_writes(
        rom: &[u8],
        records: &[CheatRecord],
        allow_conflicts: bool,
    ) -> Result<(Vec<CheatWrite>, CheatApplySummary)> {
        let system = records.first().map(|record| record.system).ok_or_else(|| {
            RomWeaverError::Validation("no cheat records were selected".to_string())
        })?;
        if records.iter().any(|record| record.system != system) {
            return Err(RomWeaverError::ValidationCode(
                ValidationCodeError::new("cheat_system_mismatch")
                    .with_message("all selected cheat records must target the same system"),
            ));
        }
        let mut writes = Vec::new();
        let mut record_writes = Vec::new();
        for record in records {
            let classified = cheats::classify_record(rom, record);
            match classified.resolution {
                CheatResolution::RomBakeable { writes: resolved } => {
                    record_writes.push((record.id.clone(), record.system, resolved.clone()));
                    writes.extend(resolved);
                }
                CheatResolution::Unsupported { reason } => {
                    return Err(RomWeaverError::ValidationCode(
                        ValidationCodeError::new("cheat_unsupported")
                            .with_message("the selected cheat cannot be baked into the ROM")
                            .with_field("reason", reason)
                            .with_field("cheat_id", record.id.clone()),
                    ));
                }
            }
        }
        let conflicts = cheats::detect_write_conflicts(&record_writes);
        if let Some(conflict) = conflicts.first().filter(|_| !allow_conflicts) {
            return Err(RomWeaverError::ValidationCode(
                ValidationCodeError::new("cheat_write_conflict")
                    .with_message("selected ROM cheats write different values at the same offset")
                    .with_field("first_cheat_id", conflict.first_id.clone())
                    .with_field("second_cheat_id", conflict.second_id.clone())
                    .with_field("offset", format!("{:#X}", conflict.offset))
                    .with_field("first_value", format!("{:02X}", conflict.first_value))
                    .with_field("second_value", format!("{:02X}", conflict.second_value)),
            ));
        }
        let write_count = writes.len();
        Ok((
            writes,
            CheatApplySummary {
                system,
                code_count: records.len(),
                write_count,
            },
        ))
    }

    /// Bake selected database records into a copy of `source`, writing the
    /// patched ROM to `dest`.
    #[cfg(not(target_arch = "wasm32"))]
    pub(super) fn write_database_cheat_patched_rom(
        source: &Path,
        records: &[CheatRecord],
        allow_conflicts: bool,
        dest: &Path,
    ) -> Result<CheatApplySummary> {
        let mut rom = fs::read(source)?;
        let (writes, summary) =
            Self::resolve_database_cheat_writes(&rom, records, allow_conflicts)?;
        trace!(
            source = %source.display(),
            records = records.len(),
            writes = writes.len(),
            "baking database cheats into ROM"
        );
        cheats::apply_writes(&mut rom, summary.system, &writes)?;
        if let Some(parent) = dest.parent() {
            fs::create_dir_all(parent).io_op(IoOp::CreateDir, parent)?;
        }
        fs::write(dest, rom).io_op(IoOp::Create, dest)?;
        Ok(summary)
    }

    /// Apply the resolved cheat writes to a copy of `source`, writing the patched
    /// ROM to `dest`.
    pub(super) fn write_cheat_patched_rom(
        &self,
        source: &Path,
        codes: &[String],
        system_override: Option<&str>,
        kind_id: &str,
        dest: &Path,
    ) -> Result<CheatApplySummary> {
        let system = self.cheat_system_for(source, system_override, "--code-system")?;
        let mut rom = fs::read(source)?;
        trace!(
            source = %source.display(),
            system = system.id(),
            rom_len = rom.len(),
            codes = codes.len(),
            "baking cheat codes into ROM"
        );
        let writes = Self::resolve_cheat_writes(&rom, system, codes, kind_id)?;
        cheats::apply_writes(&mut rom, system, &writes)?;
        if let Some(parent) = dest.parent() {
            fs::create_dir_all(parent).io_op(IoOp::CreateDir, parent)?;
        }
        fs::write(dest, rom).io_op(IoOp::Create, dest)?;
        Ok(CheatApplySummary {
            system,
            code_count: count_codes(codes, system, kind_id),
            write_count: writes.len(),
        })
    }
}

/// Count individual codes after splitting `+`/comma/space-joined `--code` values.
/// Runs the cases in `tests/fixtures/cheat-code-splits.json`; the webapp reads the
/// same `cheats::split_for_kind` answer from the `cheat` command.
fn codes_for_kind(codes: &[String], system: CheatSystem, kind_id: &str) -> Vec<String> {
    let kind = CheatKind::parse(kind_id);
    if kind.is_some_and(CheatKind::is_gba_action_replay) {
        return codes
            .iter()
            .filter(|code| !code.trim().is_empty())
            .cloned()
            .collect();
    }
    codes
        .iter()
        .flat_map(|code| cheats::split_for_kind(code, system, kind))
        .collect()
}

fn count_codes(codes: &[String], system: CheatSystem, kind_id: &str) -> usize {
    codes_for_kind(codes, system, kind_id).len()
}

/// Mega Drive carts name the console at file offset 0x100..0x110.
fn read_console_name(path: &Path) -> Result<[u8; 16]> {
    let mut file = File::open(path)?;
    let mut name = [0_u8; 16];
    file.seek(SeekFrom::Start(0x100))?;
    if file.read_exact(&mut name).is_err() {
        return Ok([0_u8; 16]);
    }
    Ok(name)
}

fn is_playstation_executable(path: &Path) -> Result<bool> {
    let mut file = File::open(path)?;
    let mut signature = [0_u8; 8];
    Ok(file.read_exact(&mut signature).is_ok() && signature == *b"PS-X EXE")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[derive(serde::Deserialize)]
    struct CodeSplitCase {
        name: String,
        text: String,
        system: String,
        kind: String,
        codes: Vec<String>,
    }

    /// The same cases run through `split_for_kind`, which the `cheat` command
    /// returns to the webapp, so a code the UI shows as one entry is one code to
    /// the engine.
    #[test]
    fn code_splits_match_the_shared_cases() {
        let cases: Vec<CodeSplitCase> =
            serde_json::from_str(include_str!("../tests/fixtures/cheat-code-splits.json"))
                .expect("cheat code split cases");
        for case in cases {
            let system = CheatSystem::parse(&case.system).expect("known cheat system");
            assert_eq!(
                codes_for_kind(&[case.text], system, &case.kind),
                case.codes,
                "{}",
                case.name
            );
        }
    }

    #[test]
    fn gba_code_values_decrypt_with_their_own_seeds() {
        let rom = vec![0u8; 0x200];
        let codes = [
            "70BDB80D 69F37FCB\n25A8F94C B1A4BCF4".to_owned(),
            "CDE69477 3E02C83D".to_owned(),
        ];

        let writes = CliApp::resolve_cheat_writes(
            &rom,
            CheatSystem::GameBoyAdvance,
            &codes,
            "game-shark-v1",
        )
        .unwrap();

        assert_eq!(
            writes
                .iter()
                .map(|write| (write.offset, write.value))
                .collect::<Vec<_>>(),
            vec![(0x44, 0xBEEF), (0x20, 0x1234)]
        );
    }

    fn validation_message(err: &RomWeaverError) -> String {
        match err {
            RomWeaverError::Validation(message) => message.clone(),
            other => panic!("expected Validation, got {other:?}"),
        }
    }

    #[test]
    fn serialize_basic_records() {
        let writes = vec![
            CheatWrite {
                offset: 0x10,
                value: 0xAB,
                width: 1,
                compare: None,
            },
            CheatWrite {
                offset: 0x20,
                value: 0x1234,
                width: 2,
                compare: None,
            },
        ];
        let ips = serialize_cheat_ips(&writes, &[0u8; 0x40], CheatSystem::Genesis).unwrap();
        let expected = [
            b'P', b'A', b'T', b'C', b'H', 0x00, 0x00, 0x10, 0x00, 0x01,
            0xAB, // width-1 at 0x10
            0x00, 0x00, 0x20, 0x00, 0x02, 0x12, 0x34, // big-endian word at 0x20
            b'E', b'O', b'F',
        ];
        assert_eq!(ips, expected);
    }

    #[test]
    fn serialize_shifts_record_off_reserved_eof_offset() {
        // A record may not START on the reserved "EOF" offset (0x454F46); the
        // write must be emitted one byte earlier with the preceding ROM byte.
        let mut rom = vec![0u8; 0x45_4F46 + 1];
        rom[0x45_4F45] = 0x99;
        let writes = vec![CheatWrite {
            offset: 0x45_4F46,
            value: 0x42,
            width: 1,
            compare: None,
        }];
        let ips = serialize_cheat_ips(&writes, &rom, CheatSystem::Genesis).unwrap();
        // Record: offset 0x454F45, len 2, data [0x99 (unchanged), 0x42].
        let expected = [
            b'P', b'A', b'T', b'C', b'H', 0x45, 0x4F, 0x45, 0x00, 0x02, 0x99, 0x42, b'E', b'O',
            b'F',
        ];
        assert_eq!(ips, expected);
    }

    #[test]
    fn serialize_rejects_offset_beyond_ips_limit() {
        let writes = vec![CheatWrite {
            offset: 0x100_0000,
            value: 0x01,
            width: 1,
            compare: None,
        }];
        let err = serialize_cheat_ips(&writes, &[], CheatSystem::Genesis).unwrap_err();
        assert!(
            validation_message(&err).contains("16 MiB"),
            "unexpected message: {}",
            validation_message(&err)
        );
    }

    #[test]
    fn serialize_uses_little_endian_for_xploder_words() {
        let writes = vec![CheatWrite {
            offset: 0x10,
            value: 0xABCD,
            width: 2,
            compare: None,
        }];
        let ips = serialize_cheat_ips(&writes, &[0u8; 0x20], CheatSystem::GameBoyAdvance).unwrap();
        assert_eq!(&ips[10..12], &[0xCD, 0xAB]);
    }

    #[test]
    fn serialize_uses_ips32_for_large_offsets() {
        let writes = vec![CheatWrite {
            offset: 0x100_0000,
            value: 0xABCD,
            width: 2,
            compare: None,
        }];
        let ips = serialize_cheat_patch(&writes, &[], CheatSystem::GameBoyAdvance).unwrap();
        assert_eq!(&ips[..5], b"IPS32");
        assert_eq!(&ips[5..9], &0x100_0000u32.to_be_bytes());
        assert_eq!(&ips[9..11], &2u16.to_be_bytes());
        assert_eq!(&ips[11..13], &[0xCD, 0xAB]);
        assert_eq!(&ips[13..], b"EEOF");
    }

    #[test]
    fn split_codes_uses_xploder_aliases() {
        assert_eq!(
            codes_for_kind(
                &["30010000 00FF + 88010002 1234".to_owned()],
                CheatSystem::PlayStation,
                "xplorer"
            ),
            vec!["3001000000FF", "880100021234"]
        );
    }

    #[test]
    fn detected_system_separates_32x_carts_from_mega_drive_ones() {
        let temp = assert_fs::TempDir::new().unwrap();
        for (console, expected) in [
            (b"SEGA 32X        ", CheatSystem::Sega32x),
            (b"SEGA MEGA DRIVE ", CheatSystem::Genesis),
            (b"SEGA GENESIS    ", CheatSystem::Genesis),
        ] {
            let source = temp.path().join("game.bin");
            let mut rom = vec![0u8; 0x200];
            rom[0x100..0x110].copy_from_slice(console);
            fs::write(&source, rom).unwrap();
            let system = cheat_system_from_header(KnownRomHeader::MegaDrive, &source).unwrap();
            assert_eq!(system, Some(expected));
        }
    }

    #[test]
    fn every_snes_copier_header_means_snes_and_unmapped_headers_mean_nothing() {
        let unread = Path::new("no-such-rom.bin");
        for header in [
            KnownRomHeader::SnesCopier,
            KnownRomHeader::SmcZero,
            KnownRomHeader::SmcGameDoctor1,
            KnownRomHeader::SmcGameDoctor2,
        ] {
            let system = cheat_system_from_header(header, unread).unwrap();
            assert_eq!(system, Some(CheatSystem::Snes), "{header:?}");
        }
        for (header, expected) in [
            (KnownRomHeader::SmsTmr, Some(CheatSystem::MasterSystem)),
            (KnownRomHeader::Gba, Some(CheatSystem::GameBoyAdvance)),
            (KnownRomHeader::N64, None),
            (KnownRomHeader::Nds, None),
        ] {
            let system = cheat_system_from_header(header, unread).unwrap();
            assert_eq!(system, expected, "{header:?}");
        }
    }

    /// An IPS32 record at "EEOF" would read back as the end of the patch and drop every
    /// later write.
    #[test]
    fn serialize_refuses_the_reserved_ips32_offset() {
        let write = |offset| CheatWrite {
            offset,
            value: 0x01,
            width: 1,
            compare: None,
        };
        let err = serialize_cheat_patch(&[write(0x4545_4F46)], &[], CheatSystem::GameBoyAdvance)
            .unwrap_err();
        assert!(validation_message(&err).contains("EEOF"));
        serialize_cheat_patch(&[write(0x4545_4F47)], &[], CheatSystem::GameBoyAdvance).unwrap();
    }

    #[test]
    fn database_cheats_for_two_systems_never_mix() {
        let record = |id: &str, system| CheatRecord {
            id: id.to_owned(),
            system,
            game_id: "game".to_owned(),
            description: id.to_owned(),
            raw_code: Some("AAA-AAA".to_owned()),
            code_kind: None,
            raw_fields: Default::default(),
            source_file: "game.cht".to_owned(),
            source_index: 0,
            source_revision: "test".to_owned(),
        };
        let records = [
            record("first", CheatSystem::MasterSystem),
            record("second", CheatSystem::GameBoy),
        ];
        for allow_conflicts in [false, true] {
            let result =
                CliApp::resolve_database_cheat_writes(&[0u8; 0x8000], &records, allow_conflicts);
            let code = result
                .err()
                .and_then(|error| error.code().map(str::to_owned));
            assert_eq!(code.as_deref(), Some("cheat_system_mismatch"));
        }
    }
}
