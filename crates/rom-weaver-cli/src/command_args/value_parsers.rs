use super::*;

/// Advertises the create-capable container formats to help and shell
/// completions without taking over validation: an extract-only or unknown name
/// still reaches the handler, which explains *why* it cannot be written
/// (extract-only vs not registered). A hard possible-value check here would
/// replace those with a bare "invalid value".
#[derive(Clone)]
pub struct CreateFormatValueParser;

impl clap::builder::TypedValueParser for CreateFormatValueParser {
    type Value = String;

    fn parse_ref(
        &self,
        cmd: &clap::Command,
        _arg: Option<&clap::Arg>,
        value: &std::ffi::OsStr,
    ) -> std::result::Result<Self::Value, clap::Error> {
        value.to_str().map(str::to_string).ok_or_else(|| {
            clap::Error::raw(
                clap::error::ErrorKind::InvalidUtf8,
                "format names must be valid UTF-8\n",
            )
            .with_cmd(cmd)
        })
    }

    fn possible_values(
        &self,
    ) -> Option<Box<dyn Iterator<Item = clap::builder::PossibleValue> + '_>> {
        Some(Box::new(
            rom_weaver_containers::container_format_metadata()
                .into_iter()
                .filter(|format| format.capabilities.create)
                .map(|format| {
                    format.aliases.iter().fold(
                        clap::builder::PossibleValue::new(format.name),
                        |value, alias| value.alias(*alias),
                    )
                })
                .collect::<Vec<_>>()
                .into_iter(),
        ))
    }
}

/// A `--codec` value is `codec` or `codec:level`. The registry values are
/// exposed for help and shell completion, while the format handler retains
/// validation so JSON operation errors use the normal command envelope.
/// Wrapping [`clap::builder::PossibleValuesParser`] keeps completion names
/// discoverable without turning invalid values into clap parse failures.
#[derive(Clone)]
pub struct CodecValueParser;

impl clap::builder::TypedValueParser for CodecValueParser {
    type Value = String;

    fn parse_ref(
        &self,
        cmd: &clap::Command,
        _arg: Option<&clap::Arg>,
        value: &std::ffi::OsStr,
    ) -> std::result::Result<Self::Value, clap::Error> {
        let raw = value.to_str().ok_or_else(|| {
            clap::Error::raw(
                clap::error::ErrorKind::InvalidUtf8,
                "codec values must be valid UTF-8\n",
            )
            .with_cmd(cmd)
        })?;
        Ok(raw.to_string())
    }

    fn possible_values(
        &self,
    ) -> Option<Box<dyn Iterator<Item = clap::builder::PossibleValue> + '_>> {
        Some(Box::new(
            compression_metadata()
                .codecs
                .iter()
                .map(|codec| {
                    codec.aliases.iter().fold(
                        clap::builder::PossibleValue::new(codec.name),
                        |value, alias| value.alias(*alias),
                    )
                })
                .collect::<Vec<_>>()
                .into_iter(),
        ))
    }
}

/// clap's possible-value set for a plain checksum-algorithm argument, taken
/// straight from the checksum registry so help, completions, and did-you-mean
/// track the real list.
pub(super) fn checksum_algorithm_parser() -> clap::builder::PossibleValuesParser {
    clap::builder::PossibleValuesParser::new(supported_algorithms())
}

/// Like [`checksum_algorithm_parser`], plus the hidden `disc-id` that the webapp asks for.
pub(super) fn ingest_checksum_algorithm_parser() -> clap::builder::PossibleValuesParser {
    clap::builder::PossibleValuesParser::new(
        supported_algorithms()
            .iter()
            .map(clap::builder::PossibleValue::new)
            .chain([disc_id_value()]),
    )
}

/// Like [`ingest_checksum_algorithm_parser`], plus `ra`: only `checksum --algo` computes it.
pub(super) fn checksum_command_algorithm_parser() -> clap::builder::PossibleValuesParser {
    clap::builder::PossibleValuesParser::new(
        supported_algorithms()
            .iter()
            .chain([&rom_weaver_checksum::RA_ALGORITHM])
            .map(clap::builder::PossibleValue::new)
            .chain([disc_id_value()]),
    )
}

/// Accepts the ids of [`SaveLayout`]. Help and completions list each id with its name.
pub(super) fn save_layout_parser() -> impl clap::builder::TypedValueParser<Value = SaveLayout> {
    use clap::builder::{PossibleValue, PossibleValuesParser, TypedValueParser as _};
    PossibleValuesParser::new(
        SaveLayout::ALL.map(|layout| PossibleValue::new(layout.id()).help(layout.display_name())),
    )
    .try_map(|id| {
        SaveLayout::ALL
            .into_iter()
            .find(|layout| layout.id() == id)
            .ok_or("unknown save layout")
    })
}

/// Accepts the ids of [`SaveSystem`] and lists them, each with its name, in help and completions.
pub(super) fn save_system_parser() -> impl clap::builder::TypedValueParser<Value = SaveSystem> {
    use clap::builder::{PossibleValue, PossibleValuesParser, TypedValueParser as _};
    PossibleValuesParser::new(
        SaveSystem::ALL.map(|system| PossibleValue::new(system.id()).help(system.display_name())),
    )
    .try_map(|id| {
        SaveSystem::ALL
            .into_iter()
            .find(|system| system.id() == id)
            .ok_or("unknown save system")
    })
}

/// A save size in bytes, or with a `K` (1024) or `M` (1024 × 1024) suffix.
pub(super) fn parse_save_size(raw: &str) -> std::result::Result<u32, String> {
    let text = raw.trim();
    let (digits, unit) = match text.char_indices().last() {
        Some((index, 'k' | 'K')) => (&text[..index], 1024),
        Some((index, 'm' | 'M')) => (&text[..index], 1024 * 1024),
        _ => (text, 1),
    };
    digits
        .parse::<u32>()
        .ok()
        .and_then(|value| value.checked_mul(unit))
        .filter(|size| *size > 0)
        .ok_or_else(|| format!("`{raw}` is invalid; expected a size such as 512, 32K, or 1M"))
}

/// One hexadecimal byte, with or without `0x`.
pub(super) fn parse_fill_byte(raw: &str) -> std::result::Result<u8, String> {
    let digits = raw.trim().to_ascii_lowercase();
    u8::from_str_radix(digits.trim_start_matches("0x"), 16)
        .map_err(|_| format!("`{raw}` is invalid; expected one hexadecimal byte, such as ff or 00"))
}

fn disc_id_value() -> clap::builder::PossibleValue {
    clap::builder::PossibleValue::new(rom_weaver_checksum::DISC_ID_ALGORITHM).hide(true)
}

/// One character that a file name can hold.
pub fn parse_replace_char(value: &str) -> std::result::Result<char, String> {
    let mut characters = value.chars();
    match (characters.next(), characters.next()) {
        (Some(character), None)
            if rom_weaver_core::FileNameRule::with_replacement(character).is_some() =>
        {
            Ok(character)
        }
        (Some(_), None) => Err("a file name cannot hold this character either".to_string()),
        _ => Err("pass one character, such as `_`".to_string()),
    }
}
