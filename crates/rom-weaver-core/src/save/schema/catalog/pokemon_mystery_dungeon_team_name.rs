//! The team name of the Pokémon Mystery Dungeon games on Nintendo DS.
//!
//! A name is 10 bytes, padded with zeros. Character codes, facts only, from
//! `DSMysteryDungeonCharacterEncoding.cs` in
//! <https://github.com/evandixon/SkyEditor.SaveEditor/tree/b351a59>.

use super::*;

const LENGTH: usize = 10;
const CODEC: &str = "name";

/// The `team.name` field at `offset`, without the store that refuses a blank name.
pub(super) fn field(offset: usize) -> FieldDefinition {
    name_text(
        catalog_field("team.name", "Team name", offset, Storage::Ascii),
        LENGTH as u8,
        LENGTH as u8,
        CODEC,
    )
}

/// Refuses an edit that empties the name at `offset`.
pub(super) fn refuse_blank(offset: usize) -> rules::Store {
    refuse_blank_name(offset..offset + LENGTH, &[0, b' '], "pmd_team_name_blank")
}

pub(super) fn codecs() -> BTreeMap<String, TextCodec> {
    // The game shows 0x7E and most bytes above it as other characters.
    let ascii: String = (' '..='}').collect();
    let mut codec = with_glyphs(
        ascii_name_codec(&ascii, LENGTH, 0, false, CODEC),
        &[('é', 0xe9)],
    );
    codec.terminators = vec![0];
    // A real `?` is a valid character, so an unknown byte MUST NOT read as one.
    codec.decode_invalid = text::DecodeInvalid::Replacement {
        character: char::REPLACEMENT_CHARACTER,
    };
    BTreeMap::from([(CODEC.into(), codec)])
}
