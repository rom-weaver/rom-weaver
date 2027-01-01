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

#[test]
fn a_gba_save_library_is_found_at_the_end_of_a_large_rom() {
    let temp = assert_fs::TempDir::new().expect("temp dir");
    let path = temp.path().join("game.gba");
    let mut rom = vec![0_u8; 2 * 1_048_576];
    rom[0x04..0xA0].copy_from_slice(&rom_weaver_checksum::rom_headers::GBA_NINTENDO_LOGO);
    rom[0xB2] = 0x96;
    let marker = rom.len() - 16;
    rom[marker..marker + 12].copy_from_slice(b"FLASH1M_V103");
    fs::write(&path, rom).expect("rom");
    let info = CliApp::read_rom_header(&path)
        .expect("readable")
        .expect("a header");
    assert_eq!(info.save_type.as_deref(), Some("Flash"));
}
