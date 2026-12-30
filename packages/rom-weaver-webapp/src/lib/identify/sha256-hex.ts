/** Lowercase hex SHA-256 of a byte buffer, via WebCrypto. */
const sha256Hex = async (bytes: BufferSource): Promise<string> =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("");

/** Like [sha256Hex], for bytes whose buffer type WebCrypto does not take. */
const hashBytes = (bytes: Uint8Array): Promise<string> => sha256Hex(new Uint8Array(bytes));

export { hashBytes, sha256Hex };
