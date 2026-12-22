use std::{
    collections::BTreeMap,
    fs::{self, File},
    io::{BufRead, BufReader, Read, Seek, SeekFrom, Write},
    path::Path,
};

use tracing::{debug, trace};

use rayon::prelude::*;
use rom_weaver_core::{
    BlockCacheReader, DEFAULT_BLOCK_CACHE_MAX_BLOCKS, DEFAULT_BLOCK_CACHE_SIZE_BYTES,
    FormatDescriptor, IoOp, IoResultExt, OperationContext, OperationReport, PatchApplyRequest,
    PatchCapabilities, PatchCreateRequest, PatchHandler, PatchValidateRequest, Result,
    RomWeaverError, SharedThreadPool,
};

use crate::shared::labels::append_warning_labels;
use crate::shared::threading::{
    chunk_count_for_len, parallel_chunked_capability, parallel_per_record_capability,
    scan_create_chunks,
};

const PAT_LINE_MAX_BYTES: usize = 4 * 1024;
const PAT_WARNED_LINE_LIMIT: usize = 16;
const PAT_SCAN_BUFFER_SIZE: usize = 64 * 1024;
const CREATE_THREAD_SCAN_CHUNK_BYTES: usize = 4 * 1024 * 1024;

pub struct PatPatchHandler {
    descriptor: &'static FormatDescriptor,
}

impl PatPatchHandler {
    pub const fn new(descriptor: &'static FormatDescriptor) -> Self {
        Self { descriptor }
    }

    fn parse_report(&self, patch_path: &Path) -> Result<OperationReport> {
        crate::patch_parse_report_with(self.descriptor, || {
            let parsed = parse_pat_file(patch_path)?;
            Ok(build_pat_parse_label(self.descriptor.name, &parsed))
        })
    }

    fn apply_report(
        &self,
        request: &PatchApplyRequest,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        let patch_path = crate::require_single_patch_file(&request.patches, self.descriptor.name)?;
        debug!(
            format = self.descriptor.name,
            patch = %patch_path.display(),
            "pat patch apply start"
        );
        let parsed = parse_pat_file(patch_path)?;
        let grouped_records = group_pat_records_by_offset(&parsed.records);

        if let Some(parent) = request.output.parent() {
            fs::create_dir_all(parent).io_op(IoOp::CreateDir, parent)?;
        }
        let output_len = fs::metadata(&request.input)?.len();
        validate_pat_record_offsets(&grouped_records, output_len)?;
        let thread_capability = parallel_per_record_capability(grouped_records.len());
        let planned_execution = context.plan_threads(thread_capability.clone());
        let in_memory = crate::can_apply_sparse_in_memory(
            context,
            output_len,
            output_len,
            grouped_records.len(),
            crate::PAT_SPARSE_STREAMING,
        );
        trace!(
            format = self.descriptor.name,
            records = parsed.records.len(),
            grouped = grouped_records.len(),
            output_len,
            in_memory,
            parallel = planned_execution.used_parallelism,
            "pat parsed; apply path chosen"
        );

        let (execution, writes) = if in_memory {
            let output_len_usize = usize::try_from(output_len).map_err(|_| {
                RomWeaverError::Validation(format!(
                    "input `{}` is too large to process in memory",
                    request.input.display()
                ))
            })?;
            let mut output_bytes = vec![0u8; output_len_usize];
            let mut input = File::open(&request.input)?;
            input.read_exact(&mut output_bytes)?;
            let current_bytes: Vec<u8> = grouped_records
                .iter()
                .map(|g| output_bytes[g.offset as usize])
                .collect();
            let writes = grouped_records
                .iter()
                .enumerate()
                .map(|(index, group)| {
                    prepare_pat_offset_write(group, current_bytes[index], context)
                })
                .collect::<Result<Vec<_>>>()?;
            for write in &writes {
                output_bytes[write.offset as usize] = write.byte;
            }
            fs::write(&request.output, &output_bytes).io_op(IoOp::Create, &request.output)?;
            let mut execution = planned_execution;
            execution.force_serial();
            (execution, writes)
        } else {
            let mut output = crate::copy_input_to_output(&request.input, &request.output)?;
            let input_bytes =
                read_pat_group_input_bytes(&grouped_records, &request.input, context)?;
            let (execution, mut writes) = if planned_execution.used_parallelism {
                let (execution, pool) = context.build_pool(thread_capability)?;
                let writes = pool.install(|| {
                    grouped_records
                        .par_iter()
                        .enumerate()
                        .map(|(index, group)| {
                            prepare_pat_offset_write(group, input_bytes[index], context)
                        })
                        .collect::<Result<Vec<_>>>()
                })?;
                (execution, writes)
            } else {
                let writes = grouped_records
                    .iter()
                    .enumerate()
                    .map(|(index, group)| {
                        prepare_pat_offset_write(group, input_bytes[index], context)
                    })
                    .collect::<Result<Vec<_>>>()?;
                (planned_execution, writes)
            };
            writes.sort_by_key(|write| write.offset);
            for write in &writes {
                output.seek(SeekFrom::Start(write.offset))?;
                output.write_all(&[write.byte])?;
            }
            output.flush()?;
            (execution, writes)
        };

        let (forward_applied, reverse_applied, skipped) = summarize_pat_writes(&writes)?;

        let ignored_suffix = if parsed.ignored_lines > 0 {
            format!("; ignored {} non-record line(s)", parsed.ignored_lines)
        } else {
            String::new()
        };
        let skipped_suffix = if skipped > 0 {
            format!(
                "; warning={} skipped {skipped} record(s) from {} due to unexpected input byte",
                self.descriptor.name,
                patch_label(patch_path)
            )
        } else {
            String::new()
        };

        let label = format!(
            "applied {} patch with {} record(s): {} forward / {} reverse{ignored_suffix}{skipped_suffix}",
            self.descriptor.name,
            parsed.records.len(),
            forward_applied,
            reverse_applied
        );
        Ok(crate::patch_success_report(
            self.descriptor,
            "apply",
            append_warning_labels(label, &skipped_lines_warning(self.descriptor.name, &parsed)),
            Some(execution),
        ))
    }
}

