use std::process::ExitCode;

#[cfg(any(target_arch = "wasm32", test))]
mod wasm_entry;

#[cfg(target_arch = "wasm32")]
fn main() -> ExitCode {
    wasm_entry::run_stdin_request(rom_weaver_app::run_save_request)
}

#[cfg(test)]
#[path = "../tests/unit/wasm_save_main.rs"]
mod wasm_save_main_tests;

#[cfg(not(target_arch = "wasm32"))]
fn main() -> ExitCode {
    eprintln!(
        "rom-weaver-save is the wasm save entrypoint; use the rom-weaver CLI on native hosts"
    );
    ExitCode::from(2)
}
