import struct,sys,os
# made-up GameCube disc: header, bi2, tiny apploader, 3 MB DOL, FST with N files, 1.46 GB
SIZE=1459978240
out=sys.argv[1]; N=int(sys.argv[2]) if len(sys.argv)>2 else 400
def rnd(n,seed):
    import random; return random.Random(seed).randbytes(n)
DOL=0x20000; dolsz=3*1024*1024; FST=DOL+dolsz+0x1000
names=b''; ents=[]
data0=FST+0x40000
each=((SIZE-data0)//N)//32768*32768
for i in range(N):
    ents.append((len(names),data0+i*each,each-5000)); names+=b'file%05d.bin\0'%i
fst=struct.pack('>III',0x01000000,0,N+1)+b''.join(struct.pack('>III',a,b,c) for a,b,c in ents)+names
head=bytearray(0x2440)
head[0:6]=b'GRWE01'; struct.pack_into('>I',head,0x1c,0xC2339F3D); head[0x20:0x20+9]=b'Made up 1'
struct.pack_into('>IIII',head,0x420,DOL,FST,len(fst),len(fst))
dol=bytearray(rnd(dolsz,1)); dol[:0x100]=bytes(0x100)
struct.pack_into('>I',dol,0,0x100); struct.pack_into('>I',dol,0x48,0x80003100); struct.pack_into('>I',dol,0x90,dolsz-0x100); struct.pack_into('>I',dol,0xe0,0x80003100)
app=bytearray(0x2000); app[0:10]=b'2026/12/25'; struct.pack_into('>III',app,0x10,0x81200000,0x1000,0)
with open(out,'wb') as f:
    f.write(head); f.write(app); f.seek(DOL); f.write(dol); f.seek(FST); f.write(fst)
    blk=rnd(1<<20,7); txt=(b'text that packs well %08d ' *40000)[:1<<20] if False else b'compressible-data '*58254
    for i,(n,o,l) in enumerate(ents):
        f.seek(o); left=l; k=0
        while left>0:
            b=(struct.pack('>IQ',k,o)+(blk if (k+i)%3 else txt))[:min(left,1<<20)]
            f.write(b); left-=len(b); k+=1
    f.truncate(SIZE)