impl PatchHandler for PatPatchHandler {
    fn descriptor(&self) -> &'static FormatDescriptor {
        self.descriptor
    }

    fn parse(&self, patch_path: &Path, _context: &OperationContext) -> Result<OperationReport> {
        self.parse_report(patch_path)
    }

    fn apply(
        &self,
        request: &PatchApplyRequest,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        self.apply_report(request, context)
    }

    fn validate(
        &self,
        request: &PatchValidateRequest,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        let patch_path = crate::require_single_patch_file(&request.patches, self.descriptor.name)?;
        let parsed = parse_pat_file(patch_path)?;
        let groups = group_pat_records_by_offset(&parsed.records);
        let input_len = fs::metadata(&request.input)?.len();
        validate_pat_record_offsets(&groups, input_len)?;
        let input_bytes = read_pat_group_input_bytes(&groups, &request.input, context)?;
        let writes = groups
            .iter()
            .zip(input_bytes)
            .map(|(group, byte)| prepare_pat_offset_write(group, byte, context))
            .collect::<Result<Vec<_>>>()?;
        let (forward, reverse, skipped) = summarize_pat_writes(&writes)?;
        let skipped_suffix = if skipped > 0 {
            format!(
                "; warning={} would skip {skipped} record(s) from {} due to unexpected input byte",
                self.descriptor.name,
                patch_label(patch_path)
            )
        } else {
            String::new()
        };

        let label = format!(
            "validated {} patch source with {} record(s): {forward} forward / {reverse} reverse{skipped_suffix}",
            self.descriptor.name,
            parsed.records.len()
        );
        Ok(crate::patch_success_report(
            self.descriptor,
            "validate",
            append_warning_labels(label, &skipped_lines_warning(self.descriptor.name, &parsed)),
            context.single_thread_execution(),
        ))
    }

    fn create(
        &self,
        request: &PatchCreateRequest,
        context: &OperationContext,
    ) -> Result<OperationReport> {
        let original_len = fs::metadata(&request.original)?.len();
        let modified_len = fs::metadata(&request.modified)?.len();
        debug!(
            format = self.descriptor.name,
            original_len, modified_len, "pat patch create start"
        );
        if original_len != modified_len {
            return Err(RomWeaverError::Validation(format!(
                "PAT create requires equal input lengths (original: {original_len}, modified: {modified_len})"
            )));
        }

        let (execution, pool) = context.build_pool(parallel_chunked_capability(
            original_len,
            CREATE_THREAD_SCAN_CHUNK_BYTES as u64,
        ))?;
        trace!(
            format = self.descriptor.name,
            parallel = execution.used_parallelism,
            threads = execution.effective_threads,
            "pat create thread plan"
        );
        let created = create_pat_patch(
            &request.original,
            &request.modified,
            &pool,
            execution.used_parallelism,
        )?;
        if created.records.is_empty() {
            // `apply` rejects a record-less PAT, so writing one would only produce an unusable file.
            return Err(RomWeaverError::Validation(
                "PAT cannot represent identical files: the two inputs have no differences".into(),
            ));
        }

        let mut output = crate::create_buffered_output(&request.output)?;
        for record in &created.records {
            writeln!(
                output,
                "{:08X}: {:02X} {:02X}",
                record.offset, record.source_byte, record.modified_byte
            )?;
        }
        output.flush()?;

        Ok(crate::shared::labels::patch_create_report(
            self.descriptor,
            created.records.len(),
            execution,
        ))
    }

    fn capabilities(&self) -> PatchCapabilities {
        crate::threaded_create_capabilities()
    }
}

