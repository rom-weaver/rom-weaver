set -eu
mkdir -p bench/files && cd bench/files
python3 ../mkps1.py small 1003 1000 303 401
python3 ../mkps1.py big 280001 280000 9001 8000
python3 ../mkgc.py gcbig.iso
python3 - <<'P'
import random
r=random.Random(3)
b=bytearray(r.randbytes(8<<20)); b[0xb2]=0x96; b[0xa0:0xac]=b"MADEUPGAME01"; b[0xbd]=(-(0x19+sum(b[0xa0:0xbd])))&0xff
open("small.gba","wb").write(b)
open("small.nes","wb").write(b"NES\x1a\x10\x10"+bytes(10)+r.randbytes(16*16384+16*8192))
P
