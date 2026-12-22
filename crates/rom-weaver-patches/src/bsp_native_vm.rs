use std::{
    collections::VecDeque,
    fs,
    fs::OpenOptions,
    io::{Read, Seek, SeekFrom, Write},
    path::Path,
    sync::Arc,
};

use rom_weaver_core::{
    CancellationToken, DEFAULT_BLOCK_CACHE_MAX_BLOCKS, DEFAULT_BLOCK_CACHE_SIZE_BYTES,
    RomWeaverError, SharedBlockCacheReader, SharedThreadPool, UnsupportedOp,
};
use sha1::{Digest, Sha1};
use tracing::debug;

type VmResult<T> = std::result::Result<T, String>;

const INTERACTIVE_MENU_UNSUPPORTED: &str =
    "interactive BSP menus are not supported; use a BSP patcher that supports menu choices";
const FILE_IO_CHUNK_BYTES: usize = 1_048_576;

/// Fixed component of the per-run instruction budget. BSP scripts are a
/// Turing-complete bytecode (jump/call opcodes can loop forever on malformed
/// input), so `execute` aborts once it has run more than the budget to turn an
/// attacker-supplied infinite loop into a validation error instead of a hang.
const BSP_STEP_BUDGET_FLOOR: u64 = 1 << 32;
/// Additional budget granted per input byte (patch + file) so legitimate scripts
/// that iterate over large ROMs still have ample headroom.
const BSP_STEP_BUDGET_PER_BYTE: u64 = 4096;
/// Upper bound on stack length for `resize_stack` and the incremental push
/// opcodes; a single `resizeStack` opcode carries an attacker-controlled u32 and
/// a `push`/`call` loop can grow the stack one entry per step, so both are
/// rejected past this ceiling before allocating.
const BSP_MAX_STACK_LEN: usize = 1 << 24;
/// Upper bound on `bsppatch` nesting depth. Each level pushes a fresh frame (a
/// 256-word variable file plus an owned copy of the selected patch region), so a
/// self-referential `bsppatch` would OOM long before the step budget trips.
const BSP_MAX_PATCH_DEPTH: usize = 256;
/// Upper bound on the per-frame print message buffer and on a single decoded string. The
/// print opcodes (0xA0-0xA5) append attacker-controlled text/chars/numbers every
/// iteration and only 0xA6/0xA7 clear it, so a `print; jump` loop within the step
/// budget could grow it unbounded and OOM. Excess characters are silently
/// discarded, as the BSP spec's "String handling" section requires.
const BSP_MAX_MESSAGE_BUFFER_LEN: usize = 1 << 20;
/// Steps between cancellation polls in `execute`: frequent enough to stop a runaway
/// script promptly, rare enough that the atomic load is invisible next to the opcode work.
const BSP_CANCEL_POLL_INTERVAL_STEPS: u64 = 1 << 12;
/// Bytes between cancellation polls while scanning one NUL-terminated string. A single opcode
/// can scan a patch-sized string, so a `print <addr>; jump 0` loop would otherwise only see
/// the step poll after thousands of full scans.
const BSP_STRING_CANCEL_POLL_BYTES: u32 = 1 << 16;
/// How many `print`/`printbuf` messages one run keeps for the apply report; later ones are
/// only counted so a print loop cannot grow the report without bound.
const BSP_MAX_REPORTED_MESSAGES: usize = 64;
/// Longest message kept for the apply report, in bytes (cut at a character boundary).
const BSP_MAX_REPORTED_MESSAGE_BYTES: usize = 4096;

#[derive(Clone, Copy)]
enum StepControl {
    Continue,
    Exit(u32),
    Cancelled,
}

enum VmOutcome {
    Success,
    Failure(u32),
    Cancelled,
}

/// Result of a successful BSP run: the output length and the `print`/`printbuf` messages the
/// script produced, in execution order.
#[derive(Debug)]
pub(crate) struct BspApplyOutcome {
    pub(crate) written: u64,
    pub(crate) messages: Vec<String>,
}

enum PatchSpace {
    Owned(Vec<u8>),
    Cached {
        len: usize,
        reader: Arc<SharedBlockCacheReader>,
    },
}

impl PatchSpace {
    fn len(&self) -> usize {
        match self {
            Self::Owned(bytes) => bytes.len(),
            Self::Cached { len, .. } => *len,
        }
    }

    fn read_byte(&self, position: usize) -> VmResult<u8> {
        let mut byte = [0u8; 1];
        self.read_exact_into(position, &mut byte)?;
        Ok(byte[0])
    }

    fn read_halfword(&self, position: usize) -> VmResult<u16> {
        let mut word = [0u8; 2];
        self.read_exact_into(position, &mut word)?;
        Ok(u16::from_le_bytes(word))
    }

    fn read_word(&self, position: usize) -> VmResult<u32> {
        let mut word = [0u8; 4];
        self.read_exact_into(position, &mut word)?;
        Ok(u32::from_le_bytes(word))
    }

    fn read_vec(&self, start: usize, len: usize) -> VmResult<Vec<u8>> {
        let mut bytes = vec![0u8; len];
        self.read_exact_into(start, &mut bytes)?;
        Ok(bytes)
    }

    fn read_exact_into(&self, start: usize, output: &mut [u8]) -> VmResult<()> {
        let end = start
            .checked_add(output.len())
            .ok_or_else(|| "attempted to read past the end of the patch space".to_string())?;
        if end > self.len() {
            return Err("attempted to read past the end of the patch space".to_string());
        }

        match self {
            Self::Owned(bytes) => {
                output.copy_from_slice(&bytes[start..end]);
                Ok(())
            }
            Self::Cached { reader, .. } => reader
                .read_exact_at(start as u64, output)
                .map_err(|error| format!("failed to read BSP patch data: {error}")),
        }
    }
}

struct Frame {
    instruction_pointer: u32,
    variables: [u32; 256],
    patch_space: PatchSpace,
    stack: VecDeque<u32>,
    waiting_var: Option<u8>,
    message_buffer: String,
    /// Set once an append was cut short by the buffer cap; further appends are discarded
    /// until the buffer is printed or cleared.
    message_overflowed: bool,
}

impl Frame {
    fn new(patch_space: PatchSpace) -> Self {
        Self {
            instruction_pointer: 0,
            variables: [0; 256],
            patch_space,
            stack: VecDeque::new(),
            waiting_var: None,
            message_buffer: String::new(),
            message_overflowed: false,
        }
    }

    /// Empties the message buffer, returning its contents and re-enabling appends.
    fn take_message_buffer(&mut self) -> String {
        self.message_overflowed = false;
        std::mem::take(&mut self.message_buffer)
    }
}

struct VmFileBuffer {
    file: std::fs::File,
    len: usize,
}

impl VmFileBuffer {
    fn open(path: &Path) -> VmResult<Self> {
        let file = OpenOptions::new()
            .read(true)
            .write(true)
            .open(path)
            .map_err(|error| format!("failed to open BSP file buffer: {error}"))?;
        let len = usize::try_from(
            file.metadata()
                .map_err(|error| format!("failed to read BSP file metadata: {error}"))?
                .len(),
        )
        .map_err(|_| "BSP file buffer length overflow".to_string())?;
        Ok(Self { file, len })
    }

    fn len(&self) -> usize {
        self.len
    }

    fn ensure_size(&mut self, size: u32) -> VmResult<()> {
        let size = usize::try_from(size).map_err(|_| "file buffer size overflow".to_string())?;
        let grown = self.len.max(size);
        if grown != self.len {
            self.file
                .set_len(grown as u64)
                .map_err(|error| format!("failed to grow BSP file buffer: {error}"))?;
            self.len = grown;
        }
        Ok(())
    }

    fn truncate(&mut self, size: u32) -> VmResult<()> {
        let size = usize::try_from(size).map_err(|_| "file buffer size overflow".to_string())?;
        self.file
            .set_len(size as u64)
            .map_err(|error| format!("failed to truncate BSP file buffer: {error}"))?;
        self.len = size;
        Ok(())
    }

    fn write_at(&mut self, position: usize, bytes: &[u8]) -> VmResult<()> {
        let end = position
            .checked_add(bytes.len())
            .ok_or_else(|| "file buffer size overflow".to_string())?;
        if end > self.len {
            return Err("attempted to write past the end of the file buffer".to_string());
        }
        self.file
            .seek(SeekFrom::Start(position as u64))
            .map_err(|error| format!("failed to seek BSP file buffer: {error}"))?;
        self.file
            .write_all(bytes)
            .map_err(|error| format!("failed to write BSP file buffer: {error}"))?;
        Ok(())
    }

