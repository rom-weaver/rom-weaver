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

fn disc_id_value() -> clap::builder::PossibleValue {
    clap::builder::PossibleValue::new(rom_weaver_checksum::DISC_ID_ALGORITHM).hide(true)
}
