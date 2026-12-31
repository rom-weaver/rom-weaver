use super::*;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct ExtractCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'i',
            long = "input",
            value_name = "INPUT",
            help = "Archive or single-payload compressed format to unpack, or a .cue/.gdi disc sheet to rewrite"
        )
    )]
    pub input: PathBuf,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 's',
            long = "select",
            value_name = "GLOB",
            help = "Extract only these files, by exact name, folder, or glob (repeatable). For example: --select 'game.disc0?.bin'"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub select: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "filter",
            value_enum,
            value_delimiter = ',',
            help = "Extract only files that look like a ROM or a patch, judged by extension (repeatable, comma-separable)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub filter: Vec<FilterKind>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'o',
            long = "output",
            value_name = "DIR",
            help = "Directory to write the extracted files into"
        )
    )]
    pub output: PathBuf,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            help = "Write a CD-format CHD, PBP, or .cue/.gdi disc as one Redump-style `<name> (Track N).bin` per track, rather than one merged BIN. A split GDI stays a GDI"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub split_bin: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(long = "parent", value_name = "CHD", help = CHD_PARENT_READ_HELP)
    )]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript-types", ts(optional))]
    pub parent: Option<PathBuf>,
    #[cfg_attr(not(target_arch = "wasm32"), arg(long, help = NO_IGNORE_HELP))]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub no_ignore: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "no-nested-extract",
            help = "Stop after one layer; leave any archive found inside the input packed"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub no_nested_extract: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "force",
            help = "Overwrite files already in the output directory (without this, extraction stops instead)"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub force: bool,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            short = 'a',
            long = "checksum",
            visible_alias = "algo",
            value_name = "ALGO",
            value_delimiter = ',',
            ignore_case = true,
            value_parser = checksum_algorithm_parser(),
            help = "Also hash every file extracted from the input (repeatable, comma-separable). A .cue or .gdi sheet generated for a disc is not hashed"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub checksum: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "checksum-rom",
            value_name = "ALGO",
            value_delimiter = ',',
            ignore_case = true,
            conflicts_with = "checksum",
            value_parser = checksum_algorithm_parser(),
            help = "Like --checksum, but hash only the ROMs and skip sidecar files. Cannot be combined with --checksum"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub checksum_rom: Vec<String>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long,
            help = "Also report the format and platform of what was extracted, and fail if a lone payload matches no known platform"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub probe: bool,
    #[cfg_attr(not(target_arch = "wasm32"), command(flatten))]
    #[serde(flatten)]
    #[cfg_attr(feature = "typescript-types", ts(skip))]
    pub file_names: FileNameArgs,
    /// Clean output names in the browser too. The command line always does. The browser finds staged
    /// files by their stored names, so only a run whose files the user downloads asks for it.
    #[cfg_attr(not(target_arch = "wasm32"), arg(skip))]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub clean_names: bool,
    #[cfg_attr(not(target_arch = "wasm32"), command(flatten))]
    #[serde(flatten)]
    #[cfg_attr(feature = "typescript-types", ts(flatten))]
    pub threading: ThreadArgs,
}

filter_accessors!(ExtractCommand);

/// Compute a memory-/thread-aware concurrent extraction schedule from per-job source sizes, without
/// touching any files. The result (an `extract_batch_plan` in the report details) groups the jobs
/// into concurrent waves with a per-job thread allotment, so the host can run a batch of extractions
/// at a safe concurrency for the device. Pure planning - no I/O - so it runs the same on native and
/// in the browser: one Rust policy schedules both.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(not(target_arch = "wasm32"), derive(Args))]
#[cfg_attr(feature = "typescript-types", derive(TS))]
pub struct PlanExtractBatchCommand {
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "job-size",
            value_name = "BYTES",
            help = "Source size in bytes for one job; repeat once per job, in input order"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub job_sizes: Vec<u64>,
    #[cfg_attr(not(target_arch = "wasm32"), command(flatten))]
    #[serde(flatten)]
    #[cfg_attr(feature = "typescript-types", ts(flatten))]
    pub threading: ThreadArgs,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "max-concurrency",
            help = "Hard cap on jobs running at once [default: the thread budget]"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub max_concurrency: Option<usize>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "total-memory-bytes",
            help = "Total memory budget concurrent jobs may reserve (e.g. browser device memory) [default: the platform's physical memory]"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub total_memory_bytes: Option<u64>,
    #[cfg_attr(
        not(target_arch = "wasm32"),
        arg(
            long = "memory-ceiling-bytes",
            help = "Combined working-set ceiling to plan against, used verbatim (no fraction/clamp). The browser passes its own resolved, mobile-capped ceiling here; when set it overrides --total-memory-bytes"
        )
    )]
    #[serde(default)]
    #[cfg_attr(feature = "typescript-types", ts(optional, as = "Option<_>"))]
    pub memory_ceiling_bytes: Option<u64>,
}
