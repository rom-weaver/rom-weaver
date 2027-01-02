#[path = "cli_smoke/shared.rs"]
mod shared;

#[path = "cli_smoke/trim_batch.rs"]
mod trim_batch;

#[path = "cli_smoke/probe_extract.rs"]
mod probe_extract;

#[path = "cli_smoke/file_names.rs"]
mod file_names;

#[path = "cli_smoke/checksum.rs"]
mod checksum;

#[path = "cli_smoke/cso_outputs.rs"]
mod cso_outputs;

#[path = "cli_smoke/checksum_output.rs"]
mod checksum_output;

#[path = "cli_smoke/cia.rs"]
mod cia;
#[path = "cli_smoke/cli_inputs.rs"]
mod cli_inputs;

#[cfg(unix)]
#[path = "cli_smoke/tui.rs"]
mod tui;

#[path = "cli_smoke/streams.rs"]
mod streams;

#[path = "cli_smoke/identify.rs"]
mod identify;

#[path = "cli_smoke/identify_database.rs"]
mod identify_database;

#[path = "cli_smoke/audit.rs"]
mod audit;

#[path = "cli_smoke/ingest.rs"]
mod ingest;

#[path = "cli_smoke/weave.rs"]
mod weave;

#[path = "cli_smoke/weave_unicode.rs"]
mod weave_unicode;

#[path = "cli_smoke/validate_weave.rs"]
mod validate_weave;

#[path = "cli_smoke/compress.rs"]
mod compress;

#[path = "cli_smoke/convert.rs"]
mod convert;

#[path = "cli_smoke/disc_id.rs"]
mod disc_id;

#[path = "cli_smoke/chd.rs"]
mod chd;

#[path = "cli_smoke/rvz_z3ds.rs"]
mod rvz_z3ds;

#[path = "cli_smoke/patch.rs"]
mod patch;

#[path = "cli_smoke/patch_cli_usability.rs"]
mod patch_cli_usability;

#[path = "cli_smoke/patch_convert.rs"]
mod patch_convert;

#[path = "cli_smoke/patch_disc.rs"]
mod patch_disc;

#[path = "cli_smoke/patch_compression_safety.rs"]
mod patch_compression_safety;

#[path = "cli_smoke/cheats.rs"]
mod cheats;

#[path = "cli_smoke/permissions.rs"]
mod permissions;

#[path = "cli_smoke/tools.rs"]
mod tools;

#[path = "cli_smoke/msu1.rs"]
mod msu1;
#[path = "cli_smoke/rename.rs"]
mod rename;

#[path = "cli_smoke/lpl.rs"]
mod lpl;

#[path = "cli_smoke/extract_batch_plan.rs"]
mod extract_batch_plan;

#[path = "cli_smoke/formats.rs"]
mod formats;

#[cfg(all(
    unix,
    any(
        all(target_os = "linux", target_arch = "x86_64"),
        all(
            target_os = "macos",
            any(target_arch = "x86_64", target_arch = "aarch64")
        )
    )
))]
#[path = "cli_smoke/emit_weave.rs"]
mod emit_weave;
#[cfg(all(
    unix,
    any(
        all(target_os = "linux", target_arch = "x86_64"),
        all(
            target_os = "macos",
            any(target_arch = "x86_64", target_arch = "aarch64")
        )
    )
))]
#[path = "cli_smoke/emulator.rs"]
mod emulator;
#[path = "cli_smoke/errors.rs"]
mod errors;
#[path = "cli_smoke/format_coverage.rs"]
mod format_coverage;

#[path = "cli_smoke/dry_run.rs"]
mod dry_run;

#[path = "cli_smoke/flag_consistency.rs"]
mod flag_consistency;

#[path = "cli_smoke/help_text.rs"]
mod help_text;

#[path = "cli_smoke/playlist.rs"]
mod playlist;

#[path = "cli_smoke/disc_sheet.rs"]
mod disc_sheet;

#[path = "cli_smoke/save.rs"]
mod save;

#[path = "cli_smoke/save_convert.rs"]
mod save_convert;

#[path = "cli_smoke/report_output.rs"]
mod report_output;

#[path = "cli_smoke/wbfs_split.rs"]
mod wbfs_split;

#[path = "cli_smoke/pbp.rs"]
mod pbp;

#[path = "cli_smoke/patch_robustness.rs"]
mod patch_robustness;

#[path = "cli_smoke/rom_header.rs"]
mod rom_header;