    fn read_exact_at(&mut self, position: usize, output: &mut [u8]) -> VmResult<()> {
        let end = position
            .checked_add(output.len())
            .ok_or_else(|| "file buffer size overflow".to_string())?;
        if end > self.len {
            return Err("attempted to read past the end of the file buffer".to_string());
        }
        self.file
            .seek(SeekFrom::Start(position as u64))
            .map_err(|error| format!("failed to seek BSP file buffer: {error}"))?;
        self.file
            .read_exact(output)
            .map_err(|error| format!("failed to read BSP file buffer: {error}"))?;
        Ok(())
    }

    fn read_vec_at(&mut self, position: usize, len: usize) -> VmResult<Vec<u8>> {
        let mut output = vec![0u8; len];
        self.read_exact_at(position, output.as_mut_slice())?;
        Ok(output)
    }

    fn write_range(&mut self, position: usize, data: &[u8]) -> VmResult<()> {
        if data.is_empty() {
            return Ok(());
        }
        self.write_at(position, data)
    }

    fn xor_range(&mut self, position: usize, data: &[u8]) -> VmResult<()> {
        if data.is_empty() {
            return Ok(());
        }
        let end = position
            .checked_add(data.len())
            .ok_or_else(|| "attempted to read past the end of the file buffer".to_string())?;
        if end > self.len {
            return Err("attempted to read past the end of the file buffer".to_string());
        }
        let mut processed = 0usize;
        while processed < data.len() {
            let chunk_len = (data.len() - processed).min(FILE_IO_CHUNK_BYTES);
            let offset = position + processed;
            let mut chunk = self.read_vec_at(offset, chunk_len)?;
            for (dest, src) in chunk
                .iter_mut()
                .zip(&data[processed..processed + chunk_len])
            {
                *dest ^= *src;
            }
            self.write_at(offset, chunk.as_slice())?;
            processed += chunk_len;
        }
        Ok(())
    }

    fn sha1_digest(&mut self) -> VmResult<[u8; 20]> {
        self.file
            .seek(SeekFrom::Start(0))
            .map_err(|error| format!("failed to seek BSP file buffer: {error}"))?;
        let mut hasher = Sha1::new();
        let mut chunk = vec![0u8; FILE_IO_CHUNK_BYTES];
        loop {
            let read = rom_weaver_core::read_full(&mut self.file, chunk.as_mut_slice())
                .map_err(|error| format!("failed to read BSP file buffer: {error}"))?;
            if read == 0 {
                break;
            }
            hasher.update(&chunk[..read]);
        }
        let digest = hasher.finalize();
        let mut output = [0u8; 20];
        output.copy_from_slice(digest.as_slice());
        Ok(output)
    }
}

struct BspVm<'pool> {
    file_buffer: VmFileBuffer,
    current_file_pointer: u32,
    current_file_pointer_locked: bool,
    /// The frame currently executing. A frame always exists, so the empty-stack
    /// state is unrepresentable.
    current_frame: Frame,
    /// Frames suspended by a nested BSP patch (`bsppatch`), innermost last. Each
    /// carries the `waiting_var` that receives the child's exit code on return.
    suspended_frames: Vec<Frame>,
    dirty: bool,
    sha1: [u8; 20],
    cancel: CancellationToken,
    /// Messages printed so far, capped at `BSP_MAX_REPORTED_MESSAGES`.
    messages: Vec<String>,
    suppressed_messages: usize,
    _thread_pool: std::marker::PhantomData<&'pool SharedThreadPool>,
}

impl<'pool> BspVm<'pool> {
    #[cfg(test)]
    fn new(
        patch_bytes: &[u8],
        input_path: &Path,
        _thread_pool: Option<&'pool SharedThreadPool>,
    ) -> VmResult<Self> {
        Self::new_with_patch_space(PatchSpace::Owned(patch_bytes.to_vec()), input_path, None)
    }

    fn new_from_patch_path(
        patch_path: &Path,
        input_path: &Path,
        _thread_pool: Option<&'pool SharedThreadPool>,
    ) -> VmResult<Self> {
        let patch_len = usize::try_from(
            fs::metadata(patch_path)
                .map_err(|error| format!("failed to read BSP patch metadata: {error}"))?
                .len(),
        )
        .map_err(|_| "BSP patch length overflow".to_string())?;
        let reader = SharedBlockCacheReader::open(
            patch_path,
            DEFAULT_BLOCK_CACHE_SIZE_BYTES,
            DEFAULT_BLOCK_CACHE_MAX_BLOCKS,
        )
        .map_err(|error| format!("failed to open BSP patch block cache: {error}"))?;
        let patch_space = PatchSpace::Cached {
            len: patch_len,
            reader: Arc::new(reader),
        };
        Self::new_with_patch_space(patch_space, input_path, None)
    }

    fn new_with_patch_space(
        patch_space: PatchSpace,
        input_path: &Path,
        _thread_pool: Option<&'pool SharedThreadPool>,
    ) -> VmResult<Self> {
        Ok(Self {
            file_buffer: VmFileBuffer::open(input_path)?,
            current_file_pointer: 0,
            current_file_pointer_locked: false,
            current_frame: Frame::new(patch_space),
            suspended_frames: Vec::new(),
            dirty: true,
            sha1: [0; 20],
            cancel: CancellationToken::new(),
            messages: Vec::new(),
            suppressed_messages: 0,
            _thread_pool: std::marker::PhantomData,
        })
    }

    fn with_cancellation(mut self, cancel: CancellationToken) -> Self {
        self.cancel = cancel;
        self
    }

    fn execute(&mut self) -> VmResult<VmOutcome> {
        let budget = self.step_budget();
        let mut steps = 0u64;
        loop {
            steps += 1;
            if step_budget_exceeded(steps, budget) {
                return Err(format!(
                    "BSP script exceeded its instruction budget of {budget} steps (possible infinite loop)"
                ));
            }
            if steps.is_multiple_of(BSP_CANCEL_POLL_INTERVAL_STEPS) && self.cancel.is_cancelled() {
                debug!(steps, "BSP script cancelled");
                return Ok(VmOutcome::Cancelled);
            }
            let opcode = self.next_patch_byte()?;
            let args = self.opcode_parameters(opcode)?;
            let exit_code = match self.execute_opcode(opcode, &args)? {
                StepControl::Continue => continue,
                StepControl::Exit(exit_code) => exit_code,
                StepControl::Cancelled => {
                    debug!(steps, "BSP script cancelled while scanning a string");
                    return Ok(VmOutcome::Cancelled);
                }
            };

            // The top frame finished. Resume the parent that suspended it, if
            // any, delivering the child's exit code to the variable it awaited;
            // otherwise the root frame exited and the VM is done.
            let Some(mut parent) = self.suspended_frames.pop() else {
                if exit_code == 0 {
                    return Ok(VmOutcome::Success);
                }
                return Ok(VmOutcome::Failure(exit_code));
            };
            let waiting_var = parent
                .waiting_var
                .take()
                .ok_or_else(|| "BSP runtime returned an invalid completion state".to_string())?;
            parent.variables[waiting_var as usize] = exit_code;
            self.current_frame = parent;
        }
    }

    fn step_budget(&self) -> u64 {
        let patch_len = self.patch_len() as u64;
        let file_len = self.file_buffer.len() as u64;
        BSP_STEP_BUDGET_FLOOR.saturating_add(
            patch_len
                .saturating_add(file_len)
                .saturating_mul(BSP_STEP_BUDGET_PER_BYTE),
        )
    }

    fn top_frame(&self) -> &Frame {
        &self.current_frame
    }

    fn top_frame_mut(&mut self) -> &mut Frame {
        &mut self.current_frame
    }

    fn patch_len(&self) -> usize {
        self.top_frame().patch_space.len()
    }

    fn get_patch_byte(&self, pos: u32) -> VmResult<u8> {
        let pos = pos as usize;
        self.top_frame().patch_space.read_byte(pos)
    }

    fn get_patch_halfword(&self, pos: u32) -> VmResult<u16> {
        let pos = pos as usize;
        self.top_frame().patch_space.read_halfword(pos)
    }

