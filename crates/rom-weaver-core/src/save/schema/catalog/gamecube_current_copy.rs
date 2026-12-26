//! GameCube games whose current copy is shown past the end of the file.
//!
//! A layout group with no valid copy then reads as zeros, never as a damaged copy.

use super::gamecube_card::{self, Spec};
use super::*;

/// Like [`gamecube_card::definition`], with `extra` bytes of logical image after the file.
/// Checks see that longer image, so the directory test cannot require the file's length.
pub(super) fn definition(
    spec: &'static Spec,
    fields: Vec<FieldDefinition>,
    extra: usize,
) -> GameDefinition {
    let mut game = gamecube_card::definition(spec, fields);
    let blocks = (spec.size - gamecube_card::HEADER_SIZE) / gamecube_card::BLOCK_SIZE;
    let directory_entry = rules::Check::new(
        "gamecube_directory_entry",
        "the file is not this game's GameCube .gci save",
        move |bytes| {
            spec.prefixes.iter().any(|prefix| bytes.starts_with(prefix))
                && gamecube_card::directory_entry_fits(bytes, blocks)
        },
    );
    game.runtime.checks.clear();
    if let Some(recognition) = game.runtime.recognition.as_mut() {
        recognition.checks.clear();
    }
    game.runtime.logical_size = Some(spec.size + extra);
    gamecube_card::register_check(&mut game, directory_entry);
    game
}
