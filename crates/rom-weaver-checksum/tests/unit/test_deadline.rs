use std::{sync::mpsc, time::Duration};

/// Mutated loops can spin forever. A body that outlives the deadline aborts the whole test
/// process, so a proptest cannot retry or shrink a hung case.
pub(crate) fn within_deadline<T: Send + 'static>(body: impl FnOnce() -> T + Send + 'static) -> T {
    let (done, finished) = mpsc::channel();
    std::thread::spawn(move || {
        let _ = done.send(body());
    });
    match finished.recv_timeout(Duration::from_secs(60)) {
        Ok(value) => value,
        Err(mpsc::RecvTimeoutError::Timeout) => {
            eprintln!("checksum helper hung; aborting the test process");
            std::process::abort()
        }
        Err(mpsc::RecvTimeoutError::Disconnected) => panic!("checksum helper panicked"),
    }
}