    fn get_patch_word(&self, pos: u32) -> VmResult<u32> {
        let pos = pos as usize;
        self.top_frame().patch_space.read_word(pos)
    }

    fn next_patch_byte(&mut self) -> VmResult<u8> {
        let frame = self.top_frame_mut();
        let ip = frame.instruction_pointer as usize;
        let value = frame.patch_space.read_byte(ip)?;
        frame.instruction_pointer = frame.instruction_pointer.wrapping_add(1);
        Ok(value)
    }

    fn next_patch_halfword(&mut self) -> VmResult<u16> {
        let frame = self.top_frame_mut();
        let ip = frame.instruction_pointer as usize;
        let value = frame.patch_space.read_halfword(ip)?;
        frame.instruction_pointer = frame.instruction_pointer.wrapping_add(2);
        Ok(value)
    }

    fn next_patch_word(&mut self) -> VmResult<u32> {
        let frame = self.top_frame_mut();
        let ip = frame.instruction_pointer as usize;
        let value = frame.patch_space.read_word(ip)?;
        frame.instruction_pointer = frame.instruction_pointer.wrapping_add(4);
        Ok(value)
    }

    fn set_variable(&mut self, variable: u8, value: u32) {
        self.top_frame_mut().variables[variable as usize] = value;
    }

    fn get_variable(&self, variable: u8) -> u32 {
        self.top_frame().variables[variable as usize]
    }

    fn next_patch_variable(&mut self) -> VmResult<u32> {
        let variable = self.next_patch_byte()?;
        Ok(self.get_variable(variable))
    }

    fn push_to_stack(&mut self, value: u32) -> VmResult<()> {
        let stack = &mut self.top_frame_mut().stack;
        if stack.len() >= BSP_MAX_STACK_LEN {
            return Err(format!(
                "BSP stack exceeded the maximum of {BSP_MAX_STACK_LEN} entries (possible runaway push loop)"
            ));
        }
        stack.push_front(value);
        Ok(())
    }

    fn pop_from_stack(&mut self) -> VmResult<u32> {
        self.top_frame_mut()
            .stack
            .pop_front()
            .ok_or_else(|| "popped empty stack".to_string())
    }

    fn calculate_real_stack_position(&self, position: u32) -> VmResult<usize> {
        let len = self.top_frame().stack.len() as i64;
        let mut pos = position as i64;
        if position >= 0x8000_0000 {
            pos = len + (position as i64 - 0x1_0000_0000i64);
        }
        if pos < 0 || pos >= len {
            return Err("invalid stack position".to_string());
        }
        Ok(pos as usize)
    }

    fn resize_stack(&mut self, size: u32) -> VmResult<()> {
        let target = usize::try_from(size).map_err(|_| "stack size overflow".to_string())?;
        if target > BSP_MAX_STACK_LEN {
            return Err(format!(
                "BSP resizeStack requested {target} entries, exceeding the maximum of {BSP_MAX_STACK_LEN}"
            ));
        }
        let frame = self.top_frame_mut();
        let current = frame.stack.len();
        frame.stack.drain(..current.saturating_sub(target));
        let additional = target.saturating_sub(current);
        frame.stack.try_reserve(additional).map_err(|error| {
            format!("BSP resizeStack could not allocate {additional} stack entries: {error}")
        })?;
        for _ in 0..additional {
            frame.stack.push_front(0);
        }
        Ok(())
    }

    fn ensure_file_size(&mut self, size: u32) -> VmResult<()> {
        self.file_buffer.ensure_size(size)
    }

    fn set_file_byte(&mut self, position: u32, value: u8) -> VmResult<()> {
        let new_size = position
            .checked_add(1)
            .ok_or_else(|| "file buffer size overflow".to_string())?;
        self.ensure_file_size(new_size)?;
        self.file_buffer.write_at(position as usize, &[value])
    }

    fn set_file_halfword(&mut self, position: u32, value: u16) -> VmResult<()> {
        let new_size = position
            .checked_add(2)
            .ok_or_else(|| "file buffer size overflow".to_string())?;
        self.ensure_file_size(new_size)?;
        self.file_buffer
            .write_at(position as usize, &value.to_le_bytes())
    }

    fn set_file_word(&mut self, position: u32, value: u32) -> VmResult<()> {
        let new_size = position
            .checked_add(4)
            .ok_or_else(|| "file buffer size overflow".to_string())?;
        self.ensure_file_size(new_size)?;
        self.file_buffer
            .write_at(position as usize, &value.to_le_bytes())
    }

    /// Writes `pattern` repeated `count` times at `position`, growing the file
    /// once and emitting in capped heap chunks instead of one ensure+seek+write
    /// syscall pair per element. Output bytes are identical to the element-wise
    /// loop. Returns the address just past the written run.
    fn fill_file_pattern(&mut self, position: u32, pattern: &[u8], count: u32) -> VmResult<u32> {
        let unit = pattern.len();
        if unit == 0 || count == 0 {
            return Ok(position);
        }
        let total = (unit as u64) * (count as u64);
        let end = (position as u64)
            .checked_add(total)
            .filter(|end| *end <= u32::MAX as u64)
            .ok_or_else(|| "file position overflow".to_string())?;
        self.ensure_file_size(end as u32)?;

        let units_per_chunk = pattern_units_per_chunk(unit);
        let mut buffer = Vec::with_capacity(units_per_chunk * unit);
        for _ in 0..units_per_chunk {
            buffer.extend_from_slice(pattern);
        }

        let mut remaining = count as u64;
        let mut address = position as usize;
        while remaining > 0 {
            let this_units = remaining.min(units_per_chunk as u64) as usize;
            let bytes = this_units * unit;
            self.file_buffer.write_at(address, &buffer[..bytes])?;
            address += bytes;
            remaining -= this_units as u64;
        }
        Ok(end as u32)
    }

    /// Appends to the message buffer, keeping only the whole characters that fit under the cap.
    /// Once something is discarded the rest is too, until the buffer is printed or cleared.
    fn push_message(&mut self, text: &str) {
        let frame = self.top_frame_mut();
        if frame.message_overflowed {
            return;
        }
        let room = BSP_MAX_MESSAGE_BUFFER_LEN - frame.message_buffer.len();
        let kept = if text.len() <= room {
            text
        } else {
            frame.message_overflowed = true;
            &text[..text.floor_char_boundary(room)]
        };
        frame.message_buffer.push_str(kept);
    }

    /// Records a printed message for the apply report without its terminal controls, dropping
    /// one with no visible text. Each kept message is numbered so a script printing the same text
    /// twice still reports two distinct warnings: the CLI's shared warning list drops equal strings.
    fn report_message(&mut self, message: &str) {
        let has_visible_text = message.chars().any(|c| !c.is_control());
        if !has_visible_text {
            return;
        }
        if self.messages.len() >= BSP_MAX_REPORTED_MESSAGES {
            self.suppressed_messages += 1;
            return;
        }
        let visible = strip_control_chars(message);
        let kept = &visible[..visible.floor_char_boundary(BSP_MAX_REPORTED_MESSAGE_BYTES)];
        debug!(bytes = message.len(), "BSP script printed a message");
        let number = self.messages.len() + 1;
        self.messages.push(format!("BSP message {number}: {kept}"));
    }

    /// Takes the printed messages, with a final note when some were not kept.
    fn take_messages(&mut self) -> Vec<String> {
        let mut messages = std::mem::take(&mut self.messages);
        if self.suppressed_messages > 0 {
            messages.push(format!(
                "{} further BSP message(s) not shown",
                self.suppressed_messages
            ));
            self.suppressed_messages = 0;
        }
        messages
    }

    fn get_file_byte(&mut self, position: u32) -> VmResult<u8> {
        let position = position as usize;
        if position >= self.file_buffer.len() {
            return Err("attempted to read past the end of the file buffer".to_string());
        }
        let mut output = [0u8; 1];
        self.file_buffer.read_exact_at(position, &mut output)?;
        Ok(output[0])
    }

    fn get_file_halfword(&mut self, position: u32) -> VmResult<u16> {
        // The addition MUST stay in u32: usize is 32 bits on wasm32, so adding
        // to the cast position wraps past the bound check below.
        let end = position
            .checked_add(2)
            .ok_or_else(|| "attempted to read past the end of the file buffer".to_string())?;
        if end as usize > self.file_buffer.len() {
            return Err("attempted to read past the end of the file buffer".to_string());
        }
        let position = position as usize;
        let mut output = [0u8; 2];
        self.file_buffer.read_exact_at(position, &mut output)?;
        Ok(u16::from_le_bytes(output))
    }

