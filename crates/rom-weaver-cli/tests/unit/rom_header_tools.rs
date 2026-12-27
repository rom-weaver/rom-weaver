use std::sync::Mutex;

use super::*;

#[derive(Default)]
struct LastLabel(Mutex<String>);

impl ProgressSink for LastLabel {
    fn emit(&self, event: rom_weaver_core::ProgressEvent) {
        *self.0.lock().expect("label lock") = event.label;
    }
}

/// `n64-byte-order` has no terminal form, so only a JSON host reaches it.
#[test]
fn n64_byte_order_dry_run_refuses_a_disc_sheet_like_the_real_run() {
    let temp = assert_fs::TempDir::new().expect("temp dir");
    let sheet = temp.path().join("game.cue");
    let track = "FILE \"game.bin\" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n";
    fs::write(&sheet, track).expect("sheet");
    fs::write(temp.path().join("game.bin"), [0; 2352]).expect("track");

    let outcome = |dry_run| {
        let label = Arc::new(LastLabel::default());
        let app = CliApp::new(
            label.clone(),
            Arc::new(rom_weaver_core::NoninteractivePrompter),
            false,
            false,
            false,
        );
        let command = Commands::Header(HeaderCommands::N64ByteOrder(N64ByteOrderCommand {
            input: sheet.clone(),
            output: temp.path().join("out.z64"),
            to: N64ByteOrderTarget::Z64,
            common: HeaderCommonArgs {
                select: Vec::new(),
                no_extract: false,
                no_ignore: false,
                threading: ThreadArgs {
                    threads: ThreadBudget::Fixed(1),
                },
                force: false,
            },
        }));
        let status = if dry_run {
            app.plan_dry_run(&command).expect("a plan")
        } else {
            let Commands::Header(command) = command else {
                unreachable!("a header command");
            };
            app.run_header(command)
        };
        let label = label.0.lock().expect("label lock").clone();
        (status.exit_code, label)
    };

    let real = outcome(false);
    assert!(real.1.contains("disc sheet"), "{}", real.1);
    assert_eq!(outcome(true), real);
}
