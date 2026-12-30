/** Reads the LEB128 number at `at`. */
const readNumber = (bytes, at) => {
  let value = 0;
  let scale = 1;
  let next = at;
  while (bytes[next] >= 0x80) {
    value += (bytes[next] - 0x80) * scale;
    scale *= 0x80;
    next += 1;
  }
  return { next: next + 1, value: value + bytes[next] * scale };
};

/** Reads the numbers and names of a wasm binary in order, from `start`. */
const createReader = (bytes, start) => {
  let at = start;
  const number = () => {
    const { next, value } = readNumber(bytes, at);
    at = next;
    return value;
  };
  const text = () => {
    const end = number() + at;
    const value = new TextDecoder().decode(bytes.slice(at, end));
    at = end;
    return value;
  };
  return {
    number,
    position: () => at,
    seek: (next) => {
      at = next;
    },
    text,
  };
};

const skipLimits = (reader) => {
  const hasMaximum = reader.number() % 2 === 1;
  reader.number();
  if (hasMaximum) reader.number();
};

const skipImport = (reader, kind) => {
  if (kind === 0) reader.number();
  else if (kind === 2) skipLimits(reader);
  else if (kind === 1) {
    reader.seek(reader.position() + 1);
    skipLimits(reader);
  } else reader.seek(reader.position() + 2);
};

/** Reads the import section and counts its functions. */
const countImportedFunctions = (reader) => {
  let count = 0;
  for (let left = reader.number(); left > 0; left -= 1) {
    reader.text();
    reader.text();
    const kind = reader.number();
    if (kind === 0) count += 1;
    skipImport(reader, kind);
  }
  return count;
};

/** Reads the export section. The index of the function `name`, imports included. */
const findExportedFunction = (reader, name) => {
  let found;
  for (let left = reader.number(); left > 0; left -= 1) {
    const exported = reader.text();
    const kind = reader.number();
    const index = reader.number();
    if (kind === 0 && exported === name) found = index;
  }
  return found;
};

/** Reads the code section up to body number `target` and makes that body trap. */
const trapBody = (bytes, reader, target) => {
  reader.number();
  for (let left = target; left > 0; left -= 1) reader.seek(reader.number() + reader.position());
  const size = reader.number();
  const at = reader.position();
  const bodyEnd = size + at;
  // No locals, `unreachable`, padding, and the closing `end`.
  bytes.fill(0x01, at, bodyEnd);
  bytes.set([0x00, 0x00], at);
  bytes[bodyEnd - 1] = 0x0b;
};

/** Copies a wasm binary so that calling the exported function `name` traps at once. */
const trapFunction = (source, name) => {
  const bytes = new Uint8Array(source);
  const reader = createReader(bytes, 8);
  let importedFunctions = 0;
  let target = -1;
  while (reader.position() < bytes.length) {
    const section = reader.number();
    const size = reader.number();
    const end = size + reader.position();
    if (section === 2) importedFunctions = countImportedFunctions(reader);
    else if (section === 7) target = (findExportedFunction(reader, name) ?? -1) - importedFunctions;
    else if (section === 10 && target >= 0) {
      trapBody(bytes, reader, target);
      return bytes;
    }
    reader.seek(end);
  }
  throw new Error(`the engine does not export the function ${name}`);
};

export { trapFunction };