    fn get_file_word(&mut self, position: u32) -> VmResult<u32> {
        // The addition MUST stay in u32: usize is 32 bits on wasm32, so adding
        // to the cast position wraps past the bound check below.
        let end = position
            .checked_add(4)
            .ok_or_else(|| "attempted to read past the end of the file buffer".to_string())?;
        if end as usize > self.file_buffer.len() {
            return Err("attempted to read past the end of the file buffer".to_string());
        }
        let position = position as usize;
        let mut output = [0u8; 4];
        self.file_buffer.read_exact_at(position, &mut output)?;
        Ok(u32::from_le_bytes(output))
    }

    fn update_current_file_pointer(&mut self, value: u32) {
        if self.current_file_pointer_locked {
            return;
        }
        self.current_file_pointer = value;
    }

    fn read_byte(&mut self, increment: bool) -> VmResult<u8> {
        let result = self.get_file_byte(self.current_file_pointer)?;
        if increment {
            self.update_current_file_pointer(self.current_file_pointer.wrapping_add(1));
        }
        Ok(result)
    }

    fn read_halfword(&mut self, increment: bool) -> VmResult<u16> {
        let result = self.get_file_halfword(self.current_file_pointer)?;
        if increment {
            self.update_current_file_pointer(self.current_file_pointer.wrapping_add(2));
        }
        Ok(result)
    }

    fn read_word(&mut self, increment: bool) -> VmResult<u32> {
        let result = self.get_file_word(self.current_file_pointer)?;
        if increment {
            self.update_current_file_pointer(self.current_file_pointer.wrapping_add(4));
        }
        Ok(result)
    }

    fn write_byte(&mut self, value: u32) -> VmResult<()> {
        if self.current_file_pointer > 0xFFFF_FFFE {
            return Err("current file pointer overflow".to_string());
        }
        self.set_file_byte(self.current_file_pointer, (value & 0xFF) as u8)?;
        self.dirty = true;
        self.update_current_file_pointer(self.current_file_pointer + 1);
        Ok(())
    }

    fn write_halfword(&mut self, value: u32) -> VmResult<()> {
        if self.current_file_pointer > 0xFFFF_FFFD {
            return Err("current file pointer overflow".to_string());
        }
        self.set_file_halfword(self.current_file_pointer, (value & 0xFFFF) as u16)?;
        self.dirty = true;
        self.update_current_file_pointer(self.current_file_pointer + 2);
        Ok(())
    }

    fn write_word(&mut self, value: u32) -> VmResult<()> {
        if self.current_file_pointer > 0xFFFF_FFFB {
            return Err("current file pointer overflow".to_string());
        }
        self.set_file_word(self.current_file_pointer, value)?;
        self.dirty = true;
        self.update_current_file_pointer(self.current_file_pointer + 4);
        Ok(())
    }

    fn truncate(&mut self, value: u32) -> VmResult<()> {
        self.file_buffer.truncate(value)?;
        self.dirty = true;
        Ok(())
    }

    /// Decodes the NUL-terminated UTF-8 string at `address`, validating all of it but keeping
    /// only the whole characters that fit under `BSP_MAX_MESSAGE_BUFFER_LEN`. Polls the
    /// cancellation token while scanning and returns `None` once it is set.
    fn utf8_decode(&self, mut address: u32) -> VmResult<Option<String>> {
        let mut decoded = String::new();
        let mut scanned = 0u32;
        let mut truncated = false;
        let mut pending = [0u8; 4];
        let mut pending_len = 0usize;
        let mut sequence_len = 0usize;
        loop {
            let next = self.get_patch_byte(address)?;
            address = address.wrapping_add(1);
            scanned = scanned.wrapping_add(1);
            if scanned.is_multiple_of(BSP_STRING_CANCEL_POLL_BYTES) && self.cancel.is_cancelled() {
                return Ok(None);
            }
            if next == 0 {
                break;
            }
            if pending_len == 0 {
                sequence_len = utf8_sequence_len(next)?;
            }
            pending[pending_len] = next;
            pending_len += 1;
            if pending_len < sequence_len {
                continue;
            }
            let character = std::str::from_utf8(&pending[..pending_len])
                .map_err(|_| "invalid UTF-8 string".to_string())?;
            pending_len = 0;
            if !truncated && decoded.len() + character.len() <= BSP_MAX_MESSAGE_BUFFER_LEN {
                decoded.push_str(character);
            } else {
                truncated = true;
            }
        }
        if pending_len != 0 {
            return Err("invalid UTF-8 string".to_string());
        }
        Ok(Some(decoded))
    }

    /// `print`: records the string at `address` for the apply report.
    fn print_string(&mut self, address: u32) -> VmResult<StepControl> {
        let Some(text) = self.utf8_decode(address)? else {
            return Ok(StepControl::Cancelled);
        };
        self.report_message(&text);
        Ok(StepControl::Continue)
    }

    /// `bufstring`: appends the string at `address` to the message buffer.
    fn buffer_string(&mut self, address: u32) -> VmResult<StepControl> {
        let Some(text) = self.utf8_decode(address)? else {
            return Ok(StepControl::Cancelled);
        };
        self.push_message(&text);
        Ok(StepControl::Continue)
    }

    /// Validates every menu option string; `false` when cancelled part-way.
    fn validate_menu_options(&self, option_addresses: &[u32]) -> VmResult<bool> {
        for &option_address in option_addresses {
            if self.utf8_decode(option_address)?.is_none() {
                return Ok(false);
            }
        }
        Ok(true)
    }

    fn update_hashes(&mut self) -> VmResult<()> {
        if !self.dirty {
            return Ok(());
        }
        self.sha1 = self.file_buffer.sha1_digest()?;
        self.dirty = false;
        Ok(())
    }

    fn write_data(&mut self, position: u32, address: u32, len: u32) -> VmResult<()> {
        if len == 0 {
            self.dirty = true;
            return Ok(());
        }

        let end_address = address
            .checked_add(len)
            .ok_or_else(|| "attempted to read past the end of the patch space".to_string())?;
        if end_address as usize > self.patch_len() {
            return Err("attempted to read past the end of the patch space".to_string());
        }

        let end_position = position
            .checked_add(len)
            .ok_or_else(|| "file buffer size overflow".to_string())?;
        self.ensure_file_size(end_position)?;

        let start = position as usize;
        let patch_start = address as usize;

        let source = self
            .top_frame()
            .patch_space
            .read_vec(patch_start, len as usize)?;
        self.file_buffer.write_range(start, source.as_slice())?;

        self.dirty = true;
        Ok(())
    }

    fn xor_data(&mut self, position: u32, address: u32, len: u32) -> VmResult<()> {
        if len == 0 {
            self.dirty = true;
            return Ok(());
        }

        let end_address = address
            .checked_add(len)
            .ok_or_else(|| "attempted to read past the end of the patch space".to_string())?;
        if end_address as usize > self.patch_len() {
            return Err("attempted to read past the end of the patch space".to_string());
        }

        let end_position = position
            .checked_add(len)
            .ok_or_else(|| "attempted to read past the end of the file buffer".to_string())?;
        if end_position as usize > self.file_buffer.len() {
            return Err("attempted to read past the end of the file buffer".to_string());
        }

        let start = position as usize;
        let patch_start = address as usize;

        let source = self
            .top_frame()
            .patch_space
            .read_vec(patch_start, len as usize)?;
        self.file_buffer.xor_range(start, source.as_slice())?;

        self.dirty = true;
        Ok(())
    }