#[derive(Clone, Copy, Debug)]
struct PatRecord {
    offset: u64,
    source_byte: u8,
    modified_byte: u8,
}

#[derive(Debug)]
pub(crate) struct ParsedPatPatch {
    records: Vec<PatRecord>,
    ignored_lines: usize,
    /// 1-based numbers of lines skipped because they look like damaged records or exceed
    /// [`PAT_LINE_MAX_BYTES`].
    skipped_lines: Vec<usize>,
}

#[derive(Debug)]
struct CreatedPatPatch {
    records: Vec<PatRecord>,
}

#[derive(Debug)]
struct PatOffsetGroup {
    offset: u64,
    records: Vec<PatRecord>,
}

#[derive(Clone, Copy, Debug)]
struct PreparedPatWrite {
    offset: u64,
    byte: u8,
    forward_applied: usize,
    reverse_applied: usize,
    skipped: usize,
}

/// Content sniff for extension-less probing: true when the file parses as a PAT patch, which
/// requires at least one record line.
pub(crate) fn has_pat_record_signature(path: &Path) -> bool {
    parse_pat_file(path).is_ok()
}

/// Names the patch in warnings by file name, so output stays identical across platforms' path separators.
fn patch_label(patch_path: &Path) -> String {
    patch_path.file_name().map_or_else(
        || patch_path.display().to_string(),
        |name| name.to_string_lossy().into_owned(),
    )
}

fn group_pat_records_by_offset(records: &[PatRecord]) -> Vec<PatOffsetGroup> {
    let mut grouped = BTreeMap::<u64, Vec<PatRecord>>::new();
    for record in records {
        grouped.entry(record.offset).or_default().push(*record);
    }
    grouped
        .into_iter()
        .map(|(offset, records)| PatOffsetGroup { offset, records })
        .collect()
}

fn validate_pat_record_offsets(groups: &[PatOffsetGroup], output_len: u64) -> Result<()> {
    for group in groups {
        if group.offset >= output_len {
            return Err(RomWeaverError::Validation(format!(
                "PAT record offset 0x{:08X} exceeded input length {}",
                group.offset, output_len
            )));
        }
    }
    Ok(())
}

fn prepare_pat_offset_write(
    group: &PatOffsetGroup,
    mut current: u8,
    context: &OperationContext,
) -> Result<PreparedPatWrite> {
    context.cancel().check()?;

    let mut forward_applied = 0usize;
    let mut reverse_applied = 0usize;
    let mut skipped = 0usize;

    for record in &group.records {
        if current == record.source_byte {
            current = record.modified_byte;
            forward_applied = forward_applied
                .checked_add(1)
                .ok_or_else(|| RomWeaverError::Validation("PAT apply count overflowed".into()))?;
        } else if current == record.modified_byte {
            current = record.source_byte;
            reverse_applied = reverse_applied
                .checked_add(1)
                .ok_or_else(|| RomWeaverError::Validation("PAT apply count overflowed".into()))?;
        } else {
            skipped = skipped
                .checked_add(1)
                .ok_or_else(|| RomWeaverError::Validation("PAT apply count overflowed".into()))?;
        }
    }

    Ok(PreparedPatWrite {
        offset: group.offset,
        byte: current,
        forward_applied,
        reverse_applied,
        skipped,
    })
}

