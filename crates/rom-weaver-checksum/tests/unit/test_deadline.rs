use std::{io::Write, sync::mpsc, time::Duration};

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
            // Libtest captures `eprintln!` and abort discards the buffer, so write to stderr directly.
            let _ = writeln!(
                std::io::stderr(),
                "checksum helper hung in test {:?}; aborting the test process",
                std::thread::current().name()
            );
            std::process::abort()
        }
        Err(mpsc::RecvTimeoutError::Disconnected) => panic!("checksum helper panicked"),
    }
}
