/** Extracts and validates Neo Geo Pocket `.flash` bytes from Mednafen and EmulatorJS states. */
const NGP_FLASH_SCRIPT = `
        const readAscii = (bytes, start, length) =>
          String.fromCharCode(...bytes.subarray(start, start + length)).replace(/\\0.*$/, "");
        const isNgpFlashSave = (bytes) => {
          if (!bytes || bytes.length < 8) return false;
          const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
          const blocks = view.getUint16(2, true);
          if (view.getUint16(0, true) !== 0x0053 || blocks > 256 || view.getUint32(4, true) !== bytes.length) return false;
          let cursor = 8;
          for (let index = 0; index < blocks; index += 1) {
            if (cursor + 8 > bytes.length) return false;
            cursor += 8 + view.getUint16(cursor + 4, true);
            if (cursor > bytes.length) return false;
          }
          return cursor === bytes.length;
        };
        const findStateChunk = (state, view, wanted) => {
          for (let offset = 32; offset + 36 <= state.length; ) {
            const size = view.getUint32(offset + 32, true);
            const body = offset + 36;
            if (body + size > state.length) return null;
            if (readAscii(state, offset, 32) === wanted) return { body, end: body + size };
            offset = body + size;
          }
          return null;
        };
        const findChunkField = (state, view, chunk, wanted) => {
          for (let cursor = chunk.body; cursor + 5 <= chunk.end; ) {
            const nameLength = state[cursor];
            const valueOffset = cursor + 1 + nameLength;
            if (valueOffset + 4 > chunk.end) return null;
            const valueLength = view.getUint32(valueOffset, true);
            const valueStart = valueOffset + 4;
            if (valueStart + valueLength > chunk.end) return null;
            if (readAscii(state, cursor + 1, nameLength) === wanted) return state.slice(valueStart, valueStart + valueLength);
            cursor = valueStart + valueLength;
          }
          return null;
        };
        const extractMednafenFlash = (state) => {
          if (!state || state.length < 32 || readAscii(state, 0, 8) !== "MDFNSVST") return null;
          const view = new DataView(state.buffer, state.byteOffset, state.byteLength);
          const chunk = findStateChunk(state, view, "FLSH");
          const flash = chunk && findChunkField(state, view, chunk, "flashdata");
          return flash && isNgpFlashSave(flash) ? flash : null;
        };
        const extractNgpFlash = (state) => {
          if (!state || state.length < 8) return null;
          if (readAscii(state, 0, 7) !== "RASTATE") return extractMednafenFlash(state);
          const view = new DataView(state.buffer, state.byteOffset, state.byteLength);
          for (let offset = 8; offset + 8 <= state.length; ) {
            const tag = readAscii(state, offset, 4);
            const size = view.getUint32(offset + 4, true);
            const body = offset + 8;
            if (body + size > state.length) return null;
            if (tag === "MEM ") return extractMednafenFlash(state.subarray(body, body + size));
            offset = body + ((size + 3) & ~3);
          }
          return null;
        };`;

export { NGP_FLASH_SCRIPT };
