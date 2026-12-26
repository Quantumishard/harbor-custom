import { isHandoffCode, normalizeHandoffCode } from "./handoff-code";

const CONTEXT = "harbor tv setup v1";
const utf8 = new TextEncoder();
export type Box = "tv" | "phone";

function encode(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export async function handoffCipher(code: string, box: Box) {
  if (!isHandoffCode(code)) throw new Error("Invalid setup code");
  const material = await crypto.subtle.importKey(
    "raw",
    utf8.encode(normalizeHandoffCode(code)),
    "HKDF",
    false,
    ["deriveBits", "deriveKey"],
  );
  const hkdf = (info: string) => ({
    name: "HKDF",
    hash: "SHA-256",
    salt: utf8.encode(CONTEXT),
    info: utf8.encode(info),
  });
  const key = (target: Box, usage: KeyUsage) =>
    crypto.subtle.deriveKey(
      hkdf("to-" + target),
      material,
      { name: "AES-GCM", length: 256 },
      false,
      [usage],
    );
  const peer = box === "tv" ? "phone" : "tv";
  const [id, outbound, inbound] = await Promise.all([
    crypto.subtle.deriveBits(hkdf("room"), material, 128),
    key(peer, "encrypt"),
    key(box, "decrypt"),
  ]);
  const room = Array.from(new Uint8Array(id), (b) => b.toString(16).padStart(2, "0")).join("");
  const aad = (target: Box) => utf8.encode(`${CONTEXT}|${room}|${target}`);
  const from = encode(crypto.getRandomValues(new Uint8Array(16)));
  const seen = new Map<string, number>();
  let seq = 0;

  return {
    room,
    peer,
    async seal(msg: object) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const data = utf8.encode(JSON.stringify({ from, seq: ++seq, msg }));
      const encrypted = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv, additionalData: aad(peer) },
        outbound,
        data,
      );
      const frame = new Uint8Array(iv.length + encrypted.byteLength);
      frame.set(iv);
      frame.set(new Uint8Array(encrypted), iv.length);
      return encode(frame);
    },
    async open(data: string): Promise<{ from: string; raw: string } | null> {
      try {
        if (data.length > 16384 || !/^[\w-]+$/.test(data)) return null;
        const bytes = Uint8Array.from(atob(data.replace(/-/g, "+").replace(/_/g, "/")), (c) =>
          c.charCodeAt(0),
        );
        if (encode(bytes) !== data) return null;
        const plain = await crypto.subtle.decrypt(
          { name: "AES-GCM", iv: bytes.slice(0, 12), additionalData: aad(box) },
          inbound,
          bytes.slice(12),
        );
        const frame = JSON.parse(new TextDecoder().decode(plain));
        if (
          typeof frame.from !== "string" ||
          !/^[\w-]{1,64}$/.test(frame.from) ||
          !Number.isSafeInteger(frame.seq) ||
          frame.seq <= (seen.get(frame.from) ?? 0) ||
          !frame.msg ||
          typeof frame.msg !== "object"
        ) {
          return null;
        }
        seen.set(frame.from, frame.seq);
        return { from: frame.from, raw: JSON.stringify(frame.msg) };
      } catch {
        return null;
      }
    },
  };
}
