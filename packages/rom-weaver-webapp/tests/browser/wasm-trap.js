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

/** Copies a wasm binary so that calling the exported function `name` traps at once. */
const trapFunction = (source, name) => {
  const bytes = new Uint8Array(source);
  let at = 8;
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
  const skipLimits = () => {
    const hasMaximum = number() % 2 === 1;
    number();
    if (hasMaximum) number();
  };
  const skipImport = (kind) => {
    if (kind === 0) number();
    else if (kind === 2) skipLimits();
    else if (kind === 1) {
      at += 1;
      skipLimits();
    } else at += 2;
  };
  let importedFunctions = 0;
  let target = -1;
  while (at < bytes.length) {
    const section = number();
    const end = number() + at;
    if (section === 2) {
      for (let left = number(); left > 0; left -= 1) {
        text();
        text();
        const kind = number();
        if (kind === 0) importedFunctions += 1;
        skipImport(kind);
      }
    } else if (section === 7) {
      for (let left = number(); left > 0; left -= 1) {
        const exported = text();
        const kind = number();
        const index = number();
        if (kind === 0 && exported === name) target = index - importedFunctions;
      }
    } else if (section === 10 && target >= 0) {
      number();
      for (let left = target; left > 0; left -= 1) at = number() + at;
      const bodyEnd = number() + at;
      // No locals, `unreachable`, padding, and the closing `end`.
      bytes.fill(0x01, at, bodyEnd);
      bytes.set([0x00, 0x00], at);
      bytes[bodyEnd - 1] = 0x0b;
      return bytes;
    }
    at = end;
  }
  throw new Error(`the engine does not export the function ${name}`);
};

export { trapFunction };