    fn opcode_parameters(&mut self, opcode: u8) -> VmResult<Vec<u32>> {
        let args = match opcode {
            0x00 | 0x01 | 0x80 | 0x81 | 0x82 | 0x92 | 0x93 | 0xA6 | 0xA7 => vec![],
            0x02 | 0x04 | 0x06 | 0x08 | 0x1C | 0x1E | 0x60 | 0x62 | 0x64 | 0x66 | 0x68 | 0x8E
            | 0xA0 | 0xA2 | 0xA4 | 0xA8 => vec![self.next_patch_word()?],
            0x03 | 0x05 | 0x07 | 0x09 | 0x19 | 0x1B | 0x1D | 0x1F | 0x61 | 0x63 | 0x65 | 0x67
            | 0x69 | 0x83 | 0x8F | 0x90 | 0x91 | 0xA1 | 0xA3 | 0xA5 | 0xA9 => {
                vec![self.next_patch_variable()?]
            }
            0x10 | 0x12 | 0x14 | 0x16 | 0x6A | 0x84 | 0x86 | 0x8C => {
                vec![self.next_patch_byte()? as u32, self.next_patch_word()?]
            }
            0x11 | 0x13 | 0x15 | 0x17 | 0x6B | 0x85 | 0x87 | 0x8D | 0xAF => {
                vec![self.next_patch_byte()? as u32, self.next_patch_variable()?]
            }
            0x0A | 0x0B | 0x0C | 0x0D | 0x0E | 0x0F | 0x18 | 0x9B | 0x9F | 0xAA | 0xAC | 0xAD
            | 0xAE => vec![self.next_patch_byte()? as u32],
            0x1A => vec![self.next_patch_halfword()? as u32],
            0x20 | 0x24 | 0x28 | 0x2C | 0x30 | 0x34 | 0x38 | 0x3C | 0x94 => {
                vec![
                    self.next_patch_byte()? as u32,
                    self.next_patch_word()?,
                    self.next_patch_word()?,
                ]
            }
            0x21 | 0x25 | 0x29 | 0x2D | 0x31 | 0x35 | 0x39 | 0x3D | 0x95 => {
                vec![
                    self.next_patch_byte()? as u32,
                    self.next_patch_word()?,
                    self.next_patch_variable()?,
                ]
            }
            0x22 | 0x26 | 0x2A | 0x2E | 0x32 | 0x36 | 0x3A | 0x3E | 0x96 => {
                vec![
                    self.next_patch_byte()? as u32,
                    self.next_patch_variable()?,
                    self.next_patch_word()?,
                ]
            }
            0x23 | 0x27 | 0x2B | 0x2F | 0x33 | 0x37 | 0x3B | 0x3F | 0x97 => {
                vec![
                    self.next_patch_byte()? as u32,
                    self.next_patch_variable()?,
                    self.next_patch_variable()?,
                ]
            }
            0x40 | 0x44 | 0x48 | 0x4C | 0x50 | 0x54 => {
                vec![
                    self.next_patch_variable()?,
                    self.next_patch_word()?,
                    self.next_patch_word()?,
                ]
            }
            0x41 | 0x45 | 0x49 | 0x4D | 0x51 | 0x55 => {
                vec![
                    self.next_patch_variable()?,
                    self.next_patch_word()?,
                    self.next_patch_variable()?,
                ]
            }
            0x42 | 0x46 | 0x4A | 0x4E | 0x52 | 0x56 => {
                vec![
                    self.next_patch_variable()?,
                    self.next_patch_variable()?,
                    self.next_patch_word()?,
                ]
            }
            0x43 | 0x47 | 0x4B | 0x4F | 0x53 | 0x57 => {
                vec![
                    self.next_patch_variable()?,
                    self.next_patch_variable()?,
                    self.next_patch_variable()?,
                ]
            }
            0x58 | 0x5A | 0x5C | 0x5E | 0x6E | 0x7A | 0x7E | 0x8A => {
                vec![self.next_patch_variable()?, self.next_patch_word()?]
            }
            0x59 | 0x5B | 0x5D | 0x5F | 0x6F | 0x73 | 0x77 | 0x7B | 0x7F | 0x8B => {
                vec![self.next_patch_variable()?, self.next_patch_variable()?]
            }
            0x6C | 0x78 | 0x7C | 0x88 => {
                vec![self.next_patch_word()?, self.next_patch_word()?]
            }
            0x6D | 0x71 | 0x75 | 0x79 | 0x7D | 0x89 => {
                vec![self.next_patch_word()?, self.next_patch_variable()?]
            }
            0x70 => vec![self.next_patch_word()?, self.next_patch_byte()? as u32],
            0x72 => vec![self.next_patch_variable()?, self.next_patch_byte()? as u32],
            0x74 => vec![self.next_patch_word()?, self.next_patch_halfword()? as u32],
            0x76 => vec![
                self.next_patch_variable()?,
                self.next_patch_halfword()? as u32,
            ],
            0x98 | 0x99 | 0x9A | 0x9C | 0x9D | 0x9E | 0xAB => {
                vec![
                    self.next_patch_byte()? as u32,
                    self.next_patch_byte()? as u32,
                ]
            }
            0xB0 | 0xB4 | 0xB8 | 0xBC => {
                vec![
                    self.next_patch_byte()? as u32,
                    self.next_patch_byte()? as u32,
                    self.next_patch_word()?,
                    self.next_patch_word()?,
                ]
            }
            0xB1 | 0xB5 | 0xB9 | 0xBD => {
                vec![
                    self.next_patch_byte()? as u32,
                    self.next_patch_byte()? as u32,
                    self.next_patch_word()?,
                    self.next_patch_variable()?,
                ]
            }
            0xB2 | 0xB6 | 0xBA | 0xBE => {
                vec![
                    self.next_patch_byte()? as u32,
                    self.next_patch_byte()? as u32,
                    self.next_patch_variable()?,
                    self.next_patch_word()?,
                ]
            }
            0xB3 | 0xB7 | 0xBB | 0xBF => {
                vec![
                    self.next_patch_byte()? as u32,
                    self.next_patch_byte()? as u32,
                    self.next_patch_variable()?,
                    self.next_patch_variable()?,
                ]
            }
            _ => return Err("undefined opcode".to_string()),
        };
        Ok(args)
    }

