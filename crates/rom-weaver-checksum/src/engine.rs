use std::{
    collections::{BTreeMap, BTreeSet},
    fmt::Write as _,
    fs::File,
    io::{self, Read, Seek, SeekFrom},
    path::Path,
};

use adler2::Adler32;
use blake3::Hasher as Blake3Hasher;
use crc16::{ARC, State as Crc16State};
use crc32c::{crc32c_append, crc32c_combine};
use crc32fast::Hasher as Crc32Hasher;
use rayon::prelude::*;
use rom_weaver_core::{
    CancellationToken, ChecksumRequest, OperationContext, Result, RomWeaverError, SharedThreadPool,
    ThreadCapability, ThreadExecution,
};
use tracing::trace;

#[path = "core.rs"]
mod core;
use self::core::*;
pub use self::core::{
    ALGORITHM_TABLE, BARE_FILENAME_ALGORITHMS, ChecksumAlgorithmInfo, ChecksumProgress,
    ChecksumValues, ChunkHashWorkers, ChunkHasher, ChunkRecycler, NativeChecksumEngine,
    RA_ALGORITHM, STANDARD_ALGORITHMS, STREAMING_CHECKSUM_QUEUE_CHUNKS, StreamingChecksum,
    StreamingChecksumTiming, checksum_file_values, checksum_hex_len, checksum_reader_execution,
    checksum_reader_values_with_progress, crc16_ccitt_bytes, crc32_bytes, md5_bytes, md5_file,
    md5_file_cancelable, parallel_hashing_pays_off, round_robin_groups,
    standard_algorithm_for_hex_len,
};

#[path = "planning.rs"]
mod planning;
use self::planning::*;

#[path = "execution.rs"]
mod execution;
pub use self::execution::adler32_checksum;
use self::execution::*;

#[path = "reporting.rs"]
mod reporting;
pub(crate) use self::reporting::hex_encode;
use self::reporting::*;
pub use self::reporting::{
    supported_algorithms, unsupported_checksum_algorithm, unsupported_checksum_algorithm_message,
};

#[cfg(test)]
#[path = "../tests/unit/engine.rs"]
mod tests;
