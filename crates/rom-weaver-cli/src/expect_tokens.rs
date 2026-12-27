use super::*;

use std::collections::BTreeMap;

/// A single parsed `--expect-in`/`--expect-out`/`--assume-in` token.
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum ExpectToken {
    /// `algo=hex` - a trusted or expected checksum value.
    Checksum { algo: String, hex: String },
    /// `size=N` - an exact byte-length expectation.
    Size(u64),
    /// `min-size=N` - a minimum byte-length expectation.
    MinSize(u64),
}

/// The folded expectations from a token list: checksum map plus optional
/// size / minimum-size gates. `checksums` is deduplicated and conflict-checked.
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct ExpectSpec {
    pub checksums: BTreeMap<String, String>,
    pub size: Option<u64>,
    pub min_size: Option<u64>,
}

const CHECKSUM_TOKEN: &str = "ALGO=HEX, as in crc32=1234abcd";
const EXACT_TOKEN: &str = "ALGO=HEX or size=N";
const ANY_TOKEN: &str = "ALGO=HEX, size=N, or min-size=N";

fn parse_size_value(kind: &str, raw: &str) -> std::result::Result<u64, String> {
    raw.trim()
        .parse::<u64>()
        .map_err(|_| format!("`{kind}={raw}` is invalid; expected a non-negative byte count"))
}

/// Parse and validate one raw token. Shared by the clap `value_parser`
/// (early errors) and the handler-side folding parser below.
pub fn parse_expect_token(raw: &str) -> std::result::Result<ExpectToken, String> {
    parse_token(raw, ANY_TOKEN)
}

/// `syntax` names the token forms the caller's flag takes, for the error.
fn parse_token(raw: &str, syntax: &str) -> std::result::Result<ExpectToken, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(format!("token cannot be empty; expected {syntax}"));
    }
    let (key_raw, value_raw) = trimmed
        .split_once('=')
        .ok_or_else(|| format!("`{trimmed}` is invalid; expected {syntax}"))?;
    let key = key_raw.trim().to_ascii_lowercase();
    let value = value_raw.trim();
    match key.as_str() {
        "size" => Ok(ExpectToken::Size(parse_size_value("size", value)?)),
        "min-size" | "min_size" => Ok(ExpectToken::MinSize(parse_size_value("min-size", value)?)),
        "" => Err(format!(
            "`{trimmed}` is invalid; checksum algorithm is missing before `=`"
        )),
        algo => {
            let hex = value
                .strip_prefix("0x")
                .or_else(|| value.strip_prefix("0X"))
                .unwrap_or(value)
                .to_ascii_lowercase();
            if hex.is_empty() {
                return Err(format!(
                    "`{trimmed}` is invalid; checksum value is missing after `=`"
                ));
            }
            if !hex.bytes().all(|byte| byte.is_ascii_hexdigit()) {
                return Err(format!(
                    "`{trimmed}` is invalid; checksum must be hexadecimal"
                ));
            }
            let Some(expected_len) = rom_weaver_checksum::checksum_hex_len(algo) else {
                return Err(unsupported_checksum_algorithm_message(key_raw.trim()));
            };
            if hex.len() != expected_len {
                return Err(format!(
                    "`{trimmed}` is invalid; `{algo}` expects {expected_len} hex characters, got {}",
                    hex.len()
                ));
            }
            Ok(ExpectToken::Checksum {
                algo: algo.to_string(),
                hex,
            })
        }
    }
}

/// clap `value_parser` shim: validate a raw token and return it unchanged so
/// the raw string still round-trips to the handler for folding.
#[cfg(not(target_arch = "wasm32"))]
pub fn validate_expect_token(raw: &str) -> std::result::Result<String, String> {
    parse_expect_token(raw)?;
    Ok(raw.to_string())
}

/// [`validate_expect_token`] for a flag that takes a checksum or an exact size.
#[cfg(not(target_arch = "wasm32"))]
pub fn validate_exact_token(raw: &str) -> std::result::Result<String, String> {
    match parse_token(raw, EXACT_TOKEN)? {
        ExpectToken::MinSize(_) => Err(format!(
            "a minimum size is not accepted; expected {EXACT_TOKEN}"
        )),
        _ => Ok(raw.to_string()),
    }
}

