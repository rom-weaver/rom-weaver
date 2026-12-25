import os,struct,sys,random
def bcd(n): return ((n//10)<<4)|(n%10)
def mk(path,sectors,volume,audio):
    rnd=random.Random(7)
    pool=[ (rnd.randbytes(1024)+bytes([i%256])*1024) for i in range(512)]
    def sect(lba,data):
        m,s,f=(lba+150)//4500,((lba+150)//75)%60,(lba+150)%75
        return b"\0"+b"\xff"*10+b"\0"+bytes([bcd(m),bcd(s),bcd(f),2])+b"\0\0\x08\0\0\0\x08\0"+data+b"\0"*280
    pvd=bytearray(2048); pvd[0]=1; pvd[1:6]=b"CD001"; pvd[6]=1; pvd[8:40]=b"PLAYSTATION".ljust(32); pvd[40:72]=b"RWTEST".ljust(32)
    pvd[80:88]=struct.pack("<I",volume)+struct.pack(">I",volume)
    def rec(name,lba,size,flags):
        n=len(name); l=33+n+(1-n%2)
        r=bytearray(l); r[0]=l; r[2:10]=struct.pack("<I",lba)+struct.pack(">I",lba); r[10:18]=struct.pack("<I",size)+struct.pack(">I",size); r[25]=flags; r[28:32]=b"\1\0\0\1"; r[32]=n; r[33:33+n]=name; return bytes(r)
    pvd[128:132]=b"\0\x08\x08\0"
    root=rec(b"\0",18,2048,2); pvd[156:156+len(root)]=root
    d=root+rec(b"\1",18,2048,2)+rec(b"SYSTEM.CNF;1",19,68,0)
    cnf=b"BOOT = cdrom:\\SLUS_999.99;1\r\nTCB = 4\r\nEVENT = 10\r\nSTACK = 801FFFF0\r\n"
    d=bytearray(d.ljust(2048,b"\0"))
    with open(path+" (Track 1).bin","wb") as f:
        for l in range(sectors):
            if l==16: x=bytes(pvd)
            elif l==17: x=(b"\xffCD001\1").ljust(2048,b"\0")
            elif l==18: x=bytes(d)
            elif l==19: x=cnf.ljust(2048,b"\0")
            elif l<16: x=b"\0"*2048
            else: x=pool[(l*37)%512]
            if l>19: x=struct.pack("<I",l)+x[4:]
            f.write(sect(l,x))
    for t,n in enumerate(audio):
        with open(f"{path} (Track {t+2}).bin","wb") as f:
            blk=b"".join(struct.pack("<h",((i*97)%4001)-2000) for i in range(1176))
            for i in range(n): f.write(struct.pack("<I",i|1)+blk[4:])
    with open(path+".cue","w") as c:
        c.write(f'FILE "{os.path.basename(path)} (Track 1).bin" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n')
        for t,n in enumerate(audio): c.write(f'FILE "{os.path.basename(path)} (Track {t+2}).bin" BINARY\n  TRACK {t+2:02d} AUDIO\n    INDEX 00 00:00:00\n    INDEX 01 00:02:00\n')
    with open(path+" merged.bin","wb") as o:
        for i in range(len(audio)+1):
            with open(f"{path} (Track {i+1}).bin","rb") as f:
                while b:=f.read(1<<22): o.write(b)
name,s,v,*a=sys.argv[1:]
mk(name,int(s),int(v),[int(x) for x in a])
