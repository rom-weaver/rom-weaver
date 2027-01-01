use super::SaveFormatDefinition;

const fn genesis(
    id: &'static str,
    display_name: &'static str,
    supported_sizes: &'static [usize],
) -> SaveFormatDefinition {
    SaveFormatDefinition {
        id,
        display_name,
        platform: "genesis",
        platform_name: "Sega Genesis and Mega Drive",
        supported_sizes,
        signature: None,
    }
}

const fn sega_cd(
    id: &'static str,
    display_name: &'static str,
    supported_sizes: &'static [usize],
) -> SaveFormatDefinition {
    SaveFormatDefinition {
        id,
        display_name,
        platform: "sega-cd",
        platform_name: "Sega CD and Mega-CD",
        supported_sizes,
        signature: Some(is_sega_cd_backup_ram),
    }
}

/// The last 32 bytes of a volume start with this text.
pub(crate) fn is_sega_cd_backup_ram(bytes: &[u8]) -> bool {
    const INTERNAL_SIZE: usize = 8 * 1024;
    let volume = if bytes.len() == SEGA_CD_JOINED_SIZE {
        &bytes[..INTERNAL_SIZE]
    } else {
        bytes
    };
    volume
        .len()
        .checked_sub(32)
        .is_some_and(|footer| volume[footer..].starts_with(b"SEGA_CD_ROM"))
}

/// Internal backup RAM followed by a 64 KiB RAM cartridge.
pub(crate) const SEGA_CD_JOINED_SIZE: usize = 72 * 1024;

const fn sms(
    id: &'static str,
    display_name: &'static str,
    supported_sizes: &'static [usize],
) -> SaveFormatDefinition {
    SaveFormatDefinition {
        id,
        display_name,
        platform: "master-system",
        platform_name: "Sega Master System and Game Gear",
        supported_sizes,
        signature: None,
    }
}

/// Genesis Plus GX reserves 64 KiB of cartridge SRAM and writes the whole
/// block, so a libretro `.srm` is 64 KiB even for an 8 KiB chip.
pub const FORMATS: &[SaveFormatDefinition] = &[
    genesis("genesis_sram_8k", "Cartridge SRAM 8 KiB", &[8 * 1024]),
    // Gens writes only the address range that Landstalker's header names.
    genesis("genesis_sram_8240", "Cartridge SRAM 8240 bytes", &[8240]),
    genesis("genesis_sram_16k", "Cartridge SRAM 16 KiB", &[16 * 1024]),
    genesis("genesis_sram_32k", "Cartridge SRAM 32 KiB", &[32 * 1024]),
    genesis("genesis_sram_64k", "Cartridge SRAM 64 KiB", &[64 * 1024]),
    sega_cd(
        "sega_cd_backup_ram_8k",
        "Internal backup RAM 8 KiB",
        &[8 * 1024],
    ),
    sega_cd(
        "sega_cd_backup_ram_72k",
        "Internal backup RAM and 64 KiB RAM cartridge",
        &[SEGA_CD_JOINED_SIZE],
    ),
    sega_cd(
        "sega_cd_ram_cartridge_512k",
        "RAM cartridge 512 KiB",
        &[512 * 1024],
    ),
    sms("sms_sram_8k", "Cartridge SRAM 8 KiB", &[8 * 1024]),
    sms("sms_sram_32k", "Cartridge SRAM 32 KiB", &[32 * 1024]),
];

#[cfg(test)]
mod tests {
    use super::super::candidate_save_formats;

    #[test]
    fn genesis_cartridge_sram_is_recognized_by_size() {
        for (length, id) in [
            (0x2000, "genesis_sram_8k"),
            (0x4000, "genesis_sram_16k"),
            (0x8000, "genesis_sram_32k"),
            (0x10000, "genesis_sram_64k"),
        ] {
            let candidates = candidate_save_formats(&vec![0; length]);
            assert!(
                candidates.iter().any(|candidate| candidate.id == id),
                "{length:#x} bytes: {id}"
            );
        }
    }
}
