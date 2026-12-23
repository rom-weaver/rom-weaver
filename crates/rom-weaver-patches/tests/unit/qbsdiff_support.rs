use rom_weaver_core::ThreadCapability;

use super::qbsdiff_thread_capability;

#[test]
fn only_targets_above_256_kib_may_run_in_parallel() {
    const LIMIT: usize = 256 * 1024;
    assert_eq!(
        qbsdiff_thread_capability(0),
        ThreadCapability::single_threaded()
    );
    assert_eq!(
        qbsdiff_thread_capability(1281),
        ThreadCapability::single_threaded()
    );
    assert_eq!(
        qbsdiff_thread_capability(LIMIT),
        ThreadCapability::single_threaded()
    );
    assert_eq!(
        qbsdiff_thread_capability(LIMIT + 1),
        ThreadCapability::parallel(None)
    );
}