/// [`validate_expect_token`] for a flag that takes checksums only.
#[cfg(not(target_arch = "wasm32"))]
pub fn validate_checksum_token(raw: &str) -> std::result::Result<String, String> {
    match parse_token(raw, CHECKSUM_TOKEN)? {
        ExpectToken::Checksum { .. } => Ok(raw.to_string()),
        _ => Err(format!("a size is not accepted; expected {CHECKSUM_TOKEN}")),
    }
}

/// Fold a token list into an [`ExpectSpec`]. When `allow_size` is false (the
/// `--expect-out` case), size/min-size tokens are rejected. Rejects duplicate
/// or conflicting values for the same algorithm and repeated size gates.
pub fn parse_expect_tokens(
    values: &[String],
    flag_name: &str,
    allow_size: bool,
) -> Result<ExpectSpec> {
    let syntax = if allow_size {
        ANY_TOKEN
    } else {
        CHECKSUM_TOKEN
    };
    fold_tokens(values, flag_name, allow_size, syntax)
}

fn fold_tokens(
    values: &[String],
    flag_name: &str,
    allow_size: bool,
    syntax: &str,
) -> Result<ExpectSpec> {
    let mut spec = ExpectSpec::default();
    for raw in values {
        let token = parse_token(raw, syntax)
            .map_err(|message| RomWeaverError::usage(format!("{flag_name} value {message}")))?;
        match token {
            ExpectToken::Checksum { algo, hex } => match spec.checksums.get(&algo) {
                Some(existing) if existing != &hex => {
                    return Err(RomWeaverError::usage(format!(
                        "{flag_name} provides conflicting values for `{algo}`"
                    )));
                }
                Some(_) => {}
                None => {
                    spec.checksums.insert(algo, hex);
                }
            },
            ExpectToken::Size(size) => {
                if !allow_size {
                    return Err(RomWeaverError::usage(format!(
                        "{flag_name} does not accept a size; expected {syntax}"
                    )));
                }
                if spec.size.is_some_and(|existing| existing != size) {
                    return Err(RomWeaverError::usage(format!(
                        "{flag_name} provides conflicting size expectations"
                    )));
                }
                spec.size = Some(size);
            }
            ExpectToken::MinSize(min_size) => {
                if !allow_size {
                    return Err(RomWeaverError::usage(format!(
                        "{flag_name} does not accept a size; expected {syntax}"
                    )));
                }
                if spec.min_size.is_some_and(|existing| existing != min_size) {
                    return Err(RomWeaverError::usage(format!(
                        "{flag_name} provides conflicting minimum-size expectations"
                    )));
                }
                spec.min_size = Some(min_size);
            }
        }
    }
    Ok(spec)
}

/// Parse one `--patch-input-check` / `--patch-output-check` value: a
/// comma-separable list of `ALGO=HEX` and `size=N` tokens (empty means none).
/// A declared chain state is exact, so `min-size=N` is rejected, as the
/// `patch apply --expect-in/--expect-out` flags reject it.
pub(crate) fn parse_patch_check_value(value: &str, flag_name: &str) -> Result<ExpectSpec> {
    let tokens: Vec<String> = value
        .split(',')
        .map(str::trim)
        .filter(|token| !token.is_empty())
        .map(str::to_owned)
        .collect();
    let spec = parse_exact_tokens(&tokens, flag_name)?;
    tracing::trace!(
        flag = flag_name,
        tokens = tokens.len(),
        size = ?spec.size,
        "parsed patch check value"
    );
    Ok(spec)
}