    fn execute_opcode(&mut self, opcode: u8, args: &[u32]) -> VmResult<StepControl> {
        match opcode {
            0x00 => Ok(StepControl::Continue),
            0x01 => self.return_opcode(),
            0x02 | 0x03 => self.jump_opcode(args[0]),
            0x04 | 0x05 => self.call_opcode(args[0]),
            0x06 | 0x07 => Ok(StepControl::Exit(args[0])),
            0x08 | 0x09 => {
                self.push_to_stack(args[0])?;
                Ok(StepControl::Continue)
            }
            0x0A => {
                let value = self.pop_from_stack()?;
                self.set_variable(args[0] as u8, value);
                Ok(StepControl::Continue)
            }
            0x0B => {
                self.set_variable(args[0] as u8, self.file_buffer.len() as u32);
                Ok(StepControl::Continue)
            }
            0x0C => {
                let value = self.read_byte(true)? as u32;
                self.set_variable(args[0] as u8, value);
                Ok(StepControl::Continue)
            }
            0x0D => {
                let value = self.read_halfword(true)? as u32;
                self.set_variable(args[0] as u8, value);
                Ok(StepControl::Continue)
            }
            0x0E => {
                let value = self.read_word(true)?;
                self.set_variable(args[0] as u8, value);
                Ok(StepControl::Continue)
            }
            0x0F => {
                self.set_variable(args[0] as u8, self.current_file_pointer);
                Ok(StepControl::Continue)
            }
            0x10 | 0x11 => {
                self.set_variable(args[0] as u8, self.get_patch_byte(args[1])? as u32);
                Ok(StepControl::Continue)
            }
            0x12 | 0x13 => {
                self.set_variable(args[0] as u8, self.get_patch_halfword(args[1])? as u32);
                Ok(StepControl::Continue)
            }
            0x14 | 0x15 => {
                self.set_variable(args[0] as u8, self.get_patch_word(args[1])?);
                Ok(StepControl::Continue)
            }
            0x16 | 0x17 => self.execute_hash_compare(args),
            0x18 | 0x19 => {
                self.write_byte(args[0])?;
                Ok(StepControl::Continue)
            }
            0x1A | 0x1B => {
                self.write_halfword(args[0])?;
                Ok(StepControl::Continue)
            }
            0x1C | 0x1D => {
                self.write_word(args[0])?;
                Ok(StepControl::Continue)
            }
            0x1E | 0x1F => {
                self.truncate(args[0])?;
                Ok(StepControl::Continue)
            }
            0x20..=0x23 => {
                self.set_variable(args[0] as u8, args[1].wrapping_add(args[2]));
                Ok(StepControl::Continue)
            }
            0x24..=0x27 => {
                self.set_variable(args[0] as u8, args[1].wrapping_sub(args[2]));
                Ok(StepControl::Continue)
            }
            0x28..=0x2B => {
                self.set_variable(args[0] as u8, args[1].wrapping_mul(args[2]));
                Ok(StepControl::Continue)
            }
            0x2C..=0x2F => {
                if args[2] == 0 {
                    return Err("division by zero".to_string());
                }
                self.set_variable(args[0] as u8, args[1] / args[2]);
                Ok(StepControl::Continue)
            }
            0x30..=0x33 => {
                if args[2] == 0 {
                    return Err("division by zero".to_string());
                }
                self.set_variable(args[0] as u8, args[1] % args[2]);
                Ok(StepControl::Continue)
            }
            0x34..=0x37 => {
                self.set_variable(args[0] as u8, args[1] & args[2]);
                Ok(StepControl::Continue)
            }
            0x38..=0x3B => {
                self.set_variable(args[0] as u8, args[1] | args[2]);
                Ok(StepControl::Continue)
            }
            0x3C..=0x3F => {
                self.set_variable(args[0] as u8, args[1] ^ args[2]);
                Ok(StepControl::Continue)
            }
            0x40..=0x5F => self.execute_conditional_opcode(opcode, args),
            0x60 | 0x61 => {
                self.update_current_file_pointer(args[0]);
                Ok(StepControl::Continue)
            }
            0x62 | 0x63 => {
                if self.current_file_pointer_locked {
                    return Ok(StepControl::Continue);
                }
                let next = self
                    .current_file_pointer
                    .checked_add(args[0])
                    .ok_or_else(|| "current file pointer overflow".to_string())?;
                self.current_file_pointer = next;
                Ok(StepControl::Continue)
            }
            0x64 | 0x65 => {
                if self.current_file_pointer_locked {
                    return Ok(StepControl::Continue);
                }
                if args[0] > self.current_file_pointer {
                    return Err("current file pointer overflow".to_string());
                }
                self.current_file_pointer -= args[0];
                Ok(StepControl::Continue)
            }
            0x66 | 0x67 => {
                if self.current_file_pointer_locked {
                    return Ok(StepControl::Continue);
                }
                let len = self.file_buffer.len() as u32;
                if args[0] > len {
                    return Err("current file pointer overflow".to_string());
                }
                self.current_file_pointer = len - args[0];
                Ok(StepControl::Continue)
            }
            0x68 | 0x69 => self.print_string(args[0]),
            0x6A | 0x6B => {
                let variable = args[0] as u8;
                let mut address = args[1];
                let mut option_addresses = Vec::new();
                loop {
                    let option = self.get_patch_word(address)?;
                    if option == 0xFFFF_FFFF {
                        break;
                    }
                    option_addresses.push(option);
                    address = address.checked_add(4).ok_or_else(|| {
                        "attempted to read past the end of the patch space".to_string()
                    })?;
                }

                if option_addresses.is_empty() {
                    self.set_variable(variable, 0xFFFF_FFFF);
                    return Ok(StepControl::Continue);
                }

                if !self.validate_menu_options(&option_addresses)? {
                    return Ok(StepControl::Cancelled);
                }

                debug!("rejecting interactive BSP menu without a choice provider");
                Err(INTERACTIVE_MENU_UNSUPPORTED.to_string())
            }
            0x6C..=0x6F => {
                let start = args[0];
                let len = args[1];
                let end = (self.current_file_pointer as u64) + (len as u64);
                if end > u32::MAX as u64 {
                    return Err("file position overflow".to_string());
                }
                let size = self.file_buffer.len() as u32;
                if self.current_file_pointer >= size {
                    self.write_data(self.current_file_pointer, start, len)?;
                } else {
                    let bytes_to_end = size - self.current_file_pointer;
                    if bytes_to_end >= len {
                        self.xor_data(self.current_file_pointer, start, len)?;
                    } else {
                        self.xor_data(self.current_file_pointer, start, bytes_to_end)?;
                        self.write_data(
                            self.current_file_pointer + bytes_to_end,
                            start + bytes_to_end,
                            len - bytes_to_end,
                        )?;
                    }
                }
                if !self.current_file_pointer_locked {
                    self.current_file_pointer = self.current_file_pointer.wrapping_add(len);
                }
                Ok(StepControl::Continue)
            }
            0x70..=0x73 => {
                let count = args[0];
                let value = (args[1] & 0xFF) as u8;
                if count == 0 {
                    return Ok(StepControl::Continue);
                }
                let end = self.fill_file_pattern(self.current_file_pointer, &[value], count)?;
                if !self.current_file_pointer_locked {
                    self.current_file_pointer = end;
                }
                self.dirty = true;
                Ok(StepControl::Continue)
            }
            0x74..=0x77 => {
                let count = args[0];
                let value = (args[1] & 0xFFFF) as u16;
                if count == 0 {
                    return Ok(StepControl::Continue);
                }
                let end =
                    self.fill_file_pattern(self.current_file_pointer, &value.to_le_bytes(), count)?;
                if !self.current_file_pointer_locked {
                    self.current_file_pointer = end;
                }
                self.dirty = true;
                Ok(StepControl::Continue)
            }
            0x78..=0x7B => {
                let count = args[0];
                let value = args[1];
                if count == 0 {
                    return Ok(StepControl::Continue);
                }
                let end =
                    self.fill_file_pattern(self.current_file_pointer, &value.to_le_bytes(), count)?;
                if !self.current_file_pointer_locked {
                    self.current_file_pointer = end;
                }
                self.dirty = true;
                Ok(StepControl::Continue)
            }
            0x7C..=0x7F => {
                let start = args[0];
                let len = args[1];
                if (self.current_file_pointer as u64) + (len as u64) > u32::MAX as u64 {
                    return Err("file position overflow".to_string());
                }
                self.write_data(self.current_file_pointer, start, len)?;
                if !self.current_file_pointer_locked {
                    self.current_file_pointer = self.current_file_pointer.wrapping_add(len);
                }
                Ok(StepControl::Continue)
            }
            0x80 => {
                self.current_file_pointer_locked = true;
                Ok(StepControl::Continue)
            }
            0x81 => {
                self.current_file_pointer_locked = false;
                Ok(StepControl::Continue)
            }
            0x82 => {
                self.truncate(self.current_file_pointer)?;
                Ok(StepControl::Continue)
            }
            0x83 => {
                let value = args[0];
                let address = value
                    .checked_mul(4)
                    .and_then(|v| v.checked_add(self.top_frame().instruction_pointer))
                    .ok_or_else(|| {
                        "attempted to read past the end of the patch space".to_string()
                    })?;
                if (address as usize) + 4 > self.patch_len() {
                    return Err("attempted to read past the end of the patch space".to_string());
                }
                let target = self.get_patch_word(address)?;
                self.top_frame_mut().instruction_pointer = target;
                Ok(StepControl::Continue)
            }
            0x84 | 0x85 => {
                self.set_variable(args[0] as u8, args[1]);
                Ok(StepControl::Continue)
            }
            0x86 | 0x87 => {
                self.ipspatch_opcode(args[0] as u8, args[1])?;
                Ok(StepControl::Continue)
            }
            0x88..=0x8B => {
                let position = self.calculate_real_stack_position(args[0])?;
                self.top_frame_mut().stack[position] = args[1];
                Ok(StepControl::Continue)
            }
            0x8C | 0x8D => {
                let position = self.calculate_real_stack_position(args[1])?;
                let value = self.top_frame().stack[position];
                self.set_variable(args[0] as u8, value);
                Ok(StepControl::Continue)
            }
            0x8E | 0x8F => {
                let amount = if args[0] >= 0x8000_0000 {
                    (args[0] as i64) - 0x1_0000_0000i64
                } else {
                    args[0] as i64
                };
                let len = self.top_frame().stack.len() as i64;
                if amount + len < 0 {
                    return Err("stack underflow".to_string());
                }
                self.resize_stack((amount + len) as u32)?;
                Ok(StepControl::Continue)
            }
            0x90 => {
                if args[0] == 0 {
                    self.return_opcode()
                } else {
                    Ok(StepControl::Continue)
                }
            }
            0x91 => {
                if args[0] != 0 {
                    self.return_opcode()
                } else {
                    Ok(StepControl::Continue)
                }
            }
            0x92 => {
                self.push_to_stack(self.current_file_pointer)?;
                Ok(StepControl::Continue)
            }
            0x93 => {
                let value = self.pop_from_stack()?;
                self.update_current_file_pointer(value);
                Ok(StepControl::Continue)
            }
            0x94..=0x97 => self.bsppatch_opcode(args[0] as u8, args[1], args[2]),
            0x98 => {
                let address_var = args[1] as u8;
                let address = self.get_variable(address_var);
                self.set_variable(address_var, address.wrapping_add(1));
                self.set_variable(args[0] as u8, self.get_patch_byte(address)? as u32);
                Ok(StepControl::Continue)
            }
            0x99 => {
                let address_var = args[1] as u8;
                let address = self.get_variable(address_var);
                self.set_variable(address_var, address.wrapping_add(2));
                self.set_variable(args[0] as u8, self.get_patch_halfword(address)? as u32);
                Ok(StepControl::Continue)
            }
            0x9A => {
                let address_var = args[1] as u8;
                let address = self.get_variable(address_var);
                self.set_variable(address_var, address.wrapping_add(4));
                self.set_variable(args[0] as u8, self.get_patch_word(address)?);
                Ok(StepControl::Continue)
            }
            0x9B => {
                let variable = args[0] as u8;
                self.set_variable(variable, self.get_variable(variable).wrapping_add(1));
                Ok(StepControl::Continue)
            }
            0x9C => {
                let address_var = args[1] as u8;
                let address = self.get_variable(address_var);
                self.set_variable(address_var, address.wrapping_sub(1));
                self.set_variable(args[0] as u8, self.get_patch_byte(address)? as u32);
                Ok(StepControl::Continue)
            }
            0x9D => {
                let address_var = args[1] as u8;
                let address = self.get_variable(address_var);
                self.set_variable(address_var, address.wrapping_sub(2));
                self.set_variable(args[0] as u8, self.get_patch_halfword(address)? as u32);
                Ok(StepControl::Continue)
            }
            0x9E => {
                let address_var = args[1] as u8;
                let address = self.get_variable(address_var);
                self.set_variable(address_var, address.wrapping_sub(4));
                self.set_variable(args[0] as u8, self.get_patch_word(address)?);
                Ok(StepControl::Continue)
            }
            0x9F => {
                let variable = args[0] as u8;
                self.set_variable(variable, self.get_variable(variable).wrapping_sub(1));
                Ok(StepControl::Continue)
            }
            0xA0 | 0xA1 => self.buffer_string(args[0]),
            0xA2 | 0xA3 => {
                let character = args[0];
                if character > 0 {
                    let c = char::from_u32(character)
                        .ok_or_else(|| "invalid Unicode character".to_string())?;
                    let mut buf = [0u8; 4];
                    self.push_message(c.encode_utf8(&mut buf));
                }
                Ok(StepControl::Continue)
            }
            0xA4 | 0xA5 => {
                self.push_message(&args[0].to_string());
                Ok(StepControl::Continue)
            }
            0xA6 => {
                let message = self.top_frame_mut().take_message_buffer();
                self.report_message(&message);
                Ok(StepControl::Continue)
            }
            0xA7 => {
                self.top_frame_mut().take_message_buffer();
                Ok(StepControl::Continue)
            }
            0xA8 | 0xA9 => {
                self.resize_stack(args[0])?;
                Ok(StepControl::Continue)
            }
            0xAA => {
                self.set_variable(args[0] as u8, self.top_frame().stack.len() as u32);
                Ok(StepControl::Continue)
            }
            0xAB => {
                self.bit_shift_opcode(args[0] as u8, args[1] as u8)?;
                Ok(StepControl::Continue)
            }
            0xAC => {
                let value = self.read_byte(false)? as u32;
                self.set_variable(args[0] as u8, value);
                Ok(StepControl::Continue)
            }
            0xAD => {
                let value = self.read_halfword(false)? as u32;
                self.set_variable(args[0] as u8, value);
                Ok(StepControl::Continue)
            }
            0xAE => {
                let value = self.read_word(false)?;
                self.set_variable(args[0] as u8, value);
                Ok(StepControl::Continue)
            }
            0xAF => {
                self.set_variable(args[0] as u8, self.get_variable(args[1] as u8));
                Ok(StepControl::Continue)
            }
            0xB0..=0xB3 => {
                let variable = args[0] as u8;
                let carry = args[1] as u8;
                let first = args[2];
                let second = args[3];
                let result = first.wrapping_add(second);
                if result < first {
                    self.set_variable(carry, self.get_variable(carry).wrapping_add(1));
                }
                if variable != carry {
                    self.set_variable(variable, result);
                }
                Ok(StepControl::Continue)
            }
            0xB4..=0xB7 => {
                let variable = args[0] as u8;
                let borrow = args[1] as u8;
                let first = args[2];
                let second = args[3];
                if first < second {
                    self.set_variable(borrow, self.get_variable(borrow).wrapping_sub(1));
                }
                if variable != borrow {
                    self.set_variable(variable, first.wrapping_sub(second));
                }
                Ok(StepControl::Continue)
            }
            0xB8..=0xBB => {
                let low_var = args[0] as u8;
                let high_var = args[1] as u8;
                let wide = (args[2] as u64) * (args[3] as u64);
                let low = wide as u32;
                let high = (wide >> 32) as u32;
                self.set_variable(high_var, high);
                if low_var != high_var {
                    self.set_variable(low_var, low);
                }
                Ok(StepControl::Continue)
            }
            0xBC..=0xBF => {
                let low_var = args[0] as u8;
                let high_var = args[1] as u8;
                let first = args[2] as u64;
                let second = args[3] as u64;
                if low_var == high_var {
                    self.set_variable(
                        low_var,
                        args[2]
                            .wrapping_mul(args[3])
                            .wrapping_add(self.get_variable(low_var)),
                    );
                    return Ok(StepControl::Continue);
                }
                let wide = first * second;
                let mut low = wide as u32;
                let mut high = (wide >> 32) as u32;

                let existing_low = self.get_variable(low_var);
                let (next_low, carry) = low.overflowing_add(existing_low);
                low = next_low;
                if carry {
                    high = high.wrapping_add(1);
                }
                high = high.wrapping_add(self.get_variable(high_var));

                self.set_variable(low_var, low);
                self.set_variable(high_var, high);
                Ok(StepControl::Continue)
            }
            _ => Err("undefined opcode".to_string()),
        }
    }

