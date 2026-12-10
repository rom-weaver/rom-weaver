use super::rules::{Check, Condition, ReadValue, Scalar, Store};
use super::*;
use std::sync::Arc;

/// Registers one stored checksum: loading rejects a save whose value at `destination` differs from
/// `compute`, and every edit rewrites it. `when` limits both to the records that hold a checksum.
pub(super) fn stored_checksum(
    game: &mut GameDefinition,
    message: String,
    when: Option<Condition>,
    destination: Scalar,
    compute: impl Fn(&[u8]) -> i64 + Send + Sync + 'static,
) {
    let compute = Arc::new(compute);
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
