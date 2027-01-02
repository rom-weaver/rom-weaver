//! The hang guard of the patches and containers unit suites.

use std::{
    io::{self, Write as _},
    sync::mpsc,
    time::Duration,
};

/// Ends the test process when it is not dropped within `limit`. A loop that stops advancing would
/// hang its test thread. Enough hung threads would keep every later test from starting.
pub(crate) struct Deadline {
    /// Dropping it disconnects the channel, which ends the wait.
    _finished: mpsc::Sender<()>,
}

impl Deadline {
    pub(crate) fn start(work: &'static str, limit: Duration) -> Self {
        let (finished, wait) = mpsc::channel();
        let test = std::thread::current()
            .name()
            .unwrap_or("<unnamed>")
            .to_owned();
        std::thread::spawn(move || {
            if wait.recv_timeout(limit) == Err(mpsc::RecvTimeoutError::Timeout) {
                // Written to the real stderr: libtest captures `eprintln!` and the exit discards it.
                let _ = writeln!(
                    io::stderr(),
                    "test `{test}`: {work} did not finish within {limit:?}"
                );
                std::process::exit(101);
            }
        });
        Self {
            _finished: finished,
        }
    }
}