    fn execute_hash_compare(&mut self, args: &[u32]) -> VmResult<StepControl> {
        self.update_hashes()?;
        let mut result = 0u32;
        for index in 0..20u32 {
            if self.get_patch_byte(args[1].wrapping_add(index))? != self.sha1[index as usize] {
                result |= 1 << index;
            }
        }
        self.set_variable(args[0] as u8, result);
        Ok(StepControl::Continue)
    }

    fn execute_conditional_opcode(&mut self, opcode: u8, args: &[u32]) -> VmResult<StepControl> {
        match opcode {
            0x40..=0x43 => {
                if args[0] < args[1] {
                    self.jump_opcode(args[2])
                } else {
                    Ok(StepControl::Continue)
                }
            }
            0x44..=0x47 => {
                if args[0] <= args[1] {
                    self.jump_opcode(args[2])
                } else {
                    Ok(StepControl::Continue)
                }
            }
            0x48..=0x4B => {
                if args[0] > args[1] {
                    self.jump_opcode(args[2])
                } else {
                    Ok(StepControl::Continue)
                }
            }
            0x4C..=0x4F => {
                if args[0] >= args[1] {
                    self.jump_opcode(args[2])
                } else {
                    Ok(StepControl::Continue)
                }
            }
            0x50..=0x53 => {
                if args[0] == args[1] {
                    self.jump_opcode(args[2])
                } else {
                    Ok(StepControl::Continue)
                }
            }
            0x54..=0x57 => {
                if args[0] != args[1] {
                    self.jump_opcode(args[2])
                } else {
                    Ok(StepControl::Continue)
                }
            }
            0x58 | 0x59 => {
                if args[0] == 0 {
                    self.jump_opcode(args[1])
                } else {
                    Ok(StepControl::Continue)
                }
            }
            0x5A | 0x5B => {
                if args[0] != 0 {
                    self.jump_opcode(args[1])
                } else {
                    Ok(StepControl::Continue)
                }
            }
            0x5C | 0x5D => {
                if args[0] == 0 {
                    self.call_opcode(args[1])
                } else {
                    Ok(StepControl::Continue)
                }
            }
            0x5E | 0x5F => {
                if args[0] != 0 {
                    self.call_opcode(args[1])
                } else {
                    Ok(StepControl::Continue)
                }
            }
            _ => unreachable!("conditional opcode outside range: {opcode:#x}"),
        }
    }

