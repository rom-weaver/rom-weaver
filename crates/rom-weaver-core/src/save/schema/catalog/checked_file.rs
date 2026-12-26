//! Shared runtime for Game Tools Collection ports whose save is one plain file.
//! The file has a signature and hand-written integrity values.
//! Each [`Sum`] is verified when the file is recognized or parsed.
//! Each [`Sum`] is rewritten after every edit.

use std::sync::Arc;

use super::super::rules::{Check, Condition, ReadValue, Scalar, Store};
use super::*;

type Compute = Arc<dyn Fn(&[u8]) -> i64 + Send + Sync>;

/// One stored integrity value: `compute` over the file MUST equal the `storage` value at `offset`.
#[derive(Clone)]
pub(super) struct Sum {
    pub offset: usize,
    pub storage: Storage,
    pub compute: Compute,
}

impl Sum {
    pub(super) fn new(
        offset: usize,
        storage: Storage,
        compute: impl Fn(&[u8]) -> i64 + Send + Sync + 'static,
    ) -> Self {
        Self {
            offset,
            storage,
            compute: Arc::new(compute),
        }
    }

    fn scalar(&self) -> Scalar {
        Scalar {
            offset: self.offset,
            storage: self.storage,
            mask: None,
        }
    }

    fn holds(&self, bytes: &[u8]) -> Result<bool> {
        Ok(self.scalar().read(bytes)? == (self.compute)(bytes))
    }
}

/// A runtime for a file with neither signature nor integrity values: only the caller's choice of
/// game identifies it.
pub(super) fn unsigned_runtime(code: &str, label: &str) -> runtime::Runtime {
    runtime(code, label, |_| true, Vec::new())
}

/// A runtime that recognizes the file by `signature` and every sum, and refreshes the sums after
/// an edit. `code` names the failing check and `label` the game in its message.
pub(super) fn runtime(
    code: &str,
    label: &str,
    signature: impl Fn(&[u8]) -> bool + Send + Sync + 'static,
    sums: Vec<Sum>,
) -> runtime::Runtime {
    let has_sums = !sums.is_empty();
    let verified = sums.clone();
    let check = Check {
        when: None,
        assert: Condition::new(move |bytes| {
            if !signature(bytes) {
                return Ok(false);
            }
            for sum in &verified {
                if !sum.holds(bytes)? {
                    return Ok(false);
                }
            }
            Ok(true)
        }),
        code: format!("{code}_checksum"),
        message: format!("the {label} save has no valid signature and checksum"),
        section_id: None,
        warning: None,
    };
    let after_edit = sums
        .into_iter()
        .map(|sum| Store {
            when: None,
            destination: sum.scalar(),
            value: ReadValue::new(move |bytes| Ok((sum.compute)(bytes))),
        })
        .collect();
    runtime::Runtime {
        verifies_checksums: has_sums,
        recognition: Some(runtime::Recognition {
            checks: vec![check.clone()],
            reasons: vec![
                SaveRecognitionReason::ChecksumValid,
                SaveRecognitionReason::SignatureValid,
            ],
            confidence: SaveRecognitionConfidence::High,
            incomplete_confidence: None,
            selected_reason: true,
            empty_top_level_reasons: false,
        }),
        checks: vec![check],
        after_edit,
        ..Default::default()
    }
}

#[cfg(test)]
pub(super) mod test_support {
    use super::*;

    /// Applies `edits` to the first game's save with that game selected; no edits returns the input.
    pub(in crate::save) fn apply(
        schemas: fn() -> Vec<SchemaSaveHandler>,
        bytes: &[u8],
        edits: &[(&str, SaveValue)],
    ) -> Result<Vec<u8>> {
        let (_, identity) = test_handler(schemas, 0);
        let input = SaveDetectionInput {
            bytes: bytes.to_vec(),
            selected_game: Some(identity.id),
            rom_sha1: None,
        };
        test_run(schemas, 0, &input, edits)
    }

    /// Asserts the contract every plain-file port shares.
    /// A no-edit round trip is byte-identical.
    /// Every size change, garbage, and a flipped checksum byte are rejected.
    /// Each edit changes only its field bytes plus the checksum bytes.
    /// `checksums` lists each stored value as `(offset, length)`.
    pub(in crate::save) fn assert_contract(
        schemas: fn() -> Vec<SchemaSaveHandler>,
        valid: &[u8],
        checksums: &[(usize, usize)],
        edits: &[(&str, SaveValue, std::ops::Range<usize>)],
    ) {
        assert_contract_inner(Contract {
            schemas,
            valid,
            checksums,
            edits,
            signed: true,
        });
    }

