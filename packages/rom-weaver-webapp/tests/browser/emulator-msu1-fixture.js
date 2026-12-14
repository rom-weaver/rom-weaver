/** A LoROM homebrew cartridge that turns green when MSU-1 provides both data and playing audio. */
export const buildMsu1TestRom = () => {
  const rom = new Uint8Array(32 * 1024);
  rom.set([
    0x78,
    0x18,
    0xfb,
    0xe2,
    0x20, // SEI; CLC; XCE; SEP #$20
    0xa9,
    0x80,
    0x8d,
    0x00,
    0x21, // Force blank.
    0x9c,
    0x2c,
    0x21, // Disable background layers.
    0xad,
    0x01,
    0x20,
    0xc9,
    0x5a,
    0xd0,
    0x25, // Read MSU data ($2001) and branch to red if it differs.
    0xa9,
    0x01,
    0x8d,
    0x04,
    0x20,
    0x9c,
    0x05,
    0x20, // Select track 1.
    0xa9,
    0xff,
    0x8d,
    0x06,
    0x20, // Set MSU volume.
    0xa9,
    0x03,
    0x8d,
    0x07,
    0x20, // Play the track on loop.
    0xad,
    0x00,
    0x20,
    0x29,
    0x10,
    0xf0,
    0x0c, // Branch to red if the track did not start.
    0x9c,
    0x21,
    0x21,
    0xa9,
    0xe0,
    0x8d,
    0x22,
    0x21,
    0xa9,
    0x03,
    0x80,
    0x0a, // Green backdrop.
    0x9c,
    0x21,
    0x21,
    0xa9,
    0x1f,
    0x8d,
    0x22,
    0x21,
    0xa9,
    0x00, // Red backdrop.
    0x8d,
    0x22,
    0x21,
    0xa9,
    0x0f,
    0x8d,
    0x00,
    0x21,
    0x80,
    0xfe, // Unblank and loop.
  ]);
  rom.set(new TextEncoder().encode("MSU1 TEST            "), 0x7fc0);
  rom.set([0x20, 0, 5, 0, 1, 0x33], 0x7fd5); // LoROM, ROM only, 32 KiB, no SRAM, NTSC.
  const view = new DataView(rom.buffer);
  view.setUint16(0x7ffc, 0x8000, true);
  const checksum = (rom.reduce((sum, byte) => sum + byte, 0) + 0x1fe) & 0xffff;
  view.setUint16(0x7fdc, checksum ^ 0xffff, true);
  view.setUint16(0x7fde, checksum, true);
  return rom;
};

export const msu1TestData = Uint8Array.of(0x5a);

/** A valid PCM track with loop point zero and 1 second of stereo silence. */
export const buildMsu1TestTrack = () => {
  const track = new Uint8Array(8 + 44_100 * 4);
  track.set(new TextEncoder().encode("MSU1"));
  return track;
};
