import { createHash, pbkdf2Sync } from "node:crypto";
import * as zlib from "node:zlib";

// Node packs, hashes and works out the key of a PIN on another thread. On a busy computer that takes
// longer than the turns a test waits, so here it is done at once.
type Work = (bytes: Uint8Array) => Uint8Array;

const stream = (work: Record<string, Work>) =>
  function (format: string) {
    const parts: Uint8Array[] = [];
    return new TransformStream<Uint8Array, Uint8Array>({
      transform: (part) => void parts.push(part),
      flush: (to) => to.enqueue(new Uint8Array(work[format](Buffer.concat(parts)))),
    });
  };

Object.assign(globalThis, {
  CompressionStream: stream({
    deflate: zlib.deflateSync,
    "deflate-raw": zlib.deflateRawSync,
    gzip: zlib.gzipSync,
  }),
  DecompressionStream: stream({
    deflate: zlib.inflateSync,
    "deflate-raw": zlib.inflateRawSync,
    gzip: zlib.gunzipSync,
  }),
});

const digest = async (algorithm: string, bytes: ArrayBuffer) =>
  new Uint8Array(createHash(algorithm).update(new Uint8Array(bytes)).digest()).buffer;

const real = {
  importKey: crypto.subtle.importKey.bind(crypto.subtle) as (...all: unknown[]) => Promise<object>,
  deriveBits: crypto.subtle.deriveBits.bind(crypto.subtle) as (
    ...all: unknown[]
  ) => Promise<unknown>,
};
const pins = new WeakMap<object, Uint8Array>();
const importKey = async (
  format: string,
  bytes: Uint8Array,
  algorithm: unknown,
  ...rest: unknown[]
) => {
  const key = await real.importKey(format, bytes, algorithm, ...rest);
  if (algorithm === "PBKDF2") pins.set(key, new Uint8Array(bytes));
  return key;
};
const deriveBits = async (
  how: { salt: Uint8Array; iterations: number; hash: string },
  key: object,
  length: number,
) => {
  const pin = pins.get(key);
  if (!pin) return real.deriveBits(how, key, length);
  const hash = how.hash.replace("-", "").toLowerCase();
  return new Uint8Array(pbkdf2Sync(pin, how.salt, how.iterations, length / 8, hash)).buffer;
};
Object.assign(crypto.subtle, { digest, importKey, deriveBits });
