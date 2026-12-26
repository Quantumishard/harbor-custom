import { getSecret, secretsSettled, setSecret } from "@/lib/secret-store";
import { CURVE, agreeOn, isPublicKey, toHex } from "./key-agreement";

/** Secret store entry of this device's private key. It never leaves the device. */
export const DEVICE_KEY = "harbor.device.pairing-key.v1";

type KeyPair = { privateKey: JsonWebKey; publicKey: string };
let pending: Promise<KeyPair | null> | null = null;

async function loadKeyPair(): Promise<KeyPair | null> {
  // Without the secret store settled a stored key would look missing and be replaced.
  if (!globalThis.crypto?.subtle || !secretsSettled()) return null;
  try {
    const saved = JSON.parse(getSecret(DEVICE_KEY) ?? "null") as KeyPair | null;
    if (saved?.privateKey && isPublicKey(saved.publicKey)) return saved;
  } catch {
    /* an unreadable key is replaced */
  }
  const pair = await crypto.subtle.generateKey(CURVE, true, ["deriveBits"]);
  const created: KeyPair = {
    privateKey: await crypto.subtle.exportKey("jwk", pair.privateKey),
    publicKey: toHex(await crypto.subtle.exportKey("raw", pair.publicKey)),
  };
  setSecret(DEVICE_KEY, JSON.stringify(created));
  return created;
}

async function keyPair(): Promise<KeyPair | null> {
  pending ??= loadKeyPair();
  const pair = await pending.catch(() => null);
  if (!pair) pending = null;
  return pair;
}

export async function devicePublicKey(): Promise<string | null> {
  return (await keyPair())?.publicKey ?? null;
}

/**
 * The pairing token two devices of one account agree on. Each works it out from its own private key
 * and the other's public one, so the account only ever holds public keys.
 */
export async function derivePairToken(
  selfId: string,
  peerId: string,
  peerPublicKey: string,
): Promise<string | null> {
  const own = await keyPair();
  if (!own) return null;
  const mine = await crypto.subtle
    .importKey("jwk", own.privateKey, CURVE, false, ["deriveBits"])
    .catch(() => null);
  if (!mine) return null;
  const context = `harbor-pair-v1|${[selfId, peerId].sort().join("|")}`;
  return (await agreeOn(mine, peerPublicKey, context))?.slice(0, 48) ?? null;
}
