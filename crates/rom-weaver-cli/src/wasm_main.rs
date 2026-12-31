use std::process::ExitCode;

#[cfg(any(target_arch = "wasm32", test))]
mod wasm_entry;

#[cfg(target_arch = "wasm32")]
fn main() -> ExitCode {
    wasm_entry::run_stdin_request(|request| rom_weaver_app::run_request(request, false))
}

#[cfg(test)]
#[path = "../tests/unit/wasm_main.rs"]
mod wasm_main_tests;

#[cfg(not(target_arch = "wasm32"))]
fn main() -> ExitCode {
    eprintln!("rom-weaver-app is the wasm app entrypoint; use the rom-weaver CLI on native hosts");
    ExitCode::from(2)
}