    /// Like [`assert_contract`] for a file with no signature.
    /// Garbage of the right size is accepted once the game is selected.
    pub(in crate::save) fn assert_unsigned_contract(
        schemas: fn() -> Vec<SchemaSaveHandler>,
        valid: &[u8],
        checksums: &[(usize, usize)],
        edits: &[(&str, SaveValue, std::ops::Range<usize>)],
    ) {
        assert_contract_inner(Contract {
            schemas,
            valid,
            checksums,
            edits,
            signed: false,
        });
    }

    /// Asserts that a selected save of one repeated byte is refused.
    pub(in crate::save) fn assert_refuses_blank(
        schemas: fn() -> Vec<SchemaSaveHandler>,
        size: usize,
    ) {
        for fill in [0x00, 0xff, 0xa5] {
            assert!(
                apply(schemas, &vec![fill; size], &[]).is_err(),
                "fill {fill:#x}"
            );
        }
    }

    struct Contract<'a> {
        schemas: fn() -> Vec<SchemaSaveHandler>,
        valid: &'a [u8],
        checksums: &'a [(usize, usize)],
        edits: &'a [(&'a str, SaveValue, std::ops::Range<usize>)],
        signed: bool,
    }

    fn assert_contract_inner(contract: Contract) {
        let Contract {
            schemas,
            valid,
            checksums,
            edits,
            signed,
        } = contract;
        assert_eq!(apply(schemas, valid, &[]).expect("no-edit apply"), valid);
        let mut short = valid.to_vec();
        short.pop();
        assert!(apply(schemas, &short, &[]).is_err(), "short input");
        let mut long = valid.to_vec();
        long.push(0);
        assert!(apply(schemas, &long, &[]).is_err(), "long input");
        if signed {
            assert!(
                apply(schemas, &vec![0x5a; valid.len()], &[]).is_err(),
                "garbage"
            );
        }
        for (start, _) in checksums {
            let mut bad = valid.to_vec();
            bad[*start] ^= 1;
            assert!(
                apply(schemas, &bad, &[]).is_err(),
                "bad checksum {start:#x}"
            );
        }
        for (field, value, range) in edits {
            let out = apply(schemas, valid, &[(*field, value.clone())]).expect(field);
            assert_ne!(out, valid, "{field} changed nothing");
            for (index, (before, after)) in valid.iter().zip(&out).enumerate() {
                let allowed = range.contains(&index)
                    || checksums
                        .iter()
                        .any(|(start, length)| (*start..start + length).contains(&index));
                assert!(
                    allowed || before == after,
                    "{field} touched byte {index:#x}"
                );
            }
        }
    }
}

#[cfg(test)]
mod integrity_label_tests {
    use super::*;

    fn integrity_state(runtime: runtime::Runtime, bytes: Vec<u8>) -> SaveDocument {
        let mut game = GameDefinition::new("demo".into(), "Demo".into(), "test".into(), 4);
        game.fields = vec![FieldDefinition::new(
            "value".into(),
            "Value".into(),
            0,
            Storage::U8,
        )];
        game.runtime = runtime;
        let handler = SchemaSaveHandler::new(game, BTreeMap::new()).unwrap();
        let identity = handler.definitions().remove(0).identity;
        let input = SaveDetectionInput {
            bytes,
            selected_game: Some(identity.id.clone()),
            rom_sha1: None,
        };
        handler.parse(&input, &identity).unwrap()
    }

    #[test]
    fn a_verified_sum_reports_valid() {
        let sum = Sum::new(3, Storage::U8, |bytes| i64::from(bytes[0] + bytes[1]));
        let document = integrity_state(
            runtime("demo", "Demo", |_| true, vec![sum]),
            vec![1, 2, 0, 3],
        );
        assert_eq!(document.integrity.state, SaveIntegrityState::Valid);
        assert!(document.integrity.issues.is_empty());
        assert!(document.warnings.is_empty());
    }

    #[test]
    fn a_plausibility_only_check_still_reports_checksums_absent() {
        let document = integrity_state(unsigned_runtime("demo", "Demo"), vec![0; 4]);
        assert_eq!(
            document.integrity.state,
            SaveIntegrityState::ValidWithWarnings
        );
        assert_eq!(document.integrity.issues[0].code, "checksums_absent");
    }
}
