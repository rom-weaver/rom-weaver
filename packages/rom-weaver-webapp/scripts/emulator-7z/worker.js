/**
 * Drop-in worker for EmulatorJS's `extract7z.js`, speaking the same messages:
 * 2 a file, 4 progress, 1 done. It adds 0 for failure. It reads Copy, LZMA, and
 * LZMA2 archives with one coder per folder and rejects everything else, which
 * sends the caller to the stock extractor. `build.mjs` embeds the decoder.
 */
(() => {
  const wasm = Uint8Array.from(atob("@@WASM@@"), (c) => c.charCodeAt(0));
  const x = new WebAssembly.Instance(new WebAssembly.Module(wasm), {
    env: { progress: (current, total) => postMessage({ current: current >>> 0, t: 4, total: total >>> 0 }) },
  }).exports;
  const heap = () => new Uint8Array(x.memory.buffer);
  const fail = (m) => {
    throw new Error("7z: " + m);
  };
  const alloc = (n) => x.alloc(n) >>> 0 || fail("out of memory");
  const put = (b) => {
    const p = alloc(b.length || 1);
    heap().set(b, p);
    return p;
  };
  const reader = (b) => {
    let p = 0;
    const u8 = () => (p < b.length ? b[p++] : fail("truncated header"));
    const u32 = () => (u8() | (u8() << 8) | (u8() << 16) | (u8() << 24)) >>> 0;
    const num = () => {
      const f = u8();
      let m = 128,
        v = 0;
      for (let i = 0; i < 8; i++, m >>= 1) {
        if (!(f & m)) return v + (f & (m - 1)) * 2 ** (8 * i);
        v += u8() * 2 ** (8 * i);
      }
      return v;
    };
    const bits = (n) => {
      const o = [];
      let c = 0,
        m = 0;
      for (let i = 0; i < n; i++) {
        if (!m) {
          c = u8();
          m = 128;
        }
        o.push(!!(c & m));
        m >>= 1;
      }
      return o;
    };
    const take = (n) => {
      if (p + n > b.length) fail("truncated header");
      p += n;
      return b.subarray(p - n, p);
    };
    return { u8, u32, num, bits, take, optBits: (n) => (u8() ? Array(n).fill(true) : bits(n)) };
  };
  const digests = (r, n) => r.optBits(n).map((d) => (d ? r.u32() : null));
  const streams = (r) => {
    const s = { packPos: 0, packs: [], folders: [], subs: null };
    let id = r.num();
    if (id === 6) {
      s.packPos = r.num();
      const n = r.num();
      for (id = r.num(); id; id = r.num()) {
        if (id === 9) for (let i = 0; i < n; i++) s.packs.push(r.num());
        else if (id === 10) digests(r, n);
        else fail("pack info");
      }
      id = r.num();
    }
    if (id === 7) {
      if (r.num() !== 11) fail("folder");
      const n = r.num();
      if (r.u8()) fail("external");
      for (let i = 0; i < n; i++) {
        if (r.num() !== 1) fail("unsupported coder chain");
        const f = r.u8();
        if (f & 0x90) fail("unsupported coder");
        const m = [...r.take(f & 15)].map((v) => v.toString(16).padStart(2, "0")).join("");
        s.folders.push({ method: m, props: f & 32 ? r.take(r.num()) : new Uint8Array(0), size: 0, crc: null });
      }
      if (r.num() !== 12) fail("unpack size");
      for (const f of s.folders) f.size = r.num();
      for (id = r.num(); id; id = r.num()) {
        if (id !== 10) fail("folder info");
        digests(r, n).forEach((c, i) => {
          s.folders[i].crc = c;
        });
      }
      id = r.num();
    }
    const F = s.folders;
    let counts = F.map(() => 1),
      sizes = null,
      crcs = null;
    if (id === 8) {
      id = r.num();
      if (id === 13) {
        counts = F.map(() => r.num());
        id = r.num();
      }
      sizes = F.map((f, i) => {
        const o = [];
        let left = f.size;
        if (counts[i]) {
          for (let k = 1; k < counts[i]; k++) {
            const v = id === 9 ? r.num() : fail("sizes");
            o.push(v);
            left -= v;
          }
          if (left < 0) fail("sizes");
          o.push(left);
        }
        return o;
      });
      if (id === 9) id = r.num();
      crcs = F.map((f, i) => (counts[i] === 1 && f.crc !== null ? [f.crc] : Array(counts[i]).fill(null)));
      const need = [];
      F.forEach((f, i) => {
        if (!(counts[i] === 1 && f.crc !== null)) for (let k = 0; k < counts[i]; k++) need.push([i, k]);
      });
      while (id) {
        if (id !== 10) fail("substreams");
        digests(r, need.length).forEach((c, j) => {
          crcs[need[j][0]][need[j][1]] = c;
        });
        id = r.num();
      }
      id = r.num();
    }
    s.subs = F.map((f, i) =>
      sizes ? sizes[i].map((size, k) => ({ size, crc: crcs[i][k] })) : [{ size: f.size, crc: f.crc }],
    );
    if (id) fail("streams");
    return s;
  };
  const unpack = (b, s, i) => {
    const f = s.folders[i];
    let at = 32 + s.packPos;
    for (let k = 0; k < i; k++) at += s.packs[k];
    const src = b.subarray(at, at + s.packs[i]);
    if (src.length !== s.packs[i]) fail("truncated data");
    if (f.method === "00") return put(src);
    const m = f.method === "030101" ? 1 : f.method === "21" ? 2 : fail("unsupported method " + f.method);
    const sp = put(src),
      pp = put(f.props),
      dp = alloc(f.size || 1);
    if (x.decode(m, pp, f.props.length, sp, src.length, dp, f.size)) fail("corrupt data");
    return dp;
  };
  const check = (p, n, c) => {
    if (c !== null && x.crc(p, n) >>> 0 !== c) fail("CRC mismatch");
  };
  const extract = (b, emit) => {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength),
      q = (o) => v.getUint32(o, true) + v.getUint32(o + 4, true) * 2 ** 32;
    let h = b.subarray(32 + q(12), 32 + q(12) + q(20));
    if (h.length !== q(20)) fail("truncated");
    if (!h.length) return;
    check(put(h), h.length, v.getUint32(28, true));
    let r = reader(h),
      id = r.num();
    while (id === 23) {
      const s = streams(r),
        p = unpack(b, s, 0),
        n = s.folders[0].size;
      check(p, n, s.folders[0].crc);
      h = heap().slice(p, p + n);
      r = reader(h);
      id = r.num();
    }
    if (id !== 1) fail("header");
    id = r.num();
    let s = { folders: [], subs: [] };
    if (id === 4) {
      s = streams(r);
      id = r.num();
    }
    if (id !== 5) fail("files");
    const n = r.num();
    let names = [],
      empty = Array(n).fill(false),
      emptyFile = [];
    for (id = r.num(); id; id = r.num()) {
      const size = r.num(),
        d = reader(r.take(size));
      if (id === 17) {
        if (d.u8()) fail("external");
        const w = new TextDecoder("utf-16le").decode(d.take(size - 1));
        names = w.split("\0");
      } else if (id === 14) empty = d.bits(n);
      else if (id === 15) emptyFile = d.bits(empty.filter(Boolean).length);
    }
    const out = [];
    let e = 0,
      files = [];
    for (let i = 0; i < n; i++)
      if (empty[i]) {
        if (emptyFile[e++]) out.push([names[i], new Uint8Array(0)]);
      } else files.push(names[i]);
    let j = 0;
    s.folders.forEach((f, i) => {
      x.reset();
      let p = unpack(b, s, i);
      for (const u of s.subs[i]) {
        check(p, u.size, u.crc);
        emit(files[j++], heap().slice(p, p + u.size));
        p += u.size;
      }
    });
    for (const [a, d] of out) emit(a, d);
  };
  // Emit only after every CRC passed, so a failed archive reaches the fallback with nothing delivered.
  self.onmessage = (event) => {
    try {
      const files = [];
      extract(event.data, (file, data) => files.push({ data, file, size: data.length, t: 2 }));
      for (const file of files) postMessage(file, [file.data.buffer]);
      postMessage({ t: 1 });
    } catch (error) {
      postMessage({ error: String(error?.message ?? error), t: 0 });
    }
    close();
  };
})();
