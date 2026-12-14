# ECM fixtures

`mixed-sectors.bin.ecm` covers every ECM record type: 40 literal bytes, mode 1 sectors, a mode 1 sector with a damaged byte (stored as literal bytes), mode 2 form 1 and form 2 sectors, and a trailing partial sector.

`bin2ecm` from [ecm-tools](https://github.com/alucryd/ecm-tools) commit `2765930b` (Neill Corlett's ECM 1.03) encoded it from a generated image. The damaged mode 1 sector fails its EDC check, so `bin2ecm` stores it as literal bytes.

`ecm2bin` decodes it to 23,519 bytes with MD5 `58839997221845e0db4184fffc7b65e9`, identical to the image it was encoded from. The tests in `tests/unit/ecm.rs` and the CLI's `format_coverage.rs` check the decoder against that output.
