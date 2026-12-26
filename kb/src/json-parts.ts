/**
 * JSON of a large nested record, written in parts (#2085). `JSON.stringify` of a full rollup is one string of its whole
 * size, and growing it takes about twice that for a moment, beside the parsed state it came from: too much for a
 * Worker's 128 MB. These walk the outer levels and stringify only what lies below them, so no string is larger than
 * one entry. The bytes are the ones `JSON.stringify` gives.
 */

/** Pieces of `JSON.stringify(value)` in order, for plain data (no `toJSON`). The top `levels` levels of plain objects are walked; the rest is stringified whole. */
export function* jsonParts(value: object, levels: number): Generator<string> {
  if (levels <= 0 || Array.isArray(value)) { yield JSON.stringify(value); return; }
  let lead = "{";
  for (const key of Object.keys(value)) {
    const child = (value as Record<string, unknown>)[key];
    if (levels > 1 && child !== null && typeof child === "object") {
      yield `${lead}${JSON.stringify(key)}:`;
      yield* jsonParts(child, levels - 1);
    } else {
      const text = JSON.stringify(child) as string | undefined;
      // As JSON.stringify does: a property without a JSON value (undefined) is left out.
      if (text === undefined) continue;
      yield `${lead}${JSON.stringify(key)}:${text}`;
    }
    lead = ",";
  }
  yield lead === "{" ? "{}" : "}";
}

/** Bytes of `JSON.stringify(value)` in UTF-8. */
export function jsonBytes(value: object, levels: number): number {
  let bytes = 0;
  for (const part of jsonParts(value, levels)) bytes += Buffer.byteLength(part);
  return bytes;
}

/** `JSON.stringify(value)` in UTF-8, in one buffer of exactly its size (`bytes`, when the caller has measured it). */
export function jsonBuffer(value: object, levels: number, bytes = jsonBytes(value, levels)): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(bytes);
  const encoder = new TextEncoder();
  let at = 0;
  for (const part of jsonParts(value, levels)) {
    const { read, written } = encoder.encodeInto(part, out.subarray(at));
    if (read !== part.length) throw new Error(`JSON is larger than the expected ${bytes} bytes`);
    at += written;
  }
  if (at !== bytes) throw new Error(`JSON is ${at} bytes, expected ${bytes}`);
  return out;
}
