//! Request reading and panic reporting shared by the WASM entrypoints. Each entrypoint compiles its own copy.

#[cfg(target_arch = "wasm32")]
use std::{
    io::{self, Read},
    process::ExitCode,
};

use serde::de::DeserializeOwned;

/// Machine-detectable stderr marker the panic hook prefixes onto aborting
/// shared-memory panics. The webapp does not currently grep this literal
/// (see `packages/rom-weaver-webapp/tests/unit/wasm-panic-marker.test.ts`,
/// which pins its own copy of the string against this constant's value, as
/// `crates/rom-weaver-cli/tests/unit/wasm_main.rs` does - no source of truth is
/// shared across the Rust/JS boundary, so both sides must be updated
/// together if this ever changes).
pub(crate) const WASM_PANIC_MARKER: &str = "[rom-weaver-panic]";

/// Reads the typed request from stdin and runs it.
#[cfg(target_arch = "wasm32")]
pub(crate) fn run_stdin_request<T: DeserializeOwned>(run: fn(T) -> ExitCode) -> ExitCode {
    install_panic_reporter();
    match read_wasm_run_request() {
        Ok(request) => run(request),
        Err(error) => {
            eprintln!("error: {error}");
            ExitCode::from(2)
        }
    }
}

/// Reports aborting shared-memory panics to the JS host with a machine-detectable stderr marker.
#[cfg(target_arch = "wasm32")]
fn install_panic_reporter() {
    use std::sync::Once;
    static INSTALL: Once = Once::new();
    INSTALL.call_once(|| {
        std::panic::set_hook(Box::new(|info| {
            eprintln!("{WASM_PANIC_MARKER} {info}");
        }));
    });
}

#[cfg(target_arch = "wasm32")]
fn read_wasm_run_request<T: DeserializeOwned>() -> std::result::Result<T, String> {
    let mut input = String::new();
    io::stdin()
        .read_to_string(&mut input)
        .map_err(|error| format!("failed to read typed run request from stdin: {error}"))?;
    parse_wasm_run_request(&input)
}

/// The JSON-decode half of `read_wasm_run_request`, split out so it can be
/// unit-tested without needing to fake process stdin.
pub(crate) fn parse_wasm_run_request<T: DeserializeOwned>(
    input: &str,
) -> std::result::Result<T, String> {
    if input.trim().is_empty() {
        return Err("missing typed run request on stdin".to_string());
    }
    serde_json::from_str(input).map_err(|error| format!("invalid typed run request JSON: {error}"))
}
