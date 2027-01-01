pub mod codecs;

mod access;
mod cancel;
mod common_files;
mod concurrency;
mod context;
mod disc_sheet;
mod env;
mod error;
mod error_codes;
mod file_name;
mod formatting;
mod io;
mod media_topology;
mod n64;
mod natural_order;
mod originals;
mod output_replace;
mod parallel_heap;
mod patch_support;
pub mod pbp;
mod progress;
mod prompt;
mod registry;
mod report_details;
pub mod save;
mod selection;
mod suggest;
mod threads;

pub use access::{access_advice, effective_ids, in_container};
pub use cancel::{
    CancellationToken, changes_committed, clear_in_progress_outputs, complete_in_progress_output,
    discard_in_progress_output, mark_changes_committed, process_cancellation_token,
    register_in_progress_output, register_live_temp_dir, remove_in_progress_outputs,
    remove_live_temp_dirs, report_output_creation_progress, unregister_live_temp_dir,
    with_output_creation,
};
pub use common_files::{
    ArchiveEntryKindFilter, COMMON_CONTAINER_FILE_EXTENSIONS, CONTAINER_FILTER_FILE_EXTENSIONS,
    KindFilterNameMatch, PATCH_FILTER_FILE_EXTENSIONS, ROM_FILTER_FILE_EXTENSIONS,
    is_container_filter_passthrough_candidate_name, is_dcp_patch_name,
    is_patch_filter_candidate_name, is_rom_filter_candidate_name, is_stream_wrapped_payload_name,
    payload_name_needs_content_classification, select_kind_filter_matches,
    should_ignore_common_container_file,
};
pub use concurrency::{
    BatchPlan, BatchWave, ConcurrencyLimits, JobDemand, plan_batch, plan_waves,
    resolve_memory_ceiling, working_set_estimate,
};
pub use context::{
    OperationContext, PatchApplyDirection, PatchCheckScopes, PatchChecksumValidation,
    PatchEndpointSelection, PatchPolicy, XdeltaSecondaryMode,
};
pub use disc_sheet::{
    CUE_HIGH_DENSITY_MARKER, CUE_SINGLE_DENSITY_MARKER, DiscSheetKind, DiscSheetRefs,
    detect_disc_sheet, disc_sheet_reference_range, disc_sheet_token_range,
    enumerate_disc_sheet_file_names, enumerate_disc_sheet_refs, enumerate_gdi_file_offsets,
    gdi_field_range, is_cue_rem_marker, parse_disc_sheet_refs_from_text, push_renamed_reference,
    rename_disc_sheet_references, sibling_gdi_path, split_byte_order_mark,
};
pub use env::{app_version, env_u64, env_u64_opt};
pub use error::{
    ChdMediaScope, FormatOperationKind, IoOp, IoResultExt, Result, RomWeaverError,
    RomWeaverErrorKind, UnsupportedOp, ValidationCodeError, ValidationField, ValidationFieldValue,
    io_error_code,
};
pub use error_codes::{
    ERROR_CODE_ARCHIVE_READ_FAILED, ERROR_CODE_ARCHIVE_STORAGE_FAILED, ERROR_CODE_CIA_ENCRYPTED,
    ERROR_CODE_CIA_UNSUPPORTED_TITLE, ERROR_CODE_CONTAINER_NOT_3DS,
    ERROR_CODE_DISC_NOT_GAMECUBE_WII, ERROR_CODE_DISC_NOT_PS1,
    ERROR_CODE_EXTRACT_ALL_ENTRIES_IGNORED, ERROR_CODE_EXTRACT_AMBIGUOUS_ENTRIES,
    ERROR_CODE_EXTRACT_MAX_DEPTH_EXCEEDED, ERROR_CODE_EXTRACT_NO_MATCHING_ENTRIES,
    ERROR_CODE_INPUT_NOT_FOUND, ERROR_CODE_INVALID_ARGUMENTS, ERROR_CODE_IO_PERMISSION_DENIED,
    ERROR_CODE_IO_STORAGE_FULL, ERROR_CODE_NO_ROM_HEADER, ERROR_CODE_OPERATION_UNSUPPORTED,
    ERROR_CODE_OUTPUT_EXISTS, ERROR_CODE_PATCH_CHECKSUM_MISMATCH,
    ERROR_CODE_PATCH_FILE_CHECKSUM_INVALID, ERROR_CODE_PATCH_SIZE_MISMATCH,
    ERROR_CODE_RESOURCE_OUT_OF_MEMORY, ERROR_CODE_SELECTION_CANCELLED,
    ERROR_CODE_TRIM_UNSUPPORTED_DISC, ERROR_CODE_TRIM_UNSUPPORTED_INPUT, ERROR_CODE_WORKFLOW_CODES,
    VALIDATION_CODE_EXTRACT_NO_CONTAINER, VALIDATION_CODE_WBFS_SIZE_MISMATCH, WorkflowErrorCode,
    failure_exit_code, workflow_error_code,
};
pub use file_name::{FileNameRule, number_file_name, shorten_file_stem};
pub use formatting::format_human_bytes;
pub use io::{
    BlockCacheReader, ChunkPlanner, DEFAULT_BLOCK_CACHE_MAX_BLOCKS, DEFAULT_BLOCK_CACHE_SIZE_BYTES,
    DEFAULT_CHUNK_SIZE_BYTES, FileChunk, IoWatermark, OrderedChunkWriter, OrderedStreamingMessages,
    SharedBlockCacheReader, StagedOutput, TempPathAllocator, bounded_items_for_threads,
    check_output_available, copy_cancelable, copy_file_naming_paths,
    copy_file_retrying_interrupted, copy_retrying_interrupted, create_extract_output_file,
    create_private_dir_all, ensure_output_available, ensure_output_not_dangling, file_starts_with,
    files_equal, files_equal_cancelable, input_not_found, native_file_identity_matches,
    ordered_streaming_compress, overwrite_refusal, paths_refer_to_same_file, read_full, read_up_to,
    retry_interrupted,
};
pub use media_topology::{
    ComponentId, ComponentRole, DetectionConfidence, DetectionEvidence, MediaComponent, MediaKind,
    MediaTopology, PlatformCandidate,
};
pub use n64::{
    N64_BIG_ENDIAN_MAGIC, N64_BYTE_SWAPPED_MAGIC, N64_LITTLE_ENDIAN_MAGIC, N64ByteOrder,
};
pub use natural_order::{natural_cmp_by, natural_cmp_ignore_case};
pub use originals::{kept_originals_dirs, register_originals_dir, unregister_originals_dir};
pub use parallel_heap::{
    PARALLEL_HEAP_RESERVE_MAX_BYTES, parallel_heap_reserve, reserve_parallel_heap,
};
pub use patch_support::{
    checksum_validation_suffix, patch_checksum_mismatch, patch_size_mismatch,
    require_single_patch_file,
};
pub use progress::{
    ContainerByteProgress, NoopProgressSink, OperationFamily, OperationStatus, ProgressEvent,
    ProgressSink, RecordingProgressSink, emit_container_running_progress, emit_variant_plan,
    maybe_emit_container_byte_progress,
};
pub use prompt::{
    NoninteractivePrompter, ParsedSelectionInput, ParsedSelectionListInput, PromptCandidate,
    Selection, SelectionList, SelectionPrompter, parse_selection_input, parse_selection_list_input,
};
pub use registry::{
    ChecksumRequest, ContainerCapabilities, ContainerCreateRequest, ContainerExtractRequest,
    ContainerHandler, ContainerHandlerOperations, ContainerHandlerRegistration, ContainerListEntry,
    ContainerProbeRequest, CreateInputOverride, CreateInputSource, CreateSupport, FormatDescriptor,
    NestedArchiveEntry, NestedArchiveListing, NestedEntryAction, NestedEntryVisitor,
    OperationReport, PatchApplyRequest, PatchCapabilities, PatchCreateFormatOptions,
    PatchCreateRequest, PatchHandler, PatchValidateRequest, ProbeConfidence, SolidPatchMetadata,
    traced_container_handler, traced_patch_handler,
};
pub use report_details::{
    attach_emitted_file_paths, attach_extraction_details, build_emitted_file_detail,
    build_known_emitted_file_detail, emitted_path_key, insert_thread_execution_details,
    operation_report_details,
};
pub use save::{
    ConvertedSave, DEFAULT_SAVE_FILL, RAW_SAVE_FILE_EXTENSIONS, SAVE_ROM_HEADER_SIZE,
    SaveChangePreview, SaveConfidence, SaveConstraint, SaveContainerKind, SaveConversion,
    SaveConvertInput, SaveConvertOptions, SaveDetectionInput, SaveDocument, SaveEdit,
    SaveEditResult, SaveField, SaveFieldChange, SaveFieldKind, SaveFieldValue, SaveFormatCandidate,
    SaveGameCandidate, SaveGameDefinition, SaveGameFile, SaveGameIdentity, SaveGameRegistry,
    SaveGameVariant, SaveIntegrity, SaveIntegrityIssue, SaveIntegrityState, SaveLayout,
    SaveRecognition, SaveRecognitionConfidence, SaveRecognitionOutcome, SaveRecognitionReason,
    SaveSection, SaveSystem, SaveValue, SchemaSaveHandler, apply_save_edits,
    candidate_save_formats, convert_save, detect_save, parse_save, unwrap_save_container,
    unwrap_save_container_for, validate_save_edits,
};
pub use selection::{SelectionMatcher, literal_selection, normalize_archive_name};
pub use suggest::{closest_name, did_you_mean_suffix};
pub use threads::{
    SharedThreadPool, ThreadBudget, ThreadCapability, ThreadExecution, ThreadMode,
    decode_memory_budget_bytes, physical_memory_bytes, set_test_worker_limit, worker_builder,
};
#[cfg(target_arch = "wasm32")]
pub use threads::{WASM_MEMORY_BUDGET_BYTES, wasm_linear_memory_used_bytes};