fn summarize_pat_writes(writes: &[PreparedPatWrite]) -> Result<(usize, usize, usize)> {
    let mut forward = 0usize;
    let mut reverse = 0usize;
    let mut skipped = 0usize;
    for write in writes {
        forward = forward
            .checked_add(write.forward_applied)
            .ok_or_else(|| RomWeaverError::Validation("PAT apply count overflowed".into()))?;
        reverse = reverse
            .checked_add(write.reverse_applied)
            .ok_or_else(|| RomWeaverError::Validation("PAT apply count overflowed".into()))?;
        skipped = skipped
            .checked_add(write.skipped)
            .ok_or_else(|| RomWeaverError::Validation("PAT apply count overflowed".into()))?;
    }
    Ok((forward, reverse, skipped))
}

fn read_pat_group_input_bytes(
    groups: &[PatOffsetGroup],
    input_path: &Path,
    context: &OperationContext,
) -> Result<Vec<u8>> {
    let mut reader = BlockCacheReader::open(
        input_path,
        DEFAULT_BLOCK_CACHE_SIZE_BYTES,
        DEFAULT_BLOCK_CACHE_MAX_BLOCKS,
    )?;
    let mut bytes = Vec::with_capacity(groups.len());
    let mut byte = [0u8; 1];
    for group in groups {
        context.cancel().check()?;
        reader.read_exact_at(group.offset, &mut byte)?;
        bytes.push(byte[0]);
    }
    Ok(bytes)
}

fn parse_pat_file(path: &Path) -> Result<ParsedPatPatch> {
    let file = File::open(path)?;
    let reader = BufReader::new(file);
    parse_pat_reader(reader)
}

fn build_pat_parse_label(format_name: &str, parsed: &ParsedPatPatch) -> String {
    let label = if parsed.ignored_lines == 0 {
        format!(
            "parsed {format_name} patch with {} record(s)",
            parsed.records.len()
        )
    } else {
        format!(
            "parsed {format_name} patch with {} record(s); ignored {} non-record line(s)",
            parsed.records.len(),
            parsed.ignored_lines
        )
    };
    append_warning_labels(label, &skipped_lines_warning(format_name, parsed))
}

/// Warning naming the lines the parser skipped as damaged or over-long, or none when every
/// non-record line was plain text. Lists at most [`PAT_WARNED_LINE_LIMIT`] line numbers.
fn skipped_lines_warning(format_name: &str, parsed: &ParsedPatPatch) -> Vec<String> {
    if parsed.skipped_lines.is_empty() {
        return Vec::new();
    }
    let listed = parsed
        .skipped_lines
        .iter()
        .take(PAT_WARNED_LINE_LIMIT)
        .map(usize::to_string)
        .collect::<Vec<_>>()
        .join(", ");
    let more = parsed
        .skipped_lines
        .len()
        .saturating_sub(PAT_WARNED_LINE_LIMIT);
    let more_suffix = if more > 0 {
        format!(" and {more} more")
    } else {
        String::new()
    };
    vec![format!(
        "{format_name} skipped {} line(s) that are not valid records (line {listed}{more_suffix})",
        parsed.skipped_lines.len()
    )]
}

fn parse_pat_reader<R: BufRead>(mut reader: R) -> Result<ParsedPatPatch> {
    let mut records = Vec::new();
    let mut ignored_lines = 0usize;
    let mut skipped_lines = Vec::new();

    let mut line = String::new();
    let mut line_number = 0usize;
    loop {
        line.clear();
        let read = reader.read_line(&mut line)?;
        if read == 0 {
            break;
        }
        line_number = line_number.saturating_add(1);
        if line.len() > PAT_LINE_MAX_BYTES {
            trace!(line_number, "pat line exceeds the length cap; skipped");
            skipped_lines.push(line_number);
            continue;
        }

        let trimmed = line.trim();
        let content = trimmed.strip_prefix('\u{feff}').unwrap_or(trimmed);
        // Blank and `#` comment lines never parse as records, so they fall through to the
        // free-text path below and are counted as ignored there.
        let Some(record) = parse_pat_record(content) else {
            // Lines that are not records are skipped, as the reference does. Plain text (titles,
            // notes) is only counted, but a line that starts like a record yet does not parse may
            // be a damaged record, so its number is reported.
            if looks_like_pat_record(content) {
                trace!(
                    line_number,
                    "pat record-shaped line failed to parse; skipped"
                );
                skipped_lines.push(line_number);
                continue;
            }
            ignored_lines = ignored_lines
                .checked_add(1)
                .ok_or_else(|| RomWeaverError::Validation("PAT line count overflowed".into()))?;
            continue;
        };
        records.push(record);
    }

    if records.is_empty() {
        return Err(RomWeaverError::Validation(
            "PAT patch contains no records".into(),
        ));
    }

    Ok(ParsedPatPatch {
        records,
        ignored_lines,
        skipped_lines,
    })
}

