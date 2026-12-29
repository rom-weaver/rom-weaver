//! `rom-weaver formats`: print what this build actually supports, straight from
//! the container registry, the patch registry, the compression metadata, and
//! the checksum registry. Native-only, like `completions`; it never enters the
//! shared `Commands` enum.

use crate::compression_planning::{CHD_CREATE_CODECS, fixed_block_codec};
use clap::builder::{PossibleValue, PossibleValuesParser};
use rom_weaver_app::compression_metadata;
use rom_weaver_checksum::supported_algorithms;
use rom_weaver_containers::container_format_metadata;
use rom_weaver_patches::PatchRegistry;
use serde_json::{Value, json};

/// Which codec-field a container format's codecs live under. The metadata keys
/// are webapp form-field names, so the mapping back to a format name is here.
const FORMAT_CODEC_FIELDS: &[(&str, &[&str])] = &[
    ("rvz", &["rvzCodec"]),
    ("7z", &["sevenZipCodec"]),
    ("zip", &["zipCodec"]),
];

pub(super) fn codecs_for_format(format: &str) -> Vec<&'static str> {
    let metadata = compression_metadata();
    // Z3DS has one fixed codec and so carries no codec field of its own.
    if format.eq_ignore_ascii_case("z3ds") {
        return vec![metadata.defaults.z3ds_codec];
    }
    if let Some(codec) = fixed_block_codec(format) {
        return vec![codec];
    }
    // The webapp's CHD fields omit codecs the CLI also accepts (`store`, `avhuff`).
    if format.eq_ignore_ascii_case("chd") {
        return CHD_CREATE_CODECS.to_vec();
    }
    webapp_field_codecs(format)
}

/// The codecs that the webapp's codec fields of `format` offer, each once.
fn webapp_field_codecs(format: &str) -> Vec<&'static str> {
    let metadata = compression_metadata();
    let fields = FORMAT_CODEC_FIELDS
        .iter()
        .filter(|(name, _)| name.eq_ignore_ascii_case(format))
        .flat_map(|(_, fields)| fields.iter());
    let mut codecs = Vec::new();
    for field in fields {
        let Some(entry) = metadata
            .codec_fields
            .iter()
            .find(|candidate| candidate.name == *field)
        else {
            continue;
        };
        for codec in entry.codecs {
            if !codecs.contains(codec) {
                codecs.push(*codec);
            }
        }
    }
    codecs
}

/// Accepts every container and patch format name in the registries, plus their
/// aliases, so an unknown name fails as an argument error that lists the real ones.
pub(crate) fn format_name_parser() -> PossibleValuesParser {
    let containers = container_format_metadata()
        .into_iter()
        .map(|format| (format.name, format.aliases));
    let patches = PatchRegistry::new()
        .handlers()
        .iter()
        .map(|handler| handler.descriptor())
        .map(|descriptor| (descriptor.name, descriptor.aliases))
        .collect::<Vec<_>>();
    containers
        .chain(patches)
        .map(|(name, aliases)| PossibleValue::new(name).aliases(aliases.iter().copied()))
        .collect::<Vec<_>>()
        .into()
}

fn names_format(entry: &Value, requested: &str) -> bool {
    entry["name"]
        .as_str()
        .into_iter()
        .chain(
            entry["aliases"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_str),
        )
        .any(|name| name.eq_ignore_ascii_case(requested))
}

/// The catalog, or with `format` the same object narrowed to that format and the
/// codecs it can be created with. Checksum algorithms belong to no one format, so
/// the narrowed object leaves them out.
pub(crate) fn report(format: Option<&str>) -> Value {
    let mut report = catalog();
    let Some(requested) = format else {
        return report;
    };
    for family in ["containers", "patches"] {
        if let Some(entries) = report[family].as_array_mut() {
            entries.retain(|entry| names_format(entry, requested));
        }
    }
    let used = report["containers"]
        .as_array()
        .into_iter()
        .flatten()
        .flat_map(|container| strings(container, "codecs"))
        .collect::<Vec<_>>();
    if let Some(codecs) = report["codecs"].as_array_mut() {
        codecs.retain(|codec| used.iter().any(|name| codec["name"] == name.as_str()));
    }
    if let Some(fields) = report.as_object_mut() {
        fields.remove("checksumAlgorithms");
    }
    report
}

