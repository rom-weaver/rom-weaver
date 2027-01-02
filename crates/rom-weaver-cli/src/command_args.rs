use super::*;

/// Generate `rom_filter()` and `patch_filter()` accessors for commands that
/// hold `filter: Vec<FilterKind>`.
macro_rules! filter_accessors {
    ($command:ty) => {
        impl $command {
            pub fn rom_filter(&self) -> bool {
                self.filter
                    .iter()
                    .any(|kind| matches!(kind, FilterKind::Rom))
            }

            pub fn patch_filter(&self) -> bool {
                self.filter
                    .iter()
                    .any(|kind| matches!(kind, FilterKind::Patch))
            }
        }
    };
}

mod archive_selection;
#[cfg(not(target_arch = "wasm32"))]
mod audit;
mod chd_verify;
mod cheat;
mod checksum;
mod compress;
#[cfg(not(target_arch = "wasm32"))]
mod convert;
mod extract;
mod file_names;
#[cfg(not(target_arch = "wasm32"))]
mod help_text;
mod identify;
mod ingest;
mod msu1;
mod patch_apply;
#[cfg(not(target_arch = "wasm32"))]
mod patch_binding;
mod patch_create;
mod patch_validate;
mod playlist;
mod ppf_undo;
mod probe;
mod rename;
mod rom_header;
mod save;
mod setup;
mod threading;
mod trim;
#[cfg(not(target_arch = "wasm32"))]
mod value_parsers;
mod weave_create;
mod weave_parse;

pub use archive_selection::*;
#[cfg(not(target_arch = "wasm32"))]
pub use audit::*;
pub use chd_verify::*;
pub use cheat::*;
pub use checksum::*;
pub use compress::*;
#[cfg(not(target_arch = "wasm32"))]
pub use convert::*;
pub use extract::*;
pub use file_names::*;
#[cfg(not(target_arch = "wasm32"))]
pub use help_text::*;
pub use identify::*;
pub use ingest::*;
pub use msu1::*;
pub use patch_apply::*;
#[cfg(not(target_arch = "wasm32"))]
use patch_binding::*;
pub use patch_create::*;
pub use patch_validate::*;
pub use playlist::*;
pub use ppf_undo::*;
pub use probe::*;
pub use rename::*;
pub use rom_header::*;
pub use save::*;
pub use setup::*;
pub use threading::*;
pub use trim::*;
#[cfg(not(target_arch = "wasm32"))]
pub use value_parsers::*;
pub use weave_create::*;
pub use weave_parse::*;
