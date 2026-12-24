/* 7z decoder for EmulatorJS cores. Rebuild with `mise exec -- node scripts/emulator-7z/build.mjs`. */
#include "Lzma2Dec.h"
#include "LzmaDec.h"
#include <stdint.h>

#define EXPORT(name) __attribute__((export_name(name)))
#define MAX_HEAP_END 0xffff0000ull
#define PROGRESS_STEP ((SizeT)1 << 20)

enum { METHOD_LZMA = 1, METHOD_LZMA2 = 2 };

extern unsigned char __heap_base;
static uintptr_t heap_top;

__attribute__((import_module("env"), import_name("progress"))) void progress(size_t done, size_t total);

EXPORT("reset") void heap_reset(void) { heap_top = 0; }

/* Memory comes back only through heap_reset. Returns 0 when memory cannot grow. */
EXPORT("alloc") void *heap_alloc(size_t size) {
  if (!heap_top)
    heap_top = ((uintptr_t)&__heap_base + 15) & ~(uintptr_t)15;
  uint64_t end = ((uint64_t)heap_top + size + 15) & ~(uint64_t)15;
  uint64_t available = (uint64_t)__builtin_wasm_memory_size(0) << 16;
  if (end > MAX_HEAP_END)
    return 0;
  if (end > available) {
    size_t pages = (size_t)((end - available + 65535) >> 16);
    if (__builtin_wasm_memory_grow(0, pages) == (size_t)-1)
      return 0;
  }
  void *block = (void *)heap_top;
  heap_top = (uintptr_t)end;
  return block;
}

static void *sdk_alloc(ISzAllocPtr self, size_t size) {
  (void)self;
  return heap_alloc(size);
}

static void sdk_free(ISzAllocPtr self, void *block) {
  (void)self;
  (void)block;
}

static const ISzAlloc allocator = {sdk_alloc, sdk_free};

static SRes init_decoder(CLzma2Dec *lzma2, int method, const Byte *props, unsigned props_size) {
  Lzma2Dec_CONSTRUCT(lzma2);
  if (method == METHOD_LZMA)
    return LzmaDec_AllocateProbs(&lzma2->decoder, props, props_size, &allocator);
  if (method == METHOD_LZMA2 && props_size == 1)
    return Lzma2Dec_AllocateProbs(lzma2, props[0], &allocator);
  return SZ_ERROR_UNSUPPORTED;
}

/* Uses target as the LZMA dictionary, so no window is copied. Returns 0 on success. */
EXPORT("decode")
int decode(int method, const Byte *props, unsigned props_size, const Byte *source, size_t source_size,
           Byte *target, size_t target_size) {
  CLzma2Dec lzma2;
  CLzmaDec *lzma = &lzma2.decoder;
  SRes result = init_decoder(&lzma2, method, props, props_size);
  if (result != SZ_OK)
    return result;
  lzma->dic = target;
  lzma->dicBufSize = target_size;
  if (method == METHOD_LZMA)
    LzmaDec_Init(lzma);
  else
    Lzma2Dec_Init(&lzma2);

  ELzmaStatus status = LZMA_STATUS_NOT_SPECIFIED;
  int is_last_step = 0;
  while (!is_last_step || lzma->dicPos != target_size) {
    SizeT start = lzma->dicPos;
    SizeT consumed = source_size;
    is_last_step = target_size - start <= PROGRESS_STEP;
    SizeT limit = is_last_step ? target_size : start + PROGRESS_STEP;
    ELzmaFinishMode finish = is_last_step ? LZMA_FINISH_END : LZMA_FINISH_ANY;
    result = method == METHOD_LZMA ? LzmaDec_DecodeToDic(lzma, limit, source, &consumed, finish, &status)
                                   : Lzma2Dec_DecodeToDic(&lzma2, limit, source, &consumed, finish, &status);
    if (result != SZ_OK)
      return result;
    source += consumed;
    source_size -= consumed;
    progress(lzma->dicPos, target_size);
    if (consumed == 0 && lzma->dicPos == start && start != target_size)
      return SZ_ERROR_INPUT_EOF;
  }
  /* LZMA streams may omit the end mark; LZMA2 streams always have one. */
  int is_finished = status == LZMA_STATUS_FINISHED_WITH_MARK ||
                    (method == METHOD_LZMA && status == LZMA_STATUS_MAYBE_FINISHED_WITHOUT_MARK);
  return is_finished && source_size == 0 ? SZ_OK : SZ_ERROR_DATA;
}

static uint32_t crc_tables[8][256];

static void fill_crc_tables(void) {
  for (uint32_t index = 0; index < 256; index++) {
    uint32_t value = index;
    for (int bit = 0; bit < 8; bit++)
      value = (value >> 1) ^ (0xEDB88320u & -(value & 1));
    crc_tables[0][index] = value;
  }
  for (int index = 0; index < 256; index++)
    for (int table = 1; table < 8; table++) {
      uint32_t previous = crc_tables[table - 1][index];
      crc_tables[table][index] = (previous >> 8) ^ crc_tables[0][previous & 255];
    }
}

/* CRC-32 that reads 8 bytes per step (slicing-by-8). */
EXPORT("crc") uint32_t crc32(const Byte *bytes, size_t size) {
  if (!crc_tables[0][1])
    fill_crc_tables();
  uint32_t crc = ~0u;
  for (; size >= 8; size -= 8, bytes += 8) {
    uint32_t low, high;
    __builtin_memcpy(&low, bytes, 4);
    __builtin_memcpy(&high, bytes + 4, 4);
    low ^= crc;
    crc = crc_tables[7][low & 255] ^ crc_tables[6][(low >> 8) & 255] ^ crc_tables[5][(low >> 16) & 255] ^
          crc_tables[4][low >> 24] ^ crc_tables[3][high & 255] ^ crc_tables[2][(high >> 8) & 255] ^
          crc_tables[1][(high >> 16) & 255] ^ crc_tables[0][high >> 24];
  }
  for (; size > 0; size--, bytes++)
    crc = (crc >> 8) ^ crc_tables[0][(crc ^ *bytes) & 255];
  return ~crc;
}
