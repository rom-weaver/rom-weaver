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

#[test]
fn n64_byte_order_names_the_order_it_read_and_the_order_it_wrote() {
    let temp = assert_fs::TempDir::new().expect("temp dir");
    let input = temp.path().join("game.z64");
    let mut rom = vec![0_u8; 0x1000];
    rom[..4].copy_from_slice(&[0x80, 0x37, 0x12, 0x40]);
    fs::write(&input, rom).expect("rom");
    for (to, extension, expected) in [
        (
            N64ByteOrderTarget::Z64,
            "z64",
            "ROM is already z64; copied unchanged",
        ),
        (
            N64ByteOrderTarget::V64,
            "v64",
            "converted N64 ROM from z64 to v64",
        ),
        (
            N64ByteOrderTarget::N64,
            "n64",
            "converted N64 ROM from z64 to n64",
        ),
    ] {
        let label = Arc::new(LastLabel::default());
        let app = CliApp::new(
            label.clone(),
            Arc::new(rom_weaver_core::NoninteractivePrompter),
            false,
            false,
            false,
        );
        let outcome = app.run_header(HeaderCommands::N64ByteOrder(N64ByteOrderCommand {
            input: input.clone(),
            output: temp.path().join("out").with_extension(extension),
            to,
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
        let label = label.0.lock().expect("label lock").clone();
        assert_eq!(outcome.exit_code, 0, "{label}");
        assert!(label.contains(expected), "{label}");
    }
}

/// A person at the prompt picks the ROM later. A listing with several is therefore no error.
#[test]
fn several_roms_in_an_archive_are_left_to_the_prompt() {
    let temp = assert_fs::TempDir::new().expect("temp dir");
    let archive = temp.path().join("roms.zip");
    let inputs: Vec<PathBuf> = ["a.gba", "b.gba"]
        .iter()
        .map(|name| {
            let path = temp.path().join(name);
            fs::write(&path, name).expect("rom");
            path
        })
        .collect();
    let context = OperationContext::new(
        ThreadBudget::Fixed(1),
        temp.path().to_path_buf(),
        Arc::new(rom_weaver_core::NoopProgressSink),
        rom_weaver_core::CancellationToken::new(),
    );
    rom_weaver_containers::ContainerRegistry::new()
        .find_creatable_by_name("zip")
        .expect("zip handler")
        .create(
            &rom_weaver_core::ContainerCreateRequest {
                rvz_block_size: None,
                archive_names: None,
                inputs,
                output: archive.clone(),
                format: "zip".to_string(),
                codec: None,
                level: None,
                parent: None,
                overwrite: false,
            },
            &context,
        )
        .expect("zip fixture");
    let judge = |interactive| {
        let app = CliApp::new(
            Arc::new(rom_weaver_core::NoopProgressSink),
            Arc::new(rom_weaver_core::NoninteractivePrompter),
            false,
            interactive,
            false,
        );
        app.require_one_rom_for_header(
            &archive,
            RomSelectionFlags {
                select: &[],
                no_extract: false,
                no_ignore: false,
            },
            &context,
        )
    };
    let error = judge(false)
        .map(|sole| sole.is_some())
        .expect_err("nothing can choose a ROM")
        .to_string();
    assert!(
        error.contains("a.gba") && error.contains("b.gba"),
        "{error}"
    );
    assert!(judge(true).expect("the prompt chooses").is_none());
}