fn catalog() -> Value {
    let containers = container_format_metadata()
        .into_iter()
        .map(|format| {
            json!({
                "name": format.name,
                "aliases": format.aliases,
                "extensions": format.extensions,
                "create": format.capabilities.create,
                "extract": format.capabilities.extract,
                "codecs": codecs_for_format(format.name),
            })
        })
        .collect::<Vec<_>>();
    let patches = PatchRegistry::new()
        .handlers()
        .iter()
        .map(|handler| {
            let descriptor = handler.descriptor();
            let capabilities = handler.capabilities();
            json!({
                "name": descriptor.name,
                "aliases": descriptor.aliases,
                "extensions": descriptor.extensions,
                "apply": capabilities.apply,
                "create": capabilities.create,
                "parse": capabilities.parse,
            })
        })
        .collect::<Vec<_>>();
    json!({
        "containers": containers,
        "patches": patches,
        "codecs": compression_metadata()
            .codecs
            .iter()
            .map(|codec| json!({
                "name": codec.name,
                "aliases": codec.aliases,
                "minLevel": codec.level.map(|level| level.min),
                "maxLevel": codec.level.map(|level| level.max),
            }))
            .collect::<Vec<_>>(),
        "checksumAlgorithms": supported_algorithms(),
    })
}

fn join(values: &[&str]) -> String {
    if values.is_empty() {
        return "-".to_string();
    }
    values.join(", ")
}

fn strings(value: &Value, key: &str) -> Vec<String> {
    value
        .get(key)
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(Value::as_str)
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default()
}

fn flags(value: &Value, keys: &[&str]) -> String {
    let set = keys
        .iter()
        .filter(|key| value.get(**key).and_then(Value::as_bool).unwrap_or(false))
        .copied()
        .collect::<Vec<_>>();
    join(&set)
}

fn codec_levels(codec: &Value) -> String {
    match (codec["minLevel"].as_i64(), codec["maxLevel"].as_i64()) {
        (Some(min), Some(max)) => format!("levels {min} to {max}"),
        _ => "no levels".to_string(),
    }
}

fn print_format_details(report: &Value) {
    for (family, title, operations) in [
        ("containers", "container format", &["create", "extract"][..]),
        ("patches", "patch format", &["apply", "create", "parse"][..]),
    ] {
        for format in report[family].as_array().into_iter().flatten() {
            let name = format["name"].as_str().unwrap_or("?");
            crate::stdout_output::write(format_args!(
                "{name} ({title})\n  operations: {}\n  extensions: {}\n",
                flags(format, operations),
                strings(format, "extensions").join(", ")
            ));
            let aliases = strings(format, "aliases");
            if !aliases.is_empty() {
                crate::stdout_output::write(format_args!("  aliases: {}\n", aliases.join(", ")));
            }
        }
    }
    let codecs = report["codecs"].as_array().map_or(&[][..], Vec::as_slice);
    if !codecs.is_empty() {
        crate::stdout_output::write(format_args!("  codecs:\n"));
    }
    for codec in codecs {
        crate::stdout_output::write(format_args!(
            "    {:<8} {}\n",
            codec["name"].as_str().unwrap_or("?"),
            codec_levels(codec)
        ));
    }
}

/// Print the report, narrowed to `format` when given. `json` mirrors the global
/// `--json` flag.
pub fn print_formats(format: Option<&str>, json_output: bool) {
    let report = report(format);
    if json_output {
        crate::stdout_output::write(format_args!(
            "{}\n",
            serde_json::to_string(&report).unwrap_or_else(|_| "{}".to_string())
        ));
        return;
    }
    if format.is_some() {
        print_format_details(&report);
        return;
    }
    crate::stdout_output::write(format_args!("Container formats\n"));
    for format in report
        .get("containers")
        .and_then(Value::as_array)
        .unwrap_or(&Vec::new())
    {
        let name = format.get("name").and_then(Value::as_str).unwrap_or("?");
        let extensions = strings(format, "extensions");
        let codecs = strings(format, "codecs");
        let extensions = extensions.iter().map(String::as_str).collect::<Vec<_>>();
        let codecs = codecs.iter().map(String::as_str).collect::<Vec<_>>();
        crate::stdout_output::write(format_args!(
            "  {name:<8} {:<18} extensions: {:<28} codecs: {}\n",
            flags(format, &["create", "extract"]),
            join(&extensions),
            join(&codecs)
        ));
    }
    crate::stdout_output::write(format_args!("\nPatch formats\n"));
    for format in report
        .get("patches")
        .and_then(Value::as_array)
        .unwrap_or(&Vec::new())
    {
        let name = format.get("name").and_then(Value::as_str).unwrap_or("?");
        let extensions = strings(format, "extensions");
        let extensions = extensions.iter().map(String::as_str).collect::<Vec<_>>();
        crate::stdout_output::write(format_args!(
            "  {name:<8} {:<22} extensions: {}\n",
            flags(format, &["apply", "create", "parse"]),
            join(&extensions)
        ));
    }
    crate::stdout_output::write(format_args!(
        "\nChecksum algorithms\n  {}\n",
        supported_algorithms().join(", ")
    ));
}
