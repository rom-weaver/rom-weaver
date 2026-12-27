pub mod artifact_match;
pub mod disc_id;
mod engine;
pub mod identify_catalog;
pub mod identify_pack;
pub mod identify_pack_types;
pub mod identify_pack_v1;
pub mod platform_detection;
mod platform_name;
mod ra;
mod ra_dispatch;
pub mod rom_headers;
pub mod rom_identity;
mod variants;

// One owner for the shared test subscriber: `#[path]`-including it from each test
// module instead would compile the same file several times over (clippy::duplicate_mod).
#[cfg(test)]
#[path = "../tests/unit/trace_capture.rs"]
pub(crate) mod trace_capture;

#[cfg(test)]
#[path = "../tests/unit/test_deadline.rs"]
pub(crate) mod test_deadline;

pub use disc_id::DISC_ID_ALGORITHM;
pub use engine::*;
pub use ra_dispatch::{
    MAX_RA_CARTRIDGE_BYTES, has_disc_rule, ra_cartridge_capture_bytes, ra_hash_cartridge_bytes,
    ra_hash_for,
};
pub use rom_identity::{
    DETECT_PREFIX_BYTES, DiscFormat, IdentityPrefix, RomIdentity, detect_disc_game_code,
    detect_rom_identity, detect_rom_identity_for_path,
};
pub use variants::*;
