//! The libc names `lz4-sys` renames to on WASM.
//!
//! Its build script compiles the bundled C against shim headers on every `wasm32` target, but
//! the crate only defines the shim functions for targets without WASI. On WASI they MUST be
//! defined here, or the link fails once LZ4 compression is used. WASI has a libc, so each one
//! forwards to it.

use core::ffi::{c_int, c_void};

unsafe extern "C" {
    fn malloc(size: usize) -> *mut c_void;
    fn calloc(count: usize, size: usize) -> *mut c_void;
    fn free(pointer: *mut c_void);
    fn memcmp(left: *const c_void, right: *const c_void, length: usize) -> c_int;
    fn memcpy(target: *mut c_void, source: *const c_void, length: usize) -> *mut c_void;
    fn memmove(target: *mut c_void, source: *const c_void, length: usize) -> *mut c_void;
    fn memset(target: *mut c_void, byte: c_int, length: usize) -> *mut c_void;
}

#[unsafe(no_mangle)]
unsafe extern "C" fn rust_lz4_wasm_shim_malloc(size: usize) -> *mut c_void {
    // SAFETY: the C caller keeps the contract of `malloc`.
    unsafe { malloc(size) }
}

#[unsafe(no_mangle)]
unsafe extern "C" fn rust_lz4_wasm_shim_calloc(count: usize, size: usize) -> *mut c_void {
    // SAFETY: the C caller keeps the contract of `calloc`.
    unsafe { calloc(count, size) }
}

#[unsafe(no_mangle)]
unsafe extern "C" fn rust_lz4_wasm_shim_free(pointer: *mut c_void) {
    // SAFETY: `pointer` came from one of the allocators above.
    unsafe { free(pointer) }
}

#[unsafe(no_mangle)]
unsafe extern "C" fn rust_lz4_wasm_shim_memcmp(
    left: *const c_void,
    right: *const c_void,
    length: usize,
) -> c_int {
    // SAFETY: the C caller keeps the contract of `memcmp`.
    unsafe { memcmp(left, right, length) }
}

#[unsafe(no_mangle)]
unsafe extern "C" fn rust_lz4_wasm_shim_memcpy(
    target: *mut c_void,
    source: *const c_void,
    length: usize,
) -> *mut c_void {
    // SAFETY: the C caller keeps the contract of `memcpy`.
    unsafe { memcpy(target, source, length) }
}

#[unsafe(no_mangle)]
unsafe extern "C" fn rust_lz4_wasm_shim_memmove(
    target: *mut c_void,
    source: *const c_void,
    length: usize,
) -> *mut c_void {
    // SAFETY: the C caller keeps the contract of `memmove`.
    unsafe { memmove(target, source, length) }
}

#[unsafe(no_mangle)]
unsafe extern "C" fn rust_lz4_wasm_shim_memset(
    target: *mut c_void,
    byte: c_int,
    length: usize,
) -> *mut c_void {
    // SAFETY: the C caller keeps the contract of `memset`.
    unsafe { memset(target, byte, length) }
}
