# ECM fixtures

`mixed-sectors.bin.ecm` covers every ECM record type: 40 literal bytes, mode 1 sectors, a mode 1 sector with a damaged byte (stored as literal bytes), mode 2 form 1 and form 2 sectors, and a trailing partial sector.

To regenerate it:

1. Build `bin2ecm`/`ecm2bin` from [ecm-tools](https://github.com/alucryd/ecm-tools) commit `2765930b` (Neill Corlett's ECM 1.03).
2. Run `python3 make-mixed-sectors-bin.py mixed-sectors.bin`.
3. Run `bin2ecm mixed-sectors.bin mixed-sectors.bin.ecm`.

`ecm2bin` decodes it to 23,519 bytes with MD5 `58839997221845e0db4184fffc7b65e9`, identical to `mixed-sectors.bin`. The tests in `tests/unit/ecm.rs` and the CLI's `format_coverage.rs` check the decoder against that output.
