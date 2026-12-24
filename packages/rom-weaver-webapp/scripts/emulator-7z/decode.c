/* 7z decoder for EmulatorJS cores. Rebuild with `node scripts/emulator-7z/build.mjs`. */
#include "Lzma2Dec.h"
#include "LzmaDec.h"
#include <stdint.h>
extern unsigned char __heap_base;
static uintptr_t top;
#define X(n) __attribute__((export_name(#n)))
X(reset) void reset(void) { top = 0; }
X(alloc) void *alloc_(size_t n) {
  if (!top)
    top = ((uintptr_t)&__heap_base + 15) & ~(uintptr_t)15;
  uint64_t end = ((uint64_t)top + n + 15) & ~(uint64_t)15;
  uint64_t have = (uint64_t)__builtin_wasm_memory_size(0) << 16;
  if (end > 0xffff0000ull)
    return 0;
  if (end > have && __builtin_wasm_memory_grow(0, (size_t)((end - have + 65535) >> 16)) == (size_t)-1)
    return 0;
  void *p = (void *)top;
  top = (uintptr_t)end;
  return p;
}
static void *sa(ISzAllocPtr p, size_t n) {
  (void)p;
  return alloc_(n);
}
static void sf(ISzAllocPtr p, void *a) {
  (void)p;
  (void)a;
}
static const ISzAlloc A = {sa, sf};
__attribute__((import_module("env"), import_name("progress"))) void progress(size_t done, size_t total);
#define STEP ((SizeT)1 << 20)
/* method: 1 LZMA, 2 LZMA2. Decodes straight into dst, so no window copy. Returns 0 on success. */
X(decode)
int decode(int method, const Byte *props, unsigned pn, const Byte *src, size_t sn, Byte *dst, size_t dn) {
  CLzma2Dec d2;
  CLzmaDec *d = &d2.decoder;
  SRes r;
  ELzmaStatus st = LZMA_STATUS_NOT_SPECIFIED;
  Lzma2Dec_CONSTRUCT(&d2);
  if (method == 1)
    r = LzmaDec_AllocateProbs(d, props, pn, &A);
  else if (method == 2 && pn == 1)
    r = Lzma2Dec_AllocateProbs(&d2, props[0], &A);
  else
    return SZ_ERROR_UNSUPPORTED;
  if (r)
    return r;
  d->dic = dst;
  d->dicBufSize = dn;
  if (method == 1)
    LzmaDec_Init(d);
  else
    Lzma2Dec_Init(&d2);
  for (;;) {
    SizeT before = d->dicPos, limit = dn - before > STEP ? before + STEP : dn, n = sn;
    ELzmaFinishMode f = limit == dn ? LZMA_FINISH_END : LZMA_FINISH_ANY;
    r = method == 1 ? LzmaDec_DecodeToDic(d, limit, src, &n, f, &st)
                    : Lzma2Dec_DecodeToDic(&d2, limit, src, &n, f, &st);
    if (r)
      return r;
    src += n;
    sn -= n;
    progress(d->dicPos, dn);
    if (d->dicPos == dn && f == LZMA_FINISH_END)
      break;
    if (!n && d->dicPos == before)
      return SZ_ERROR_INPUT_EOF;
  }
  return sn == 0 && (st == LZMA_STATUS_FINISHED_WITH_MARK ||
                     (method == 1 && st == LZMA_STATUS_MAYBE_FINISHED_WITHOUT_MARK))
             ? 0
             : SZ_ERROR_DATA;
}
static uint32_t t[8][256];
X(crc) uint32_t crc(const Byte *p, size_t n) {
  if (!t[0][1]) {
    for (uint32_t i = 0; i < 256; i++) {
      uint32_t c = i;
      for (int k = 0; k < 8; k++)
        c = c >> 1 ^ (0xEDB88320u & -(c & 1));
      t[0][i] = c;
    }
    for (int i = 0; i < 256; i++)
      for (int k = 1; k < 8; k++)
        t[k][i] = t[k - 1][i] >> 8 ^ t[0][t[k - 1][i] & 255];
  }
  uint32_t c = ~0u;
  for (; n >= 8; n -= 8, p += 8) {
    uint32_t a, b;
    __builtin_memcpy(&a, p, 4);
    __builtin_memcpy(&b, p + 4, 4);
    a ^= c;
    c = t[7][a & 255] ^ t[6][a >> 8 & 255] ^ t[5][a >> 16 & 255] ^ t[4][a >> 24] ^ t[3][b & 255] ^
        t[2][b >> 8 & 255] ^ t[1][b >> 16 & 255] ^ t[0][b >> 24];
  }
  while (n--)
    c = c >> 8 ^ t[0][(c ^ *p++) & 255];
  return ~c;
}