/// Whether `line` is shaped like a record: it begins with an 8-digit hex offset, or it has an
/// offset-like first field followed by two 2-digit hex byte fields. The second form catches a
/// record whose offset is damaged (`0000001G: 11 BB`) while titles and `fc /b` headers stay
/// plain free text, even a title that ends in two hex-looking words.
fn looks_like_pat_record(line: &str) -> bool {
    let mut fields = line.split_whitespace();
    let Some(first) = fields.next() else {
        return false;
    };
    if first
        .get(..8)
        .is_some_and(|offset| offset.bytes().all(|byte| byte.is_ascii_hexdigit()))
    {
        return true;
    }
    let is_byte_field =
        |field: &str| field.len() == 2 && field.bytes().all(|b| b.is_ascii_hexdigit());
    matches!(
        (fields.next(), fields.next(), fields.next()),
        (Some(source), Some(modified), None)
            if is_offset_like(first) && is_byte_field(source) && is_byte_field(modified)
    )
}

/// An offset field with an optional trailing `:`, 7 or 8 characters long with at most one that
/// is not a hex digit, so a single damaged character still counts.
fn is_offset_like(field: &str) -> bool {
    let digits = field.strip_suffix(':').unwrap_or(field);
    (7..=8).contains(&digits.len())
        && digits
            .bytes()
            .filter(|byte| !byte.is_ascii_hexdigit())
            .count()
            <= 1
}

fn parse_pat_record(line: &str) -> Option<PatRecord> {
    let line = line.strip_prefix('\u{feff}').unwrap_or(line);
    let mut fields = line.split_whitespace();

    let offset_field = fields.next()?;
    let source_field = fields.next()?;
    let modified_field = fields.next()?;
    if fields.next().is_some() {
        return None;
    }
    if source_field.len() != 2 || modified_field.len() != 2 {
        return None;
    }

    let offset_hex = offset_field.get(..8)?;
    let offset = u64::from(u32::from_str_radix(offset_hex, 16).ok()?);
    let source_byte = u8::from_str_radix(source_field, 16).ok()?;
    let modified_byte = u8::from_str_radix(modified_field, 16).ok()?;

    Some(PatRecord {
        offset,
        source_byte,
        modified_byte,
    })
}

fn create_pat_patch_streaming(
    original_path: &Path,
    modified_path: &Path,
) -> Result<CreatedPatPatch> {
    let original_len = fs::metadata(original_path)?.len();
    let modified_len = fs::metadata(modified_path)?.len();
    if original_len != modified_len {
        return Err(RomWeaverError::Validation(format!(
            "PAT create requires equal input lengths (original: {original_len}, modified: {modified_len})"
        )));
    }

    let mut original = BufReader::new(File::open(original_path)?);
    let mut modified = BufReader::new(File::open(modified_path)?);
    let mut original_buffer = vec![0u8; PAT_SCAN_BUFFER_SIZE];
    let mut modified_buffer = vec![0u8; PAT_SCAN_BUFFER_SIZE];

    let mut records = Vec::new();
    let mut offset = 0u64;

    loop {
        let read = rom_weaver_core::read_full(&mut original, &mut original_buffer)?;
        let modified_read = rom_weaver_core::read_full(&mut modified, &mut modified_buffer)?;

        if read != modified_read {
            return Err(RomWeaverError::Validation(
                "PAT create detected mismatched read lengths while scanning inputs".into(),
            ));
        }
        if read == 0 {
            break;
        }

        for index in 0..read {
            let source_byte = original_buffer[index];
            let modified_byte = modified_buffer[index];
            if source_byte != modified_byte {
                ensure_pat_offset_supported(offset, u64::from(u32::MAX))?;

                records.push(PatRecord {
                    offset,
                    source_byte,
                    modified_byte,
                });
            }

            offset = offset
                .checked_add(1)
                .ok_or_else(|| RomWeaverError::Validation("PAT create offset overflowed".into()))?;
        }
    }

    Ok(CreatedPatPatch { records })
}