    fn return_opcode(&mut self) -> VmResult<StepControl> {
        if self.top_frame().stack.is_empty() {
            return Ok(StepControl::Exit(0));
        }
        let ip = self.pop_from_stack()?;
        self.top_frame_mut().instruction_pointer = ip;
        Ok(StepControl::Continue)
    }

    fn jump_opcode(&mut self, target: u32) -> VmResult<StepControl> {
        self.top_frame_mut().instruction_pointer = target;
        Ok(StepControl::Continue)
    }

    fn call_opcode(&mut self, target: u32) -> VmResult<StepControl> {
        let current_ip = self.top_frame().instruction_pointer;
        self.push_to_stack(current_ip)?;
        self.jump_opcode(target)
    }

    fn ips_next_byte(&self, current_address: &mut u32) -> VmResult<u8> {
        let byte = self.get_patch_byte(*current_address)?;
        *current_address = current_address.wrapping_add(1);
        Ok(byte)
    }

    fn ips_next_value(&self, current_address: &mut u32, bytes: u8) -> VmResult<u32> {
        let mut result = 0u32;
        let mut remaining = bytes;
        while remaining > 0 {
            result = (result << 8) + u32::from(self.ips_next_byte(current_address)?);
            remaining -= 1;
        }
        Ok(result)
    }

    fn ipspatch_opcode(&mut self, variable: u8, address: u32) -> VmResult<()> {
        let mut current_address = address;

        for expected in [0x50, 0x41, 0x54, 0x43, 0x48] {
            if self.ips_next_byte(&mut current_address)? != expected {
                return Err("invalid IPS header".to_string());
            }
        }

        loop {
            let mut position = self.ips_next_value(&mut current_address, 3)?;
            if position == 0x45_4F_46 {
                break;
            }
            position = position
                .checked_add(self.current_file_pointer)
                .ok_or_else(|| "file position overflow".to_string())?;
            if position == u32::MAX {
                return Err("file position overflow".to_string());
            }

            let mut count = self.ips_next_value(&mut current_address, 2)?;
            if count == 0 {
                count = self.ips_next_value(&mut current_address, 2)?;
                let value = self.ips_next_byte(&mut current_address)?;
                self.fill_file_pattern(position, &[value], count)?;
            } else {
                while count > 0 {
                    let value = self.ips_next_byte(&mut current_address)?;
                    self.set_file_byte(position, value)?;
                    position = position.wrapping_add(1);
                    count -= 1;
                }
            }
        }

        self.set_variable(variable, current_address);
        self.dirty = true;
        Ok(())
    }

    fn bsppatch_opcode(&mut self, variable: u8, start: u32, len: u32) -> VmResult<StepControl> {
        // u64 keeps the sum exact on wasm32, where usize is 32 bits.
        if u64::from(start) + u64::from(len) > self.patch_len() as u64 {
            return Err("attempted to read past the end of the patch space".to_string());
        }
        let start = start as usize;
        let len = len as usize;
        if len == 0 {
            return Err("invalid zero length".to_string());
        }

        if self.suspended_frames.len() >= BSP_MAX_PATCH_DEPTH {
            return Err(format!(
                "BSP bsppatch nesting exceeded the maximum depth of {BSP_MAX_PATCH_DEPTH}"
            ));
        }

        let slice = self.top_frame().patch_space.read_vec(start, len)?;

        self.top_frame_mut().waiting_var = Some(variable);
        let child = Frame::new(PatchSpace::Owned(slice));
        let parent = std::mem::replace(&mut self.current_frame, child);
        self.suspended_frames.push(parent);
        Ok(StepControl::Continue)
    }

    fn bit_shift_opcode(&mut self, bitflags: u8, variable: u8) -> VmResult<()> {
        let mut shift_count = (bitflags & 31) as u32;
        let shift_type = (bitflags >> 5) & 3;
        let mut value = if (bitflags & 0x80) != 0 {
            self.next_patch_variable()?
        } else {
            self.next_patch_word()?
        };

        if shift_count == 0 {
            shift_count = self.next_patch_variable()? & 31;
        }

        value = match shift_type {
            0 => value.wrapping_shl(shift_count),
            1 => value.wrapping_shr(shift_count),
            2 => value.rotate_left(shift_count),
            3 => ((value as i32) >> shift_count) as u32,
            _ => value,
        };

        self.set_variable(variable, value);
        Ok(())
    }

    fn output_len(&self) -> usize {
        self.file_buffer.len()
    }
}

/// An interactive menu is a limit of this patcher, not a fault of the ROM, so it is `Unsupported`
/// and callers must not offer a different ROM or a checksum override as the fix.
/// Whether `steps` executed instructions have run past the `budget`.
fn step_budget_exceeded(steps: u64, budget: u64) -> bool {
    steps > budget
}

/// Pattern repetitions per I/O chunk when filling, at least one.
fn pattern_units_per_chunk(unit: usize) -> usize {
    (FILE_IO_CHUNK_BYTES / unit).max(1)
}

fn vm_execution_error(message: &str) -> RomWeaverError {
    if message == INTERACTIVE_MENU_UNSUPPORTED {
        return RomWeaverError::Unsupported(UnsupportedOp::BspInteractiveMenu);
    }
    RomWeaverError::Validation(format!("BSP patch execution failed: {message}"))
}

/// Number of bytes the sequence introduced by lead byte `lead` spans, or an error when no valid
/// UTF-8 sequence starts with it.
fn utf8_sequence_len(lead: u8) -> VmResult<usize> {
    match lead {
        0x01..=0x7F => Ok(1),
        0xC2..=0xDF => Ok(2),
        0xE0..=0xEF => Ok(3),
        0xF0..=0xF4 => Ok(4),
        _ => Err("invalid UTF-8 string".to_string()),
    }
}

/// Patch-supplied text: keeps terminal controls out of labels and errors.
fn strip_control_chars(text: &str) -> String {
    text.chars().filter(|c| !c.is_control()).collect()
}

fn finish_vm(mut vm: BspVm<'_>) -> Result<BspApplyOutcome, RomWeaverError> {
    match vm.execute() {
        Ok(VmOutcome::Success) => Ok(BspApplyOutcome {
            written: vm.output_len() as u64,
            messages: vm.take_messages(),
        }),
        Ok(VmOutcome::Failure(code)) => {
            // A failing script usually explains itself with `print`: keep that text.
            let mut text = format!(
                "BSP patch script exited with failure status {}",
                code as i64
            );
            for message in vm.take_messages() {
                text.push_str("; ");
                text.push_str(&message);
            }
            Err(RomWeaverError::Validation(text))
        }
        Ok(VmOutcome::Cancelled) => Err(RomWeaverError::Cancelled),
        Err(message) => Err(vm_execution_error(&message)),
    }
}

#[cfg(test)]
pub(crate) fn apply_bsp_patch_file_native(
    patch_bytes: &[u8],
    file_path: &Path,
    pool: Option<&SharedThreadPool>,
) -> Result<u64, RomWeaverError> {
    let vm = BspVm::new(patch_bytes, file_path, pool).map_err(|message| {
        RomWeaverError::Validation(format!("BSP patch execution failed: {message}"))
    })?;
    finish_vm(vm).map(|outcome| outcome.written)
}

pub(crate) fn apply_bsp_patch_file_native_from_path(
    patch_path: &Path,
    file_path: &Path,
    pool: Option<&SharedThreadPool>,
    cancel: &CancellationToken,
) -> Result<BspApplyOutcome, RomWeaverError> {
    let vm = BspVm::new_from_patch_path(patch_path, file_path, pool)
        .map_err(|message| {
            RomWeaverError::Validation(format!("BSP patch execution failed: {message}"))
        })?
        .with_cancellation(cancel.clone());
    finish_vm(vm)
}

#[cfg(test)]
#[path = "../tests/unit/bsp_native_vm.rs"]
mod tests;
