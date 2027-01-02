// Zstandard for the browser page, as rom-weaver-zstd.wasm (build-zstd.mjs). It packs and unpacks save states a part at a
// time. The app module would need its threads, its files and far more memory for the same work.

#include <stdlib.h>
#include <zstd.h>

#define EXPORT(name) __attribute__((export_name(#name))) name

enum { PART_BYTES = 1 << 20 };

static ZSTD_CCtx *compressor;
static ZSTD_DCtx *decompressor;
static ZSTD_inBuffer input;
static ZSTD_outBuffer output;
static char input_part[PART_BYTES];
static char output_part[PART_BYTES];

static int finish(size_t result) { return ZSTD_isError(result) ? -1 : result != 0; }

static void reset_buffers(void) {
  input = (ZSTD_inBuffer){input_part, 0, 0};
  output = (ZSTD_outBuffer){output_part, PART_BYTES, 0};
}

int EXPORT(part_bytes)(void) { return PART_BYTES; }
char *EXPORT(input_address)(void) { return input_part; }
char *EXPORT(output_address)(void) { return output_part; }

// The size goes into the frame, so that unpacking can make room for it at once. Returns 0, or -1 without memory.
int EXPORT(start_packing)(int level, double size) {
  reset_buffers();
  if (!compressor) compressor = ZSTD_createCCtx();
  if (!compressor) return -1;
  ZSTD_CCtx_reset(compressor, ZSTD_reset_session_and_parameters);
  if (ZSTD_isError(ZSTD_CCtx_setParameter(compressor, ZSTD_c_compressionLevel, level)) ||
      ZSTD_isError(ZSTD_CCtx_setParameter(compressor, ZSTD_c_checksumFlag, 1)) ||
      ZSTD_isError(ZSTD_CCtx_setPledgedSrcSize(compressor, (unsigned long long)size)))
    return -1;
  return 0;
}

int EXPORT(start_unpacking)(void) {
  reset_buffers();
  if (!decompressor) decompressor = ZSTD_createDCtx();
  if (!decompressor) return -1;
  ZSTD_DCtx_reset(decompressor, ZSTD_reset_session_only);
  return 0;
}

// The unpacked size that the frame's first part states, or -1 when it states none.
double EXPORT(unpacked_size)(int length) {
  unsigned long long size = ZSTD_getFrameContentSize(input_part, (size_t)length);
  return size == ZSTD_CONTENTSIZE_UNKNOWN || size == ZSTD_CONTENTSIZE_ERROR ? -1 : (double)size;
}

// Hands over `length` bytes at `input_address`. Call a step until `input_left` is 0 and its output is not full.
void EXPORT(feed)(int length) {
  input.size = (size_t)length;
  input.pos = 0;
}

int EXPORT(input_left)(void) { return (int)(input.size - input.pos); }
int EXPORT(output_bytes)(void) { return (int)output.pos; }

// A step fills the output part from its start. Returns 1 while the frame goes on, 0 at its end, -1 for an error.
int EXPORT(pack_step)(int is_last) {
  output.pos = 0;
  return finish(ZSTD_compressStream2(compressor, &output, &input, is_last ? ZSTD_e_end : ZSTD_e_continue));
}

int EXPORT(unpack_step)(void) {
  output.pos = 0;
  return finish(ZSTD_decompressStream(decompressor, &output, &input));
}
