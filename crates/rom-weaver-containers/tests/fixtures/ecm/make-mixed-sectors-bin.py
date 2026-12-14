"""Build a small disc image mixing every ECM record type, with valid EDC/ECC (Corlett's algorithm)."""
import sys

ecc_f = [0] * 256
ecc_b = [0] * 256
edc_lut = [0] * 256
for i in range(256):
    j = ((i << 1) ^ (0x11D if i & 0x80 else 0)) & 0xFF
    ecc_f[i] = j
    ecc_b[i ^ j] = i
    e = i
    for _ in range(8):
        e = (e >> 1) ^ (0xD8018001 if e & 1 else 0)
    edc_lut[i] = e

def edc(data, e=0):
    for b in data:
        e = (e >> 8) ^ edc_lut[(e ^ b) & 0xFF]
    return e

def ecc_block(src, major_count, minor_count, major_mult, minor_inc):
    size = major_count * minor_count
    out = bytearray(major_count * 2)
    for major in range(major_count):
        index = (major >> 1) * major_mult + (major & 1)
        a = b = 0
        for _ in range(minor_count):
            t = src[index]
            index += minor_inc
            if index >= size:
                index -= size
            a ^= t; b ^= t
            a = ecc_f[a]
        a = ecc_b[ecc_f[a] ^ b]
        out[major] = a
        out[major + major_count] = a ^ b
    return out

def ecc(sector, zero_address):
    s = bytearray(sector)
    if zero_address:
        s[12:16] = b"\0\0\0\0"
    p = ecc_block(s[12:], 86, 24, 2, 86)
    s[0x81C:0x81C + 172] = p
    sector[0x81C:0x81C + 172] = p
    q = ecc_block(s[12:], 52, 43, 86, 88)
    sector[0x8C8:0x8C8 + 104] = q

SYNC = bytes([0] + [0xFF] * 10 + [0])

def pattern(seed, n):
    return bytearray((i * 7 + seed * 13) & 0xFF for i in range(n))

def bcd(v):
    return (v // 10) << 4 | v % 10

def address(lba):
    f = lba + 150
    return bytes([bcd(f // 4500), bcd(f // 75 % 60), bcd(f % 75)])

def mode1(lba):
    s = bytearray(2352)
    s[0:12] = SYNC; s[12:15] = address(lba); s[15] = 1
    s[16:0x810] = pattern(lba, 2048)
    s[0x810:0x814] = edc(s[0:0x810]).to_bytes(4, "little")
    ecc(s, False)
    return bytes(s)

def mode2(lba, form2, sub):
    s = bytearray(2352)
    s[0:12] = SYNC; s[12:15] = address(lba); s[15] = 2
    s[16:20] = sub; s[20:24] = sub
    if form2:
        s[24:0x92C] = pattern(lba, 2324)
        s[0x92C:0x930] = edc(s[16:0x92C]).to_bytes(4, "little")
    else:
        s[24:0x818] = pattern(lba, 2048)
        s[0x818:0x81C] = edc(s[16:0x818]).to_bytes(4, "little")
        ecc(s, True)
    return bytes(s)

out = bytearray()
out += b"leading raw bytes before the first sync\n"
lba = 0
for _ in range(3):
    out += mode1(lba); lba += 1
damaged = bytearray(mode1(lba)); damaged[100] ^= 0xFF; out += damaged; lba += 1
out += mode1(lba); lba += 1
for _ in range(2):
    out += mode2(lba, False, bytes([0, 0, 0x08, 0]))[16:]; lba += 1
for _ in range(2):
    out += mode2(lba, True, bytes([0, 0, 0x20, 0]))[16:]; lba += 1
out += mode1(lba); lba += 1
out += b"trailing partial sector"
open(sys.argv[1], "wb").write(out)
