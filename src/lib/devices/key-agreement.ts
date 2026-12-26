export const CURVE = { name: "ECDH", namedCurve: "P-256" } as const;

export function toHex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function fromHex(hex: string): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function isPublicKey(value: unknown): value is string {
  return typeof value === "string" && /^04[0-9a-f]{128}$/.test(value);
}

/** HMAC-SHA256 as hex. The key is hex too: a token's hash or an agreed secret. */
export async function sign(keyHex: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    fromHex(keyHex),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return toHex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)));
}

/** The secret two keys agree on, hashed with what it is for. Null for an invalid peer key. */
export async function agreeOn(
  privateKey: CryptoKey,
  peerPublicKey: unknown,
  context: string,
): Promise<string | null> {
  if (!isPublicKey(peerPublicKey)) return null;
  try {
    const theirs = await crypto.subtle.importKey("raw", fromHex(peerPublicKey), CURVE, false, []);
    const secret = await crypto.subtle.deriveBits(
      { name: "ECDH", public: theirs },
      privateKey,
      256,
    );
    const label = new TextEncoder().encode(context);
    const input = new Uint8Array(secret.byteLength + label.length);
    input.set(new Uint8Array(secret));
    input.set(label, secret.byteLength);
    return toHex(await crypto.subtle.digest("SHA-256", input));
  } catch {
    return null;
  }
}

export type PairExchange = {
  publicKey: string;
  agree: (peerPublicKey: unknown) => Promise<string | null>;
};

/**
 * A one-time key for pairing with a code, so neither the code nor the token is readable on the
 * network. Null on a plain http page, which has no Web Crypto and pairs the older way.
 */
export async function pairExchange(): Promise<PairExchange | null> {
  if (!globalThis.crypto?.subtle) return null;
  try {
    const pair = await crypto.subtle.generateKey(CURVE, false, ["deriveBits"]);
    const publicKey = toHex(await crypto.subtle.exportKey("raw", pair.publicKey));
    return {
      publicKey,
      agree: (peer) => agreeOn(pair.privateKey, peer, "harbor-pair-code-v1"),
    };
  } catch {
    return null;
  }
}

/** What the device that typed the code sends instead of the code. */
export const codeProof = (secret: string, code: string) => sign(secret, `code|${code}`);

/** The pairing token both devices work out once the code was right. */
export const codeToken = async (secret: string, code: string) =>
  (await sign(secret, `token|${code}`)).slice(0, 48);