/// [`parse_expect_tokens`] for a flag that takes checksums and an exact `size=N`.
pub(crate) fn parse_exact_tokens(values: &[String], flag_name: &str) -> Result<ExpectSpec> {
    let spec = fold_tokens(values, flag_name, true, EXACT_TOKEN)?;
    if spec.min_size.is_some() {
        return Err(RomWeaverError::usage(format!(
            "{flag_name} does not accept min-size=N; use size=N for the exact byte length"
        )));
    }
    Ok(spec)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_checksum_size_and_min_size_tokens() {
        assert_eq!(
            parse_expect_token("crc32=1234ABCD").unwrap(),
            ExpectToken::Checksum {
                algo: "crc32".to_string(),
                hex: "1234abcd".to_string(),
            }
        );
        assert_eq!(
            parse_expect_token("crc32=0x1234abcd").unwrap(),
            ExpectToken::Checksum {
                algo: "crc32".to_string(),
                hex: "1234abcd".to_string(),
            }
        );
        assert_eq!(
            parse_expect_token("size=1048576").unwrap(),
            ExpectToken::Size(1_048_576)
        );
        assert_eq!(
            parse_expect_token("min-size=512").unwrap(),
            ExpectToken::MinSize(512)
        );
        assert_eq!(
            parse_expect_token("min_size=512").unwrap(),
            ExpectToken::MinSize(512)
        );
    }

    #[test]
    fn rejects_malformed_tokens() {
        assert!(parse_expect_token("").is_err());
        assert!(parse_expect_token("crc32").is_err());
        assert!(parse_expect_token("=abcd").is_err());
        assert!(parse_expect_token("crc32=").is_err());
        assert!(parse_expect_token("crc32=zzzz").is_err());
        assert!(
            parse_expect_token("crc32=12ab").is_err(),
            "wrong hex length"
        );
        assert!(
            parse_expect_token("nope=1234abcd").is_err(),
            "unknown algorithm"
        );
        assert!(parse_expect_token("size=-1").is_err());
        assert!(parse_expect_token("size=abc").is_err());
    }

    #[test]
    fn errors_name_only_the_token_forms_the_flag_takes() {
        let error = |result: Result<ExpectSpec>| result.unwrap_err().to_string();
        let bad = ["crc32".to_string()];
        let size = ["size=4".to_string()];
        for values in [&bad, &size] {
            let error = error(parse_expect_tokens(values, "--expect-out", false));
            assert!(
                error.contains("expected ALGO=HEX, as in crc32=1234abcd"),
                "{error}"
            );
            assert!(!error.contains("size=N"), "{error}");
        }
        let any = error(parse_expect_tokens(&bad, "--expect-in", true));
        assert!(any.contains("ALGO=HEX, size=N, or min-size=N"), "{any}");
        let exact = error(parse_patch_check_value("crc32", "--patch-input-check"));
        assert!(exact.contains("expected ALGO=HEX or size=N"), "{exact}");
        assert!(!exact.contains("min-size"), "{exact}");

        assert!(validate_checksum_token("crc32=1234abcd").is_ok());
        assert!(
            validate_checksum_token("size=4")
                .unwrap_err()
                .contains("expected ALGO=HEX")
        );
        assert!(validate_exact_token("size=4").is_ok());
        assert!(validate_exact_token("min-size=4").is_err());
    }

    #[test]
    fn folds_and_deduplicates_tokens() {
        let spec = parse_expect_tokens(
            &[
                "crc32=1234abcd".to_string(),
                "size=2048".to_string(),
                "min-size=1024".to_string(),
                "crc32=1234abcd".to_string(),
            ],
            "--expect-in",
            true,
        )
        .unwrap();
        assert_eq!(
            spec.checksums.get("crc32").map(String::as_str),
            Some("1234abcd")
        );
        assert_eq!(spec.size, Some(2048));
        assert_eq!(spec.min_size, Some(1024));
    }

    #[test]
    fn rejects_conflicts_and_disallowed_size() {
        assert!(
            parse_expect_tokens(
                &["crc32=1234abcd".to_string(), "crc32=deadbeef".to_string()],
                "--expect-in",
                true,
            )
            .is_err()
        );
        assert!(
            parse_expect_tokens(&["size=2048".to_string()], "--expect-out", false).is_err(),
            "--expect-out rejects size tokens"
        );
    }
}
