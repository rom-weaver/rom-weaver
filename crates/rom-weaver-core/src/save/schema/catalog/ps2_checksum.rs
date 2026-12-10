use super::rules::{Check, Condition, ReadValue, Scalar, Store};
use super::*;
use std::sync::Arc;

/// Where one stored checksum lives and when it applies.
pub(super) struct StoredChecksum {
    message: String,
    destination: Scalar,
    when: Option<Condition>,
}

impl StoredChecksum {
    /// A checksum stored at `destination` that applies to every record.
    pub(super) fn new(message: impl Into<String>, destination: Scalar) -> Self {
        Self {
            message: message.into(),
            destination,
            when: None,
        }
    }

    /// Limits the check and the rewrite to the records `condition` holds for.
    pub(super) fn when(mut self, condition: Condition) -> Self {
        self.when = Some(condition);
        self
    }
}

/// Registers one stored checksum: loading rejects a save whose value at the destination differs
/// from `compute`, and every edit rewrites it.
pub(super) fn stored_checksum(
    game: &mut GameDefinition,
    checksum: StoredChecksum,
    compute: impl Fn(&[u8]) -> i64 + Send + Sync + 'static,
) {
    let StoredChecksum {
        message,
        destination,
        when,
    } = checksum;
    let compute = Arc::new(compute);
    game.runtime.verifies_checksums = true;
    game.runtime.checks.push(Check {
        when: when.clone(),
        assert: Condition::new({
            let compute = compute.clone();
            let destination = destination.clone();
            move |bytes| Ok(destination.read(bytes)? == compute(bytes))
        }),
        code: "save_checksum".into(),
        message,
        section_id: None,
        warning: None,
    });
    game.runtime.after_edit.push(Store {
        when,
        destination,
        value: ReadValue::new(move |bytes| Ok(compute(bytes))),
    });
}

/// A checksum stored as `storage` at `offset`.
pub(super) fn at(offset: usize, storage: Storage) -> Scalar {
    Scalar {
        offset,
        storage,
        mask: None,
    }
}