fn pat_create_chunk_count(input_len: u64) -> usize {
    chunk_count_for_len(input_len, CREATE_THREAD_SCAN_CHUNK_BYTES as u64)
}

fn create_pat_patch(
    original_path: &Path,
    modified_path: &Path,
    pool: &SharedThreadPool,
    use_parallel_scan: bool,
) -> Result<CreatedPatPatch> {
    if use_parallel_scan {
        create_pat_patch_parallel(original_path, modified_path, pool)
    } else {
        create_pat_patch_streaming(original_path, modified_path)
    }
}

/// Rejects a record offset above `max_offset`, the largest offset a PAT line can hold.
fn ensure_pat_offset_supported(offset: u64, max_offset: u64) -> Result<()> {
    if offset > max_offset {
        return Err(RomWeaverError::Validation(
            "PAT create supports offsets up to 0xFFFFFFFF".into(),
        ));
    }
    Ok(())
}

/// Rejects an input whose last byte offset (`len - 1`) is above `max_offset`.
fn ensure_pat_len_supported(len: u64, max_offset: u64) -> Result<()> {
    ensure_pat_offset_supported(len.saturating_sub(1), max_offset)
}

fn create_pat_patch_parallel(
    original_path: &Path,
    modified_path: &Path,
    pool: &SharedThreadPool,
) -> Result<CreatedPatPatch> {
    let original_len = fs::metadata(original_path)?.len();
    let modified_len = fs::metadata(modified_path)?.len();
    if original_len != modified_len {
        return Err(RomWeaverError::Validation(format!(
            "PAT create requires equal input lengths (original: {original_len}, modified: {modified_len})"
        )));
    }
    ensure_pat_len_supported(original_len, u64::from(u32::MAX))?;

    if original_len == 0 {
        return Ok(CreatedPatPatch {
            records: Vec::new(),
        });
    }

    let chunk_count = pat_create_chunk_count(original_len);
    let per_chunk_records = scan_create_chunks(chunk_count, pool, |chunk_index| {
        collect_pat_chunk_records_for_chunk(chunk_index, original_path, modified_path, original_len)
    })?;

    let mut records = Vec::new();
    for mut chunk_records in per_chunk_records {
        records.append(&mut chunk_records);
    }

    Ok(CreatedPatPatch { records })
}

fn collect_pat_chunk_records_for_chunk(
    chunk_index: usize,
    original_path: &Path,
    modified_path: &Path,
    input_len: u64,
) -> Result<Vec<PatRecord>> {
    let start = u64::try_from(chunk_index)
        .ok()
        .and_then(|index| index.checked_mul(CREATE_THREAD_SCAN_CHUNK_BYTES as u64))
        .ok_or_else(|| RomWeaverError::Validation("PAT create chunk offset overflowed".into()))?;
    if start >= input_len {
        return Ok(Vec::new());
    }
    let end = start
        .saturating_add(CREATE_THREAD_SCAN_CHUNK_BYTES as u64)
        .min(input_len);

    let (original_bytes, modified_bytes) =
        crate::read_original_modified_chunk(original_path, input_len, modified_path, start, end)?;
    collect_pat_chunk_records_from_bytes(start, &original_bytes, &modified_bytes)
}

fn collect_pat_chunk_records_from_bytes(
    start: u64,
    original_bytes: &[u8],
    modified_bytes: &[u8],
) -> Result<Vec<PatRecord>> {
    let mut records = Vec::new();
    for (index, (&source_byte, &modified_byte)) in
        original_bytes.iter().zip(modified_bytes.iter()).enumerate()
    {
        if source_byte != modified_byte {
            let offset = start
                .checked_add(index as u64)
                .ok_or_else(|| RomWeaverError::Validation("PAT create offset overflowed".into()))?;
            records.push(PatRecord {
                offset,
                source_byte,
                modified_byte,
            });
        }
    }
    Ok(records)
}

#[cfg(test)]
#[path = "../tests/unit/pat.rs"]
mod tests;
